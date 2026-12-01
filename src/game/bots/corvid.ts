// RB 11: Cogwheel Corvids
import { FACTIONS } from '../cards';
import {
  discardCard,
  discardRandomCardFromHand,
  getClearingBaseSuit,
  hasFactionPieceInClearing,
  removeAllEnemyPiecesInClearing,
  scoreVp,
} from '../rules';
import type { BotTurnState, FactionId, GameState, PlayerState, PlotType } from '../types';
import {
  battleTargets,
  blog,
  botAdjacent,
  botBattle,
  botCanMove,
  botCanPlace,
  botCraft,
  botMoveWarriors,
  botPlaceToken,
  botPlaceWarriors,
  buildingsOf,
  cardSuitForBot,
  difficultyOffset,
  drawTopCard,
  isBotSeat,
  isOrdered,
  mapClearingIds,
  pushFront,
  randomPick,
  rankClearings,
  rankPlayers,
  tokensOf,
  warriorsOf,
  type BotImpl,
} from './common';

function hasPlot(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot') ?? false;
}

function faceUpPlots(state: GameState, type?: PlotType): number {
  return mapClearingIds(state).reduce(
    (n, cid) =>
      n + state.clearings[cid]!.tokens.filter((t) => t.owner === 'corvid' && t.type === 'plot' && t.faceUp && (!type || t.plotType === type)).length,
    0,
  );
}

function takeRandomPlot(state: GameState, p: PlayerState): PlotType | null {
  const pick = randomPick(state, p.plotsInSupply.map((_, i) => i));
  if (pick === undefined) return null;
  return p.plotsInSupply.splice(pick, 1)[0] ?? null;
}

/** Remove one Corvid warrior from `cid` to place a random facedown plot there (11.5.3 / 11.5.4). */
function plotAt(state: GameState, p: PlayerState, cid: number, label: string): boolean {
  if (warriorsOf(state, cid, 'corvid') <= 0 || p.plotsInSupply.length === 0 || hasPlot(state, cid)) return false;
  const c = state.clearings[cid]!;
  c.warriors.corvid = warriorsOf(state, cid, 'corvid') - 1;
  p.warriorsInSupply += 1;
  const type = takeRandomPlot(state, p)!;
  if (!botPlaceToken(state, 'corvid', cid, 'plot', { plotType: type, faceUp: false })) {
    p.plotsInSupply.push(type);
    return false;
  }
  blog(state, 'corvid', `${label}: placed a facedown plot in clearing ${cid}.`);
  return true;
}

/** 11.5.4 The Plot Thickens: one clearing with no plot and 3+ Corvid warriors (most warriors first). */
function plotThickens(state: GameState, p: PlayerState): void {
  const cid = rankClearings(
    state,
    mapClearingIds(state).filter((id) => !hasPlot(state, id) && warriorsOf(state, id, 'corvid') >= 3),
    [(id) => warriorsOf(state, id, 'corvid')],
  )[0];
  if (cid !== undefined) plotAt(state, p, cid, 'The Plot Thickens');
}

function flip(state: GameState, p: PlayerState, cid: number): void {
  const c = state.clearings[cid]!;
  const plot = c.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp);
  if (!plot) return;
  plot.faceUp = true;
  blog(state, 'corvid', `flipped a ${plot.plotType} plot in clearing ${cid}.`);
  scoreVp(state, 'corvid', faceUpPlots(state), `flipped ${plot.plotType}`);
  if (plot.plotType === 'bomb') {
    // 11.7.1 / 11.8.1 remove enemy pieces (two pieces of each bot), then swap with a random supply plot face up
    removeAllEnemyPiecesInClearing(state, cid, 'corvid', { bomb: true });
    const still = c.tokens.find((t) => t.id === plot.id);
    if (still) {
      p.plotsInSupply.push('bomb');
      still.plotType = takeRandomPlot(state, p) ?? 'bomb';
      still.faceUp = true;
    }
  } else if (plot.plotType === 'extortion') {
    // 11.7.3 each player with pieces here discards a random card (bots cannot discard)
    for (const f of state.factions) {
      if (f === 'corvid' || isBotSeat(state, f) || !hasFactionPieceInClearing(state, f, cid)) continue;
      const gone = discardRandomCardFromHand(state, f);
      if (gone) blog(state, 'corvid', `Extortion: ${FACTIONS[f].shortName} discarded a random card.`);
    }
  }
}

function setup(state: GameState, p: PlayerState, _usedCorners: number[]): void {
  // 11.3.2 one warrior in the lowest-priority clearing of each suit
  for (const suit of ['fox', 'rabbit', 'mouse'] as const) {
    const cid = rankClearings(
      state,
      mapClearingIds(state).filter((id) => getClearingBaseSuit(state, id) === suit && botCanPlace(state, 'corvid', id)),
      [],
      'low',
    )[0];
    if (cid !== undefined && p.warriorsInSupply > 0) {
      state.clearings[cid]!.warriors.corvid = warriorsOf(state, cid, 'corvid') + 1;
      p.warriorsInSupply -= 1;
    }
  }
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push(
    '@phase:birdsong',
    'order',
    'craft',
    'recruit',
    'flipAll',
    '@phase:daylight',
    'battleEach',
    'move',
    'plot',
    'thicken',
    '@phase:evening',
    'score',
    'discard',
  );
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  const order = cardSuitForBot(t.order);
  switch (name) {
    case 'order':
      t.order = drawTopCard(state);
      if (t.order) blog(state, 'corvid', `order card: ${t.order}.`);
      return;
    case 'craft':
      botCraft(state, 'corvid', t.order);
      return;
    case 'recruit': {
      // 11.4.3: two warriors in each of two ordered clearings (no plot, then most Corvid warriors)
      const per = Math.max(1, 2 + difficultyOffset(p));
      const chosen: number[] = [];
      let thickened = false;
      const outOfWarriors = (): void => {
        // 11.4.3.II no warriors left (even mid-action): The Plot Thickens first (once)
        if (p.warriorsInSupply <= 0 && !thickened) {
          thickened = true;
          plotThickens(state, p);
        }
      };
      for (let k = 0; k < 2; k++) {
        outOfWarriors();
        const cid = rankClearings(
          state,
          mapClearingIds(state).filter((id) => isOrdered(state, id, order) && !chosen.includes(id) && botCanPlace(state, 'corvid', id)),
          [(id) => (hasPlot(state, id) ? 0 : 1), (id) => warriorsOf(state, id, 'corvid')],
        )[0];
        if (cid === undefined) break;
        chosen.push(cid);
        for (let i = 0; i < per; i++) {
          outOfWarriors();
          if (p.warriorsInSupply <= 0 || botPlaceWarriors(state, 'corvid', cid, 1) <= 0) break;
        }
      }
      return;
    }
    case 'flipAll': {
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter((id) =>
          state.clearings[id]!.tokens.some((tk) => tk.owner === 'corvid' && tk.type === 'plot' && !tk.faceUp),
        ),
      );
      pushFront(t, ...cids.map((cid) => `flip:${cid}`));
      return;
    }
    case 'flip':
      flip(state, p, Number(args[0]));
      return;
    case 'battleEach': {
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter((id) => isOrdered(state, id, order) && warriorsOf(state, id, 'corvid') >= 2),
      );
      pushFront(t, ...cids.map((cid) => `battleAt:${cid}`));
      return;
    }
    case 'battleAt': {
      const cid = Number(args[0]);
      if (warriorsOf(state, cid, 'corvid') < 2) return;
      const def: FactionId | undefined = rankPlayers(state, battleTargets(state, 'corvid', cid), [
        (f) => buildingsOf(state, cid, f) + tokensOf(state, cid, f),
        (f) => state.players[f]!.vp,
      ])[0];
      botBattle(state, 'corvid', cid, def);
      return;
    }
    case 'move': {
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter(
          (id) =>
            isOrdered(state, id, order) &&
            state.clearings[id]!.tokens.some((tk) => tk.owner === 'corvid' && tk.type === 'plot' && tk.faceUp),
        ),
      );
      pushFront(t, ...cids.map((cid) => `moveFrom:${cid}`));
      return;
    }
    case 'moveFrom': {
      const from = Number(args[0]);
      const n = warriorsOf(state, from, 'corvid') - 2;
      if (n <= 0) return;
      const adj = botAdjacent(state, 'corvid', from).filter((to) => botCanMove(state, 'corvid', from, to));
      const free = adj.filter((to) => !hasPlot(state, to));
      const dest =
        free.length > 0
          ? rankClearings(state, free, [(to) => warriorsOf(state, to, 'corvid')])[0]
          : rankClearings(state, adj, [], 'low')[0];
      if (dest !== undefined) botMoveWarriors(state, 'corvid', from, dest, n, '');
      return;
    }
    case 'plot': {
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter((id) => isOrdered(state, id, order) && !hasPlot(state, id) && warriorsOf(state, id, 'corvid') > 0),
        [(id) => warriorsOf(state, id, 'corvid')],
      )[0];
      if (cid !== undefined) plotAt(state, p, cid, 'Plot');
      return;
    }
    case 'thicken':
      plotThickens(state, p);
      return;
    case 'score': {
      const n = faceUpPlots(state, 'extortion');
      if (n > 0) scoreVp(state, 'corvid', n, 'Cogwheel Corvids extortion plots');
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

export const corvidBot: BotImpl = { setup, plan, step };
