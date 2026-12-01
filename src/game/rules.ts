import {
  ALL_CARDS,
  DUCHY_MINISTERS,
  EYRIE_LEADERS,
  FACTIONS,
} from './cards';
import { effectiveMapLinks } from './maps';
import { rngInt, shuffleWithRng } from './rng';
import { DUCHY_BOT_MINISTERS } from './bots/meta';
import { controlledHirelingRulePresence, controlsHireling, uncontrolledHirelingRulePresence } from './hirelingPieces';
import { hasRavenSentriesNimble, hirelingBuildingCountIn } from './hirelingPieces';
// Function-only use (import cycle with hirelings.ts is safe: nothing runs at module load).
import { removeEnemyHirelingPiecesInClearing } from './hirelings';
import type {
  BaseSuit,
  BuildingType,
  CardSuit,
  ClearingState,
  ClearingSuit,
  CraftableItemType,
  DecreeColumn,
  FactionId,
  GameState,
  ItemType,
  PlayerState,
  TimelinePoint,
  TokenType,
} from './types';

export function addLog(state: GameState, faction: FactionId, text: string): void {
  state.log.push({
    id: state.log.length + 1,
    turn: state.turnNumber,
    faction,
    phase: state.turnPhase,
    text,
  });
}

export function recordTimeline(state: GameState): void {
  const vp = {} as Record<FactionId, number>;
  const handSize = {} as Record<FactionId, number>;
  const warriorsOnMap = {} as Record<FactionId, number>;
  const buildingsOnMap = {} as Record<FactionId, number>;
  const clearingsRuled = {} as Record<FactionId, number>;

  for (const f of state.factions) {
    vp[f] = state.players[f].vp;
    handSize[f] = state.players[f].hand.length;
    warriorsOnMap[f] = 0;
    buildingsOnMap[f] = 0;
    clearingsRuled[f] = 0;
  }

  for (const c of Object.values(state.clearings)) {
    for (const f of state.factions) {
      warriorsOnMap[f] += c.warriors[f] ?? 0;
      if (f === 'hundreds' && c.warlord) warriorsOnMap[f] += 1;
      if (f === 'knaves') warriorsOnMap[f] += c.captains.length;
      buildingsOnMap[f] += c.buildings.filter((b) => b.owner === f).length;
    }
    const ruler = getClearingRuler(state, c.id);
    if (ruler && clearingsRuled[ruler] !== undefined) {
      clearingsRuled[ruler] += 1;
    }
  }

  const pt: TimelinePoint = {
    step: state.timeline.length,
    turn: state.turnNumber,
    activeFaction: state.factions[state.activePlayerIndex]!,
    vp,
    handSize,
    warriorsOnMap,
    buildingsOnMap,
    clearingsRuled,
  };
  state.timeline.push(pt);
}

/**
 * Law 2.2.2 & 16.2.1.I & Landmarks:
 * Returns all effective suits of a clearing.
 * - Militant Enclave replaces the clearing's suit with 'frog'.
 * - Peaceful Enclave adds 'frog' to the clearing's suits.
 * - Lost City adds 'fox', 'rabbit', 'mouse'.
 * - Foxburrow / Rabbittown / Mousehold add their respective suit.
 */
export function getClearingSuits(state: GameState, clearingId: number): ClearingSuit[] {
  const c = state.clearings[clearingId];
  if (!c) return [];

  const hasMilitantEnclave = c.tokens.some((t) => t.type === 'enclave_militant');
  if (hasMilitantEnclave) {
    return ['frog'];
  }

  const suits = new Set<ClearingSuit>();
  const base = c.printedSuit ?? c.suitMarker;
  if (base) suits.add(base);

  if (c.landmarks.includes('lostCity') || state.lostCityClearingId === clearingId) {
    suits.add('fox');
    suits.add('rabbit');
    suits.add('mouse');
  }
  if (c.landmarks.includes('foxburrow')) suits.add('fox');
  if (c.landmarks.includes('rabbittown')) suits.add('rabbit');
  if (c.landmarks.includes('mousehold')) suits.add('mouse');

  if (c.tokens.some((t) => t.type === 'enclave_peaceful')) {
    suits.add('frog');
  }

  return [...suits];
}

export function getClearingBaseSuit(state: GameState, clearingId: number): BaseSuit {
  const c = state.clearings[clearingId];
  return c?.printedSuit ?? c?.suitMarker ?? 'fox';
}

export function cardMatchesSuit(cardSuit: CardSuit, targetSuit: ClearingSuit, birdIsWild = true): boolean {
  if (cardSuit === 'bird' && birdIsWild) return true;
  return cardSuit === targetSuit;
}

export function cardMatchesClearing(
  state: GameState,
  cardSuit: CardSuit,
  clearingId: number,
  birdIsWild = true,
): boolean {
  if (cardSuit === 'bird' && birdIsWild) return true;
  const suits = getClearingSuits(state, clearingId);
  return suits.includes(cardSuit as ClearingSuit);
}

export function openBuildingSlots(clearing: ClearingState, state?: GameState): number {
  const extra = state && (clearing.landmarks.includes('elderTreetop') || state.elderTreetopClearingId === clearing.id) ? 1 : 0;
  const ruinOccupied = clearing.ruinItems.length > 0 ? 1 : 0;
  const scorched = clearing.tokens.some((t) => t.type === 'scorched_earth') ? clearing.slots : 0;
  const hirelingBuildings = state ? hirelingBuildingCountIn(state, clearing.id) : 0; // e.g. Vault Keepers' vaults
  return Math.max(0, clearing.slots + extra - clearing.buildings.length - ruinOccupied - scorched - hirelingBuildings);
}

export function hasFactionPieceInClearing(state: GameState, faction: FactionId, clearingId: number): boolean {
  const c = state.clearings[clearingId];
  if (!c) return false;
  if (faction === 'vagabond' || faction === 'vagabond2') {
    return state.players[faction]?.vagabondClearingOrForest === String(clearingId);
  }
  if ((c.warriors[faction] ?? 0) > 0) return true;
  if (faction === 'hundreds' && c.warlord) return true;
  if (faction === 'knaves' && c.captains.length > 0) return true;
  if (c.buildings.some((b) => b.owner === faction)) return true;
  if (c.tokens.some((t) => t.owner === faction)) return true;
  return false;
}

export function countFactionWarriorsInClearing(clearing: ClearingState, faction: FactionId): number {
  let count = clearing.warriors[faction] ?? 0;
  if (faction === 'hundreds' && clearing.warlord) count += 1;
  if (faction === 'knaves') count += clearing.captains.length;
  return count;
}

export function countFactionPiecesInClearing(state: GameState, clearingId: number, faction: FactionId): number {
  const c = state.clearings[clearingId];
  if (!c) return 0;
  if (faction === 'vagabond' || faction === 'vagabond2') {
    return state.players[faction]?.vagabondClearingOrForest === String(clearingId) ? 1 : 0;
  }
  const w = countFactionWarriorsInClearing(c, faction);
  const b = c.buildings.filter((x) => x.owner === faction).length;
  const t = c.tokens.filter((x) => x.owner === faction).length;
  return w + b + t;
}

export function areEnemies(state: GameState, a: FactionId, b: FactionId): boolean {
  if (a === b) return false;
  const pa = state.players[a];
  const pb = state.players[b];
  if (pa?.coalitionWith === b || pb?.coalitionWith === a) return false;
  if (state.phase === 'playing' && pa?.seatKind === 'bot' && pb?.seatKind === 'bot') {
    // Cooperative bot mode: bots don't target each other
  }
  return true;
}

/**
 * Law 2.5 Rule:
 * A player rules a clearing if they have more total warriors and buildings in it than each other player.
 * Modifiers:
 * - Law 10.2.4 Pilgrims (Lizard Cult): The Cult rules any clearings where they have any gardens (overrides Lords of the Forest).
 * - Law 7.2.2 Lords of the Forest (Eyrie Dynasties): Eyrie rule when tied for most combined warriors and buildings if they have >=1 Eyrie piece there.
 * - Law 11.2.7.III Mercenaries (Riverfolk): Buyer treats Riverfolk warriors as their own for rule during Daylight & Evening (not for dominance).
 * - Law H.3.1 Hirelings: Controller treats hireling pieces as their own for rule.
 * - Exiles & Partisans Soup Kitchens: Owner's tokens count toward rule twice each.
 */
export function getClearingRuler(
  state: GameState,
  clearingId: number,
  forDominance = false,
): FactionId | null {
  if (clearingId === 0) {
    return state.players.duchy ? 'duchy' : null;
  }
  const c = state.clearings[clearingId];
  if (!c) return null;

  // 10.2.4 Pilgrims: Lizard Cult rules any clearing with a garden
  if (
    state.players.lizard &&
    c.buildings.some(
      (b) => b.owner === 'lizard' && (b.type === 'garden_fox' || b.type === 'garden_rabbit' || b.type === 'garden_mouse'),
    )
  ) {
    return 'lizard';
  }

  const activeFaction = state.factions[state.activePlayerIndex];
  const activePlayer = activeFaction ? state.players[activeFaction] : undefined;
  const mercenariesBuyer =
    !forDominance &&
    activePlayer?.hasMercenariesThisTurn &&
    (state.turnPhase === 'daylight' || state.turnPhase === 'evening')
      ? activeFaction
      : null;

  const scores: Partial<Record<FactionId, number>> = {};
  for (const f of state.factions) {
    const p = state.players[f];
    if (!p) continue;
    let total = 0;
    if (f === 'riverfolk' && mercenariesBuyer && mercenariesBuyer !== 'riverfolk') {
      // Riverfolk warriors are treated by the buyer as their own for rule
    } else {
      total += countFactionWarriorsInClearing(c, f);
    }
    if (mercenariesBuyer === f && f !== 'riverfolk') {
      total += c.warriors.riverfolk ?? 0;
    }
    total += c.buildings.filter((b) => b.owner === f).length;

    // Soup Kitchens persistent effect
    if (p.playArea.includes('ep_soup_kitchens')) {
      total += c.tokens.filter((t) => t.owner === f).length * 2;
    }

    // H.3.1: controlled hireling warriors and buildings count as the controller's own for rule
    // (no exception for dominance, unlike Mercenaries 11.2.7.III).
    total += controlledHirelingRulePresence(state, f, clearingId);

    scores[f] = total;
  }

  let maxScore = 0;
  let leaders: FactionId[] = [];
  for (const f of state.factions) {
    const s = scores[f] ?? 0;
    if (s > maxScore) {
      maxScore = s;
      leaders = [f];
    } else if (s > 0 && s === maxScore) {
      leaders.push(f);
    }
  }

  // H.3.1: uncontrolled hirelings rule clearings as if they were players (2.5).
  const hirelingPresence = uncontrolledHirelingRulePresence(state, clearingId);
  if (hirelingPresence > maxScore) return null; // a hireling rules here
  const tiedWithHireling = hirelingPresence > 0 && hirelingPresence === maxScore;

  if (maxScore === 0) return null;
  if (leaders.length === 1 && !tiedWithHireling) return leaders[0]!;

  // 7.2.2 Lords of the Forest (Eyrie)
  if (leaders.includes('eyrie') && hasFactionPieceInClearing(state, 'eyrie', clearingId)) {
    return 'eyrie';
  }

  // Bluebird Nobles (Demoted Last Dynasty hireling)
  const nobles = state.hirelings.find((h) => h.id === 'lastDynasty' && h.demoted && h.controller);
  if (nobles?.controller && leaders.includes(nobles.controller)) {
    return nobles.controller;
  }

  return null;
}

export function isGovernorBlocking(state: GameState, faction: FactionId, clearingId: number): boolean {
  if (faction === 'council') return false;
  const c = state.clearings[clearingId];
  if (!c) return false;
  if (!areEnemies(state, faction, 'council')) return false;
  return c.tokens.some((t) => t.type === 'assembly_governing');
}

export function canPlaceInClearing(state: GameState, faction: FactionId, clearingId: number): boolean {
  const c = state.clearings[clearingId];
  if (!c) return false;

  // 6.2.2 The Keep: Only Marquise can place pieces in the clearing with the keep token
  if (faction !== 'marquise' && c.tokens.some((t) => t.type === 'keep')) {
    return false;
  }

  // 13.7.2 Snare: While a snare token is face up, enemy pieces cannot be placed in or moved from its clearing
  // (Rootbotics 11.8.2: bots ignore snares when targeting; bot code removes the snare instead of acting.)
  if (
    faction !== 'corvid' &&
    state.players[faction]?.seatKind !== 'bot' &&
    areEnemies(state, faction, 'corvid') &&
    c.tokens.some((t) => t.type === 'plot' && t.plotType === 'snare' && t.faceUp)
  ) {
    return false;
  }

  // V.6.2 Scorched Earth
  if (c.tokens.some((t) => t.type === 'scorched_earth')) {
    return false;
  }

  // 17.2.3 Governors: At Governing assemblies, enemies of the Council cannot place, remove, take, or flip pieces except in battle
  if (isGovernorBlocking(state, faction, clearingId)) {
    return false;
  }

  return true;
}

export function isPathClosed(state: GameState, a: number, b: number): boolean {
  return state.closedPaths.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function areClearingsConnectedByPath(
  state: GameState,
  a: number,
  b: number,
  ignoreClosedPaths = false,
): boolean {
  const inPaths = mapLinks(state).paths.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (!inPaths) return false;
  if (!ignoreClosedPaths && isPathClosed(state, a, b)) return false;
  return true;
}

/** Paths and river links in play (Marsh flooded clearings removed and bridged by their flood markers, M.5.2). */
export function mapLinks(state: GameState): { paths: [number, number][]; rivers: [number, number][] } {
  return effectiveMapLinks(state.mapId, state.floodedClearingIds ?? []);
}

export function areClearingsConnectedByRiver(state: GameState, a: number, b: number): boolean {
  return mapLinks(state).rivers.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

/**
 * M.3.5 / the Ferry landmark: a move from the Ferry's clearing to a clearing linked to it by a
 * river (on the Lake: another coastal clearing), once per turn.
 */
export function isFerryMove(state: GameState, fromId: number, toId: number): boolean {
  return (
    state.ferryClearingId === fromId &&
    !state.usedFerryThisTurn &&
    fromId !== toId &&
    Boolean(state.clearings[toId]) &&
    areClearingsConnectedByRiver(state, fromId, toId)
  );
}

/**
 * Resolve a Ferry move (M.3.5): move the Ferry along with the moving pieces and the mover draws a
 * card (a bot scores 1 VP instead, RB 12.1.1). Callers check legality with
 * `canMoveBetween(..., { useFerry: true })`. Bots use the Ferry automatically when they move along
 * a Ferry link that is not otherwise a path (RB 12.1.1). Returns true if the Ferry was used.
 */
export function takeFerry(state: GameState, faction: FactionId, fromId: number, toId: number, useFerry?: boolean): boolean {
  if (!isFerryMove(state, fromId, toId)) return false;
  const isBot = state.players[faction]?.seatKind === 'bot';
  // A bot's move along a Ferry link that is neither a path nor (for river movers) a river it may use.
  const botFerry = isBot && faction !== 'riverfolk' && faction !== 'diaspora' && !areClearingsConnectedByPath(state, fromId, toId);
  if (!useFerry && !botFerry) return false;
  state.clearings[fromId]!.landmarks = state.clearings[fromId]!.landmarks.filter((l) => l !== 'ferry');
  state.clearings[toId]!.landmarks.push('ferry');
  state.ferryClearingId = toId;
  state.usedFerryThisTurn = true;
  if (isBot) scoreVp(state, faction, 1, 'The Ferry (bot)');
  else drawCards(state, faction, 1);
  addLog(state, faction, `Took The Ferry from clearing ${fromId} to ${toId}${isBot ? '' : ' (+1 card)'}!`);
  return true;
}

/**
 * Law 12.2.2 The Burrow: an unsuited clearing, adjacent to each clearing with a tunnel token.
 * Design: the Burrow is the VIRTUAL clearing id 0. It is deliberately NOT stored in
 * `state.clearings` (so the many generic `Object.values(state.clearings)` loops — rule,
 * dominance, scoring, setup, AI, bots, rendering — never see it). Its warriors live in
 * `players.duchy.burrowWarriors`. Burrow-aware code: `getAdjacentClearings` / `canMoveBetween`
 * (Duchy only), `moveWarriors` (engine.ts, via `moveBurrowWarriors`), `getClearingRuler(0)`
 * (always the Duchy) and `warriorsAt`. Only Duchy pieces may enter it; it has no building
 * slots and no enemy can ever be there, so no battle or placement other than Duchy
 * Recruit/Birdsong happens in it.
 */
export const BURROW_ID = 0;

export function isBurrow(state: GameState, clearingId: number): boolean {
  return clearingId === BURROW_ID && Boolean(state.players.duchy);
}

/** Clearings with a tunnel token (= the clearings adjacent to the Burrow). */
export function tunnelClearingIds(state: GameState): number[] {
  return Object.values(state.clearings)
    .filter((c) => c.tokens.some((t) => t.type === 'tunnel'))
    .map((c) => c.id);
}

/** Warriors of `faction` at a clearing id, Burrow-aware. */
export function warriorsAt(state: GameState, faction: FactionId, clearingId: number): number {
  if (clearingId === BURROW_ID) return faction === 'duchy' ? state.players.duchy?.burrowWarriors ?? 0 : 0;
  return state.clearings[clearingId]?.warriors[faction] ?? 0;
}

/**
 * Move Duchy warriors into/out of the Burrow (called by engine `moveWarriors`). Legality is
 * checked by the caller (`canMoveBetween`). Moving out of the Burrow into a sympathy clearing
 * triggers Outrage (8.2.6).
 */
export function moveBurrowWarriors(
  state: GameState,
  faction: FactionId,
  fromId: number,
  toId: number,
  count: number,
  opts: { silent?: boolean; reason?: string } = {},
): number {
  const duchy = state.players.duchy;
  if (faction !== 'duchy' || !duchy) throw new Error('Only Duchy pieces can be moved into or out of the Burrow (12.2.2).');
  if (fromId === toId) return 0;
  const avail = warriorsAt(state, 'duchy', fromId);
  const moveW = Math.max(0, Math.min(avail, count));
  if (fromId === BURROW_ID) duchy.burrowWarriors -= moveW;
  else state.clearings[fromId]!.warriors.duchy = avail - moveW;
  if (toId === BURROW_ID) duchy.burrowWarriors += moveW;
  else {
    const toC = state.clearings[toId]!;
    toC.warriors.duchy = (toC.warriors.duchy ?? 0) + moveW;
  }
  const label = (id: number) => (id === BURROW_ID ? 'the Burrow' : `clearing ${id}`);
  if (!opts.silent) {
    addLog(state, 'duchy', `${opts.reason ? `${opts.reason}: ` : ''}Moved ${moveW} warrior(s) from ${label(fromId)} to ${label(toId)}.`);
  }
  if (moveW > 0 && toId !== BURROW_ID && state.clearings[toId]!.tokens.some((t) => t.type === 'sympathy')) {
    triggerOutrage(state, 'duchy', toId, 'moved into');
  }
  return moveW;
}

export function getAdjacentClearings(
  state: GameState,
  clearingId: number,
  faction?: FactionId,
  opts: { moving?: boolean } = {},
): number[] {
  // 12.2.2 The Burrow (virtual clearing 0) is adjacent to every tunnel clearing — for the Duchy only,
  // since non-Duchy pieces can never be moved into it.
  if (clearingId === BURROW_ID) {
    return faction === 'duchy' && state.players.duchy ? tunnelClearingIds(state) : [];
  }
  const links = mapLinks(state);
  const isBot = faction ? state.players[faction]?.seatKind === 'bot' : false;
  const adj = new Set<number>();
  if (faction === 'duchy' && state.players.duchy && state.clearings[clearingId]?.tokens.some((t) => t.type === 'tunnel')) {
    adj.add(BURROW_ID);
  }

  for (const [x, y] of links.paths) {
    if (x === clearingId && (isBot || !isPathClosed(state, x, y))) adj.add(y);
    if (y === clearingId && (isBot || !isPathClosed(state, x, y))) adj.add(x);
  }

  if (faction) {
    const p = state.players[faction];
    const treatsRiversAsPaths =
      faction === 'riverfolk' ||
      faction === 'diaspora' ||
      p?.hasRiverboatsThisTurn ||
      p?.playArea.includes('ep_boat_builders') ||
      state.hirelings.some((h) => h.id === 'riverfolkFlotilla' && h.demoted && h.controller === faction);

    if (treatsRiversAsPaths) {
      for (const [x, y] of links.rivers) {
        if (x === clearingId) adj.add(y);
        if (y === clearingId) adj.add(x);
      }
    }

    // Foxburrow landmark: "While moving, you may treat fox clearings as adjacent to Foxburrow"
    // (only for moves: not for connected wood, placement, Raid or other adjacency checks).
    const fromC = state.clearings[clearingId];
    if (opts.moving && fromC?.landmarks.includes('foxburrow')) {
      for (const other of Object.values(state.clearings)) {
        if (other.id !== clearingId && getClearingSuits(state, other.id).includes('fox')) {
          adj.add(other.id);
        }
      }
    } else if (opts.moving && getClearingSuits(state, clearingId).includes('fox')) {
      for (const other of Object.values(state.clearings)) {
        if (other.id !== clearingId && other.landmarks.includes('foxburrow')) {
          adj.add(other.id);
        }
      }
    }

    // Tunnels crafted card (ep_tunnels_1 / ep_tunnels_2)
    if (p?.playArea.some((id) => id === 'ep_tunnels_1' || id === 'ep_tunnels_2')) {
      if (hasCraftingPieceInClearing(state, faction, clearingId)) {
        for (const other of Object.values(state.clearings)) {
          if (other.id !== clearingId && hasCraftingPieceInClearing(state, faction, other.id)) {
            adj.add(other.id);
          }
        }
      }
    }
  }

  return [...adj];
}

export function hasCraftingPieceInClearing(state: GameState, faction: FactionId, clearingId: number): boolean {
  const c = state.clearings[clearingId];
  if (!c) return false;
  switch (faction) {
    case 'marquise':
      return c.buildings.some((b) => b.owner === 'marquise' && b.type === 'workshop');
    case 'eyrie':
      return c.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost');
    case 'alliance':
      return c.tokens.some((t) => t.owner === 'alliance' && t.type === 'sympathy');
    case 'vagabond':
    case 'vagabond2':
      return state.players[faction]?.vagabondClearingOrForest === String(clearingId);
    case 'lizard': {
      const outcast = state.players.lizard?.outcastSuit;
      return c.buildings.some((b) => b.owner === 'lizard' && b.type === `garden_${outcast}`);
    }
    case 'duchy':
      return c.buildings.some((b) => b.owner === 'duchy' && (b.type === 'citadel' || b.type === 'market'));
    case 'corvid':
      return c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot');
    case 'hundreds':
      return c.buildings.some((b) => b.owner === 'hundreds' && b.type === 'stronghold');
    case 'keepers':
      return c.buildings.some((b) => b.owner === 'keepers' && b.type.startsWith('waystation_'));
    case 'diaspora':
      return c.tokens.some((t) => t.owner === 'diaspora' && (t.type === 'enclave_peaceful' || t.type === 'enclave_militant'));
    case 'council':
      return c.tokens.some((t) => t.owner === 'council' && (t.type === 'assembly_closed' || t.type === 'assembly_governing'));
    case 'knaves':
      return c.tokens.some((t) => t.owner === 'knaves' && t.type === 'acclaim');
    default:
      return false;
  }
}

export function canMoveBetween(
  state: GameState,
  faction: FactionId,
  fromClearingId: number,
  toClearingId: number,
  options?: { ignoreRule?: boolean; useFerry?: boolean },
): boolean {
  if (fromClearingId === toClearingId) return false;
  // 12.2.2 The Burrow (virtual clearing 0): only Duchy pieces, only via a tunnel clearing.
  // The Duchy always rules the Burrow, so rule is always satisfied for these moves.
  if (fromClearingId === BURROW_ID || toClearingId === BURROW_ID) {
    if (faction !== 'duchy' || !state.players.duchy) return false;
    const surfaceId = fromClearingId === BURROW_ID ? toClearingId : fromClearingId;
    const surface = state.clearings[surfaceId];
    if (!surface || !surface.tokens.some((t) => t.type === 'tunnel')) return false;
    if (toClearingId !== BURROW_ID && surface.tokens.some((t) => t.type === 'scorched_earth')) return false;
    if (
      fromClearingId !== BURROW_ID &&
      areEnemies(state, 'duchy', 'corvid') &&
      surface.tokens.some((t) => t.type === 'plot' && t.plotType === 'snare' && t.faceUp)
    ) {
      return false;
    }
    return true;
  }
  const fromC = state.clearings[fromClearingId];
  const toC = state.clearings[toClearingId];
  if (!fromC || !toC) return false;

  // Scorched Earth blocks moving into destination
  if (toC.tokens.some((t) => t.type === 'scorched_earth')) return false;

  // Snare blocks enemy moving out of origin (bots: Rootbotics 11.8.2, handled by the bot move helper)
  if (
    faction !== 'corvid' &&
    state.players[faction]?.seatKind !== 'bot' &&
    areEnemies(state, faction, 'corvid') &&
    fromC.tokens.some((t) => t.type === 'plot' && t.plotType === 'snare' && t.faceUp)
  ) {
    return false;
  }

  const p = state.players[faction];
  // M.3.5 The Ferry (ignores paths; rule is still required, even with Swimmers).
  const ferryMove = Boolean(options?.useFerry) && isFerryMove(state, fromClearingId, toClearingId);

  const adj = getAdjacentClearings(state, fromClearingId, faction, { moving: true });
  if (!ferryMove && !adj.includes(toClearingId)) return false;

  if (options?.ignoreRule) return true;

  // Nimble factions & Corvid Planners ignore rule
  if (
    faction === 'vagabond' ||
    faction === 'vagabond2' ||
    faction === 'corvid' ||
    p?.playArea.includes('ep_corvid_planners') ||
    hasRavenSentriesNimble(state, faction, fromClearingId)
  ) {
    return true;
  }
  // (Knaves are not nimble: 18.2.4 Deepwood Runners only ignore rule moving into/out of forests,
  // which the Knaves module handles; clearing-to-clearing moves need rule.)

  // Swimmers (Riverfolk & Lilypad Diaspora) ignore rule when moving along a river
  if (
    (faction === 'riverfolk' || faction === 'diaspora') &&
    !ferryMove &&
    areClearingsConnectedByRiver(state, fromClearingId, toClearingId)
  ) {
    return true;
  }

  const rulerFrom = getClearingRuler(state, fromClearingId);
  const rulerTo = getClearingRuler(state, toClearingId);
  return rulerFrom === faction || rulerTo === faction;
}

/**
 * Law 6.5.4.II Connected Wood for Marquise Build:
 * Returns clearings ruled by Marquise that are connected to targetClearingId through any number of clearings ruled by Marquise.
 */
export function getConnectedRuledClearings(
  state: GameState,
  faction: FactionId,
  targetClearingId: number,
): number[] {
  if (getClearingRuler(state, targetClearingId) !== faction) return [];
  const visited = new Set<number>([targetClearingId]);
  const queue = [targetClearingId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of getAdjacentClearings(state, cur, faction)) {
      if (!visited.has(next) && getClearingRuler(state, next) === faction) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return [...visited];
}

export function countConnectedWood(state: GameState, clearingId: number): number {
  const connected = getConnectedRuledClearings(state, 'marquise', clearingId);
  let total = 0;
  for (const cid of connected) {
    const c = state.clearings[cid];
    if (c) {
      total += c.tokens.filter((t) => t.type === 'wood').length;
    }
  }
  return total;
}

export function removeConnectedWood(state: GameState, targetClearingId: number, cost: number): void {
  if (cost <= 0) return;
  const connected = getConnectedRuledClearings(state, 'marquise', targetClearingId);
  let remaining = cost;
  for (const cid of connected) {
    const c = state.clearings[cid]!;
    while (remaining > 0) {
      const idx = c.tokens.findIndex((t) => t.type === 'wood');
      if (idx < 0) break;
      c.tokens.splice(idx, 1);
      state.players.marquise.woodInSupply += 1;
      remaining -= 1;
    }
    if (remaining <= 0) break;
  }
}

/**
 * 16.2.3.I The Pond: whether `faction` takes the first card of a draw from the top of the Pond.
 * Optional for every player: their standing choice (`drawFromPond`, set with `diasporaSetPondDraw`);
 * by default only an AI-seated Diaspora does.
 */
export function prefersPondDraw(state: GameState, faction: FactionId): boolean {
  const p = state.players[faction];
  if (!p) return false;
  if (p.drawFromPond !== undefined) return p.drawFromPond;
  return p.seatKind === 'ai' && faction === 'diaspora';
}

/**
 * Draw cards from the shared deck (or the first one from the top of the Pond, 16.2.3.I).
 * `fromPond` overrides the drawing player's Pond choice (omit it to use `prefersPondDraw`).
 * Automatically reshuffles discard pile (and Pond pile per 16.2.3.II) if deck is empty.
 */
export function drawCards(
  state: GameState,
  faction: FactionId,
  count: number,
  fromPond?: boolean,
): string[] {
  const p = state.players[faction];
  if (!p || count <= 0) return [];

  // Bot Poor Manual Dexterity: bots have no hand; if they would draw, ignore or handle per bot rules
  if (p.seatKind === 'bot') return [];

  // Informants (E&P): "In Evening, if you would draw cards, ... instead take 1 ambush card" — the
  // ambush was taken when the card was used; skip this Evening draw.
  if (p.informantsReplaceDraw && state.turnPhase === 'evening' && state.factions[state.activePlayerIndex] === faction) {
    p.informantsReplaceDraw = false;
    addLog(state, faction, `Informants: ${FACTIONS[faction].shortName} took an ambush card instead of drawing ${count} card(s).`);
    return [];
  }

  const takePond = fromPond ?? prefersPondDraw(state, faction);
  const drawn: string[] = [];
  for (let i = 0; i < count; i++) {
    if (i === 0 && takePond && state.pondPile.length > 0) {
      const topPond = state.pondPile.pop()!;
      p.hand.push(topPond);
      drawn.push(topPond);
      continue;
    }
    reshuffleDeckIfEmpty(state);
    const cardId = state.deck.shift();
    if (!cardId) break;
    p.hand.push(cardId);
    drawn.push(cardId);
    // Law 2.1: "If the deck is ever empty, shuffle the discard pile immediately."
    reshuffleDeckIfEmpty(state);
  }
  return drawn;
}

/**
 * Law 2.1: if the shared deck is ever empty, immediately shuffle the discard pile to form a new
 * deck (with the Pond, 16.2.3.II). Called after every draw and discard, so cards discarded after
 * the deck runs out are not left behind. No-op if the deck still has cards or nothing can be shuffled.
 */
export function reshuffleDeckIfEmpty(state: GameState): void {
  if (state.deck.length > 0) return;
  const pool = [...state.discardPile, ...state.pondPile];
  if (pool.length === 0) return;
  state.discardPile = [];
  state.pondPile = [];
  const [shuffled, nextRng] = shuffleWithRng(pool, state.rngState);
  state.deck = shuffled;
  state.rngState = nextRng;
}

/**
 * Law 2.1, 3.3.3, 10.2.6, 16.2.3:
 * Discard or spend a card to the proper destination:
 * - Faithful Retainers are removed permanently.
 * - Dominance cards go to availableDominance near the map (unless Lizard Cult is in play, where spent/discarded cards go to Lost Souls first, then move to availableDominance when Lost Souls is discarded in 10.4.2).
 * - Frog cards go face up to the Pond pile (16.2.3: even with Lizard Cult, frog cards go to the Pond, not Lost Souls).
 * - When Lizard Cult is in play, other cards go to Lost Souls pile.
 * - Otherwise, cards go to shared discardPile.
 */
export function discardCard(state: GameState, cardId: string, bypassLostSouls = false): void {
  const def = ALL_CARDS[cardId];
  if (!def) return;
  if (def.kind === 'retainer' || def.kind === 'vizier') {
    return;
  }
  if (def.suit === 'frog') {
    if (def.kind === 'dominance') {
      if (!state.availableDominance.includes(cardId)) state.availableDominance.push(cardId);
    } else {
      state.pondPile.push(cardId);
    }
    return;
  }
  if (state.players.lizard && !bypassLostSouls) {
    state.lostSoulsPile.push(cardId);
    return;
  }
  if (def.kind === 'dominance') {
    if (!state.availableDominance.includes(cardId)) {
      state.availableDominance.push(cardId);
    }
    return;
  }
  state.discardPile.push(cardId);
  // Law 2.1: an empty deck is re-formed immediately (e.g. the deck ran out while the discard pile was empty).
  if (state.deck.length === 0) reshuffleDeckIfEmpty(state);
}

export function discardRandomCardFromHand(state: GameState, faction: FactionId): string | null {
  const p = state.players[faction];
  if (!p || p.hand.length === 0) return null;
  const [idx, nextRng] = rngInt(state.rngState, p.hand.length);
  state.rngState = nextRng;
  const [removed] = p.hand.splice(idx, 1);
  if (removed) discardCard(state, removed);
  return removed ?? null;
}

/**
 * Score Victory Points and check 30 VP / Hireling thresholds.
 */
export function scoreVp(state: GameState, faction: FactionId, delta: number, reason?: string): void {
  const p = state.players[faction];
  if (!p || delta === 0) return;

  // Law 3.3.1 & 9.2.8: Players with activated dominance or in a coalition cannot score VP
  if (p.activatedDominance || p.coalitionWith) return;

  const oldVp = p.vp;
  p.vp = Math.max(0, p.vp + delta);
  if (reason && delta !== 0) {
    addLog(state, faction, `${FACTIONS[faction].shortName} ${delta > 0 ? `scored +${delta}` : `lost ${Math.abs(delta)}`} VP (${reason}) → ${p.vp} VP.`);
  }

  // H.1.1: when a score marker enters a hireling-marker space (4 / 8 / 12) the player takes that
  // marker; they gain a hireling from the supply at the END of their turn (hirelings.runHirelingEndOfTurn).
  if (state.hirelings.length > 0 && p.vp > oldVp) {
    for (const thresh of [4, 8, 12] as const) {
      if (!state.hirelingThresholdsClaimed[thresh] && oldVp < thresh && p.vp >= thresh) {
        state.hirelingThresholdsClaimed[thresh] = true;
        state.hirelingGainsPending ??= {};
        state.hirelingGainsPending[faction] = (state.hirelingGainsPending[faction] ?? 0) + 1;
        addLog(state, faction, `${FACTIONS[faction].shortName} took the "${thresh}" hireling marker: gains a hireling at the end of their turn (H.1.1).`);
      }
    }
  }

  if (simultaneousScoringDepth === 0) checkVictory(state);
}

let simultaneousScoringDepth = 0;

/**
 * Law 3.1.1: run `fn` (which may score several players, e.g. hits dealt simultaneously in battle)
 * and check the 30-VP win only afterwards, so ties are broken clockwise from the current player.
 */
export function scoreSimultaneously(state: GameState, fn: () => void): void {
  simultaneousScoringDepth += 1;
  try {
    fn();
  } finally {
    simultaneousScoringDepth -= 1;
  }
  if (simultaneousScoringDepth === 0) checkVictory(state);
}

/**
 * Law 9.2.8: every Vagabond who wins with `winner` — those in a coalition with it, and (transitively)
 * Vagabonds in a coalition with such a Vagabond.
 */
export function coalitionCoWinners(state: GameState, winner: FactionId): FactionId[] {
  const result: FactionId[] = [];
  const frontier: FactionId[] = [winner];
  while (frontier.length > 0) {
    const cur = frontier.shift()!;
    for (const f of state.factions) {
      if (f !== winner && !result.includes(f) && state.players[f]?.coalitionWith === cur) {
        result.push(f);
        frontier.push(f);
      }
    }
  }
  return result;
}

/** Record the winner and its coalition co-winners (3.1, 3.3.1, 9.2.8). */
export function declareWinner(state: GameState, winner: FactionId, reason: string): void {
  state.phase = 'gameOver';
  state.winner = winner;
  const co = coalitionCoWinners(state, winner);
  state.coWinners = co;
  state.coWinner = co[0] ?? null;
  state.winReason = reason;
  addLog(
    state,
    winner,
    `VICTORY! ${reason}${co.length > 0 ? ` (in coalition with ${co.map((f) => FACTIONS[f].name).join(', ')})` : ''}`,
  );
}

export function checkVictory(state: GameState): boolean {
  if (state.phase === 'gameOver') return true;

  // Rootbotics "Fully Cooperative Play": the humans must each score 30 VP before any bot scores 30.
  if (state.cooperativeBotMode) {
    const isBotSeat = (f: FactionId): boolean => state.players[f]?.seatKind === 'bot';
    const bot = state.factions.find((f) => isBotSeat(f) && state.players[f]!.vp >= 30);
    if (bot) {
      declareWinner(state, bot, `The bots win: ${FACTIONS[bot].name} reached 30 VP before every human did (cooperative play).`);
      return true;
    }
    const humans = state.factions.filter((f) => !isBotSeat(f));
    if (humans.length > 0 && humans.every((f) => state.players[f]!.vp >= 30)) {
      declareWinner(state, humans[0]!, 'The humans win: every human reached 30 VP before any bot (cooperative play).');
      state.coWinners = humans.slice(1);
      state.coWinner = humans[1] ?? null;
      return true;
    }
    return false;
  }

  // 3.1 / 3.1.1: first to 30 wins; if several reached 30 simultaneously, the tied player closest
  // in clockwise order to the current player (including the current player) wins.
  const n = state.factions.length;
  const active = state.activePlayerIndex;
  let best: FactionId | null = null;
  let bestDist = Infinity;
  for (let idx = 0; idx < n; idx++) {
    const f = state.factions[idx]!;
    const p = state.players[f];
    if (!p || p.activatedDominance || p.coalitionWith || p.vp < 30) continue;
    const dist = (idx - active + n) % n;
    if (dist < bestDist) {
      bestDist = dist;
      best = f;
    }
  }
  if (best) {
    declareWinner(state, best, `${FACTIONS[best].name} reached ${state.players[best].vp} Victory Points!`);
    return true;
  }
  return false;
}

/**
 * Law 3.3.1.I-II & 16.2.2.I: Check Dominance Victory at start of Birdsong.
 */
export function checkDominanceAtBirdsongStart(state: GameState, faction: FactionId): boolean {
  const p = state.players[faction];
  if (!p?.activatedDominance) return false;
  const suit = p.activatedDominance;

  let won = false;
  if (suit === 'bird') {
    // Rule two clearings in opposite corners
    const corners = Object.values(state.clearings).filter((c) => c.isCorner);
    for (const c of corners) {
      if (
        c.oppositeCornerId &&
        getClearingRuler(state, c.id, true) === faction &&
        getClearingRuler(state, c.oppositeCornerId, true) === faction
      ) {
        won = true;
        break;
      }
    }
  } else if (suit === 'frog') {
    // Law 16.2.2.I: Rule at least two enclaves on the river
    let riverEnclavesRuled = 0;
    for (const c of Object.values(state.clearings)) {
      const hasEnclave = c.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant');
      if (c.isRiver && hasEnclave && getClearingRuler(state, c.id, true) === faction) {
        riverEnclavesRuled += 1;
      }
    }
    if (riverEnclavesRuled >= 2) won = true;
  } else {
    // Mouse, Rabbit, or Fox Dominance: Rule three clearings of matching suit
    let matchingRuled = 0;
    for (const c of Object.values(state.clearings)) {
      if (getClearingSuits(state, c.id).includes(suit) && getClearingRuler(state, c.id, true) === faction) {
        matchingRuled += 1;
      }
    }
    if (matchingRuled >= 3) won = true;
  }

  if (won) {
    declareWinner(state, faction, `${FACTIONS[faction].name} achieved ${suit.toUpperCase()} Dominance!`);
    return true;
  }
  return false;
}

/**
 * Trigger Woodland Alliance Outrage (8.2.6) when `actorFaction` moves warriors into a sympathetic clearing
 * or removes a sympathy token.
 */
export function triggerOutrage(
  state: GameState,
  actorFaction: FactionId,
  clearingId: number,
  reason: 'moved into' | 'removed sympathy in',
): void {
  const alliance = state.players.alliance;
  if (!alliance || actorFaction === 'alliance' || !areEnemies(state, actorFaction, 'alliance')) return;

  const actor = state.players[actorFaction];
  if (!actor) return;

  // Rootbotics 6.2.3 Automated Outrage: only humans trigger it; they discard a matching card (their
  // choice) or the Alliance scores 1 VP (this does not trigger Poor Manual Dexterity).
  if (alliance.seatKind === 'bot') {
    if (actor.seatKind === 'bot') return;
    const matching = actor.hand.filter((cid) => {
      const def = ALL_CARDS[cid];
      return def && cardMatchesClearing(state, def.suit, clearingId, true);
    });
    if (matching.length === 0) {
      scoreVp(state, 'alliance', 1, 'Automated Outrage');
    } else if (matching.length === 1 || actor.seatKind !== 'human') {
      const cid = matching.find((x) => ALL_CARDS[x]?.suit !== 'bird') ?? matching[0]!;
      actor.hand.splice(actor.hand.indexOf(cid), 1);
      discardCard(state, cid);
      addLog(state, actorFaction, `Automated Outrage (${reason} clearing ${clearingId}): ${FACTIONS[actorFaction].shortName} discarded a matching card.`);
    } else {
      state.pendingPrompts.push({
        id: `auto_outrage_${clearingId}_${state.log.length}_${state.pendingPrompts.length}`,
        kind: 'outragePayCard',
        faction: actorFaction,
        clearingId,
        promptText: `Automated Outrage! You ${reason} sympathetic clearing ${clearingId}. Choose a matching card to discard.`,
        options: matching.map((cid) => ({ key: cid, label: `Discard ${ALL_CARDS[cid]!.name} (${ALL_CARDS[cid]!.suit})` })),
        defaultChoice: matching.find((x) => ALL_CARDS[x]?.suit !== 'bird') ?? matching[0],
        data: { automated: true },
      });
    }
    return;
  }

  // If actor is a bot (Poor Manual Dexterity 2.8.1): bots have no hand, so Alliance draws a card to Supporters
  if (actor.seatKind === 'bot') {
    addCardFromDeckToSupporters(state);
    addLog(state, 'alliance', `Outrage (${reason} clearing ${clearingId}): Bot has no hand; Alliance drew a Supporter from the deck.`);
    return;
  }

  // Check if actor has any matching cards (including birds, per 2.1.1.I Forced Effects)
  const matchingCards = actor.hand.filter((cid) => {
    const def = ALL_CARDS[cid];
    return def && cardMatchesClearing(state, def.suit, clearingId, true);
  });

  if (matchingCards.length === 0) {
    // 8.2.6: If they have no matching cards, they show their hand and Alliance draws 1 card from deck to Supporters
    addCardFromDeckToSupporters(state);
    addLog(
      state,
      'alliance',
      `Outrage (${reason} clearing ${clearingId}): ${FACTIONS[actorFaction].shortName} had no matching cards; Alliance drew 1 Supporter from the deck.`,
    );
  } else if (matchingCards.length === 1 || actor.seatKind === 'ai') {
    // Auto-pay the single matching card (or AI picks non-bird first)
    const nonBird = matchingCards.find((cid) => ALL_CARDS[cid]?.suit !== 'bird') ?? matchingCards[0]!;
    const idx = actor.hand.indexOf(nonBird);
    if (idx >= 0) actor.hand.splice(idx, 1);
    addSupporterCard(state, nonBird);
    addLog(
      state,
      'alliance',
      `Outrage (${reason} clearing ${clearingId}): ${FACTIONS[actorFaction].shortName} gave a Supporter to the Alliance.`,
    );
  } else {
    state.pendingPrompts.push({
      id: `outrage_${clearingId}_${state.log.length}`,
      kind: 'outragePayCard',
      faction: actorFaction,
      clearingId,
      promptText: `Outrage! You ${reason} sympathetic clearing ${clearingId}. Choose a matching card from your hand to give to the Woodland Alliance Supporters stack.`,
      options: matchingCards.map((cid) => ({
        key: cid,
        label: `${ALL_CARDS[cid]!.name} (${ALL_CARDS[cid]!.suit})`,
      })),
    });
  }
}

export function addSupporterCard(state: GameState, cardId: string): void {
  const alliance = state.players.alliance;
  if (!alliance) {
    discardCard(state, cardId);
    return;
  }
  const hasAnyBase = alliance.basesBuilt.fox || alliance.basesBuilt.rabbit || alliance.basesBuilt.mouse;
  // Law 8.2.3.I Capacity: without bases, max 5 supporters
  if (!hasAnyBase && alliance.supporters.length >= 5) {
    discardCard(state, cardId);
    return;
  }
  alliance.supporters.push(cardId);
}

export function addCardFromDeckToSupporters(state: GameState): void {
  const alliance = state.players.alliance;
  if (!alliance) return;
  if (state.deck.length === 0) {
    const pool = [...state.discardPile, ...state.pondPile];
    state.discardPile = [];
    state.pondPile = [];
    if (pool.length === 0) return;
    const [shuffled, nextRng] = shuffleWithRng(pool, state.rngState);
    state.deck = shuffled;
    state.rngState = nextRng;
  }
  const cardId = state.deck.shift();
  if (cardId) addSupporterCard(state, cardId);
}

/** 8.2.4: prompt the Alliance to discard one supporter (repeated by the Alliance module until five remain). */
export function allianceDiscardSupporterPrompt(state: GameState): GameState['pendingPrompts'][number] {
  const alliance = state.players.alliance!;
  return {
    id: `alliance_discard_sup_${state.log.length}_${alliance.supporters.length}`,
    kind: 'allianceDiscardSupporters',
    faction: 'alliance',
    module: 'alliance',
    promptText: `No bases remain: discard supporters down to five (${alliance.supporters.length} now, 8.2.4). Choose a supporter to discard.`,
    options: [...new Set(alliance.supporters)].map((sid) => ({
      key: sid,
      label: `Discard ${ALL_CARDS[sid]?.name ?? sid} (${ALL_CARDS[sid]?.suit})`,
    })),
    defaultChoice: alliance.supporters.find((sid) => ALL_CARDS[sid]?.suit !== 'bird'),
  };
}

/**
 * Default Riverfolk fund to commit / spend / lose when the player did not choose one:
 * keeps as many same-owner pairs as possible (Trade Posts spend two funds of the ruler, 11.5.6.II).
 * Prefers an owner with an odd count (smallest first), else the owner with the most funds.
 */
export function defaultFundOwner(funds: FactionId[]): FactionId | undefined {
  const counts = new Map<FactionId, number>();
  for (const f of funds) counts.set(f, (counts.get(f) ?? 0) + 1);
  let best: FactionId | undefined;
  let bestScore = -Infinity;
  for (const [f, n] of counts) {
    const score = n % 2 === 1 ? 1000 - n : n;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/** Remove one Riverfolk fund of `fundOwner` (returned to its owner's supply). */
export function removeRiverfolkFund(state: GameState, fundOwner: FactionId): boolean {
  const rf = state.players.riverfolk;
  if (!rf) return false;
  const idx = rf.funds.indexOf(fundOwner);
  if (idx < 0) return false;
  rf.funds.splice(idx, 1);
  if (state.players[fundOwner]) state.players[fundOwner].warriorsInSupply += 1;
  return true;
}

/** 11.2.5.I Trade Disruption: the Riverfolk remove half their funds, rounded up, choosing which. */
export function startTradeDisruption(state: GameState): void {
  const rf = state.players.riverfolk;
  if (!rf) return;
  const pending = state.pendingPrompts.find((pr) => pr.kind === 'riverfolkTradeDisruption');
  if (pending) {
    // Another disruption is still being resolved: queue this one (its half is computed afterwards).
    pending.data = { ...pending.data, queued: Number(pending.data?.queued ?? 0) + 1 };
    return;
  }
  continueTradeDisruption(state, Math.ceil(rf.funds.length / 2), 0);
}

/** Remove `remaining` funds (prompting a human Riverfolk when there is a real choice), then any queued disruptions. */
export function continueTradeDisruption(state: GameState, remaining: number, queued: number): void {
  const rf = state.players.riverfolk;
  if (!rf) return;
  let removed = 0;
  for (;;) {
    while (remaining > 0 && rf.funds.length > 0) {
      const owners = [...new Set(rf.funds)];
      if (owners.length > 1 && rf.seatKind === 'human') {
        if (removed > 0) addLog(state, 'riverfolk', `Trade Disruption: removed ${removed} fund(s).`);
        state.pendingPrompts.push({
          id: `rf_disrupt_${state.log.length}_${state.pendingPrompts.length}`,
          kind: 'riverfolkTradeDisruption',
          faction: 'riverfolk',
          module: 'riverfolk',
          promptText: `Trade Disruption (11.2.5.I): choose a fund to remove (${remaining} more to remove).`,
          options: owners.map((o) => ({
            key: o,
            label: `Remove a ${FACTIONS[o].shortName} fund (${rf.funds.filter((x) => x === o).length} in Funds)`,
          })),
          defaultChoice: defaultFundOwner(rf.funds),
          data: { remaining, queued },
        });
        return;
      }
      removeRiverfolkFund(state, defaultFundOwner(rf.funds)!);
      remaining -= 1;
      removed += 1;
    }
    if (queued <= 0) break;
    queued -= 1;
    remaining = Math.ceil(rf.funds.length / 2);
  }
  if (removed > 0) addLog(state, 'riverfolk', `Trade Disruption: removed ${removed} fund(s).`);
}

/**
 * A single removal event (one battle's hits, one Bomb, one Revolt, one Favor card...).
 * Effects that trigger "whenever any number of X are removed" fire once per event.
 * `BattleContext` satisfies this shape, so a battle's hits share `state.activeBattle`.
 */
export interface RemovalEvent {
  duchyPriceOfFailurePaid?: boolean;
  /**
   * Full Removal (9.2.2.I): Vagabonds whose 3 damaged items the CALLER resolves itself (e.g. by
   * prompting the Vagabond to choose); removeAllEnemyPiecesInClearing skips their damage.
   */
  vagabondDamageByCaller?: FactionId[];
  /**
   * Corvid Bomb (13.7.1): Rootbotics 11.8.1 — each bot (other than the Vagabot, which suffers
   * Full Removal) loses only two pieces, warriors first, instead of all its pieces.
   */
  bomb?: boolean;
}

const MINISTER_RANK_ORDER: Record<string, number> = { lord: 3, noble: 2, squire: 1 };

/** Swayed ministers of the highest rank (12.2.3). */
export function highestRankSwayedMinisters(p: PlayerState): PlayerState['swayedMinisters'] {
  let best = 0;
  for (const m of p.swayedMinisters) best = Math.max(best, MINISTER_RANK_ORDER[DUCHY_MINISTERS[m].rank] ?? 0);
  return p.swayedMinisters.filter((m) => (MINISTER_RANK_ORDER[DUCHY_MINISTERS[m].rank] ?? 0) === best);
}

/** Return a swayed minister to the Unswayed pile; its crown is removed from the game permanently (12.2.3). */
export function returnSwayedMinister(state: GameState, ministerId: PlayerState['swayedMinisters'][number]): void {
  const duchy = state.players.duchy;
  if (!duchy) return;
  const idx = duchy.swayedMinisters.indexOf(ministerId);
  if (idx < 0) return;
  duchy.swayedMinisters.splice(idx, 1);
  addLog(state, 'duchy', `Price of Failure! ${DUCHY_MINISTERS[ministerId].name} returns to the Unswayed Ministers; its crown is removed from the game.`);
}

/**
 * 12.2.3 The Price of Failure: whenever any number of Duchy buildings are removed, return the
 * swayed minister of highest rank (the Duchy chooses among ties), remove its crown permanently,
 * then discard a random card. Fires once per `event`.
 * Human Duchy with tied ministers gets a `duchyPriceOfFailure` prompt (answered in duchy.ts).
 */
export function triggerPriceOfFailure(state: GameState, event?: RemovalEvent): void {
  const duchy = state.players.duchy;
  if (!duchy) return;
  if (event?.duchyPriceOfFailurePaid) return;
  if (event) event.duchyPriceOfFailurePaid = true;
  if (duchy.seatKind === 'bot') {
    // Rootbotics 10.2.1 Cost of Errors: remove the crown from the swayed minister closest to the bottom
    const m = [...DUCHY_BOT_MINISTERS].reverse().find((x) => duchy.swayedMinisters.includes(x.id));
    if (m) {
      duchy.swayedMinisters.splice(duchy.swayedMinisters.indexOf(m.id), 1);
      addLog(state, 'duchy', `Cost of Errors! The Drillbit Duchy lost the crown on the ${DUCHY_MINISTERS[m.id].name} (RB 10.2.1).`);
    }
    return;
  }
  const tied = highestRankSwayedMinisters(duchy);
  if (tied.length > 1 && duchy.seatKind === 'human') {
    state.pendingPrompts.push({
      id: `duchy_pof_${state.log.length}_${state.pendingPrompts.length}`,
      kind: 'duchyPriceOfFailure',
      faction: 'duchy',
      module: 'duchy',
      promptText: 'Price of Failure: choose which swayed minister of highest rank returns to the Unswayed Ministers (its crown is removed permanently).',
      options: tied.map((m) => ({ key: m, label: `Return ${DUCHY_MINISTERS[m].name}` })),
    });
    return; // the random discard happens after the choice (duchy.ts answerPrompt)
  }
  if (tied[0]) returnSwayedMinister(state, tied[0]);
  discardRandomCardFromHand(state, 'duchy');
}

/**
 * Remove a specific building from a clearing and apply all side effects:
 * - Return to owner's track/supply
 * - Score +1 VP for the remover (if enemy)
 * - Woodland Alliance Base removal (8.2.4): discard matching + bird supporters, lose half officers rounded up, cap supporters at 5 if no bases left
 * - Lizard Cult Garden removal (10.2.5): Fear of the Faithful discard 1 random card
 * - Underground Duchy Building removal (12.2.3): The Price of Failure return highest-rank swayed minister, permanently remove its crown, discard 1 random card
 */
export function removeBuildingFromClearing(
  state: GameState,
  clearingId: number,
  buildingIndex: number,
  removerFaction: FactionId | null,
  inBattle = false,
  /** One removal event (12.2.3): pass the same object for every building removed by one effect. Battles use state.activeBattle. */
  event?: RemovalEvent,
): BuildingType | null {
  const c = state.clearings[clearingId];
  if (!c || buildingIndex < 0 || buildingIndex >= c.buildings.length) return null;
  // 17.2.3 Governors: enemies of the Council cannot remove pieces at a Governing assembly outside battle (e.g. Raze).
  if (!inBattle && removerFaction && removerFaction !== c.buildings[buildingIndex]!.owner && isGovernorBlocking(state, removerFaction, clearingId)) {
    return null;
  }
  const [b] = c.buildings.splice(buildingIndex, 1);
  if (!b) return null;

  const owner = state.players[b.owner];
  if (owner) {
    switch (b.type) {
      case 'sawmill':
        owner.sawmillsBuilt = Math.max(0, owner.sawmillsBuilt - 1);
        break;
      case 'workshop':
        owner.workshopsBuilt = Math.max(0, owner.workshopsBuilt - 1);
        break;
      case 'recruiter':
        owner.recruitersBuilt = Math.max(0, owner.recruitersBuilt - 1);
        break;
      case 'roost':
        owner.roostsBuilt = Math.max(0, owner.roostsBuilt - 1);
        break;
      case 'base_fox':
      case 'base_rabbit':
      case 'base_mouse': {
        const baseSuit = b.type.replace('base_', '') as BaseSuit;
        owner.basesBuilt[baseSuit] = false;
        // 8.2.4 Removing Bases
        const clearingSuits = getClearingSuits(state, clearingId);
        const kept: string[] = [];
        for (const sid of owner.supporters) {
          const def = ALL_CARDS[sid];
          if (def && (def.suit === 'bird' || clearingSuits.includes(def.suit as ClearingSuit))) {
            discardCard(state, sid);
          } else {
            kept.push(sid);
          }
        }
        owner.supporters = kept;
        const lostOfficers = Math.ceil(owner.officers / 2);
        owner.officers -= lostOfficers;
        owner.warriorsInSupply += lostOfficers;
        const anyBaseLeft = owner.basesBuilt.fox || owner.basesBuilt.rabbit || owner.basesBuilt.mouse;
        if (!anyBaseLeft && owner.supporters.length > 5) {
          if (owner.seatKind === 'human') {
            // The Alliance chooses which supporters to discard (prompt answered in the Alliance module).
            state.pendingPrompts.push(allianceDiscardSupporterPrompt(state));
          } else {
            // AI/bot: keep bird supporters (wild) first.
            while (owner.supporters.length > 5) {
              const idx = owner.supporters.findIndex((sid) => ALL_CARDS[sid]?.suit !== 'bird');
              const [sid] = owner.supporters.splice(idx >= 0 ? idx : 0, 1);
              if (sid) discardCard(state, sid);
            }
          }
        }
        addLog(state, 'alliance', `Alliance ${baseSuit} base was removed! Lost ${lostOfficers} officers and matching supporters.`);
        if (owner.seatKind === 'bot') {
          // Rootbotics 6.2.4 Crackdown: remove all sympathy from clearings matching the removed base
          for (const other of Object.values(state.clearings)) {
            if (!getClearingSuits(state, other.id).includes(baseSuit)) continue;
            for (let i = other.tokens.length - 1; i >= 0; i--) {
              if (other.tokens[i]!.type === 'sympathy') removeTokenFromClearing(state, other.id, i, null);
            }
          }
          addLog(state, 'alliance', `Crackdown! Sympathy removed from every ${baseSuit} clearing (RB 6.2.4).`);
        }
        break;
      }
      case 'garden_fox':
      case 'garden_rabbit':
      case 'garden_mouse': {
        const gSuit = b.type.replace('garden_', '') as BaseSuit;
        owner.gardensBuilt[gSuit] = Math.max(0, owner.gardensBuilt[gSuit] - 1);
        // 10.2.5 Fear of the Faithful
        if (owner.seatKind === 'bot') {
          const top = state.lostSoulsPile.pop();
          if (top) discardCard(state, top, true);
        } else {
          discardRandomCardFromHand(state, 'lizard');
        }
        break;
      }
      case 'citadel':
      case 'market': {
        if (b.type === 'citadel') owner.citadelsBuilt = Math.max(0, owner.citadelsBuilt - 1);
        else owner.marketsBuilt = Math.max(0, owner.marketsBuilt - 1);
        // 12.2.3 The Price of Failure: once per removal event (any number of buildings).
        triggerPriceOfFailure(state, event ?? (inBattle ? state.activeBattle ?? undefined : undefined));
        break;
      }
      case 'stronghold':
        owner.strongholdsBuilt = Math.max(0, owner.strongholdsBuilt - 1);
        break;
      case 'waystation_figure':
      case 'waystation_tablet':
      case 'waystation_jewelry': {
        const front = b.type.replace('waystation_', '') as 'figure' | 'tablet' | 'jewelry';
        const back = b.waystationBack ?? (front === 'figure' ? 'jewelry' : front === 'tablet' ? 'figure' : 'tablet');
        owner.waystationsInSupply.push({ front, back });
        break;
      }
    }
  }

  if (removerFaction && removerFaction !== b.owner && areEnemies(state, removerFaction, b.owner)) {
    scoreVp(state, removerFaction, 1, `removed ${b.type}`);
    if (
      inBattle &&
      (removerFaction === 'vagabond' || removerFaction === 'vagabond2') &&
      state.factions[state.activePlayerIndex] === removerFaction &&
      state.players[removerFaction]?.relationships[b.owner] === 'hostile'
    ) {
      scoreVp(state, removerFaction, 1, 'Infamy');
    }
  }

  return b.type;
}

/**
 * Remove a specific token from a clearing and apply all side effects:
 * - Wood -> Marquise woodInSupply
 * - Sympathy -> Alliance sympathyPlaced-- + Outrage (8.2.6)
 * - Trade Post -> Trade Disruption (11.2.5.I: remove half of funds rounded up, permanently remove trade post)
 * - Tunnel -> Duchy tunnelsInSupply++
 * - Plot -> Corvid plotsInSupply++ + Raid effect (13.7.4: place 1 warrior in each adjacent clearing unless removed by Exposure)
 * - Mob -> Hundreds mobsInSupply++
 * - Relic -> Prized Trophies (15.2.5: remover places relic face-up in a forest and scores +1 extra VP for 2 total)
 * - Enclave -> Diaspora enclavesInSupply++ + Fears Come to Pass if Peaceful (16.2.5)
 * - Assembly -> Council assembliesInSupply++ + remove 1 Loyalist (17.2.2)
 * - Acclaim -> Knaves acclaimInSupply++ + Run Away (18.2.7: place 1 Skunk in adjacent forest)
 */
export function removeTokenFromClearing(
  state: GameState,
  clearingId: number,
  tokenIndex: number,
  removerFaction: FactionId | null,
  options?: { byExposure?: boolean; inBattle?: boolean },
): TokenType | null {
  const c = state.clearings[clearingId];
  if (!c || tokenIndex < 0 || tokenIndex >= c.tokens.length) return null;
  // 17.2.3 Governors: enemies of the Council cannot remove pieces at a Governing assembly outside battle.
  if (!options?.inBattle && removerFaction && removerFaction !== c.tokens[tokenIndex]!.owner && isGovernorBlocking(state, removerFaction, clearingId)) {
    return null;
  }
  const [t] = c.tokens.splice(tokenIndex, 1);
  if (!t) return null;

  const owner = state.players[t.owner];
  let vpAward = 1;

  switch (t.type) {
    case 'wood':
      if (owner) owner.woodInSupply += 1;
      break;
    case 'keep':
      if (owner) owner.keepClearingId = null;
      break;
    case 'sympathy':
      if (owner) owner.sympathyPlaced = Math.max(0, owner.sympathyPlaced - 1);
      if (removerFaction && removerFaction !== 'alliance') {
        triggerOutrage(state, removerFaction, clearingId, 'removed sympathy in');
      }
      break;
    case 'tradepost_fox':
    case 'tradepost_rabbit':
    case 'tradepost_mouse': {
      // 11.2.5.I Trade Disruption: remove half of funds rounded up (Riverfolk choose which), remove trade post permanently
      // (its track space stays uncovered: tradePostsBuilt stays true, so it can never be placed again).
      if (owner?.seatKind === 'bot') {
        // Rootbotics 9.2.2: a removed trade post returns to the Riverfolk Robots' faction board.
        const suit = t.type.replace('tradepost_', '') as BaseSuit;
        const slot = owner.tradePostsBuilt[suit].lastIndexOf(true);
        if (slot >= 0) owner.tradePostsBuilt[suit][slot] = false;
        break;
      }
      if (owner) startTradeDisruption(state);
      break;
    }
    case 'tunnel':
      if (owner) owner.tunnelsInSupply += 1;
      break;
    case 'plot': {
      if (owner && t.plotType) {
        owner.plotsInSupply.push(t.plotType);
        // 13.7.4 Raid: place 1 warrior in each adjacent clearing unless removed by Exposure
        // (adjacency by path: no movement-only effects such as Riverboats/Foxburrow apply to placement).
        if (t.plotType === 'raid' && !options?.byExposure) {
          for (const adjId of getAdjacentClearings(state, clearingId)) {
            if (owner.warriorsInSupply > 0 && canPlaceInClearing(state, 'corvid', adjId)) {
              const adjC = state.clearings[adjId]!;
              adjC.warriors.corvid = (adjC.warriors.corvid ?? 0) + 1;
              owner.warriorsInSupply -= 1;
            }
          }
          addLog(state, 'corvid', `Raid plot removed in clearing ${clearingId}! Corvid warriors placed in adjacent clearings.`);
        }
      }
      break;
    }
    case 'mob':
      if (owner) owner.mobsInSupply += 1;
      break;
    case 'relic': {
      // 15.2.5 Prized Trophies: place in a forest face up and score an extra VP (2 total)
      vpAward = 2;
      if (t.relic) {
        t.relic.faceUp = true;
        // The remover chooses ANY forest. Default (AI / no remover): the forest touching the fewest
        // Keepers-ruled clearings, preferring forests adjacent to this clearing on ties.
        const keepersAround = (f: { adjacentClearings: number[] }) =>
          f.adjacentClearings.filter((cid) => getClearingRuler(state, cid) === 'keepers').length;
        const ranked = Object.values(state.forests).sort(
          (a, b) =>
            keepersAround(a) - keepersAround(b) ||
            Number(b.adjacentClearings.includes(clearingId)) - Number(a.adjacentClearings.includes(clearingId)),
        );
        const remover = removerFaction ? state.players[removerFaction] : undefined;
        if (remover && removerFaction !== 'keepers' && remover.seatKind === 'human' && ranked.length > 1) {
          state.pendingPrompts.push({
            id: `prized_trophies_${t.relic.id}_${state.log.length}`,
            kind: 'keepersPrizedTrophies',
            faction: removerFaction!,
            module: 'keepers',
            promptText: `Prized Trophies: place the removed ${t.relic.type} relic (${t.relic.value}) face up in any forest (15.2.5).`,
            options: ranked.map((f) => ({
              key: f.id,
              label: `${f.name} (by clearings ${f.adjacentClearings.join(', ')})`,
            })),
            defaultChoice: ranked[0]!.id,
            data: { relic: t.relic },
          });
        } else if (ranked[0]) {
          ranked[0].relics.push(t.relic);
        }
      }
      break;
    }
    case 'enclave_peaceful':
    case 'enclave_militant': {
      if (owner) owner.enclavesInSupply += 1;
      if (t.type === 'enclave_peaceful' && removerFaction && removerFaction !== 'diaspora' && !options?.inBattle) {
        triggerFearsComeToPass(state, removerFaction);
      }
      break;
    }
    case 'assembly_closed':
    case 'assembly_governing': {
      if (owner) {
        owner.assembliesInSupply += 1;
        if (removerFaction && removerFaction !== 'council' && owner.loyalists > 0) {
          owner.loyalists -= 1;
          owner.warriorsInSupply += 1;
        }
      }
      break;
    }
    case 'acclaim': {
      if (owner) {
        owner.acclaimInSupply += 1;
        // 18.2.7 Run Away: the enemy who removed it chooses an adjacent forest; the Knaves place 1 Skunk there.
        if (removerFaction && removerFaction !== 'knaves' && owner.warriorsInSupply > 0) {
          const adjForests = Object.values(state.forests).filter((f) => f.adjacentClearings.includes(clearingId));
          const remover = state.players[removerFaction];
          if (adjForests.length > 1 && remover?.seatKind === 'human') {
            state.pendingPrompts.push({
              id: `runaway_${clearingId}_${state.log.length}_${state.pendingPrompts.length}`,
              kind: 'knavesRunAway',
              faction: removerFaction,
              module: 'knaves',
              clearingId,
              promptText: `Run Away (18.2.7): choose the forest adjacent to clearing ${clearingId} where the Knaves place 1 Skunk.`,
              options: adjForests.map((f) => ({ key: f.id, label: `Skunk to ${f.name}` })),
            });
          } else if (adjForests[0]) {
            adjForests[0].skunks += 1;
            owner.warriorsInSupply -= 1;
            addLog(state, 'knaves', `Run Away: 1 Skunk placed in ${adjForests[0].name}.`);
          }
        }
      }
      break;
    }
  }

  if (removerFaction && removerFaction !== t.owner && areEnemies(state, removerFaction, t.owner)) {
    scoreVp(state, removerFaction, vpAward, `removed ${t.type}`);
    if (
      options?.inBattle &&
      (removerFaction === 'vagabond' || removerFaction === 'vagabond2') &&
      state.factions[state.activePlayerIndex] === removerFaction &&
      state.players[removerFaction]?.relationships[t.owner] === 'hostile'
    ) {
      scoreVp(state, removerFaction, 1, 'Infamy');
    }
  }

  return t.type;
}

/**
 * Law 16.2.5 Fears Come to Pass:
 * Flip all Peaceful enclaves with `enemyFaction`'s pieces to Militant and place 1 Diaspora warrior at each.
 */
export function triggerFearsComeToPass(state: GameState, enemyFaction: FactionId): void {
  const diaspora = state.players.diaspora;
  if (!diaspora || enemyFaction === 'diaspora' || !areEnemies(state, 'diaspora', enemyFaction)) return;
  let flippedCount = 0;
  for (const c of Object.values(state.clearings)) {
    if (!hasFactionPieceInClearing(state, enemyFaction, c.id)) continue;
    // 17.2.3 Governors: the Diaspora cannot flip pieces at a Governing assembly.
    if (isGovernorBlocking(state, 'diaspora', c.id)) continue;
    const enclave = c.tokens.find((t) => t.type === 'enclave_peaceful');
    if (enclave) {
      enclave.type = 'enclave_militant';
      flippedCount += 1;
      if (diaspora.warriorsInSupply > 0 && canPlaceInClearing(state, 'diaspora', c.id)) {
        c.warriors.diaspora = (c.warriors.diaspora ?? 0) + 1;
        diaspora.warriorsInSupply -= 1;
      }
    }
  }
  if (flippedCount > 0) {
    addLog(state, 'diaspora', `Fears Come to Pass! ${flippedCount} Peaceful enclave(s) with ${FACTIONS[enemyFaction].shortName} pieces flipped to Militant (+1 warrior each).`);
  }
}

/**
 * Remove `count` warriors of `targetFaction` from `clearingId` (handling Revenge, Infamy/Hostile, Field Hospitals, Mousehold).
 */
export function removeWarriorsFromClearing(
  state: GameState,
  clearingId: number,
  targetFaction: FactionId,
  count: number,
  removerFaction: FactionId | null,
  options?: { isDefendingInBattle?: boolean; inBattle?: boolean },
): number {
  const c = state.clearings[clearingId];
  const targetPlayer = state.players[targetFaction];
  if (!c || !targetPlayer || count <= 0) return 0;
  // 17.2.3 Governors: enemies of the Council cannot remove pieces at a Governing assembly outside battle.
  if (!options?.inBattle && removerFaction && removerFaction !== targetFaction && isGovernorBlocking(state, removerFaction, clearingId)) {
    return 0;
  }

  let removed = 0;
  const regularCount = c.warriors[targetFaction] ?? 0;
  const regularRemoved = Math.min(regularCount, count);
  if (regularRemoved > 0) {
    c.warriors[targetFaction] = regularCount - regularRemoved;
    removed += regularRemoved;
  }

  // If Hundreds and Warlord needs to be removed in battle after regular warriors
  if (removed < count && targetFaction === 'hundreds' && c.warlord && options?.inBattle) {
    c.warlord = false;
    removed += 1;
    addLog(state, 'hundreds', `The Warlord was slain in clearing ${clearingId}!`);
  }

  // If Knaves and Captain needs to be removed in battle after Skunks (18.2.5 Follow Me)
  while (removed < count && targetFaction === 'knaves' && c.captains.length > 0 && options?.inBattle) {
    const cap = c.captains.pop()!;
    removed += 1;
    addLog(state, 'knaves', `Captain ${cap} was removed from clearing ${clearingId}!`);
  }

  if (removed === 0) return 0;

  // Coffin Makers (E&P): count removed warriors for its owner's next Birdsong (they still go to supply).
  if (state.factions.some((f) => state.players[f]?.playArea.includes('ep_coffin_makers'))) {
    state.coffinMakersCount = (state.coffinMakersCount ?? 0) + removed;
  }

  // Law 10.2.3 Revenge (Lizard Cult): defending Cult warriors removed in battle go to Acolytes box
  if (targetFaction === 'lizard' && targetPlayer.seatKind === 'bot' && regularRemoved > 0) {
    // RB 8.2.2 Robot Revenge: whenever any number of Lizard warriors are removed, place one in the Acolytes box
    targetPlayer.acolytes += 1;
    targetPlayer.warriorsInSupply += regularRemoved - 1;
  } else if (targetFaction === 'lizard' && options?.isDefendingInBattle) {
    targetPlayer.acolytes += regularRemoved;
  } else {
    targetPlayer.warriorsInSupply += regularRemoved;
  }

  // Law 6.2.3 Field Hospitals (Marquise de Cat):
  // If Marquise has Keep on map and matching card in hand, can rescue removed warriors to Keep
  if (
    targetFaction === 'marquise' &&
    regularRemoved > 0 &&
    targetPlayer.keepClearingId !== null &&
    state.clearings[targetPlayer.keepClearingId]?.tokens.some((t) => t.type === 'keep')
  ) {
    const matchingCards = targetPlayer.hand.filter((cid) => {
      const def = ALL_CARDS[cid];
      return def && cardMatchesClearing(state, def.suit, clearingId, true);
    });
    if (matchingCards.length > 0) {
      if (targetPlayer.seatKind === 'ai' && regularRemoved >= 2) {
        const cardToSpend = matchingCards.find((cid) => ALL_CARDS[cid]?.suit !== 'bird') ?? matchingCards[0]!;
        const idx = targetPlayer.hand.indexOf(cardToSpend);
        if (idx >= 0) targetPlayer.hand.splice(idx, 1);
        discardCard(state, cardToSpend);
        const keepC = state.clearings[targetPlayer.keepClearingId]!;
        keepC.warriors.marquise = (keepC.warriors.marquise ?? 0) + regularRemoved;
        targetPlayer.warriorsInSupply = Math.max(0, targetPlayer.warriorsInSupply - regularRemoved);
        addLog(state, 'marquise', `Field Hospitals! Marquise spent ${ALL_CARDS[cardToSpend]!.name} to return ${regularRemoved} warrior(s) to the Keep.`);
      } else if (targetPlayer.seatKind === 'human') {
        state.pendingPrompts.push({
          id: `field_hosp_${clearingId}_${state.log.length}`,
          kind: 'fieldHospitals',
          faction: 'marquise',
          clearingId,
          count: regularRemoved,
          promptText: `Field Hospitals: Spend a card matching clearing ${clearingId} to place ${regularRemoved} removed Marquise warrior(s) at the Keep?`,
          options: [
            ...matchingCards.map((cid) => ({ key: cid, label: `Spend ${ALL_CARDS[cid]!.name}` })),
            { key: 'decline', label: 'Decline (return to supply)' },
          ],
        });
      }
    }
  }

  // Law 9.2.9.III Hostile Status & Infamy for Vagabond (the Vagabot has no relationships; it scores RB 7.5.4 below)
  if (
    removerFaction &&
    (removerFaction === 'vagabond' || removerFaction === 'vagabond2') &&
    state.players[removerFaction]?.seatKind !== 'bot' &&
    areEnemies(state, removerFaction, targetFaction)
  ) {
    const vb = state.players[removerFaction];
    if (vb) {
      const wasHostile = vb.relationships[targetFaction] === 'hostile';
      if (!wasHostile) {
        vb.relationships[targetFaction] = 'hostile';
        addLog(state, removerFaction, `${FACTIONS[targetFaction].name} is now HOSTILE toward ${FACTIONS[removerFaction].shortName}!`);
        // 9.2.9.IIIa Infamy: score 1 VP per piece removed in battle on your turn EXCEPT the warrior that made them Hostile
        if (options?.inBattle && state.factions[state.activePlayerIndex] === removerFaction && removed > 1) {
          scoreVp(state, removerFaction, removed - 1, 'Infamy');
        }
      } else if (options?.inBattle && state.factions[state.activePlayerIndex] === removerFaction) {
        scoreVp(state, removerFaction, removed, 'Infamy');
      }
    }
  }

  // Clockwork Vagabot (7.5.4): scores 1 VP per enemy warrior removed as attacker on its turn
  if (
    removerFaction &&
    (removerFaction === 'vagabond' || removerFaction === 'vagabond2') &&
    state.players[removerFaction]?.seatKind === 'bot' &&
    options?.inBattle &&
    state.factions[state.activePlayerIndex] === removerFaction
  ) {
    scoreVp(state, removerFaction, removed, 'Vagabot Battle');
  }

  // Mousehold landmark: warriors removed in battle from another mouse clearing may be placed at Mousehold.
  if (options?.inBattle && regularRemoved > 0) {
    mouseholdAfterRemoval(state, clearingId, targetFaction, regularRemoved, Boolean(options.isDefendingInBattle));
  }

  return removed;
}

/**
 * Mousehold (Homeland landmark): "In battle, whenever a player's warriors are removed from a mouse
 * clearing except Mousehold, they may place them at Mousehold." Optional (humans are asked; AI and
 * bots accept) and subject to placement limits (keep, snares, Governors, Scorched Earth).
 */
function mouseholdAfterRemoval(state: GameState, clearingId: number, faction: FactionId, removedWarriors: number, isDefending: boolean): void {
  const mh = Object.values(state.clearings).find((cl) => cl.landmarks.includes('mousehold'));
  if (!mh || mh.id === clearingId || !getClearingSuits(state, clearingId).includes('mouse')) return;
  const p = state.players[faction];
  if (!p) return;
  // Only warriors that went to the supply can be placed (Revenge puts defending Cult warriors in the Acolytes box).
  let n = removedWarriors;
  if (faction === 'lizard' && p.seatKind === 'bot') n -= 1;
  else if (faction === 'lizard' && isDefending) n = 0;
  // Field Hospitals rescues the same warriors: don't offer both for one removal.
  if (faction === 'marquise' && state.pendingPrompts.some((pr) => pr.kind === 'fieldHospitals' && pr.clearingId === clearingId)) return;
  if (faction === 'marquise' && p.seatKind === 'ai' && state.log[state.log.length - 1]?.text.startsWith('Field Hospitals!')) return;
  n = Math.min(n, p.warriorsInSupply);
  if (n <= 0 || !canPlaceInClearing(state, faction, mh.id)) return;
  if (p.seatKind === 'human') {
    state.pendingPrompts.push({
      id: `mousehold_${faction}_${clearingId}_${state.log.length}_${state.pendingPrompts.length}`,
      kind: 'landmarkMousehold',
      faction,
      clearingId: mh.id,
      count: n,
      promptText: `Mousehold: place your ${n} removed warrior(s) at Mousehold (clearing ${mh.id})?`,
      options: [
        { key: 'place', label: `Place ${n} warrior(s) at Mousehold` },
        { key: 'decline', label: 'No, leave them in the supply' },
      ],
      defaultChoice: 'place',
    });
    return;
  }
  mh.warriors[faction] = (mh.warriors[faction] ?? 0) + n;
  p.warriorsInSupply -= n;
  addLog(state, faction, `Mousehold: ${n} ${FACTIONS[faction].shortName} warrior(s) placed at Mousehold.`);
}

/**
 * Remove ALL enemy pieces from a clearing (used by Woodland Alliance Revolt 8.4.1,
 * Favor of the Foxes/Rabbits/Mice, Corvid Bomb 13.7.1, Scoundrel Scorched Earth V.6.2).
 * Includes Law 9.2.2.I Full Removal: Vagabond in the clearing damages 3 items!
 */
export function removeAllEnemyPiecesInClearing(
  state: GameState,
  clearingId: number,
  actorFaction: FactionId,
  /** Shared across clearings when one effect clears several (e.g. Favor cards), so Price of Failure fires once (12.2.3). */
  event: RemovalEvent = {},
): void {
  const c = state.clearings[clearingId];
  if (!c) return;
  // 17.2.3 Governors: enemies of the Council cannot remove pieces at a Governing assembly (Favor, Revolt, Bomb...).
  if (isGovernorBlocking(state, actorFaction, clearingId)) return;

  // Enemy hireling pieces are removed too (Appendix H).
  removeEnemyHirelingPiecesInClearing(state, clearingId, actorFaction);

  for (const enemy of state.factions) {
    if (!areEnemies(state, actorFaction, enemy)) continue;

    if (enemy === 'vagabond' || enemy === 'vagabond2') {
      const vb = state.players[enemy];
      if (vb && vb.vagabondClearingOrForest === String(clearingId) && !event.vagabondDamageByCaller?.includes(enemy)) {
        damageVagabondItems(state, enemy, 3);
        addLog(state, enemy, `${FACTIONS[enemy].shortName} damaged 3 items from full clearing removal in clearing ${clearingId}.`);
      }
      continue;
    }

    if (event.bomb && state.players[enemy]?.seatKind === 'bot') {
      // Rootbotics 11.8.1: remove two pieces of each bot, warriors first (then tokens before buildings, 1.2.1)
      let left = 2 - removeWarriorsFromClearing(state, clearingId, enemy, Math.min(2, c.warriors[enemy] ?? 0), actorFaction);
      for (let i = c.tokens.length - 1; i >= 0 && left > 0; i--) {
        if (c.tokens[i]!.owner === enemy && removeTokenFromClearing(state, clearingId, i, actorFaction, { inBattle: false })) left -= 1;
      }
      for (let i = c.buildings.length - 1; i >= 0 && left > 0; i--) {
        if (c.buildings[i]!.owner === enemy && removeBuildingFromClearing(state, clearingId, i, actorFaction, false, event)) left -= 1;
      }
      continue;
    }

    const wCount = c.warriors[enemy] ?? 0;
    if (wCount > 0) {
      removeWarriorsFromClearing(state, clearingId, enemy, wCount, actorFaction);
    }

    // Note: Law 14.2.2 The Warlord cannot be removed outside of battle!
    if (enemy === 'knaves' && c.captains.length > 0) {
      c.captains = [];
    }

    for (let i = c.buildings.length - 1; i >= 0; i--) {
      if (c.buildings[i]!.owner === enemy) {
        removeBuildingFromClearing(state, clearingId, i, actorFaction, false, event);
      }
    }

    for (let i = c.tokens.length - 1; i >= 0; i--) {
      if (c.tokens[i]!.owner === enemy) {
        removeTokenFromClearing(state, clearingId, i, actorFaction, { inBattle: false });
      }
    }
  }
}

/**
 * 9.2.7 Taking Hits / 9.2.2.I Full Removal: damage up to `hits` undamaged items of the Vagabond.
 * `itemIds` are the items the Vagabond chose (validated); any remaining hits use the default order:
 * exhausted undamaged items first, then unexhausted ones (also the Vagabot rule, RB 7.2.5).
 * Returns the number of items damaged (remaining hits are ignored when no undamaged items remain).
 */
export function damageVagabondItems(state: GameState, vbFaction: FactionId, hits: number, itemIds: string[] = []): number {
  const vb = state.players[vbFaction];
  if (!vb || hits <= 0) return 0;
  if (new Set(itemIds).size !== itemIds.length) throw new Error('Choose each item to damage only once (9.2.7).');
  if (itemIds.length > hits) throw new Error(`Choose at most ${hits} item(s) to damage (9.2.7).`);
  let damaged = 0;
  for (const id of itemIds) {
    const it = vb.vagabondItems.find((x) => x.id === id);
    if (!it || it.damaged) throw new Error('Only your own undamaged items can be damaged (9.2.7).');
    it.damaged = true;
    damaged += 1;
  }
  const undamaged = vb.vagabondItems
    .filter((it) => !it.damaged)
    .sort((a, b) => Number(b.exhausted) - Number(a.exhausted));

  for (const it of undamaged) {
    if (damaged >= hits) break;
    it.damaged = true;
    damaged += 1;
  }
  return damaged;
}

export function countVagabondUndamagedSwords(vb: PlayerState): number {
  if (vb.seatKind === 'bot') {
    const undamagedCount = vb.vagabondItems.filter((it) => !it.damaged).length;
    if (undamagedCount >= 9) return 3;
    if (undamagedCount >= 6) return 2;
    return 1;
  }
  return vb.vagabondItems.filter((it) => !it.damaged && it.type === 'sword').length;
}

export function countVagabondTrackItems(vb: PlayerState, type: 'tea' | 'coins' | 'bag'): number {
  return Math.min(
    3,
    vb.vagabondItems.filter((it) => !it.damaged && !it.exhausted && it.type === type).length,
  );
}

export function getHundredsCommand(p: PlayerState): number {
  const n = p.hoardCommand.length;
  if (n === 0) return 1;
  if (n <= 2) return 2;
  if (n === 3) return 3;
  return 4;
}

export function getHundredsProwess(p: PlayerState): number {
  const n = p.hoardProwess.length;
  if (n === 0) return 1;
  if (n <= 2) return 2;
  if (n === 3) return 3;
  return 4;
}

export function gainItemForFaction(
  state: GameState,
  faction: FactionId,
  item: ItemType,
  scoreCraftVp = 0,
): void {
  const p = state.players[faction];
  if (!p) return;

  if (faction === 'vagabond' || faction === 'vagabond2') {
    p.vagabondItems.push({
      id: `vb_item_${item}_${state.log.length}_${p.vagabondItems.length}`,
      type: item,
      exhausted: false,
      damaged: false,
      origin: 'crafted',
    });
    if (scoreCraftVp > 0) {
      // Crafting path: listed points + extra crafting points, then "whenever a player crafts an item" triggers.
      scoreVp(state, faction, scoreCraftVp + craftedItemExtraVp(state, faction), `crafted ${item}`);
      triggerItemCraftedEffects(state, faction);
    }
    return;
  }

  if (faction === 'knaves') {
    p.stashItems.push({
      id: `knave_item_${item}_${state.log.length}_${p.stashItems.length}`,
      type: item,
      faceUp: true,
    });
    if (scoreCraftVp > 0) {
      // Crafting path: listed points + extra crafting points, then "whenever a player crafts an item" triggers.
      scoreVp(state, faction, scoreCraftVp + craftedItemExtraVp(state, faction), `crafted ${item}`);
      triggerItemCraftedEffects(state, faction);
    }
    return;
  }

  if (faction === 'hundreds') {
    // 14.2.4.I Gaining Items into Hoard
    const isCommand = item === 'boot' || item === 'bag' || item === 'coins';
    const track = isCommand ? p.hoardCommand : p.hoardProwess;
    if (track.length < 4) {
      // Duplicate item types are allowed: the item takes the leftmost empty space of its track.
      const beforeCommand = getHundredsCommand(p);
      const beforeProwess = getHundredsProwess(p);
      track.push(item);
      // 14.5 Command/Prowess are read live: an item gained mid-Daylight adds actions at once.
      if (state.turnPhase === 'daylight' && state.factions[state.activePlayerIndex] === 'hundreds') {
        p.commandRemaining = Math.max(0, p.commandRemaining + getHundredsCommand(p) - beforeCommand);
        p.advanceRemaining = Math.max(0, p.advanceRemaining + getHundredsProwess(p) - beforeProwess);
      }
    } else {
      // Track full: permanently remove the gained item OR any item on that track, and score 1 VP.
      scoreVp(state, 'hundreds', 1, 'Hoard overflow');
      const others = [...new Set(track)].filter((x) => x !== item);
      if (p.seatKind === 'human' && others.length > 0) {
        state.pendingPrompts.push({
          id: `hoard_overflow_${item}_${state.log.length}`,
          kind: 'hundredsHoardOverflow',
          faction: 'hundreds',
          module: 'hundreds',
          promptText: `Hoard ${isCommand ? 'Command' : 'Prowess'} track is full: remove the gained ${item} or an item on that track permanently (14.2.4.I).`,
          options: [
            { key: 'gained', label: `Remove the gained ${item}` },
            ...others.map((x) => ({ key: x, label: `Remove a ${x} (keep the ${item})` })),
          ],
          defaultChoice: 'gained',
          data: { item },
        });
      }
    }
    // 14.2.3 Contempt for Trade: when called as a craft (scoreCraftVp > 0) the Hundreds score no listed
    // points but still score extra crafting points (Master Engravers, Legendary Forge) and trigger
    // Murine Brokers. (The engine's craft path, engine.ts `resolveItemCraft`, passes 0 and does this itself.)
    if (scoreCraftVp > 0) {
      const extra = craftedItemExtraVp(state, faction);
      if (extra > 0) scoreVp(state, faction, extra, `crafted ${item} (extra crafting points)`);
      triggerItemCraftedEffects(state, faction);
    }
    return;
  }

  p.craftedItems.push(item as CraftableItemType);

  // Law 7.2.3 Disdain for Trade (Eyrie) & Clockwork 1.1.2:
  let vp = scoreCraftVp;
  if (p.seatKind === 'bot' && vp > 0) {
    vp = 1;
  } else if (faction === 'eyrie' && p.eyrieLeader !== 'builder' && vp > 0) {
    vp = 1;
  }

  // Extra crafting points (Master Engravers, Legendary Forge) — only on the crafting path (scoreCraftVp > 0).
  if (scoreCraftVp > 0) vp += craftedItemExtraVp(state, faction);

  if (vp > 0) {
    scoreVp(state, faction, vp, `crafted ${item}`);
  }

  if (scoreCraftVp > 0) triggerItemCraftedEffects(state, faction);
}

/**
 * Extra crafting points scored whenever `faction` crafts an item, on top of (or instead of) the
 * listed points: Master Engravers (+1) and the Legendary Forge (+1). These still apply under
 * Disdain for Trade (7.2.3), Contempt for Trade (14.2.3) and Filch (18.5.1.III).
 * The engine's crafting path (engine.ts `resolveItemCraft`) uses this for every faction.
 */
export function craftedItemExtraVp(state: GameState, faction: FactionId): number {
  const p = state.players[faction];
  if (!p) return 0;
  let extra = 0;
  if (p.playArea.includes('ep_master_engravers')) extra += 1;
  if (state.legendaryForgeClearingId && hasFactionPieceInClearing(state, faction, state.legendaryForgeClearingId)) {
    extra += 1;
  }
  return extra;
}

/**
 * "Whenever a player crafts an item" triggers for other players: Murine Brokers (draw 1 card).
 * (Hireling effects such as Mole Artisans belong here too.)
 */
export function triggerItemCraftedEffects(state: GameState, faction: FactionId): void {
  for (const other of state.factions) {
    if (other !== faction && state.players[other]?.playArea.includes('ep_murine_brokers')) {
      drawCards(state, other, 1);
      addLog(state, other, `Murine Brokers: ${FACTIONS[other].shortName} drew 1 card.`);
    }
  }
  // Mole Artisans (demoted Sunward Expedition hireling): "Controller: Whenever you craft an item, draw 1 card."
  if (controlsHireling(state, faction, 'sunwardExpedition', 'demoted')) {
    drawCards(state, faction, 1);
    addLog(state, faction, `Mole Artisans: ${FACTIONS[faction].shortName} drew 1 card for crafting an item.`);
  }
}

export function getEyrieCurrentDecreeColumn(p: PlayerState): DecreeColumn | null {
  const columns: DecreeColumn[] = ['recruit', 'move', 'battle', 'build'];
  for (const col of columns) {
    if (p.decreeResolved[col].length < p.decree[col].length) {
      return col;
    }
  }
  return null;
}

export function triggerEyrieTurmoil(state: GameState): void {
  const p = state.players.eyrie;
  if (!p) return;

  // 7.7.1 Step 1: Humiliate - Lose 1 VP per bird card (including Loyal Viziers) on the Decree
  let birdCount = 0;
  for (const col of ['recruit', 'move', 'battle', 'build'] as const) {
    for (const cid of p.decree[col]) {
      if (ALL_CARDS[cid]?.suit === 'bird') birdCount += 1;
    }
  }
  if (birdCount > 0) {
    scoreVp(state, 'eyrie', -birdCount, 'Turmoil Humiliate');
  }

  // 7.7.2 Step 2: Purge - Discard all cards on the Decree except Loyal Viziers
  for (const col of ['recruit', 'move', 'battle', 'build'] as const) {
    for (const cid of p.decree[col]) {
      if (cid !== 'vizier_1' && cid !== 'vizier_2') {
        discardCard(state, cid);
      }
    }
    p.decree[col] = [];
    p.decreeResolved[col] = [];
  }

  if (p.seatKind === 'bot') {
    p.decree.build.push('vizier_1', 'vizier_2');
    addLog(state, 'eyrie', 'Electric Eyrie fell into TURMOIL! Purged Decree and ended Daylight.');
    return;
  }

  // 7.7.3 Step 3: Depose — flip the current leader face down and set it aside; the Eyrie then
  // chooses a new leader from those face up (prompt answered in the Eyrie module, which also
  // tucks the Loyal Viziers and takes 7.7.4 Rest).
  const deposed = p.eyrieLeader;
  p.eyrieLeader = null;
  // 7.7.3.I A New Clutch: if none are face up, flip them all face up (including the one just deposed).
  if (p.availableLeaders.length === 0) {
    p.availableLeaders = ['builder', 'charismatic', 'commander', 'despot'];
    addLog(state, 'eyrie', 'A New Clutch: all Eyrie leaders were flipped face up.');
  }
  const preference = ['commander', 'despot', 'builder', 'charismatic'] as const;
  state.pendingPrompts.push({
    id: `eyrie_depose_${state.log.length}`,
    kind: 'eyrieDepose',
    faction: 'eyrie',
    module: 'eyrie',
    promptText: `Turmoil! ${deposed ? `${EYRIE_LEADERS[deposed].name} was deposed. ` : ''}Choose a new Eyrie leader (7.7.3).`,
    options: p.availableLeaders.map((l) => ({
      key: l,
      label: `${EYRIE_LEADERS[l].name} — ${EYRIE_LEADERS[l].description}`,
    })),
    defaultChoice: preference.find((l) => p.availableLeaders.includes(l)),
  });

  addLog(state, 'eyrie', `Eyrie Dynasties fell into TURMOIL!${deposed ? ` ${EYRIE_LEADERS[deposed].name} was deposed.` : ''}`);
}
