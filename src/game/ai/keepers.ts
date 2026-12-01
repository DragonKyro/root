// Heuristic AI: Keepers in Iron.
import {
  ALL_CARDS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  canMoveBetween,
  cardMatchesClearing,
  getAdjacentClearings,
  getClearingRuler,
  openBuildingSlots,
} from '../rules';
import { delveOptions, keepersRuledAroundForest, waystationTypesIn } from '../factions/keepers';
import type { Action, GameState, RelicType, RetinueColumn } from '../types';
import { tryCandidate } from '../ai';

type KeepersPlayer = GameState['players']['keepers'];

function unusedCards(p: KeepersPlayer, col: RetinueColumn): string[] {
  return p.retinue[col].filter((cid) => !p.retinueUsedThisTurn[col].includes(cid));
}

function matches(state: GameState, cardId: string, clearingId: number): boolean {
  const card = ALL_CARDS[cardId];
  return Boolean(card && cardMatchesClearing(state, card.suit, clearingId, true));
}

function hasAdjacentRelics(state: GameState, clearingId: number): boolean {
  return Object.values(state.forests).some((f) => f.adjacentClearings.includes(clearingId) && f.relics.length > 0);
}

/** A Retinue move: carry relics to a matching waystation, else thin out big stacks toward relic forests. */
function planMove(state: GameState, column: RetinueColumn, cardId: string): Action | null {
  const clearings = Object.values(state.clearings);
  for (const c of clearings) {
    const w = c.warriors.keepers ?? 0;
    if (w <= 0 || !matches(state, cardId, c.id)) continue;
    const here = waystationTypesIn(c);
    const loose = c.tokens.filter((t) => t.type === 'relic' && t.relic && !here.includes(t.relic.type)).map((t) => t.relic!);
    if (loose.length === 0) continue;
    for (const toId of getAdjacentClearings(state, c.id, 'keepers')) {
      if (!canMoveBetween(state, 'keepers', c.id, toId)) continue;
      const there = waystationTypesIn(state.clearings[toId]!);
      const carry = loose.filter((r) => there.includes(r.type)).slice(0, w);
      if (carry.length === 0) continue;
      const act: Action = {
        type: 'keepersRetinueAct',
        faction: 'keepers',
        column,
        cardId,
        clearingId: c.id,
        toClearingId: toId,
        count: Math.min(w, Math.max(carry.length, w - 1)),
        relicIds: carry.map((r) => r.id),
      };
      if (tryCandidate(state, act)) return act;
    }
  }
  // Big stacks lose warriors to Live Off the Land (15.6.1): move the excess toward relic forests
  for (const c of clearings) {
    const w = c.warriors.keepers ?? 0;
    if (w < 4 || !matches(state, cardId, c.id)) continue;
    const dests = getAdjacentClearings(state, c.id, 'keepers')
      .filter((toId) => canMoveBetween(state, 'keepers', c.id, toId))
      .sort((a, b) => Number(hasAdjacentRelics(state, b)) - Number(hasAdjacentRelics(state, a)));
    for (const toId of dests) {
      const act: Action = {
        type: 'keepersRetinueAct',
        faction: 'keepers',
        column,
        cardId,
        clearingId: c.id,
        toClearingId: toId,
        count: w - 2,
      };
      if (tryCandidate(state, act)) return act;
    }
  }
  return null;
}

export function chooseKeepersAction(state: GameState, p: KeepersPlayer): Action {
  if (state.turnPhase === 'birdsong') {
    // 15.4.1 Encamp (must come before Decamp and Recruit)
    if (p.waystationsInSupply.length > 0 && (p.keepersBirdsongStep ?? 'encamp') === 'encamp') {
      for (const c of Object.values(state.clearings)) {
        if ((c.warriors.keepers ?? 0) < 2 || openBuildingSlots(c, state) <= 0 || p.encampedClearingsThisTurn.includes(c.id)) continue;
        if (c.buildings.some((b) => b.owner === 'keepers')) continue;
        // Prefer a face matching a relic already in the clearing
        const relicHere = c.tokens.find((t) => t.type === 'relic' && t.relic)?.relic?.type;
        const ws = p.waystationsInSupply.find((x) => x.front === relicHere || x.back === relicHere) ?? p.waystationsInSupply[0]!;
        const rType: RelicType = relicHere && (ws.front === relicHere || ws.back === relicHere) ? relicHere : ws.front;
        const backType: RelicType = ws.front === rType ? ws.back : ws.front;
        const encAct: Action = { type: 'keepersEncamp', faction: 'keepers', clearingId: c.id, relicType: rType, backType };
        if (tryCandidate(state, encAct)) return encAct;
      }
    }
    // 15.4.3 Recruit
    if (p.warriorsInSupply >= 2 && p.hand.length > 1) {
      for (const c of Object.values(state.clearings)) {
        if (c.buildings.some((b) => b.owner === 'keepers')) {
          const cardId = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
          if (cardId) {
            const recAct: Action = { type: 'keepersRecruit', faction: 'keepers', clearingId: c.id, cardId };
            if (tryCandidate(state, recAct)) return recAct;
          }
        }
      }
    }
    return { type: 'endPhase', faction: 'keepers' };
  }

  if (state.turnPhase === 'daylight') {
    // Column 1: Move (relics toward matching waystations)
    for (const cardId of unusedCards(p, 'move')) {
      const act = planMove(state, 'move', cardId);
      if (act) return act;
    }

    // Column 2: Battle then Delve
    for (const cardId of unusedCards(p, 'battleDelve')) {
      for (const c of Object.values(state.clearings)) {
        if (!matches(state, cardId, c.id) || (c.warriors.keepers ?? 0) <= 0 || !hasAdjacentRelics(state, c.id)) continue;
        const canBattle = state.factions.some((f) => f !== 'keepers' && canInitiateBattle(state, 'keepers', f, c.id));
        if (getClearingRuler(state, c.id) !== 'keepers' && !canBattle) continue;
        // Pick a relic that keeps the card (a lost Faithful Retainer never comes back)
        const retainer = ALL_CARDS[cardId]?.kind === 'retainer';
        const pick = delveOptions(state, c.id).find(({ forestId, relicId }) => {
          const r = state.forests[forestId]!.relics.find((x) => x.id === relicId)!;
          const ruled = keepersRuledAroundForest(state, forestId);
          return r.faceUp ? r.value <= ruled || (!retainer && r.value <= ruled + 1) : ruled >= 3 || (!retainer && ruled >= 2);
        });
        if (!pick && !canBattle) continue;
        const delveAct: Action = {
          type: 'keepersRetinueAct',
          faction: 'keepers',
          column: 'battleDelve',
          cardId,
          clearingId: c.id,
          ...(pick ? { forestId: pick.forestId, relicId: pick.relicId } : { delve: false }),
        };
        if (tryCandidate(state, delveAct)) return delveAct;
      }
    }

    // Column 3: Recover relics at waystations, else move
    for (const cardId of unusedCards(p, 'moveRecover')) {
      for (const c of Object.values(state.clearings)) {
        if (!matches(state, cardId, c.id)) continue;
        const wsTypes = waystationTypesIn(c);
        if (c.tokens.some((t) => t.type === 'relic' && t.relic && wsTypes.includes(t.relic.type))) {
          const recAct: Action = { type: 'keepersRetinueAct', faction: 'keepers', column: 'moveRecover', cardId, clearingId: c.id };
          if (tryCandidate(state, recAct)) return recAct;
        }
      }
      const act = planMove(state, 'moveRecover', cardId);
      if (act) return act;
    }
  }

  if (state.turnPhase === 'evening') {
    // 15.6.2 Gather Retinue: add cards to the shortest column, keeping one for Recruit
    const total = p.retinue.move.length + p.retinue.battleDelve.length + p.retinue.moveRecover.length;
    if (total < 10 && p.hand.length > 1 && p.keepersGatherMode !== 'shift') {
      const cardId = p.hand.find((cid) => ALL_CARDS[cid]?.kind !== 'dominance');
      const column = (['battleDelve', 'moveRecover', 'move'] as RetinueColumn[]).reduce((best, col) =>
        p.retinue[col].length < p.retinue[best].length ? col : best,
      );
      if (cardId) {
        const addAct: Action = { type: 'keepersAddRetinue', faction: 'keepers', cardId, column };
        if (tryCandidate(state, addAct)) return addAct;
      }
    }
  }

  return { type: 'endPhase', faction: 'keepers' };
}
