// Heuristic AI for controlled hirelings (Appendix H). Called once from ai.ts chooseAction
// (before the faction AI). Every candidate is checked with tryCandidate, and each hireling
// action is once per Birdsong / Daylight, so this never loops.
import { ALL_CARDS } from '../cards';
import { MAP_SPECS } from '../maps';
import { canCraftCard } from '../engine';
import { availableCraftedItems, hirelingActionReady } from '../hirelings';
import { hirelingHasPiecesIn, hirelingWarriorsIn, isHirelingEnemyOf } from '../hirelingPieces';
import { areClearingsConnectedByPath, countFactionPiecesInClearing, getClearingRuler, cardMatchesClearing } from '../rules';
import type { Action, ActiveHireling, FactionId, GameState } from '../types';
import { tryCandidate } from '../ai';

const MAX_CANDIDATES = 12;

function enemiesIn(state: GameState, h: ActiveHireling, cid: number): FactionId[] {
  return state.factions
    .filter((f) => isHirelingEnemyOf(state, h, f) && countFactionPiecesInClearing(state, cid, f) > 0)
    .sort((a, b) => enemyValue(state, cid, b) - enemyValue(state, cid, a));
}

/** Buildings/tokens are worth more to hit than warriors. */
function enemyValue(state: GameState, cid: number, f: FactionId): number {
  const c = state.clearings[cid]!;
  return c.buildings.filter((b) => b.owner === f).length * 3 + c.tokens.filter((t) => t.owner === f).length * 2 + (c.warriors[f] ?? 0);
}

function neighbours(state: GameState, cid: number): number[] {
  return Object.values(state.clearings)
    .filter((c) => c.id !== cid && areClearingsConnectedByPath(state, cid, c.id))
    .map((c) => c.id);
}

function clearingIds(state: GameState): number[] {
  return Object.values(state.clearings)
    .filter((c) => c.id !== 0)
    .map((c) => c.id);
}

function bestEnemyClearings(state: GameState, h: ActiveHireling): number[] {
  return clearingIds(state)
    .map((cid) => ({ cid, v: enemiesIn(state, h, cid).reduce((s, f) => s + enemyValue(state, cid, f), 0) }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
    .map((x) => x.cid);
}

function candidatesFor(state: GameState, h: ActiveHireling, f: FactionId): Action[] {
  const base = { type: 'useHireling' as const, faction: f, hirelingId: h.id };
  const out: Action[] = [];
  const key = `${h.id}:${h.demoted ? 'D' : 'P'}`;
  const withWarriors = clearingIds(state).filter((cid) => hirelingWarriorsIn(state, h.id, cid) > 0);

  switch (key) {
    case 'forestPatrol:P':
    case 'lastDynasty:P': {
      const origins = key === 'lastDynasty:P' && withWarriors.length === 0 ? bestEnemyClearings(state, h).slice(0, 3) : withWarriors;
      for (const from of origins) {
        for (const e of enemiesIn(state, h, from)) out.push({ ...base, clearingId: from, targetFaction: e });
        for (const to of neighbours(state, from)) {
          const es = enemiesIn(state, h, to);
          if (es.length > 0) out.push({ ...base, clearingId: from, toClearingId: to, targetFaction: es[0] });
        }
        if (key === 'lastDynasty:P') out.push({ ...base, clearingId: from });
      }
      break;
    }
    case 'riverfolkFlotilla:P': {
      const at = h.pawnClearingId;
      if (at == null) break;
      for (const e of enemiesIn(state, h, at)) out.push({ ...base, targetFaction: e });
      const spec = MAP_SPECS[state.mapId];
      for (const [x, y] of spec.riverLinks) {
        const to = x === at ? y : y === at ? x : null;
        if (to == null) continue;
        const es = enemiesIn(state, h, to);
        out.push(es.length > 0 ? { ...base, toClearingId: to, targetFaction: es[0] } : { ...base, toClearingId: to });
      }
      break;
    }
    case 'springUprising:P':
      out.push(base);
      break;
    case 'theExile:P': {
      const at = h.pawnClearingId;
      if (at == null) break;
      const count = h.usedDaylightThisTurn ? undefined : Math.min(2, availableCraftedItems(state, f));
      const warriorEnemy = state.factions.find((e) => isHirelingEnemyOf(state, h, e) && (state.clearings[at]!.warriors[e] ?? 0) > 0);
      if (warriorEnemy) out.push({ ...base, count, targetFaction: warriorEnemy, pieceKind: 'warrior' });
      const toward = neighbours(state, at).sort(
        (a, b) => state.factions.reduce((s, e) => s + (isHirelingEnemyOf(state, h, e) ? state.clearings[b]!.warriors[e] ?? 0 : 0), 0) -
          state.factions.reduce((s, e) => s + (isHirelingEnemyOf(state, h, e) ? state.clearings[a]!.warriors[e] ?? 0 : 0), 0),
      );
      if (toward[0] !== undefined) out.push({ ...base, count, toClearingId: toward[0] });
      break;
    }
    case 'theExile:D':
      if (availableCraftedItems(state, f) > 0) out.push(base);
      break;
    case 'warmSunProphets:P': {
      for (const cid of clearingIds(state)) {
        const present = state.factions.filter((x) => countFactionPiecesInClearing(state, cid, x) > 0 && x !== f);
        for (const att of present) {
          if (!isHirelingEnemyOf(state, h, att) || (state.clearings[cid]!.warriors[att] ?? 0) <= 0) continue;
          const def = present.find((d) => d !== att);
          if (def) out.push({ ...base, clearingId: cid, targetFaction: att, defender: def });
        }
      }
      break;
    }
    case 'warmSunProphets:D': {
      const p = state.players[f]!;
      for (const cardId of p.hand) {
        const suit = ALL_CARDS[cardId]?.suit;
        if (!suit) continue;
        const ruled = clearingIds(state).filter((cid) => cardMatchesClearing(state, suit, cid, true) && getClearingRuler(state, cid) !== f && (state.clearings[cid]!.warriors[f] ?? 0) > 0);
        for (const cid of ruled.slice(0, 2)) out.push({ ...base, cardId, clearingId: cid });
      }
      break;
    }
    case 'highwayBandits:P': {
      const hot = bestEnemyClearings(state, h);
      for (const cid of hot.slice(0, 4)) for (const n of neighbours(state, cid).slice(0, 2)) out.push({ ...base, clearingId: cid, toClearingId: n });
      break;
    }
    case 'highwayBandits:D':
    case 'flameBearers:D': {
      const mine = clearingIds(state).filter((cid) => (state.clearings[cid]!.warriors[f] ?? 0) >= 2);
      for (const cid of mine) {
        for (const e of state.factions) {
          if (e === f || countFactionPiecesInClearing(state, cid, e) <= 0) continue;
          out.push(key === 'flameBearers:D' ? { ...base, mode: 'battle', clearingId: cid, targetFaction: e } : { ...base, clearingId: cid, targetFaction: e });
        }
      }
      break;
    }
    case 'sunwardExpedition:P':
    case 'vaultKeepers:P':
    case 'corvidSpies:P':
    case 'popularBand:P': {
      // Strengthen rule where we are contested; otherwise anywhere we already rule.
      const ruled = clearingIds(state).filter((cid) => getClearingRuler(state, cid) === f);
      const contested = clearingIds(state).filter((cid) => getClearingRuler(state, cid) !== f && countFactionPiecesInClearing(state, cid, f) > 0);
      const order = key === 'vaultKeepers:P' ? ruled : [...contested, ...ruled, ...withWarriors];
      for (const cid of order) out.push({ ...base, clearingId: cid });
      if (key === 'sunwardExpedition:P' || key === 'corvidSpies:P') for (const cid of clearingIds(state)) out.push({ ...base, clearingId: cid });
      break;
    }
    case 'furiousProtector:P': {
      const byBuildings = clearingIds(state)
        .filter((cid) => cid !== h.pawnClearingId)
        .sort((a, b) => countFactionPiecesInClearing(state, b, f) - countFactionPiecesInClearing(state, a, f));
      if (byBuildings[0] !== undefined && countFactionPiecesInClearing(state, byBuildings[0], f) > countFactionPiecesInClearing(state, h.pawnClearingId ?? -1, f)) {
        out.push({ ...base, toClearingId: byBuildings[0] });
      }
      break;
    }
    case 'flameBearers:P': {
      for (const from of withWarriors) {
        out.push({ ...base, clearingId: from });
        for (const to of neighbours(state, from)) {
          const c = state.clearings[to]!;
          if (c.buildings.some((b) => isHirelingEnemyOf(state, h, b.owner)) || c.tokens.some((t) => isHirelingEnemyOf(state, h, t.owner))) {
            out.push({ ...base, clearingId: from, toClearingId: to });
          }
        }
      }
      break;
    }
    case 'popularBand:D': {
      const p = state.players[f]!;
      const junk = p.hand.find((cid) => ALL_CARDS[cid]?.kind !== 'ambush' && ALL_CARDS[cid]?.suit !== 'bird');
      const to = state.factions
        .filter((x) => x !== f && state.players[x]?.seatKind !== 'bot')
        .sort((a, b) => state.players[a]!.vp - state.players[b]!.vp)[0];
      if (junk && to) out.push({ ...base, cardId: junk, targetFaction: to });
      break;
    }
    default:
      break;
  }
  return out.slice(0, MAX_CANDIDATES);
}

/** A legal hireling action worth taking now, or null. */
export function chooseHirelingAction(state: GameState, faction: FactionId): Action | null {
  if (state.hirelings.length === 0 || state.activeBattle || state.pendingPrompts.length > 0) return null;
  for (const h of state.hirelings) {
    if (h.controller !== faction || !hirelingActionReady(state, h)) continue;
    for (const cand of candidatesFor(state, h, faction)) {
      if (tryCandidate(state, cand)) return cand;
    }
  }
  return chooseBattleHirelingAction(state, faction);
}

/** Battle an enemy hireling with the faction's generic Battle when heavily outnumbering it. */
function chooseBattleHirelingAction(state: GameState, faction: FactionId): Action | null {
  if (state.turnPhase !== 'daylight') return null;
  // Crafting comes first for most factions; only battle hirelings once nothing is craftable.
  if (state.players[faction]!.hand.some((cid) => canCraftCard(state, faction, cid))) return null;
  for (const h of state.hirelings) {
    if (!isHirelingEnemyOf(state, h, faction)) continue;
    for (const c of Object.values(state.clearings)) {
      if (!hirelingHasPiecesIn(state, h, c.id)) continue;
      if ((c.warriors[faction] ?? 0) < hirelingWarriorsIn(state, h.id, c.id) + 3) continue;
      const act: Action = { type: 'battleHireling', faction, clearingId: c.id, hirelingId: h.id };
      if (tryCandidate(state, act)) return act;
    }
  }
  return null;
}
