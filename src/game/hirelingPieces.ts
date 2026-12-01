// Pure hireling piece/status helpers (Appendix H). No imports from rules/engine so that
// rules.ts, combat.ts and movement code can call these without import cycles.
// Engine-level hireling logic (gaining, actions, battles) lives in hirelings.ts.
import { HIRELING_DEFS } from './cards';
import type { ActiveHireling, FactionId, GameState, HirelingId } from './types';

export function findHireling(state: GameState, id: HirelingId): ActiveHireling | undefined {
  return state.hirelings.find((h) => h.id === id);
}

/** True when `faction` controls hireling `id` on the given side. */
export function controlsHireling(state: GameState, faction: FactionId, id: HirelingId, side: 'promoted' | 'demoted'): boolean {
  return state.hirelings.some((h) => h.id === id && h.controller === faction && h.demoted === (side === 'demoted'));
}

export function hirelingWarriorsIn(state: GameState, id: HirelingId, clearingId: number): number {
  return state.clearings[clearingId]?.hirelingWarriors[id] ?? 0;
}

export function hirelingBuildingsIn(h: ActiveHireling, clearingId: number): number {
  return (h.buildings ?? []).filter((cid) => cid === clearingId).length;
}

export function hirelingTokensIn(h: ActiveHireling, clearingId: number): number {
  return (h.tokens ?? []).filter((cid) => cid === clearingId).length;
}

export function hirelingPawnIn(h: ActiveHireling, clearingId: number): boolean {
  return h.pawnClearingId === clearingId;
}

/** Any piece of the hireling (warrior, pawn, building, token) in the clearing. */
export function hirelingHasPiecesIn(state: GameState, h: ActiveHireling, clearingId: number): boolean {
  return (
    hirelingWarriorsIn(state, h.id, clearingId) > 0 ||
    hirelingPawnIn(h, clearingId) ||
    hirelingBuildingsIn(h, clearingId) > 0 ||
    hirelingTokensIn(h, clearingId) > 0
  );
}

/** Rule presence (2.5): warriors + buildings. Pawns and tokens never count. */
export function hirelingRulePresence(state: GameState, h: ActiveHireling, clearingId: number): number {
  return hirelingWarriorsIn(state, h.id, clearingId) + hirelingBuildingsIn(h, clearingId);
}

/** H.3.1: pieces of hirelings `faction` controls count as its own for rule (dominance included). */
export function controlledHirelingRulePresence(state: GameState, faction: FactionId, clearingId: number): number {
  let total = 0;
  for (const h of state.hirelings) {
    if (h.controller === faction) total += hirelingRulePresence(state, h, clearingId);
  }
  return total;
}

/** H.3.1: uncontrolled hirelings rule as if they were players — highest presence among them. */
export function uncontrolledHirelingRulePresence(state: GameState, clearingId: number): number {
  let best = 0;
  for (const h of state.hirelings) {
    if (h.controller === null) best = Math.max(best, hirelingRulePresence(state, h, clearingId));
  }
  return best;
}

/** Hireling buildings (Vaults) in a clearing — they fill building slots like any building. */
export function hirelingBuildingCountIn(state: GameState, clearingId: number): number {
  let n = 0;
  for (const h of state.hirelings) n += hirelingBuildingsIn(h, clearingId);
  return n;
}

function inCoalition(state: GameState, a: FactionId, b: FactionId): boolean {
  return state.players[a]?.coalitionWith === b || state.players[b]?.coalitionWith === a;
}

/** H.3.2 / G.8: a hireling is an enemy of every player except its controller and the controller's coalition partner. */
export function isHirelingEnemyOf(state: GameState, h: ActiveHireling, faction: FactionId): boolean {
  if (h.controller === null) return true;
  if (h.controller === faction) return false;
  return !inCoalition(state, h.controller, faction);
}

/** Two hirelings are enemies unless they share a controller (or controllers in coalition). */
export function areHirelingsEnemies(state: GameState, a: ActiveHireling, b: ActiveHireling): boolean {
  if (a.id === b.id) return false;
  if (a.controller === null || b.controller === null) return true;
  if (a.controller === b.controller) return false;
  return !inCoalition(state, a.controller, b.controller);
}

/** Warriors a hireling has for rolled hits in a clearing (pawns count per their card). */
export function hirelingBattleStrength(state: GameState, h: ActiveHireling, clearingId: number): number {
  const pawnStrength = HIRELING_DEFS[h.id].pieces.pawnStrength ?? 0;
  return hirelingWarriorsIn(state, h.id, clearingId) + (hirelingPawnIn(h, clearingId) ? pawnStrength : 0);
}

// ---------------------------------------------------------------------------
// Passive abilities other rule areas must consult (see hirelings.ts header).
// ---------------------------------------------------------------------------

/**
 * Furious Protector (promoted): enemies of the Protector's controller cannot battle the
 * controller's faction pieces in the Protector's clearing. `attacker` = battling faction,
 * or null for a hireling attacker (pass `attackerHireling`).
 */
export function isProtectedFromBattle(
  state: GameState,
  defender: FactionId,
  clearingId: number,
  attacker: FactionId | null,
  attackerHireling?: ActiveHireling,
): boolean {
  const prot = state.hirelings.find((h) => h.id === 'furiousProtector' && !h.demoted && h.controller === defender);
  if (!prot || prot.pawnClearingId !== clearingId) return false;
  if (attacker) return attacker !== defender && !inCoalition(state, attacker, defender);
  if (attackerHireling) return isHirelingEnemyOf(state, attackerHireling, defender);
  return false;
}

/** Raven Sentries (demoted Corvid Spies): the controller's warriors are Nimble when moving from a clearing with exactly 1 of their warriors. */
export function hasRavenSentriesNimble(state: GameState, faction: FactionId, fromClearingId: number): boolean {
  if (!controlsHireling(state, faction, 'corvidSpies', 'demoted')) return false;
  return (state.clearings[fromClearingId]?.warriors[faction] ?? 0) === 1;
}

/** Rabbit Scouts (demoted Spring Uprising): +1 extra hit for the defending controller when both dice match. */
export function rabbitScoutsDefenderBonus(state: GameState, defender: FactionId, high: number, low: number): number {
  return high === low && controlsHireling(state, defender, 'springUprising', 'demoted') ? 1 : 0;
}

/**
 * Popular Band (promoted): an enemy of the Band moving warriors out of a clearing with Band
 * warriors must move 1 fewer warrior. Returns the most warriors `faction` may move out of
 * `fromClearingId` when it has `available` there.
 */
export function popularBandMoveLimit(state: GameState, faction: FactionId, fromClearingId: number, available: number): number {
  const band = state.hirelings.find((h) => h.id === 'popularBand' && !h.demoted);
  if (!band || hirelingWarriorsIn(state, 'popularBand', fromClearingId) <= 0) return available;
  if (!isHirelingEnemyOf(state, band, faction)) return available;
  return Math.max(0, available - 1);
}

/** Highway Bandits (promoted): true if a Bandit sits on the path a-b and is an enemy of `faction`. */
export function isBanditPath(state: GameState, faction: FactionId | null, a: number, b: number, mover?: ActiveHireling): boolean {
  const bandits = state.hirelings.find((h) => h.id === 'highwayBandits' && !h.demoted);
  if (!bandits) return false;
  const onPath = (bandits.pathPieces ?? []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (!onPath) return false;
  if (mover) return areHirelingsEnemies(state, bandits, mover);
  return faction !== null && isHirelingEnemyOf(state, bandits, faction);
}
