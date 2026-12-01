import React from 'react';
import { FACTIONS } from '@/game/cards';
import { MAP_SPECS } from '@/game/maps';
import {
  countFactionWarriorsInClearing,
  getClearingRuler,
  getClearingSuits,
  isPathClosed,
  openBuildingSlots,
} from '@/game/rules';
import type { FactionId, GameState } from '@/game/types';
import { SUIT_COLORS } from './svgArt';

interface WoodlandBoardProps {
  game: GameState;
  selectedClearingId: number | null;
  onSelectClearing: (id: number) => void;
}

export const WoodlandBoard: React.FC<WoodlandBoardProps> = ({
  game,
  selectedClearingId,
  onSelectClearing,
}) => {
  const spec = MAP_SPECS[game.mapId];

  const bgGradient =
    game.mapId === 'winter'
      ? ['#2a3744', '#1d2630']
      : game.mapId === 'lake'
        ? ['#23382c', '#182920']
        : game.mapId === 'mountain'
          ? ['#3b3026', '#261e18']
          : game.mapId === 'marsh'
            ? ['#233626', '#172619']
            : game.mapId === 'gorge'
              ? ['#422f22', '#2b1e15']
              : ['#2c3b24', '#1c2617'];

  return (
    <div className="woodland-board-wrap">
      <svg
        viewBox="0 0 1000 800"
        className="woodland-board-svg"
        role="img"
        aria-label={spec.name}
      >
        <defs>
          <radialGradient id="woodland-bg" cx="50%" cy="50%" r="65%">
            <stop offset="0%" stopColor={bgGradient[0]} />
            <stop offset="100%" stopColor={bgGradient[1]} />
          </radialGradient>
        </defs>

        {/* Map Canvas Background */}
        <rect x="0" y="0" width="1000" height="800" rx="18" fill="url(#woodland-bg)" stroke="#4a3b2a" strokeWidth="4" />

        {/* Central Lake for Lake Map */}
        {game.mapId === 'lake' && (
          <path
            d="M 320 280 Q 520 240 680 350 Q 740 520 820 640 Q 560 660 340 540 Q 280 410 320 280 Z"
            fill="#28648a"
            fillOpacity="0.65"
            stroke="#6bb8e6"
            strokeWidth="3"
          />
        )}

        {/* Gorge Canyon for Gorge Map */}
        {game.mapId === 'gorge' && (
          <path
            d="M 180 270 L 820 270 L 790 650 L 210 650 Z"
            fill="#593722"
            fillOpacity="0.45"
            stroke="#8c5a38"
            strokeWidth="2"
            strokeDasharray="8 6"
          />
        )}

        {/* River Links */}
        {spec.riverLinks.map(([a, b], idx) => {
          const ca = game.clearings[a];
          const cb = game.clearings[b];
          if (!ca || !cb) return null;
          return (
            <line
              key={`river_${idx}`}
              x1={ca.x}
              y1={ca.y}
              x2={cb.x}
              y2={cb.y}
              stroke="#3b9bd9"
              strokeWidth="14"
              strokeLinecap="round"
              opacity="0.65"
            />
          );
        })}

        {/* Clearing Paths & Closed Paths */}
        {spec.paths.map(([a, b], idx) => {
          const ca = game.clearings[a];
          const cb = game.clearings[b];
          if (!ca || !cb) return null;
          const closed = isPathClosed(game, a, b);
          const midX = (ca.x + cb.x) / 2;
          const midY = (ca.y + cb.y) / 2;
          return (
            <g key={`path_${idx}`}>
              <line
                x1={ca.x}
                y1={ca.y}
                x2={cb.x}
                y2={cb.y}
                stroke={closed ? '#594233' : '#e0cfa9'}
                strokeWidth={closed ? 10 : 6}
                strokeDasharray={closed ? '6 6' : '10 6'}
                opacity={closed ? 0.85 : 0.8}
              />
              {closed && (
                <g transform={`translate(${midX}, ${midY})`}>
                  <rect
                    x="-28"
                    y="-11"
                    width="56"
                    height="22"
                    rx="5"
                    fill="#3d2b1f"
                    stroke="#d99b52"
                    strokeWidth="1.5"
                  />
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="bold"
                    fill="#f5d5a7"
                  >
                    CLOSED
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Forests */}
        {Object.values(game.forests).map((f) => {
          const vb1Here = game.players.vagabond?.vagabondClearingOrForest === f.id;
          const vb2Here = game.players.vagabond2?.vagabondClearingOrForest === f.id;
          const prisonerTotal = Object.values(f.prisoners).reduce((acc, v) => acc + (v ?? 0), 0);
          return (
            <g key={f.id} transform={`translate(${f.x}, ${f.y})`}>
              <ellipse
                cx="0"
                cy="0"
                rx="46"
                ry="26"
                fill="#192b17"
                fillOpacity="0.78"
                stroke="#46693f"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              <text
                x="0"
                y="-8"
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill="#9ec495"
              >
                {f.id}: {f.name}
              </text>
              <g transform="translate(0, 8)">
                {f.relics.length > 0 && (
                  <text x="-22" y="4" fontSize="10" fontWeight="bold" fill="#c9d6e3">
                    Relics:{f.relics.length}
                  </text>
                )}
                {(vb1Here || vb2Here) && (
                  <text x="12" y="4" fontSize="10" fontWeight="bold" fill="#ffffff">
                    [VB]
                  </text>
                )}
                {(f.captains.length > 0 || f.skunks > 0 || prisonerTotal > 0) && (
                  <text x="0" y="14" textAnchor="middle" fontSize="9" fill="#8cd4af">
                    {f.captains.length > 0 ? `Cap:${f.captains.join(',')} ` : ''}
                    {f.skunks > 0 ? `Sk:${f.skunks} ` : ''}
                    {prisonerTotal > 0 ? `Pris:${prisonerTotal}` : ''}
                  </text>
                )}
              </g>
            </g>
          );
        })}

        {/* Underground Duchy Burrow Box (if Duchy is in play) */}
        {game.players.duchy && (
          <g transform="translate(88, 735)">
            <rect
              x="-72"
              y="-36"
              width="144"
              height="62"
              rx="10"
              fill="#422c1b"
              stroke="#b57c50"
              strokeWidth="2.5"
            />
            <text x="0" y="-16" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#f5d5b8">
              THE BURROW (0)
            </text>
            <text x="0" y="6" textAnchor="middle" fontSize="13" fontWeight="800" fill="#ffffff">
              Duchy Warriors: {game.players.duchy.burrowWarriors}
            </text>
          </g>
        )}

        {/* Clearings */}
        {Object.values(game.clearings).map((c) => {
          const isSelected = selectedClearingId === c.id;
          const suits = getClearingSuits(game, c.id);
          const primarySuit = suits[0] ?? 'fox';
          const suitColor = SUIT_COLORS[primarySuit]?.bg ?? '#d94c35';
          const ruler = getClearingRuler(game, c.id);
          const rulerMeta = ruler ? FACTIONS[ruler] : null;
          const openSlots = openBuildingSlots(c, game);

          // Collect warriors in clearing
          const warriorBadges: { faction: FactionId; count: number; hasWarlord?: boolean; captains?: number }[] = [];
          for (const f of game.factions) {
            if (f === 'vagabond' || f === 'vagabond2') {
              if (game.players[f]?.vagabondClearingOrForest === String(c.id)) {
                warriorBadges.push({ faction: f, count: 1 });
              }
              continue;
            }
            const wCount = countFactionWarriorsInClearing(c, f);
            if (wCount > 0) {
              warriorBadges.push({
                faction: f,
                count: wCount,
                hasWarlord: f === 'hundreds' && c.warlord,
                captains: f === 'knaves' ? c.captains.length : 0,
              });
            }
          }

          return (
            <g
              key={c.id}
              transform={`translate(${c.x}, ${c.y})`}
              onClick={() => onSelectClearing(c.id)}
              style={{ cursor: 'pointer' }}
            >
              {/* Selection Halo */}
              {isSelected && (
                <circle
                  cx="0"
                  cy="0"
                  r="64"
                  fill="none"
                  stroke="#ffd966"
                  strokeWidth="4"
                  strokeDasharray="6 4"
                />
              )}

              {/* Clearing Circle */}
              <circle
                cx="0"
                cy="0"
                r="55"
                fill="#f2e5c7"
                stroke={rulerMeta ? rulerMeta.color : '#3b2e20'}
                strokeWidth={rulerMeta ? 5 : 3}
              />

              {/* Suit Header Banner */}
              <g transform="translate(0, -48)">
                <rect
                  x="-46"
                  y="-12"
                  width="92"
                  height="22"
                  rx="11"
                  fill={suitColor}
                  stroke="#1f1812"
                  strokeWidth="1.5"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="800"
                  fill="#ffffff"
                >
                  #{c.id} · {suits.map((s) => s.toUpperCase()).join('/')}
                </text>
              </g>

              {/* Ruler Tag */}
              {rulerMeta && (
                <g transform="translate(0, 52)">
                  <rect
                    x="-42"
                    y="-9"
                    width="84"
                    height="18"
                    rx="6"
                    fill={rulerMeta.color}
                    stroke="#1a140f"
                    strokeWidth="1.2"
                  />
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="bold"
                    fill="#ffffff"
                  >
                    Rule: {rulerMeta.shortName}
                  </text>
                </g>
              )}

              {/* Warriors Row */}
              <g transform="translate(0, -16)">
                {warriorBadges.map((wb, idx) => {
                  const offset = (idx - (warriorBadges.length - 1) / 2) * 34;
                  const fMeta = FACTIONS[wb.faction];
                  return (
                    <g key={wb.faction} transform={`translate(${offset}, 0)`}>
                      <rect
                        x="-15"
                        y="-11"
                        width="30"
                        height="22"
                        rx="6"
                        fill={fMeta.color}
                        stroke="#1c1510"
                        strokeWidth="1.5"
                      />
                      <text
                        x="0"
                        y="4"
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="800"
                        fill="#ffffff"
                      >
                        {wb.faction === 'vagabond' || wb.faction === 'vagabond2'
                          ? 'VB'
                          : `${wb.count}${wb.hasWarlord ? '★' : ''}`}
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* Buildings & Ruin Slots Row */}
              <g transform="translate(0, 10)">
                {c.buildings.map((b, idx) => {
                  const offset = (idx - (c.slots - 1) / 2) * 26;
                  const fMeta = FACTIONS[b.owner];
                  const shortCode = b.type.slice(0, 3).toUpperCase();
                  return (
                    <g key={b.id} transform={`translate(${offset}, 0)`}>
                      <rect
                        x="-11"
                        y="-9"
                        width="22"
                        height="18"
                        rx="3"
                        fill={fMeta.color}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                      <text
                        x="0"
                        y="3.5"
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="800"
                        fill="#ffffff"
                      >
                        {shortCode}
                      </text>
                    </g>
                  );
                })}
                {c.ruinItems.length > 0 && (
                  <g transform={`translate(${(c.buildings.length - (c.slots - 1) / 2) * 26}, 0)`}>
                    <rect
                      x="-11"
                      y="-9"
                      width="22"
                      height="18"
                      rx="3"
                      fill="#6e675f"
                      stroke="#2b2520"
                      strokeWidth="1.5"
                    />
                    <text
                      x="0"
                      y="3.5"
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="800"
                      fill="#fff"
                    >
                      R({c.ruinItems.length})
                    </text>
                  </g>
                )}
                {Array.from({ length: openSlots }).map((_, idx) => {
                  const slotIdx = c.buildings.length + (c.ruinItems.length > 0 ? 1 : 0) + idx;
                  const offset = (slotIdx - (c.slots - 1) / 2) * 26;
                  return (
                    <rect
                      key={`empty_${idx}`}
                      x={offset - 10}
                      y="-8"
                      width="20"
                      height="16"
                      rx="3"
                      fill="none"
                      stroke="#7a6852"
                      strokeWidth="1.5"
                      strokeDasharray="3 2"
                    />
                  );
                })}
              </g>

              {/* Tokens & Landmarks Row */}
              <g transform="translate(0, 31)">
                {c.tokens.map((t, idx) => {
                  const offset = (idx - (c.tokens.length - 1) / 2) * 22;
                  const fMeta = FACTIONS[t.owner];
                  const label =
                    t.type === 'keep'
                      ? 'KP'
                      : t.type === 'wood'
                        ? 'WD'
                        : t.type === 'sympathy'
                          ? 'SY'
                          : t.type.startsWith('tradepost_')
                            ? 'TP'
                            : t.type === 'tunnel'
                              ? 'TN'
                              : t.type === 'plot'
                                ? t.faceUp
                                  ? t.plotType?.slice(0, 2).toUpperCase()
                                  : '??'
                                : t.type === 'mob'
                                  ? 'MB'
                                  : t.type === 'relic'
                                    ? `R${t.relic?.value ?? '?'}`
                                    : t.type === 'enclave_peaceful'
                                      ? 'EP'
                                      : t.type === 'enclave_militant'
                                        ? 'EM'
                                        : t.type === 'assembly_governing'
                                          ? 'AG'
                                          : t.type === 'assembly_closed'
                                            ? 'AC'
                                            : 'AK';
                  return (
                    <g key={t.id} transform={`translate(${offset}, 0)`}>
                      <circle
                        cx="0"
                        cy="0"
                        r="9.5"
                        fill={fMeta?.color ?? '#444'}
                        stroke="#1c1510"
                        strokeWidth="1.2"
                      />
                      <text
                        x="0"
                        y="3"
                        textAnchor="middle"
                        fontSize="7.5"
                        fontWeight="bold"
                        fill="#ffffff"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}
                {c.landmarks.length > 0 && (
                  <text
                    x="0"
                    y={c.tokens.length > 0 ? 14 : 3}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="800"
                    fill="#6b2d0e"
                  >
                    ★ {c.landmarks.map((l) => l.toUpperCase()).join(', ')}
                  </text>
                )}
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
