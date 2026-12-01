// Shared helpers for the Clockwork bots (Law of Rootbotics, "RB").
import { ALL_CARDS, FACTIONS } from '../cards';
import { canInitiateBattle, startBattle } from '../combat';
import { moveWarriors } from '../engine';
import { rngInt, shuffleWithRng } from '../rng';
import {
  addLog,
  areClearingsConnectedByPath,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  gainItemForFaction,
  getAdjacentClearings,
  isFerryMove,
  getClearingSuits,
  openBuildingSlots,
  removeTokenFromClearing,
  takeFerry,
} from '../rules';
import type {
  BotTurnState,
  BuildingType,
  CardSuit,
  ClearingSuit,
  FactionId,
  GameState,
  PlayerState,
  TokenType,
} from '../types';
import { CLOCKWORK_BOT_NAMES } from './meta';

/** Per-bot implementation. Steps are strings "name:arg1:arg2" so a paused turn stays JSON-serialisable. */
export interface BotImpl {
  setup(state: GameState, p: PlayerState, usedCorners: number[]): void;
  /** Fill `t.queue` with the turn's steps (in Law order). */
  plan(state: GameState, p: PlayerState, t: BotTurnState): void;
  step(state: GameState, p: PlayerState, t: BotTurnState, name: string, args: string[]): void;
}

export function botName(f: FactionId): string {
  return CLOCKWORK_BOT_NAMES[f] ?? `${FACTIONS[f].shortName} bot`;
}

export function blog(state: GameState, f: FactionId, text: string): void {
  addLog(state, f, `${botName(f)}: ${text}`);
}

/** Map clearings (excludes the Duchy Burrow, id 0). */
export function mapClearingIds(state: GameState): number[] {
  return Object.values(state.clearings)
    .filter((c) => c.id >= 1)
    .map((c) => c.id);
}

/**
 * RB 2.1 / 12.2.2: priority order. 'high' = marker 1 first, 'low' = marker 12 first.
 * The Pass wins every priority tiebreak in either direction.
 */
export function priorityCompare(state: GameState, a: number, b: number, dir: 'high' | 'low' = 'high'): number {
  if (a === b) return 0;
  if (state.passClearingId === a) return -1;
  if (state.passClearingId === b) return 1;
  const pa = state.clearings[a]?.priority ?? 99;
  const pb = state.clearings[b]?.priority ?? 99;
  return dir === 'high' ? pa - pb : pb - pa;
}

/** Sort clearings best-first: each key returns a number (larger = better); remaining ties by priority. */
export function rankClearings(
  state: GameState,
  ids: number[],
  keys: ((cid: number) => number)[] = [],
  dir: 'high' | 'low' = 'high',
): number[] {
  const scored = ids.map((id) => ({ id, k: keys.map((fn) => fn(id)) }));
  scored.sort((x, y) => {
    for (let i = 0; i < x.k.length; i++) {
      if (x.k[i] !== y.k[i]) return y.k[i]! - x.k[i]!;
    }
    return priorityCompare(state, x.id, y.id, dir);
  });
  return scored.map((s) => s.id);
}

/** RB 2.2: rank players best-first by keys (larger = better), then by setup priority (A first). */
export function rankPlayers(_state: GameState, players: FactionId[], keys: ((f: FactionId) => number)[] = []): FactionId[] {
  const scored = players.map((f) => ({ f, k: keys.map((fn) => fn(f)) }));
  scored.sort((x, y) => {
    for (let i = 0; i < x.k.length; i++) {
      if (x.k[i] !== y.k[i]) return y.k[i]! - x.k[i]!;
    }
    return FACTIONS[x.f].letter.localeCompare(FACTIONS[y.f].letter);
  });
  return scored.map((s) => s.f);
}

export function isBotSeat(state: GameState, f: FactionId): boolean {
  return state.players[f]?.seatKind === 'bot';
}

/**
 * Enemy for bot targeting. In "Fully Cooperative Play" bots don't treat bot pieces as enemy
 * pieces when targeting and don't target each other in battle (collateral removal still happens).
 */
export function isTargetEnemy(state: GameState, bot: FactionId, other: FactionId): boolean {
  if (other === bot || !state.players[other]) return false;
  if (!areEnemies(state, bot, other)) return false;
  if (state.cooperativeBotMode && isBotSeat(state, other)) return false;
  return true;
}

export function targetEnemies(state: GameState, bot: FactionId): FactionId[] {
  return state.factions.filter((f) => isTargetEnemy(state, bot, f));
}

export function enemyPieces(state: GameState, cid: number, bot: FactionId): number {
  return targetEnemies(state, bot).reduce((n, f) => n + countFactionPiecesInClearing(state, cid, f), 0);
}

export function enemyWarriors(state: GameState, cid: number, bot: FactionId): number {
  const c = state.clearings[cid];
  if (!c) return 0;
  return targetEnemies(state, bot).reduce((n, f) => n + countFactionWarriorsInClearing(c, f), 0);
}

export function enemyBuildings(state: GameState, cid: number, bot: FactionId): number {
  const c = state.clearings[cid];
  if (!c) return 0;
  return c.buildings.filter((b) => isTargetEnemy(state, bot, b.owner)).length;
}

export function enemyTokens(state: GameState, cid: number, bot: FactionId): number {
  const c = state.clearings[cid];
  if (!c) return 0;
  return c.tokens.filter((t) => isTargetEnemy(state, bot, t.owner)).length;
}

export function countPiecesOf(state: GameState, cid: number, f: FactionId): number {
  return countFactionPiecesInClearing(state, cid, f);
}

export function buildingsOf(state: GameState, cid: number, f: FactionId): number {
  return state.clearings[cid]?.buildings.filter((b) => b.owner === f).length ?? 0;
}

export function tokensOf(state: GameState, cid: number, f: FactionId): number {
  return state.clearings[cid]?.tokens.filter((t) => t.owner === f).length ?? 0;
}

export function warriorsOf(state: GameState, cid: number, f: FactionId): number {
  return state.clearings[cid]?.warriors[f] ?? 0;
}

/** Bots treat frog order cards (Lilypad deck, not covered by Rootbotics) as bird cards. */
export function cardSuitForBot(cardId: string | null | undefined): CardSuit {
  const s = cardId ? ALL_CARDS[cardId]?.suit : undefined;
  if (!s || s === 'frog') return 'bird';
  return s;
}

/** "Ordered" (RB 2.7): matches the suit of the order card; bird is wild. */
export function isOrdered(state: GameState, cid: number, suit: CardSuit): boolean {
  if (suit === 'bird') return true;
  return getClearingSuits(state, cid).includes(suit as ClearingSuit);
}

export function difficultyOffset(p: PlayerState): number {
  switch (p.botDifficulty) {
    case 'easy':
      return -1;
    case 'challenging':
    case 'nightmare':
      return 1;
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Snares (RB 11.8.2), placement and movement
// ---------------------------------------------------------------------------

function enemySnareIndex(state: GameState, f: FactionId, cid: number): number {
  if (f === 'corvid' || !state.players.corvid || !areEnemies(state, f, 'corvid')) return -1;
  const c = state.clearings[cid];
  if (!c) return -1;
  return c.tokens.findIndex((t) => t.owner === 'corvid' && t.type === 'plot' && t.plotType === 'snare' && t.faceUp);
}

/**
 * RB 11.8.2: if a bot would place in (or move out of) a clearing with a face-up snare,
 * remove the snare but do not perform this part of the action. Returns true if it fired.
 */
export function triggerSnare(state: GameState, f: FactionId, cid: number): boolean {
  const idx = enemySnareIndex(state, f, cid);
  if (idx < 0) return false;
  removeTokenFromClearing(state, cid, idx, null);
  blog(state, f, `removed the Corvid snare in clearing ${cid} instead of acting there (RB 11.8.2).`);
  return true;
}

/** Bot placement legality (keep, scorched earth, governors...; snares are handled by triggerSnare). */
export function botCanPlace(state: GameState, f: FactionId, cid: number): boolean {
  if (cid < 1 || !state.clearings[cid]) return false;
  return canPlaceInClearing(state, f, cid);
}

export function botPlaceWarriors(state: GameState, f: FactionId, cid: number, n: number): number {
  const p = state.players[f]!;
  const c = state.clearings[cid];
  if (!c || n <= 0 || p.warriorsInSupply <= 0) return 0;
  if (triggerSnare(state, f, cid)) return 0;
  const k = Math.min(n, p.warriorsInSupply);
  c.warriors[f] = (c.warriors[f] ?? 0) + k;
  p.warriorsInSupply -= k;
  return k;
}

/** Deterministic piece id (must not depend on module state: games are synced by replaying actions). */
function pieceId(state: GameState, f: FactionId, kind: string, cid: number): string {
  const c = state.clearings[cid];
  const n = c ? c.buildings.length + c.tokens.length : 0;
  return `bot_${f}_${kind}_${cid}_${state.turnNumber}_${state.log.length}_${n}`;
}

export function botPlaceBuilding(state: GameState, f: FactionId, cid: number, type: BuildingType): boolean {
  const c = state.clearings[cid];
  if (!c || openBuildingSlots(c, state) <= 0) return false;
  if (triggerSnare(state, f, cid)) return false;
  c.buildings.push({ id: pieceId(state, f, type, cid), owner: f, type });
  return true;
}

export function botPlaceToken(
  state: GameState,
  f: FactionId,
  cid: number,
  type: TokenType,
  extra: { plotType?: 'bomb' | 'snare' | 'extortion' | 'raid'; faceUp?: boolean } = {},
): boolean {
  const c = state.clearings[cid];
  if (!c) return false;
  if (triggerSnare(state, f, cid)) return false;
  c.tokens.push({ id: pieceId(state, f, type, cid), owner: f, type, ...extra });
  return true;
}

/** RB 12.1.1: a move along a Ferry link (Ferry clearing -> another coastal clearing) that is not also a path. */
export function isFerryLink(state: GameState, _f: FactionId, from: number, to: number): boolean {
  return isFerryMove(state, from, to) && !areClearingsConnectedByPath(state, from, to);
}

/** Bot adjacency: paths (closed paths count as paths, RB 12.2.1) plus Ferry links (RB 12.1.1). */
export function botAdjacent(state: GameState, f: FactionId, cid: number): number[] {
  const adj = new Set(getAdjacentClearings(state, cid, f).filter((id) => id >= 1 && state.clearings[id]));
  for (const id of mapClearingIds(state)) if (isFerryLink(state, f, cid, id)) adj.add(id);
  return [...adj];
}

/** Normal movement legality for bot warriors (rule, closed paths as paths, Ferry). Snares ignored (RB 11.8.2). */
export function botCanMove(state: GameState, f: FactionId, from: number, to: number): boolean {
  if (from === to || to < 1) return false;
  if (isFerryLink(state, f, from, to)) return canMoveBetween(state, f, from, to, { useFerry: true });
  return canMoveBetween(state, f, from, to);
}

/**
 * Bots move the Ferry with them along a Ferry link and score 1 VP instead of drawing (RB 12.1.1).
 * Call before changing the pieces' location; no-op if the Ferry was already taken by the engine.
 */
export function botTakeFerry(state: GameState, f: FactionId, from: number, to: number): void {
  if (isFerryLink(state, f, from, to)) takeFerry(state, f, from, to, true);
}

/** Move bot warriors via the engine's moveWarriors (Ferry + Outrage). Returns warriors moved. */
export function botMoveWarriors(state: GameState, f: FactionId, from: number, to: number, count: number, reason: string): number {
  const fromC = state.clearings[from];
  if (!fromC || count <= 0) return 0;
  const k = Math.min(count, fromC.warriors[f] ?? 0);
  if (k <= 0) return 0;
  if (triggerSnare(state, f, from)) return 0;
  const ferry = isFerryLink(state, f, from, to);
  moveWarriors(state, f, from, to, k, { useFerry: ferry, reason: botName(f) + (reason ? ` ${reason}` : '') });
  // If the engine's moveWarriors did not resolve the Ferry for this bot move, do it here.
  if (ferry && state.ferryClearingId === from) botTakeFerry(state, f, from, to);
  return k;
}

// ---------------------------------------------------------------------------
// Cards, crafting, battle
// ---------------------------------------------------------------------------

/** Draw the top card of the deck, shuffling the discard pile into a new deck when empty (RB 2.7). */
export function drawTopCard(state: GameState): string | null {
  if (state.deck.length === 0) {
    const pool = [...state.discardPile, ...state.pondPile];
    state.discardPile = [];
    state.pondPile = [];
    if (pool.length === 0) return null;
    const [shuffled, next] = shuffleWithRng(pool, state.rngState);
    state.deck = shuffled;
    state.rngState = next;
  }
  return state.deck.shift() ?? null;
}

/** RB 1.1: craft the item on `cardId` if it shows an available item (no crafting pieces; 1 VP). */
export function botCraft(state: GameState, f: FactionId, cardId: string | null): boolean {
  const card = cardId ? ALL_CARDS[cardId] : undefined;
  if (!card || card.kind !== 'item' || !card.craftItem) return false;
  if ((state.itemSupply[card.craftItem] ?? 0) <= 0) return false;
  state.itemSupply[card.craftItem] -= 1;
  blog(state, f, `crafted ${card.craftItem} from ${card.name}.`);
  gainItemForFaction(state, f, card.craftItem, 1);
  return true;
}

export function battleTargets(state: GameState, f: FactionId, cid: number): FactionId[] {
  return targetEnemies(state, f).filter((e) => canInitiateBattle(state, f, e, cid));
}

export function botBattle(
  state: GameState,
  f: FactionId,
  cid: number,
  defender: FactionId | null | undefined,
  opts?: { attackerExtraHits?: number },
): boolean {
  if (!defender || !canInitiateBattle(state, f, defender, cid)) return false;
  blog(state, f, `battles ${FACTIONS[defender].shortName} in clearing ${cid}.`);
  startBattle(state, cid, f, defender, opts);
  return true;
}

export function randomPick<T>(state: GameState, items: T[]): T | undefined {
  if (items.length === 0) return undefined;
  const [idx, next] = rngInt(state.rngState, items.length);
  state.rngState = next;
  return items[idx];
}

/**
 * Bot starting corner (RB 5.3.2 / 8.3.2 / 10.3.3): a random unused corner, preferring one
 * diagonally opposite an already-used starting corner.
 */
export function pickBotCorner(state: GameState, usedCornersIn: number[], f: FactionId, randomAny = false): number {
  // Starting corners already taken: the setup driver's list plus every set-up faction's homeland.
  const used = [
    ...new Set([...usedCornersIn, ...state.factions.filter((x) => x !== f).flatMap((x) => state.players[x]?.homelandClearings ?? [])]),
  ];
  const usedCorners = used;
  const corners = mapClearingIds(state).filter((id) => state.clearings[id]!.isCorner);
  const free = corners.filter((id) => !usedCorners.includes(id) && botCanPlace(state, f, id));
  let pool = free;
  if (!randomAny) {
    const opposite = free.filter((id) => usedCorners.some((u) => state.clearings[u]?.oppositeCornerId === id));
    if (opposite.length > 0) pool = opposite;
  }
  if (pool.length === 0) {
    pool = mapClearingIds(state).filter((id) => !usedCorners.includes(id) && botCanPlace(state, f, id));
  }
  const picked = randomPick(state, pool.sort((a, b) => a - b)) ?? corners[0] ?? 1;
  usedCornersIn.push(picked);
  return picked;
}

export function pushFront(t: BotTurnState, ...steps: string[]): void {
  t.queue.unshift(...steps);
}

/** Drop queued steps up to (not including) `marker` (e.g. skip the rest of Daylight). */
export function skipTo(t: BotTurnState, marker: string): void {
  const idx = t.queue.indexOf(marker);
  if (idx > 0) t.queue.splice(0, idx);
}
