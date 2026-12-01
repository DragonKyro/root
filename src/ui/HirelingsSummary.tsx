import React from 'react';
import { FACTIONS, HIRELING_DEFS } from '@/game/cards';
import { describeHirelingPieces, hirelingTiming } from '@/game/hirelings';
import type { GameState } from '@/game/types';

/** Hireling cards in play (Appendix H): side, controller, control markers, pieces and card text. Owner: Hirelings agent. */
export const HirelingsSummary: React.FC<{ game: GameState }> = ({ game }) => {
  if (game.hirelings.length === 0) return null;
  const markers = ([4, 8, 12] as const).filter((t) => !game.hirelingThresholdsClaimed[t]);
  const pending = Object.entries(game.hirelingGainsPending ?? {}).filter(([, n]) => (n ?? 0) > 0);
  return (
    <div className="hirelings-panel">
      <h4>Hirelings</h4>
      <div className="muted-text" style={{ fontSize: '0.8em' }}>
        Score-track markers left: {markers.length ? markers.join(' / ') : 'none'}
        {pending.length > 0 && ` · gaining at end of turn: ${pending.map(([f, n]) => `${FACTIONS[f as keyof typeof FACTIONS]?.shortName ?? f}×${n}`).join(', ')}`}
      </div>
      {game.hirelings.map((h) => {
        const def = HIRELING_DEFS[h.id];
        const timing = hirelingTiming(h);
        const pieces = describeHirelingPieces(game, h);
        return (
          <div key={h.id} className="hireling-row" title={h.demoted ? def.demotedText : def.promotedText}>
            <strong>{h.name}</strong> ({h.demoted ? 'Demoted' : 'Promoted'}
            {timing === 'birdsong' ? ', start of Birdsong' : timing === 'daylight' ? ', once in Daylight' : ', ability'}) —{' '}
            {h.controller ? `${FACTIONS[h.controller].shortName}, ${h.controlMarkers} control marker(s)` : 'in the supply (enemy to all)'}
            {pieces && <div className="muted-text" style={{ fontSize: '0.8em' }}>{pieces}</div>}
            <div className="muted-text" style={{ fontSize: '0.8em' }}>{h.demoted ? def.demotedText : def.promotedText}</div>
          </div>
        );
      })}
    </div>
  );
};
