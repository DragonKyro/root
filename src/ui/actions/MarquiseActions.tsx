import React, { useState } from 'react';
import {
  ALL_CARDS,
  MARQUISE_BUILDING_COST,
} from '@/game/cards';
import { tookFactionActionThisPhase } from '@/game/engine';
import { getConnectedRuledClearings } from '@/game/rules';
import type { FactionActionProps } from './types';

export const MarquiseActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
  } = props;
  // 6.5.4.II: optional explicit wood sources (one entry per wood), default nearest-first.
  const [woodFrom, setWoodFrom] = useState<number[]>([]);
  if (activeFaction !== 'marquise' || game.turnPhase !== 'daylight') return null;

  const woodSources =
    getConnectedRuledClearings(game, 'marquise', curClearingId)
      .map((cid) => ({ cid, wood: game.clearings[cid]!.tokens.filter((t) => t.type === 'wood').length }))
      .filter((s) => s.wood > 0);
  const costOf = (bType: 'sawmill' | 'workshop' | 'recruiter') => {
    const built = bType === 'sawmill' ? p.sawmillsBuilt : bType === 'workshop' ? p.workshopsBuilt : p.recruitersBuilt;
    return built >= 6 ? null : MARQUISE_BUILDING_COST[built]!;
  };

  return (
    <div className="action-box">
      <h4>Marquise Daylight Actions (Clearing #{curClearingId})</h4>
      <div className="action-row">
        <span className="muted-text">
          {tookFactionActionThisPhase(game, 'marquise') ? 'Actions started: crafting is over (6.5).' : 'Craft first, then take actions (6.5).'}
        </span>
        {p.marchMovesRemaining > 0 && <span className="tag-chip">March: 1 more move (do it now or lose it)</span>}
      </div>
      <div className="action-row">
        {(['sawmill', 'workshop', 'recruiter'] as const).map((bType) => {
          const cost = costOf(bType);
          return (
            <button
              key={bType}
              className="btn btn-sm"
              disabled={cost === null}
              onClick={() => {
                const ok = onDispatch({
                  type: 'marquiseBuild',
                  faction: 'marquise',
                  clearingId: curClearingId,
                  buildingType: bType,
                  woodFrom: woodFrom.length > 0 ? woodFrom : undefined,
                });
                if (ok) setWoodFrom([]);
              }}
            >
              Build {bType} (#{curClearingId}, {cost ?? '—'} wood)
            </button>
          );
        })}
        <button
          className="btn btn-sm"
          disabled={p.recruitedThisTurn}
          onClick={() => onDispatch({ type: 'marquiseRecruit', faction: 'marquise' })}
        >
          Recruit All
        </button>
        {effectiveCardId && (
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'marquiseOverwork',
                faction: 'marquise',
                clearingId: curClearingId,
                cardId: effectiveCardId,
              })
            }
          >
            Overwork (#{curClearingId})
          </button>
        )}
        {effectiveCardId && ALL_CARDS[effectiveCardId]?.suit === 'bird' && (
          <button
            className="btn btn-sm btn-accent"
            onClick={() =>
              onDispatch({
                type: 'marquiseSpendBird',
                faction: 'marquise',
                cardId: effectiveCardId,
              })
            }
          >
            Spend Bird (+1 Action)
          </button>
        )}
      </div>
      {woodSources.length > 0 && (
        <div className="action-row">
          <span className="muted-text">Wood to spend (click in order, optional):</span>
          {woodSources.map((s) => (
            <button
              key={s.cid}
              className="btn btn-xs"
              disabled={woodFrom.filter((x) => x === s.cid).length >= s.wood}
              onClick={() => setWoodFrom([...woodFrom, s.cid])}
            >
              #{s.cid} ({s.wood - woodFrom.filter((x) => x === s.cid).length})
            </button>
          ))}
          {woodFrom.length > 0 && (
            <>
              <span className="tag-chip">From: {woodFrom.map((c) => `#${c}`).join(', ')}</span>
              <button className="btn btn-xs" onClick={() => setWoodFrom([])}>
                Clear
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
