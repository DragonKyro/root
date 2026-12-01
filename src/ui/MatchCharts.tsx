import React from 'react';
import { FACTIONS } from '@/game/cards';
import type { GameState } from '@/game/types';

export const MatchCharts: React.FC<{ game: GameState }> = ({ game }) => {
  const pts = game.timeline;
  if (pts.length < 2) return null;

  const W = 560;
  const H = 180;
  const padL = 34;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxStep = Math.max(1, pts.length - 1);

  return (
    <div className="match-charts-card">
      <h4>Victory Points Progression</h4>
      <svg viewBox={`0 0 ${W} ${H}`} className="match-chart-svg">
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#6e5a44" strokeWidth="1" />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={padL + plotW}
          y2={padT + plotH}
          stroke="#6e5a44"
          strokeWidth="1"
        />
        {[0, 10, 20, 30].map((vp) => {
          const y = padT + plotH - (vp / 30) * plotH;
          return (
            <g key={vp}>
              <line
                x1={padL}
                y1={y}
                x2={padL + plotW}
                y2={y}
                stroke="#4a3b2a"
                strokeDasharray="3 3"
              />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#bba88e">
                {vp}
              </text>
            </g>
          );
        })}

        {game.factions.map((f) => {
          const color = FACTIONS[f].color;
          const d = pts
            .map((p, idx) => {
              const x = padL + (idx / maxStep) * plotW;
              const y = padT + plotH - (Math.min(30, p.vp[f] ?? 0) / 30) * plotH;
              return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
            })
            .join(' ');
          return <path key={f} d={d} fill="none" stroke={color} strokeWidth="2.5" />;
        })}
      </svg>
    </div>
  );
};
