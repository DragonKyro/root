import React from 'react';
import { FACTIONS, LANDMARK_DEFS } from '@/game/cards';
import { MAP_SPECS } from '@/game/maps';
import { countFactionWarriorsInClearing, getClearingRuler, getClearingSuits, isPathClosed, openBuildingSlots, tunnelClearingIds } from '@/game/rules';
import type { ClearingState, ClearingSuit, FactionId, ForestState, GameState, LandmarkId } from '@/game/types';
import { AmbientLayer, BoardFx, BURROW_POS, TurnBanner } from './art/BoardFx';
import { shade } from './art/core';
import { BOARD_H, BOARD_W, MapTerrain, terrainGeometry, WaterShimmer } from './art/MapTerrain';
import { BuildingTile, PawnGlyph, TokenChit, WarriorChip } from './art/pieces';
import { suitGlyph } from './svgArt';

interface WoodlandBoardProps {
  game: GameState;
  selectedClearingId: number | null;
  onSelectClearing: (id: number) => void;
}

const INK = '#2a1d12';

// ---------------------------------------------------------------------------
// Small glyphs used only on the board

const SuitMedallion: React.FC<{ suit: ClearingSuit; r?: number }> = ({ suit, r = 12 }) => (
  <g>
    <circle r={r + 1.5} fill="#2a1d12" opacity="0.35" cy="1.5" />
    <circle r={r} fill={`url(#suit-${suit})`} stroke="#2a1d12" strokeWidth="1.4" />
    <circle r={r - 2} fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="0.8" />
    <g transform={`translate(${-r * 0.92} ${-r * 0.92}) scale(${(r * 1.84) / 24})`}>{suitGlyph(suit)}</g>
  </g>
);

function landmarkGlyph(id: LandmarkId): React.ReactNode {
  switch (id) {
    case 'ferry':
      return (
        <>
          <path d="M-8 1 H8 L5.6 6 H-5.6 Z" fill="#7a4e2a" stroke={INK} strokeWidth="0.8" />
          <path d="M0 1 V-8 L6 -1.6 H0" fill="#f3e6c4" stroke={INK} strokeWidth="0.8" />
        </>
      );
    case 'tower':
      return <path d="M-4.6 7 L-3.6 -4 H-5.4 V-7.6 H-2.8 V-6 H-0.9 V-7.6 H0.9 V-6 H2.8 V-7.6 H5.4 V-4 H3.6 L4.6 7 Z" fill="#b9b3a6" stroke={INK} strokeWidth="0.8" />;
    case 'lostCity':
      return (
        <path d="M-7 7 V-2 Q-7 -7 0 -7 Q7 -7 7 -2 V7 H3.4 V-1 Q3.4 -3.6 0 -3.6 Q-3.4 -3.6 -3.4 -1 V7 Z" fill="#c9c0ad" stroke={INK} strokeWidth="0.8" />
      );
    case 'blackMarket':
      return (
        <>
          <path d="M-7.6 6 L0 -6.6 L7.6 6 Z" fill="#3b2a4a" stroke={INK} strokeWidth="0.8" />
          <path d="M-2.4 6 L0 1.6 L2.4 6 Z" fill="#f2c14e" />
        </>
      );
    case 'legendaryForge':
      return (
        <>
          <path d="M-7 -1 H6 Q7.6 -1 7.6 1 H3 V3.6 H5 V6.6 H-5 V3.6 H-3 V1 H-7 Z" fill="#59595f" stroke={INK} strokeWidth="0.8" />
          <path d="M0 -8 Q3.6 -5 2 -2.4 Q0 -1.6 -2 -2.4 Q-3.6 -5 0 -8 Z" fill="#ff9a3c" />
        </>
      );
    case 'elderTreetop':
      return (
        <>
          <rect x="-1.4" y="0" width="2.8" height="7.4" fill="#6b4526" />
          <circle cx="0" cy="-3" r="6" fill="#4f8a3a" stroke={INK} strokeWidth="0.8" />
        </>
      );
    default: {
      const suit: ClearingSuit = id === 'foxburrow' ? 'fox' : id === 'rabbittown' ? 'rabbit' : 'mouse';
      return (
        <g transform="scale(0.62)">
          <SuitMedallion suit={suit} r={11} />
        </g>
      );
    }
  }
}

const LandmarkBadge: React.FC<{ id: LandmarkId }> = ({ id }) => (
  <g className="landmark-badge">
    <title>{LANDMARK_DEFS[id]?.name ?? id}</title>
    <circle r="11" fill="#f3e6c4" stroke="#5a3d1e" strokeWidth="1.4" />
    <circle r="11" fill="url(#dome)" />
    {landmarkGlyph(id)}
  </g>
);

const RuinTile: React.FC<{ items: number }> = ({ items }) => (
  <g>
    <title>Ruin ({items} item{items === 1 ? '' : 's'})</title>
    <rect x="-11" y="-9" width="22" height="22" rx="3" fill="#000" opacity="0.25" />
    <rect x="-11" y="-11" width="22" height="22" rx="3" fill="#8f877a" stroke="#3e3830" strokeWidth="1.4" />
    <path d="M-7 8 V-2 Q-7 -7 0 -7 Q7 -7 7 -2 V8 H3.2 V-0.6 Q3.2 -3.4 0 -3.4 Q-3.2 -3.4 -3.2 -0.6 V8 Z" fill="#c9c0ad" stroke="#3e3830" strokeWidth="0.8" />
    <path d="M-9 -9 L-6 -6 M7 -10 L9 -7" stroke="#5f584d" strokeWidth="1" />
    {items > 1 && (
      <text x="7" y="9.5" textAnchor="middle" fontSize="7" fontWeight="900" fill="#fff6e4" stroke="#3e3830" strokeWidth="1.6" paintOrder="stroke">
        {items}
      </text>
    )}
  </g>
);

// ---------------------------------------------------------------------------
// Clearing

interface ClearingProps {
  c: ClearingState;
  suits: ClearingSuit[];
  ruler: FactionId | null;
  openSlots: number;
  selected: boolean;
  winter: boolean;
  warriors: { faction: FactionId; count: number; badge?: string; pawn?: boolean }[];
  hirelings: { id: string; count: number }[];
  onSelect: (id: number) => void;
}

const ClearingView: React.FC<ClearingProps> = React.memo(
  ({ c, suits, ruler, openSlots, selected, winter, warriors, hirelings, onSelect }) => {
    const rulerColor = ruler ? FACTIONS[ruler].color : null;
    const scorched = c.tokens.some((t) => t.type === 'scorched_earth');
    const slotTotal = Math.max(c.slots, c.buildings.length + (c.ruinItems.length > 0 ? 1 : 0) + (scorched ? 0 : openSlots));
    const slotX = (i: number) => (i - (slotTotal - 1) / 2) * 25;
    const chips = [
      ...warriors.map((w) => ({ key: `${w.faction}-${w.count}-${w.badge ?? ''}`, node: w.pawn ? <PawnGlyph faction={w.faction} scale={0.82} /> : <WarriorChip faction={w.faction} count={w.count} badge={w.badge} /> })),
      ...hirelings.map((h) => ({ key: `h-${h.id}-${h.count}`, node: <WarriorChip faction="vagabond" count={h.count} badge="H" hireling /> })),
    ];
    const chipGap = chips.length > 3 ? 23 : chips.length === 3 ? 29 : 31;
    const chipScale = chips.length > 3 ? 0.84 : 1.12;
    const tokGap = c.tokens.length > 4 ? 16 : 21;
    const tokScale = c.tokens.length > 4 ? 0.78 : 1;
    const suitLabel = suits.map((s) => s[0]!.toUpperCase() + s.slice(1)).join(' / ');
    return (
      <g
        transform={`translate(${c.x} ${c.y})`}
        className={`clearing${selected ? ' is-selected' : ''}${ruler ? ' is-ruled' : ''}`}
        onClick={() => onSelect(c.id)}
        role="button"
        aria-label={`Clearing ${c.id}, ${suitLabel}${ruler ? `, ruled by ${FACTIONS[ruler].shortName}` : ''}`}
      >
        <title>{`#${c.id} ${c.name} — ${suitLabel}${ruler ? ` · Ruled by ${FACTIONS[ruler].name}` : ''}`}</title>
        {/* hit area + soft shadow */}
        <circle r="64" fill="transparent" />
        <ellipse cx="3" cy="7" rx="57" ry="55" fill="#000" opacity="0.28" />

        {selected && <circle r="65" className="clearing-select-ring" />}
        <circle r="58.5" fill="none" stroke={rulerColor ?? 'transparent'} strokeWidth="5" className="clearing-ruler-ring" />

        <circle r="54" className="glade-edge" fill={c.flooded ? 'url(#glade-flooded)' : winter ? 'url(#glade-winter)' : 'url(#glade)'} stroke={winter ? '#8ea4b2' : '#4f6a26'} strokeWidth="3.2" />
        <circle r="50.5" fill="none" stroke={winter ? '#b9cad4' : '#6f8f34'} strokeWidth="3" strokeDasharray="1.2 3.4" strokeLinecap="round" opacity="0.8" />
        <circle r="54" fill="none" stroke="#fff6dc" strokeOpacity="0.25" strokeWidth="1" />

        {/* Suit medallion(s) & clearing number */}
        <g transform="translate(0 -52)">
          {suits.map((s, i) => (
            <g key={s} transform={`translate(${(i - (suits.length - 1) / 2) * 24} 0)`}>
              <SuitMedallion suit={s} />
            </g>
          ))}
        </g>
        <g transform={`translate(${-(suits.length - 1) * 12 - 25} -47)`}>
          <circle r="8.5" fill="url(#wood-plank)" stroke="#2a1a0c" strokeWidth="1.2" />
          <text y="3.4" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#fff1d4" fontFamily="Georgia, serif">
            {c.id}
          </text>
        </g>

        {/* Building slots */}
        <g transform="translate(0 -21)">
          {Array.from({ length: slotTotal }).map((_, i) => (
            <rect key={`slot${i}`} x={slotX(i) - 11} y="-11" width="22" height="22" rx="4" fill="#7a5a34" fillOpacity="0.18" stroke="#6a4d2c" strokeWidth="1.3" strokeDasharray="3 2.4" />
          ))}
          {c.buildings.map((b, i) => (
            <g key={b.id} transform={`translate(${slotX(i)} 0)`}>
              <g className="pc-pop">
                <title>{`${FACTIONS[b.owner].shortName} ${b.type.replace(/_/g, ' ')}`}</title>
                <BuildingTile type={b.type} owner={b.owner} />
              </g>
            </g>
          ))}
          {c.ruinItems.length > 0 && (
            <g transform={`translate(${slotX(c.buildings.length)} 0)`}>
              <RuinTile items={c.ruinItems.length} />
            </g>
          )}
        </g>

        {/* Warriors */}
        <g transform="translate(0 9)">
          {chips.map((ch, i) => (
            <g key={ch.key} transform={`translate(${(i - (chips.length - 1) / 2) * chipGap} 0) scale(${chipScale})`}>
              <g className="pc-pop">{ch.node}</g>
            </g>
          ))}
        </g>

        {/* Tokens */}
        <g transform="translate(0 34)">
          {c.tokens.map((t, i) => (
            <g key={t.id} transform={`translate(${(i - (c.tokens.length - 1) / 2) * tokGap} 0) scale(${tokScale})`}>
              <g className="pc-pop">
                <title>{`${FACTIONS[t.owner]?.shortName ?? ''} ${t.type.replace(/_/g, ' ')}${t.type === 'plot' ? (t.faceUp ? ` (${t.plotType})` : ' (face down)') : ''}`}</title>
                <TokenChit
                  type={t.type}
                  owner={t.owner}
                  faceUp={t.faceUp}
                  plotType={t.plotType}
                  relicType={t.relic?.type}
                  relicValue={t.relic?.value}
                  relicFaceUp={t.relic?.faceUp}
                />
              </g>
            </g>
          ))}
        </g>

        {/* Landmarks */}
        {c.landmarks.map((lm, i) => (
          <g key={lm} transform={`translate(${46 + i * 4} ${-22 + i * 24})`}>
            <LandmarkBadge id={lm} />
          </g>
        ))}

        {/* Ruler ribbon */}
        {ruler && (
          <g transform="translate(0 57)">
            <g key={ruler} className="ruler-ribbon">
              <path d="M-34 -8 H34 L29 0 L34 8 H-34 L-29 0 Z" fill={rulerColor!} stroke={shade(rulerColor!, -0.5)} strokeWidth="1.2" />
              <text y="3.4" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#fff8ea" fontFamily="Georgia, serif" letterSpacing="0.04em">
                {FACTIONS[ruler].shortName}
              </text>
            </g>
          </g>
        )}
      </g>
    );
  },
  (a, b) =>
    a.selected === b.selected &&
    a.ruler === b.ruler &&
    a.openSlots === b.openSlots &&
    a.winter === b.winter &&
    a.onSelect === b.onSelect &&
    a.suits.join() === b.suits.join() &&
    JSON.stringify(a.c) === JSON.stringify(b.c) &&
    JSON.stringify(a.warriors) === JSON.stringify(b.warriors) &&
    JSON.stringify(a.hirelings) === JSON.stringify(b.hirelings),
);
ClearingView.displayName = 'ClearingView';

// ---------------------------------------------------------------------------
// Forest contents

const ForestView: React.FC<{ f: ForestState; pawns: FactionId[] }> = React.memo(({ f, pawns }) => {
  const prisoners = Object.entries(f.prisoners).filter(([, n]) => (n ?? 0) > 0) as [FactionId, number][];
  const items: { key: string; node: React.ReactNode; label: string }[] = [
    ...pawns.map((p) => ({ key: `pawn-${p}`, node: <PawnGlyph faction={p} scale={0.8} />, label: FACTIONS[p].shortName })),
    ...f.relics.map((r) => ({
      key: r.id,
      node: <TokenChit type="relic" owner="keepers" relicType={r.type} relicValue={r.value} relicFaceUp={r.faceUp} />,
      label: `${r.type} relic`,
    })),
    ...(f.captains.length > 0 ? [{ key: 'captains', node: <WarriorChip faction="knaves" count={f.captains.length} badge="C" />, label: `Captains: ${f.captains.join(', ')}` }] : []),
    ...(f.skunks > 0 ? [{ key: `skunks-${f.skunks}`, node: <WarriorChip faction="knaves" count={f.skunks} />, label: `${f.skunks} Skunk(s)` }] : []),
    ...prisoners.map(([pf, n]) => ({ key: `pris-${pf}-${n}`, node: <WarriorChip faction={pf} count={n} badge="⛓" />, label: `${n} ${FACTIONS[pf].shortName} prisoner(s)` })),
  ];
  const gap = items.length > 3 ? 20 : 25;
  const k = items.length > 3 ? 0.72 : 0.85;
  return (
    <g transform={`translate(${f.x} ${f.y})`} className="forest">
      <title>{`${f.id}: ${f.name}`}</title>
      <g transform="translate(0 -18)">
        <path d="M-17 -8 H17 Q21 0 17 8 H-17 Q-21 0 -17 -8 Z" fill="#20361c" fillOpacity="0.82" stroke="#cfe3a8" strokeOpacity="0.55" strokeWidth="1" />
        <text y="3.6" textAnchor="middle" fontSize="10" fontWeight="700" fill="#e6f2c8" fontFamily="Georgia, serif" fontStyle="italic">
          {f.id}
        </text>
      </g>
      {items.map((it, i) => (
        <g key={it.key} transform={`translate(${(i - (items.length - 1) / 2) * gap} 6) scale(${k})`}>
          <g className="pc-pop">
            <title>{it.label}</title>
            {it.node}
          </g>
        </g>
      ))}
    </g>
  );
});
ForestView.displayName = 'ForestView';

// ---------------------------------------------------------------------------
// Marsh flood marker (M.5.2): a flooded space is no clearing — only its linked paths cross it.

const FLOOD_FILL: Record<'lightGreen' | 'darkGreen' | 'brown', string> = { lightGreen: '#7fa57a', darkGreen: '#3f6a5f', brown: '#7a5a3c' };

const FloodMarkerView: React.FC<{ x: number; y: number; color: keyof typeof FLOOD_FILL; arms: { dx: number; dy: number; linked: boolean }[] }> = React.memo(
  ({ x, y, color, arms }) => {
    const R = 46;
    const linked = arms.filter((a) => a.linked);
    return (
      <g transform={`translate(${x} ${y})`} className="flood-marker" pointerEvents="none">
        <title>Flooded clearing (not a clearing: only its non-flooded paths link clearings, M.5.2)</title>
        <circle r={R + 3} fill="#000" opacity="0.25" cy="3" />
        <circle r={R} fill={FLOOD_FILL[color]} stroke="#e8dcb4" strokeWidth="3" />
        <circle r={R - 8} fill="#4f8fa0" opacity="0.35" />
        {arms
          .filter((a) => !a.linked)
          .map((a, i) => (
            <path key={`f${i}`} d={`M${a.dx * R} ${a.dy * R} L${a.dx * R * 0.35} ${a.dy * R * 0.35}`} stroke="#9ccde0" strokeWidth="5" strokeLinecap="round" opacity="0.8" />
          ))}
        {linked.map((a, i) => (
          <g key={`l${i}`}>
            <path d={`M${a.dx * R} ${a.dy * R} L0 0`} stroke="#5b4326" strokeWidth="11" strokeLinecap="round" opacity="0.6" />
            <path d={`M${a.dx * R} ${a.dy * R} L0 0`} stroke="#d9c08c" strokeWidth="7" strokeLinecap="round" />
          </g>
        ))}
        {[-0.3, 0, 0.3].map((k) => (
          <path key={k} d={`M${-16 + k * 20} ${22 + k * 40} q6 -4 12 0 t12 0`} stroke="#d6eef5" strokeWidth="1.4" fill="none" opacity="0.7" />
        ))}
      </g>
    );
  },
);
FloodMarkerView.displayName = 'FloodMarkerView';

// ---------------------------------------------------------------------------

export const WoodlandBoard: React.FC<WoodlandBoardProps> = ({ game, selectedClearingId, onSelectClearing }) => {
  const spec = MAP_SPECS[game.mapId];
  const geom = terrainGeometry(game.mapId);
  const winter = game.mapId === 'winter';

  const vbLoc = (f: 'vagabond' | 'vagabond2') => (game.players[f] ? game.players[f]!.vagabondClearingOrForest : null);

  return (
    <div className="woodland-board-wrap">
      <div className="board-stage" style={{ aspectRatio: `${BOARD_W} / ${BOARD_H}` }}>
        <MapTerrain mapId={game.mapId} />
        <WaterShimmer mapId={game.mapId} />

        <svg viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} className="board-layer board-main woodland-board-svg" role="img" aria-label={spec.name} preserveAspectRatio="xMidYMid meet">
          {/* Closed paths: rockfall over the road */}
          {geom.roads
            .filter((r) => isPathClosed(game, r.a, r.b))
            .map((r) => (
              <g key={`closed${r.a}-${r.b}`} transform={`translate(${r.mid[0]} ${r.mid[1]})`} className="closed-path">
                <title>{`Closed path ${r.a}–${r.b}`}</title>
                <ellipse cx="2" cy="6" rx="24" ry="9" fill="#000" opacity="0.3" />
                <path d="M-22 4 Q-20 -8 -10 -6 Q-6 -14 4 -10 Q14 -14 18 -4 Q24 0 20 6 Z" fill="#7d7468" stroke="#2f2a24" strokeWidth="1.4" />
                <path d="M-12 -2 Q-6 -6 0 -3 M6 -6 Q12 -6 14 0" stroke="#b9b0a2" strokeWidth="1.4" fill="none" />
                <circle cx="-17" cy="7" r="3.4" fill="#6a6258" stroke="#2f2a24" strokeWidth="1" />
                <circle cx="21" cy="7" r="2.8" fill="#6a6258" stroke="#2f2a24" strokeWidth="1" />
              </g>
            ))}

          {(spec.floodSpaces ?? [])
            .filter((fs) => game.floodedClearingIds?.includes(fs.id))
            .map((fs) => {
              const at = spec.clearings.find((c) => c.id === fs.id)!;
              const arms = spec.paths
                .filter(([a, b]) => a === fs.id || b === fs.id)
                .map(([a, b]) => {
                  const other = spec.clearings.find((c) => c.id === (a === fs.id ? b : a))!;
                  const len = Math.hypot(other.x - at.x, other.y - at.y) || 1;
                  return { dx: (other.x - at.x) / len, dy: (other.y - at.y) / len, linked: fs.links.some((l) => l.includes(other.id)) };
                });
              return <FloodMarkerView key={`flood${fs.id}`} x={at.x} y={at.y} color={fs.color} arms={arms} />;
            })}

          {Object.values(game.forests).map((f) => {
            const pawns = (['vagabond', 'vagabond2'] as const).filter((v) => vbLoc(v) === f.id);
            return <ForestView key={f.id} f={f} pawns={pawns} />;
          })}

          {game.players.duchy && (
            <g transform={`translate(${BURROW_POS[0]} ${BURROW_POS[1]})`} className="burrow">
              <title>{`The Burrow (Underground Duchy, clearing #0): ${game.players.duchy.burrowWarriors} warrior(s); adjacent to tunnel clearings ${tunnelClearingIds(game).map((id) => `#${id}`).join(', ') || '(none)'}`}</title>
              <ellipse cx="4" cy="10" rx="70" ry="26" fill="#000" opacity="0.3" />
              <path d="M-68 14 Q-64 -26 0 -28 Q64 -26 68 14 Q0 28 -68 14 Z" fill="#5a3a22" stroke="#2a1a0c" strokeWidth="2" />
              <path d="M-56 8 Q-50 -18 0 -20 Q50 -18 56 8" fill="none" stroke="#8a5e3a" strokeWidth="2" strokeDasharray="3 4" />
              <ellipse cx="-38" cy="5" rx="14" ry="10" fill="#1c1008" />
              <path d="M-52 5 Q-38 -10 -24 5" fill="none" stroke="#a87a4e" strokeWidth="1.6" />
              <text x="6" y="-7" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#f5dcb8" fontFamily="Georgia, serif">
                The Burrow
              </text>
              <g transform="translate(8 9) scale(0.78)">
                <WarriorChip faction="duchy" count={game.players.duchy.burrowWarriors} />
              </g>
            </g>
          )}

          {Object.values(game.clearings).map((c) => {
            const warriors: ClearingProps['warriors'] = [];
            for (const f of game.factions) {
              if (f === 'vagabond' || f === 'vagabond2') {
                if (vbLoc(f) === String(c.id)) warriors.push({ faction: f, count: 1, pawn: true });
                continue;
              }
              const n = countFactionWarriorsInClearing(c, f);
              if (n > 0) {
                const badge = f === 'hundreds' && c.warlord ? '★' : f === 'knaves' && c.captains.length > 0 ? `C${c.captains.length > 1 ? c.captains.length : ''}` : undefined;
                warriors.push({ faction: f, count: n, badge });
              }
            }
            const hirelings = Object.entries(c.hirelingWarriors)
              .filter(([, n]) => (n ?? 0) > 0)
              .map(([id, n]) => ({ id, count: n ?? 0 }));
            return (
              <ClearingView
                key={c.id}
                c={c}
                suits={getClearingSuits(game, c.id)}
                ruler={getClearingRuler(game, c.id)}
                openSlots={openBuildingSlots(c, game)}
                selected={selectedClearingId === c.id}
                winter={winter}
                warriors={warriors}
                hirelings={hirelings}
                onSelect={onSelectClearing}
              />
            );
          })}
        </svg>

        <BoardFx game={game} />
        <AmbientLayer mapId={game.mapId} />
        <TurnBanner game={game} />
      </div>
    </div>
  );
};
