// RB 10: Drillbit Duchy
import { ALL_CARDS } from '../cards';
import {
  countFactionWarriorsInClearing,
  discardCard,
  getAdjacentClearings,
  getClearingRuler,
  openBuildingSlots,
  scoreVp,
  BURROW_ID,
  warriorsAt,
} from '../rules';
import { moveWarriors } from '../engine';
import type { BotTurnState, CardSuit, FactionId, GameState, MinisterId, PlayerState } from '../types';
import { DUCHY_BOT_MINISTERS } from './meta';
import {
  battleTargets,
  blog,
  botBattle,
  botCanMove,
  botCanPlace,
  botCraft,
  botMoveWarriors,
  botPlaceBuilding,
  botPlaceToken,
  botPlaceWarriors,
  buildingsOf,
  cardSuitForBot,
  countPiecesOf,
  difficultyOffset,
  drawTopCard,
  enemyBuildings,
  enemyTokens,
  isOrdered,
  mapClearingIds,
  pickBotCorner,
  pushFront,
  rankClearings,
  rankPlayers,
  triggerSnare,
  warriorsOf,
  type BotImpl,
} from './common';

// The Burrow (BURROW_ID = 0) is virtual: its warriors are PlayerState.burrowWarriors.
function burrowCount(state: GameState): number {
  return warriorsAt(state, 'duchy', BURROW_ID);
}

/** "Place them in the Burrow" (not a move). */
function addToBurrow(state: GameState, n: number): void {
  state.players.duchy!.burrowWarriors += n;
}

/** Dig: move warriors from the Burrow into a clearing (a move: Outrage etc. via moveWarriors). */
function burrowToClearing(state: GameState, cid: number, n: number): number {
  const k = Math.min(n, burrowCount(state));
  if (k <= 0) return 0;
  moveWarriors(state, 'duchy', BURROW_ID, cid, k, { reason: 'Drillbit Duchy Dig' });
  return k;
}

function hasTunnel(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.tokens.some((t) => t.type === 'tunnel') ?? false;
}

function totalWarriors(state: GameState, cid: number): number {
  const c = state.clearings[cid]!;
  return state.factions.reduce((n, f) => n + countFactionWarriorsInClearing(c, f), 0);
}

/** 10.6.3 Sway (setup 10.3.5 uses `birdTopmost`: a bird card matches the topmost unswayed minister). */
function sway(p: PlayerState, suit: CardSuit, birdTopmost = false): MinisterId | null {
  const open = DUCHY_BOT_MINISTERS.filter((m) => !p.swayedMinisters.includes(m.id));
  const pick =
    open.find((m) => (suit === 'bird' ? birdTopmost : m.suit === suit)) ?? open[open.length - 1];
  if (!pick) return null;
  p.swayedMinisters.push(pick.id);
  return pick.id;
}

/** 10.5.1 Dig (and the Brigadier's Dig, 10.7.4). */
function dig(state: GameState, p: PlayerState, order: CardSuit, brigadier: boolean): void {
  const need = brigadier ? 3 : 4;
  if (burrowCount(state) < need) return;
  const enemyBT = (cid: number): number => enemyBuildings(state, cid, 'duchy') + enemyTokens(state, cid, 'duchy');
  const keys =
    brigadier || order === 'bird'
      ? [enemyBT]
      : [(cid: number) => openBuildingSlots(state.clearings[cid]!, state), (cid: number) => -totalWarriors(state, cid)];
  const cid = rankClearings(
    state,
    mapClearingIds(state).filter(
      (id) => isOrdered(state, id, order) && !hasTunnel(state, id) && buildingsOf(state, id, 'duchy') === 0 && botCanPlace(state, 'duchy', id),
    ),
    keys,
  )[0];
  if (cid === undefined) return;
  if (triggerSnare(state, 'duchy', cid)) return;
  if (p.tunnelsInSupply <= 0) {
    // 10.5.1.II take the tunnel from the clearing with the fewest Duchy warriors
    const from = rankClearings(
      state,
      mapClearingIds(state).filter((id) => hasTunnel(state, id)),
      [(id) => -warriorsOf(state, id, 'duchy')],
    )[0];
    if (from === undefined) return;
    const c = state.clearings[from]!;
    c.tokens.splice(
      c.tokens.findIndex((t) => t.type === 'tunnel'),
      1,
    );
    p.tunnelsInSupply += 1;
  }
  if (!botPlaceToken(state, 'duchy', cid, 'tunnel')) return;
  p.tunnelsInSupply -= 1;
  const moved = burrowToClearing(state, cid, 4);
  blog(state, 'duchy', `${brigadier ? 'Brigadier ' : ''}Dig: tunnel in clearing ${cid}, ${moved} warrior(s) from the Burrow.`);
}

/** 10.5.3 Build (also the Banker). */
function build(state: GameState, p: PlayerState): void {
  const type = p.warriorsInSupply >= 9 ? 'citadel' : 'market';
  const available = type === 'citadel' ? p.citadelsBuilt < 3 : p.marketsBuilt < 3;
  const cid = rankClearings(
    state,
    mapClearingIds(state).filter(
      (id) => getClearingRuler(state, id) === 'duchy' && openBuildingSlots(state.clearings[id]!, state) > 0 && botCanPlace(state, 'duchy', id),
    ),
    [(id) => warriorsOf(state, id, 'duchy')],
  )[0];
  if (available && cid !== undefined && botPlaceBuilding(state, 'duchy', cid, type)) {
    if (type === 'citadel') p.citadelsBuilt += 1;
    else p.marketsBuilt += 1;
    blog(state, 'duchy', `built a ${type} in clearing ${cid}.`);
    return;
  }
  if (p.citadelsBuilt < 3 || p.marketsBuilt < 3) scoreVp(state, 'duchy', 1, 'Drillbit Duchy could not build');
}

function minister(state: GameState, p: PlayerState, t: BotTurnState, id: MinisterId): void {
  const order = cardSuitForBot(t.order);
  switch (id) {
    case 'marshal': {
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter((c) => buildingsOf(state, c, 'duchy') > 0 && botCanPlace(state, 'duchy', c)),
        [(c) => -warriorsOf(state, c, 'duchy')],
      )[0];
      if (cid !== undefined && botPlaceWarriors(state, 'duchy', cid, 1) > 0) blog(state, 'duchy', `Marshal placed a warrior in clearing ${cid}.`);
      return;
    }
    case 'brigadier':
      dig(state, p, order, true);
      return;
    case 'banker':
      build(state, p);
      return;
    case 'mayor': {
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter((c) => getClearingRuler(state, c) === 'duchy' && warriorsOf(state, c, 'duchy') > 0),
        [(c) => warriorsOf(state, c, 'duchy')],
      )[0];
      if (cid === undefined) return;
      state.clearings[cid]!.warriors.duchy = warriorsOf(state, cid, 'duchy') - 1;
      p.warriorsInSupply += 1;
      scoreVp(state, 'duchy', 1, 'Mayor');
      return;
    }
    case 'earl':
      if (p.citadelsBuilt > 0) scoreVp(state, 'duchy', p.citadelsBuilt, 'Earl of Stone');
      return;
    case 'baron':
      if (p.marketsBuilt > 0) scoreVp(state, 'duchy', p.marketsBuilt, 'Baron of Dirt');
      return;
    case 'duchess':
      if (p.tunnelsInSupply === 0) scoreVp(state, 'duchy', 2, 'Duchess of Mud');
      return;
    default:
      // Captain and Foremole are abilities (10.5.4).
      return;
  }
}

function setup(state: GameState, p: PlayerState, usedCorners: number[]): void {
  p.bot ??= {};
  const cid = pickBotCorner(state, usedCorners, 'duchy');
  p.homelandClearings = [cid];
  const c = state.clearings[cid]!;
  c.warriors.duchy = (c.warriors.duchy ?? 0) + 2;
  p.warriorsInSupply -= 2;
  c.tokens.push({ id: 'duchy_start_tunnel', owner: 'duchy', type: 'tunnel' });
  p.tunnelsInSupply -= 1;
  for (const adj of getAdjacentClearings(state, cid, 'duchy')) {
    if (adj < 1 || !botCanPlace(state, 'duchy', adj) || p.warriorsInSupply < 2) continue;
    state.clearings[adj]!.warriors.duchy = (state.clearings[adj]!.warriors.duchy ?? 0) + 2;
    p.warriorsInSupply -= 2;
  }
  // 10.3.5 sway two starting ministers from two discarded cards
  p.swayedMinisters = [];
  for (let i = 0; i < 2; i++) {
    const id = drawTopCard(state);
    if (!id) continue;
    sway(p, cardSuitForBot(id), true);
    discardCard(state, id);
  }
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push(
    '@phase:birdsong',
    'order',
    'craft',
    'recruit',
    '@phase:daylight',
    'dig',
    'battleEach',
    'build',
    'ministers',
    '@phase:evening',
    'rally',
    'score',
    'sway',
    'discard',
  );
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  const order = cardSuitForBot(t.order);
  switch (name) {
    case 'order':
      t.order = drawTopCard(state);
      if (t.order) blog(state, 'duchy', `order card: ${t.order} (${ALL_CARDS[t.order]?.suit}).`);
      return;
    case 'craft':
      botCraft(state, 'duchy', t.order);
      return;
    case 'recruit': {
      // 10.4.3: two warriors plus one per revealed mole (citadels on the map; the Foremole adds one)
      const moles = p.citadelsBuilt + (p.swayedMinisters.includes('foremole') ? 1 : 0);
      const n = Math.min(p.warriorsInSupply, Math.max(0, 2 + difficultyOffset(p) + moles));
      p.warriorsInSupply -= n;
      addToBurrow(state, n);
      return;
    }
    case 'dig':
      dig(state, p, order, false);
      return;
    case 'battleEach': {
      const cids = rankClearings(state, mapClearingIds(state).filter((id) => isOrdered(state, id, order)));
      pushFront(t, ...cids.map((cid) => `battleAt:${cid}`));
      return;
    }
    case 'battleAt': {
      const cid = Number(args[0]);
      const def: FactionId | undefined = rankPlayers(state, battleTargets(state, 'duchy', cid), [
        (f) => buildingsOf(state, cid, f),
        (f) => countPiecesOf(state, cid, f),
        (f) => state.players[f]!.vp,
      ])[0];
      botBattle(state, 'duchy', cid, def);
      return;
    }
    case 'build':
      build(state, p);
      return;
    case 'ministers':
      pushFront(
        t,
        ...DUCHY_BOT_MINISTERS.filter((m) => p.swayedMinisters.includes(m.id)).map((m) => `minister:${m.id}`),
      );
      return;
    case 'minister':
      if (p.swayedMinisters.includes(args[0] as MinisterId)) minister(state, p, t, args[0] as MinisterId);
      return;
    case 'rally': {
      // 10.6.1 Rally
      const weak = rankClearings(
        state,
        mapClearingIds(state).filter(
          (id) => isOrdered(state, id, order) && buildingsOf(state, id, 'duchy') === 0 && warriorsOf(state, id, 'duchy') > 0 && warriorsOf(state, id, 'duchy') <= 2,
        ),
      );
      pushFront(t, ...weak.map((cid) => `rallyFrom:${cid}`), 'rallyBurrow');
      return;
    }
    case 'rallyFrom': {
      const from = Number(args[0]);
      const w = warriorsOf(state, from, 'duchy');
      if (w <= 0 || w > 2 || buildingsOf(state, from, 'duchy') > 0) return;
      const dest = rankClearings(
        state,
        getAdjacentClearings(state, from, 'duchy').filter(
          (to) => to >= 1 && buildingsOf(state, to, 'duchy') > 0 && botCanMove(state, 'duchy', from, to),
        ),
        [(to) => -warriorsOf(state, to, 'duchy')],
      )[0];
      if (dest !== undefined) {
        botMoveWarriors(state, 'duchy', from, dest, w, 'Rally');
      } else {
        state.clearings[from]!.warriors.duchy = 0;
        addToBurrow(state, w);
        blog(state, 'duchy', `Rally: ${w} warrior(s) from clearing ${from} returned to the Burrow.`);
      }
      return;
    }
    case 'rallyBurrow':
      for (const cid of mapClearingIds(state)) {
        const w = warriorsOf(state, cid, 'duchy');
        if (w > 4 && getClearingRuler(state, cid) === 'duchy') {
          state.clearings[cid]!.warriors.duchy = 4;
          addToBurrow(state, w - 4);
        }
      }
      return;
    case 'score':
      if (p.marketsBuilt > 0) scoreVp(state, 'duchy', p.marketsBuilt, 'Drillbit Duchy markets');
      return;
    case 'sway': {
      const m = sway(p, order);
      if (m) blog(state, 'duchy', `swayed the ${m}.`);
      return;
    }
    case 'discard':
      if (t.order) discardCard(state, t.order);
      t.order = null;
      return;
    default:
      return;
  }
}

export const duchyBot: BotImpl = { setup, plan, step };
