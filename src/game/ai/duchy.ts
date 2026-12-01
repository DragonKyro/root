// Heuristic AI: Duchy.
// Daylight follows the Law's step order (12.5): Assembly actions first, then Parliament
// (ministers), then Sway; entering a later step locks the earlier ones.
import {
  ALL_CARDS,
  DUCHY_MINISTERS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  BURROW_ID,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  getClearingRuler,
  openBuildingSlots,
  tunnelClearingIds,
} from '../rules';
import type { Action, GameState, MinisterId } from '../types';
import { tryCandidate } from '../ai';
import { canRevealForSway } from '../factions/duchy';

function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [head, ...rest] = items;
  return [...combinations(rest, k - 1).map((c) => [head!, ...c]), ...combinations(rest, k)];
}

function chooseAssembly(state: GameState, p: GameState['players']['duchy']): Action | null {
  if (p.actionsRemaining <= 0 || (p.duchyDaylightStep ?? 'assembly') !== 'assembly') return null;
  const tryAct = (a: Action) => (tryCandidate(state, a) ? a : null);

  // Dig if >= 2 warriors in Burrow
  if (p.burrowWarriors >= 2 && p.hand.length > 0) {
    for (const c of Object.values(state.clearings)) {
      if (c.tokens.some((t) => t.type === 'tunnel')) continue;
      const matchCard = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
      if (!matchCard) continue;
      const act = tryAct({ type: 'duchyDig', faction: 'duchy', clearingId: c.id, cardId: matchCard, count: Math.min(4, p.burrowWarriors) });
      if (act) return act;
    }
  }

  // Build Citadel or Market where ruled
  for (const c of Object.values(state.clearings)) {
    if (getClearingRuler(state, c.id) !== 'duchy' || openBuildingSlots(c, state) <= 0) continue;
    const matchCard = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
    if (!matchCard) continue;
    for (const bType of (p.marketsBuilt <= p.citadelsBuilt ? ['market', 'citadel'] : ['citadel', 'market']) as ('market' | 'citadel')[]) {
      const act = tryAct({ type: 'duchyBuild', faction: 'duchy', clearingId: c.id, buildingType: bType, cardId: matchCard });
      if (act) return act;
    }
  }

  // Battle where the Duchy clearly outnumbers an enemy
  for (const c of Object.values(state.clearings)) {
    const mine = c.warriors.duchy ?? 0;
    if (mine < 3) continue;
    for (const f of state.factions) {
      if (f === 'duchy' || !canInitiateBattle(state, 'duchy', f, c.id)) continue;
      if (countFactionWarriorsInClearing(c, f) < mine - 1) {
        const act = tryAct({ type: 'battle', faction: 'duchy', clearingId: c.id, defender: f });
        if (act) return act;
      }
    }
  }

  // Surface from the Burrow through a tunnel
  if (p.burrowWarriors >= 3) {
    for (const cid of tunnelClearingIds(state)) {
      const act = tryAct({ type: 'move', faction: 'duchy', fromClearingId: BURROW_ID, toClearingId: cid, count: p.burrowWarriors });
      if (act) return act;
    }
  }

  // Recruit into Burrow
  if (p.warriorsInSupply > 0) return tryAct({ type: 'duchyRecruit', faction: 'duchy' });
  return null;
}

function chooseMinister(state: GameState, p: GameState['players']['duchy']): Action | null {
  if ((p.duchyDaylightStep ?? 'assembly') === 'sway') return null;
  const tryAct = (a: Action) => (tryCandidate(state, a) ? a : null);
  const ready = (m: MinisterId) => p.swayedMinisters.includes(m) && !p.usedMinistersThisTurn.includes(m);

  // Second Brigadier step (or forfeit it by doing something else)
  if (p.brigadierPending) {
    const via = p.brigadierPending.minister;
    for (const c of Object.values(state.clearings)) {
      for (const f of state.factions) {
        if (f !== 'duchy' && p.brigadierPending.kind === 'battle' && canInitiateBattle(state, 'duchy', f, c.id)) {
          const act = tryAct({ type: 'duchyMinister', faction: 'duchy', ministerId: via, clearingId: c.id, defender: f });
          if (act) return act;
        }
      }
    }
  }

  for (const m of ['duchess', 'baron', 'earl'] as const) {
    if (ready(m)) {
      const act = tryAct({ type: 'duchyMinister', faction: 'duchy', ministerId: m });
      if (act) return act;
    }
  }

  // Foremole: build anywhere you rule (or Mayor copying it)
  const builders: { ministerId: MinisterId; copiedMinister?: MinisterId }[] = [];
  if (ready('foremole')) builders.push({ ministerId: 'foremole' });
  if (ready('mayor') && p.swayedMinisters.includes('foremole')) builders.push({ ministerId: 'mayor', copiedMinister: 'foremole' });
  for (const b of builders) {
    for (const c of Object.values(state.clearings)) {
      if (getClearingRuler(state, c.id) !== 'duchy' || openBuildingSlots(c, state) <= 0 || p.hand.length === 0) continue;
      const act = tryAct({ type: 'duchyMinister', faction: 'duchy', ...b, clearingId: c.id, cardIds: [p.hand[0]!] });
      if (act) return act;
    }
  }

  // Captain / Brigadier battles where Duchy outnumbers
  const fighters: { ministerId: MinisterId; copiedMinister?: MinisterId }[] = [];
  if (ready('captain')) fighters.push({ ministerId: 'captain' });
  if (ready('brigadier')) fighters.push({ ministerId: 'brigadier' });
  if (ready('mayor') && p.swayedMinisters.includes('captain')) fighters.push({ ministerId: 'mayor', copiedMinister: 'captain' });
  for (const fgt of fighters) {
    for (const c of Object.values(state.clearings)) {
      const mine = c.warriors.duchy ?? 0;
      if (mine < 2) continue;
      for (const f of state.factions) {
        if (f === 'duchy' || !canInitiateBattle(state, 'duchy', f, c.id)) continue;
        if (countFactionWarriorsInClearing(c, f) <= mine) {
          const act = tryAct({ type: 'duchyMinister', faction: 'duchy', ...fgt, clearingId: c.id, defender: f });
          if (act) return act;
        }
      }
    }
  }

  // Marshal: surface warriors from the Burrow
  if (ready('marshal') && p.burrowWarriors > 0) {
    for (const cid of tunnelClearingIds(state)) {
      const act = tryAct({ type: 'duchyMinister', faction: 'duchy', ministerId: 'marshal', clearingId: BURROW_ID, toClearingId: cid, count: p.burrowWarriors });
      if (act) return act;
    }
  }

  // Banker: cash in a pair of same-suit cards when the hand is large
  if (ready('banker') && p.hand.length >= 4) {
    for (const suit of ['fox', 'rabbit', 'mouse'] as const) {
      const cards = p.hand.filter((cid) => ALL_CARDS[cid]?.suit === suit);
      if (cards.length >= 2) {
        const act = tryAct({ type: 'duchyMinister', faction: 'duchy', ministerId: 'banker', cardIds: cards.slice(0, 2) });
        if (act) return act;
      }
    }
  }
  return null;
}

function chooseSway(state: GameState, p: GameState['players']['duchy']): Action | null {
  if (p.swayedThisTurn) return null;
  const minOrder: MinisterId[] = ['duchess', 'baron', 'earl', 'brigadier', 'mayor', 'banker', 'foremole', 'marshal', 'captain'];
  for (const minId of minOrder) {
    if (p.swayedMinisters.includes(minId)) continue;
    const def = DUCHY_MINISTERS[minId];
    if (p.crownsRemaining[def.rank] <= 0 || p.hand.length < def.cardsRequired) continue;
    const combo = combinations(p.hand, def.cardsRequired).find((cards) => canRevealForSway(state, cards));
    if (!combo) continue;
    const swayAct: Action = { type: 'duchySway', faction: 'duchy', ministerId: minId, cardIds: combo };
    if (tryCandidate(state, swayAct)) return swayAct;
  }
  return null;
}

export function chooseDuchyAction(state: GameState, p: GameState['players']['duchy']): Action {
  if (state.turnPhase === 'daylight') {
    const act = chooseAssembly(state, p) ?? chooseMinister(state, p) ?? chooseSway(state, p);
    if (act) return act;
  }
  return { type: 'endPhase', faction: 'duchy' };
}
