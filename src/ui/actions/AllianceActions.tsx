import React, { useState } from 'react';
import {
  ALL_CARDS,
} from '@/game/cards';
import {
  cardMatchesClearing,
} from '@/game/rules';
import { allianceCanSpreadTo, allianceRevoltProblem, allianceSpreadCost } from '@/game/factions/alliance';
import type { FactionActionProps } from './types';

export const AllianceActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
  } = props;
  // Supporters picked for the next Revolt / Spread Sympathy (default: matching, non-birds first).
  const [picked, setPicked] = useState<string[]>([]);
  if (activeFaction !== 'alliance') return null;

  const selected = picked.filter((sid) => p.supporters.includes(sid));
  const matching = p.supporters
    .filter((sid) => cardMatchesClearing(game, ALL_CARDS[sid]!.suit, curClearingId, true))
    .sort((a, b) => Number(ALL_CARDS[a]?.suit === 'bird') - Number(ALL_CARDS[b]?.suit === 'bird'));
  const choose = (n: number) => (selected.length === n ? selected : matching.slice(0, n));
  const revoltProblem = allianceRevoltProblem(game, p, curClearingId);
  const spreadCost = allianceSpreadCost(game, p, curClearingId);
  const toggle = (sid: string) =>
    setPicked(selected.includes(sid) ? selected.filter((x) => x !== sid) : [...selected, sid]);

  return (
    <div className="action-box">
      <h4>Woodland Alliance ({p.supporters.length} Supporters, {p.officers} Officers)</h4>
      {game.turnPhase === 'birdsong' && (
        <>
          <div className="action-row">
            <span className="muted-text">Supporters (click to pick):</span>
            {p.supporters.map((sid, i) => (
              <button
                key={`${sid}_${i}`}
                className={`btn btn-xs ${selected.includes(sid) ? 'btn-primary' : ''}`}
                onClick={() => toggle(sid)}
              >
                {ALL_CARDS[sid]?.name} ({ALL_CARDS[sid]?.suit})
              </button>
            ))}
          </div>
          <div className="action-row">
            <button
              className="btn btn-sm btn-danger"
              disabled={Boolean(revoltProblem) || p.allianceSpreadThisTurn}
              title={p.allianceSpreadThisTurn ? 'Revolt comes before Spread Sympathy (8.4)' : revoltProblem ?? ''}
              onClick={() => {
                const ids = choose(2);
                const ok = onDispatch({
                  type: 'allianceRevolt',
                  faction: 'alliance',
                  clearingId: curClearingId,
                  supporterIds: [ids[0] ?? '', ids[1] ?? ''],
                });
                if (ok) setPicked([]);
              }}
            >
              Revolt in #{curClearingId} (2 supporters)
            </button>
            <button
              className="btn btn-sm btn-primary"
              disabled={!allianceCanSpreadTo(game, curClearingId)}
              onClick={() => {
                const ok = onDispatch({
                  type: 'allianceSpreadSympathy',
                  faction: 'alliance',
                  clearingId: curClearingId,
                  supporterIds: choose(spreadCost),
                });
                if (ok) setPicked([]);
              }}
            >
              Spread Sympathy to #{curClearingId} ({spreadCost} supporters)
            </button>
          </div>
        </>
      )}
      {game.turnPhase === 'daylight' && effectiveCardId && (
        <div className="action-row">
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'allianceMobilize',
                faction: 'alliance',
                cardId: effectiveCardId,
              })
            }
          >
            Mobilize Card to Supporters
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'allianceTrain',
                faction: 'alliance',
                cardId: effectiveCardId,
              })
            }
          >
            Train Officer
          </button>
        </div>
      )}
      {game.turnPhase === 'evening' && (
        <div className="action-row">
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'allianceRecruit',
                faction: 'alliance',
                clearingId: curClearingId,
              })
            }
          >
            Recruit at Base (#{curClearingId})
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'allianceOrganize',
                faction: 'alliance',
                clearingId: curClearingId,
              })
            }
          >
            Organize Sympathy (#{curClearingId})
          </button>
          <span className="muted-text">Move/Battle: shared bar (1 Military Operation each)</span>
        </div>
      )}
    </div>
  );
};
