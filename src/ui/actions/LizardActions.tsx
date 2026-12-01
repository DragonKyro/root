import React, { useState } from 'react';
import { FACTIONS } from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { conspiracyCost } from '@/game/factions/lizard';
import { areEnemies, countFactionPiecesInClearing, getClearingSuits } from '@/game/rules';
import type { FactionId } from '@/game/types';
import type { FactionActionProps } from './types';

/** Lizard Cult: Birdsong Conspiracies (10.4.3; Crusade is the Cult's only move/battle) and Daylight Rituals (10.5). */
export const LizardActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    effectiveCardId,
    onDispatch,
    moveFrom,
    moveTo,
    moveCount,
  } = props;
  const [target, setTarget] = useState<FactionId | ''>('');
  const [destTarget, setDestTarget] = useState<FactionId | ''>('');
  const [buildingSel, setBuildingSel] = useState<string>('');
  const [useFerry, setUseFerry] = useState(false);
  if (activeFaction !== 'lizard') return null;

  const c = game.clearings[curClearingId];
  const isOutcast = (cid: number) => getClearingSuits(game, cid).includes(p.outcastSuit);
  const battleHere = game.factions.filter((f) => f !== 'lizard' && canInitiateBattle(game, 'lizard', f, curClearingId));
  const convertHere = game.factions.filter((f) => f !== 'lizard' && areEnemies(game, 'lizard', f) && (c?.warriors[f] ?? 0) > 0);
  const tgt = target && battleHere.includes(target) ? target : battleHere[0];
  const convTgt = target && convertHere.includes(target) ? target : convertHere[0];
  const enemyBuildings = (c?.buildings ?? []).filter((b) => b.owner !== 'lizard' && areEnemies(game, 'lizard', b.owner));
  const bSel = enemyBuildings.find((b) => b.id === buildingSel) ?? enemyBuildings[0];
  // Enemies at the Crusade destination (they may still be battled after the move).
  const destEnemies = game.factions.filter((f) => f !== 'lizard' && areEnemies(game, 'lizard', f) && countFactionPiecesInClearing(game, moveTo, f) > 0);
  const dTgt = destTarget && destEnemies.includes(destTarget) ? destTarget : '';
  const ferryHere = game.ferryClearingId === moveFrom && !game.usedFerryThisTurn;

  return (
    <div className="action-box">
      <h4>
        Lizard Cult (Outcast: {p.outcastHated ? 'HATED ' : ''}
        {p.outcastSuit.toUpperCase()} · Acolytes: {p.acolytes})
      </h4>
      {game.turnPhase === 'birdsong' && (
        <>
          <div className="action-row">
            <span className="muted-text">
              Crusade {conspiracyCost(p, 'crusade')} · Convert {conspiracyCost(p, 'convert')} · Sanctify {conspiracyCost(p, 'sanctify')} acolytes
            </span>
          </div>
          <div className="action-row">
            <span className="muted-text">Crusade move (Move bar):</span>
            <select value={dTgt} onChange={(e) => setDestTarget(e.target.value as FactionId | '')} title="Optional battle in the destination">
              <option value="">then no battle</option>
              {destEnemies.map((f) => (
                <option key={f} value={f}>then battle {FACTIONS[f].shortName}</option>
              ))}
            </select>
            <button
              className="btn btn-sm"
              disabled={!isOutcast(moveFrom)}
              title={isOutcast(moveFrom) ? undefined : 'The origin must be an Outcast clearing'}
              onClick={() =>
                onDispatch({
                  type: 'lizardConspiracy',
                  faction: 'lizard',
                  kind: 'crusade',
                  clearingId: moveFrom,
                  toClearingId: moveTo,
                  count: moveCount,
                  targetFaction: dTgt || undefined,
                  useFerry: (ferryHere && useFerry) || undefined,
                })
              }
            >
              Crusade #{moveFrom}→#{moveTo} ×{moveCount}
            </button>
            {ferryHere && (
              <label>
                <input type="checkbox" checked={useFerry} onChange={(e) => setUseFerry(e.target.checked)} /> Ferry
              </label>
            )}
          </div>
          {isOutcast(curClearingId) && (
            <div className="action-row">
              <span className="muted-text">In #{curClearingId}:</span>
              {battleHere.length > 0 && (
                <>
                  <select value={tgt ?? ''} onChange={(e) => setTarget(e.target.value as FactionId)}>
                    {battleHere.map((f) => (
                      <option key={f} value={f}>{FACTIONS[f].shortName}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => tgt && onDispatch({ type: 'lizardConspiracy', faction: 'lizard', kind: 'crusade', clearingId: curClearingId, targetFaction: tgt })}
                  >
                    Crusade: battle {tgt ? FACTIONS[tgt].shortName : ''}
                  </button>
                </>
              )}
              {convertHere.length > 0 && (
                <button
                  className="btn btn-sm"
                  onClick={() => convTgt && onDispatch({ type: 'lizardConspiracy', faction: 'lizard', kind: 'convert', clearingId: curClearingId, targetFaction: convTgt })}
                >
                  Convert a {convTgt ? FACTIONS[convTgt].shortName : ''} warrior
                </button>
              )}
              {enemyBuildings.length > 0 && (
                <>
                  <select value={bSel?.id ?? ''} onChange={(e) => setBuildingSel(e.target.value)}>
                    {enemyBuildings.map((b) => (
                      <option key={b.id} value={b.id}>{FACTIONS[b.owner].shortName} {b.type}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      bSel && onDispatch({ type: 'lizardConspiracy', faction: 'lizard', kind: 'sanctify', clearingId: curClearingId, buildingId: bSel.id, targetFaction: bSel.owner })
                    }
                  >
                    Sanctify → {p.outcastSuit} garden
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
      {game.turnPhase === 'daylight' && effectiveCardId && (
        <div className="action-row">
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'lizardRitual',
                faction: 'lizard',
                kind: 'build',
                cardId: effectiveCardId,
                clearingId: curClearingId,
              })
            }
          >
            Ritual: Build Garden (#{curClearingId})
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'lizardRitual',
                faction: 'lizard',
                kind: 'recruit',
                cardId: effectiveCardId,
                clearingId: curClearingId,
              })
            }
          >
            Ritual: Recruit (#{curClearingId})
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={() =>
              onDispatch({
                type: 'lizardRitual',
                faction: 'lizard',
                kind: 'score',
                cardId: effectiveCardId,
              })
            }
          >
            Ritual: Score Gardens
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              onDispatch({
                type: 'lizardRitual',
                faction: 'lizard',
                kind: 'sacrifice',
                cardId: effectiveCardId,
              })
            }
          >
            Ritual: Sacrifice Bird (+1 Acolyte)
          </button>
        </div>
      )}
    </div>
  );
};
