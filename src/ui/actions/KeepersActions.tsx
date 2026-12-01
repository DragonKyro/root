import React, { useState } from 'react';
import {
  ALL_CARDS,
  FACTIONS,
} from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { getAdjacentClearings } from '@/game/rules';
import type {
  FactionId,
  RelicToken,
  RelicType,
  RetinueColumn,
} from '@/game/types';
import type { FactionActionProps } from './types';

const COLUMNS: { id: RetinueColumn; label: string }[] = [
  { id: 'move', label: 'Move' },
  { id: 'battleDelve', label: 'Battle then Delve' },
  { id: 'moveRecover', label: 'Move or Recover' },
];

function relicText(r: RelicToken): string {
  return r.faceUp ? `${r.type} ${r.value}` : `${r.type} ?`;
}

export const KeepersActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
  } = props;
  const [retinueCol, setRetinueCol] = useState<RetinueColumn>('move');
  const [encampChoice, setEncampChoice] = useState<string>('0:front');
  const [moveTo, setMoveTo] = useState<number | ''>('');
  const [moveCount, setMoveCount] = useState<number>(1);
  const [useFerry, setUseFerry] = useState<boolean>(false);
  const [relicSel, setRelicSel] = useState<string[]>([]);
  const [defender, setDefender] = useState<FactionId | ''>('');
  const [delveChoice, setDelveChoice] = useState<string>('');
  const [recoverMode, setRecoverMode] = useState<'move' | 'recover'>('recover');
  const [gatherCol, setGatherCol] = useState<RetinueColumn>('battleDelve');
  const [shiftCard, setShiftCard] = useState<string>('');
  const [shiftTo, setShiftTo] = useState<RetinueColumn>('move');

  if (activeFaction !== 'keepers') return null;

  const c = game.clearings[curClearingId];
  const relicsHere = (c?.tokens ?? []).filter((t) => t.type === 'relic' && t.relic).map((t) => t.relic!);
  const waystationsHere = (c?.buildings ?? []).filter((b) => b.owner === 'keepers' && b.type.startsWith('waystation_'));
  const wsTypesHere = waystationsHere.map((b) => b.type.replace('waystation_', '') as RelicType);
  const adjacent = getAdjacentClearings(game, curClearingId, 'keepers');
  const dest = moveTo !== '' && adjacent.includes(moveTo) ? moveTo : adjacent[0];
  const battleable = game.factions.filter((f) => f !== 'keepers' && canInitiateBattle(game, 'keepers', f, curClearingId));
  const delveRelics = Object.values(game.forests)
    .filter((f) => f.adjacentClearings.includes(curClearingId))
    .flatMap((f) => f.relics.map((r) => ({ forest: f, relic: r })));
  const isMove = retinueCol === 'move' || (retinueCol === 'moveRecover' && recoverMode === 'move');
  const isRecover = retinueCol === 'moveRecover' && recoverMode === 'recover';
  const selectableRelics = isRecover ? relicsHere.filter((r) => wsTypesHere.includes(r.type)) : relicsHere;
  const chosenRelics = relicSel.filter((id) => selectableRelics.some((r) => r.id === id));
  const totalRetinue = p.retinue.move.length + p.retinue.battleDelve.length + p.retinue.moveRecover.length;
  const allRetinue = COLUMNS.flatMap((col) => p.retinue[col.id].map((cid) => ({ col: col.id, cid })));

  const toggleRelic = (id: string) =>
    setRelicSel((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));

  const useCard = (cid: string) => {
    if (isMove) {
      if (dest === undefined) return;
      onDispatch({
        type: 'keepersRetinueAct',
        faction: 'keepers',
        column: retinueCol,
        cardId: cid,
        clearingId: curClearingId,
        toClearingId: dest,
        count: moveCount,
        relicIds: chosenRelics,
        useFerry: useFerry || undefined,
      });
    } else if (retinueCol === 'battleDelve') {
      const [forestId, relicId] = delveChoice && delveChoice !== 'skip' ? delveChoice.split('|') : [];
      onDispatch({
        type: 'keepersRetinueAct',
        faction: 'keepers',
        column: 'battleDelve',
        cardId: cid,
        clearingId: curClearingId,
        defender: defender || undefined,
        forestId,
        relicId,
        delve: delveChoice === 'skip' ? false : undefined,
      });
    } else {
      onDispatch({
        type: 'keepersRetinueAct',
        faction: 'keepers',
        column: 'moveRecover',
        cardId: cid,
        clearingId: curClearingId,
        relicIds: chosenRelics.length > 0 ? chosenRelics : undefined,
      });
    }
    setRelicSel([]);
  };

  const [wsIdxStr, wsFace] = encampChoice.split(':');
  const encampWs = p.waystationsInSupply[Number(wsIdxStr)] ?? p.waystationsInSupply[0];

  return (
    <div className="action-box">
      <h4>Keepers in Iron</h4>
      {game.turnPhase === 'birdsong' && (
        <div className="action-row">
          {p.waystationsInSupply.length > 0 && (
            <>
              <select value={encampChoice} onChange={(e) => setEncampChoice(e.target.value)}>
                {p.waystationsInSupply.flatMap((ws, i) => [
                  <option key={`${i}f`} value={`${i}:front`}>
                    {ws.front} (back {ws.back})
                  </option>,
                  <option key={`${i}b`} value={`${i}:back`}>
                    {ws.back} (back {ws.front})
                  </option>,
                ])}
              </select>
              <button
                className="btn btn-sm"
                disabled={!encampWs}
                onClick={() =>
                  encampWs &&
                  onDispatch({
                    type: 'keepersEncamp',
                    faction: 'keepers',
                    clearingId: curClearingId,
                    relicType: wsFace === 'back' ? encampWs.back : encampWs.front,
                    backType: wsFace === 'back' ? encampWs.front : encampWs.back,
                  })
                }
              >
                Encamp (#{curClearingId})
              </button>
            </>
          )}
          {wsTypesHere.map((t, i) => (
            <button
              key={`${t}${i}`}
              className="btn btn-sm"
              onClick={() => onDispatch({ type: 'keepersDecamp', faction: 'keepers', clearingId: curClearingId, relicType: t })}
            >
              Decamp {t} waystation (#{curClearingId})
            </button>
          ))}
          {effectiveCardId && (
            <button
              className="btn btn-sm"
              onClick={() =>
                onDispatch({ type: 'keepersRecruit', faction: 'keepers', clearingId: curClearingId, cardId: effectiveCardId })
              }
            >
              Recruit 2 Warriors (#{curClearingId})
            </button>
          )}
          <span className="muted-text">Order: Encamp, Decamp, Recruit</span>
        </div>
      )}
      {game.turnPhase === 'daylight' && (
        <>
          <div className="action-row">
            <select value={retinueCol} onChange={(e) => setRetinueCol(e.target.value as RetinueColumn)}>
              {COLUMNS.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.label}
                </option>
              ))}
            </select>
            {retinueCol === 'moveRecover' && (
              <select value={recoverMode} onChange={(e) => setRecoverMode(e.target.value as 'move' | 'recover')}>
                <option value="recover">Recover</option>
                <option value="move">Move</option>
              </select>
            )}
            {isMove && (
              <>
                <label>
                  To
                  <select value={dest ?? ''} onChange={(e) => setMoveTo(Number(e.target.value))}>
                    {adjacent.map((id) => (
                      <option key={id} value={id}>
                        #{id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Warriors
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={moveCount}
                    onChange={(e) => setMoveCount(Math.max(1, Number(e.target.value)))}
                    style={{ width: 52 }}
                  />
                </label>
                {game.ferryClearingId === curClearingId && (
                  <label>
                    <input type="checkbox" checked={useFerry} onChange={(e) => setUseFerry(e.target.checked)} /> Ferry
                  </label>
                )}
              </>
            )}
            {retinueCol === 'battleDelve' && (
              <>
                <label>
                  Battle
                  <select value={defender} onChange={(e) => setDefender(e.target.value as FactionId | '')}>
                    <option value="">{battleable.length > 0 ? 'auto' : 'none'}</option>
                    {battleable.map((f) => (
                      <option key={f} value={f}>
                        {FACTIONS[f].shortName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Delve
                  <select value={delveChoice} onChange={(e) => setDelveChoice(e.target.value)}>
                    <option value="">decide after battle</option>
                    <option value="skip">do not delve</option>
                    {delveRelics.map(({ forest, relic }) => (
                      <option key={relic.id} value={`${forest.id}|${relic.id}`}>
                        {relicText(relic)} from {forest.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
          {(isMove || isRecover) && selectableRelics.length > 0 && (
            <div className="action-row">
              <span className="muted-text">{isRecover ? 'Recover in order:' : 'Carry relics (1 per warrior):'}</span>
              {selectableRelics.map((r) => {
                const pos = chosenRelics.indexOf(r.id);
                return (
                  <button
                    key={r.id}
                    className={`btn btn-sm ${pos >= 0 ? 'btn-accent' : ''}`}
                    onClick={() => toggleRelic(r.id)}
                  >
                    {pos >= 0 ? `${pos + 1}. ` : ''}
                    {relicText(r)}
                  </button>
                );
              })}
            </div>
          )}
          <div className="action-row">
            {p.retinue[retinueCol]
              .filter((cid) => !p.retinueUsedThisTurn[retinueCol].includes(cid))
              .map((cid) => (
                <button key={cid} className="btn btn-xs btn-primary" onClick={() => useCard(cid)}>
                  Use {ALL_CARDS[cid]?.name} ({ALL_CARDS[cid]?.suit}) in #{curClearingId}
                </button>
              ))}
            <span className="muted-text">Columns go left to right</span>
          </div>
        </>
      )}
      {game.turnPhase === 'evening' && (
        <>
          <div className="action-row">
            <select value={gatherCol} onChange={(e) => setGatherCol(e.target.value as RetinueColumn)}>
              {COLUMNS.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.label}
                </option>
              ))}
            </select>
            <button
              className="btn btn-sm"
              disabled={!effectiveCardId || p.keepersGatherMode === 'shift' || totalRetinue >= 10}
              onClick={() =>
                effectiveCardId &&
                onDispatch({ type: 'keepersAddRetinue', faction: 'keepers', cardId: effectiveCardId, column: gatherCol })
              }
            >
              Add {effectiveCardId ? ALL_CARDS[effectiveCardId]?.name : 'selected card'} to Retinue
            </button>
            <span className="muted-text">Retinue {totalRetinue}/10</span>
          </div>
          <div className="action-row">
            <select value={shiftCard} onChange={(e) => setShiftCard(e.target.value)}>
              <option value="">Shift a Retinue card...</option>
              {allRetinue.map(({ col, cid }) => (
                <option key={`${col}:${cid}`} value={`${col}:${cid}`}>
                  {ALL_CARDS[cid]?.name} [{col}]
                </option>
              ))}
            </select>
            <select value={shiftTo} onChange={(e) => setShiftTo(e.target.value as RetinueColumn)}>
              {COLUMNS.map((col) => (
                <option key={col.id} value={col.id}>
                  to {col.label}
                </option>
              ))}
            </select>
            <button
              className="btn btn-sm"
              disabled={!shiftCard || Boolean(p.keepersGatherMode)}
              onClick={() => {
                const [fromColumn, cardId] = shiftCard.split(':') as [RetinueColumn, string];
                onDispatch({ type: 'keepersShiftRetinue', faction: 'keepers', cardId, fromColumn, toColumn: shiftTo });
              }}
            >
              Shift
            </button>
            <span className="muted-text">Add any number OR shift one</span>
          </div>
        </>
      )}
    </div>
  );
};
