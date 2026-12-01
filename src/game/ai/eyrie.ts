// Heuristic AI: Eyrie.
import {
  ALL_CARDS,
} from '../cards';
import {
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  getClearingRuler,
  getEyrieCurrentDecreeColumn,
} from '../rules';
import type { Action, DecreeColumn, GameState } from '../types';
import { tryCandidate } from '../ai';
import { eyrieDecreeOptions, unresolvedCards, type ResolveDecreeAction } from '../factions/eyrie';

/** Score a legal Decree resolution: higher is better. */
function scoreOption(state: GameState, opt: ResolveDecreeAction): number {
  const c = state.clearings[opt.clearingId]!;
  const own = c.warriors.eyrie ?? 0;
  if (opt.column === 'move') {
    const to = state.clearings[opt.toClearingId!]!;
    const enemies = state.factions.reduce((s, f) => (f === 'eyrie' ? s : s + countFactionWarriorsInClearing(to, f)), 0);
    const ruleBonus = getClearingRuler(state, to.id) === 'eyrie' ? 0 : 3;
    const leaveRoost = c.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') && own <= 2 ? -4 : 0;
    return own * 2 + ruleBonus - enemies + leaveRoost;
  }
  if (opt.column === 'battle') {
    const def = opt.defender!;
    const defW = countFactionWarriorsInClearing(c, def);
    const defPieces = c.buildings.filter((b) => b.owner === def).length + c.tokens.filter((t) => t.owner === def).length;
    return own * 2 - defW + defPieces * 2;
  }
  // recruit / build: prefer contested clearings
  return -own;
}

export function chooseEyrieAction(state: GameState, p: GameState['players']['eyrie']): Action {
  if (state.turnPhase === 'birdsong') {
    if (p.decreeCardsAddedThisTurn < 2 && p.hand.length > 0) {
      // First card every turn; a second only if it fits a column the Eyrie can usually satisfy.
      const roostClearings = Object.values(state.clearings).filter((c) =>
        c.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost'),
      );
      const candidates = p.hand.filter((cid) => ALL_CARDS[cid]?.suit !== 'bird' || !p.decreeBirdAddedThisTurn);
      const pick = (preferRecruit: boolean): Action | null => {
        for (const cardId of candidates) {
          const suit = ALL_CARDS[cardId]!.suit;
          const fitsRoost = roostClearings.some((c) => cardMatchesClearing(state, suit, c.id, true));
          const column: DecreeColumn = preferRecruit && fitsRoost ? 'recruit' : p.decree.move.length <= p.decree.battle.length ? 'move' : 'battle';
          const act: Action = { type: 'eyrieAddToDecree', faction: 'eyrie', cardId, column };
          if (tryCandidate(state, act)) return act;
        }
        return null;
      };
      if (p.decreeCardsAddedThisTurn === 0) {
        const act = pick(p.decree.recruit.length <= 1);
        if (act) return act;
      } else if (p.hand.length >= 4 && p.decree.recruit.length + p.decree.move.length + p.decree.battle.length < 5) {
        const act = pick(false);
        if (act) return act;
      }
    }
    return { type: 'endPhase', faction: 'eyrie' };
  }

  if (state.turnPhase === 'daylight') {
    const col = getEyrieCurrentDecreeColumn(p);
    if (!col) return { type: 'endPhase', faction: 'eyrie' };
    // Resolve any card that can be resolved; if none can, ending Daylight is turmoil (7.7).
    for (const cardId of unresolvedCards(p, col)) {
      const options = eyrieDecreeOptions(state, p, col, cardId);
      if (options.length === 0) continue;
      const ranked = [...options].sort((a, b) => scoreOption(state, b) - scoreOption(state, a));
      for (const opt of ranked) {
        const act: ResolveDecreeAction =
          opt.column === 'move'
            ? { ...opt, count: Math.max(1, (state.clearings[opt.clearingId]!.warriors.eyrie ?? 1) - 1) }
            : opt;
        if (tryCandidate(state, act)) return act;
        if (opt.column === 'move' && tryCandidate(state, opt)) return opt;
      }
    }
  }

  return { type: 'endPhase', faction: 'eyrie' };
}
