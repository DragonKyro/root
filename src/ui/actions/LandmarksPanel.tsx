import React, { useState } from 'react';
import { ALL_CARDS, FACTIONS, LANDMARK_DEFS } from '@/game/cards';
import { landmarkUseProblem, rabbittownWarriors } from '@/game/landmarks';
import { cardMatchesSuit } from '@/game/rules';
import type { FactionId, LandmarkId } from '@/game/types';
import type { FactionActionProps } from './types';

/** Landmark actions available to the active player (Appendix L / landmark cards). Renders nothing when not applicable. */
export const LandmarksPanel: React.FC<FactionActionProps> = ({ game, p, activeFaction, effectiveCardId, onDispatch }) => {
  const [defender, setDefender] = useState<FactionId | ''>('');
  const onMap = (lm: LandmarkId) => Object.values(game.clearings).find((c) => c.landmarks.includes(lm));
  const market = onMap('blackMarket');
  const town = onMap('rabbittown');
  if ((!market && !town) || game.turnPhase !== 'daylight' || p.seatKind === 'bot') return null;

  const marketProblem = market ? landmarkUseProblem(game, activeFaction, 'blackMarket') : null;
  const townProblem = town ? landmarkUseProblem(game, activeFaction, 'rabbittown') : null;
  const card = ALL_CARDS[effectiveCardId];
  const rabbitCard =
    card && cardMatchesSuit(card.suit, 'rabbit') ? effectiveCardId : p.hand.find((id) => ALL_CARDS[id] && cardMatchesSuit(ALL_CARDS[id]!.suit, 'rabbit'));
  const enemiesAtTown = town
    ? game.factions.filter(
        (f) =>
          f !== activeFaction &&
          ((town.warriors[f] ?? 0) > 0 ||
            town.buildings.some((b) => b.owner === f) ||
            town.tokens.some((t) => t.owner === f) ||
            game.players[f]?.vagabondClearingOrForest === String(town.id)),
      )
    : [];
  const target = defender && enemiesAtTown.includes(defender) ? defender : '';

  return (
    <div className="action-box">
      <h4>Landmarks</h4>
      {market && (
        <div className="action-row" title={LANDMARK_DEFS.blackMarket.description}>
          <span className="tag-chip">
            {LANDMARK_DEFS.blackMarket.name} (#{market.id})
          </span>
          <span className="muted-text">Swap {card ? card.name : 'the selected hand card'} with:</span>
          {game.blackMarketCards.map((_, i) => (
            <button
              key={i}
              className="btn btn-sm"
              disabled={marketProblem !== null || !card}
              title={marketProblem ?? undefined}
              onClick={() => onDispatch({ type: 'useLandmark', faction: activeFaction, landmark: 'blackMarket', cardId: effectiveCardId, swapIndex: i })}
            >
              Face-down card {i + 1}
            </button>
          ))}
        </div>
      )}
      {town && (
        <div className="action-row" title={LANDMARK_DEFS.rabbittown.description}>
          <span className="tag-chip">
            {LANDMARK_DEFS.rabbittown.name} (#{town.id})
          </span>
          <select value={target} onChange={(e) => setDefender(e.target.value as FactionId | '')} title="Battle in Rabbittown afterwards">
            <option value="">No battle</option>
            {enemiesAtTown.map((f) => (
              <option key={f} value={f}>
                Then battle {FACTIONS[f].shortName}
              </option>
            ))}
          </select>
          <button
            className="btn btn-sm"
            disabled={townProblem !== null || !rabbitCard}
            title={townProblem ?? undefined}
            onClick={() =>
              onDispatch({
                type: 'useLandmark',
                faction: activeFaction,
                landmark: 'rabbittown',
                cardId: rabbitCard,
                ...(target ? { defender: target } : {}),
              })
            }
          >
            Spend {rabbitCard ? ALL_CARDS[rabbitCard]!.name : 'a rabbit card'}: place {rabbittownWarriors(game, activeFaction)} warrior(s)
          </button>
        </div>
      )}
    </div>
  );
};
