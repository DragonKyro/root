// Static, memoised terrain for each map: ground, canopy, rivers, roads, frame.
// Trees are packed into a handful of merged <path>s (one per colour bucket) so a
// whole forest costs ~10 DOM nodes and the layer is rasterised once.

import React from 'react';
import { MAP_SPECS, type MapSpec } from '@/game/maps';
import type { MapId } from '@/game/types';
import { bentPath, blobPath, distToSegment, hashStr, r1, seeded, wavyPath } from './core';

export const BOARD_W = 1000;
export const BOARD_H = 800;
const CLEARING_CLEAR = 80; // keep trees this far from clearing centres

interface Theme {
  ground: [string, string];
  meadow: string;
  tuft: string;
  crowns: string[]; // weighted by repetition
  shadow: string;
  pine: boolean; // conifers instead of round crowns
  snow: boolean;
  peaks: number; // fraction of tree spots that become mountains
  ponds: number; // number of marsh ponds
  path: [string, string, string]; // edge, dirt, pebble
  river: [string, string, string]; // bank, water, highlight
  canyon: boolean;
}

const THEMES: Record<MapId, Theme> = {
  autumn: {
    ground: ['#8a9a4e', '#4e5b2a'],
    meadow: '#a9b664',
    tuft: '#3f4a1f',
    crowns: ['#a9502c', '#bf7a34', '#8a3f22', '#b8913f', '#61742f', '#4f6329', '#9a4a28', '#73552a', '#56702e'],
    shadow: '#2a2612',
    pine: false,
    snow: false,
    peaks: 0,
    ponds: 0,
    path: ['#5b4326', '#d9c08c', '#f3e6c2'],
    river: ['#2f5f7a', '#4f9fcb', '#b5e2f3'],
    canyon: false,
  },
  winter: {
    ground: ['#eef3f6', '#b9c8d2'],
    meadow: '#ffffff',
    tuft: '#9fb0bc',
    crowns: ['#2f5b52', '#3d6e62', '#284c46', '#46786a'],
    shadow: '#6f8593',
    pine: true,
    snow: true,
    peaks: 0,
    ponds: 0,
    path: ['#8a9aa5', '#dde6ec', '#ffffff'],
    river: ['#6e93a8', '#9cc9de', '#f0fbff'],
    canyon: false,
  },
  lake: {
    ground: ['#7fa14f', '#46632c'],
    meadow: '#9dbd62',
    tuft: '#36501f',
    crowns: ['#3f7a34', '#5a9440', '#2f6230', '#77a44a', '#a7a33c'],
    shadow: '#1f2c14',
    pine: false,
    snow: false,
    peaks: 0,
    ponds: 0,
    path: ['#5b4326', '#d9c08c', '#f3e6c2'],
    river: ['#2c5f7e', '#4b9cc8', '#b5e2f3'],
    canyon: false,
  },
  mountain: {
    ground: ['#9a9a6a', '#5c5a3c'],
    meadow: '#b5b07a',
    tuft: '#4a4630',
    crowns: ['#3c5e3a', '#4f7344', '#2e4a30', '#6a7f3e'],
    shadow: '#262418',
    pine: true,
    snow: false,
    peaks: 0.42,
    ponds: 0,
    path: ['#5a4a36', '#cdb98f', '#eee2c2'],
    river: ['#355f78', '#5aa2c8', '#c0e6f5'],
    canyon: false,
  },
  marsh: {
    ground: ['#6f8a4a', '#3c4f2a'],
    meadow: '#86a059',
    tuft: '#2f3f1c',
    crowns: ['#5b7a3a', '#728f45', '#46622f', '#8a9a4a'],
    shadow: '#1d2614',
    pine: false,
    snow: false,
    peaks: 0,
    ponds: 9,
    path: ['#4e3c26', '#c9b182', '#eadbb3'],
    river: ['#3a5f5c', '#5f9a90', '#c4e6dc'],
    canyon: false,
  },
  gorge: {
    ground: ['#c99a62', '#7d5534'],
    meadow: '#ddb27a',
    tuft: '#6b4526',
    crowns: ['#5f7a3a', '#7a8a3e', '#a0682f', '#4d6634'],
    shadow: '#3a2414',
    pine: false,
    snow: false,
    peaks: 0.18,
    ponds: 0,
    path: ['#5e3e22', '#e6c99a', '#f8ead0'],
    river: ['#2e5a72', '#4f98bf', '#b9e1f0'],
    canyon: true,
  },
};

export interface TerrainGeometry {
  roads: { a: number; b: number; d: string; mid: [number, number] }[];
  rivers: { a: number; b: number; d: string }[];
  lake: string | null;
  lakePoly: [number, number][];
}

const geomCache = new Map<MapId, TerrainGeometry>();

function quadMid(d: string): [number, number] {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  // M ax ay Q cx cy bx by → point at t = 0.5
  return [0.25 * n[0]! + 0.5 * n[2]! + 0.25 * n[4]!, 0.25 * n[1]! + 0.5 * n[3]! + 0.25 * n[5]!];
}

function lakeOutline(spec: MapSpec): { d: string; pts: [number, number][] } | null {
  if (spec.id !== 'lake') return null;
  const coast = spec.clearings.filter((c) => c.isCoastal);
  if (coast.length < 3) return null;
  const cx = coast.reduce((s, c) => s + c.x, 0) / coast.length;
  const cy = coast.reduce((s, c) => s + c.y, 0) / coast.length;
  const sorted = [...coast].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const pts: [number, number][] = [];
  sorted.forEach((c, i) => {
    const len = Math.hypot(cx - c.x, cy - c.y) || 1;
    pts.push([c.x + ((cx - c.x) / len) * 38, c.y + ((cy - c.y) / len) * 38]);
    const n = sorted[(i + 1) % sorted.length]!;
    const mx = (c.x + n.x) / 2;
    const my = (c.y + n.y) / 2;
    pts.push([mx + (cx - mx) * 0.12, my + (cy - my) * 0.12]);
  });
  let d = `M${r1(pts[0]![0])} ${r1(pts[0]![1])}`;
  const N = pts.length;
  for (let i = 0; i < N; i++) {
    const p0 = pts[(i - 1 + N) % N]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % N]!;
    const p3 = pts[(i + 2) % N]!;
    d += ` C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return { d: `${d}Z`, pts };
}

function insidePoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function terrainGeometry(mapId: MapId): TerrainGeometry {
  const hit = geomCache.get(mapId);
  if (hit) return hit;
  const spec = MAP_SPECS[mapId];
  const pos = new Map(spec.clearings.map((c) => [c.id, c]));
  const allRoads: [number, number][] = [...spec.paths];
  for (const cp of spec.closedPaths) {
    if (!allRoads.some(([a, b]) => (a === cp[0] && b === cp[1]) || (a === cp[1] && b === cp[0]))) allRoads.push(cp);
  }
  const roads = allRoads.flatMap(([a, b]) => {
    const ca = pos.get(a);
    const cb = pos.get(b);
    if (!ca || !cb) return [];
    const d = bentPath(ca.x, ca.y, cb.x, cb.y, `${mapId}:road:${Math.min(a, b)}-${Math.max(a, b)}`, 0.07);
    return [{ a, b, d, mid: quadMid(d) }];
  });
  const coastal = new Set(spec.clearings.filter((c) => c.isCoastal).map((c) => c.id));
  const rivers = spec.riverLinks.flatMap(([a, b]) => {
    if (mapId === 'lake' && coastal.has(a) && coastal.has(b)) return []; // the lake itself links these
    const ca = pos.get(a);
    const cb = pos.get(b);
    if (!ca || !cb) return [];
    return [{ a, b, d: wavyPath(ca.x, ca.y, cb.x, cb.y, `${mapId}:river:${a}-${b}`, 0.11) }];
  });
  const lake = lakeOutline(spec);
  const g: TerrainGeometry = { roads, rivers, lake: lake?.d ?? null, lakePoly: lake?.pts ?? [] };
  geomCache.set(mapId, g);
  return g;
}

/** Sample a path string (M/Q/C only) into points for distance tests. */
function samplePath(d: string, steps = 10): [number, number][] {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  const pts: [number, number][] = [];
  if (d.includes('C')) {
    const [ax, ay, c1x, c1y, c2x, c2y, bx, by] = n as [number, number, number, number, number, number, number, number];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push([
        u * u * u * ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * bx,
        u * u * u * ay + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * by,
      ]);
    }
  } else {
    const [ax, ay, cx, cy, bx, by] = n as [number, number, number, number, number, number];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by]);
    }
  }
  return pts;
}

function nearPolyline(x: number, y: number, pts: [number, number][], dist: number): boolean {
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(x, y, pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1]) < dist) return true;
  }
  return false;
}

const circ = (x: number, y: number, r: number) => `M${r1(x - r)} ${r1(y)}a${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0`;

interface Scatter {
  crowns: string[]; // one merged path per crown colour
  shadows: string;
  highlights: string;
  snowCaps: string;
  peaks: string;
  peakShade: string;
  peakSnow: string;
  tufts: string;
  ponds: string[];
  reeds: string;
}

const scatterCache = new Map<MapId, Scatter>();

function scatter(mapId: MapId): Scatter {
  const hit = scatterCache.get(mapId);
  if (hit) return hit;
  const spec = MAP_SPECS[mapId];
  const theme = THEMES[mapId];
  const geom = terrainGeometry(mapId);
  const rnd = seeded(hashStr(`terrain:${mapId}`));
  const roadPts = geom.roads.map((r) => samplePath(r.d));
  const riverPts = geom.rivers.map((r) => samplePath(r.d));

  const crowns = theme.crowns.map(() => '');
  let shadows = '';
  let highlights = '';
  let snowCaps = '';
  let peaks = '';
  let peakShade = '';
  let peakSnow = '';
  let tufts = '';
  let reeds = '';
  const ponds: string[] = [];

  const blocked = (x: number, y: number, pad = 0): boolean => {
    for (const c of spec.clearings) if (Math.hypot(x - c.x, y - c.y) < CLEARING_CLEAR + pad) return true;
    for (const pts of roadPts) if (nearPolyline(x, y, pts, 15 + pad)) return true;
    for (const pts of riverPts) if (nearPolyline(x, y, pts, 20 + pad)) return true;
    if (geom.lakePoly.length && (insidePoly(x, y, geom.lakePoly) || nearPolyline(x, y, [...geom.lakePoly, geom.lakePoly[0]!], 14 + pad))) return true;
    return false;
  };

  // Marsh ponds first, so trees avoid them.
  const pondSpots: [number, number, number][] = [];
  for (let i = 0; i < theme.ponds * 6 && pondSpots.length < theme.ponds; i++) {
    const x = 70 + rnd() * 860;
    const y = 70 + rnd() * 660;
    const r = 16 + rnd() * 16;
    if (blocked(x, y, r * 0.6) || pondSpots.some(([px, py, pr]) => Math.hypot(px - x, py - y) < pr + r + 30)) continue;
    pondSpots.push([x, y, r]);
    ponds.push(blobPath(x, y, r * 1.4, r, `pond:${i}`, 7, 0.22));
    for (let k = 0; k < 5; k++) {
      const a = rnd() * Math.PI * 2;
      const rx = x + Math.cos(a) * r * 1.5;
      const ry = y + Math.sin(a) * r * 1.1;
      reeds += `M${r1(rx)} ${r1(ry)}l${r1(-2 + rnd() * 1.5)} -9M${r1(rx + 3)} ${r1(ry)}l${r1(1 + rnd() * 1.5)} -11`;
    }
  }

  const step = 29;
  for (let gy = 36; gy < BOARD_H - 30; gy += step) {
    for (let gx = 36; gx < BOARD_W - 30; gx += step) {
      const x = gx + (rnd() - 0.5) * step * 0.9;
      const y = gy + (rnd() - 0.5) * step * 0.9;
      const roll = rnd();
      if (blocked(x, y) || pondSpots.some(([px, py, pr]) => Math.hypot(px - x, py - y) < pr * 1.6 + 8)) {
        // open ground → maybe a grass tuft
        if (roll < 0.35 && !blocked(x, y, -40)) tufts += `M${r1(x - 3)} ${r1(y)}l2.2 -4l1.4 3.4l1.6 -4.4l1.4 5`;
        continue;
      }
      if (theme.peaks > 0 && roll < theme.peaks) {
        const w = 15 + rnd() * 10;
        const h = 22 + rnd() * 16;
        shadows += circ(x + 3, y + 3, w * 0.8);
        peaks += `M${r1(x - w)} ${r1(y + 6)}L${r1(x)} ${r1(y + 6 - h)}L${r1(x + w)} ${r1(y + 6)}Z`;
        peakShade += `M${r1(x)} ${r1(y + 6 - h)}L${r1(x + w)} ${r1(y + 6)}L${r1(x + w * 0.15)} ${r1(y + 6)}Z`;
        peakSnow += `M${r1(x - w * 0.32)} ${r1(y + 6 - h * 0.68)}L${r1(x)} ${r1(y + 6 - h)}L${r1(x + w * 0.32)} ${r1(y + 6 - h * 0.68)}L${r1(x + w * 0.1)} ${r1(y + 6 - h * 0.6)}Z`;
        continue;
      }
      const bucket = Math.floor(rnd() * theme.crowns.length);
      if (theme.pine) {
        const w = 9 + rnd() * 5;
        const h = 20 + rnd() * 10;
        shadows += circ(x + 2.5, y + 4, w * 0.95);
        crowns[bucket] += `M${r1(x - w)} ${r1(y + 6)}L${r1(x)} ${r1(y + 6 - h * 0.62)}L${r1(x + w)} ${r1(y + 6)}Z`;
        crowns[bucket] += `M${r1(x - w * 0.74)} ${r1(y + 6 - h * 0.36)}L${r1(x)} ${r1(y + 6 - h)}L${r1(x + w * 0.74)} ${r1(y + 6 - h * 0.36)}Z`;
        if (theme.snow) {
          snowCaps += `M${r1(x - w * 0.3)} ${r1(y + 6 - h * 0.76)}L${r1(x)} ${r1(y + 6 - h)}L${r1(x + w * 0.3)} ${r1(y + 6 - h * 0.76)}Z`;
          snowCaps += `M${r1(x - w * 0.62)} ${r1(y + 6 - h * 0.16)}L${r1(x - w * 0.2)} ${r1(y + 6 - h * 0.4)}L${r1(x + w * 0.2)} ${r1(y + 6 - h * 0.4)}L${r1(x + w * 0.62)} ${r1(y + 6 - h * 0.16)}Z`;
        } else {
          highlights += `M${r1(x - w * 0.5)} ${r1(y + 6 - h * 0.4)}L${r1(x)} ${r1(y + 6 - h * 0.95)}L${r1(x - w * 0.1)} ${r1(y + 6 - h * 0.4)}Z`;
        }
      } else {
        const r = 10 + rnd() * 6.5;
        shadows += circ(x + 3, y + 4.5, r * 1.05);
        crowns[bucket] += circ(x, y, r);
        crowns[bucket] += circ(x - r * 0.62, y + r * 0.25, r * 0.66);
        crowns[bucket] += circ(x + r * 0.6, y + r * 0.3, r * 0.6);
        highlights += circ(x - r * 0.3, y - r * 0.35, r * 0.38);
      }
    }
  }
  const s: Scatter = { crowns, shadows, highlights, snowCaps, peaks, peakShade, peakSnow, tufts, ponds, reeds };
  scatterCache.set(mapId, s);
  return s;
}

const FrameCorner: React.FC<{ x: number; y: number; rot: number }> = ({ x, y, rot }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot})`}>
    <path d="M0 0 Q18 2 30 14 Q18 10 10 12 Q12 4 0 0 Z" fill="#c9a66b" opacity="0.9" />
    <path d="M0 0 Q2 18 14 30 Q10 18 12 10 Q4 12 0 0 Z" fill="#a8844c" opacity="0.9" />
    <circle cx="6" cy="6" r="3.4" fill="#e8cf96" stroke="#5a3d1e" strokeWidth="1" />
  </g>
);

/** The static terrain layer (its own <svg>, absolutely stacked under the board). */
export const MapTerrain: React.FC<{ mapId: MapId }> = React.memo(({ mapId }) => {
  const theme = THEMES[mapId];
  const spec = MAP_SPECS[mapId];
  const geom = terrainGeometry(mapId);
  const sc = scatter(mapId);
  const rnd = seeded(hashStr(`meadow:${mapId}`));
  const meadows = Array.from({ length: 6 }, (_, i) =>
    blobPath(120 + rnd() * 760, 110 + rnd() * 580, 90 + rnd() * 90, 60 + rnd() * 60, `${mapId}:meadow:${i}`, 8, 0.25),
  );
  return (
    <svg viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} className="board-layer board-terrain" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <defs>
        <radialGradient id={`ground-${mapId}`} cx="50%" cy="45%" r="70%">
          <stop offset="0%" stopColor={theme.ground[0]} />
          <stop offset="100%" stopColor={theme.ground[1]} />
        </radialGradient>
        <radialGradient id={`vignette-${mapId}`} cx="50%" cy="50%" r="72%">
          <stop offset="62%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#1a0f06" stopOpacity="0.55" />
        </radialGradient>
        <clipPath id={`board-clip-${mapId}`}>
          <rect x="10" y="10" width={BOARD_W - 20} height={BOARD_H - 20} rx="16" />
        </clipPath>
      </defs>

      <rect x="0" y="0" width={BOARD_W} height={BOARD_H} rx="20" fill="#3a2715" />
      <g clipPath={`url(#board-clip-${mapId})`}>
        <rect x="0" y="0" width={BOARD_W} height={BOARD_H} fill={`url(#ground-${mapId})`} />
        {meadows.map((d, i) => (
          <path key={i} d={d} fill={theme.meadow} opacity={theme.snow ? 0.5 : 0.22} />
        ))}
        <path d={sc.tufts} stroke={theme.tuft} strokeWidth="1.1" fill="none" opacity="0.45" strokeLinecap="round" />

        {theme.canyon &&
          geom.rivers.map((r, i) => (
            <g key={`canyon${i}`}>
              <path d={r.d} stroke="#5a3418" strokeWidth="74" fill="none" strokeLinecap="round" opacity="0.5" />
              <path d={r.d} stroke="#8a5a32" strokeWidth="54" fill="none" strokeLinecap="round" opacity="0.65" />
              <path d={r.d} stroke="#a8743f" strokeWidth="38" fill="none" strokeLinecap="round" opacity="0.55" />
            </g>
          ))}

        {sc.ponds.map((d, i) => (
          <g key={`pond${i}`}>
            <path d={d} fill="#2f5450" opacity="0.5" transform="translate(2 3)" />
            <path d={d} fill="#4f8a84" stroke="#2c4a3a" strokeWidth="2" />
            <path d={d} fill="none" stroke="#a8d6c8" strokeWidth="1.2" opacity="0.5" transform="scale(0.96)" style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
          </g>
        ))}
        {sc.reeds && <path d={sc.reeds} stroke="#3c4a1e" strokeWidth="1.4" strokeLinecap="round" fill="none" />}

        {geom.lake && (
          <g>
            <path d={geom.lake} fill="#1f4a63" opacity="0.5" transform="translate(4 6)" />
            <path d={geom.lake} fill="url(#lake)" stroke="#e8dcb4" strokeWidth="6" strokeOpacity="0.55" />
            <path d={geom.lake} fill="none" stroke="#1d4b66" strokeWidth="2" />
          </g>
        )}

        {/* Canopy */}
        <path d={sc.shadows} fill={theme.shadow} opacity={theme.snow ? 0.22 : 0.38} />
        {sc.peaks && (
          <>
            <path d={sc.peaks} fill="#8a8a86" stroke="#4a4a46" strokeWidth="1" strokeLinejoin="round" />
            <path d={sc.peakShade} fill="#5d5d5a" opacity="0.7" />
            <path d={sc.peakSnow} fill="#f4f6f7" />
          </>
        )}
        {sc.crowns.map((d, i) =>
          d ? <path key={`crown${i}`} d={d} fill={theme.crowns[i]} stroke={theme.shadow} strokeOpacity="0.35" strokeWidth="0.8" /> : null,
        )}
        {sc.highlights && <path d={sc.highlights} fill="#fff6d8" opacity="0.16" />}
        {sc.snowCaps && <path d={sc.snowCaps} fill="#ffffff" opacity="0.92" />}

        {/* Rivers */}
        {geom.rivers.map((r, i) => (
          <g key={`river${i}`}>
            <path d={r.d} stroke={theme.river[0]} strokeWidth="24" fill="none" strokeLinecap="round" opacity="0.45" />
            <path d={r.d} stroke={theme.river[1]} strokeWidth="15" fill="none" strokeLinecap="round" />
            <path d={r.d} stroke={theme.river[2]} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.55" transform="translate(-2 -2)" />
          </g>
        ))}

        {/* Roads */}
        {geom.roads.map((p) => (
          <path key={`edge${p.a}-${p.b}`} d={p.d} stroke={theme.path[0]} strokeWidth="14" fill="none" strokeLinecap="round" opacity="0.6" />
        ))}
        {geom.roads.map((p) => (
          <path key={`dirt${p.a}-${p.b}`} d={p.d} stroke={theme.path[1]} strokeWidth="9" fill="none" strokeLinecap="round" />
        ))}
        {geom.roads.map((p) => (
          <path key={`peb${p.a}-${p.b}`} d={p.d} stroke={theme.path[2]} strokeWidth="3.2" fill="none" strokeLinecap="round" strokeDasharray="0.1 13" opacity="0.9" />
        ))}

        <rect x="0" y="0" width={BOARD_W} height={BOARD_H} fill={`url(#vignette-${mapId})`} />
      </g>

      {/* Frame */}
      <rect x="10" y="10" width={BOARD_W - 20} height={BOARD_H - 20} rx="16" fill="none" stroke="#2a1a0c" strokeWidth="6" />
      <rect x="15" y="15" width={BOARD_W - 30} height={BOARD_H - 30} rx="12" fill="none" stroke="#c9a66b" strokeWidth="1.6" opacity="0.8" />
      <FrameCorner x={16} y={16} rot={0} />
      <FrameCorner x={BOARD_W - 16} y={16} rot={90} />
      <FrameCorner x={BOARD_W - 16} y={BOARD_H - 16} rot={180} />
      <FrameCorner x={16} y={BOARD_H - 16} rot={270} />

      {/* Compass rose */}
      <g transform={`translate(${BOARD_W - 52} 52)`} opacity="0.85">
        <circle r="20" fill="#f3e6c4" fillOpacity="0.5" stroke="#5a3d1e" strokeWidth="1.2" />
        <path d="M0 -18 L4 0 L0 18 L-4 0 Z" fill="#5a3d1e" />
        <path d="M-18 0 L0 -4 L18 0 L0 4 Z" fill="#a8844c" />
        <path d="M0 -18 L4 0 L-4 0 Z" fill="#c8562a" />
        <text y="-23" textAnchor="middle" fontSize="9" fontWeight="700" fill="#2a1a0c" fontFamily="Georgia, serif">
          N
        </text>
      </g>

      {/* Map cartouche */}
      <g transform={`translate(${BOARD_W / 2} ${BOARD_H - 18})`}>
        <path d="M-92 -12 H92 L104 0 L92 12 H-92 L-104 0 Z" fill="#f3e6c4" stroke="#5a3d1e" strokeWidth="1.4" />
        <text y="4.5" textAnchor="middle" fontSize="13" fontStyle="italic" fontWeight="700" fill="#3a2715" fontFamily="Georgia, 'Palatino Linotype', serif">
          {spec.name}
        </text>
      </g>
    </svg>
  );
});
MapTerrain.displayName = 'MapTerrain';

/** Thin animated highlights on the water — a separate tiny layer so the terrain never repaints. */
export const WaterShimmer: React.FC<{ mapId: MapId }> = React.memo(({ mapId }) => {
  const geom = terrainGeometry(mapId);
  if (geom.rivers.length === 0 && !geom.lake) return null;
  return (
    <svg viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} className="board-layer board-water fx-ambient" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      {geom.rivers.map((r, i) => (
        <path key={i} d={r.d} className="river-flow" style={{ animationDelay: `${-(i * 0.7) % 3}s` }} />
      ))}
      {geom.lake && (
        <g className="lake-ripples">
          <path d={geom.lake} className="lake-ripple" />
        </g>
      )}
    </svg>
  );
});
WaterShimmer.displayName = 'WaterShimmer';
