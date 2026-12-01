// Original woodland piece art: animal crests, warrior chips, building tiles,
// token chits and item glyphs. All pure SVG fragments (no <svg> wrapper) so the
// same art is reused by tiny UI icons and by the board itself.

import React from 'react';
import type { BuildingType, FactionId, ItemType, PlotType, RelicType, TokenType } from '@/game/types';
import { FACTIONS } from '@/game/cards';
import { inkOn, shade } from './core';
import { SUIT_TONES } from './ArtDefs';

const INK = '#2a1d12';
const CREAM = '#fff6e4';
const GOLD = '#f2c14e';

type Eyes = { l: [number, number]; r: [number, number]; rx?: number; ry?: number; fill?: string };
const eyes = ({ l, r, rx = 1.25, ry = 1.45, fill = INK }: Eyes) => (
  <>
    <ellipse cx={l[0]} cy={l[1]} rx={rx} ry={ry} fill={fill} />
    <ellipse cx={r[0]} cy={r[1]} rx={rx} ry={ry} fill={fill} />
    <circle cx={l[0] + 0.4} cy={l[1] - 0.5} r={0.4} fill="#fff" opacity="0.85" />
    <circle cx={r[0] + 0.4} cy={r[1] - 0.5} r={0.4} fill="#fff" opacity="0.85" />
  </>
);

/**
 * Animal head glyph in a 32×32 box, centred on (16,16). `fg` is the main fill
 * (cream on crests), `base` the faction colour (used for inner details).
 */
export function animalHead(faction: FactionId, fg = CREAM, base = FACTIONS[faction]?.color ?? '#888'): React.ReactNode {
  const deep = shade(base, -0.45);
  switch (faction) {
    case 'marquise':
      return (
        <g>
          <path d="M8.2 8.4 L11.8 12.6 Q16 11.2 20.2 12.6 L23.8 8.4 L24 17 Q23.2 23.6 16 24.8 Q8.8 23.6 8 17 Z" fill={fg} />
          <path d="M9.6 10.6 L11.4 12.8 L10.2 13.6 Z M22.4 10.6 L20.6 12.8 L21.8 13.6 Z" fill={deep} opacity="0.55" />
          {eyes({ l: [12.6, 17], r: [19.4, 17], rx: 1.5, ry: 1.1 })}
          <path d="M14.9 20 L17.1 20 L16 21.4 Z" fill={deep} />
          <path d="M9.4 20.4 L13 20.8 M9.6 22.2 L13 21.6 M22.6 20.4 L19 20.8 M22.4 22.2 L19 21.6" stroke={deep} strokeWidth="0.55" opacity="0.7" />
        </g>
      );
    case 'eyrie':
      return (
        <g>
          <path d="M12.4 10 L11 5.2 L14.6 8.8 L16 4 L17.4 8.8 L21 5.2 L19.6 10 Z" fill={fg} />
          <path d="M9.6 16 Q9.6 9.6 16 9.2 Q22.4 9.6 22.4 16 Q22.2 22 16 24 Q9.8 22 9.6 16 Z" fill={fg} />
          {eyes({ l: [13, 15.2], r: [19, 15.2] })}
          <path d="M13.8 17.2 L18.2 17.2 L16 21.8 Z" fill={GOLD} stroke={shade(GOLD, -0.4)} strokeWidth="0.5" />
        </g>
      );
    case 'alliance':
      return (
        <g>
          <circle cx="10" cy="10.6" r="4.4" fill={fg} />
          <circle cx="22" cy="10.6" r="4.4" fill={fg} />
          <circle cx="10" cy="10.6" r="2.2" fill={base} opacity="0.55" />
          <circle cx="22" cy="10.6" r="2.2" fill={base} opacity="0.55" />
          <path d="M9.4 15.4 Q16 9.4 22.6 15.4 Q21.8 21.8 16 24.6 Q10.2 21.8 9.4 15.4 Z" fill={fg} />
          {eyes({ l: [13.2, 17], r: [18.8, 17] })}
          <circle cx="16" cy="22.4" r="1.1" fill={deep} />
        </g>
      );
    case 'vagabond':
    case 'vagabond2':
      return (
        <g>
          <path d="M8.6 9.4 L12 12.4 Q16 11.2 20 12.4 L23.4 9.4 L23.2 17.6 Q22.2 23.4 16 24.8 Q9.8 23.4 8.8 17.6 Z" fill={fg} />
          <path d="M9.4 15 Q16 12.2 22.6 15 L21.8 18.6 Q16 16.6 10.2 18.6 Z" fill={INK} opacity="0.88" />
          {eyes({ l: [13, 16.2], r: [19, 16.2], fill: CREAM, rx: 1.1, ry: 1.1 })}
          <ellipse cx="16" cy="21.6" rx="1.4" ry="1" fill={INK} />
        </g>
      );
    case 'lizard':
      return (
        <g>
          <path d="M12.2 12 L12.8 7.2 L14.8 10.2 L16 5.8 L17.2 10.2 L19.2 7.2 L19.8 12 Z" fill={GOLD} opacity="0.95" />
          <path d="M9.6 22.4 Q8.6 13.6 16 10.4 Q23.4 13.6 22.4 22.4 Q16 25.4 9.6 22.4 Z" fill={fg} />
          <ellipse cx="12.8" cy="17" rx="1.7" ry="1.9" fill={GOLD} stroke={INK} strokeWidth="0.5" />
          <ellipse cx="19.2" cy="17" rx="1.7" ry="1.9" fill={GOLD} stroke={INK} strokeWidth="0.5" />
          <ellipse cx="12.8" cy="17" rx="0.45" ry="1.5" fill={INK} />
          <ellipse cx="19.2" cy="17" rx="0.45" ry="1.5" fill={INK} />
          <path d="M12.6 21.6 Q16 23 19.4 21.6" stroke={deep} strokeWidth="0.7" fill="none" />
        </g>
      );
    case 'riverfolk':
      return (
        <g>
          <circle cx="10.4" cy="11.2" r="2.1" fill={fg} />
          <circle cx="21.6" cy="11.2" r="2.1" fill={fg} />
          <path d="M8.8 16 Q8.8 10.2 16 10.2 Q23.2 10.2 23.2 16 Q23.2 22.8 16 23.8 Q8.8 22.8 8.8 16 Z" fill={fg} />
          <ellipse cx="16" cy="19.6" rx="4.4" ry="3" fill={base} opacity="0.25" />
          {eyes({ l: [12.8, 15.4], r: [19.2, 15.4] })}
          <ellipse cx="16" cy="18.6" rx="1.6" ry="1.1" fill={INK} />
          <path d="M9.6 19 L13.6 19.6 M9.8 21 L13.6 20.4 M22.4 19 L18.4 19.6 M22.2 21 L18.4 20.4" stroke={deep} strokeWidth="0.5" />
        </g>
      );
    case 'duchy':
      return (
        <g>
          <path d="M11.4 10.4 L12.4 6 L14.6 8.6 L16 5.2 L17.4 8.6 L19.6 6 L20.6 10.4 Z" fill={GOLD} stroke={shade(GOLD, -0.4)} strokeWidth="0.5" />
          <path d="M8.4 15 Q16 9 23.6 15 Q22.8 19.8 18.2 21.8 L16 25.6 L13.8 21.8 Q9.2 19.8 8.4 15 Z" fill={fg} />
          <ellipse cx="12.6" cy="16" rx="0.9" ry="0.7" fill={INK} />
          <ellipse cx="19.4" cy="16" rx="0.9" ry="0.7" fill={INK} />
          <circle cx="16" cy="25" r="1.5" fill="#e7899a" stroke={deep} strokeWidth="0.4" />
        </g>
      );
    case 'corvid':
      return (
        <g>
          <path d="M14.4 10 L15 5.6 L16.4 8.6 L18.6 6 L17.8 10.4 Z" fill={fg} />
          <path d="M9.8 16 Q9.8 9.8 16 9.4 Q22.2 9.8 22.2 16 Q21.8 21 16 22.4 Q10.2 21 9.8 16 Z" fill={fg} />
          {eyes({ l: [13, 15.2], r: [19, 15.2], fill: '#5b2a7a' })}
          <path d="M14.2 17 L17.8 17 L16 25 Z" fill="#3a3340" />
        </g>
      );
    case 'hundreds':
      return (
        <g>
          <ellipse cx="10.4" cy="11" rx="3.2" ry="3.8" fill={fg} />
          <ellipse cx="21.6" cy="11" rx="3.2" ry="3.8" fill={fg} />
          <ellipse cx="10.4" cy="11" rx="1.6" ry="2" fill={base} opacity="0.5" />
          <ellipse cx="21.6" cy="11" rx="1.6" ry="2" fill={base} opacity="0.5" />
          <path d="M9.2 15.2 Q16 9.6 22.8 15.2 Q21.2 20.2 17.6 22.2 L16 25.6 L14.4 22.2 Q10.8 20.2 9.2 15.2 Z" fill={fg} />
          <path d="M12.2 12.4 L13.2 9.4 L16 11.2 L18.8 9.4 L19.8 12.4 Z" fill={GOLD} stroke={shade(GOLD, -0.4)} strokeWidth="0.5" />
          {eyes({ l: [13.2, 16.6], r: [18.8, 16.6], fill: '#7a1010', rx: 1.1, ry: 1.1 })}
          <circle cx="16" cy="25" r="1.1" fill={INK} />
        </g>
      );
    case 'keepers':
      return (
        <g>
          <circle cx="10.6" cy="11.4" r="2" fill={INK} opacity="0.85" />
          <circle cx="21.4" cy="11.4" r="2" fill={INK} opacity="0.85" />
          <path d="M9 11.6 Q16 8 23 11.6 L22.4 18.4 Q20 23.8 16 25.2 Q12 23.8 9.6 18.4 Z" fill={fg} />
          <path d="M11 12 Q12.4 16 14 23 L12.2 22 Q10 18 9.6 13 Z M21 12 Q19.6 16 18 23 L19.8 22 Q22 18 22.4 13 Z" fill={INK} opacity="0.85" />
          {eyes({ l: [12.4, 16.4], r: [19.6, 16.4], fill: CREAM, rx: 0.9, ry: 0.9 })}
          <ellipse cx="16" cy="23.2" rx="1.3" ry="0.9" fill={INK} />
        </g>
      );
    case 'diaspora':
      return (
        <g>
          <path d="M7.4 17.4 Q7.4 12.4 11 11.8 Q11.8 8 14.2 10.6 Q16 10 17.8 10.6 Q20.2 8 21 11.8 Q24.6 12.4 24.6 17.4 Q23.8 23.2 16 23.6 Q8.2 23.2 7.4 17.4 Z" fill={fg} />
          <circle cx="12.4" cy="10.8" r="1.9" fill={CREAM} stroke={deep} strokeWidth="0.4" />
          <circle cx="19.6" cy="10.8" r="1.9" fill={CREAM} stroke={deep} strokeWidth="0.4" />
          <circle cx="12.6" cy="10.8" r="1.1" fill={INK} />
          <circle cx="19.4" cy="10.8" r="1.1" fill={INK} />
          <path d="M11 18.4 Q16 21.6 21 18.4" stroke={deep} strokeWidth="0.9" fill="none" strokeLinecap="round" />
          <circle cx="10.4" cy="16.8" r="0.9" fill={base} opacity="0.4" />
          <circle cx="21.6" cy="16.8" r="0.9" fill={base} opacity="0.4" />
        </g>
      );
    case 'council':
      return (
        <g>
          <path d="M7.6 6.8 L12.6 12 Q16 11 19.4 12 L24.4 6.8 L23.2 16.4 Q22 22.8 16 24.2 Q10 22.8 8.8 16.4 Z" fill={fg} />
          <path d="M9.4 9.4 L11.6 12.2 L10.2 13 Z M22.6 9.4 L20.4 12.2 L21.8 13 Z" fill={base} opacity="0.5" />
          {eyes({ l: [12.8, 16.4], r: [19.2, 16.4], fill: '#6a2c10' })}
          <path d="M13.2 20.4 Q16 21.8 18.8 20.4" stroke={INK} strokeWidth="0.8" fill="none" />
          <path d="M14.2 20.8 L14.8 22.2 L15.3 21 Z M17.8 20.8 L17.2 22.2 L16.7 21 Z" fill="#fff" />
        </g>
      );
    case 'knaves':
      return (
        <g>
          <path d="M9.2 12.8 L10.8 8.8 L13.4 11.6 Q16 10.8 18.6 11.6 L21.2 8.8 L22.8 12.8 Q23.6 19 16 24.6 Q8.4 19 9.2 12.8 Z" fill="#2c2824" stroke={fg} strokeWidth="0.6" />
          <path d="M14.4 11.2 Q16 10.6 17.6 11.2 L16.9 19.6 L16 20.6 L15.1 19.6 Z" fill={fg} />
          {eyes({ l: [12.6, 15.6], r: [19.4, 15.6], fill: CREAM, rx: 1, ry: 1.1 })}
          <circle cx="16" cy="22" r="1" fill={fg} />
        </g>
      );
    default:
      return <circle cx="16" cy="16" r="7" fill={fg} />;
  }
}

/** A stack of warrior discs with the faction crest and a count bubble. Centre (0,0), ~30 wide. */
export const WarriorChip: React.FC<{ faction: FactionId; count: number; badge?: string; hireling?: boolean }> = ({
  faction,
  count,
  badge,
  hireling,
}) => {
  const color = hireling ? '#8d8576' : (FACTIONS[faction]?.color ?? '#777');
  const rim = shade(color, -0.5);
  const layers = Math.min(3, Math.max(1, count));
  return (
    <g>
      <ellipse cx="0" cy="12.5" rx="14" ry="4" fill="url(#drop-shadow)" />
      {Array.from({ length: layers - 1 }).map((_, i) => (
        <circle key={i} cx="0" cy={4 - i * 2.2 + 2.2 * (layers - 2)} r="12.5" fill={shade(color, -0.25)} stroke={rim} strokeWidth="1.2" />
      ))}
      <circle cx="0" cy="0" r="12.5" fill={color} stroke={rim} strokeWidth="1.4" />
      <circle cx="0" cy="0" r="12.5" fill="url(#dome)" />
      <g transform="translate(-11.2 -11.6) scale(0.7)">{animalHead(faction, CREAM, color)}</g>
      {count > 1 && (
        <g transform="translate(10 8)">
          <circle r="6.6" fill="#fff6e4" stroke={rim} strokeWidth="1.2" />
          <text y="2.9" textAnchor="middle" fontSize="8.6" fontWeight="800" fill={INK} fontFamily="Georgia, serif">
            {count}
          </text>
        </g>
      )}
      {badge && (
        <g transform="translate(-10 -9)">
          <circle r="5.6" fill={GOLD} stroke="#6b4a0c" strokeWidth="1" />
          <text y="2.6" textAnchor="middle" fontSize="7" fontWeight="900" fill="#3b2606">
            {badge}
          </text>
        </g>
      )}
    </g>
  );
};

/** The Vagabond pawn (tall meeple). Centre (0,0), feet at y≈13. */
export const PawnGlyph: React.FC<{ faction: FactionId; scale?: number }> = ({ faction, scale = 1 }) => {
  const color = FACTIONS[faction]?.color ?? '#777';
  const rim = shade(color, -0.55);
  return (
    <g transform={`scale(${scale})`}>
      <ellipse cx="0" cy="13.5" rx="11" ry="3.5" fill="url(#drop-shadow)" />
      <path
        d="M0 -16 C6 -16 7.5 -10.5 5.6 -7 C10.5 -5.5 12 -1 12 4 L12 12 Q12 13.5 10.5 13.5 L-10.5 13.5 Q-12 13.5 -12 12 L-12 4 C-12 -1 -10.5 -5.5 -5.6 -7 C-7.5 -10.5 -6 -16 0 -16 Z"
        fill={color}
        stroke={rim}
        strokeWidth="1.4"
      />
      <path
        d="M0 -16 C6 -16 7.5 -10.5 5.6 -7 C10.5 -5.5 12 -1 12 4 L12 12 Q12 13.5 10.5 13.5 L-10.5 13.5 Q-12 13.5 -12 12 L-12 4 C-12 -1 -10.5 -5.5 -5.6 -7 C-7.5 -10.5 -6 -16 0 -16 Z"
        fill="url(#gloss)"
      />
      <path d="M-5.4 -12 Q0 -14 5.4 -12 L5 -9.6 Q0 -11 -5 -9.6 Z" fill={INK} opacity="0.85" />
      <circle cx="-2.4" cy="-11" r="0.9" fill={CREAM} />
      <circle cx="2.4" cy="-11" r="0.9" fill={CREAM} />
      <path d="M-8 2 L8 2" stroke={shade(color, -0.3)} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M6 -2 L10.5 -9" stroke="#6b4a2a" strokeWidth="1.6" strokeLinecap="round" />
      {faction === 'vagabond2' && (
        <text y="10" textAnchor="middle" fontSize="7" fontWeight="900" fill={CREAM}>
          II
        </text>
      )}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Building tiles (22×22 centred on 0,0)

const suitOf = (t: string): 'fox' | 'rabbit' | 'mouse' | null =>
  t.endsWith('_fox') ? 'fox' : t.endsWith('_rabbit') ? 'rabbit' : t.endsWith('_mouse') ? 'mouse' : null;

function buildingGlyph(type: BuildingType, ink: string): React.ReactNode {
  const suit = suitOf(type);
  const suitFill = suit ? SUIT_TONES[suit]![1] : GOLD;
  if (type === 'sawmill') {
    const teeth: string[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const a2 = a + Math.PI / 12;
      teeth.push(`${(Math.cos(a) * 7).toFixed(2)},${(Math.sin(a) * 7).toFixed(2)}`);
      teeth.push(`${(Math.cos(a2) * 5).toFixed(2)},${(Math.sin(a2) * 5).toFixed(2)}`);
    }
    return (
      <>
        <polygon points={teeth.join(' ')} fill={ink} />
        <circle r="2" fill={shade(ink, -0.6)} opacity="0.5" />
      </>
    );
  }
  if (type === 'workshop')
    return (
      <>
        <path d="M-6.5 -6 H3 Q5.5 -6 5.5 -3.4 V-2 H-6.5 Z" fill={ink} />
        <rect x="-2.3" y="-2.2" width="3" height="9.2" rx="1" fill={ink} />
        <path d="M3.5 2.5 L7 6" stroke={ink} strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
      </>
    );
  if (type === 'recruiter')
    return (
      <>
        <path d="M-4.5 -7 V7" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
        <path d="M-3.8 -6.5 L6.5 -3.6 L-3.8 -0.6 Z" fill={ink} />
        <path d="M-7 7 H-2" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
      </>
    );
  if (type === 'roost')
    return (
      <>
        <path d="M-6.8 -1 L0 -7.2 L6.8 -1 Z" fill={ink} />
        <rect x="-5" y="-1" width="10" height="7.6" fill={ink} opacity="0.88" />
        <circle cx="0" cy="2.4" r="2" fill={shade(ink, -0.7)} opacity="0.6" />
        <path d="M-7.5 6.8 Q0 3.6 7.5 6.8" stroke={ink} strokeWidth="1.2" fill="none" />
      </>
    );
  if (type.startsWith('base_'))
    return (
      <>
        <path d="M-6.5 7 V-0.8 L0 -7 L6.5 -0.8 V7 Z" fill={ink} />
        <circle cx="0" cy="1.8" r="3.1" fill={suitFill} stroke={shade(suitFill, -0.5)} strokeWidth="0.8" />
      </>
    );
  if (type.startsWith('garden_'))
    return (
      <>
        <path d="M0 7 V-1" stroke={ink} strokeWidth="1.5" />
        <path d="M0 3 Q-6 2 -5.6 -2 Q-1.6 -1.4 0 3 Z M0 4 Q6 3 5.6 -1 Q1.6 -0.4 0 4 Z" fill={ink} />
        <circle cx="0" cy="-3.6" r="3.4" fill={suitFill} stroke={ink} strokeWidth="1" />
        <circle cx="0" cy="-3.6" r="1.1" fill={ink} />
      </>
    );
  if (type === 'citadel')
    return (
      <>
        <path d="M-6 7 V-3.8 H-6 V-7 H-3.6 V-5 H-1.2 V-7 H1.2 V-5 H3.6 V-7 H6 V7 Z" fill={ink} />
        <path d="M-1.8 7 V2.6 Q0 0.6 1.8 2.6 V7 Z" fill={shade(ink, -0.7)} opacity="0.6" />
      </>
    );
  if (type === 'market')
    return (
      <>
        <path d="M-7 -2.6 L-5.6 -7 H5.6 L7 -2.6 Z" fill={ink} />
        <path d="M-7 -2.6 Q-5.25 0 -3.5 -2.6 Q-1.75 0 0 -2.6 Q1.75 0 3.5 -2.6 Q5.25 0 7 -2.6" fill={ink} />
        <rect x="-5.6" y="-0.6" width="11.2" height="7.4" fill={ink} opacity="0.78" />
        <circle cx="0" cy="3.4" r="1.9" fill={GOLD} />
      </>
    );
  if (type === 'stronghold')
    return (
      <path
        d="M-7 7 V-2 L-5.6 -6.4 L-4.2 -2 V-3.4 L-2.8 -7.4 L-1.4 -3.4 V-2.4 L0 -6.8 L1.4 -2.4 V-3.4 L2.8 -7.4 L4.2 -3.4 V-2 L5.6 -6.4 L7 -2 V7 Z"
        fill={ink}
      />
    );
  if (type.startsWith('waystation_')) {
    const relic = type.replace('waystation_', '') as RelicType;
    return (
      <>
        <path d="M-6 7 H6" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
        <path d="M0 7 V-1" stroke={ink} strokeWidth="1.4" />
        <g transform="translate(0 -3) scale(0.62)">{relicGlyph(relic, ink)}</g>
      </>
    );
  }
  return <circle r="4" fill={ink} />;
}

export const BuildingTile: React.FC<{ type: BuildingType; owner: FactionId; size?: number }> = ({ type, owner, size = 22 }) => {
  const color = FACTIONS[owner]?.color ?? '#777';
  const rim = shade(color, -0.5);
  const ink = inkOn(color);
  const k = size / 22;
  return (
    <g transform={k !== 1 ? `scale(${k})` : undefined}>
      <rect x="-11" y="-9" width="22" height="22" rx="4" fill="#000" opacity="0.28" />
      <rect x="-11" y="-11" width="22" height="22" rx="4" fill={color} stroke={rim} strokeWidth="1.4" />
      <rect x="-11" y="-11" width="22" height="22" rx="4" fill="url(#gloss)" />
      <rect x="-8.6" y="-8.6" width="17.2" height="17.2" rx="2.6" fill="none" stroke={ink} strokeOpacity="0.22" strokeWidth="0.8" />
      {buildingGlyph(type, ink)}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Token chits (r≈10 centred on 0,0)

export function relicGlyph(type: RelicType, ink: string): React.ReactNode {
  if (type === 'figure')
    return (
      <>
        <circle cx="0" cy="-5" r="2.8" fill={ink} />
        <path d="M-3.6 7 L-2.6 -1.4 Q0 -3 2.6 -1.4 L3.6 7 Z" fill={ink} />
        <rect x="-5" y="6" width="10" height="2" rx="0.6" fill={ink} />
      </>
    );
  if (type === 'tablet')
    return (
      <>
        <path d="M-5 8 V-4 Q-5 -8 0 -8 Q5 -8 5 -4 V8 Z" fill={ink} />
        <path d="M-2.6 -3 H2.6 M-2.6 0 H2.6 M-2.6 3 H1.4" stroke={shade(ink, -0.7)} strokeOpacity="0.6" strokeWidth="1" />
      </>
    );
  return (
    <>
      <path d="M0 -7.6 L6 -2.6 L0 7.6 L-6 -2.6 Z" fill={ink} />
      <path d="M-6 -2.6 H6 M0 -7.6 L-2.4 -2.6 L0 7.6 L2.4 -2.6 Z" stroke={shade(ink, -0.6)} strokeOpacity="0.55" strokeWidth="0.7" fill="none" />
    </>
  );
}

function plotGlyph(type: PlotType | undefined, faceUp: boolean, ink: string): React.ReactNode {
  if (!faceUp || !type)
    return (
      <>
        <path d="M-1 7 Q-4 1 -1.6 -4 Q0.6 -7.6 4.2 -7.6 Q2.6 -2.6 2.4 1.4 Q2 5 -1 7 Z" fill={ink} />
        <path d="M-1 7 Q0.4 0 3.6 -6.4" stroke={shade(ink, -0.6)} strokeOpacity="0.6" strokeWidth="0.7" fill="none" />
      </>
    );
  if (type === 'bomb')
    return (
      <>
        <circle cx="-0.8" cy="1.6" r="5.4" fill={ink} />
        <path d="M2.6 -2.6 Q4.4 -5.6 6.6 -5" stroke={ink} strokeWidth="1.3" fill="none" />
        <circle cx="6.8" cy="-5.4" r="1.4" fill={GOLD} />
      </>
    );
  if (type === 'snare')
    return (
      <>
        <circle cx="0" cy="-1" r="4.6" stroke={ink} strokeWidth="1.8" fill="none" />
        <path d="M0 3.6 V7.6 M-2.6 7.6 H2.6" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
      </>
    );
  if (type === 'extortion')
    return (
      <>
        <path d="M-2.4 -5.6 L2.4 -5.6 L1.4 -3.6 Q6.4 -1 5.6 3.6 Q5 7.4 0 7.4 Q-5 7.4 -5.6 3.6 Q-6.4 -1 -1.4 -3.6 Z" fill={ink} />
        <text y="4.6" textAnchor="middle" fontSize="6.4" fontWeight="900" fill={shade(ink, -0.8)} opacity="0.7">
          ¤
        </text>
      </>
    );
  return (
    <path d="M-6 -6 L6 6 M6 -6 L-6 6 M-6 -6 L-3.6 -6 M-6 -6 L-6 -3.6 M6 -6 L3.6 -6 M6 -6 L6 -3.6" stroke={ink} strokeWidth="1.8" strokeLinecap="round" />
  );
}

export const TokenChit: React.FC<{
  type: TokenType;
  owner: FactionId;
  faceUp?: boolean;
  plotType?: PlotType;
  relicType?: RelicType;
  relicValue?: number;
  relicFaceUp?: boolean;
}> = ({ type, owner, faceUp, plotType, relicType, relicValue, relicFaceUp }) => {
  let fill = FACTIONS[owner]?.color ?? '#555';
  let glyph: React.ReactNode = null;
  let ring: string | null = null;
  if (type === 'wood') fill = '#9a6a38';
  if (type === 'relic' || type === 'scorched_earth') fill = type === 'relic' ? '#8d969e' : '#3a2a22';
  if (type === 'tunnel') fill = '#7b5434';
  const ink = inkOn(fill);
  switch (type) {
    case 'keep':
      glyph = (
        <path d="M-5.6 6 V-2 H-5.6 V-5.6 H-3.4 V-3.6 H-1.1 V-5.6 H1.1 V-3.6 H3.4 V-5.6 H5.6 V6 Z M-1.6 6 V2 Q0 0.4 1.6 2 V6 Z" fill={ink} fillRule="evenodd" />
      );
      break;
    case 'wood':
      glyph = (
        <>
          <circle r="6.4" fill="#d9a865" stroke="#6e4520" strokeWidth="1" />
          <circle r="4.2" fill="none" stroke="#a87437" strokeWidth="0.8" />
          <circle r="2" fill="none" stroke="#a87437" strokeWidth="0.8" />
          <path d="M0.6 -6 L1.4 -2.6" stroke="#6e4520" strokeWidth="0.8" />
        </>
      );
      break;
    case 'sympathy':
      glyph = <path d="M0 6.6 C-7.4 1.4 -6.6 -5.6 -2.6 -5.6 C-1.2 -5.6 -0.4 -4.6 0 -3.6 C0.4 -4.6 1.2 -5.6 2.6 -5.6 C6.6 -5.6 7.4 1.4 0 6.6 Z" fill={ink} />;
      break;
    case 'tradepost_fox':
    case 'tradepost_rabbit':
    case 'tradepost_mouse': {
      ring = SUIT_TONES[type.replace('tradepost_', '')]![1];
      glyph = (
        <>
          <circle cx="0" cy="-4.4" r="1.7" fill="none" stroke={ink} strokeWidth="1.3" />
          <path d="M0 -2.6 V5.6 M-3.6 -0.6 H3.6 M-5.4 2 Q-4.6 6.4 0 6.4 Q4.6 6.4 5.4 2" stroke={ink} strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </>
      );
      break;
    }
    case 'tunnel':
      glyph = (
        <>
          <ellipse cx="0" cy="1.2" rx="6.4" ry="4.6" fill="#2a1a0e" />
          <path d="M-6.4 1.2 Q0 -6.4 6.4 1.2" stroke="#c79a62" strokeWidth="1.2" fill="none" />
        </>
      );
      break;
    case 'plot':
      glyph = plotGlyph(plotType, Boolean(faceUp), ink);
      break;
    case 'mob':
      glyph = (
        <>
          <path d="M-0.6 7 L-1.4 0 H1.4 L0.6 7 Z" fill={ink} />
          <path d="M0 -7.4 Q5 -3 3.4 0 Q2.6 1 0 1 Q-2.6 1 -3.4 0 Q-5 -3 0 -7.4 Z" fill="#ffb347" stroke={ink} strokeWidth="0.7" />
        </>
      );
      break;
    case 'relic':
      glyph = relicFaceUp && relicValue ? (
        <>
          <g transform="translate(-2.4 0) scale(0.7)">{relicGlyph(relicType ?? 'figure', '#2b3036')}</g>
          <text x="4.6" y="3.4" textAnchor="middle" fontSize="7.4" fontWeight="900" fill="#2b3036">
            {relicValue}
          </text>
        </>
      ) : (
        <g transform="scale(0.78)">{relicGlyph(relicType ?? 'figure', '#2b3036')}</g>
      );
      break;
    case 'enclave_peaceful':
    case 'enclave_militant':
      glyph = (
        <>
          <path d="M0 0 L6.6 -2 A7 7 0 1 1 1.6 -6.8 Z" fill="#7cc35a" stroke="#2c5a1c" strokeWidth="0.8" />
          {type === 'enclave_militant' && <path d="M-5 6 L5 -6 M5 -6 L2.4 -5.4 M5 -6 L4.4 -3.4" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />}
        </>
      );
      break;
    case 'assembly_closed':
    case 'assembly_governing':
      glyph =
        type === 'assembly_closed' ? (
          <path d="M-7 6 L0 -6.6 L7 6 Z M0 -6.6 V6" stroke={ink} strokeWidth="1.1" fill={ink} fillOpacity="0.85" />
        ) : (
          <>
            <path d="M-7 6 L0 -5.4 L7 6 Z" fill={ink} fillOpacity="0.85" />
            <path d="M-2.4 6 L0 1.4 L2.4 6 Z" fill={fill} />
            <path d="M0 -5.4 V-8.6 L3.6 -7.6 L0 -6.6" fill={GOLD} stroke={ink} strokeWidth="0.5" />
          </>
        );
      break;
    case 'acclaim':
      glyph = (
        <>
          <path d="M0 -6.6 L1.9 -2 L6.6 -1.8 L3 1.2 L4.2 6 L0 3.3 L-4.2 6 L-3 1.2 L-6.6 -1.8 L-1.9 -2 Z" fill={GOLD} stroke={shade(GOLD, -0.5)} strokeWidth="0.6" />
        </>
      );
      break;
    case 'scorched_earth':
      glyph = <path d="M0 -7 Q6 -1.6 4 3 Q2.8 6.4 0 6.4 Q-2.8 6.4 -4 3 Q-5 0 -2 -2.4 Q-2 0 0 0.6 Q-1 -3.6 0 -7 Z" fill="#ff8a3c" />;
      break;
    default:
      glyph = <circle r="3" fill={ink} />;
  }
  const rim = shade(fill, -0.5);
  return (
    <g>
      <ellipse cx="0" cy="9" rx="9.6" ry="2.8" fill="url(#drop-shadow)" />
      <circle r="10" fill={fill} stroke={rim} strokeWidth="1.3" />
      {ring && <circle r="8.4" fill="none" stroke={ring} strokeWidth="1.8" />}
      <circle r="10" fill="url(#dome)" />
      {glyph}
    </g>
  );
};

// ---------------------------------------------------------------------------
// Item glyphs (28×28 box)

export function itemGlyph(item: ItemType, ink: string, accent: string): React.ReactNode {
  switch (item) {
    case 'boot':
      return (
        <>
          <path d="M9.6 4.6 H15.6 V14.6 L21.6 17 Q23.4 17.8 23.4 19.8 V22.4 H8.4 Q7.2 22.4 7.2 21.2 V16.8 Q9.6 15.2 9.6 12.6 Z" fill={ink} />
          <path d="M7.2 20.6 H23.4" stroke={accent} strokeWidth="1.2" />
          <path d="M11.4 8 H14.2 M11.4 10.6 H14.2" stroke={accent} strokeWidth="1" strokeLinecap="round" />
        </>
      );
    case 'bag':
      return (
        <>
          <path d="M10.4 8.8 Q8.4 6 10.8 4.8 L14 6.8 L17.2 4.8 Q19.6 6 17.6 8.8 Q22.8 12.4 22 18.4 Q21.2 23.2 14 23.2 Q6.8 23.2 6 18.4 Q5.2 12.4 10.4 8.8 Z" fill={ink} />
          <path d="M10.2 9.4 Q14 10.8 17.8 9.4" stroke={accent} strokeWidth="1.3" fill="none" />
          <circle cx="14" cy="16.4" r="2.2" fill={accent} opacity="0.55" />
        </>
      );
    case 'crossbow':
      return (
        <>
          <path d="M5 11.4 Q14 4.4 23 11.4" stroke={ink} strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <path d="M5 11.4 L14 15.6 L23 11.4" stroke={accent} strokeWidth="0.9" fill="none" />
          <rect x="12.7" y="5" width="2.6" height="18.6" rx="1" fill={ink} />
          <path d="M14 3.4 L16 6.4 H12 Z" fill={ink} />
          <rect x="11.6" y="18.4" width="4.8" height="2.2" rx="0.8" fill={accent} />
        </>
      );
    case 'hammer':
      return (
        <>
          <path d="M5.6 5.8 H17.6 Q20.2 5.8 20.2 8.6 V10.4 H5.6 Z" fill={ink} />
          <rect x="11.4" y="10.2" width="3.4" height="13.4" rx="1.2" fill={ink} />
          <path d="M5.6 8 H20.2" stroke={accent} strokeWidth="0.8" opacity="0.7" />
          <rect x="11.4" y="18" width="3.4" height="1.4" fill={accent} opacity="0.6" />
        </>
      );
    case 'sword':
      return (
        <>
          <path d="M14 3 L16.2 5.8 V16.8 H11.8 V5.8 Z" fill={ink} />
          <path d="M14 5 V16" stroke={accent} strokeWidth="0.8" opacity="0.7" />
          <path d="M8.4 16.8 H19.6 V19 H8.4 Z" fill={ink} />
          <rect x="12.9" y="19" width="2.2" height="4.2" fill={ink} />
          <circle cx="14" cy="24" r="1.6" fill={accent} />
        </>
      );
    case 'tea':
      return (
        <>
          <path d="M10.2 8.6 Q9 6.6 10.6 5 M14.2 8.6 Q13 6.6 14.6 5" stroke={ink} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.7" />
          <path d="M5.8 10.8 H19.6 V14.8 Q19.6 21 12.7 21 Q5.8 21 5.8 14.8 Z" fill={ink} />
          <path d="M19.4 12.2 Q23.4 12.2 23.4 15.4 Q23.4 18.2 19 18.2" stroke={ink} strokeWidth="1.8" fill="none" />
          <ellipse cx="12.7" cy="22.4" rx="8.4" ry="1.7" fill={ink} />
          <path d="M8 13.6 Q12.7 15.2 17.4 13.6" stroke={accent} strokeWidth="1" fill="none" />
        </>
      );
    case 'coins':
      return (
        <>
          <circle cx="16.6" cy="11.6" r="5.8" fill={ink} />
          <circle cx="16.6" cy="11.6" r="3.8" fill="none" stroke={accent} strokeWidth="1" />
          <circle cx="10.4" cy="17.4" r="5.8" fill={ink} stroke={accent} strokeWidth="0.8" />
          <circle cx="10.4" cy="17.4" r="3.8" fill="none" stroke={accent} strokeWidth="1" />
          <path d="M10.4 15.4 V19.4" stroke={accent} strokeWidth="1.2" />
        </>
      );
    case 'torch':
      return (
        <>
          <path d="M12.4 13 L15.6 13 L14.6 24.2 H13.4 Z" fill={ink} />
          <path d="M14 3.2 Q19.4 8 17.8 11.6 Q17 13.6 14 13.6 Q11 13.6 10.2 11.6 Q8.6 8 14 3.2 Z" fill="#f08a2e" />
          <path d="M14 6.6 Q16.6 9.4 15.6 11.4 Q15 12.4 14 12.4 Q13 12.4 12.4 11.4 Q11.4 9.4 14 6.6 Z" fill="#ffd36b" />
        </>
      );
    case 'club':
      return (
        <>
          <path d="M12 24.4 L10.6 12.6 Q9.6 4.8 14 4.4 Q18.4 4.8 17.4 12.6 L16 24.4 Z" fill={ink} />
          <circle cx="12.6" cy="9" r="0.9" fill={accent} />
          <circle cx="15.6" cy="12" r="0.9" fill={accent} />
          <circle cx="13.6" cy="14.6" r="0.8" fill={accent} />
        </>
      );
    default:
      return <circle cx="14" cy="14" r="6" fill={ink} />;
  }
}
