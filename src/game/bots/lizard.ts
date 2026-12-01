// RB 8: Logical Lizards. Lost Souls is state.lostSoulsPile; its top is the END of the array.
import { ALL_CARDS, FACTIONS, LIZARD_GARDEN_SCORE_VP } from '../cards';
import {
  discardCard,
  getAdjacentClearings,
  getClearingBaseSuit,
  getClearingRuler,
  getClearingSuits,
  openBuildingSlots,
  removeBuildingFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
} from '../rules';
import type { BaseSuit, BotTurnState, BuildingType, CardSuit, FactionId, GameState, PlayerState } from '../types';
import {
  battleTargets,
  blog,
  botBattle,
  botCanPlace,
  botCraft,
  botPlaceBuilding,
  botPlaceWarriors,
  difficultyOffset,
  drawTopCard,
  enemyBuildings,
  enemyWarriors,
  isOrdered,
  mapClearingIds,
  pickBotCorner,
  pushFront,
  rankClearings,
  rankPlayers,
  targetEnemies,
  triggerSnare,
  warriorsOf,
  type BotImpl,
} from './common';

/** RB 8.3.3 Conspiracy track (left to right). */
export const CONSPIRACY_TRACK = ['convert', 'crusade', 'convert', 'crusade', 'sanctify'] as const;
const BASE_SUITS: BaseSuit[] = ['fox', 'rabbit', 'mouse'];

function order(p: PlayerState): CardSuit {
  return p.bot?.lizardOrder ?? 'bird';
}

/** 8.4.1: most common suit in Lost Souls; ties (and an empty pile) -> bird. */
export function lizardOrderFromLostSouls(state: GameState): CardSuit {
  const counts: Record<string, number> = { fox: 0, rabbit: 0, mouse: 0, bird: 0 };
  for (const id of state.lostSoulsPile) {
    const s = ALL_CARDS[id]?.suit;
    if (s && s in counts) counts[s]! += 1;
  }
  const max = Math.max(...Object.values(counts));
  const top = Object.keys(counts).filter((s) => counts[s] === max);
  return top.length === 1 ? (top[0] as CardSuit) : 'bird';
}

function gardenSupply(p: PlayerState, suit: BaseSuit): number {
  return 5 - p.gardensBuilt[suit];
}

function placeGarden(state: GameState, p: PlayerState, cid: number, suit: BaseSuit): boolean {
  if (gardenSupply(p, suit) <= 0 || !botPlaceBuilding(state, 'lizard', cid, `garden_${suit}` as BuildingType)) return false;
  p.gardensBuilt[suit] += 1;
  return true;
}

function conspire(state: GameState, p: PlayerState, t: BotTurnState): void {
  if (p.acolytes <= 0) return;
  p.bot ??= {};
  const idx = ((p.bot.conspiracyIndex ?? 4) + 1) % CONSPIRACY_TRACK.length;
  p.bot.conspiracyIndex = idx;
  const kind = CONSPIRACY_TRACK[idx]!;
  const ord = order(p);
  const ordered = mapClearingIds(state).filter((cid) => isOrdered(state, cid, ord));
  const players = rankPlayers(state, targetEnemies(state, 'lizard'), [(f) => state.players[f]!.vp]);

  if (kind === 'crusade') {
    // 8.4.2.II battle in each ordered clearing with 2+ Lizard warriors (defender: most points there)
    const cids = rankClearings(
      state,
      ordered.filter((cid) => warriorsOf(state, cid, 'lizard') >= 2 && battleTargets(state, 'lizard', cid).length > 0),
    );
    if (cids.length === 0) {
      t.data.fails = Number(t.data.fails ?? 0) + 1;
      pushFront(t, 'conspire');
      return;
    }
    pushFront(t, ...cids.map((cid) => `crusadeAt:${cid}`), 'conspired', 'conspire');
    return;
  }

  let done = false;
  if (kind === 'convert') {
    // 8.4.2.I replace an enemy warrior in an ordered clearing (player: most points; clearing: most enemy buildings)
    for (const f of players) {
      if (p.warriorsInSupply <= 0) break;
      const cids = rankClearings(
        state,
        ordered.filter((cid) => warriorsOf(state, cid, f) > 0 && botCanPlace(state, 'lizard', cid)),
        [(cid) => enemyBuildings(state, cid, 'lizard')],
      );
      const cid = cids[0];
      if (cid === undefined) continue;
      if (triggerSnare(state, 'lizard', cid)) {
        done = false;
        break;
      }
      removeWarriorsFromClearing(state, cid, f, 1, 'lizard');
      botPlaceWarriors(state, 'lizard', cid, 1);
      blog(state, 'lizard', `Convert: replaced a ${FACTIONS[f].shortName} warrior in clearing ${cid}.`);
      done = true;
      break;
    }
  } else {
    // 8.4.2.III replace an enemy building with a garden of the clearing's printed suit
    for (const f of players) {
      const cids = rankClearings(
        state,
        ordered.filter((cid) => {
          const c = state.clearings[cid]!;
          return (
            c.buildings.some((b) => b.owner === f) &&
            botCanPlace(state, 'lizard', cid) &&
            gardenSupply(p, getClearingBaseSuit(state, cid)) > 0
          );
        }),
        [(cid) => -enemyWarriors(state, cid, 'lizard')],
      );
      const cid = cids[0];
      if (cid === undefined) continue;
      if (triggerSnare(state, 'lizard', cid)) break;
      const c = state.clearings[cid]!;
      const bIdx = c.buildings.findIndex((b) => b.owner === f);
      const removed = removeBuildingFromClearing(state, cid, bIdx, 'lizard');
      const suit = getClearingBaseSuit(state, cid);
      placeGarden(state, p, cid, suit);
      blog(state, 'lizard', `Sanctify: replaced a ${FACTIONS[f].shortName} ${removed ?? 'building'} with a ${suit} garden in clearing ${cid}.`);
      done = true;
      break;
    }
  }
  if (done) {
    pushFront(t, 'conspired', 'conspire');
  } else {
    t.data.fails = Number(t.data.fails ?? 0) + 1;
    pushFront(t, 'conspire');
  }
}

function ritual(state: GameState, p: PlayerState): void {
  const cardId = state.lostSoulsPile.pop();
  if (!cardId) return;
  const suit = ALL_CARDS[cardId]?.suit;
  if (suit === 'bird' || !suit || suit === 'frog') {
    // 8.5.2: one Lizard warrior from the clearing with the most Lizard warriors to Acolytes; card to discard pile
    const cid = rankClearings(
      state,
      mapClearingIds(state).filter((id) => warriorsOf(state, id, 'lizard') > 0),
      [(id) => warriorsOf(state, id, 'lizard')],
    )[0];
    if (cid !== undefined) {
      state.clearings[cid]!.warriors.lizard = warriorsOf(state, cid, 'lizard') - 1;
      p.acolytes += 1;
      blog(state, 'lizard', `bird ritual: a warrior from clearing ${cid} became an acolyte.`);
    }
    discardCard(state, cardId, true);
    return;
  }
  p.revealedCards.push(cardId);
  const s = suit as BaseSuit;
  // 8.5.1: warrior in a matching clearing (free building slots, then most enemy buildings), then a garden if ruled
  const cid = rankClearings(
    state,
    mapClearingIds(state).filter((id) => getClearingSuits(state, id).includes(s) && botCanPlace(state, 'lizard', id)),
    [(id) => (openBuildingSlots(state.clearings[id]!, state) > 0 ? 1 : 0), (id) => enemyBuildings(state, id, 'lizard')],
  )[0];
  if (cid === undefined) return;
  if (botPlaceWarriors(state, 'lizard', cid, 1) <= 0) return;
  let garden = false;
  if (getClearingRuler(state, cid) === 'lizard' && botCanPlace(state, 'lizard', cid)) garden = placeGarden(state, p, cid, s);
  blog(state, 'lizard', `${s} ritual: placed a warrior${garden ? ' and a garden' : ''} in clearing ${cid}.`);
}

function setup(state: GameState, p: PlayerState, usedCorners: number[]): void {
  p.bot ??= {};
  const cid = pickBotCorner(state, usedCorners, 'lizard');
  p.homelandClearings = [cid];
  const suit = getClearingBaseSuit(state, cid);
  const c = state.clearings[cid]!;
  c.warriors.lizard = (c.warriors.lizard ?? 0) + 4;
  p.warriorsInSupply -= 4;
  c.buildings.push({ id: `lizard_start_garden_${suit}`, owner: 'lizard', type: `garden_${suit}` as BuildingType });
  p.gardensBuilt[suit] += 1;
  for (const adj of getAdjacentClearings(state, cid, 'lizard')) {
    if (adj < 1 || !botCanPlace(state, 'lizard', adj) || p.warriorsInSupply <= 0) continue;
    state.clearings[adj]!.warriors.lizard = (state.clearings[adj]!.warriors.lizard ?? 0) + 1;
    p.warriorsInSupply -= 1;
  }
  p.bot.conspiracyIndex = 4; // 8.3.3 Sanctify space
  // 8.3.5: three cards face up into Lost Souls in the order drawn
  for (let i = 0; i < 3; i++) {
    const id = drawTopCard(state);
    if (id) state.lostSoulsPile.push(id);
  }
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push(
    '@phase:birdsong',
    'setOrder',
    'conspire',
    '@phase:daylight',
    'rituals',
    '@phase:evening',
    'score',
    'discardLostSouls',
    'returnRevealed',
    'craft',
  );
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  switch (name) {
    case 'setOrder': {
      p.bot ??= {};
      p.bot.lizardOrder = lizardOrderFromLostSouls(state);
      t.data.fails = 0;
      blog(state, 'lizard', `order is ${p.bot.lizardOrder}.`);
      return;
    }
    case 'conspire':
      // Stop after a full lap of the track performs nothing (nothing can change in between).
      if (p.acolytes > 0 && Number(t.data.fails ?? 0) < CONSPIRACY_TRACK.length) conspire(state, p, t);
      return;
    case 'crusadeAt': {
      const cid = Number(args[0]);
      if (warriorsOf(state, cid, 'lizard') < 2) return;
      const def: FactionId | undefined = rankPlayers(state, battleTargets(state, 'lizard', cid), [(f) => state.players[f]!.vp])[0];
      if (botBattle(state, 'lizard', cid, def)) t.data.crusaded = true;
      return;
    }
    case 'conspired': {
      // A performed conspiracy (crusade: at least one battle) removes one acolyte.
      const crusade = CONSPIRACY_TRACK[p.bot?.conspiracyIndex ?? 0] === 'crusade';
      if (crusade && !t.data.crusaded) {
        t.data.fails = Number(t.data.fails ?? 0) + 1;
        return;
      }
      t.data.crusaded = false;
      t.data.fails = 0;
      if (p.acolytes > 0) {
        p.acolytes -= 1;
        p.warriorsInSupply += 1;
      }
      return;
    }
    case 'rituals': {
      const n = Math.max(0, 4 + difficultyOffset(p));
      pushFront(t, ...Array.from({ length: n }, () => 'ritual'));
      return;
    }
    case 'ritual':
      ritual(state, p);
      return;
    case 'score': {
      // 8.6.1: rightmost empty ordered Gardens space (bird: the track with the fewest gardens left)
      const ord = order(p);
      const suit: BaseSuit =
        ord === 'fox' || ord === 'rabbit' || ord === 'mouse'
          ? ord
          : [...BASE_SUITS].sort((a, b) => p.gardensBuilt[b] - p.gardensBuilt[a])[0]!;
      const vp = LIZARD_GARDEN_SCORE_VP[Math.min(5, p.gardensBuilt[suit])] ?? 0;
      if (vp > 0) scoreVp(state, 'lizard', vp, `Logical Lizards ${suit} gardens`);
      return;
    }
    case 'discardLostSouls': {
      const pile = state.lostSoulsPile;
      state.lostSoulsPile = [];
      for (const id of pile) discardCard(state, id, true);
      return;
    }
    case 'returnRevealed': {
      // 8.6.3: keep reveal order, first revealed on top (end of the array)
      for (let i = p.revealedCards.length - 1; i >= 0; i--) state.lostSoulsPile.push(p.revealedCards[i]!);
      p.revealedCards = [];
      return;
    }
    case 'craft': {
      const id = drawTopCard(state);
      if (!id) return;
      botCraft(state, 'lizard', id);
      state.lostSoulsPile.push(id);
      return;
    }
    default:
      return;
  }
}

export const lizardBot: BotImpl = { setup, plan, step };
