// RB 9: Riverfolk Robots. The Market (9.2.1) is the bot's PlayerState.hand, left (index 0) to right;
// it is public and is what buyers take from with the Hand Card service.
import { FACTIONS } from '../cards';
import {
  addLog,
  discardCard,
  getClearingBaseSuit,
  hasFactionPieceInClearing,
  scoreVp,
} from '../rules';
import type { Action, BaseSuit, BotTurnState, FactionId, GameState, PlayerState } from '../types';
import { riverfolkServicesWindowOpen } from '../factions/riverfolk';
import {
  battleTargets,
  blog,
  botBattle,
  botCanPlace,
  botCraft,
  botPlaceToken,
  botPlaceWarriors,
  cardSuitForBot,
  difficultyOffset,
  drawTopCard,
  enemyPieces,
  isOrdered,
  mapClearingIds,
  pushFront,
  rankClearings,
  rankPlayers,
  type BotImpl,
} from './common';

function hasTradePost(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.tokens.some((t) => t.type.startsWith('tradepost_')) ?? false;
}

function tradePostsLeft(p: PlayerState, suit: BaseSuit): number {
  return p.tradePostsBuilt[suit].filter((b) => !b).length;
}

function paymentsBy(p: PlayerState, f: FactionId): number {
  return p.payments.filter((x) => x === f).length;
}

/** Owner with the most warriors in Payments (ties: setup priority, RB 2.2). */
function topPayer(state: GameState, p: PlayerState): FactionId | undefined {
  const owners = [...new Set(p.payments)];
  return rankPlayers(state, owners, [(f) => paymentsBy(p, f)])[0];
}

function setup(state: GameState, p: PlayerState, _usedCorners: number[]): void {
  // 9.3.2 one warrior in each river clearing
  for (const cid of mapClearingIds(state)) {
    if (state.clearings[cid]!.isRiver && p.warriorsInSupply > 0 && botCanPlace(state, 'riverfolk', cid)) {
      state.clearings[cid]!.warriors.riverfolk = (state.clearings[cid]!.warriors.riverfolk ?? 0) + 1;
      p.warriorsInSupply -= 1;
    }
  }
  // 9.3.3 trade posts on the board; 9.3.4 one warrior in Payments; 9.3.5 Market of five cards
  p.tradePostsBuilt = { fox: [false, false, false], rabbit: [false, false, false], mouse: [false, false, false] };
  p.funds = [];
  p.committed = [];
  p.payments = [];
  if (p.warriorsInSupply > 0) {
    p.payments.push('riverfolk');
    p.warriorsInSupply -= 1;
  }
  p.hand = [];
  for (let i = 0; i < 5; i++) {
    const id = drawTopCard(state);
    if (id) p.hand.push(id);
  }
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push(
    '@phase:birdsong',
    'stock',
    'craft',
    'setOrder',
    '@phase:daylight',
    'buildGarrison',
    'recruit',
    'organize',
    'battle',
    '@phase:evening',
    'score',
    'racketeering',
    'discardMarket',
  );
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  const order = cardSuitForBot(t.order);
  switch (name) {
    case 'stock': {
      const added: string[] = [];
      while (p.hand.length < 5) {
        const id = drawTopCard(state);
        if (!id) break;
        p.hand.push(id);
        added.push(id);
      }
      t.data.added = added;
      return;
    }
    case 'craft': {
      for (const id of (t.data.added as string[] | undefined) ?? []) {
        if (botCraft(state, 'riverfolk', id)) {
          p.hand.splice(p.hand.indexOf(id), 1);
          discardCard(state, id);
          return;
        }
      }
      return;
    }
    case 'setOrder':
      t.order = p.hand[p.hand.length - 1] ?? null;
      blog(state, 'riverfolk', `order is ${cardSuitForBot(t.order)} (rightmost Market card).`);
      return;
    case 'buildGarrison': {
      // 9.5.1 trade post + one warrior in an ordered clearing without a trade post
      const payer = topPayer(state, p);
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter(
          (id) =>
            isOrdered(state, id, order) &&
            !hasTradePost(state, id) &&
            botCanPlace(state, 'riverfolk', id) &&
            tradePostsLeft(p, getClearingBaseSuit(state, id)) > 0,
        ),
        [(id) => (payer && hasFactionPieceInClearing(state, payer, id) ? 1 : 0)],
      )[0];
      if (cid === undefined) return;
      const suit = getClearingBaseSuit(state, cid);
      if (!botPlaceToken(state, 'riverfolk', cid, `tradepost_${suit}`)) return;
      const slot = p.tradePostsBuilt[suit].indexOf(false);
      if (slot >= 0) p.tradePostsBuilt[suit][slot] = true;
      botPlaceWarriors(state, 'riverfolk', cid, 1);
      blog(state, 'riverfolk', `Build and Garrison in clearing ${cid}.`);
      return;
    }
    case 'recruit': {
      const cids = rankClearings(
        state,
        mapClearingIds(state).filter((id) =>
          order === 'bird' ? state.clearings[id]!.isRiver : isOrdered(state, id, order),
        ),
      );
      for (const cid of cids) {
        if (p.warriorsInSupply <= 0) break;
        if (botCanPlace(state, 'riverfolk', cid)) botPlaceWarriors(state, 'riverfolk', cid, 1);
      }
      return;
    }
    case 'organize': {
      // 9.2.4 / 9.5.3 Protectionism
      t.data.shield = p.payments.length === 0;
      t.data.sword = p.warriorsInSupply === 0;
      if (!t.data.shield && !t.data.sword) return;
      blog(state, 'riverfolk', `Protectionism: ${t.data.shield ? 'shield' : ''}${t.data.shield && t.data.sword ? ' + ' : ''}${t.data.sword ? 'sword' : ''}.`);
      scoreVp(state, 'riverfolk', 1, 'Riverfolk Robots Organize');
      const cid = rankClearings(
        state,
        mapClearingIds(state).filter((id) => hasFactionPieceInClearing(state, 'riverfolk', id) && botCanPlace(state, 'riverfolk', id)),
        [(id) => enemyPieces(state, id, 'riverfolk')],
      )[0];
      if (cid !== undefined) botPlaceWarriors(state, 'riverfolk', cid, Math.max(0, 2 + difficultyOffset(p)));
      return;
    }
    case 'battle': {
      // 9.5.4: shield -> battle in each clearing (then Evening); else sword -> each ordered clearing
      const all = mapClearingIds(state);
      const cids = t.data.shield ? all : t.data.sword ? all.filter((id) => isOrdered(state, id, order)) : [];
      pushFront(t, ...rankClearings(state, cids).map((cid) => `battleAt:${cid}`));
      return;
    }
    case 'battleAt': {
      const cid = Number(args[0]);
      const def = rankPlayers(state, battleTargets(state, 'riverfolk', cid), [(f) => -paymentsBy(p, f)])[0];
      botBattle(state, 'riverfolk', cid, def);
      return;
    }
    case 'score': {
      // 9.6.1 score the top payer's warriors in Payments and return them
      const payer = topPayer(state, p);
      if (!payer) return;
      const n = paymentsBy(p, payer);
      p.payments = p.payments.filter((x) => x !== payer);
      state.players[payer]!.warriorsInSupply += n;
      scoreVp(state, 'riverfolk', n, `Payments from ${FACTIONS[payer].shortName}`);
      return;
    }
    case 'racketeering': {
      if (!t.data.shield && !t.data.sword) return;
      for (const cid of mapClearingIds(state)) {
        const c = state.clearings[cid]!;
        const w = c.warriors.riverfolk ?? 0;
        if (w > 2) {
          c.warriors.riverfolk = 2;
          for (let i = 0; i < w - 2; i++) p.payments.push('riverfolk');
        }
      }
      blog(state, 'riverfolk', 'Racketeering: moved warriors into Payments.');
      return;
    }
    case 'discardMarket': {
      const times = t.data.shield ? 2 : 1;
      for (let i = 0; i < times; i++) {
        const id = p.hand.shift();
        if (id) discardCard(state, id);
      }
      t.order = null;
      return;
    }
    default:
      return;
  }
}

export const riverfolkBot: BotImpl = { setup, plan, step };

// ---------------------------------------------------------------------------
// 9.2.3 Services bought by other players from the Riverfolk Robots
// ---------------------------------------------------------------------------

/** Cost by the buyer's VP: 2 (0-9), 3 (10-19), 4 (20+). */
export function riverfolkBotServiceCost(state: GameState, buyer: FactionId): number {
  const vp = state.players[buyer]?.vp ?? 0;
  return vp >= 20 ? 4 : vp >= 10 ? 3 : 2;
}

function ownsNoWarriors(f: FactionId): boolean {
  return f === 'vagabond' || f === 'vagabond2';
}

function servicesLimit(state: GameState, buyer: FactionId): number {
  return (
    1 +
    mapClearingIds(state).filter((cid) => hasTradePost(state, cid) && hasFactionPieceInClearing(state, buyer, cid)).length
  );
}

export type RiverfolkBotService = 'handCard' | 'riverboats' | 'mercenaries';

/** Why `buyer` cannot buy `service` from the Riverfolk Robots right now (null = can buy). */
export function riverfolkBotServiceBlocker(state: GameState, buyer: FactionId, service: RiverfolkBotService): string | null {
  const rf = state.players.riverfolk;
  const p = state.players[buyer];
  if (!rf || rf.seatKind !== 'bot' || !p) return 'The Riverfolk Robots are not in play.';
  if (buyer === 'riverfolk' || p.seatKind === 'bot') return 'Bots do not buy services here.';
  if (!riverfolkServicesWindowOpen(state, buyer)) {
    return 'Services are bought only at the start of your Birdsong, before any other Birdsong action (RB 9.2.3).';
  }
  if (p.activatedDominance || p.coalitionWith) {
    return 'The Riverfolk Robots will not sell to a player with a dominance victory condition (RB 9.2.3).';
  }
  if (p.servicesBoughtThisTurn >= servicesLimit(state, buyer)) {
    return 'Service limit reached: one plus one per clearing with your pieces and a trade post (RB 9.2.3).';
  }
  const cost = riverfolkBotServiceCost(state, buyer);
  if (ownsNoWarriors(buyer)) {
    if (service === 'mercenaries') return 'The Vagabond cannot buy Mercenaries (11.2.7.III).';
    if (rf.warriorsInSupply < cost) return `The Riverfolk Robots need ${cost} warriors in supply to place as your payment (RB 9.2.3).`;
  } else if (p.warriorsInSupply < cost) {
    return `Need ${cost} warriors in your supply to pay (RB 9.2.3).`;
  }
  if (service === 'handCard' && rf.hand.length === 0) return 'The Market is empty.';
  if (service === 'riverboats' && p.hasRiverboatsThisTurn) return 'Riverboats already bought this turn.';
  if (service === 'mercenaries' && p.hasMercenariesThisTurn) return 'Mercenaries already bought this turn.';
  return null;
}

/** Can `buyer` buy any service from the Riverfolk bot right now (used for the Birdsong window)? */
export function canBuyRiverfolkBotService(state: GameState, buyer: FactionId): boolean {
  return (['handCard', 'riverboats', 'mercenaries'] as const).some((s) => riverfolkBotServiceBlocker(state, buyer, s) === null);
}

export function buyRiverfolkBotService(state: GameState, action: Extract<Action, { type: 'riverfolkBuyService' }>): void {
  const rf = state.players.riverfolk!;
  const buyer = action.faction;
  const p = state.players[buyer]!;
  const blocker = riverfolkBotServiceBlocker(state, buyer, action.service);
  if (blocker) throw new Error(blocker);
  if (action.service === 'handCard' && (!action.cardId || !rf.hand.includes(action.cardId))) {
    throw new Error('Choose a card from the Riverfolk Market (RB 9.2.3.I).');
  }
  const cost = riverfolkBotServiceCost(state, buyer);
  if (ownsNoWarriors(buyer)) {
    // "If their faction owns no warriors, the Riverfolk place an equal number of Riverfolk warriors instead."
    for (let i = 0; i < cost; i++) rf.payments.push('riverfolk');
    rf.warriorsInSupply -= cost;
  } else {
    for (let i = 0; i < cost; i++) rf.payments.push(buyer);
    p.warriorsInSupply -= cost;
  }
  if (action.service === 'handCard') {
    rf.hand.splice(rf.hand.indexOf(action.cardId!), 1);
    p.hand.push(action.cardId!);
  } else if (action.service === 'riverboats') {
    p.hasRiverboatsThisTurn = true;
  } else {
    p.hasMercenariesThisTurn = true;
  }
  p.servicesBoughtThisTurn += 1;
  addLog(state, buyer, `Bought ${action.service} from the Riverfolk Robots for ${cost} warrior(s) (RB 9.2.3).`);
}

