import React, { useState } from 'react';
import {
  ALL_CARDS,
  EYRIE_LEADERS,
  FACTIONS,
} from '@/game/cards';
import {
  getEyrieCurrentDecreeColumn,
} from '@/game/rules';
import { eyrieBlockedDecreeCards, eyrieDecreeOptions, unresolvedCards } from '@/game/factions/eyrie';
import type {
  DecreeColumn,
} from '@/game/types';
import type { FactionActionProps } from './types';

export const EyrieActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
  } = props;
  const [decreeCol, setDecreeCol] = useState<DecreeColumn>('recruit');
  const [pickedCard, setPickedCard] = useState<string>('');
  const [moveDest, setMoveDest] = useState<string>('');
  const [count, setCount] = useState<number>(1);
  if (activeFaction !== 'eyrie') return null;

  const curCol = getEyrieCurrentDecreeColumn(p);
  const decreeSummary = (['recruit', 'move', 'battle', 'build'] as const)
    .map((col) => `${col}: ${p.decree[col].map((cid) => ALL_CARDS[cid]?.suit ?? '?').join('/') || '—'}`)
    .join(' · ');

  const daylight = () => {
    if (!curCol) return <span className="muted-text">All Decree columns resolved.</span>;
    const unresolved = unresolvedCards(p, curCol);
    const cardId = unresolved.includes(pickedCard) ? pickedCard : unresolved[0]!;
    const card = ALL_CARDS[cardId];
    // Legal resolutions for this card starting in the selected clearing.
    const here = eyrieDecreeOptions(game, p, curCol, cardId).filter((o) => o.clearingId === curClearingId);
    const blocked = eyrieBlockedDecreeCards(game, p);
    const moveOpts = here.filter((o) => o.column === 'move');
    const dest = moveOpts.find((o) => `${o.toClearingId}${o.useFerry ? 'f' : ''}` === moveDest) ?? moveOpts[0];
    const maxCount = game.clearings[curClearingId]?.warriors.eyrie ?? 0;
    return (
      <>
        <div className="action-row">
          <span>
            Resolve <strong>{curCol.toUpperCase()}</strong>:
          </span>
          <select value={cardId} onChange={(e) => setPickedCard(e.target.value)}>
            {unresolved.map((cid, i) => (
              <option key={`${cid}_${i}`} value={cid}>
                {ALL_CARDS[cid]?.name} ({ALL_CARDS[cid]?.suit})
              </option>
            ))}
          </select>
          <span className="muted-text">in clearing #{curClearingId}</span>
        </div>
        <div className="action-row">
          {here.length === 0 && (
            <span className="muted-text">
              {card?.suit} card: no legal {curCol} in #{curClearingId} — select another clearing.
            </span>
          )}
          {(curCol === 'recruit' || curCol === 'build') && here.length > 0 && (
            <button className="btn btn-sm btn-primary" onClick={() => onDispatch(here[0]!)}>
              {curCol === 'recruit' ? 'Recruit' : 'Build Roost'} in #{curClearingId}
            </button>
          )}
          {curCol === 'move' && dest && (
            <>
              <select value={`${dest.toClearingId}${dest.useFerry ? 'f' : ''}`} onChange={(e) => setMoveDest(e.target.value)}>
                {moveOpts.map((o) => (
                  <option key={`${o.toClearingId}${o.useFerry ? 'f' : ''}`} value={`${o.toClearingId}${o.useFerry ? 'f' : ''}`}>
                    to #{o.toClearingId}
                    {o.useFerry ? ' (Ferry)' : ''}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={maxCount}
                value={Math.min(Math.max(1, count), Math.max(1, maxCount))}
                onChange={(e) => setCount(Math.max(1, Number(e.target.value)))}
                style={{ width: 52 }}
              />
              <button
                className="btn btn-sm btn-primary"
                onClick={() => onDispatch({ ...dest, count: Math.min(Math.max(1, count), Math.max(1, maxCount)) })}
              >
                Move
              </button>
            </>
          )}
          {curCol === 'battle' &&
            here.map((o) => (
              <button key={o.defender} className="btn btn-sm btn-danger" onClick={() => onDispatch(o)}>
                Battle {FACTIONS[o.defender!].shortName}
              </button>
            ))}
          {blocked.length > 0 && (
            <button
              className="btn btn-sm btn-danger"
              title="7.7: a Decree card that cannot be resolved throws the Eyrie into turmoil"
              onClick={() => onDispatch({ type: 'endPhase', faction: 'eyrie' })}
            >
              Cannot resolve {ALL_CARDS[blocked[0]!]?.name} → Turmoil
            </button>
          )}
        </div>
      </>
    );
  };

  return (
    <div className="action-box">
      <h4>
        Eyrie Decree ({curCol ?? (game.turnPhase === 'birdsong' ? 'Birdsong Add' : 'done')}) — Leader:{' '}
        {p.eyrieLeader ? EYRIE_LEADERS[p.eyrieLeader].name : '—'}
      </h4>
      <div className="action-row">
        <span className="muted-text">{decreeSummary}</span>
        <span className="muted-text">
          Face-up leaders: {p.availableLeaders.map((l) => EYRIE_LEADERS[l].name).join(', ') || 'none (A New Clutch)'}
        </span>
      </div>
      {game.turnPhase === 'birdsong' && (
        <div className="action-row">
          <select value={decreeCol} onChange={(e) => setDecreeCol(e.target.value as DecreeColumn)}>
            <option value="recruit">Recruit</option>
            <option value="move">Move</option>
            <option value="battle">Battle</option>
            <option value="build">Build</option>
          </select>
          <button
            className="btn btn-sm btn-primary"
            disabled={!effectiveCardId || p.decreeCardsAddedThisTurn >= 2}
            onClick={() =>
              onDispatch({
                type: 'eyrieAddToDecree',
                faction: 'eyrie',
                cardId: effectiveCardId,
                column: decreeCol,
              })
            }
          >
            Add Selected Card to [{decreeCol.toUpperCase()}] ({p.decreeCardsAddedThisTurn}/2)
          </button>
        </div>
      )}
      {game.turnPhase === 'daylight' && daylight()}
    </div>
  );
};
