import {
  ALL_CARDS,
  EYRIE_LEADERS,
  FACTIONS,
} from './cards';
import { MAP_SPECS } from './maps';
import { rngInt, shuffleWithRng } from './rng';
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
  return Math.max(0, clearing.slots + extra - clearing.buildings.length - ruinOccupied - scorched);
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

    // Controlled Hireling warriors
    if (!forDominance) {
      for (const h of state.hirelings) {
        if (h.controller === f) {
          total += c.hirelingWarriors[h.id] ?? 0;
        }
      }
    }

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

  if (maxScore === 0) return null;
  if (leaders.length === 1) return leaders[0]!;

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
  if (
    faction !== 'corvid' &&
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
  const spec = MAP_SPECS[state.mapId];
  const inPaths = spec.paths.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (!inPaths) return false;
  if (!ignoreClosedPaths && isPathClosed(state, a, b)) return false;
  return true;
}

export function areClearingsConnectedByRiver(state: GameState, a: number, b: number): boolean {
  const spec = MAP_SPECS[state.mapId];
  return spec.riverLinks.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function getAdjacentClearings(
  state: GameState,
  clearingId: number,
  faction?: FactionId,
): number[] {
  const spec = MAP_SPECS[state.mapId];
  const isBot = faction ? state.players[faction]?.seatKind === 'bot' : false;
  const adj = new Set<number>();

  for (const [x, y] of spec.paths) {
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
      for (const [x, y] of spec.riverLinks) {
        if (x === clearingId) adj.add(y);
        if (y === clearingId) adj.add(x);
      }
    }

    // Foxburrow landmark: fox clearings are adjacent to Foxburrow while moving
    const fromC = state.clearings[clearingId];
    if (fromC?.landmarks.includes('foxburrow')) {
      for (const other of Object.values(state.clearings)) {
        if (other.id !== clearingId && getClearingSuits(state, other.id).includes('fox')) {
          adj.add(other.id);
        }
      }
    } else if (getClearingSuits(state, clearingId).includes('fox')) {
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
  const fromC = state.clearings[fromClearingId];
  const toC = state.clearings[toClearingId];
  if (!fromC || !toC) return false;

  // Scorched Earth blocks moving into destination
  if (toC.tokens.some((t) => t.type === 'scorched_earth')) return false;

  // Snare blocks enemy moving out of origin
  if (
    faction !== 'corvid' &&
    areEnemies(state, faction, 'corvid') &&
    fromC.tokens.some((t) => t.type === 'plot' && t.plotType === 'snare' && t.faceUp)
  ) {
    return false;
  }

  const p = state.players[faction];
  const isFerryMove =
    options?.useFerry &&
    state.ferryClearingId === fromClearingId &&
    !state.usedFerryThisTurn &&
    toC.isCoastal;

  const adj = getAdjacentClearings(state, fromClearingId, faction);
  if (!isFerryMove && !adj.includes(toClearingId)) return false;

  if (options?.ignoreRule) return true;

  // Nimble factions & Corvid Planners ignore rule
  if (
    faction === 'vagabond' ||
    faction === 'vagabond2' ||
    faction === 'corvid' ||
    faction === 'knaves' ||
    p?.playArea.includes('ep_corvid_planners')
  ) {
    return true;
  }

  // Swimmers (Riverfolk & Lilypad Diaspora) ignore rule when moving along a river
  if (
    (faction === 'riverfolk' || faction === 'diaspora') &&
    !isFerryMove &&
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
 * Draw cards from the shared deck (or top of the Pond if Lilypad Diaspora is in play and requested).
 * Automatically reshuffles discard pile (and Pond pile per 16.2.3.II) if deck is empty.
 */
export function drawCards(
  state: GameState,
  faction: FactionId,
  count: number,
  preferPondFirst = false,
): string[] {
  const p = state.players[faction];
  if (!p || count <= 0) return [];

  // Bot Poor Manual Dexterity: bots have no hand; if they would draw, ignore or handle per bot rules
  if (p.seatKind === 'bot') return [];

  const drawn: string[] = [];
  for (let i = 0; i < count; i++) {
    if (i === 0 && preferPondFirst && state.pondPile.length > 0) {
      const topPond = state.pondPile.pop()!;
      p.hand.push(topPond);
      drawn.push(topPond);
      continue;
    }
    if (state.deck.length === 0) {
      const pool = [...state.discardPile, ...state.pondPile];
      state.discardPile = [];
      state.pondPile = [];
      if (pool.length === 0) break;
      const [shuffled, nextRng] = shuffleWithRng(pool, state.rngState);
      state.deck = shuffled;
      state.rngState = nextRng;
    }
    const cardId = state.deck.shift();
    if (!cardId) break;
    p.hand.push(cardId);
    drawn.push(cardId);
  }
  return drawn;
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

  // Check Hireling thresholds (4, 8, 12) if hirelings are in play
  if (state.hirelings.length > 0 && p.vp > oldVp) {
    for (const thresh of [4, 8, 12] as const) {
      if (!state.hirelingThresholdsClaimed[thresh] && p.vp >= thresh) {
        const uncontrolled = state.hirelings.filter((h) => h.controller === null);
        if (uncontrolled.length > 0) {
          state.hirelingThresholdsClaimed[thresh] = true;
          state.pendingPrompts.push({
            id: `hireling_${thresh}_${state.log.length}`,
            kind: 'chooseHirelingFromSupply',
            faction,
            promptText: `You reached ${thresh} VP! Choose an uncontrolled Hireling to hire.`,
            options: uncontrolled.map((h) => ({ key: h.id, label: h.name })),
          });
        }
      }
    }
  }

  checkVictory(state);
}

export function checkVictory(state: GameState): boolean {
  if (state.phase === 'gameOver') return true;

  for (const f of state.factions) {
    const p = state.players[f];
    if (!p) continue;
    if (!p.activatedDominance && !p.coalitionWith && p.vp >= 30) {
      state.phase = 'gameOver';
      state.winner = f;
      const coalitionPartner = state.factions.find((other) => state.players[other]?.coalitionWith === f) ?? null;
      state.coWinner = coalitionPartner;
      state.winReason = `${FACTIONS[f].name} reached ${p.vp} Victory Points!`;
      addLog(
        state,
        f,
        `VICTORY! ${FACTIONS[f].name} wins with ${p.vp} VP${coalitionPartner ? ` in coalition with ${FACTIONS[coalitionPartner].name}` : ''}!`,
      );
      return true;
    }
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
    state.phase = 'gameOver';
    state.winner = faction;
    const coalitionPartner = state.factions.find((other) => state.players[other]?.coalitionWith === faction) ?? null;
    state.coWinner = coalitionPartner;
    state.winReason = `${FACTIONS[faction].name} achieved ${suit.toUpperCase()} Dominance!`;
    addLog(state, faction, `DOMINANCE VICTORY! ${FACTIONS[faction].name} wins by ${suit.toUpperCase()} Dominance!`);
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

  // Clockwork Automated Alliance (6.2.3)
  if (alliance.seatKind === 'bot') {
    const matchingIdx = actor.hand.findIndex((cid) => {
      const def = ALL_CARDS[cid];
      return def && cardMatchesClearing(state, def.suit, clearingId, true);
    });
    if (matchingIdx >= 0) {
      const [cid] = actor.hand.splice(matchingIdx, 1);
      if (cid) discardCard(state, cid);
      addLog(state, actorFaction, `Automated Outrage (${reason} clearing ${clearingId}): ${FACTIONS[actorFaction].shortName} discarded a matching card.`);
    } else {
      scoreVp(state, 'alliance', 1, 'Automated Outrage');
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
): BuildingType | null {
  const c = state.clearings[clearingId];
  if (!c || buildingIndex < 0 || buildingIndex >= c.buildings.length) return null;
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
          const excess = owner.supporters.splice(5);
          for (const sid of excess) discardCard(state, sid);
        }
        addLog(state, 'alliance', `Alliance ${baseSuit} base was removed! Lost ${lostOfficers} officers and matching supporters.`);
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
        // 12.2.3 The Price of Failure
        if (owner.swayedMinisters.length > 0) {
          const rankOrder: Record<string, number> = {
            duchess: 3, baron: 3, earl: 3,
            brigadier: 2, banker: 2, mayor: 2,
            foremole: 1, captain: 1, marshal: 1,
          };
          owner.swayedMinisters.sort((x, y) => (rankOrder[y] ?? 0) - (rankOrder[x] ?? 0));
          const lostMin = owner.swayedMinisters.shift()!;
          addLog(state, 'duchy', `Price of Failure! Duchy lost minister ${lostMin} and its crown permanently.`);
        }
        discardRandomCardFromHand(state, 'duchy');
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
      // 11.2.5.I Trade Disruption: remove half of funds rounded up, remove trade post permanently
      if (owner) {
        const halfFunds = Math.ceil(owner.funds.length / 2);
        const removedFunds = owner.funds.splice(0, halfFunds);
        for (const fOwner of removedFunds) {
          if (state.players[fOwner]) state.players[fOwner].warriorsInSupply += 1;
        }
      }
      break;
    }
    case 'tunnel':
      if (owner) owner.tunnelsInSupply += 1;
      break;
    case 'plot': {
      if (owner && t.plotType) {
        owner.plotsInSupply.push(t.plotType);
        // 13.7.4 Raid: place 1 warrior in each adjacent clearing unless removed by Exposure
        if (t.plotType === 'raid' && !options?.byExposure) {
          for (const adjId of getAdjacentClearings(state, clearingId, 'corvid')) {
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
        const adjForest = Object.values(state.forests).find((f) => f.adjacentClearings.includes(clearingId)) ?? Object.values(state.forests)[0];
        if (adjForest) adjForest.relics.push(t.relic);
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
        // 18.2.7 Run Away: place 1 Skunk in an adjacent forest
        if (removerFaction && removerFaction !== 'knaves' && owner.warriorsInSupply > 0) {
          const adjForest = Object.values(state.forests).find((f) => f.adjacentClearings.includes(clearingId));
          if (adjForest) {
            adjForest.skunks += 1;
            owner.warriorsInSupply -= 1;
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
  if (!diaspora || enemyFaction === 'diaspora') return;
  let flippedCount = 0;
  for (const c of Object.values(state.clearings)) {
    if (!hasFactionPieceInClearing(state, enemyFaction, c.id)) continue;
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

  // Law 10.2.3 Revenge (Lizard Cult): defending Cult warriors removed in battle go to Acolytes box
  if (targetFaction === 'lizard' && options?.isDefendingInBattle) {
    targetPlayer.acolytes += regularRemoved;
  } else if (targetFaction === 'lizard' && targetPlayer.seatKind === 'bot') {
    // 8.2.2 Robot Revenge: place 1 in Acolytes box
    targetPlayer.acolytes += 1;
    targetPlayer.warriorsInSupply += Math.max(0, regularRemoved - 1);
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

  // Law 9.2.9.III Hostile Status & Infamy for Vagabond
  if (
    removerFaction &&
    (removerFaction === 'vagabond' || removerFaction === 'vagabond2') &&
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

  // Mousehold landmark: if warriors are removed in battle from another mouse clearing, may place at Mousehold
  if (options?.inBattle) {
    const mouseholdClearing = Object.values(state.clearings).find((cl) => cl.landmarks.includes('mousehold'));
    if (
      mouseholdClearing &&
      mouseholdClearing.id !== clearingId &&
      getClearingSuits(state, clearingId).includes('mouse') &&
      targetPlayer.warriorsInSupply >= regularRemoved
    ) {
      mouseholdClearing.warriors[targetFaction] = (mouseholdClearing.warriors[targetFaction] ?? 0) + regularRemoved;
      targetPlayer.warriorsInSupply -= regularRemoved;
      addLog(state, targetFaction, `Mousehold: ${regularRemoved} ${FACTIONS[targetFaction].shortName} warrior(s) retreated to Mousehold.`);
    }
  }

  return removed;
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
): void {
  const c = state.clearings[clearingId];
  if (!c) return;

  for (const enemy of state.factions) {
    if (!areEnemies(state, actorFaction, enemy)) continue;

    if (enemy === 'vagabond' || enemy === 'vagabond2') {
      const vb = state.players[enemy];
      if (vb && vb.vagabondClearingOrForest === String(clearingId)) {
        damageVagabondItems(state, enemy, 3);
        addLog(state, enemy, `${FACTIONS[enemy].shortName} damaged 3 items from full clearing removal in clearing ${clearingId}.`);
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
        removeBuildingFromClearing(state, clearingId, i, actorFaction, false);
      }
    }

    for (let i = c.tokens.length - 1; i >= 0; i--) {
      if (c.tokens[i]!.owner === enemy) {
        removeTokenFromClearing(state, clearingId, i, actorFaction, { inBattle: false });
      }
    }
  }
}

export function damageVagabondItems(state: GameState, vbFaction: FactionId, hits: number): number {
  const vb = state.players[vbFaction];
  if (!vb || hits <= 0) return 0;
  let damaged = 0;
  // Damage exhausted undamaged items first, then unexhausted undamaged items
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
    if (scoreCraftVp > 0) scoreVp(state, faction, scoreCraftVp, `crafted ${item}`);
    return;
  }

  if (faction === 'knaves') {
    p.stashItems.push({
      id: `knave_item_${item}_${state.log.length}_${p.stashItems.length}`,
      type: item,
      faceUp: true,
    });
    if (scoreCraftVp > 0) scoreVp(state, faction, scoreCraftVp, `crafted ${item}`);
    return;
  }

  if (faction === 'hundreds') {
    // 14.2.4.I Gaining Items into Hoard
    const isCommand = item === 'boot' || item === 'bag' || item === 'coins';
    const track = isCommand ? p.hoardCommand : p.hoardProwess;
    if (track.length < 4 && !track.includes(item)) {
      track.push(item);
    } else {
      // If track cannot hold it, remove permanently and score 1 VP
      scoreVp(state, 'hundreds', 1, 'Hoard overflow');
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

  // Master Engravers (+1 VP when crafting an item)
  if (scoreCraftVp > 0 && p.playArea.includes('ep_master_engravers')) {
    vp += 1;
  }

  // Legendary Forge landmark (+1 VP when crafting an item)
  if (
    scoreCraftVp > 0 &&
    state.legendaryForgeClearingId &&
    hasFactionPieceInClearing(state, faction, state.legendaryForgeClearingId)
  ) {
    vp += 1;
  }

  if (vp > 0) {
    scoreVp(state, faction, vp, `crafted ${item}`);
  }

  // Murine Brokers: any other player with ep_murine_brokers draws 1 card
  if (scoreCraftVp > 0) {
    for (const other of state.factions) {
      if (other !== faction && state.players[other]?.playArea.includes('ep_murine_brokers')) {
        drawCards(state, other, 1);
        addLog(state, other, `Murine Brokers: ${FACTIONS[other].shortName} drew 1 card.`);
      }
    }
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

  // 7.7.3 Step 3: Depose
  if (p.availableLeaders.length === 0) {
    p.availableLeaders = ['builder', 'charismatic', 'commander', 'despot'].filter((l) => l !== p.eyrieLeader) as typeof p.availableLeaders;
  }
  const nextLeader = p.availableLeaders.shift() ?? 'commander';
  p.eyrieLeader = nextLeader;
  const vizCols = EYRIE_LEADERS[nextLeader].viziers;
  p.decree[vizCols[0]].push('vizier_1');
  p.decree[vizCols[1]].push('vizier_2');

  addLog(state, 'eyrie', `Eyrie Dynasties fell into TURMOIL! Appointed new leader: ${EYRIE_LEADERS[nextLeader].name}.`);
}
