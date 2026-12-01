import React, { useState } from 'react';
import { ALL_CARDS, FACTIONS } from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import { canMoveBetween, getAdjacentClearings } from '@/game/rules';
import type { Action, FactionId } from '@/game/types';
import type { FactionActionProps } from './types';

export const CouncilActions: React.FC<FactionActionProps> = (props) => {
  const { game, p, activeFaction, curClearingId, effectiveCardId, onDispatch } = props;
  const [moveTo, setMoveTo] = useState<number>(0);
  const [moveCount, setMoveCount] = useState<number>(1);
  const [loyalists, setLoyalists] = useState<number>(-1);
  const [revealedPick, setRevealedPick] = useState<string>('');
  const [banishTo, setBanishTo] = useState<number>(0);
  const [banishDef, setBanishDef] = useState<string>('');
  if (activeFaction !== 'council') return null;

  const cur = game.clearings[curClearingId];
  const hasAssembly = !!cur?.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing');
  const defenders = game.factions.filter((f) => f !== 'council' && canInitiateBattle(game, 'council', f, curClearingId));
  const moveTargets = getAdjacentClearings(game, curClearingId, 'council');
  const revealedCard = p.revealedCards.includes(revealedPick) ? revealedPick : p.revealedCards[0] ?? '';
  const banishDefender = (defenders.includes(banishDef as FactionId) ? banishDef : defenders[0]) as FactionId | undefined;
  const banishTargets = banishDefender
    ? Object.values(game.clearings)
        .map((c) => c.id)
        .filter((to) => canMoveBetween(game, banishDefender, curClearingId, to, { ignoreRule: true }))
    : [];
  const reveal = (kind: 'move' | 'recruit' | 'battle' | 'assemble', extra: Partial<Extract<Action, { type: 'councilBirdsongAct' }>> = {}) =>
    onDispatch({ ...extra, type: 'councilBirdsongAct', faction: 'council', cardId: effectiveCardId, kind, clearingId: curClearingId });
  const convene = (kind: 'banish' | 'agitate' | 'empower' | 'skip', extra: Partial<Extract<Action, { type: 'councilConvene' }>> = {}) =>
    onDispatch({ ...extra, type: 'councilConvene', faction: 'council', cardId: revealedCard, kind, clearingId: curClearingId });
  const eveningStep = p.adjournedThisTurn ? 'Oversee & Draw (end Evening)' : p.inspiredThisTurn ? 'Adjourn' : p.revealedCards.length > 0 ? 'Convene' : 'Inspire (craft)';

  return (
    <div className="action-box">
      <h4>
        Twilight Council (Loyalists: {p.loyalists}/4 · Assemblies in supply: {p.assembliesInSupply})
      </h4>
      {game.turnPhase === 'birdsong' && effectiveCardId && (
        <>
          <div className="action-row">
            <span>Reveal {ALL_CARDS[effectiveCardId]?.name} at #{curClearingId}:</span>
            <label>
              Loyalists
              <input
                type="number"
                min={0}
                max={p.loyalists}
                value={loyalists < 0 ? p.loyalists : Math.min(loyalists, p.loyalists)}
                onChange={(e) => setLoyalists(Math.max(0, Number(e.target.value)))}
                style={{ width: 44 }}
              />
            </label>
            <button
              className="btn btn-sm btn-primary"
              disabled={hasAssembly}
              onClick={() => reveal('assemble', { loyalistsCount: loyalists < 0 ? p.loyalists : Math.min(loyalists, p.loyalists) })}
            >
              Assemble
            </button>
            <button className="btn btn-sm" onClick={() => reveal('recruit')}>
              Recruit
            </button>
          </div>
          <div className="action-row">
            <select value={moveTo} onChange={(e) => setMoveTo(Number(e.target.value))}>
              <option value={0}>Move to…</option>
              {moveTargets.map((to) => (
                <option key={to} value={to}>
                  #{to}
                </option>
              ))}
            </select>
            <input type="number" min={1} value={moveCount} onChange={(e) => setMoveCount(Math.max(1, Number(e.target.value)))} style={{ width: 44 }} />
            <button className="btn btn-sm" disabled={!moveTo} onClick={() => reveal('move', { toClearingId: moveTo, count: moveCount })}>
              Move
            </button>
            {defenders.map((f) => (
              <button key={f} className="btn btn-sm btn-danger" onClick={() => reveal('battle', { defender: f })}>
                Battle {FACTIONS[f].shortName}
              </button>
            ))}
          </div>
        </>
      )}
      {game.turnPhase === 'evening' && (
        <>
          <div className="action-row">
            <span className="tag-chip">Step: {eveningStep}</span>
          </div>
          {p.revealedCards.length > 0 && !p.inspiredThisTurn && !p.adjournedThisTurn && (
            <>
              <div className="action-row">
                <select value={revealedCard} onChange={(e) => setRevealedPick(e.target.value)}>
                  {p.revealedCards.map((cid) => (
                    <option key={cid} value={cid}>
                      {ALL_CARDS[cid]?.name} ({ALL_CARDS[cid]?.suit})
                    </option>
                  ))}
                </select>
                <button className="btn btn-sm btn-primary" onClick={() => convene('agitate')}>
                  Agitate #{curClearingId}
                </button>
                <button className="btn btn-sm" onClick={() => convene('empower', { empowerChoice: 'loyalists' })}>
                  Empower → Loyalists
                </button>
                <button className="btn btn-sm" onClick={() => convene('empower', { empowerChoice: 'vp' })}>
                  Empower → 1 VP
                </button>
                <button className="btn btn-sm" onClick={() => convene('skip')}>
                  Return to Hand
                </button>
              </div>
              {defenders.length > 0 && (
                <div className="action-row">
                  <span>Banish at #{curClearingId}:</span>
                  <select value={banishDefender ?? ''} onChange={(e) => setBanishDef(e.target.value)}>
                    {defenders.map((f) => (
                      <option key={f} value={f}>
                        {FACTIONS[f].shortName}
                      </option>
                    ))}
                  </select>
                  <select value={banishTo} onChange={(e) => setBanishTo(Number(e.target.value))}>
                    <option value={0}>to…</option>
                    {banishTargets.map((to) => (
                      <option key={to} value={to}>
                        #{to}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn-sm btn-danger"
                    disabled={!banishTargets.includes(banishTo)}
                    onClick={() => convene('banish', { defender: banishDefender, banishDestinationId: banishTo })}
                  >
                    Banish
                  </button>
                </div>
              )}
            </>
          )}
          <div className="action-row">
            {!p.inspiredThisTurn && !p.adjournedThisTurn && (
              <button className="btn btn-sm" onClick={() => onDispatch({ type: 'councilInspireDraw', faction: 'council' })}>
                Done Crafting (Inspire draw if nothing crafted)
              </button>
            )}
            {!p.adjournedThisTurn && (
              <>
                <button className="btn btn-sm btn-primary" onClick={() => onDispatch({ type: 'councilAdjourn', faction: 'council' })}>
                  Adjourn
                </button>
                {hasAssembly && (
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => onDispatch({ type: 'councilAdjourn', faction: 'council', removeClearingIds: [curClearingId] })}
                  >
                    Adjourn, removing assembly #{curClearingId}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
