// RB 7: Vagabot (Clockwork 1 & 2 characters). Items are identical; all actions exhaust items.
import { ALL_CARDS, ALL_QUESTS, FACTIONS } from '../cards';
import { canInitiateBattle, startBattle } from '../combat';
import {
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  discardCard,
  drawCards,
  getClearingSuits,
  openBuildingSlots,
  removeAllEnemyPiecesInClearing,
  scoreVp,
} from '../rules';
import type { BotTurnState, ClearingSuit, FactionId, GameState, ItemType, PlayerState, VagabondItem } from '../types';
import {
  blog,
  botAdjacent,
  botCanMove,
  botCraft,
  cardSuitForBot,
  difficultyOffset,
  drawTopCard,
  isBotSeat,
  botTakeFerry,
  isTargetEnemy,
  pushFront,
  randomPick,
  rankClearings,
  rankPlayers,
  skipTo,
  targetEnemies,
  triggerSnare,
  type BotImpl,
} from './common';

const SEQUENCES: Record<'bird' | 'fox' | 'rabbit' | 'mouse', string[]> = {
  bird: ['explore', 'quest', 'aid', 'battle'],
  fox: ['explore', 'battle', 'special'],
  rabbit: ['battle', 'repair', 'special'],
  mouse: ['quest', 'aid', 'battle', 'repair'],
};

// ---------------------------------------------------------------------------
// Items & Battle Track (7.2.3 - 7.2.5)
// ---------------------------------------------------------------------------

/** Keep the Battle Track in sync: 1/2/3 items while at least 6/9/12 undamaged (exhausted ones first). */
export function syncVagabotTrack(p: PlayerState): void {
  p.bot ??= {};
  const byId = new Map(p.vagabondItems.map((it) => [it.id, it]));
  const track = (p.bot.trackItemIds ?? []).filter((id) => byId.get(id) && !byId.get(id)!.damaged);
  const u = p.vagabondItems.filter((it) => !it.damaged).length;
  const need = u >= 12 ? 3 : u >= 9 ? 2 : u >= 6 ? 1 : 0;
  while (track.length > need) track.pop();
  if (track.length < need) {
    const cands = p.vagabondItems
      .filter((it) => !it.damaged && !track.includes(it.id))
      .sort((a, b) => Number(b.exhausted) - Number(a.exhausted));
    while (track.length < need && cands.length > 0) track.push(cands.shift()!.id);
  }
  p.bot.trackItemIds = track;
}

function satchel(p: PlayerState): VagabondItem[] {
  const track = new Set(p.bot?.trackItemIds ?? []);
  return p.vagabondItems.filter((it) => !track.has(it.id));
}

function readyItems(p: PlayerState): VagabondItem[] {
  return satchel(p).filter((it) => !it.damaged && !it.exhausted);
}

function exhaust(p: PlayerState, n: number): boolean {
  syncVagabotTrack(p);
  const ready = readyItems(p);
  if (ready.length < n) return false;
  for (let i = 0; i < n; i++) ready[i]!.exhausted = true;
  return true;
}

function gainItem(state: GameState, p: PlayerState, type: ItemType, origin: VagabondItem['origin']): void {
  p.vagabondItems.push({
    id: `${p.faction}_bot_${type}_${state.turnNumber}_${state.log.length}_${p.vagabondItems.length}`,
    type,
    exhausted: false,
    damaged: false,
    origin,
  });
  syncVagabotTrack(p);
}

function repairOne(p: PlayerState): boolean {
  const damaged = p.vagabondItems.filter((it) => it.damaged);
  const it = damaged.find((x) => !x.exhausted) ?? damaged[0];
  if (!it) return false;
  it.damaged = false; // stays on its current side (7.5.5)
  syncVagabotTrack(p);
  return true;
}

// ---------------------------------------------------------------------------
// Location & movement (7.2.2 Nimble, 7.5 "nearest")
// ---------------------------------------------------------------------------

function currentClearing(p: PlayerState): number | null {
  return /^\d+$/.test(p.vagabondClearingOrForest) ? Number(p.vagabondClearingOrForest) : null;
}

function enterable(state: GameState, cid: number): boolean {
  const c = state.clearings[cid];
  return Boolean(c && cid >= 1 && !c.tokens.some((t) => t.type === 'scorched_earth'));
}

function neighbours(state: GameState, f: FactionId, from: number): number[] {
  return botAdjacent(state, f, from).filter((to) => botCanMove(state, f, from, to));
}

/** Shortest path (fewest moves) to the best target clearing; ties by `keys` then priority. */
function planPath(
  state: GameState,
  p: PlayerState,
  isTarget: (cid: number) => boolean,
  keys: ((cid: number) => number)[] = [],
): { target: number; path: number[] } | null {
  const f = p.faction;
  const start = currentClearing(p);
  if (start !== null && isTarget(start)) return { target: start, path: [] };
  const prev = new Map<number, number | null>();
  const dist = new Map<number, number>();
  let frontier: number[] = [];
  if (start === null) {
    const forest = state.forests[p.vagabondClearingOrForest];
    for (const cid of forest?.adjacentClearings ?? []) {
      if (enterable(state, cid) && !dist.has(cid)) {
        dist.set(cid, 1);
        prev.set(cid, null);
        frontier.push(cid);
      }
    }
  } else {
    dist.set(start, 0);
    prev.set(start, null);
    frontier = [start];
  }
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const cid of frontier) {
      for (const to of neighbours(state, f, cid)) {
        if (dist.has(to)) continue;
        dist.set(to, dist.get(cid)! + 1);
        prev.set(to, cid);
        next.push(to);
      }
    }
    frontier = next;
  }
  const targets = [...dist.keys()].filter((cid) => cid !== start && isTarget(cid));
  if (targets.length === 0) return null;
  const minD = Math.min(...targets.map((cid) => dist.get(cid)!));
  const target = rankClearings(state, targets.filter((cid) => dist.get(cid) === minD), keys)[0]!;
  const path: number[] = [];
  let cur: number | null | undefined = target;
  while (cur !== null && cur !== undefined && cur !== start) {
    path.unshift(cur);
    cur = prev.get(cur);
  }
  return { target, path };
}

/** Walk the path exhausting one item per move. Returns true if the pawn reached the end. */
function walk(state: GameState, p: PlayerState, path: number[]): boolean {
  const f = p.faction;
  for (const to of path) {
    const from = currentClearing(p);
    if (from !== null && triggerSnare(state, f, from)) return false;
    if (!exhaust(p, 1)) return false;
    if (from !== null) botTakeFerry(state, f, from, to);
    p.vagabondClearingOrForest = String(to);
  }
  if (path.length > 0) blog(state, f, `moved to clearing ${currentClearing(p)}.`);
  return true;
}

function travel(state: GameState, p: PlayerState, isTarget: (cid: number) => boolean, keys: ((cid: number) => number)[] = []): number | null {
  const plan = planPath(state, p, isTarget, keys);
  if (!plan) return null;
  return walk(state, p, plan.path) ? plan.target : null;
}

function slipToForest(state: GameState, p: PlayerState): void {
  const cid = currentClearing(p);
  const forests =
    cid !== null
      ? Object.values(state.forests).filter((fr) => fr.adjacentClearings.includes(cid)).map((fr) => fr.id)
      : [...(state.forests[p.vagabondClearingOrForest]?.adjacentForests ?? [])];
  const dest = randomPick(state, forests.sort());
  if (!dest) return;
  if (cid !== null && triggerSnare(state, p.faction, cid)) return;
  p.vagabondClearingOrForest = dest;
  blog(state, p.faction, `slipped into forest ${dest}.`);
}

// ---------------------------------------------------------------------------
// Actions (7.5.1 - 7.5.6)
// ---------------------------------------------------------------------------

function explore(state: GameState, p: PlayerState): void {
  const cid = travel(state, p, (id) => state.clearings[id]!.ruinItems.length > 0);
  if (cid === null || !exhaust(p, 1)) return;
  const c = state.clearings[cid]!;
  const item = randomPick(state, [...c.ruinItems]);
  if (!item) return;
  c.ruinItems.splice(c.ruinItems.indexOf(item), 1);
  gainItem(state, p, item, 'R');
  blog(state, p.faction, `explored the ruin in clearing ${cid} (${item}).${c.ruinItems.length === 0 ? ' The ruin is removed.' : ''}`);
}

function drawQuest(state: GameState, p: PlayerState): void {
  p.bot ??= {};
  p.bot.quest = state.questDeck.shift() ?? null;
}

function quest(state: GameState, p: PlayerState): void {
  if (!p.bot?.quest) drawQuest(state, p);
  const q = p.bot?.quest ? ALL_QUESTS[p.bot.quest] : undefined;
  if (!q) return;
  const cid = travel(state, p, (id) => getClearingSuits(state, id).includes(q.suit as ClearingSuit));
  if (cid === null || !exhaust(p, 2)) return;
  p.completedQuests.push(q.id);
  scoreVp(state, p.faction, 1, `Vagabot quest ${q.name}`);
  drawQuest(state, p);
}

function aid(state: GameState, p: PlayerState): void {
  const cid = currentClearing(p);
  if (cid === null) return;
  const cands = state.factions.filter(
    (f) => f !== p.faction && countFactionPiecesInClearing(state, cid, f) > 0 && state.players[f]!.craftedItems.length > 0,
  );
  const target = rankPlayers(state, cands, [(f) => -state.players[f]!.vp])[0];
  if (!target) return;
  syncVagabotTrack(p);
  const tp = state.players[target]!;
  const n = Math.min(readyItems(p).length, tp.craftedItems.length);
  if (n < 1 || !exhaust(p, n)) return;
  const taken = tp.craftedItems.splice(0, n);
  for (const it of taken) gainItem(state, p, it, 'crafted');
  blog(state, p.faction, `aided ${FACTIONS[target].shortName}, taking ${taken.join(', ')}.`);
  scoreVp(state, p.faction, n, 'Vagabot Aid');
  if (isBotSeat(state, target)) scoreVp(state, target, 1, 'Aided by the Vagabot (Poor Manual Dexterity)');
  else drawCards(state, target, n);
}

function battle(state: GameState, p: PlayerState, t: BotTurnState): void {
  const f = p.faction;
  const order = rankPlayers(state, targetEnemies(state, f), [(e) => state.players[e]!.vp]);
  for (const e of order) {
    const hasPieces = (id: number): boolean => countFactionPiecesInClearing(state, id, e) > 0;
    const plan = planPath(state, p, hasPieces, [
      (id) =>
        state.clearings[id]!.buildings.filter((b) => b.owner === e).length +
        state.clearings[id]!.tokens.filter((tk) => tk.owner === e).length,
      (id) => -countFactionWarriorsInClearing(state.clearings[id]!, e),
    ]);
    if (!plan) continue;
    if (!walk(state, p, plan.path)) return;
    const cid = plan.target;
    if (!canInitiateBattle(state, f, e, cid) || !exhaust(p, 1)) return;
    blog(state, f, `battles ${FACTIONS[e].shortName} in clearing ${cid}.`);
    startBattle(state, cid, f, e);
    pushFront(t, `battleAgain:${e}:${cid}`);
    return;
  }
}

function battleAgain(state: GameState, p: PlayerState, t: BotTurnState, e: FactionId, cid: number): void {
  if (currentClearing(p) !== cid || countFactionPiecesInClearing(state, cid, e) <= 0) return;
  if (!canInitiateBattle(state, p.faction, e, cid) || !exhaust(p, 2)) return;
  blog(state, p.faction, `battles ${FACTIONS[e].shortName} again in clearing ${cid}.`);
  startBattle(state, cid, p.faction, e);
  pushFront(t, `battleAgain:${e}:${cid}`);
}

function repair(p: PlayerState): void {
  if (!p.vagabondItems.some((it) => it.damaged)) return;
  if (!exhaust(p, 1)) return;
  repairOne(p);
}

function special(state: GameState, p: PlayerState): void {
  const f = p.faction;
  const cid = currentClearing(p);
  switch (p.vagabondCharacter) {
    case 'thief': {
      // 7.7.1: random card from the enemy here with the most VP (tie: most pieces here)
      if (cid === null) return;
      const cands = targetEnemies(state, f).filter(
        (e) => !isBotSeat(state, e) && countFactionPiecesInClearing(state, cid, e) > 0 && state.players[e]!.hand.length > 0,
      );
      const target = rankPlayers(state, cands, [(e) => state.players[e]!.vp, (e) => countFactionPiecesInClearing(state, cid, e)])[0];
      if (!target || !exhaust(p, 1)) return;
      const hand = state.players[target]!.hand;
      const card = randomPick(state, [...hand])!;
      hand.splice(hand.indexOf(card), 1);
      discardCard(state, card); // bots cannot hold cards (2.8.1)
      blog(state, f, `Thief: took a random card from ${FACTIONS[target].shortName} (discarded).`);
      return;
    }
    case 'tinker': {
      // 7.7.2: topmost discard-pile card with an available item -> craft it (1 VP)
      const id = [...state.discardPile].reverse().find((cardId) => {
        const card = ALL_CARDS[cardId];
        return card?.kind === 'item' && card.craftItem && state.itemSupply[card.craftItem] > 0;
      });
      if (!id || !exhaust(p, 1)) return;
      const item = ALL_CARDS[id]!.craftItem!;
      state.itemSupply[item] -= 1;
      gainItem(state, p, item, 'crafted');
      blog(state, f, `Tinker: crafted ${item} from ${ALL_CARDS[id]!.name} in the discard pile.`);
      scoreVp(state, f, 1, `crafted ${item}`);
      return;
    }
    case 'ranger': {
      if (p.vagabondItems.filter((it) => it.damaged).length < 3 || !exhaust(p, 1)) return;
      slipToForest(state, p);
      return;
    }
    case 'vagrant': {
      // 7.7.4: choose attacker then defender by setup priority
      if (cid === null) return;
      const others = rankPlayers(state, state.factions.filter((x) => x !== f));
      for (const a of others) {
        const d = others.find(
          (x) => x !== a && canInitiateBattle(state, a, x, cid) && !(state.cooperativeBotMode && isBotSeat(state, x)),
        );
        if (!d) continue;
        if (!exhaust(p, 1)) return;
        blog(state, f, `Vagrant: ${FACTIONS[a].shortName} battles ${FACTIONS[d].shortName} in clearing ${cid}.`);
        startBattle(state, cid, a, d);
        return;
      }
      return;
    }
    case 'scoundrel': {
      // 7.7.5: 3+ enemy pieces incl. a building or token -> remove all, cover a building slot with an item, +1 VP
      if (cid === null) return;
      const c = state.clearings[cid]!;
      const enemies = state.factions.filter((e) => isTargetEnemy(state, f, e));
      const pieces = enemies.reduce((n, e) => n + countFactionPiecesInClearing(state, cid, e), 0);
      const bt = c.buildings.some((b) => enemies.includes(b.owner)) || c.tokens.some((tk) => enemies.includes(tk.owner));
      if (pieces < 3 || !bt || !exhaust(p, 1)) return;
      removeAllEnemyPiecesInClearing(state, cid, f);
      const items = satchel(p);
      const item = items.find((it) => it.damaged) ?? items.find((it) => it.exhausted) ?? items[0];
      if (item) p.vagabondItems.splice(p.vagabondItems.indexOf(item), 1);
      if (openBuildingSlots(c, state) > 0) c.slots = Math.max(0, c.slots - 1);
      syncVagabotTrack(p);
      blog(state, f, `Scoundrel: removed all enemy pieces in clearing ${cid} and covered a building slot.`);
      scoreVp(state, f, 1, 'Scoundrel');
      return;
    }
    default:
      // Arbiter (7.7.6) has no Daylight action.
      return;
  }
}

// ---------------------------------------------------------------------------

function setup(state: GameState, p: PlayerState, _usedCorners: number[]): void {
  p.bot ??= {};
  p.relationships = {};
  // 7.3.2 forest adjacent to the most clearings (random among ties)
  const forests = Object.values(state.forests);
  const most = Math.max(0, ...forests.map((fr) => fr.adjacentClearings.length));
  const pick = randomPick(
    state,
    forests.filter((fr) => fr.adjacentClearings.length === most).map((fr) => fr.id).sort(),
  );
  if (pick) p.vagabondClearingOrForest = pick;
  // 7.3.3 one quest only the bot can complete
  drawQuest(state, p);
  // 7.3.5 four starting items (Tinker: three); all items are identical for the Vagabot
  const types: ItemType[] = ['boot', 'sword', 'tea', 'torch'];
  const n = p.vagabondCharacter === 'tinker' ? 3 : 4;
  p.vagabondItems = types.slice(0, n).map((type, i) => ({
    id: `${p.faction}_bot_start_${type}_${i}`,
    type,
    exhausted: false,
    damaged: false,
    origin: 'S',
  }));
  p.bot.trackItemIds = [];
}

function plan(_state: GameState, _p: PlayerState, t: BotTurnState): void {
  t.queue.push('@phase:birdsong', 'order', 'craft', 'slip', '@phase:daylight', 'daylight', '@phase:evening', 'refresh', 'repairAll', 'discard');
}

function step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void {
  syncVagabotTrack(p);
  switch (name) {
    case 'order':
      t.order = drawTopCard(state);
      if (t.order) blog(state, p.faction, `order card: ${t.order}.`);
      return;
    case 'craft':
      botCraft(state, p.faction, t.order);
      syncVagabotTrack(p);
      return;
    case 'slip':
      // 7.4.3: two or fewer undamaged items -> slip into a random adjacent forest and skip Daylight
      if (p.vagabondItems.filter((it) => !it.damaged).length <= 2) {
        slipToForest(state, p);
        skipTo(t, '@phase:evening');
      }
      return;
    case 'daylight': {
      const suit = cardSuitForBot(t.order) as 'bird' | 'fox' | 'rabbit' | 'mouse';
      pushFront(t, ...(SEQUENCES[suit] ?? SEQUENCES.bird).map((a) => `act:${a}`));
      return;
    }
    case 'act': {
      if (readyItems(p).length === 0) {
        skipTo(t, '@phase:evening');
        return;
      }
      switch (args[0]) {
        case 'explore':
          explore(state, p);
          return;
        case 'quest':
          quest(state, p);
          return;
        case 'aid':
          aid(state, p);
          return;
        case 'battle':
          battle(state, p, t);
          return;
        case 'repair':
          repair(p);
          return;
        case 'special':
          special(state, p);
          return;
        default:
          return;
      }
    }
    case 'battleAgain':
      battleAgain(state, p, t, args[0] as FactionId, Number(args[1]));
      return;
    case 'refresh': {
      // 7.6.1: refresh 4 (any damaged item) or 6 undamaged items
      const n = Math.max(0, (p.vagabondItems.some((it) => it.damaged) ? 4 : 6) + difficultyOffset(p));
      satchel(p)
        .filter((it) => !it.damaged && it.exhausted)
        .slice(0, n)
        .forEach((it) => (it.exhausted = false));
      return;
    }
    case 'repairAll': {
      // 7.6.2: in a forest repair everything, otherwise one item (unexhausted first)
      if (currentClearing(p) === null) {
        for (const it of p.vagabondItems) it.damaged = false;
        syncVagabotTrack(p);
      } else repairOne(p);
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

export const vagabotBot: BotImpl = { setup, plan, step };

/** Map ids the Vagabot could stand in (exported for tests). */
export function vagabotLocation(p: PlayerState): number | null {
  return currentClearing(p);
}
