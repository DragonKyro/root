import React, { useState } from 'react';
import { ALL_CARDS, FACTIONS } from '@/game/cards';
import { canUsePersistentCardNow, persistentCardWindow, persistentCardWindowLabel, saboteursTargets } from '@/game/cardEffects';
import { dominanceSpendMatches, eligibleCoalitionPartners } from '@/game/engine';
import type { Action, FactionId } from '@/game/types';
import type { FactionActionProps } from './actions/types';

/**
 * Core "Crafted cards / Dominance" controls (Law 3.3, 4.1.3): use timed crafted persistent cards,
 * take available dominance cards, pick a coalition partner. Parameters come from the shared
 * selections: board clearing (curClearingId), Move bar (moveFrom/moveTo/moveCount), selected hand
 * card (effectiveCardId), plus the "Target" selects below. Renders nothing when not applicable.
 */
export const CoreCardsPanel: React.FC<FactionActionProps> = ({
  game,
  p,
  activeFaction,
  curClearingId,
  effectiveCardId,
  onDispatch,
  moveFrom,
  moveTo,
  moveCount,
}) => {
  const [targetSel, setTargetSel] = useState<string>('');
  const [cardSel, setCardSel] = useState<string>('');
  const [partnerSel, setPartnerSel] = useState<string>('');

  const timed = p.playArea.filter((id) => ALL_CARDS[id]?.kind === 'persistent' && persistentCardWindow(ALL_CARDS[id]!.effectId ?? ''));
  const daylight = game.turnPhase === 'daylight';
  const showDominance = daylight && game.availableDominance.length > 0;
  const isVb = activeFaction === 'vagabond' || activeFaction === 'vagabond2';
  const vbDominance = isVb && daylight ? p.hand.find((id) => ALL_CARDS[id]?.kind === 'dominance') : undefined;
  const peek = p.inspectedHand && p.inspectedHand.turn === game.turnNumber ? p.inspectedHand : null;
  if (timed.length === 0 && !showDominance && !vbDominance && !peek) return null;

  const others = game.factions.filter((f) => f !== activeFaction);
  const target = (others.includes(targetSel as FactionId) ? targetSel : '') as FactionId | '';
  const sabTargets = saboteursTargets(game, activeFaction);
  const ambushes = game.discardPile.filter((id) => ALL_CARDS[id]?.kind === 'ambush');

  const use = (cardId: string) => {
    const effect = ALL_CARDS[cardId]?.effectId ?? '';
    const a: Extract<Action, { type: 'usePersistentCard' }> = { type: 'usePersistentCard', faction: activeFaction, cardId };
    if (target) a.targetFaction = target;
    switch (effect) {
      case 'tax_collector':
      case 'command_warren':
      case 'propaganda_bureau':
        a.clearingId = curClearingId;
        if (effect === 'propaganda_bureau' && effectiveCardId) a.spendCardId = effectiveCardId;
        break;
      case 'cobbler':
      case 'eyrie_emigre':
      case 'amphibian_militia':
      case 'false_orders':
        if (!isVb) {
          a.clearingId = moveFrom;
          a.toClearingId = moveTo;
          if (effect !== 'false_orders') a.count = moveCount;
        }
        break;
      case 'league_mice':
        // Move with the Move bar if a target player is not chosen; otherwise battle in the selected clearing.
        if (target) a.clearingId = curClearingId;
        else if (!isVb) {
          a.clearingId = moveFrom;
          a.toClearingId = moveTo;
          a.count = moveCount;
        }
        break;
      case 'saboteurs': {
        const t = sabTargets.find((x) => x.cardId === cardSel) ?? sabTargets[0];
        if (t) {
          a.targetFaction = t.faction;
          a.targetCardId = t.cardId;
        }
        break;
      }
      case 'informants':
        if (ambushes.includes(cardSel)) a.targetCardId = cardSel;
        break;
      default:
        break;
    }
    onDispatch(a);
  };

  return (
    <div className="action-box">
      <h4>Crafted cards &amp; Dominance</h4>
      {timed.length > 0 && (
        <div className="action-row">
          <label>
            Target
            <select value={target} onChange={(e) => setTargetSel(e.target.value)} title="Other player / defender (blank = automatic)">
              <option value="">auto</option>
              {others.map((f) => (
                <option key={f} value={f}>
                  {FACTIONS[f].shortName}
                </option>
              ))}
            </select>
          </label>
          {(sabTargets.length > 0 || ambushes.length > 0) && (
            <label>
              Card
              <select value={cardSel} onChange={(e) => setCardSel(e.target.value)} title="Saboteurs target / Informants ambush">
                <option value="">auto</option>
                {sabTargets.map((t) => (
                  <option key={`${t.faction}_${t.cardId}`} value={t.cardId}>
                    {FACTIONS[t.faction].shortName}: {ALL_CARDS[t.cardId]?.name}
                  </option>
                ))}
                {ambushes.map((id) => (
                  <option key={id} value={id}>
                    Discard: {ALL_CARDS[id]?.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {timed.length > 0 && (
        <div className="action-row">
          {timed.map((cid) => {
            const def = ALL_CARDS[cid]!;
            const usable = canUsePersistentCardNow(game, activeFaction, cid);
            return (
              <button
                key={cid}
                className="btn btn-sm"
                disabled={!usable}
                title={`${def.text} (uses: clearing #${curClearingId}, move #${moveFrom}→#${moveTo} ×${moveCount}, selected card, Target)`}
                onClick={() => use(cid)}
              >
                {def.name} · {persistentCardWindowLabel(def.effectId ?? '')}
                {p.usedPersistentThisTurn.includes(cid) ? ' (used)' : ''}
              </button>
            );
          })}
        </div>
      )}
      {showDominance && (
        <div className="action-row">
          <span className="muted-text">Take (spend selected card):</span>
          {game.availableDominance.map((did) => (
            <button
              key={did}
              className="btn btn-sm btn-accent"
              disabled={!effectiveCardId || !dominanceSpendMatches(did, effectiveCardId)}
              onClick={() =>
                onDispatch({ type: 'takeDominance', faction: activeFaction, dominanceCardId: did, spendCardId: effectiveCardId })
              }
            >
              {ALL_CARDS[did]?.name ?? did}
            </button>
          ))}
        </div>
      )}
      {vbDominance && (
        <div className="action-row">
          <span className="muted-text">Coalition partner:</span>
          {(() => {
            const eligible = eligibleCoalitionPartners(game, activeFaction);
            const partner = eligible.includes(partnerSel as FactionId) ? (partnerSel as FactionId) : eligible[0];
            return (
              <>
                <select value={partner ?? ''} onChange={(e) => setPartnerSel(e.target.value)}>
                  {eligible.map((f) => (
                    <option key={f} value={f}>
                      {FACTIONS[f].shortName}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-sm btn-accent"
                  disabled={!partner || p.vp < 10 || game.factions.length < 4 || Boolean(p.coalitionWith)}
                  onClick={() =>
                    partner &&
                    onDispatch({ type: 'activateDominance', faction: activeFaction, cardId: vbDominance, coalitionTarget: partner })
                  }
                >
                  Form Coalition (10+ VP)
                </button>
              </>
            );
          })()}
        </div>
      )}
      {peek && (
        <div className="action-row">
          <span className="muted-text">
            Codebreakers — {FACTIONS[peek.faction].shortName}&apos;s hand:{' '}
            {peek.cards.length === 0 ? 'empty' : peek.cards.map((c) => ALL_CARDS[c]?.name ?? c).join(', ')}
          </span>
        </div>
      )}
    </div>
  );
};
