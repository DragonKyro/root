import React from 'react';

// Shared gradients referenced by url(#…) from every icon and board layer.
// Rendered exactly once (App root) inside a zero-size SVG, so individual icons stay
// tiny: a medallion is a couple of paths instead of carrying its own <defs>.

export const SUIT_TONES: Record<string, [string, string, string]> = {
  // [highlight, base, rim]
  fox: ['#f07a5c', '#cf432c', '#7d2014'],
  rabbit: ['#f7dc72', '#e1b22c', '#87640c'],
  mouse: ['#f6ad7a', '#e27a3e', '#88401a'],
  bird: ['#7fd0e0', '#3597b0', '#164d5e'],
  frog: ['#9ed27c', '#559c3c', '#2a5a1c'],
  any: ['#c2b39e', '#8a7a68', '#4a3f33'],
};

export const ArtDefs: React.FC = React.memo(() => (
  <svg
    width="0"
    height="0"
    aria-hidden="true"
    focusable="false"
    style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
  >
    <defs>
      {Object.entries(SUIT_TONES).map(([suit, [hi, base, rim]]) => (
        <radialGradient key={suit} id={`suit-${suit}`} cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor={hi} />
          <stop offset="62%" stopColor={base} />
          <stop offset="100%" stopColor={rim} />
        </radialGradient>
      ))}

      {/* Generic soft gloss for any coloured piece */}
      <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
        <stop offset="45%" stopColor="#ffffff" stopOpacity="0.08" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0.18" />
      </linearGradient>
      <radialGradient id="dome" cx="35%" cy="30%" r="80%">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.5" />
        <stop offset="50%" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0.28" />
      </radialGradient>
      <radialGradient id="drop-shadow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#000000" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0" />
      </radialGradient>

      {/* Item tiles: parchment, exhausted (face-down wood) and damaged */}
      <linearGradient id="tile-parchment" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fbf0d6" />
        <stop offset="100%" stopColor="#dcc69c" />
      </linearGradient>
      <linearGradient id="tile-exhausted" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#6f5a44" />
        <stop offset="100%" stopColor="#4a3a2b" />
      </linearGradient>
      <linearGradient id="tile-damaged" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#8c2f26" />
        <stop offset="100%" stopColor="#5a1812" />
      </linearGradient>

      {/* Clearing glade: sunlit ground fading to a grassy rim */}
      <radialGradient id="glade" cx="46%" cy="40%" r="62%">
        <stop offset="0%" stopColor="#fbf1d4" />
        <stop offset="58%" stopColor="#ecdcb3" />
        <stop offset="86%" stopColor="#cdb98a" />
        <stop offset="100%" stopColor="#a7955f" />
      </radialGradient>
      <radialGradient id="glade-winter" cx="46%" cy="40%" r="62%">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="60%" stopColor="#eef3f6" />
        <stop offset="88%" stopColor="#cbd8e0" />
        <stop offset="100%" stopColor="#9fb3c0" />
      </radialGradient>
      <radialGradient id="glade-flooded" cx="46%" cy="40%" r="62%">
        <stop offset="0%" stopColor="#9cc6c9" />
        <stop offset="100%" stopColor="#3e7277" />
      </radialGradient>

      <linearGradient id="water" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#5cb2d6" />
        <stop offset="100%" stopColor="#2f7aa6" />
      </linearGradient>
      <radialGradient id="lake" cx="50%" cy="45%" r="60%">
        <stop offset="0%" stopColor="#7cc4e0" />
        <stop offset="70%" stopColor="#3a8bb5" />
        <stop offset="100%" stopColor="#245f80" />
      </radialGradient>

      {/* Wooden plaques for building slots & banners */}
      <linearGradient id="wood-plank" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#9a6b3f" />
        <stop offset="100%" stopColor="#6a4526" />
      </linearGradient>
      <linearGradient id="banner-cream" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fff6df" />
        <stop offset="100%" stopColor="#e6d2a6" />
      </linearGradient>

      <radialGradient id="burst" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#fff6c8" stopOpacity="1" />
        <stop offset="40%" stopColor="#ffc861" stopOpacity="0.85" />
        <stop offset="100%" stopColor="#ff7a2e" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="sparkle" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
        <stop offset="45%" stopColor="#fff1a8" stopOpacity="0.7" />
        <stop offset="100%" stopColor="#fff1a8" stopOpacity="0" />
      </radialGradient>
    </defs>
  </svg>
));
ArtDefs.displayName = 'ArtDefs';
