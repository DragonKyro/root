import React, { useState } from 'react';
import { ALL_CARDS } from '@/game/cards';
import { corvidExposureBlocker } from '@/game/factions/corvid';
import type { PlotType } from '@/game/types';
import type { FactionActionProps } from './types';

const PLOTS: PlotType[] = ['bomb', 'snare', 'extortion', 'raid'];

/** Corvid Exposure taken by an enemy of the Corvids on their own turn (Law 13.2.4). Renders nothing when not applicable. */
export const CorvidExposurePanel: React.FC<FactionActionProps> = ({ game, activeFaction, curClearingId, effectiveCardId, onDispatch }) => {
  const [guess, setGuess] = useState<PlotType>('bomb');
  if (!game.players.corvid || activeFaction === 'corvid') return null;
  // Clearings where Exposure is possible at all (ignoring the card).
  const candidates = Object.values(game.clearings)
    .filter((c) => corvidExposureBlocker(game, activeFaction, c.id) === null)
    .map((c) => c.id);
  if (candidates.length === 0) return null;
  const blocker = corvidExposureBlocker(game, activeFaction, curClearingId, effectiveCardId || undefined);

  return (
    <div className="action-box">
      <h4>Corvid Exposure (13.2.4)</h4>
      <div className="action-row">
        <span className="muted-text">Facedown plots with your pieces: {candidates.map((id) => `#${id}`).join(', ')}</span>
      </div>
      <div className="action-row">
        <select value={guess} onChange={(e) => setGuess(e.target.value as PlotType)}>
          {PLOTS.map((t) => (
            <option key={t} value={t}>Guess {t}</option>
          ))}
        </select>
        <button
          className="btn btn-sm btn-accent"
          disabled={!effectiveCardId || blocker !== null}
          title={blocker ?? undefined}
          onClick={() =>
            onDispatch({ type: 'corvidExposure', faction: activeFaction, clearingId: curClearingId, cardId: effectiveCardId, guessedPlot: guess })
          }
        >
          Expose #{curClearingId} showing {ALL_CARDS[effectiveCardId]?.name ?? 'a card'}
        </button>
        <span className="muted-text">Wrong guess: the card goes to the Corvids. Right: remove the plot (+1 VP).</span>
      </div>
    </div>
  );
};
