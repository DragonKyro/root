// Heuristic AI: Twilight Council (moves and battles only through Birdsong reveals, Law 17.4).
import {
  ALL_CARDS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  getAdjacentClearings,
  getClearingRuler,
} from '../rules';
import type { Action, ClearingState, GameState } from '../types';
import { tryCandidate } from '../ai';

const hasAssembly = (c: ClearingState) =>
  c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing');

export function chooseCouncilAction(state: GameState, p: GameState['players']['council']): Action {
  const clearings = Object.values(state.clearings);

  if (state.turnPhase === 'birdsong') {
    for (const cardId of p.hand) {
      const card = ALL_CARDS[cardId]!;
      const matching = clearings.filter((c) => cardMatchesClearing(state, card.suit, c.id, true));
      // Assemble where there is no assembly yet (prefer clearings the Council rules: the card comes back).
      if (p.assembliesInSupply > 0) {
        const spots = matching
          .filter((c) => !hasAssembly(c) && canPlaceInClearing(state, 'council', c.id))
          .sort((a, b) => Number(getClearingRuler(state, b.id) === 'council') - Number(getClearingRuler(state, a.id) === 'council'));
        for (const c of spots) {
          if (getClearingRuler(state, c.id) !== 'council' && (c.warriors.council ?? 0) + p.loyalists === 0) continue;
          const asAct: Action = { type: 'councilBirdsongAct', faction: 'council', cardId, kind: 'assemble', clearingId: c.id };
          if (tryCandidate(state, asAct)) return asAct;
        }
      }
      // Recruit at an assembly.
      for (const c of matching) {
        if (!hasAssembly(c) || p.warriorsInSupply <= 0) continue;
        const recAct: Action = { type: 'councilBirdsongAct', faction: 'council', cardId, kind: 'recruit', clearingId: c.id };
        if (tryCandidate(state, recAct)) return recAct;
      }
      // Move spare warriors (not guarding an assembly) toward a clearing without an assembly.
      for (const c of matching) {
        const w = c.warriors.council ?? 0;
        if (hasAssembly(c) || w < 2) continue;
        const dest = getAdjacentClearings(state, c.id, 'council').find((to) => !hasAssembly(state.clearings[to]!));
        if (dest === undefined) continue;
        const mvAct: Action = { type: 'councilBirdsongAct', faction: 'council', cardId, kind: 'move', clearingId: c.id, toClearingId: dest, count: w - 1 };
        if (tryCandidate(state, mvAct)) return mvAct;
      }
    }
    return { type: 'endPhase', faction: 'council' };
  }

  if (state.turnPhase === 'evening') {
    if (!p.inspiredThisTurn && !p.adjournedThisTurn && p.revealedCards.length > 0) {
      const cardId = p.revealedCards[0]!;
      const card = ALL_CARDS[cardId]!;
      const assemblies = clearings.filter(hasAssembly);
      if (card.suit !== 'bird') {
        // Banish enemy warriors away from a matching assembly the Council can battle at.
        for (const c of assemblies) {
          if (!cardMatchesClearing(state, card.suit, c.id, false) || (c.warriors.council ?? 0) === 0) continue;
          const defender = state.factions.find(
            (f) => f !== 'council' && (c.warriors[f] ?? 0) > 0 && canInitiateBattle(state, 'council', f, c.id),
          );
          if (!defender) continue;
          const banAct: Action = { type: 'councilConvene', faction: 'council', cardId, kind: 'banish', clearingId: c.id, defender };
          if (tryCandidate(state, banAct)) return banAct;
        }
        // Agitate a Closed matching assembly.
        const closed = assemblies.find(
          (c) => c.tokens.some((t) => t.type === 'assembly_closed') && cardMatchesClearing(state, card.suit, c.id, false),
        );
        if (closed) {
          const agAct: Action = { type: 'councilConvene', faction: 'council', cardId, kind: 'agitate', clearingId: closed.id };
          if (tryCandidate(state, agAct)) return agAct;
        }
      } else {
        // Empower a well-garrisoned assembly the Council rules.
        const strong = assemblies.find(
          (c) => countFactionWarriorsInClearing(c, 'council') >= 3 && getClearingRuler(state, c.id) === 'council',
        );
        if (strong) {
          const emAct: Action = { type: 'councilConvene', faction: 'council', cardId, kind: 'empower', clearingId: strong.id };
          if (tryCandidate(state, emAct)) return emAct;
        }
      }
      const skipAct: Action = { type: 'councilConvene', faction: 'council', cardId, kind: 'skip' };
      if (tryCandidate(state, skipAct)) return skipAct;
    }
    // Crafting is offered first by chooseAction; then end Inspire, Adjourn and finish.
    if (!p.inspiredThisTurn && !p.adjournedThisTurn) {
      const insAct: Action = { type: 'councilInspireDraw', faction: 'council' };
      if (tryCandidate(state, insAct)) return insAct;
    }
    if (!p.adjournedThisTurn) {
      const adjAct: Action = { type: 'councilAdjourn', faction: 'council' };
      if (tryCandidate(state, adjAct)) return adjAct;
    }
  }

  return { type: 'endPhase', faction: 'council' };
}
