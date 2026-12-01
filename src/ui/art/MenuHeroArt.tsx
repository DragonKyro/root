// Menu panorama: a dusk woodland skyline with layered ridges, lanterns and the
// faction crests marching along the foreground. One static SVG (~40 nodes).

import React from 'react';
import { FACTIONS } from '@/game/cards';
import type { FactionId } from '@/game/types';
import { hashStr, r1, seeded, shade } from './core';
import { animalHead } from './pieces';

const W = 1200;
const H = 240;

function ridge(seedKey: string, base: number, amp: number): { d: string; pts: [number, number][] } {
  const rnd = seeded(hashStr(seedKey));
  const pts: [number, number][] = [];
  for (let x = -20; x <= W + 20; x += 60) pts.push([x, base - rnd() * amp]);
  let d = `M-20 ${H} L${pts[0]![0]} ${r1(pts[0]![1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i - 1]!;
    const [x, y] = pts[i]!;
    d += ` Q${r1((px + x) / 2)} ${r1(Math.min(py, y) - amp * 0.25)} ${x} ${r1(y)}`;
  }
  return { d: `${d} L${W + 20} ${H} Z`, pts };
}

function treeline(seedKey: string, pts: [number, number][], size: number, density: number): string {
  const rnd = seeded(hashStr(seedKey));
  let d = '';
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    for (let k = 0; k < density; k++) {
      const t = rnd();
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t + size * 0.4;
      if (rnd() < 0.4) {
        const w = size * (0.5 + rnd() * 0.3);
        const h = size * (1.6 + rnd() * 0.8);
        d += `M${r1(x - w)} ${r1(y)}L${r1(x)} ${r1(y - h)}L${r1(x + w)} ${r1(y)}Z`;
      } else {
        const r = size * (0.55 + rnd() * 0.45);
        d += `M${r1(x - r)} ${r1(y - r * 0.6)}a${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0`;
      }
    }
  }
  return d;
}

const CRESTS: FactionId[] = [
  'marquise', 'eyrie', 'alliance', 'vagabond', 'lizard', 'riverfolk', 'duchy',
  'corvid', 'hundreds', 'keepers', 'diaspora', 'council', 'knaves',
];

export const MenuHeroArt: React.FC = React.memo(() => {
  const far = ridge('hero:far', 150, 50);
  const mid = ridge('hero:mid', 182, 40);
  const near = ridge('hero:near', 214, 26);
  const birds = seeded(hashStr('hero:birds'));
  return (
    <svg className="menu-hero-art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#24162e" />
          <stop offset="45%" stopColor="#7a3524" />
          <stop offset="80%" stopColor="#d9772f" />
          <stop offset="100%" stopColor="#f2b45a" />
        </linearGradient>
        <radialGradient id="hero-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff2c4" />
          <stop offset="35%" stopColor="#ffd27a" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ff9a3c" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hero-fade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#140d07" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#140d07" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill="url(#hero-sky)" />
      <circle cx="880" cy="150" r="150" fill="url(#hero-sun)" />
      <circle cx="880" cy="150" r="38" fill="#ffe8a8" opacity="0.9" />
      {Array.from({ length: 7 }, (_, i) => {
        const x = 560 + birds() * 520;
        const y = 30 + birds() * 70;
        const s = 4 + birds() * 4;
        return <path key={i} d={`M${r1(x - s)} ${r1(y)} q${r1(s / 2)} ${r1(-s / 2)} ${r1(s)} 0 q${r1(s / 2)} ${r1(-s / 2)} ${r1(s)} 0`} stroke="#2a1520" strokeWidth="1.4" fill="none" opacity="0.7" />;
      })}
      <path d={far.d} fill="#8a4430" opacity="0.75" />
      <path d={treeline('hero:t-far', far.pts, 9, 7)} fill="#7a3a28" opacity="0.8" />
      <path d={mid.d} fill="#55291b" />
      <path d={treeline('hero:t-mid', mid.pts, 13, 6)} fill="#4a2417" />
      <path d={near.d} fill="#2a170d" />
      <path d={treeline('hero:t-near', near.pts, 17, 4)} fill="#22130a" />
      {[180, 420, 610, 990, 1110].map((x, i) => (
        <g key={x} transform={`translate(${x} ${near.pts[Math.round((x + 20) / 60)]?.[1] ?? 210})`}>
          <path d="M0 0 V-18" stroke="#1a0e06" strokeWidth="2" />
          <circle cy="-20" r="9" fill="#ffcf6b" opacity="0.25" className="hero-lantern" style={{ animationDelay: `${-i * 0.7}s` }} />
          <rect x="-3" y="-24" width="6" height="7" rx="1.5" fill="#ffd77a" stroke="#1a0e06" strokeWidth="1" />
        </g>
      ))}
      <rect width={W} height={H} fill="url(#hero-fade)" />
      <g transform={`translate(${W - 13 * 44 - 26} ${H - 52})`}>
        {CRESTS.map((f, i) => {
          const base = FACTIONS[f].color;
          return (
            <g key={f} transform={`translate(${i * 44} ${i % 2 ? 6 : 0})`}>
              <g className="hero-crest" style={{ animationDelay: `${0.25 + i * 0.06}s` }}>
                <title>{FACTIONS[f].name}</title>
                <path d="M16 1.6 L28.6 5.8 V15.2 Q28.6 25 16 30.4 Q3.4 25 3.4 15.2 V5.8 Z" fill={base} stroke={shade(base, -0.6)} strokeWidth="1.5" transform="scale(1.15)" />
                <path d="M16 1.6 L28.6 5.8 V15.2 Q28.6 25 16 30.4 Q3.4 25 3.4 15.2 V5.8 Z" fill="url(#gloss)" transform="scale(1.15)" />
                <g transform="translate(2.2 0.8) scale(1.03)">{animalHead(f, '#fff6e4', base)}</g>
              </g>
            </g>
          );
        })}
      </g>
    </svg>
  );
});
MenuHeroArt.displayName = 'MenuHeroArt';
