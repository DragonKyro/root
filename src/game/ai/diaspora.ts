// Heuristic AI: Lilypad Diaspora (Settle / Provoke are its only moves and battles, Law 16.5).
import {
  ALL_CARDS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  canPlaceInClearing,
  cardMatchesSuit,
  countFactionWarriorsInClearing,
  getAdjacentClearings,
  getClearingRuler,
  getClearingSuits,
} from '../rules';
import type { Action, GameState } from '../types';
import { tryCandidate } from '../ai';

const hasEnclave = (state: GameState, cid: number) =>
  state.clearings[cid]!.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant');

export function chooseDiasporaAction(state: GameState, p: GameState['players']['diaspora']): Action {
  const clearings = Object.values(state.clearings);

  if (state.turnPhase === 'birdsong') {
    if (!p.ralliedOrReconciledThisTurn) {
      const milCount = clearings.filter((c) => c.tokens.some((t) => t.type === 'enclave_militant')).length;
      const modes: ('rally' | 'reconcile')[] = milCount >= 3 ? ['reconcile', 'rally'] : ['rally', 'reconcile'];
      for (const mode of modes) {
        const act: Action = { type: 'diasporaRallyOrReconcile', faction: 'diaspora', mode };
        if (tryCandidate(state, act)) return act;
      }
    }
    return { type: 'endPhase', faction: 'diaspora' };
  }

  if (state.turnPhase === 'daylight' && p.actionsRemaining > 0) {
    // 1. Settle: move in from adjacent clearings (keeping 1 behind), then place a Peaceful enclave.
    if (p.enclavesInSupply > 0) {
      for (const c of clearings) {
        if (hasEnclave(state, c.id) || !canPlaceInClearing(state, 'diaspora', c.id)) continue;
        const fromClearings =
          getClearingRuler(state, c.id) === 'diaspora'
            ? []
            : getAdjacentClearings(state, c.id, 'diaspora')
                .filter((a) => (state.clearings[a]?.warriors.diaspora ?? 0) >= 2)
                .map((a) => ({ fromId: a, count: (state.clearings[a]!.warriors.diaspora ?? 0) - 1 }));
        if (getClearingRuler(state, c.id) !== 'diaspora' && fromClearings.length === 0) continue;
        const act: Action = { type: 'diasporaSettle', faction: 'diaspora', clearingId: c.id, fromClearings, followUp: 'enclave' };
        if (tryCandidate(state, act)) return act;
      }
    }
    // 2. Settle to battle where the Diaspora is strong.
    for (const c of clearings) {
      if ((c.warriors.diaspora ?? 0) < 2) continue;
      const defender = state.factions
        .filter((f) => f !== 'diaspora' && canInitiateBattle(state, 'diaspora', f, c.id))
        .sort((a, b) => countFactionWarriorsInClearing(c, a) - countFactionWarriorsInClearing(c, b))[0];
      if (!defender || countFactionWarriorsInClearing(c, defender) >= (c.warriors.diaspora ?? 0)) continue;
      const act: Action = { type: 'diasporaSettle', faction: 'diaspora', clearingId: c.id, fromClearings: [], followUp: 'battle', defender };
      if (tryCandidate(state, act)) return act;
    }
    // 3. Provoke a Militant enclave for warriors when there are few.
    const milCount = clearings.filter((c) => c.tokens.some((t) => t.type === 'enclave_militant')).length;
    if (milCount < 2 && p.enclavesInSupply > 0) {
      for (const c of clearings) {
        if (hasEnclave(state, c.id) || !(c.isRiver || (c.warriors.diaspora ?? 0) > 0)) continue;
        const act: Action = { type: 'diasporaProvoke', faction: 'diaspora', clearingId: c.id };
        if (tryCandidate(state, act)) return act;
      }
    }
  }

  if (state.turnPhase === 'evening') {
    if (!p.integratedThisTurn && p.hand.length > 0) {
      let best: { suit: 'fox' | 'rabbit' | 'mouse'; n: number; cardId: string } | null = null;
      for (const suit of ['fox', 'rabbit', 'mouse'] as const) {
        const n = clearings.filter(
          (c) => c.tokens.some((t) => t.type === 'enclave_peaceful') && getClearingSuits(state, c.id).includes(suit),
        ).length;
        const cardId =
          p.hand.find((cid) => ALL_CARDS[cid]!.suit === suit) ??
          p.hand.find((cid) => cardMatchesSuit(ALL_CARDS[cid]!.suit, suit, true));
        if (n > 0 && cardId && (!best || n > best.n)) best = { suit, n, cardId };
      }
      if (best) {
        const intAct: Action = { type: 'diasporaIntegrate', faction: 'diaspora', cardId: best.cardId, suit: best.suit };
        if (tryCandidate(state, intAct)) return intAct;
      }
    }
  }

  return { type: 'endPhase', faction: 'diaspora' };
}
