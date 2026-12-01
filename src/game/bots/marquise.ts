// RB 4: Mechanical Marquise 2.0
import { MARQUISE_RECRUITER_VP, MARQUISE_SAWMILL_VP, MARQUISE_WORKSHOP_VP } from '../cards';
import { discardCard, getAdjacentClearings, getClearingRuler, openBuildingSlots, scoreVp } from '../rules';
import type { BotTurnState, GameState, PlayerState } from '../types';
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
  cardSuitForBot,
  countPiecesOf,
  difficultyOffset,
  drawTopCard,
  enemyPieces,
  isOrdered,
  mapClearingIds,
  pickBotCorner,
  pushFront,
  randomPick,
  rankClearings,
  rankPlayers,
  type BotImpl,
} from './common';

type MBuilding = 'sawmill' | 'workshop' | 'recruiter';
const MAX_EXPANDS = 12;

function builtCount(p: PlayerState, b: MBuilding): number {
  return b === 'sawmill' ? p.sawmillsBuilt : b === 'workshop' ? p.workshopsBuilt : p.recruitersBuilt;
}

function setup(state: GameState, p: PlayerState, usedCorners: number[]): void {
  // 4.3.2 keep in a random corner clearing
  const keep = pickBotCorner(state, usedCorners, 'marquise', true);
  p.keepClearingId = keep;
  p.homelandClearings = [keep];
  const keepC = state.clearings[keep]!;
  keepC.tokens.push({ id: 'keep_token', owner: 'marquise', type: 'keep' });
  // 4.3.3 garrison (+1 extra warrior at the keep)
  for (const cid of mapClearingIds(state)) {
    if (cid === keepC.oppositeCornerId || p.warriorsInSupply <= 0) continue;
    state.clearings[cid]!.warriors.marquise = (state.clearings[cid]!.warriors.marquise ?? 0) + 1;
    p.warriorsInSupply -= 1;
  }
  if (p.warriorsInSupply > 0) {
    keepC.warriors.marquise = (keepC.warriors.marquise ?? 0) + 1;
    p.warriorsInSupply -= 1;
  }
  // 4.3.4 randomly place sawmill, workshop, recruiter among keep + adjacent clearings, max one each
  let pool = [keep, ...getAdjacentClearings(state, keep, 'marquise').filter((id) => id !== keep && id >= 1 && state.clearings[id])].filter(
    (id) => openBuildingSlots(state.clearings[id]!, state) > 0,
  );
  for (const type of ['sawmill', 'workshop', 'recruiter'] as const) {
    const cid = randomPick(state, pool) ?? keep;
    pool = pool.filter((id) => id !== cid);
    state.clearings[cid]!.buildings.push({ id: `marq_start_${type}`, owner: 'marquise', type });
  }
  p.sawmillsBuilt = 1;
  p.workshopsBuilt = 1;
  p.recruitersBuilt = 1;
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push('@phase:birdsong', 'order', 'craft', '@phase:daylight', 'daylight', '@phase:evening', 'score', 'discard');
}

function ruledPlaceable(state: GameState): number[] {
  return mapClearingIds(state).filter((cid) => getClearingRuler(state, cid) === 'marquise' && botCanPlace(state, 'marquise', cid));
}

/** Defender (4.5.1 / 4.7.1): most pieces in the clearing, then most VP, then setup priority. */
function battleAt(state: GameState, cid: number): void {
  const targets = battleTargets(state, 'marquise', cid);
  const def = rankPlayers(state, targets, [
    (f) => countPiecesOf(state, cid, f),
    (f) => state.players[f]!.vp,
  ])[0];
  botBattle(state, 'marquise', cid, def);
}

function placeBuilding(state: GameState, p: PlayerState, t: BotTurnState, type: MBuilding): void {
  if (builtCount(p, type) >= 6) return;
  const cands = rankClearings(
    state,
    ruledPlaceable(state).filter((cid) => openBuildingSlots(state.clearings[cid]!, state) > 0),
    [(cid) => state.clearings[cid]!.warriors.marquise ?? 0],
  );
  const cid = cands[0];
  if (cid === undefined) return;
  if (!botPlaceBuilding(state, 'marquise', cid, type)) return;
  if (type === 'sawmill') p.sawmillsBuilt += 1;
  else if (type === 'workshop') p.workshopsBuilt += 1;
  else p.recruitersBuilt += 1;
  t.data.built = true;
  blog(state, 'marquise', `built a ${type} in clearing ${cid}.`);
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  const order = cardSuitForBot(t.order);
  switch (name) {
    case 'order': {
      t.order = drawTopCard(state);
      if (!t.order) {
        blog(state, 'marquise', 'no order card could be drawn; ending turn.');
        t.queue = [];
        return;
      }
      blog(state, 'marquise', `order card: ${t.order}.`);
      return;
    }
    case 'craft':
      botCraft(state, 'marquise', t.order);
      return;
    case 'daylight': {
      if (order === 'bird') {
        pushFront(t, 'e:battleEach', 'e:recruit', 'e:build', 'e:move', 'e:battleMoved');
      } else {
        pushFront(t, 'battleEach', 'recruit', 'build', 'move', 'expand');
      }
      return;
    }
    // ---- 4.5 Daylight ----
    case 'battleEach': {
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter((cid) => isOrdered(state, cid, order)),
      );
      pushFront(t, ...cids.map((cid) => `battleAt:${cid}`));
      return;
    }
    case 'battleAt':
      battleAt(state, Number(args[0]));
      return;
    case 'recruit': {
      const total = Math.max(0, 4 + difficultyOffset(p));
      const cids = rankClearings(state, ruledPlaceable(state).filter((cid) => isOrdered(state, cid, order)));
      if (cids.length === 0) return;
      const base = Math.floor(total / cids.length);
      const extra = total - base * cids.length;
      cids.forEach((cid, i) => botPlaceWarriors(state, 'marquise', cid, base + (i < extra ? 1 : 0)));
      blog(state, 'marquise', `recruited among ordered clearings ${cids.join(', ')}.`);
      return;
    }
    case 'build': {
      const type: MBuilding = order === 'fox' ? 'sawmill' : order === 'rabbit' ? 'workshop' : 'recruiter';
      placeBuilding(state, p, t, type);
      return;
    }
    case 'move': {
      const origins = rankClearings(state, mapClearingIds(state).filter((cid) => isOrdered(state, cid, order)));
      pushFront(t, ...origins.map((cid) => `moveFrom:${cid}`));
      return;
    }
    case 'moveFrom': {
      const from = Number(args[0]);
      const w = state.clearings[from]?.warriors.marquise ?? 0;
      if (w <= 3) return;
      const dests = rankClearings(
        state,
        botAdjacent(state, 'marquise', from).filter((to) => botCanMove(state, 'marquise', from, to)),
        [(to) => enemyPieces(state, to, 'marquise')],
      );
      const to = dests[0];
      if (to === undefined) return;
      if (botMoveWarriors(state, 'marquise', from, to, w - 3, '') > 0) {
        const moved = (t.data.movedInto as number[] | undefined) ?? [];
        if (!moved.includes(to)) moved.push(to);
        t.data.movedInto = moved;
      }
      return;
    }
    case 'expand': {
      // 4.5.5: no building placed this turn and five or fewer buildings on the map
      const onMap = p.sawmillsBuilt + p.workshopsBuilt + p.recruitersBuilt;
      const expands = Number(t.data.expands ?? 0);
      if (t.data.built || onMap > 5 || expands >= MAX_EXPANDS) return;
      if (t.order) discardCard(state, t.order);
      t.order = drawTopCard(state);
      t.data.expands = expands + 1;
      if (!t.order) return;
      blog(state, 'marquise', `Expand: new order card ${t.order}; returning to the start of Daylight.`);
      pushFront(t, 'daylight');
      return;
    }
    // ---- 4.7 Escalated Daylight ----
    case 'e:battleEach': {
      pushFront(t, ...rankClearings(state, mapClearingIds(state)).map((cid) => `battleAt:${cid}`));
      return;
    }
    case 'e:recruit': {
      const total = Math.max(0, 4 + difficultyOffset(p));
      const lowest = rankClearings(state, ruledPlaceable(state), [], 'low').slice(0, 2);
      if (lowest.length === 1) botPlaceWarriors(state, 'marquise', lowest[0]!, total);
      else if (lowest.length === 2) {
        botPlaceWarriors(state, 'marquise', lowest[0]!, Math.ceil(total / 2));
        botPlaceWarriors(state, 'marquise', lowest[1]!, Math.floor(total / 2));
      }
      return;
    }
    case 'e:build': {
      const s = p.sawmillsBuilt;
      const w = p.workshopsBuilt;
      const r = p.recruitersBuilt;
      const max = Math.max(s, w, r);
      const type: MBuilding = s === max ? 'sawmill' : w === max && r === max ? 'recruiter' : w === max ? 'workshop' : 'recruiter';
      placeBuilding(state, p, t, type);
      return;
    }
    case 'e:move': {
      pushFront(t, ...rankClearings(state, mapClearingIds(state)).map((cid) => `moveFrom:${cid}`));
      return;
    }
    case 'e:battleMoved': {
      const moved = rankClearings(state, (t.data.movedInto as number[] | undefined) ?? []);
      pushFront(t, ...moved.map((cid) => `battleAt:${cid}`));
      return;
    }
    // ---- 4.6 Evening ----
    case 'score': {
      // 4.6.1: VP of the rightmost empty space on the ordered Buildings track (no invented minimum).
      const vpFor = (b: MBuilding): number => {
        const n = builtCount(p, b);
        if (n <= 0) return 0;
        const table = b === 'sawmill' ? MARQUISE_SAWMILL_VP : b === 'workshop' ? MARQUISE_WORKSHOP_VP : MARQUISE_RECRUITER_VP;
        return table[Math.min(5, n - 1)] ?? 0;
      };
      const vp =
        order === 'fox'
          ? vpFor('sawmill')
          : order === 'rabbit'
            ? vpFor('workshop')
            : order === 'mouse'
              ? vpFor('recruiter')
              : Math.max(vpFor('sawmill'), vpFor('workshop'), vpFor('recruiter'));
      if (vp > 0) scoreVp(state, 'marquise', vp, 'Mechanical Marquise Evening');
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

export const marquiseBot: BotImpl = { setup, plan, step };
