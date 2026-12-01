import React from 'react';
import { FACTIONS } from '@/game/cards';
import type { CardSuit, ClearingSuit, FactionId, ItemType } from '@/game/types';
import { SUIT_TONES } from './art/ArtDefs';
import { shade } from './art/core';
import { animalHead, itemGlyph } from './art/pieces';

export const SUIT_COLORS: Record<CardSuit | 'any', { bg: string; fg: string; label: string }> = {
  fox: { bg: SUIT_TONES.fox![1], fg: '#fff6f2', label: 'Fox' },
  rabbit: { bg: SUIT_TONES.rabbit![1], fg: '#2b2208', label: 'Rabbit' },
  mouse: { bg: SUIT_TONES.mouse![1], fg: '#2b1608', label: 'Mouse' },
  bird: { bg: SUIT_TONES.bird![1], fg: '#f0fcff', label: 'Bird (Wild)' },
  frog: { bg: SUIT_TONES.frog![1], fg: '#f2fff0', label: 'Frog' },
  any: { bg: SUIT_TONES.any![1], fg: '#fff', label: 'Any Suit' },
};

const iconStyle: React.CSSProperties = { display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 };

/** Suit glyphs in a 24×24 box (cream ink on the suit medallion). */
export function suitGlyph(suit: CardSuit | ClearingSuit | 'any', ink = '#fff8ea'): React.ReactNode {
  const dark = '#2a1d12';
  switch (suit) {
    case 'fox':
      return (
        <>
          <path d="M5.4 5.6 L9 9.2 L12 8.5 L15 9.2 L18.6 5.6 L18.2 11.6 Q17.6 14.8 14.4 16.4 L12 19.2 L9.6 16.4 Q6.4 14.8 5.8 11.6 Z" fill={ink} />
          <path d="M12 19.2 L10.6 17.4 Q12 17 13.4 17.4 Z" fill={dark} />
          <ellipse cx="9.6" cy="12.2" rx="0.9" ry="0.7" fill={dark} />
          <ellipse cx="14.4" cy="12.2" rx="0.9" ry="0.7" fill={dark} />
        </>
      );
    case 'rabbit':
      return (
        <>
          <path d="M10.1 11.2 C8.4 8 8.2 4 9.5 3.6 C10.9 3.2 11.7 7.6 11.5 11 Z" fill={ink} />
          <path d="M13.9 11.2 C15.6 8 15.8 4 14.5 3.6 C13.1 3.2 12.3 7.6 12.5 11 Z" fill={ink} />
          <circle cx="12" cy="15" r="4.8" fill={ink} />
          <circle cx="10.3" cy="14.3" r="0.75" fill={dark} />
          <circle cx="13.7" cy="14.3" r="0.75" fill={dark} />
          <circle cx="12" cy="16.6" r="0.7" fill={dark} />
        </>
      );
    case 'mouse':
      return (
        <>
          <circle cx="7.6" cy="8.6" r="3.4" fill={ink} />
          <circle cx="16.4" cy="8.6" r="3.4" fill={ink} />
          <path d="M6.8 12.4 Q12 7.8 17.2 12.4 Q16.6 17.4 12 19.6 Q7.4 17.4 6.8 12.4 Z" fill={ink} />
          <circle cx="10.2" cy="13.2" r="0.75" fill={dark} />
          <circle cx="13.8" cy="13.2" r="0.75" fill={dark} />
          <circle cx="12" cy="17.4" r="0.8" fill={dark} />
        </>
      );
    case 'bird':
      return (
        <>
          <path d="M5.6 15.6 Q5.8 8.2 12.2 7.2 Q15.8 6.8 17.2 9.2 L20.6 10.4 L17.6 11.9 Q17.2 16.8 12 18 Q7.4 18.8 5.6 15.6 Z" fill={ink} />
          <circle cx="14" cy="9.9" r="0.85" fill={dark} />
          <path d="M8.2 13.4 Q11 12 13.6 13.8" stroke={dark} strokeWidth="0.7" fill="none" opacity="0.6" />
        </>
      );
    case 'frog':
      return (
        <>
          <path d="M4.8 14 Q4.8 9.6 8.4 9.2 Q9.4 6.4 11.2 8.6 Q12 8.2 12.8 8.6 Q14.6 6.4 15.6 9.2 Q19.2 9.6 19.2 14 Q18.6 18.8 12 19 Q5.4 18.8 4.8 14 Z" fill={ink} />
          <circle cx="9.4" cy="8.8" r="1" fill={dark} />
          <circle cx="14.6" cy="8.8" r="1" fill={dark} />
          <path d="M8.4 14.6 Q12 16.8 15.6 14.6" stroke={dark} strokeWidth="0.8" fill="none" strokeLinecap="round" />
        </>
      );
    default:
      return <path d="M12 4 L13.8 10.2 L20 12 L13.8 13.8 L12 20 L10.2 13.8 L4 12 L10.2 10.2 Z" fill={ink} />;
  }
}

export const SuitIcon: React.FC<{ suit: CardSuit | ClearingSuit | 'any'; size?: number }> = React.memo(({ suit, size = 20 }) => {
  const info = SUIT_COLORS[suit] ?? SUIT_COLORS.any;
  const rim = SUIT_TONES[suit]?.[2] ?? '#3a2e22';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={iconStyle} className="suit-icon">
      <title>{info.label}</title>
      <circle cx="12" cy="12" r="11.2" fill={`url(#suit-${suit})`} stroke={rim} strokeWidth="1.2" />
      <circle cx="12" cy="12" r="9.4" fill="none" stroke="#fff" strokeOpacity="0.32" strokeWidth="0.8" />
      {suitGlyph(suit, suit === 'rabbit' ? '#fffaf0' : '#fff8ea')}
    </svg>
  );
});
SuitIcon.displayName = 'SuitIcon';

/** Heraldic crest with the faction's animal. */
export const FactionEmblem: React.FC<{ faction: FactionId; size?: number }> = React.memo(({ faction, size = 24 }) => {
  const meta = FACTIONS[faction];
  const base = meta?.color ?? '#777';
  const rim = shade(base, -0.55);
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" style={iconStyle} className="faction-emblem">
      <title>{meta?.name ?? faction}</title>
      <path d="M16 1.6 L28.6 5.8 V15.2 Q28.6 25 16 30.4 Q3.4 25 3.4 15.2 V5.8 Z" fill={base} stroke={rim} strokeWidth="1.5" />
      <path d="M16 1.6 L28.6 5.8 V15.2 Q28.6 25 16 30.4 Q3.4 25 3.4 15.2 V5.8 Z" fill="url(#gloss)" />
      <path d="M16 4 L26.4 7.5 V15.2 Q26.4 23.4 16 28 Q5.6 23.4 5.6 15.2 V7.5 Z" fill="none" stroke="#fff6e4" strokeOpacity="0.4" strokeWidth="0.8" />
      <g transform="translate(1.6 0.4) scale(0.9)">{animalHead(faction, '#fff6e4', base)}</g>
    </svg>
  );
});
FactionEmblem.displayName = 'FactionEmblem';

const ITEM_LABELS: Record<ItemType, string> = {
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

export const ItemIcon: React.FC<{
  item: ItemType;
  size?: number;
  exhausted?: boolean;
  damaged?: boolean;
}> = React.memo(({ item, size = 24, exhausted = false, damaged = false }) => {
  const tile = damaged ? 'url(#tile-damaged)' : exhausted ? 'url(#tile-exhausted)' : 'url(#tile-parchment)';
  const ink = damaged ? '#ffd9d0' : exhausted ? '#c9b597' : '#3a2a1b';
  const accent = damaged ? '#7a1d14' : exhausted ? '#5a4632' : '#d8b26a';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      style={{ ...iconStyle, opacity: exhausted && !damaged ? 0.85 : 1 }}
      className={`item-icon${exhausted ? ' is-exhausted' : ''}${damaged ? ' is-damaged' : ''}`}
    >
      <title>
        {ITEM_LABELS[item]}
        {exhausted ? ' (Exhausted)' : ''}
        {damaged ? ' (Damaged)' : ''}
      </title>
      <rect x="1.5" y="2.5" width="25" height="25" rx="5" fill="#000" opacity="0.25" />
      <rect x="1.5" y="1.5" width="25" height="25" rx="5" fill={tile} stroke={damaged ? '#ff8a7a' : '#5a4130'} strokeWidth="1.4" />
      <rect x="3.4" y="3.4" width="21.2" height="21.2" rx="3.6" fill="none" stroke={ink} strokeOpacity="0.18" strokeWidth="0.8" />
      {itemGlyph(item, ink, accent)}
      {exhausted && !damaged && (
        <path d="M20.6 4.6 A3.4 3.4 0 1 1 18 3.6" stroke="#f3e4c4" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity="0.8" />
      )}
      {damaged && <path d="M6 4 L11 11 L8.6 13.4 L14 20 L12.4 24.4" stroke="#ffcfc4" strokeWidth="1.3" fill="none" strokeLinecap="round" />}
    </svg>
  );
});
ItemIcon.displayName = 'ItemIcon';
