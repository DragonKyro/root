import React from 'react';
import { FACTIONS } from '@/game/cards';
import type { CardSuit, ClearingSuit, FactionId, ItemType } from '@/game/types';

export const SUIT_COLORS: Record<CardSuit | 'any', { bg: string; fg: string; label: string }> = {
  fox: { bg: '#d94c35', fg: '#fff6f2', label: 'Fox' },
  rabbit: { bg: '#e3b932', fg: '#2b2208', label: 'Rabbit' },
  mouse: { bg: '#e67f42', fg: '#2b1608', label: 'Mouse' },
  bird: { bg: '#3da1b8', fg: '#f0fcff', label: 'Bird (Wild)' },
  frog: { bg: '#5ca342', fg: '#f2fff0', label: 'Frog' },
  any: { bg: '#8a7a68', fg: '#fff', label: 'Any Suit' },
};

export const SuitIcon: React.FC<{ suit: CardSuit | ClearingSuit | 'any'; size?: number }> = ({
  suit,
  size = 20,
}) => {
  const info = SUIT_COLORS[suit] ?? SUIT_COLORS.any;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      <title>{info.label}</title>
      <circle cx="12" cy="12" r="11" fill={info.bg} stroke="#1f1812" strokeWidth="1.5" />
      {suit === 'fox' && (
        <path
          d="M6 7 L9 12 L12 10 L15 12 L18 7 L17 16 L12 19 L7 16 Z"
          fill={info.fg}
        />
      )}
      {suit === 'rabbit' && (
        <path
          d="M9 4 C8 4 8 10 9 11 C7 12 7 18 12 18 C17 18 17 12 15 11 C16 10 16 4 15 4 C14 4 13.5 9 13 10 L11 10 C10.5 9 10 4 9 4 Z"
          fill={info.fg}
        />
      )}
      {suit === 'mouse' && (
        <>
          <circle cx="8" cy="8.5" r="3.2" fill={info.fg} />
          <circle cx="16" cy="8.5" r="3.2" fill={info.fg} />
          <circle cx="12" cy="13.5" r="4.5" fill={info.fg} />
        </>
      )}
      {suit === 'bird' && (
        <path
          d="M5 14 Q9 7 15 9 L19 7 L17 11 Q18 16 12 17 Q7 17 5 14 Z"
          fill={info.fg}
        />
      )}
      {suit === 'frog' && (
        <>
          <circle cx="8.5" cy="9" r="2.5" fill={info.fg} />
          <circle cx="15.5" cy="9" r="2.5" fill={info.fg} />
          <ellipse cx="12" cy="14" rx="5.5" ry="4" fill={info.fg} />
        </>
      )}
      {suit === 'any' && (
        <text
          x="12"
          y="16.5"
          textAnchor="middle"
          fontSize="13"
          fontWeight="bold"
          fill={info.fg}
        >
          ?
        </text>
      )}
    </svg>
  );
};

export const FactionEmblem: React.FC<{ faction: FactionId; size?: number }> = ({
  faction,
  size = 24,
}) => {
  const meta = FACTIONS[faction];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      <title>{meta.name}</title>
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="7"
        fill={meta.color}
        stroke="#1c1510"
        strokeWidth="2"
      />
      {/* Meeple head silhouette */}
      {faction === 'marquise' && (
        <path d="M8 25 L10 9 L14 14 L18 14 L22 9 L24 25 Z" fill="#fff7eb" />
      )}
      {faction === 'eyrie' && (
        <path d="M8 25 Q8 10 17 9 L25 13 L20 16 L22 25 Z" fill="#fff7eb" />
      )}
      {faction === 'alliance' && (
        <path d="M10 25 L10 15 Q9 8 13 8 Q15 12 16 12 Q17 12 19 8 Q23 8 22 15 L22 25 Z" fill="#fff7eb" />
      )}
      {(faction === 'vagabond' || faction === 'vagabond2') && (
        <>
          <path d="M8 25 L10 12 L16 7 L22 12 L24 25 Z" fill="#fff7eb" />
          <rect x="11" y="13" width="10" height="4" rx="1.5" fill="#2c241b" />
        </>
      )}
      {faction === 'lizard' && (
        <path d="M7 24 L11 10 L16 7 L23 12 L20 17 L24 24 Z" fill="#2c241b" />
      )}
      {faction === 'riverfolk' && (
        <circle cx="16" cy="16" r="8" fill="#fff7eb" />
      )}
      {faction === 'duchy' && (
        <>
          <path d="M8 25 Q16 7 24 25 Z" fill="#fff7eb" />
          <polygon points="10,12 13,7 16,11 19,7 22,12" fill="#f5c842" />
        </>
      )}
      {faction === 'corvid' && (
        <path d="M8 25 L11 11 L18 9 L25 12 L19 15 L22 25 Z" fill="#fff7eb" />
      )}
      {faction === 'hundreds' && (
        <>
          <path d="M7 25 L9 12 L13 8 L16 12 L19 8 L23 12 L25 25 Z" fill="#fff7eb" />
          <polygon points="12,9 16,4 20,9" fill="#f5c842" />
        </>
      )}
      {faction === 'keepers' && (
        <path d="M8 25 L9 11 L16 7 L23 11 L24 25 Z" fill="#fff7eb" />
      )}
      {faction === 'diaspora' && (
        <>
          <circle cx="12" cy="12" r="3.5" fill="#fff7eb" />
          <circle cx="20" cy="12" r="3.5" fill="#fff7eb" />
          <ellipse cx="16" cy="19" rx="7" ry="5" fill="#fff7eb" />
        </>
      )}
      {faction === 'council' && (
        <path d="M6 12 L12 16 L16 10 L20 16 L26 12 L22 24 L10 24 Z" fill="#fff7eb" />
      )}
      {faction === 'knaves' && (
        <>
          <path d="M8 25 L10 11 L16 8 L22 11 L24 25 Z" fill="#1c1510" />
          <path d="M13 8 Q16 14 19 8 L19 25 L13 25 Z" fill="#fff7eb" />
        </>
      )}
      <circle cx="13.5" cy="18" r="1.4" fill="#1c1510" />
      <circle cx="18.5" cy="18" r="1.4" fill="#1c1510" />
    </svg>
  );
};

export const ItemIcon: React.FC<{
  item: ItemType;
  size?: number;
  exhausted?: boolean;
  damaged?: boolean;
}> = ({ item, size = 24, exhausted = false, damaged = false }) => {
  const labels: Record<ItemType, string> = {
    boot: 'Boot',
    bag: 'Bag',
    crossbow: 'Crossbow',
    hammer: 'Hammer',
    sword: 'Sword',
    tea: 'Root Tea',
    coins: 'Coins',
    torch: 'Torch',
    club: 'Club',
  };
  const symbols: Record<ItemType, string> = {
    boot: 'B',
    bag: 'G',
    crossbow: 'C',
    hammer: 'H',
    sword: 'S',
    tea: 'T',
    coins: '$',
    torch: 'F',
    club: '!',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        opacity: exhausted ? 0.55 : 1,
        flexShrink: 0,
      }}
    >
      <title>
        {labels[item]}
        {exhausted ? ' (Exhausted)' : ''}
        {damaged ? ' (Damaged)' : ''}
      </title>
      <rect
        x="2"
        y="2"
        width="24"
        height="24"
        rx="5"
        fill={damaged ? '#6b2222' : exhausted ? '#57524a' : '#e6d6b8'}
        stroke={damaged ? '#ff6b6b' : '#2c2218'}
        strokeWidth="2"
      />
      <text
        x="14"
        y="18.5"
        textAnchor="middle"
        fontSize="13"
        fontWeight="800"
        fill={damaged ? '#ffd6d6' : exhausted ? '#d1c7b8' : '#2c2218'}
      >
        {symbols[item]}
      </text>
    </svg>
  );
};
