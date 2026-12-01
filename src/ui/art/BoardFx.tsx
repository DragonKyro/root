// Transient board effects derived by diffing consecutive game states:
// warriors hopping along paths, recruit sparkles, hit puffs, battle clashes and
// crumbling buildings. Lives in its own tiny SVG layer; every effect is a short
// CSS transform/opacity animation and is garbage-collected by a timer.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FACTIONS } from '@/game/cards';
import type { FactionId, GameState, MapId } from '@/game/types';
import { hashStr, seeded } from './core';
import { useFxPrefs } from './fxPrefs';
import { BOARD_H, BOARD_W } from './MapTerrain';
import { PawnGlyph, WarriorChip } from './pieces';

export const BURROW_POS: [number, number] = [100, 726];

type FxKind = 'move' | 'spawn' | 'hit' | 'clash' | 'crumble';
interface FxEvent {
  id: number;
  kind: FxKind;
  faction: FactionId;
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  count: number;
  pawn?: boolean;
}

const DURATION: Record<FxKind, number> = { move: 700, spawn: 700, hit: 900, clash: 900, crumble: 900 };
const MAX_LIVE = 28;
const MAX_PER_DIFF = 14;

type Presence = Map<string, number>; // key `${faction}|${loc}`

function locPos(game: GameState, loc: string): [number, number] | null {
  if (loc === 'burrow') return BURROW_POS;
  const c = game.clearings[Number(loc)];
  if (c && /^\d+$/.test(loc)) return [c.x, c.y];
  const f = game.forests[loc];
  return f ? [f.x, f.y] : null;
}

function presence(game: GameState): Presence {
  const m: Presence = new Map();
  const add = (f: FactionId, loc: string, n: number) => {
    if (n > 0) m.set(`${f}|${loc}`, (m.get(`${f}|${loc}`) ?? 0) + n);
  };
  for (const c of Object.values(game.clearings)) {
    for (const [f, n] of Object.entries(c.warriors)) add(f as FactionId, String(c.id), n ?? 0);
  }
  for (const f of ['vagabond', 'vagabond2'] as const) {
    const loc = game.players[f]?.vagabondClearingOrForest;
    if (loc) add(f, loc, 1);
  }
  for (const fr of Object.values(game.forests)) if (fr.skunks > 0) add('knaves', fr.id, fr.skunks);
  if (game.players.duchy) add('duchy', 'burrow', game.players.duchy.burrowWarriors);
  return m;
}

function pieceIds(game: GameState): Map<string, { cid: number; owner: FactionId }> {
  const m = new Map<string, { cid: number; owner: FactionId }>();
  for (const c of Object.values(game.clearings)) {
    for (const b of c.buildings) m.set(b.id, { cid: c.id, owner: b.owner });
    for (const t of c.tokens) if (t.type !== 'wood') m.set(t.id, { cid: c.id, owner: t.owner });
  }
  return m;
}

let fxSeq = 1;

export function diffBoard(prev: GameState, next: GameState): Omit<FxEvent, 'id'>[] {
  const out: Omit<FxEvent, 'id'>[] = [];
  const a = presence(prev);
  const b = presence(next);
  const byFaction = new Map<FactionId, { dec: [string, number][]; inc: [string, number][] }>();
  const keys = new Set([...a.keys(), ...b.keys()]);
  for (const k of keys) {
    const d = (b.get(k) ?? 0) - (a.get(k) ?? 0);
    if (d === 0) continue;
    const [f, loc] = k.split('|') as [FactionId, string];
    const e = byFaction.get(f) ?? { dec: [], inc: [] };
    (d < 0 ? e.dec : e.inc).push([loc, Math.abs(d)]);
    byFaction.set(f, e);
  }
  const lostAt = new Map<number, Set<FactionId>>();
  for (const [f, { dec, inc }] of byFaction) {
    const pawn = f === 'vagabond' || f === 'vagabond2';
    for (const entry of inc) {
      const [dst] = entry;
      const dp = locPos(next, dst);
      if (!dp) continue;
      // pair with the nearest origin that lost pieces of this faction
      let best = -1;
      let bestD = Infinity;
      dec.forEach(([src, n], i) => {
        if (n <= 0) return;
        const sp = locPos(prev, src);
        if (!sp) return;
        const dist = Math.hypot(sp[0] - dp[0], sp[1] - dp[1]);
        if (dist < bestD) {
          bestD = dist;
          best = i;
        }
      });
      if (best >= 0 && bestD < 520) {
        const src = dec[best]!;
        const sp = locPos(prev, src[0])!;
        const moved = Math.min(src[1], entry[1]);
        out.push({ kind: 'move', faction: f, x: sp[0], y: sp[1], tx: dp[0], ty: dp[1], count: moved, pawn });
        src[1] -= moved;
        entry[1] -= moved;
      }
      if (entry[1] > 0) out.push({ kind: 'spawn', faction: f, x: dp[0], y: dp[1], count: entry[1] });
    }
    for (const [src, n] of dec) {
      if (n <= 0) continue;
      const sp = locPos(prev, src);
      if (!sp) continue;
      out.push({ kind: 'hit', faction: f, x: sp[0], y: sp[1], count: n });
      const cid = Number(src);
      if (Number.isFinite(cid)) {
        const s = lostAt.get(cid) ?? new Set();
        s.add(f);
        lostAt.set(cid, s);
      }
    }
  }
  const pa = pieceIds(prev);
  const pb = pieceIds(next);
  for (const [id, info] of pa) {
    if (pb.has(id)) continue;
    const c = prev.clearings[info.cid];
    if (!c) continue;
    out.push({ kind: 'crumble', faction: info.owner, x: c.x, y: c.y, count: 1 });
    const s = lostAt.get(info.cid) ?? new Set();
    s.add(info.owner);
    lostAt.set(info.cid, s);
  }
  const newLog = next.log.slice(prev.log.length).map((l) => l.text).join(' ');
  const fought = /battle|ambush|hits?\b|strike|revolt|bomb|assault|skirmish/i.test(newLog) || next.activeBattle !== null;
  for (const [cid, set] of lostAt) {
    if (set.size >= 2 || fought) {
      const c = next.clearings[cid];
      if (c) out.push({ kind: 'clash', faction: [...set][0]!, x: c.x, y: c.y, count: set.size });
    }
  }
  if (next.activeBattle && !prev.activeBattle) {
    const c = next.clearings[next.activeBattle.clearingId];
    if (c && !lostAt.has(c.id)) out.push({ kind: 'clash', faction: next.activeBattle.attacker, x: c.x, y: c.y, count: 1 });
  }
  return out;
}

const FxItem: React.FC<{ fx: FxEvent }> = React.memo(({ fx }) => {
  const color = FACTIONS[fx.faction]?.color ?? '#999';
  if (fx.kind === 'move') {
    const style = {
      '--ax': `${fx.x}px`,
      '--ay': `${fx.y}px`,
      '--bx': `${fx.tx}px`,
      '--by': `${fx.ty}px`,
    } as React.CSSProperties;
    return (
      <g className="fx-move" style={style}>
        <g className="fx-hop">
          <g className="fx-trail">{fx.pawn ? <PawnGlyph faction={fx.faction} scale={0.9} /> : <WarriorChip faction={fx.faction} count={fx.count} />}</g>
        </g>
      </g>
    );
  }
  if (fx.kind === 'spawn') {
    return (
      <g transform={`translate(${fx.x} ${fx.y + 6})`}>
        <circle className="fx-sparkle" r="26" fill="url(#sparkle)" />
        <circle className="fx-ring" r="20" fill="none" stroke={color} strokeWidth="3" />
      </g>
    );
  }
  if (fx.kind === 'hit' || fx.kind === 'crumble') {
    const rnd = seeded(hashStr(`${fx.x}:${fx.y}:${fx.faction}:${fx.kind}`));
    const puffs = Array.from({ length: fx.kind === 'hit' ? 6 : 7 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + rnd();
      return { dx: Math.cos(a) * (18 + rnd() * 10), dy: Math.sin(a) * (14 + rnd() * 8), r: 5 + rnd() * 4 };
    });
    const fill = fx.kind === 'crumble' ? '#9b8a72' : color;
    return (
      <g transform={`translate(${fx.x} ${fx.y + 4})`}>
        {puffs.map((p, i) => (
          <circle
            key={i}
            className="fx-puff"
            r={p.r}
            fill={fill}
            stroke="#2a1d12"
            strokeOpacity="0.3"
            style={{ '--dx': `${p.dx}px`, '--dy': `${p.dy}px` } as React.CSSProperties}
          />
        ))}
        {fx.kind === 'hit' && (
          <text className="fx-float" y="-20" textAnchor="middle" fontSize="18" fontWeight="900" fill="#ffe3d6" stroke="#5a0f08" strokeWidth="3" paintOrder="stroke">
            −{fx.count}
          </text>
        )}
      </g>
    );
  }
  // clash
  return (
    <g transform={`translate(${fx.x} ${fx.y})`}>
      <circle className="fx-burst" r="60" fill="url(#burst)" />
      <g className="fx-swords">
        <path d="M-16 -16 L14 14 M14 14 L10 18 M14 14 L18 10" stroke="#fff4d6" strokeWidth="4.5" strokeLinecap="round" />
        <path d="M16 -16 L-14 14 M-14 14 L-10 18 M-14 14 L-18 10" stroke="#fff4d6" strokeWidth="4.5" strokeLinecap="round" />
        <path d="M-16 -16 L14 14 M16 -16 L-14 14" stroke="#7a3a10" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    </g>
  );
});
FxItem.displayName = 'FxItem';

export const BoardFx: React.FC<{ game: GameState }> = ({ game }) => {
  const enabled = useFxPrefs((s) => s.enabled);
  const prevRef = useRef<GameState | null>(null);
  const [live, setLive] = useState<FxEvent[]>([]);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = game;
    if (!enabled || !prev || prev === game) return;
    // New game, undo or remote resync: don't animate a jump.
    if (prev.seed !== game.seed || game.log.length < prev.log.length || game.phase === 'setup') return;
    const events = diffBoard(prev, game);
    if (events.length === 0 || events.length > MAX_PER_DIFF) return;
    const stamped = events.map((e) => ({ ...e, id: fxSeq++ }));
    setLive((cur) => [...cur, ...stamped].slice(-MAX_LIVE));
    const maxDur = Math.max(...stamped.map((e) => DURATION[e.kind]));
    const ids = new Set(stamped.map((e) => e.id));
    const t = window.setTimeout(() => setLive((cur) => cur.filter((e) => !ids.has(e.id))), maxDur + 80);
    timers.current.push(t);
  }, [game, enabled]);

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
    },
    [],
  );

  useEffect(() => {
    if (!enabled) setLive([]);
  }, [enabled]);

  if (live.length === 0) return null;
  return (
    <svg viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} className="board-layer board-fx" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      {live.map((fx) => (
        <FxItem key={fx.id} fx={fx} />
      ))}
    </svg>
  );
};

// ---------------------------------------------------------------------------
// Ambient particles: HTML elements animated with transform/opacity only, so the
// compositor handles them without repainting the SVG board.

const AMBIENT: Record<MapId, { kind: 'leaf' | 'snow' | 'firefly' | 'mote'; count: number; colors: string[] }> = {
  autumn: { kind: 'leaf', count: 9, colors: ['#d9622e', '#e8a33a', '#b8441f', '#c9862f'] },
  winter: { kind: 'snow', count: 16, colors: ['#ffffff'] },
  lake: { kind: 'firefly', count: 10, colors: ['#fff3a0'] },
  mountain: { kind: 'snow', count: 8, colors: ['#f6f7f8'] },
  marsh: { kind: 'firefly', count: 12, colors: ['#e6ff9c', '#fff3a0'] },
  gorge: { kind: 'mote', count: 9, colors: ['#ffe1a8', '#f3c17a'] },
};

export const AmbientLayer: React.FC<{ mapId: MapId }> = React.memo(({ mapId }) => {
  const enabled = useFxPrefs((s) => s.enabled);
  const cfg = AMBIENT[mapId];
  const parts = useMemo(() => {
    const rnd = seeded(hashStr(`ambient:${mapId}`));
    return Array.from({ length: cfg.count }, () => ({
      left: 4 + rnd() * 92,
      top: cfg.kind === 'leaf' || cfg.kind === 'snow' ? -6 - rnd() * 10 : 8 + rnd() * 84,
      delay: -rnd() * 14,
      dur: (cfg.kind === 'snow' ? 11 : cfg.kind === 'leaf' ? 13 : 6) + rnd() * 6,
      size: cfg.kind === 'leaf' ? 9 + rnd() * 6 : cfg.kind === 'snow' ? 3 + rnd() * 3 : 3 + rnd() * 2.5,
      drift: (rnd() - 0.5) * 120,
      color: cfg.colors[Math.floor(rnd() * cfg.colors.length)]!,
    }));
  }, [mapId, cfg]);
  if (!enabled) return null;
  const falling = cfg.kind === 'leaf' || cfg.kind === 'snow';
  return (
    <div className={`board-ambient fx-ambient ambient-${cfg.kind}`} aria-hidden="true">
      {parts.map((p, i) => (
        // Falling particles ride a full-height column whose own translateY(%) spans the board.
        <span
          key={i}
          className={falling ? 'ambient-col' : 'ambient-spot'}
          style={
            falling
              ? { left: `${p.left}%`, animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s` }
              : { left: `${p.left}%`, top: `${p.top}%` }
          }
        >
          <i
            className="ambient-p"
            style={
              {
                width: p.size,
                height: cfg.kind === 'leaf' ? p.size * 0.62 : p.size,
                background: p.color,
                color: p.color,
                animationDuration: `${falling ? p.dur / 3 : p.dur}s`,
                animationDelay: `${p.delay}s`,
                '--drift': `${p.drift}px`,
              } as React.CSSProperties
            }
          />
        </span>
      ))}
    </div>
  );
});
AmbientLayer.displayName = 'AmbientLayer';

/** Turn-change banner: pure CSS, re-keyed per turn so it replays. */
export const TurnBanner: React.FC<{ game: GameState }> = ({ game }) => {
  const enabled = useFxPrefs((s) => s.enabled);
  const f = game.factions[game.activePlayerIndex]!;
  const meta = FACTIONS[f];
  if (!enabled || game.phase !== 'playing') return null;
  return (
    <div key={`${game.turnNumber}-${game.activePlayerIndex}`} className="turn-banner" style={{ '--fc': meta.color } as React.CSSProperties}>
      <span className="turn-banner-turn">Turn {game.turnNumber}</span>
      <span className="turn-banner-name">{meta.name}</span>
    </div>
  );
};
