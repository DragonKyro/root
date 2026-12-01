// RB 5: Electric Eyrie (no leaders: no Commander/Despot/Builder/Charismatic effects)
import { EYRIE_ROOST_VP, FACTIONS } from '../cards';
import { countFactionWarriorsInClearing, getClearingRuler, openBuildingSlots, scoreVp, triggerEyrieTurmoil } from '../rules';
import type { BotTurnState, CardSuit, DecreeColumn, FactionId, GameState, PlayerState } from '../types';
import {
  battleTargets,
  blog,
  botAdjacent,
  botBattle,
  botCanMove,
  botCanPlace,
  botCraft,
  botMoveWarriors,
  botPlaceBuilding,
  botPlaceWarriors,
  buildingsOf,
  cardSuitForBot,
  countPiecesOf,
  difficultyOffset,
  drawTopCard,
  enemyPieces,
  isOrdered,
  isTargetEnemy,
  mapClearingIds,
  pickBotCorner,
  pushFront,
  rankClearings,
  rankPlayers,
  skipTo,
  warriorsOf,
  type BotImpl,
} from './common';

/**
 * The bot Decree has one column per suit, left to right: fox, mouse, rabbit, bird (Loyal Viziers
 * start in the rightmost, bird column). Stored in PlayerState.decree under these keys.
 */
const COLUMNS: { suit: 'fox' | 'mouse' | 'rabbit' | 'bird'; key: DecreeColumn }[] = [
  { suit: 'fox', key: 'recruit' },
  { suit: 'mouse', key: 'move' },
  { suit: 'rabbit', key: 'battle' },
  { suit: 'bird', key: 'build' },
];

function columnKey(suit: CardSuit): DecreeColumn {
  return COLUMNS.find((c) => c.suit === suit)?.key ?? 'build';
}

function hasRoost(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.buildings.some((b) => b.type === 'roost') ?? false;
}

function hasEyrieRoost(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') ?? false;
}

/** Eyrie warriors needed to keep ruling `cid` (Lords of the Forest: ties rule, empty does not). */
function warriorsNeededToRule(state: GameState, cid: number): number {
  const c = state.clearings[cid]!;
  let maxOther = 0;
  for (const f of state.factions) {
    if (f === 'eyrie') continue;
    const n = countFactionWarriorsInClearing(c, f) + c.buildings.filter((b) => b.owner === f).length;
    maxOther = Math.max(maxOther, n);
  }
  const own = buildingsOf(state, cid, 'eyrie');
  return Math.max(0, maxOther - own, own === 0 ? 1 : 0);
}

function setup(state: GameState, p: PlayerState, usedCorners: number[]): void {
  const cid = pickBotCorner(state, usedCorners, 'eyrie');
  p.homelandClearings = [cid];
  const c = state.clearings[cid]!;
  c.buildings.push({ id: 'eyrie_start_roost', owner: 'eyrie', type: 'roost' });
  p.roostsBuilt = 1;
  const w = Math.min(6, p.warriorsInSupply);
  c.warriors.eyrie = (c.warriors.eyrie ?? 0) + w;
  p.warriorsInSupply -= w;
  p.decree = { recruit: [], move: [], battle: [], build: ['vizier_1', 'vizier_2'] };
  p.decreeResolved = { recruit: [], move: [], battle: [], build: [] };
  p.eyrieLeader = null;
  p.availableLeaders = [];
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push(
    '@phase:birdsong',
    'order',
    'craft',
    'decree',
    'newRoost',
    '@phase:daylight',
    'recruitAll',
    'moveAll',
    'battleAll',
    'build',
    '@phase:evening',
    'score',
  );
}

function turmoil(state: GameState, t: BotTurnState): void {
  // RB 5.7: Humiliate, Purge (viziers stay in the bird column), Rest (go to Evening).
  triggerEyrieTurmoil(state);
  skipTo(t, '@phase:evening');
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  switch (name) {
    case 'order':
      t.order = drawTopCard(state);
      if (t.order) blog(state, 'eyrie', `order card: ${t.order}.`);
      return;
    case 'craft':
      botCraft(state, 'eyrie', t.order);
      return;
    case 'decree':
      if (t.order) p.decree[columnKey(cardSuitForBot(t.order))].push(t.order);
      return;
    case 'newRoost': {
      // 5.4.4: no roost on the map -> roost + 4 warriors in the highest-priority ordered clearing where all fit
      if (mapClearingIds(state).some((cid) => hasEyrieRoost(state, cid))) return;
      const order = cardSuitForBot(t.order);
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter(
          (id) =>
            isOrdered(state, id, order) &&
            openBuildingSlots(state.clearings[id]!, state) > 0 &&
            botCanPlace(state, 'eyrie', id),
        ),
      )[0];
      if (cid === undefined || p.roostsBuilt >= 7 || p.warriorsInSupply < 4 || !botPlaceBuilding(state, 'eyrie', cid, 'roost')) {
        blog(state, 'eyrie', 'could not place A New Roost.');
        turmoil(state, t);
        return;
      }
      p.roostsBuilt += 1;
      botPlaceWarriors(state, 'eyrie', cid, 4);
      blog(state, 'eyrie', `A New Roost in clearing ${cid}.`);
      return;
    }
    case 'recruitAll':
    case 'moveAll':
    case 'battleAll': {
      const kind = name === 'recruitAll' ? 'recruit' : name === 'moveAll' ? 'move' : 'battle';
      pushFront(t, ...COLUMNS.filter((c) => p.decree[c.key].length > 0).map((c) => `${kind}:${c.suit}`));
      return;
    }
    case 'recruit': {
      const suit = args[0] as CardSuit;
      const count = Math.max(1, p.decree[columnKey(suit)].length + difficultyOffset(p));
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter((id) => hasEyrieRoost(state, id) && isOrdered(state, id, suit) && botCanPlace(state, 'eyrie', id)),
        [(id) => enemyPieces(state, id, 'eyrie'), (id) => -warriorsOf(state, id, 'eyrie')],
        'low',
      )[0];
      if (cid !== undefined && botPlaceWarriors(state, 'eyrie', cid, count) > 0) {
        blog(state, 'eyrie', `Decree (${suit}) recruited in clearing ${cid}.`);
      }
      return;
    }
    case 'move': {
      const suit = args[0] as CardSuit;
      const count = p.decree[columnKey(suit)].length;
      const origins = rankClearings(
        state,
        mapClearingIds(state).filter((id) => getClearingRuler(state, id) === 'eyrie' && isOrdered(state, id, suit)),
        [(id) => warriorsOf(state, id, 'eyrie')],
      );
      for (const from of origins) {
        const leave = Math.max(warriorsNeededToRule(state, from), count);
        const n = warriorsOf(state, from, 'eyrie') - leave;
        if (n <= 0) continue;
        const adj = botAdjacent(state, 'eyrie', from).filter((to) => botCanMove(state, 'eyrie', from, to));
        if (adj.length === 0) continue;
        const noRoost = adj.filter((to) => !hasRoost(state, to));
        const dest = rankClearings(state, noRoost.length > 0 ? noRoost : adj, [(to) => -enemyPieces(state, to, 'eyrie')], 'low')[0]!;
        botMoveWarriors(state, 'eyrie', from, dest, n, `Decree (${suit}) move`);
        return;
      }
      return;
    }
    case 'battle': {
      const suit = args[0] as CardSuit;
      const mine = p.decree[columnKey(suit)].length;
      const largest = COLUMNS.every((c) => c.suit === suit || p.decree[c.key].length < mine);
      const defenseless = (cid: number): number => {
        const c = state.clearings[cid]!;
        return c.buildings.filter((b) => isTargetEnemy(state, 'eyrie', b.owner) && countFactionWarriorsInClearing(c, b.owner) === 0).length;
      };
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter((id) => isOrdered(state, id, suit) && battleTargets(state, 'eyrie', id).length > 0),
        [(id) => (hasRoost(state, id) ? 0 : 1), defenseless],
        'low',
      );
      const cid = cids[0];
      if (cid === undefined) return;
      const def: FactionId | undefined = rankPlayers(state, battleTargets(state, 'eyrie', cid), [
        (f) => buildingsOf(state, cid, f),
        (f) => countPiecesOf(state, cid, f),
        (f) => state.players[f]!.vp,
      ])[0];
      if (def && largest) blog(state, 'eyrie', `the ${suit} column is the largest: +1 hit against ${FACTIONS[def].shortName}.`);
      botBattle(state, 'eyrie', cid, def, { attackerExtraHits: largest ? 1 : 0 });
      return;
    }
    case 'build': {
      // 5.5.2: roost in a ruled clearing with no roost (highest priority) or fall into turmoil
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter(
          (id) =>
            getClearingRuler(state, id) === 'eyrie' &&
            !hasRoost(state, id) &&
            openBuildingSlots(state.clearings[id]!, state) > 0 &&
            botCanPlace(state, 'eyrie', id),
        ),
      )[0];
      if (cid === undefined || p.roostsBuilt >= 7 || !botPlaceBuilding(state, 'eyrie', cid, 'roost')) {
        blog(state, 'eyrie', 'could not place a roost.');
        turmoil(state, t);
        return;
      }
      p.roostsBuilt += 1;
      blog(state, 'eyrie', `built a roost in clearing ${cid}.`);
      return;
    }
    case 'score': {
      const vp = EYRIE_ROOST_VP[Math.min(7, p.roostsBuilt)] ?? 0;
      if (vp > 0) scoreVp(state, 'eyrie', vp, 'Electric Eyrie Roosts');
      return;
    }
    default:
      return;
  }
}

export const eyrieBot: BotImpl = { setup, plan, step };
