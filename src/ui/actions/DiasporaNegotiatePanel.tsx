import React from 'react';
import { ALL_CARDS, FACTIONS } from '@/game/cards';
import { areEnemies, getClearingRuler, hasFactionPieceInClearing } from '@/game/rules';
import { PondToggle } from './DiasporaActions';
import type { FactionActionProps } from './types';

/** Lilypad Diaspora Negotiations taken by an enemy on their own turn (Law 16.2.6), plus that player's Pond choice (16.2.3.I). */
export const DiasporaNegotiatePanel: React.FC<FactionActionProps> = ({ game, p, activeFaction, curClearingId, effectiveCardId, onDispatch }) => {
  if (!game.players.diaspora || activeFaction === 'diaspora' || !areEnemies(game, activeFaction, 'diaspora')) return null;
  const c = game.clearings[curClearingId];
  const canNegotiate =
    !p.negotiatedThisTurn &&
    !!c?.tokens.some((t) => t.type === 'enclave_militant') &&
    hasFactionPieceInClearing(game, activeFaction, curClearingId);
  const ruler = canNegotiate ? getClearingRuler(game, curClearingId) : null;
  const mustGive = ruler !== null && ruler !== activeFaction;
  return (
    <div className="action-box">
      <h4>Lilypad Diaspora (Negotiations &amp; Pond)</h4>
      <div className="action-row">
        {canNegotiate && (
          <button
            className="btn btn-sm"
            disabled={mustGive && !effectiveCardId}
            onClick={() =>
              onDispatch({
                type: 'diasporaNegotiate',
                faction: activeFaction,
                clearingId: curClearingId,
                cardId: mustGive ? effectiveCardId : undefined,
              })
            }
          >
            Negotiate at #{curClearingId} (Militant → Peaceful)
            {mustGive && ruler ? ` — give ${ALL_CARDS[effectiveCardId]?.name ?? 'a card'} to ${FACTIONS[ruler].shortName}` : ''}
          </button>
        )}
        {!canNegotiate && (
          <span className="muted-text">
            {p.negotiatedThisTurn ? 'Negotiated this turn.' : 'Select a Militant enclave clearing with your pieces to Negotiate.'}
          </span>
        )}
        <PondToggle game={game} faction={activeFaction} onDispatch={onDispatch} />
      </div>
    </div>
  );
};
