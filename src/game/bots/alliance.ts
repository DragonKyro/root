// RB 6: Automated Alliance
import { ALLIANCE_SYMPATHY_VP } from '../cards';
import {
  areEnemies,
  countFactionWarriorsInClearing,
  discardCard,
  getAdjacentClearings,
  getClearingSuits,
  openBuildingSlots,
  removeAllEnemyPiecesInClearing,
  scoreVp,
} from '../rules';
import type { BaseSuit, BotTurnState, BuildingType, GameState, PlayerState } from '../types';
import {
  blog,
  botCanPlace,
  botCraft,
  botPlaceToken,
  botPlaceWarriors,
  cardSuitForBot,
  difficultyOffset,
  drawTopCard,
  enemyPieces,
  enemyWarriors,
  isOrdered,
  mapClearingIds,
  pushFront,
  rankClearings,
  type BotImpl,
} from './common';

const BASE_SUITS: BaseSuit[] = ['fox', 'rabbit', 'mouse'];

function isSympathetic(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.tokens.some((t) => t.type === 'sympathy') ?? false;
}

function sympathyOnMap(state: GameState): number {
  return mapClearingIds(state).filter((cid) => isSympathetic(state, cid)).length;
}

function hasBase(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.buildings.some((b) => b.owner === 'alliance' && b.type.startsWith('base_')) ?? false;
}

/** Can a base go here once all enemy pieces are removed (other non-enemy buildings / ruins still take slots)? */
function slotAfterRevolt(state: GameState, cid: number): boolean {
  const c = state.clearings[cid]!;
  const keptBuildings = c.buildings.filter((b) => b.owner === 'alliance' || !areEnemies(state, 'alliance', b.owner)).length;
  const removable = c.buildings.length - keptBuildings;
  return openBuildingSlots(c, state) + removable > 0;
}

function revoltAt(state: GameState, p: PlayerState, cid: number, suit: BaseSuit, label: string): boolean {
  removeAllEnemyPiecesInClearing(state, cid, 'alliance');
  const c = state.clearings[cid]!;
  if (openBuildingSlots(c, state) <= 0) return false;
  c.buildings.push({ id: `aa_base_${suit}_${state.turnNumber}_${state.log.length}`, owner: 'alliance', type: `base_${suit}` as BuildingType });
  p.basesBuilt[suit] = true;
  blog(state, 'alliance', `${label} in clearing ${cid}: placed the ${suit} base.`);
  return true;
}

/** 6.5.1 Spread Sympathy (also used by Public Pity and Organize). */
function spreadSympathy(state: GameState, p: PlayerState, t: BotTurnState): void {
  const order = cardSuitForBot(t.order);
  const cannot = (): void => scoreVp(state, 'alliance', 5, 'Automated Alliance cannot spread sympathy (6.5.1.II)');
  if (p.sympathyPlaced >= 10) {
    cannot();
    return;
  }
  const all = mapClearingIds(state);
  const sym = all.filter((cid) => isSympathetic(state, cid));
  const open = all.filter((cid) => !isSympathetic(state, cid) && botCanPlace(state, 'alliance', cid));
  // Bots treat closed paths as paths (RB 12.2.1) for adjacency.
  const adjacentToSym = (cid: number): boolean => sym.some((s) => getAdjacentClearings(state, s, 'alliance').includes(cid));
  let pool = rankClearings(
    state,
    open.filter((cid) => isOrdered(state, cid, order) && adjacentToSym(cid)),
    [(cid) => -enemyWarriors(state, cid, 'alliance')],
  );
  if (pool.length === 0) pool = rankClearings(state, open, [(cid) => -enemyPieces(state, cid, 'alliance')]);
  const cid = pool[0];
  if (cid === undefined) {
    cannot();
    return;
  }
  if (!botPlaceToken(state, 'alliance', cid, 'sympathy')) return; // snare fired (RB 11.8.2)
  const base = ALLIANCE_SYMPATHY_VP[p.sympathyPlaced] ?? 0;
  p.sympathyPlaced += 1;
  const c = state.clearings[cid]!;
  const martialLaw = state.factions.some(
    (f) => f !== 'alliance' && areEnemies(state, 'alliance', f) && countFactionWarriorsInClearing(c, f) >= 3,
  );
  const vp = Math.max(0, base - (martialLaw ? 1 : 0));
  blog(state, 'alliance', `spread sympathy to clearing ${cid}${martialLaw ? ' (Martial Law)' : ''}.`);
  if (vp > 0) scoreVp(state, 'alliance', vp, 'Spread Sympathy');
}

function setup(_state: GameState, p: PlayerState, _usedCorners: number[]): void {
  // 6.3: 10 warriors, 3 bases and 10 sympathy tokens on the faction board; no supporters.
  p.supporters = [];
  p.officers = 0;
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push(
    '@phase:birdsong',
    'order',
    'craft',
    'revolt',
    'pity',
    '@phase:daylight',
    'spread',
    'surprise',
    '@phase:evening',
    'organize',
    'recruit',
    'discard',
  );
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  const order = cardSuitForBot(t.order);
  switch (name) {
    case 'order':
      t.order = drawTopCard(state);
      if (t.order) blog(state, 'alliance', `order card: ${t.order}.`);
      return;
    case 'craft':
      botCraft(state, 'alliance', t.order);
      return;
    case 'revolt': {
      // 6.4.3: not bird, ordered base still on the board -> ordered sympathetic clearing with most enemy pieces
      if (order === 'bird' || !t.order) return;
      const suit = order as BaseSuit;
      if (!BASE_SUITS.includes(suit) || p.basesBuilt[suit]) return;
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter(
          (id) => isSympathetic(state, id) && getClearingSuits(state, id).includes(suit) && slotAfterRevolt(state, id),
        ),
        [(id) => enemyPieces(state, id, 'alliance')],
      )[0];
      if (cid !== undefined && revoltAt(state, p, cid, suit, 'Revolt')) t.data.revolted = true;
      return;
    }
    case 'pity': {
      // 6.4.4 Public Pity: no revolt in Birdsong -> spread twice (0-4 tokens) or once (5+)
      if (t.data.revolted) return;
      const times = Math.max(1, (sympathyOnMap(state) <= 4 ? 2 : 1) + difficultyOffset(p));
      pushFront(t, ...Array.from({ length: times }, () => 'spreadOnce'));
      return;
    }
    case 'spread':
    case 'spreadOnce':
      spreadSympathy(state, p, t);
      return;
    case 'surprise': {
      // 6.5.2 Surprise Revolt (bird order)
      if (order !== 'bird') return;
      const suitFor = (id: number): BaseSuit | undefined =>
        BASE_SUITS.find((s) => !p.basesBuilt[s] && getClearingSuits(state, id).includes(s));
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter((id) => isSympathetic(state, id) && suitFor(id) && slotAfterRevolt(state, id)),
        [(id) => enemyPieces(state, id, 'alliance')],
      )[0];
      if (cid !== undefined) revoltAt(state, p, cid, suitFor(cid)!, 'Surprise Revolt');
      return;
    }
    case 'organize': {
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter((id) => hasBase(state, id) && (state.clearings[id]!.warriors.alliance ?? 0) >= 3),
      );
      pushFront(t, ...cids.map((cid) => `organizeAt:${cid}`));
      return;
    }
    case 'organizeAt': {
      const cid = Number(args[0]);
      const c = state.clearings[cid]!;
      const w = c.warriors.alliance ?? 0;
      if (w < 3 || !hasBase(state, cid)) return;
      c.warriors.alliance = 0;
      p.warriorsInSupply += w;
      blog(state, 'alliance', `Organize: removed ${w} warriors from clearing ${cid}.`);
      pushFront(t, 'spreadOnce');
      return;
    }
    case 'recruit':
      for (const cid of rankClearings(state, mapClearingIds(state).filter((id) => hasBase(state, id)))) {
        botPlaceWarriors(state, 'alliance', cid, 1);
      }
      return;
    case 'discard':
      if (t.order) discardCard(state, t.order);
      t.order = null;
      return;
    default:
      return;
  }
}

export const allianceBot: BotImpl = { setup, plan, step };
