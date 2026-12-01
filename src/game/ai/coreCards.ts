// Core AI: crafted persistent cards and dominance cards (used by ai.ts before the faction AI).
// Heuristics are deliberately conservative: every suggestion is legality-checked by the caller
// with tryCandidate, and skipping a card is always safe (the faction AI then ends the phase).
import { ALL_CARDS } from '../cards';
import { canUsePersistentCardNow, persistentCardWindow, saboteursTargets } from '../cardEffects';
import { canInitiateBattle } from '../combat';
import { canActivateAnyDominance, dominanceSpendMatches } from '../engine';
import { countFactionWarriorsInClearing, getClearingRuler, getClearingSuits } from '../rules';
import type { Action, CardSuit, FactionId, GameState } from '../types';

const isVagabond = (f: FactionId) => f === 'vagabond' || f === 'vagabond2';

function ruledCount(state: GameState, f: FactionId): number {
  return Object.values(state.clearings).filter((c) => getClearingRuler(state, c.id) === f).length;
}

/** Would `f` win with a dominance of `suit` if Birdsong started now (ruling as for dominance)? */
export function dominanceConditionMet(state: GameState, f: FactionId, suit: CardSuit): boolean {
  const ruled = (id: number) => getClearingRuler(state, id, true) === f;
  if (suit === 'bird') {
    return Object.values(state.clearings).some((c) => c.isCorner && c.oppositeCornerId && ruled(c.id) && ruled(c.oppositeCornerId));
  }
  if (suit === 'frog') {
    return (
      Object.values(state.clearings).filter(
        (c) => c.isRiver && c.tokens.some((t) => t.type.startsWith('enclave')) && ruled(c.id),
      ).length >= 2
    );
  }
  return Object.values(state.clearings).filter((c) => getClearingSuits(state, c.id).includes(suit) && ruled(c.id)).length >= 3;
}

/** A battle where `f` clearly outnumbers the defender (for Command Warren / League of Adventurous Mice). */
function favourableBattle(state: GameState, f: FactionId): { clearingId: number; defender: FactionId } | null {
  if (isVagabond(f)) return null;
  for (const c of Object.values(state.clearings)) {
    const mine = countFactionWarriorsInClearing(c, f);
    if (mine < 2) continue;
    for (const d of state.factions) {
      if (d === f || isVagabond(d) || !canInitiateBattle(state, f, d, c.id)) continue;
      if (mine >= countFactionWarriorsInClearing(c, d) + 2) return { clearingId: c.id, defender: d };
    }
  }
  return null;
}

/**
 * Use a crafted persistent card if it is clearly worthwhile right now. `which` = 'start' only looks at
 * "at start of" cards (they must come before anything else in the phase, 1.4.1), 'rest' at the others.
 */
export function choosePersistentCardUse(state: GameState, faction: FactionId, which: 'start' | 'rest' | 'all' = 'all'): Action | null {
  const p = state.players[faction]!;
  for (const cardId of p.playArea) {
    const card = ALL_CARDS[cardId];
    if (!card || card.kind !== 'persistent') continue;
    const isStart = persistentCardWindow(card.effectId ?? '')?.when === 'start';
    if ((which === 'start' && !isStart) || (which === 'rest' && isStart)) continue;
    if (!canUsePersistentCardNow(state, faction, cardId)) continue;
    const base = { type: 'usePersistentCard' as const, faction, cardId };
    const othersSafe = state.factions.filter((o) => o !== faction && state.players[o]!.vp <= 26);
    switch (card.effectId) {
      case 'royal_claim': {
        const n = ruledCount(state, faction);
        if (n >= 4 || p.vp + n >= 30) return base;
        break;
      }
      case 'stand_deliver':
      case 'swap_meet': {
        const target = othersSafe
          .filter((o) => state.players[o]!.hand.length > 0)
          .sort((a, b) => state.players[b]!.hand.length - state.players[a]!.hand.length)[0];
        if (target) return { ...base, targetFaction: target };
        break;
      }
      case 'tax_collector': {
        const onMap = Object.values(state.clearings).reduce((s, c) => s + (c.warriors[faction] ?? 0), 0);
        if (p.hand.length <= 3 && onMap >= 5) return base;
        break;
      }
      case 'command_warren':
      case 'league_mice': {
        const b = favourableBattle(state, faction);
        if (b) return { ...base, clearingId: b.clearingId, targetFaction: b.defender };
        break;
      }
      case 'codebreakers':
      case 'chorus_pond':
        return base;
      case 'saboteurs': {
        const t = saboteursTargets(state, faction)[0];
        if (t) return { ...base, targetFaction: t.faction, targetCardId: t.cardId };
        break;
      }
      case 'charm_offensive': {
        const target = othersSafe.sort((a, b) => state.players[a]!.vp - state.players[b]!.vp)[0];
        if (target && p.hand.length < 5) return { ...base, targetFaction: target };
        break;
      }
      case 'propaganda_bureau':
        if (p.hand.length >= 3) return base;
        break;
      default:
        // Cobbler, Eyrie Emigre, False Orders, Informants, Amphibian Militia: not used by the AI.
        break;
    }
  }
  return null;
}

/** Activate a dominance card whose condition is already met, or take an available one we could use. */
export function chooseDominanceAction(state: GameState, faction: FactionId): Action | null {
  if (state.turnPhase !== 'daylight' || isVagabond(faction)) return null;
  const p = state.players[faction]!;
  if (p.activatedDominance || p.coalitionWith || p.seatKind === 'bot') return null;
  if (canActivateAnyDominance(state, faction) && p.vp < 26) {
    const dom = p.hand.find((id) => ALL_CARDS[id]?.kind === 'dominance' && dominanceConditionMet(state, faction, ALL_CARDS[id]!.suit));
    if (dom) return { type: 'activateDominance', faction, cardId: dom };
  }
  if (p.vp >= 10 && p.vp < 26 && !p.hand.some((id) => ALL_CARDS[id]?.kind === 'dominance')) {
    for (const domId of state.availableDominance) {
      const suit = ALL_CARDS[domId]?.suit;
      if (!suit || !dominanceConditionMet(state, faction, suit)) continue;
      const spend = p.hand.filter((h) => dominanceSpendMatches(domId, h)).sort((a, b) => Number(ALL_CARDS[a]?.suit === 'bird') - Number(ALL_CARDS[b]?.suit === 'bird'))[0];
      if (spend) return { type: 'takeDominance', faction, dominanceCardId: domId, spendCardId: spend };
    }
  }
  return null;
}
