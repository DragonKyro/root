import React, { useState } from 'react';
import { FACTIONS } from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { getAdjacentClearings, prefersPondDraw } from '@/game/rules';
import type { BaseSuit, FactionId, GameState } from '@/game/types';
import type { FactionActionProps } from './types';

/** 16.2.3.I Pond toggle (shared with the Negotiations panel for other players). */
export const PondToggle: React.FC<{ game: GameState; faction: FactionId; onDispatch: FactionActionProps['onDispatch'] }> = ({
  game,
  faction,
  onDispatch,
}) => {
  if (!game.players.diaspora) return null;
  const on = prefersPondDraw(game, faction);
  return (
    <button
      className="btn btn-xs"
      title="16.2.3.I: when you draw, you may take the first card from the top of the Pond"
      onClick={() => onDispatch({ type: 'diasporaSetPondDraw', faction, enabled: !on })}
    >
      Pond draws: {on ? 'ON' : 'OFF'} ({game.pondPile.length} in Pond)
    </button>
  );
};

export const DiasporaActions: React.FC<FactionActionProps> = (props) => {
  const { game, p, activeFaction, curClearingId, effectiveCardId, onDispatch } = props;
  const [moveCounts, setMoveCounts] = useState<Record<number, number>>({});
  const [followUp, setFollowUp] = useState<string>('enclave');
  const [useFerry, setUseFerry] = useState(false);
  if (activeFaction !== 'diaspora') return null;

  const cur = game.clearings[curClearingId];
  const adj = getAdjacentClearings(game, curClearingId, 'diaspora').filter(
    (a) => (game.clearings[a]?.warriors.diaspora ?? 0) > 0,
  );
  const defenders = game.factions.filter((f) => f !== 'diaspora' && canInitiateBattle(game, 'diaspora', f, curClearingId));
  const settle = () => {
    const fromClearings = adj
      .filter((a) => (moveCounts[a] ?? 0) > 0)
      .map((a) => ({ fromId: a, count: moveCounts[a]!, useFerry: useFerry && game.ferryClearingId === a ? true : undefined }));
    const ok = onDispatch({
      type: 'diasporaSettle',
      faction: 'diaspora',
      clearingId: curClearingId,
      fromClearings,
      followUp: followUp.startsWith('battle:') ? 'battle' : (followUp as 'enclave' | 'none'),
      defender: followUp.startsWith('battle:') ? (followUp.slice(7) as FactionId) : undefined,
    });
    if (ok) setMoveCounts({});
  };

  return (
    <div className="action-box">
      <h4>Lilypad Diaspora ({p.enclavesInSupply} Enclaves in Supply)</h4>
      {game.turnPhase === 'birdsong' && !p.ralliedOrReconciledThisTurn && (
        <div className="action-row">
          <button className="btn btn-sm btn-primary" onClick={() => onDispatch({ type: 'diasporaRallyOrReconcile', faction: 'diaspora', mode: 'rally' })}>
            Rally (+1 Warrior at Militant Enclaves)
          </button>
          <button className="btn btn-sm" onClick={() => onDispatch({ type: 'diasporaRallyOrReconcile', faction: 'diaspora', mode: 'reconcile' })}>
            Reconcile All (Militant → Peaceful)
          </button>
          {cur?.tokens.some((t) => t.type === 'enclave_militant') && (
            <button
              className="btn btn-sm"
              onClick={() => onDispatch({ type: 'diasporaRallyOrReconcile', faction: 'diaspora', mode: 'reconcile', clearingIds: [curClearingId] })}
            >
              Reconcile only #{curClearingId}
            </button>
          )}
        </div>
      )}
      {game.turnPhase === 'daylight' && (
        <>
          <div className="action-row">
            <span>Settle #{curClearingId} — move in from:</span>
            {adj.length === 0 && <span className="muted-text">(no adjacent Diaspora warriors)</span>}
            {adj.map((a) => (
              <label key={a}>
                #{a}
                <input
                  type="number"
                  min={0}
                  max={game.clearings[a]!.warriors.diaspora ?? 0}
                  value={moveCounts[a] ?? 0}
                  onChange={(e) => setMoveCounts({ ...moveCounts, [a]: Math.max(0, Number(e.target.value)) })}
                  style={{ width: 44 }}
                />
              </label>
            ))}
            {game.ferryClearingId !== null && adj.includes(game.ferryClearingId) && (
              <label>
                <input type="checkbox" checked={useFerry} onChange={(e) => setUseFerry(e.target.checked)} /> Ferry
              </label>
            )}
          </div>
          <div className="action-row">
            <select value={followUp} onChange={(e) => setFollowUp(e.target.value)}>
              <option value="enclave">then place Peaceful enclave</option>
              <option value="none">then nothing</option>
              {defenders.map((f) => (
                <option key={f} value={`battle:${f}`}>
                  then battle {FACTIONS[f].shortName}
                </option>
              ))}
            </select>
            <button className="btn btn-sm btn-primary" onClick={settle}>
              Settle #{curClearingId}
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => onDispatch({ type: 'diasporaProvoke', faction: 'diaspora', clearingId: curClearingId })}>
              Provoke #{curClearingId}
            </button>
          </div>
        </>
      )}
      {game.turnPhase === 'evening' && effectiveCardId && !p.integratedThisTurn && (
        <div className="action-row">
          {(['fox', 'rabbit', 'mouse'] as BaseSuit[]).map((s) => (
            <button
              key={s}
              className="btn btn-xs btn-primary"
              onClick={() => onDispatch({ type: 'diasporaIntegrate', faction: 'diaspora', cardId: effectiveCardId, suit: s })}
            >
              Integrate {s.toUpperCase()}
            </button>
          ))}
        </div>
      )}
      <div className="action-row">
        <PondToggle game={game} faction="diaspora" onDispatch={onDispatch} />
      </div>
    </div>
  );
};
