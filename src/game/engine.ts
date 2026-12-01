import { runClockworkBotPhase } from './bots';
import {
  ALL_CARDS,
  ALL_QUESTS,
  ALLIANCE_SYMPATHY_COST,
  ALLIANCE_SYMPATHY_VP,
  COUNCIL_OVERSEE_VP,
  DUCHY_MINISTERS,
  EXILES_DECK_CARDS,
  EYRIE_LEADERS,
  EYRIE_ROOST_VP,
  FACTIONS,
  FROG_DECK_CARDS,
  HIRELING_DEFS,
  HUNDREDS_MOODS,
  HUNDREDS_OPPRESS_VP,
  KNAVE_CAPTAINS,
  LIZARD_GARDEN_SCORE_VP,
  MARQUISE_BUILDING_COST,
  MARQUISE_RECRUITER_VP,
  MARQUISE_SAWMILL_VP,
  MARQUISE_WORKSHOP_VP,
  QUEST_DECK,
  STANDARD_DECK_CARDS,
  VAGABOND_CHARACTERS,
} from './cards';
import {
  canInitiateBattle,
  resolveAttackerFoilChoice,
  resolveDefenderAmbushChoice,
  startBattle,
} from './combat';
import { createMapGraph, MAP_SPECS } from './maps';
import { rngInt, rollControlDie, rollMobDie, shuffleWithRng } from './rng';
import {
  addLog,
  addSupporterCard,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  cardMatchesSuit,
  checkDominanceAtBirdsongStart,
  countConnectedWood,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  countVagabondTrackItems,
  discardCard,
  discardRandomCardFromHand,
  drawCards,
  gainItemForFaction,
  getAdjacentClearings,
  getClearingBaseSuit,
  getClearingRuler,
  getClearingSuits,
  getEyrieCurrentDecreeColumn,
  getHundredsCommand,
  getHundredsProwess,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  openBuildingSlots,
  recordTimeline,
  removeAllEnemyPiecesInClearing,
  removeBuildingFromClearing,
  removeConnectedWood,
  removeTokenFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
  triggerEyrieTurmoil,
  triggerOutrage,
} from './rules';
import type {
  Action,
  ActiveHireling,
  BaseSuit,
  ClearingSuit,
  CreateGameOptions,
  FactionId,
  GameState,
  HirelingId,
  ItemType,
  KnaveCaptainId,
  MoodId,
  PlayerState,
  RelicToken,
  RelicType,
  TurnPhase,
  VagabondCharacterId,
} from './types';

function createEmptyPlayer(
  seat: CreateGameOptions['seats'][number],
  seatIndex: number,
  allFactions: FactionId[],
): PlayerState {
  const faction = seat.faction;
  const vbChar: VagabondCharacterId =
    seat.vagabondCharacter ?? (faction === 'vagabond2' ? 'vagrant' : 'thief');
  const eyrieLeader = seat.eyrieLeader ?? 'commander';
  const knaveCaps: KnaveCaptainId[] = seat.knaveCaptains ?? ['jailor', 'gladiator', 'cheat'];

  const relationships: Partial<Record<FactionId, 'hostile' | 0 | 1 | 2 | 3>> = {};
  if (faction === 'vagabond' || faction === 'vagabond2') {
    for (const f of allFactions) {
      if (f !== 'vagabond' && f !== 'vagabond2') {
        relationships[f] = 0;
      }
    }
  }

  const startWarriorsMap: Record<FactionId, number> = {
    marquise: 25,
    eyrie: 20,
    alliance: 10,
    vagabond: 0,
    vagabond2: 0,
    lizard: 25,
    riverfolk: 15,
    duchy: 20,
    corvid: 15,
    hundreds: 20,
    keepers: 15,
    diaspora: 20,
    council: 20,
    knaves: 10,
  };

  return {
    faction,
    name: seat.name || FACTIONS[faction].shortName,
    seatIndex,
    seatKind: seat.seatKind,
    botDifficulty: seat.botDifficulty ?? 'default',
    vp: 0,
    hand: [],
    playArea: [],
    usedPersistentThisTurn: [],
    craftedItems: [],
    activatedDominance: null,
    coalitionWith: null,
    warriorsInSupply: startWarriorsMap[faction],
    homelandClearings: [],
    setupDone: false,

    // Marquise
    woodInSupply: 8,
    sawmillsBuilt: 0,
    workshopsBuilt: 0,
    recruitersBuilt: 0,
    keepClearingId: null,
    recruitedThisTurn: false,
    actionsRemaining: 0,
    marchMovesRemaining: 0,

    // Eyrie
    eyrieLeader,
    availableLeaders: (['builder', 'charismatic', 'commander', 'despot'] as const).filter(
      (l) => l !== eyrieLeader,
    ),
    decree: { recruit: [], move: [], battle: [], build: [] },
    decreeResolved: { recruit: [], move: [], battle: [], build: [] },
    decreeCardsAddedThisTurn: 0,
    decreeBirdAddedThisTurn: false,
    roostsBuilt: 0,

    // Woodland Alliance
    supporters: [],
    officers: 0,
    sympathyPlaced: 0,
    basesBuilt: { fox: false, rabbit: false, mouse: false },
    militaryOpsRemaining: 0,

    // Vagabond
    vagabondCharacter: faction === 'vagabond' || faction === 'vagabond2' ? vbChar : null,
    vagabondClearingOrForest: 'F1',
    vagabondItems:
      faction === 'vagabond' || faction === 'vagabond2'
        ? VAGABOND_CHARACTERS[vbChar].startingItems.map((type, idx) => ({
            id: `${faction}_start_${type}_${idx}`,
            type,
            exhausted: false,
            damaged: false,
            origin: 'S',
          }))
        : [],
    relationships,
    aidsThisTurn: {},
    completedQuests: [],
    slippedThisTurn: false,
    specialUsedThisTurn: false,

    // Lizard Cult
    acolytes: 0,
    outcastSuit: 'fox',
    outcastHated: false,
    gardensBuilt: { fox: 0, rabbit: 0, mouse: 0 },
    revealedCards: [],
    scoredSuitsThisTurn: [],

    // Riverfolk Company
    funds: [],
    payments: [],
    committed: [],
    tradePostsBuilt: {
      fox: [false, false, false],
      rabbit: [false, false, false],
      mouse: [false, false, false],
    },
    tradePostsDestroyed: {
      fox: [false, false, false],
      rabbit: [false, false, false],
      mouse: [false, false, false],
    },
    serviceCosts: { handCard: 2, riverboats: 2, mercenaries: 2 },
    servicesBoughtThisTurn: 0,
    hasRiverboatsThisTurn: false,
    hasMercenariesThisTurn: false,

    // Underground Duchy
    burrowWarriors: 0,
    tunnelsInSupply: 3,
    citadelsBuilt: 0,
    marketsBuilt: 0,
    swayedMinisters: [],
    usedMinistersThisTurn: [],
    crownsRemaining: { squire: 3, noble: 3, lord: 3 },
    swayedThisTurn: false,

    // Corvid Conspiracy
    plotsInSupply: ['bomb', 'bomb', 'snare', 'snare', 'extortion', 'extortion', 'raid', 'raid'],
    plotsPlacedThisTurn: 0,
    corvidRecruitedThisTurn: false,
    exertedThisTurn: false,

    // Lord of the Hundreds
    mood: 'stubborn',
    hoardCommand: [],
    hoardProwess: [],
    strongholdsBuilt: 0,
    mobsInSupply: 5,
    commandRemaining: 1,
    advanceRemaining: 1,

    // Keepers in Iron
    waystationsInSupply: [
      { front: 'figure', back: 'jewelry' },
      { front: 'tablet', back: 'figure' },
      { front: 'jewelry', back: 'tablet' },
    ],
    retinue: {
      move: ['retainer_1'],
      battleDelve: ['retainer_2'],
      moveRecover: ['retainer_3'],
    },
    retinueUsedThisTurn: { move: [], battleDelve: [], moveRecover: [] },
    recoveredRelics: { figure: [], tablet: [], jewelry: [] },
    encampedClearingsThisTurn: [],
    decampedClearingsThisTurn: [],

    // Lilypad Diaspora
    enclavesInSupply: 12,
    ralliedOrReconciledThisTurn: false,
    integratedThisTurn: false,
    negotiatedThisTurn: false,

    // Twilight Council
    assembliesInSupply: 6,
    loyalists: 0,
    inspiredThisTurn: false,
    adjournedThisTurn: false,

    // Knaves of the Deepwood
    chosenCaptains: knaveCaps,
    retiredCaptains: [],
    actingCaptain: null,
    stashItems:
      faction === 'knaves'
        ? knaveCaps.flatMap((capId, cIdx) =>
            KNAVE_CAPTAINS[capId].startingItems.map((type, iIdx) => ({
              id: `knave_start_${cIdx}_${iIdx}_${type}`,
              type,
              faceUp: true,
            })),
          )
        : [],
    acclaimInSupply: 8,
    filchedThisTurn: false,
    captainSpecialUsedThisTurn: false,
    protectedAcclaimClearingsThisTurn: [],
  };
}

export function createGame(options: CreateGameOptions): GameState {
  const seed = options.seed ?? 12345;
  let rngState = seed | 0;
  const mapId = options.mapId ?? 'autumn';
  const deckId = options.deckId ?? 'standard';
  const setupMode = options.setupMode ?? 'standard';

  const mapSpec = MAP_SPECS[mapId];
  let suitAssignment: Record<number, BaseSuit> | undefined;
  if (mapSpec.randomSuits) {
    const suitsPool: BaseSuit[] = [
      'fox', 'fox', 'fox', 'fox',
      'rabbit', 'rabbit', 'rabbit', 'rabbit',
      'mouse', 'mouse', 'mouse', 'mouse',
    ];
    const [shuffledSuits, nextRng] = shuffleWithRng(suitsPool, rngState);
    rngState = nextRng;
    suitAssignment = {};
    mapSpec.clearings.forEach((c, idx) => {
      suitAssignment![c.id] = shuffledSuits[idx]!;
    });
  }

  const { clearings, forests, closedPaths, ferryClearingId, passClearingId } = createMapGraph(
    mapId,
    suitAssignment,
  );

  const factions = options.seats.map((s) => s.faction);
  const players = {} as Record<FactionId, PlayerState>;
  options.seats.forEach((seat, idx) => {
    players[seat.faction] = createEmptyPlayer(seat, idx, factions);
  });

  // Build shared deck
  const baseCards = deckId === 'exiles' ? EXILES_DECK_CARDS : STANDARD_DECK_CARDS;
  let deckPool = baseCards.map((c) => c.id);
  if (factions.includes('diaspora')) {
    deckPool.push(...FROG_DECK_CARDS.map((c) => c.id));
  }
  // Remove dominance cards in 2-player games (Law 5.1.3 & 16.3.3)
  if (factions.length <= 2) {
    deckPool = deckPool.filter((cid) => ALL_CARDS[cid]?.kind !== 'dominance');
  }
  const [shuffledDeck, nextRng1] = shuffleWithRng(deckPool, rngState);
  rngState = nextRng1;

  // Quest deck
  const [shuffledQuests, nextRng2] = shuffleWithRng(
    QUEST_DECK.map((q) => q.id),
    rngState,
  );
  rngState = nextRng2;
  const activeQuests = shuffledQuests.splice(0, 3);

  // Populate ruins (5.1.4 & 9.3.4 & 9.7.1 & 14.3.3)
  const ruinClearingIds = Object.values(clearings)
    .filter((c) => c.hasRuinSlot)
    .map((c) => c.id);
  const ruinItemTypes: ItemType[] = ['boot', 'bag', 'hammer', 'sword'];
  const [shuffledRuinItems1, nextRng3] = shuffleWithRng(ruinItemTypes, rngState);
  rngState = nextRng3;
  const hasTwoVagabonds = factions.includes('vagabond') && factions.includes('vagabond2');
  let shuffledRuinItems2: ItemType[] = [];
  if (hasTwoVagabonds) {
    const [s2, nextRng4] = shuffleWithRng(ruinItemTypes, rngState);
    rngState = nextRng4;
    shuffledRuinItems2 = s2;
  }
  ruinClearingIds.forEach((cid, idx) => {
    const items: ItemType[] = [shuffledRuinItems1[idx % 4]!];
    if (hasTwoVagabonds) items.push(shuffledRuinItems2[idx % 4]!);
    clearings[cid]!.ruinItems = items;
  });

  // Landmarks
  let lostCityClearingId: number | null = null;
  let blackMarketClearingId: number | null = null;
  let legendaryForgeClearingId: number | null = null;
  let elderTreetopClearingId: number | null = null;
  if (options.useLandmarks && options.useLandmarks.length > 0) {
    const interiorClearings = Object.values(clearings)
      .filter((c) => !c.isCorner)
      .map((c) => c.id);
    options.useLandmarks.forEach((lm, idx) => {
      const targetCid = interiorClearings[idx % interiorClearings.length]!;
      if (!clearings[targetCid]!.landmarks.includes(lm)) {
        clearings[targetCid]!.landmarks.push(lm);
      }
      if (lm === 'lostCity') lostCityClearingId = targetCid;
      if (lm === 'blackMarket') blackMarketClearingId = targetCid;
      if (lm === 'legendaryForge') legendaryForgeClearingId = targetCid;
      if (lm === 'elderTreetop') elderTreetopClearingId = targetCid;
    });
  }

  // Hirelings (Law A.6)
  const hirelings: ActiveHireling[] = [];
  if (options.useHirelings) {
    const eligibleHirelings = (Object.keys(HIRELING_DEFS) as HirelingId[]).filter((hid) => {
      const assoc = HIRELING_DEFS[hid].associatedFaction;
      if (!assoc) return true;
      if (assoc === 'vagabond' && (factions.includes('vagabond') || factions.includes('vagabond2') || factions.includes('knaves'))) {
        return false;
      }
      return !factions.includes(assoc);
    });
    const [shuffledHirelings, nextRngH] = shuffleWithRng(eligibleHirelings, rngState);
    rngState = nextRngH;
    const chosen3 = shuffledHirelings.slice(0, 3);
    // Demote count: 2p -> 0 demoted, 3p -> 1 demoted, 4p -> 2 demoted, 5+p -> 3 demoted
    const demotedCount = Math.max(0, Math.min(3, factions.length - 2));
    chosen3.forEach((hid, idx) => {
      const isDemoted = idx < demotedCount;
      const def = HIRELING_DEFS[hid];
      hirelings.push({
        id: hid,
        name: isDemoted ? def.demotedName : def.promotedName,
        associatedFaction: def.associatedFaction,
        demoted: isDemoted,
        controller: null,
        controlMarkers: 0,
      });
      if (!isDemoted) {
        // Place initial hireling warriors on map
        const startCid = ((idx * 4) % 12) + 1;
        clearings[startCid]!.hirelingWarriors[hid] = 2;
      }
    });
  }

  const state: GameState = {
    version: 1,
    seed,
    rngState,
    mapId,
    deckId,
    setupMode,
    phase: 'playing',
    turnNumber: 1,
    activePlayerIndex: 0,
    turnPhase: 'birdsong',
    subStep: 'main',
    factions,
    players,
    clearings,
    forests,
    closedPaths,
    usedClosedPathThisTurn: false,
    ferryClearingId,
    usedFerryThisTurn: false,
    passClearingId,
    lostCityClearingId,
    blackMarketClearingId,
    blackMarketCards: [],
    legendaryForgeClearingId,
    elderTreetopClearingId,
    usedLandmarkThisTurn: false,
    deck: shuffledDeck,
    discardPile: [],
    lostSoulsPile: [],
    pondPile: [],
    availableDominance: [],
    questDeck: shuffledQuests,
    activeQuests,
    itemSupply: {
      boot: 2,
      bag: 2,
      crossbow: 1,
      hammer: 1,
      sword: 2,
      tea: 2,
      coins: 2,
    },
    hirelings,
    hirelingThresholdsClaimed: { 4: false, 8: false, 12: false },
    adsetPool: [],
    pendingPrompts: [],
    activeBattle: null,
    winner: null,
    coWinner: null,
    winReason: null,
    log: [],
    timeline: [],
  };

  if (blackMarketClearingId) {
    state.blackMarketCards = state.deck.splice(0, 3);
  }

  // Deal starting hands (3 cards each)
  for (const f of factions) {
    if (state.players[f].seatKind !== 'bot') {
      drawCards(state, f, 3);
    }
  }

  // Perform Faction Setups in official setup order (or ADSET order)
  const sortedForSetup = [...factions].sort(
    (a, b) => FACTIONS[a].letter.localeCompare(FACTIONS[b].letter),
  );
  const usedCornerClearings: number[] = [];

  for (const f of sortedForSetup) {
    performFactionSetup(state, f, usedCornerClearings);
  }

  addLog(
    state,
    factions[0]!,
    `Game started on ${MAP_SPECS[mapId].name} (${deckId === 'exiles' ? 'Exiles & Partisans' : 'Standard'} deck) with ${factions.map((f) => FACTIONS[f].shortName).join(', ')}.`,
  );

  startTurnPhase(state, 'birdsong');
  recordTimeline(state);
  return state;
}

function pickAvailableCorner(state: GameState, usedCorners: number[]): number {
  const corners = Object.values(state.clearings)
    .filter((c) => c.isCorner)
    .sort((a, b) => a.priority - b.priority);

  // Prefer corner opposite from an already-used starting corner clearing (Law 7.3.2, 10.3.2, 12.3.3, 14.3.2, 15.3.3)
  if (usedCorners.length > 0) {
    for (const usedId of usedCorners) {
      const oppId = state.clearings[usedId]?.oppositeCornerId;
      if (oppId && !usedCorners.includes(oppId) && canPlaceInClearing(state, 'eyrie', oppId)) {
        usedCorners.push(oppId);
        return oppId;
      }
    }
  }

  const unused = corners.find((c) => !usedCorners.includes(c.id));
  if (unused) {
    usedCorners.push(unused.id);
    return unused.id;
  }

  // Fallback to any edge clearing if >4 corner factions
  const edge = Object.values(state.clearings).find((c) => c.isEdge && !usedCorners.includes(c.id));
  const picked = edge?.id ?? 1;
  usedCorners.push(picked);
  return picked;
}

function performFactionSetup(state: GameState, faction: FactionId, usedCorners: number[]): void {
  const p = state.players[faction];
  if (!p) return;

  switch (faction) {
    case 'marquise': {
      // 6.3.2 Place Keep in corner clearing
      const keepCid = pickAvailableCorner(state, usedCorners);
      p.keepClearingId = keepCid;
      p.homelandClearings = [keepCid];
      const keepC = state.clearings[keepCid]!;
      keepC.tokens.push({ id: 'keep_token', owner: 'marquise', type: 'keep' });

      // 6.3.3 Garrison: 1 warrior in each clearing except opposite corner
      const oppCornerId = keepC.oppositeCornerId;
      for (const c of Object.values(state.clearings)) {
        if (c.id !== oppCornerId && p.warriorsInSupply > 0) {
          c.warriors.marquise = (c.warriors.marquise ?? 0) + 1;
          p.warriorsInSupply -= 1;
        }
      }
      if (p.seatKind === 'bot' && p.warriorsInSupply > 0) {
        keepC.warriors.marquise = (keepC.warriors.marquise ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }

      // 6.3.4 Place 1 sawmill, 1 workshop, 1 recruiter among keep clearing and adjacent clearings
      const adjIds = [keepCid, ...getAdjacentClearings(state, keepCid)];
      const startingBuildings: ('sawmill' | 'workshop' | 'recruiter')[] = ['sawmill', 'workshop', 'recruiter'];
      startingBuildings.forEach((bType, idx) => {
        const targetId =
          adjIds.find((cid, j) => j >= idx && openBuildingSlots(state.clearings[cid]!, state) > 0) ??
          adjIds.find((cid) => openBuildingSlots(state.clearings[cid]!, state) > 0) ??
          keepCid;
        state.clearings[targetId]!.buildings.push({
          id: `marq_start_${bType}`,
          owner: 'marquise',
          type: bType,
        });
      });
      p.sawmillsBuilt = 1;
      p.workshopsBuilt = 1;
      p.recruitersBuilt = 1;
      break;
    }

    case 'eyrie': {
      // 7.3.2 Place 1 roost and 6 warriors in a corner clearing
      const startCid = pickAvailableCorner(state, usedCorners);
      p.homelandClearings = [startCid];
      const c = state.clearings[startCid]!;
      c.buildings.push({ id: 'eyrie_start_roost', owner: 'eyrie', type: 'roost' });
      p.roostsBuilt = 1;
      c.warriors.eyrie = (c.warriors.eyrie ?? 0) + 6;
      p.warriorsInSupply -= 6;

      // 7.3.4 Tuck Loyal Viziers
      if (p.seatKind === 'bot') {
        p.decree.build.push('vizier_1', 'vizier_2');
      } else {
        const leader = p.eyrieLeader ?? 'commander';
        const [col1, col2] = EYRIE_LEADERS[leader].viziers;
        p.decree[col1].push('vizier_1');
        p.decree[col2].push('vizier_2');
      }
      break;
    }

    case 'alliance': {
      // 8.3.4 Draw 3 cards and place face down on Supporters stack
      if (p.seatKind !== 'bot') {
        for (let i = 0; i < 3; i++) {
          const cid = state.deck.shift();
          if (cid) p.supporters.push(cid);
        }
      }
      break;
    }

    case 'vagabond':
    case 'vagabond2': {
      // 9.3.2 Place Vagabond pawn in any forest
      const forestIds = Object.keys(state.forests);
      const pickedForest =
        faction === 'vagabond2' && forestIds.length > 1 ? forestIds[1]! : forestIds[0] ?? 'F1';
      p.vagabondClearingOrForest = pickedForest;
      break;
    }

    case 'lizard': {
      // 10.3.2 Place 4 warriors and 1 matching garden in a corner clearing, and 1 warrior in each adjacent clearing
      const startCid = pickAvailableCorner(state, usedCorners);
      p.homelandClearings = [startCid];
      const c = state.clearings[startCid]!;
      const suit = getClearingBaseSuit(state, startCid);
      c.buildings.push({
        id: 'lizard_start_garden',
        owner: 'lizard',
        type: `garden_${suit}`,
      });
      p.gardensBuilt[suit] = 1;
      c.warriors.lizard = (c.warriors.lizard ?? 0) + 4;
      p.warriorsInSupply -= 4;

      for (const adjId of getAdjacentClearings(state, startCid)) {
        if (canPlaceInClearing(state, 'lizard', adjId) && p.warriorsInSupply > 0) {
          state.clearings[adjId]!.warriors.lizard = (state.clearings[adjId]!.warriors.lizard ?? 0) + 1;
          p.warriorsInSupply -= 1;
        }
      }
      break;
    }

    case 'riverfolk': {
      // 11.3.2 Place 4 warriors in clearings touching the river, 3 warriors in Payments
      const riverClearings = Object.values(state.clearings)
        .filter((c) => c.isRiver && canPlaceInClearing(state, 'riverfolk', c.id))
        .map((c) => c.id);
      const pool = riverClearings.length > 0 ? riverClearings : [4, 7, 10, 11];
      for (let i = 0; i < 4 && p.warriorsInSupply > 0; i++) {
        const cid = pool[i % pool.length]!;
        state.clearings[cid]!.warriors.riverfolk = (state.clearings[cid]!.warriors.riverfolk ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }
      for (let i = 0; i < 3 && p.warriorsInSupply > 0; i++) {
        p.payments.push('riverfolk');
        p.warriorsInSupply -= 1;
      }
      break;
    }

    case 'duchy': {
      // 12.3.3 Place 2 warriors and 1 tunnel in a corner clearing, and 2 warriors in each adjacent clearing
      const startCid = pickAvailableCorner(state, usedCorners);
      p.homelandClearings = [startCid];
      const c = state.clearings[startCid]!;
      c.tokens.push({ id: 'duchy_start_tunnel', owner: 'duchy', type: 'tunnel' });
      p.tunnelsInSupply -= 1;
      c.warriors.duchy = (c.warriors.duchy ?? 0) + 2;
      p.warriorsInSupply -= 2;
      for (const adjId of getAdjacentClearings(state, startCid)) {
        if (canPlaceInClearing(state, 'duchy', adjId) && p.warriorsInSupply >= 2) {
          state.clearings[adjId]!.warriors.duchy = (state.clearings[adjId]!.warriors.duchy ?? 0) + 2;
          p.warriorsInSupply -= 2;
        }
      }
      break;
    }

    case 'corvid': {
      // 13.3.2 Scatter: Place 1 warrior in 1 clearing of each suit (fox, rabbit, mouse)
      for (const suit of ['fox', 'rabbit', 'mouse'] as const) {
        const target = Object.values(state.clearings).find(
          (c) => getClearingBaseSuit(state, c.id) === suit && canPlaceInClearing(state, 'corvid', c.id),
        );
        if (target && p.warriorsInSupply > 0) {
          target.warriors.corvid = (target.warriors.corvid ?? 0) + 1;
          p.warriorsInSupply -= 1;
        }
      }
      break;
    }

    case 'hundreds': {
      // 14.3.2 Garrison: Place warlord, 4 warriors, and 1 stronghold in a corner clearing
      const startCid = pickAvailableCorner(state, usedCorners);
      p.homelandClearings = [startCid];
      const c = state.clearings[startCid]!;
      c.warlord = true;
      c.warriors.hundreds = (c.warriors.hundreds ?? 0) + 4;
      p.warriorsInSupply -= 4;
      c.buildings.push({ id: 'hundreds_start_stronghold', owner: 'hundreds', type: 'stronghold' });
      p.strongholdsBuilt = 1;
      p.mood = 'stubborn';
      break;
    }

    case 'keepers': {
      // 15.3.1 & 15.3.4 Place 12 Relics into forests
      const relicPool: RelicToken[] = [];
      const values: (1 | 2 | 3)[] = [1, 2, 3, 3];
      for (const rType of ['figure', 'tablet', 'jewelry'] as const) {
        values.forEach((val, idx) => {
          relicPool.push({
            id: `relic_${rType}_${idx}_${val}`,
            type: rType,
            value: val,
            faceUp: false,
          });
        });
      }
      const [shuffledRelics, nextRng] = shuffleWithRng(relicPool, state.rngState);
      state.rngState = nextRng;

      // 15.3.3 Place 4 warriors in a corner clearing and 4 warriors in an adjacent edge clearing
      const startCid = pickAvailableCorner(state, usedCorners);
      const adjEdgeCid =
        getAdjacentClearings(state, startCid).find(
          (id) => state.clearings[id]?.isEdge && canPlaceInClearing(state, 'keepers', id),
        ) ??
        getAdjacentClearings(state, startCid)[0] ??
        startCid;

      p.homelandClearings = [startCid, adjEdgeCid];
      state.clearings[startCid]!.warriors.keepers = (state.clearings[startCid]!.warriors.keepers ?? 0) + 4;
      state.clearings[adjEdgeCid]!.warriors.keepers = (state.clearings[adjEdgeCid]!.warriors.keepers ?? 0) + 4;
      p.warriorsInSupply -= 8;

      const forestList = Object.values(state.forests);
      // 1 relic per forest first
      forestList.forEach((f) => {
        const r = shuffledRelics.shift();
        if (r) f.relics.push(r);
      });
      // Remaining relics in forests not adjacent to Keepers' starting clearings
      const farForests = forestList.filter(
        (f) => !f.adjacentClearings.includes(startCid) && !f.adjacentClearings.includes(adjEdgeCid),
      );
      const targetForests = farForests.length > 0 ? farForests : forestList;
      let fIdx = 0;
      while (shuffledRelics.length > 0) {
        const r = shuffledRelics.shift()!;
        targetForests[fIdx % targetForests.length]!.relics.push(r);
        fIdx += 1;
      }
      break;
    }

    case 'diaspora': {
      // 16.3.2 In a clearing on the river, place 5 warriors and 1 Peaceful enclave
      const riverClearing =
        Object.values(state.clearings).find((c) => c.isRiver && canPlaceInClearing(state, 'diaspora', c.id)) ??
        Object.values(state.clearings)[0]!;
      p.homelandClearings = [riverClearing.id];
      riverClearing.warriors.diaspora = (riverClearing.warriors.diaspora ?? 0) + 5;
      p.warriorsInSupply -= 5;
      riverClearing.tokens.push({
        id: 'diaspora_start_enclave',
        owner: 'diaspora',
        type: 'enclave_peaceful',
      });
      p.enclavesInSupply -= 1;
      break;
    }

    case 'council': {
      // 17.3.2 Place 4 warriors in a corner clearing, and 2 warriors in a different clearing
      const startCid = pickAvailableCorner(state, usedCorners);
      p.homelandClearings = [startCid];
      state.clearings[startCid]!.warriors.council = (state.clearings[startCid]!.warriors.council ?? 0) + 4;
      p.warriorsInSupply -= 4;
      const secondC = Object.values(state.clearings).find(
        (c) => c.id !== startCid && !c.isCorner && canPlaceInClearing(state, 'council', c.id),
      );
      if (secondC) {
        secondC.warriors.council = (secondC.warriors.council ?? 0) + 2;
        p.warriorsInSupply -= 2;
      }
      break;
    }

    case 'knaves': {
      // 18.3.3 Place 1 Captain warrior and 1 Skunk warrior each in three different forests
      const forestList = Object.values(state.forests);
      p.chosenCaptains.forEach((capId, idx) => {
        const f = forestList[idx % forestList.length]!;
        f.captains.push(capId);
        if (p.warriorsInSupply > 0) {
          f.skunks += 1;
          p.warriorsInSupply -= 1;
        }
      });
      break;
    }
  }

  p.setupDone = true;
}

export function resetCraftingActivations(state: GameState): void {
  for (const c of Object.values(state.clearings)) {
    for (const b of c.buildings) b.craftedThisTurn = false;
    for (const t of c.tokens) t.craftedThisTurn = false;
  }
}

export function startTurnPhase(state: GameState, phase: TurnPhase): void {
  if (state.phase === 'gameOver') return;
  state.turnPhase = phase;
  state.subStep = 'main';
  const faction = state.factions[state.activePlayerIndex]!;
  const p = state.players[faction]!;

  if (phase === 'birdsong') {
    resetCraftingActivations(state);
    p.usedPersistentThisTurn = [];
    p.servicesBoughtThisTurn = 0;
    p.hasRiverboatsThisTurn = false;
    p.hasMercenariesThisTurn = false;
    p.negotiatedThisTurn = false;
    state.usedFerryThisTurn = false;
    state.usedClosedPathThisTurn = false;
    state.usedLandmarkThisTurn = false;
    for (const h of state.hirelings) {
      h.usedBirdsongThisTurn = false;
      h.usedDaylightThisTurn = false;
    }

    // Check Dominance victory at start of Birdsong (Law 3.3.1.I-II)
    if (checkDominanceAtBirdsongStart(state, faction)) return;

    // Better Burrow Bank persistent effect: At start of Birdsong, you and another player draw 1 card
    const bbbCount = p.playArea.filter((id) => id === 'std_burrow_bank_1' || id === 'std_burrow_bank_2').length;
    if (bbbCount > 0) {
      drawCards(state, faction, bbbCount);
      const otherFaction = state.factions.find((f) => f !== faction);
      if (otherFaction) drawCards(state, otherFaction, bbbCount);
      addLog(state, faction, `Better Burrow Bank: ${FACTIONS[faction].shortName} and ${otherFaction ? FACTIONS[otherFaction].shortName : 'ally'} drew ${bbbCount} card(s).`);
    }

    // Clockwork Bot turn
    if (p.seatKind === 'bot') {
      runClockworkBotPhase(state, faction);
      if ((state.phase as string) !== 'gameOver') {
        finishPlayerTurn(state);
      }
      return;
    }

    switch (faction) {
      case 'marquise': {
        // 6.4 Place 1 wood at each sawmill
        let placedWood = 0;
        for (const c of Object.values(state.clearings)) {
          const sawmills = c.buildings.filter((b) => b.owner === 'marquise' && b.type === 'sawmill').length;
          for (let i = 0; i < sawmills && p.woodInSupply > 0; i++) {
            c.tokens.push({
              id: `wood_${c.id}_${state.turnNumber}_${placedWood}`,
              owner: 'marquise',
              type: 'wood',
            });
            p.woodInSupply -= 1;
            placedWood += 1;
          }
        }
        if (placedWood > 0) {
          addLog(state, 'marquise', `Birdsong: Placed ${placedWood} wood token(s) at sawmills.`);
        }
        startTurnPhase(state, 'daylight');
        return;
      }

      case 'eyrie': {
        // 7.4.1 Emergency Orders
        if (p.hand.length === 0) {
          drawCards(state, 'eyrie', 1);
          addLog(state, 'eyrie', 'Emergency Orders: Eyrie had no cards in hand and drew 1 card.');
        }
        p.decreeCardsAddedThisTurn = 0;
        p.decreeBirdAddedThisTurn = false;
        // 7.4.3 A New Roost checked when leaving Birdsong or immediately if 0 roosts
        if (p.roostsBuilt === 0) {
          const candidates = Object.values(state.clearings)
            .filter((c) => openBuildingSlots(c, state) > 0 && canPlaceInClearing(state, 'eyrie', c.id))
            .sort((a, b) => {
              const wa = Object.values(a.warriors).reduce((s, v) => s + (v ?? 0), 0);
              const wb = Object.values(b.warriors).reduce((s, v) => s + (v ?? 0), 0);
              return wa - wb;
            });
          if (candidates.length > 0) {
            const target = candidates[0]!;
            target.buildings.push({
              id: `eyrie_new_roost_${state.turnNumber}`,
              owner: 'eyrie',
              type: 'roost',
            });
            p.roostsBuilt = 1;
            const wPlace = Math.min(3, p.warriorsInSupply);
            target.warriors.eyrie = (target.warriors.eyrie ?? 0) + wPlace;
            p.warriorsInSupply -= wPlace;
            addLog(state, 'eyrie', `A New Roost: Placed 1 roost and ${wPlace} warriors in clearing ${target.id}.`);
          }
        }
        break;
      }

      case 'vagabond':
      case 'vagabond2': {
        // 9.4.1 Refresh: 2 per undamaged face-up tea + 3 more
        const teaCount = countVagabondTrackItems(p, 'tea');
        const refreshBudget = 3 + 2 * teaCount;
        let refreshed = 0;
        for (const it of p.vagabondItems) {
          if (it.exhausted && !it.damaged && refreshed < refreshBudget) {
            it.exhausted = false;
            refreshed += 1;
          }
        }
        p.slippedThisTurn = false;
        p.specialUsedThisTurn = false;
        p.aidsThisTurn = {};
        if (refreshed > 0) {
          addLog(state, faction, `Birdsong Refresh: Flipped ${refreshed} item(s) face up.`);
        }
        break;
      }

      case 'lizard': {
        // 10.4.1 Adjust Outcast from Lost Souls (ignoring birds)
        const counts: Record<BaseSuit, number> = { fox: 0, rabbit: 0, mouse: 0 };
        for (const cid of state.lostSoulsPile) {
          const s = ALL_CARDS[cid]?.suit;
          if (s === 'fox' || s === 'rabbit' || s === 'mouse') {
            counts[s] += 1;
          }
        }
        const maxCount = Math.max(counts.fox, counts.rabbit, counts.mouse);
        const topSuits = (['fox', 'rabbit', 'mouse'] as const).filter(
          (s) => counts[s] === maxCount && maxCount > 0,
        );
        if (topSuits.length === 1) {
          const newSuit = topSuits[0]!;
          if (p.outcastSuit === newSuit) {
            p.outcastHated = true;
          } else {
            p.outcastSuit = newSuit;
            p.outcastHated = false;
          }
        } else {
          p.outcastHated = true;
        }
        // 10.4.2 Discard Lost Souls to discard pile
        for (const cid of state.lostSoulsPile) {
          discardCard(state, cid, true);
        }
        state.lostSoulsPile = [];
        addLog(
          state,
          'lizard',
          `Birdsong: Outcast is now ${p.outcastHated ? 'HATED ' : ''}${p.outcastSuit.toUpperCase()}.`,
        );
        break;
      }

      case 'riverfolk': {
        // 11.4.1 Protectionism
        if (p.payments.length === 0 && p.warriorsInSupply > 0) {
          const addCount = Math.min(2, p.warriorsInSupply);
          for (let i = 0; i < addCount; i++) {
            p.payments.push('riverfolk');
            p.warriorsInSupply -= 1;
          }
          addLog(state, 'riverfolk', `Protectionism: Placed ${addCount} warrior(s) in Payments.`);
        }
        // 11.4.2 Score Dividends
        const anyTradePostOnMap = Object.values(state.clearings).some((c) =>
          c.tokens.some((t) => t.owner === 'riverfolk' && t.type.startsWith('tradepost_')),
        );
        if (anyTradePostOnMap && p.funds.length >= 2) {
          const divVp = Math.floor(p.funds.length / 2);
          scoreVp(state, 'riverfolk', divVp, 'Dividends');
        }
        // 11.4.3 Gather Funds
        p.funds.push(...p.payments, ...p.committed);
        p.payments = [];
        p.committed = [];
        startTurnPhase(state, 'daylight');
        return;
      }

      case 'duchy': {
        // 12.4 Place 1 + citadelsBuilt warriors in the Burrow
        const recruitCount = Math.min(p.warriorsInSupply, 1 + p.citadelsBuilt);
        p.burrowWarriors += recruitCount;
        p.warriorsInSupply -= recruitCount;
        if (recruitCount > 0) {
          addLog(state, 'duchy', `Birdsong: Recruited ${recruitCount} warrior(s) into the Burrow (${p.burrowWarriors} total).`);
        }
        startTurnPhase(state, 'daylight');
        return;
      }

      case 'corvid': {
        p.corvidRecruitedThisTurn = false;
        p.exertedThisTurn = false;
        break;
      }

      case 'hundreds': {
        // 14.4.1 Raze
        const mobClearingIds = Object.values(state.clearings)
          .filter((c) => c.tokens.some((t) => t.type === 'mob'))
          .map((c) => c.id);
        for (const cid of mobClearingIds) {
          const c = state.clearings[cid]!;
          for (let i = c.buildings.length - 1; i >= 0; i--) {
            if (c.buildings[i]!.owner !== 'hundreds') {
              removeBuildingFromClearing(state, cid, i, 'hundreds', false);
            }
          }
          for (let i = c.tokens.length - 1; i >= 0; i--) {
            const tok = c.tokens[i]!;
            if (tok.owner !== 'hundreds' && tok.type !== 'mob') {
              removeTokenFromClearing(state, cid, i, 'hundreds', { inBattle: false });
            }
          }
          if (c.ruinItems.length > 0) {
            const item = c.ruinItems.shift()!;
            gainItemForFaction(state, 'hundreds', item, 0);
            addLog(state, 'hundreds', `Raze: Looted ${item} from ruin in clearing ${cid}!`);
          }
        }
        if (mobClearingIds.length > 0 && p.mobsInSupply > 0) {
          const { suit, rngState } = rollMobDie(state.rngState);
          state.rngState = rngState;
          const eligible = Object.values(state.clearings).filter(
            (c) =>
              !c.tokens.some((t) => t.type === 'mob') &&
              cardMatchesClearing(state, suit, c.id, false) &&
              canPlaceInClearing(state, 'hundreds', c.id) &&
              mobClearingIds.some((mId) => getAdjacentClearings(state, mId).includes(c.id)),
          );
          if (eligible.length > 0) {
            const target = eligible[0]!;
            target.tokens.push({
              id: `mob_${target.id}_${state.log.length}`,
              owner: 'hundreds',
              type: 'mob',
            });
            p.mobsInSupply -= 1;
            addLog(state, 'hundreds', `Mob Die rolled ${suit}: Mob spread to clearing ${target.id}.`);
          }
        }

        // 14.4.2 Recruit: Prowess at Warlord + 1 per Stronghold
        const prowess = getHundredsProwess(p);
        const warlordC = Object.values(state.clearings).find((c) => c.warlord);
        if (warlordC && p.warriorsInSupply > 0 && canPlaceInClearing(state, 'hundreds', warlordC.id)) {
          const w = Math.min(prowess, p.warriorsInSupply);
          warlordC.warriors.hundreds = (warlordC.warriors.hundreds ?? 0) + w;
          p.warriorsInSupply -= w;
        }
        for (const c of Object.values(state.clearings)) {
          const shCount = c.buildings.filter((b) => b.owner === 'hundreds' && b.type === 'stronghold').length;
          if (shCount > 0 && p.warriorsInSupply > 0 && canPlaceInClearing(state, 'hundreds', c.id)) {
            const w = Math.min(shCount, p.warriorsInSupply);
            c.warriors.hundreds = (c.warriors.hundreds ?? 0) + w;
            p.warriorsInSupply -= w;
          }
        }

        // 14.4.3 Anoint if Warlord is not on map
        if (!Object.values(state.clearings).some((c) => c.warlord)) {
          const withWarrior = Object.values(state.clearings).find((c) => (c.warriors.hundreds ?? 0) > 0);
          if (withWarrior) {
            withWarrior.warriors.hundreds = (withWarrior.warriors.hundreds ?? 1) - 1;
            p.warriorsInSupply += 1;
            withWarrior.warlord = true;
            addLog(state, 'hundreds', `Anoint: Replaced a warrior in clearing ${withWarrior.id} with the Warlord.`);
          } else {
            const anyC = Object.values(state.clearings).find((c) => canPlaceInClearing(state, 'hundreds', c.id));
            if (anyC) {
              anyC.warlord = true;
              addLog(state, 'hundreds', `Anoint: Placed the Warlord in clearing ${anyC.id}.`);
            }
          }
        }
        break;
      }

      case 'keepers': {
        p.encampedClearingsThisTurn = [];
        p.decampedClearingsThisTurn = [];
        p.retinueUsedThisTurn = { move: [], battleDelve: [], moveRecover: [] };
        break;
      }

      case 'diaspora': {
        p.ralliedOrReconciledThisTurn = false;
        p.integratedThisTurn = false;
        break;
      }

      case 'council': {
        p.revealedCards = [];
        p.inspiredThisTurn = false;
        p.adjournedThisTurn = false;
        break;
      }

      case 'knaves': {
        p.actingCaptain = null;
        p.filchedThisTurn = false;
        p.captainSpecialUsedThisTurn = false;
        p.protectedAcclaimClearingsThisTurn = [];
        break;
      }
    }
    return;
  }

  if (phase === 'daylight') {
    switch (faction) {
      case 'marquise':
        p.actionsRemaining = 3;
        p.marchMovesRemaining = 0;
        p.recruitedThisTurn = false;
        break;
      case 'eyrie':
        p.decreeResolved = { recruit: [], move: [], battle: [], build: [] };
        break;
      case 'lizard':
        p.scoredSuitsThisTurn = [];
        break;
      case 'duchy':
        p.actionsRemaining = 2;
        p.usedMinistersThisTurn = [];
        p.swayedThisTurn = false;
        break;
      case 'corvid':
        p.actionsRemaining = 3;
        p.plotsPlacedThisTurn = 0;
        break;
      case 'hundreds':
        p.commandRemaining = getHundredsCommand(p);
        p.advanceRemaining = getHundredsProwess(p);
        break;
      case 'diaspora':
        p.actionsRemaining = 3;
        break;
      case 'council': {
        // 17.5.1 Sleep: Flip assemblies ruled by enemies to Closed
        for (const c of Object.values(state.clearings)) {
          const ruler = getClearingRuler(state, c.id);
          if (ruler && ruler !== 'council' && areEnemies(state, 'council', ruler)) {
            for (const t of c.tokens) {
              if (t.type === 'assembly_governing') {
                t.type = 'assembly_closed';
              }
            }
          }
        }
        startTurnPhase(state, 'evening');
        return;
      }
      case 'knaves':
        if (p.actingCaptain && p.actionsRemaining <= 0) {
          p.actionsRemaining = 4;
        }
        break;
      default:
        break;
    }
    return;
  }

  if (phase === 'evening') {
    // Cobbler crafted effect: At start of Evening, may take a move
    switch (faction) {
      case 'marquise': {
        const bonusDraws = p.recruitersBuilt >= 4 ? 2 : p.recruitersBuilt >= 2 ? 1 : 0;
        drawCards(state, 'marquise', 1 + bonusDraws);
        checkHandLimitAndEndTurn(state, 'marquise');
        return;
      }
      case 'eyrie': {
        const vp = EYRIE_ROOST_VP[Math.min(7, p.roostsBuilt)] ?? 0;
        if (vp > 0) scoreVp(state, 'eyrie', vp, `${p.roostsBuilt} Roost(s)`);
        const bonusDraws = p.roostsBuilt >= 6 ? 2 : p.roostsBuilt >= 3 ? 1 : 0;
        drawCards(state, 'eyrie', 1 + bonusDraws);
        checkHandLimitAndEndTurn(state, 'eyrie');
        return;
      }
      case 'alliance': {
        p.militaryOpsRemaining = p.officers;
        break;
      }
      case 'vagabond':
      case 'vagabond2': {
        // 9.6.1 Rest if in forest
        if (p.vagabondClearingOrForest.startsWith('F')) {
          for (const it of p.vagabondItems) {
            it.damaged = false;
            it.exhausted = false;
          }
          addLog(state, faction, 'Evening Forest Rest: Repaired and refreshed all items.');
        }
        // 9.6.2 Draw 1 + coins track
        const coinBonus = countVagabondTrackItems(p, 'coins');
        drawCards(state, faction, 1 + coinBonus);
        // 9.6.4 Item capacity check
        const bagBonus = countVagabondTrackItems(p, 'bag');
        const capacity = 6 + 2 * bagBonus;
        const satchelItems = p.vagabondItems.filter(
          (it) => it.damaged || it.exhausted || (it.type !== 'tea' && it.type !== 'coins' && it.type !== 'bag'),
        );
        if (satchelItems.length > capacity) {
          const excess = satchelItems.length - capacity;
          p.vagabondItems.splice(p.vagabondItems.length - excess, excess);
        }
        checkHandLimitAndEndTurn(state, faction);
        return;
      }
      case 'lizard': {
        // 10.6.1 Return revealed cards to hand
        p.hand.push(...p.revealedCards);
        p.revealedCards = [];
        break;
      }
      case 'duchy': {
        // 12.6.1 Discard revealed bird cards and return others to hand
        for (const cid of p.revealedCards) {
          if (ALL_CARDS[cid]?.suit === 'bird') discardCard(state, cid);
          else p.hand.push(cid);
        }
        p.revealedCards = [];
        break;
      }
      case 'keepers': {
        // 15.6.1 Live Off the Land: remove 1 warrior from each clearing with >= 4 Keeper warriors
        for (const c of Object.values(state.clearings)) {
          if ((c.warriors.keepers ?? 0) >= 4) {
            c.warriors.keepers = (c.warriors.keepers ?? 4) - 1;
            p.warriorsInSupply += 1;
            addLog(state, 'keepers', `Live Off the Land: Removed 1 Keeper warrior in clearing ${c.id}.`);
          }
        }
        break;
      }
      case 'diaspora': {
        // 16.6.1 Retaliate: Must battle at each Militant enclave
        for (const c of Object.values(state.clearings)) {
          if (c.tokens.some((t) => t.type === 'enclave_militant')) {
            const enemy = state.factions.find(
              (f) => f !== 'diaspora' && canInitiateBattle(state, 'diaspora', f, c.id),
            );
            if (enemy && !state.activeBattle) {
              startBattle(state, c.id, 'diaspora', enemy);
            }
          }
        }
        break;
      }
      case 'knaves': {
        // 18.5.2 Retire Acting Captain
        if (p.actingCaptain) {
          if (!p.retiredCaptains.includes(p.actingCaptain)) {
            p.retiredCaptains.push(p.actingCaptain);
          }
          p.actingCaptain = null;
        }
        // 18.6.1 Mock the Powerful: 1 VP per 2 Prisoners, 1 VP per 2 Acclaim on map
        const totalPrisoners = Object.values(state.forests).reduce(
          (acc, f) => acc + Object.values(f.prisoners).reduce((s, v) => s + (v ?? 0), 0),
          0,
        );
        const totalAcclaim = 8 - p.acclaimInSupply;
        const prisonerVp = Math.floor(totalPrisoners / 2);
        const acclaimVp = Math.floor(totalAcclaim / 2);
        if (prisonerVp + acclaimVp > 0) {
          scoreVp(state, 'knaves', prisonerVp + acclaimVp, `Mock the Powerful (${totalPrisoners} Prisoners, ${totalAcclaim} Acclaim)`);
        }
        break;
      }
      default:
        break;
    }
  }
}

function checkHandLimitAndEndTurn(state: GameState, faction: FactionId): void {
  if (state.phase === 'gameOver') return;
  const p = state.players[faction]!;
  if (p.hand.length > 5) {
    if (p.seatKind === 'ai' || p.seatKind === 'bot') {
      while (p.hand.length > 5) {
        const nonBirdIdx = p.hand.findIndex((cid) => ALL_CARDS[cid]?.suit !== 'bird');
        const idx = nonBirdIdx >= 0 ? nonBirdIdx : 0;
        const [cid] = p.hand.splice(idx, 1);
        if (cid) discardCard(state, cid);
      }
    } else {
      state.pendingPrompts.push({
        id: `discard_${faction}_${state.log.length}`,
        kind: 'discardDownToFive',
        faction,
        promptText: `You have ${p.hand.length} cards (hand limit is 5). Choose a card to discard.`,
        options: p.hand.map((cid) => ({
          key: cid,
          label: `Discard ${ALL_CARDS[cid]?.name ?? cid} (${ALL_CARDS[cid]?.suit})`,
        })),
      });
      return;
    }
  }
  finishPlayerTurn(state);
}

export function finishPlayerTurn(state: GameState): void {
  if (state.phase === 'gameOver') return;
  const faction = state.factions[state.activePlayerIndex]!;

  // Mountain Map Pass/Tower (Law M.4.4): At the end of a player's Evening, if that player rules the Pass, score 1 VP
  if (state.passClearingId && getClearingRuler(state, state.passClearingId) === faction) {
    scoreVp(state, faction, 1, 'Ruling The Pass (Tower)');
    if ((state.phase as string) === 'gameOver') return;
  }

  // Hirelings end of turn control marker decay (Law H.1.3)
  for (const h of state.hirelings) {
    if (h.controller === faction) {
      h.controlMarkers = Math.max(0, h.controlMarkers - 1);
      if (h.controlMarkers === 0) {
        const nextOwner = state.factions.find((f) => f !== faction) ?? faction;
        h.controller = nextOwner;
        const maxVp = Math.max(...state.factions.map((f) => state.players[f].vp));
        const isLeader = state.players[nextOwner].vp >= maxVp && !state.players[nextOwner].activatedDominance;
        const roll = rollControlDie(state.rngState);
        state.rngState = roll.rngState;
        h.controlMarkers = isLeader ? roll.goldPips : roll.totalPips;
        addLog(state, nextOwner, `Hireling ${h.name} passed to ${FACTIONS[nextOwner].shortName} (${h.controlMarkers} control markers).`);
      }
    }
  }

  // Advance to next player clockwise
  state.activePlayerIndex = (state.activePlayerIndex + 1) % state.factions.length;
  if (state.activePlayerIndex === 0) {
    state.turnNumber += 1;
  }
  recordTimeline(state);
  startTurnPhase(state, 'birdsong');
}

/**
 * Check if `faction` can currently craft `cardId` in the current phase.
 */
export function canCraftCard(state: GameState, faction: FactionId, cardId: string): boolean {
  const p = state.players[faction];
  const card = ALL_CARDS[cardId];
  if (!p || !card || !p.hand.includes(cardId)) return false;
  if (card.kind === 'ambush' || card.kind === 'dominance' || card.kind === 'vizier' || card.kind === 'retainer') {
    return false;
  }

  // Check phase timing per faction
  const phaseOk =
    ((faction === 'marquise' ||
      faction === 'eyrie' ||
      faction === 'alliance' ||
      faction === 'vagabond' ||
      faction === 'vagabond2' ||
      faction === 'riverfolk' ||
      faction === 'hundreds' ||
      faction === 'keepers' ||
      faction === 'knaves') &&
      state.turnPhase === 'daylight') ||
    ((faction === 'corvid' || faction === 'diaspora') && state.turnPhase === 'birdsong') ||
    ((faction === 'lizard' || faction === 'duchy' || faction === 'council') && state.turnPhase === 'evening');

  if (!phaseOk) return false;

  // Eyrie must craft before resolving Decree
  if (faction === 'eyrie') {
    const anyResolved = Object.values(p.decreeResolved).some((arr) => arr.length > 0);
    if (anyResolved) return false;
  }

  // Persistent duplicate check (Law 4.1.4)
  if (card.kind === 'persistent') {
    const sameNameInPlay = p.playArea.some((id) => ALL_CARDS[id]?.name === card.name);
    if (sameNameInPlay) return false;
  }

  // Item availability check (Law 4.1.2)
  if (card.kind === 'item' && card.craftItem) {
    if ((state.itemSupply[card.craftItem] ?? 0) <= 0 && faction !== 'riverfolk') {
      return false;
    }
  }

  // Crafting cost check
  const cost = card.craftCost;
  if (cost.length === 0) return false;

  if (faction === 'vagabond' || faction === 'vagabond2') {
    const cid = Number(p.vagabondClearingOrForest);
    if (!cid || isGovernorBlocking(state, faction, cid)) return false;
    const suits = getClearingSuits(state, cid);
    const allMatch = cost.every((req) => req === 'any' || suits.includes(req));
    if (!allMatch) return false;
    const readyHammers = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted && it.type === 'hammer').length;
    return readyHammers >= cost.length;
  }

  if (faction === 'riverfolk') {
    if (p.funds.length < cost.length) return false;
    const emptySlots: Record<BaseSuit, number> = {
      fox: p.tradePostsBuilt.fox.filter((built, i) => !built && !p.tradePostsDestroyed.fox[i]).length,
      rabbit: p.tradePostsBuilt.rabbit.filter((built, i) => !built && !p.tradePostsDestroyed.rabbit[i]).length,
      mouse: p.tradePostsBuilt.mouse.filter((built, i) => !built && !p.tradePostsDestroyed.mouse[i]).length,
    };
    const needed: Record<BaseSuit, number> = { fox: 0, rabbit: 0, mouse: 0 };
    let wildNeeded = 0;
    for (const req of cost) {
      if (req === 'any' || req === 'frog') wildNeeded += 1;
      else needed[req] += 1;
    }
    if (needed.fox > emptySlots.fox || needed.rabbit > emptySlots.rabbit || needed.mouse > emptySlots.mouse) {
      return false;
    }
    const remTotal =
      emptySlots.fox - needed.fox + (emptySlots.rabbit - needed.rabbit) + (emptySlots.mouse - needed.mouse);
    return remTotal >= wildNeeded;
  }

  // Collect available unactivated crafting pieces and the suits of their clearings
  const pieceSuitsList = getAvailableCraftingPieceSuits(state, faction);
  return canMatchCraftCost(cost, pieceSuitsList);
}

function getAvailableCraftingPieceSuits(state: GameState, faction: FactionId): ClearingSuit[][] {
  const result: ClearingSuit[][] = [];
  for (const c of Object.values(state.clearings)) {
    if (isGovernorBlocking(state, faction, c.id)) continue;
    const suits = getClearingSuits(state, c.id);
    switch (faction) {
      case 'marquise':
        for (const b of c.buildings) {
          if (b.owner === 'marquise' && b.type === 'workshop' && !b.craftedThisTurn) result.push(suits);
        }
        break;
      case 'eyrie':
        for (const b of c.buildings) {
          if (b.owner === 'eyrie' && b.type === 'roost' && !b.craftedThisTurn) result.push(suits);
        }
        break;
      case 'alliance':
        for (const t of c.tokens) {
          if (t.owner === 'alliance' && t.type === 'sympathy' && !t.craftedThisTurn) result.push(suits);
        }
        break;
      case 'lizard': {
        const outcast = state.players.lizard.outcastSuit;
        for (const b of c.buildings) {
          if (b.owner === 'lizard' && b.type === `garden_${outcast}` && !b.craftedThisTurn) result.push(suits);
        }
        break;
      }
      case 'duchy':
        for (const b of c.buildings) {
          if (b.owner === 'duchy' && (b.type === 'citadel' || b.type === 'market') && !b.craftedThisTurn) {
            result.push(suits);
          }
        }
        break;
      case 'corvid':
        for (const t of c.tokens) {
          if (t.owner === 'corvid' && t.type === 'plot' && !t.craftedThisTurn) result.push(suits);
        }
        break;
      case 'hundreds':
        for (const b of c.buildings) {
          if (b.owner === 'hundreds' && b.type === 'stronghold' && !b.craftedThisTurn) result.push(suits);
        }
        break;
      case 'keepers':
        for (const b of c.buildings) {
          if (b.owner === 'keepers' && b.type.startsWith('waystation_') && !b.craftedThisTurn) result.push(suits);
        }
        break;
      case 'diaspora':
        for (const t of c.tokens) {
          if (t.owner === 'diaspora' && (t.type === 'enclave_peaceful' || t.type === 'enclave_militant') && !t.craftedThisTurn) {
            result.push(suits);
          }
        }
        break;
      case 'council':
        for (const t of c.tokens) {
          if (t.owner === 'council' && (t.type === 'assembly_closed' || t.type === 'assembly_governing') && !t.craftedThisTurn) {
            result.push(suits);
          }
        }
        break;
      case 'knaves':
        for (const t of c.tokens) {
          if (t.owner === 'knaves' && t.type === 'acclaim' && !t.craftedThisTurn) result.push(suits);
        }
        break;
      default:
        break;
    }
  }
  return result;
}

function canMatchCraftCost(
  cost: (ClearingSuit | 'any')[],
  pieces: ClearingSuit[][],
  usedIdx = new Set<number>(),
  costIdx = 0,
): boolean {
  if (costIdx >= cost.length) return true;
  const req = cost[costIdx]!;
  for (let i = 0; i < pieces.length; i++) {
    if (usedIdx.has(i)) continue;
    const pSuits = pieces[i]!;
    if (req === 'any' || pSuits.includes(req)) {
      usedIdx.add(i);
      if (canMatchCraftCost(cost, pieces, usedIdx, costIdx + 1)) return true;
      usedIdx.delete(i);
    }
  }
  return false;
}

function consumeCraftingPieces(state: GameState, faction: FactionId, cost: (ClearingSuit | 'any')[]): void {
  const p = state.players[faction]!;
  if (faction === 'vagabond' || faction === 'vagabond2') {
    let needed = cost.length;
    for (const it of p.vagabondItems) {
      if (needed <= 0) break;
      if (!it.damaged && !it.exhausted && it.type === 'hammer') {
        it.exhausted = true;
        needed -= 1;
      }
    }
    return;
  }

  if (faction === 'riverfolk') {
    const commitCount = Math.min(cost.length, p.funds.length);
    const moved = p.funds.splice(0, commitCount);
    p.committed.push(...moved);
    return;
  }

  let rem = [...cost];
  for (const c of Object.values(state.clearings)) {
    if (rem.length === 0) break;
    if (isGovernorBlocking(state, faction, c.id)) continue;
    const suits = getClearingSuits(state, c.id);
    for (const b of c.buildings) {
      if (rem.length === 0) break;
      if (b.owner !== faction || b.craftedThisTurn) continue;
      const matchIdx = rem.findIndex((req) => req === 'any' || suits.includes(req));
      if (matchIdx >= 0) {
        b.craftedThisTurn = true;
        rem.splice(matchIdx, 1);
      }
    }
    for (const t of c.tokens) {
      if (rem.length === 0) break;
      if (t.owner !== faction || t.craftedThisTurn) continue;
      const isCraftToken =
        (faction === 'alliance' && t.type === 'sympathy') ||
        (faction === 'corvid' && t.type === 'plot') ||
        (faction === 'diaspora' && (t.type === 'enclave_peaceful' || t.type === 'enclave_militant')) ||
        (faction === 'council' && (t.type === 'assembly_closed' || t.type === 'assembly_governing')) ||
        (faction === 'knaves' && t.type === 'acclaim');
      if (!isCraftToken) continue;
      const matchIdx = rem.findIndex((req) => req === 'any' || suits.includes(req));
      if (matchIdx >= 0) {
        t.craftedThisTurn = true;
        rem.splice(matchIdx, 1);
      }
    }
  }
}

/**
 * Pure reducer: applies `action` to a deep clone of `state` and returns the new `GameState`.
 * Throws an Error with a clear rule message if the action is illegal.
 */
export function applyAction(prevState: GameState, action: Action): GameState {
  const state: GameState = structuredClone(prevState);

  if (state.phase === 'gameOver') {
    throw new Error('The game is already over.');
  }

  // Handle Pending Prompts first (Interrupts: Ambush, Foil Ambush, Outrage, Field Hospitals, Discard to 5)
  if (state.pendingPrompts.length > 0) {
    const prompt = state.pendingPrompts[0]!;
    if (action.type !== 'answerPrompt' || action.faction !== prompt.faction) {
      throw new Error(`Waiting for ${FACTIONS[prompt.faction].shortName} to respond to: ${prompt.promptText}`);
    }
    state.pendingPrompts.shift();
    handlePromptAnswer(state, prompt, action.choice);
    return state;
  }

  // Out-of-turn special actions allowed on an enemy's turn:
  // - Corvid Exposure (13.2.4): Any number of times on their turn, an enemy with pieces at a facedown plot may show a matching card to guess plot type
  // - Twilight Council Entreating (17.2.4)
  // - Lilypad Diaspora Negotiations (16.2.6)
  // - Riverfolk Buying Services (11.2.6): At start of Birdsong

  const activeFaction = state.factions[state.activePlayerIndex]!;
  if (action.faction !== activeFaction) {
    throw new Error(`It is ${FACTIONS[activeFaction].name}'s turn.`);
  }

  const p = state.players[action.faction]!;

  switch (action.type) {
    case 'endPhase': {
      handleEndPhase(state, action.faction);
      break;
    }

    case 'craftCard': {
      if (!canCraftCard(state, action.faction, action.cardId)) {
        throw new Error('Cannot craft that card right now (check crafting pieces, phase, or item supply).');
      }
      const card = ALL_CARDS[action.cardId]!;
      const idx = p.hand.indexOf(action.cardId);
      if (idx >= 0) p.hand.splice(idx, 1);
      consumeCraftingPieces(state, action.faction, card.craftCost);

      // Riverfolk Export (11.5.3.I): ignore crafting benefit, discard card, place 1 warrior in Payments
      if (action.faction === 'riverfolk' && action.exportForFund) {
        discardCard(state, card.id);
        if (p.warriorsInSupply > 0) {
          p.payments.push('riverfolk');
          p.warriorsInSupply -= 1;
        }
        addLog(state, 'riverfolk', `Export: Crafted and discarded ${card.name} to place 1 warrior in Payments.`);
        break;
      }

      if (card.kind === 'item' && card.craftItem) {
        state.itemSupply[card.craftItem] -= 1;
        // 14.2.3 Contempt for Trade (Lord of the Hundreds): either keep item for 0 VP or remove permanently for listed VP
        if (action.faction === 'hundreds' && action.contemptKeepItem === false) {
          scoreVp(state, 'hundreds', card.craftVp ?? 1, `Contempt for Trade (${card.name})`);
        } else {
          const vp = action.faction === 'hundreds' ? 0 : card.craftVp ?? 1;
          gainItemForFaction(state, action.faction, card.craftItem, vp);
        }
        discardCard(state, card.id);
        addLog(state, action.faction, `${FACTIONS[action.faction].shortName} crafted item ${card.name}!`);
      } else if (card.kind === 'immediate') {
        resolveImmediateCraftEffect(state, action.faction, card.effectId ?? '');
        discardCard(state, card.id);
        addLog(state, action.faction, `${FACTIONS[action.faction].shortName} crafted immediate effect ${card.name}!`);
      } else if (card.kind === 'persistent') {
        p.playArea.push(card.id);
        addLog(state, action.faction, `${FACTIONS[action.faction].shortName} crafted persistent effect ${card.name}!`);
      }
      break;
    }

    case 'usePersistentCard': {
      if (!p.playArea.includes(action.cardId) || p.usedPersistentThisTurn.includes(action.cardId)) {
        throw new Error('Persistent card not available.');
      }
      const card = ALL_CARDS[action.cardId]!;
      executePersistentCardAction(state, action);
      if (card.effectId !== 'royal_claim' && card.effectId !== 'saboteurs' && card.effectId !== 'false_orders') {
        p.usedPersistentThisTurn.push(action.cardId);
      }
      break;
    }

    case 'activateDominance': {
      if (state.turnPhase !== 'daylight') throw new Error('Dominance can only be activated during Daylight.');
      const card = ALL_CARDS[action.cardId];
      if (!card || card.kind !== 'dominance' || !p.hand.includes(action.cardId)) {
        throw new Error('Invalid Dominance card.');
      }
      if (p.activatedDominance || p.coalitionWith) {
        throw new Error('Already activated a Dominance card.');
      }
      const idx = p.hand.indexOf(action.cardId);
      if (idx >= 0) p.hand.splice(idx, 1);

      if (action.faction === 'vagabond' || action.faction === 'vagabond2') {
        // Law 9.2.8 Coalitions: in 4+ player games, form coalition with player with fewest VP
        if (state.factions.length < 4) {
          throw new Error('Coalitions require 4 or more players.');
        }
        const others = state.factions.filter(
          (f) => f !== action.faction && !state.players[f].activatedDominance && !state.players[f].coalitionWith,
        );
        const minVp = Math.min(...others.map((f) => state.players[f].vp));
        const target =
          action.coalitionTarget && state.players[action.coalitionTarget]?.vp === minVp
            ? action.coalitionTarget
            : others.find((f) => state.players[f].vp === minVp);
        if (!target) throw new Error('No eligible coalition partner.');
        p.coalitionWith = target;
        if (p.relationships[target] === 'hostile') {
          p.relationships[target] = 0;
        }
        addLog(state, action.faction, `${FACTIONS[action.faction].name} activated ${card.name} to form a COALITION with ${FACTIONS[target].name}!`);
      } else {
        if (p.vp < 10) throw new Error('You need at least 10 VP to activate a Dominance card.');
        p.activatedDominance = card.suit;
        addLog(state, action.faction, `${FACTIONS[action.faction].name} activated ${card.name}!`);
      }
      break;
    }

    case 'takeDominance': {
      if (state.turnPhase !== 'daylight') throw new Error('Can only take available Dominance cards in Daylight.');
      if (!state.availableDominance.includes(action.dominanceCardId)) {
        throw new Error('Dominance card is not available.');
      }
      const domCard = ALL_CARDS[action.dominanceCardId]!;
      const spendCard = ALL_CARDS[action.spendCardId];
      if (!spendCard || !p.hand.includes(action.spendCardId)) {
        throw new Error('Must spend a matching card from hand.');
      }
      // Law 3.3.4: Cannot treat an available bird dominance card as a non-bird suit
      const matches =
        domCard.suit === 'bird'
          ? spendCard.suit === 'bird'
          : spendCard.suit === 'bird' || spendCard.suit === domCard.suit;
      if (!matches) throw new Error('Spent card does not match the Dominance card suit.');

      const hIdx = p.hand.indexOf(action.spendCardId);
      if (hIdx >= 0) p.hand.splice(hIdx, 1);
      discardCard(state, action.spendCardId);

      const dIdx = state.availableDominance.indexOf(action.dominanceCardId);
      if (dIdx >= 0) state.availableDominance.splice(dIdx, 1);
      p.hand.push(action.dominanceCardId);
      addLog(state, action.faction, `${FACTIONS[action.faction].shortName} took ${domCard.name} into hand.`);
      break;
    }

    case 'move': {
      executeStandardMove(state, action);
      break;
    }

    case 'battle': {
      executeStandardBattle(state, action);
      break;
    }

    // === MARQUISE DE CAT ===
    case 'marquiseBuild': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Marquise can only build in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      const c = state.clearings[action.clearingId];
      if (!c || getClearingRuler(state, action.clearingId) !== 'marquise') {
        throw new Error('Must rule the clearing to build.');
      }
      if (openBuildingSlots(c, state) <= 0 || !canPlaceInClearing(state, 'marquise', action.clearingId)) {
        throw new Error('No open building slot in that clearing.');
      }
      const builtCount =
        action.buildingType === 'sawmill'
          ? p.sawmillsBuilt
          : action.buildingType === 'workshop'
            ? p.workshopsBuilt
            : p.recruitersBuilt;
      if (builtCount >= 6) throw new Error(`All ${action.buildingType}s are already built.`);
      const cost = MARQUISE_BUILDING_COST[builtCount]!;
      const availableWood = countConnectedWood(state, action.clearingId);
      if (availableWood < cost) {
        throw new Error(`Need ${cost} connected wood (only ${availableWood} connected).`);
      }

      removeConnectedWood(state, action.clearingId, cost);
      c.buildings.push({
        id: `marq_${action.buildingType}_${action.clearingId}_${state.log.length}`,
        owner: 'marquise',
        type: action.buildingType,
      });
      let vp = 0;
      if (action.buildingType === 'sawmill') {
        vp = MARQUISE_SAWMILL_VP[p.sawmillsBuilt]!;
        p.sawmillsBuilt += 1;
      } else if (action.buildingType === 'workshop') {
        vp = MARQUISE_WORKSHOP_VP[p.workshopsBuilt]!;
        p.workshopsBuilt += 1;
      } else {
        vp = MARQUISE_RECRUITER_VP[p.recruitersBuilt]!;
        p.recruitersBuilt += 1;
      }
      p.actionsRemaining -= 1;
      addLog(state, 'marquise', `Built ${action.buildingType} in clearing ${action.clearingId} (spent ${cost} wood).`);
      scoreVp(state, 'marquise', vp, `Built ${action.buildingType}`);
      break;
    }

    case 'marquiseRecruit': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Marquise can only recruit in Daylight.');
      }
      if (p.recruitedThisTurn) throw new Error('Marquise can only Recruit once per turn.');
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      let placed = 0;
      for (const c of Object.values(state.clearings)) {
        const recs = c.buildings.filter((b) => b.owner === 'marquise' && b.type === 'recruiter').length;
        if (recs > 0 && canPlaceInClearing(state, 'marquise', c.id)) {
          const w = Math.min(recs, p.warriorsInSupply);
          c.warriors.marquise = (c.warriors.marquise ?? 0) + w;
          p.warriorsInSupply -= w;
          placed += w;
        }
      }
      p.recruitedThisTurn = true;
      p.actionsRemaining -= 1;
      addLog(state, 'marquise', `Recruited ${placed} warrior(s) across recruiters.`);
      break;
    }

    case 'marquiseOverwork': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Marquise can only Overwork in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      if (p.woodInSupply <= 0) throw new Error('No wood tokens left in supply.');
      const c = state.clearings[action.clearingId];
      if (!c || !c.buildings.some((b) => b.owner === 'marquise' && b.type === 'sawmill')) {
        throw new Error('Must choose a clearing with a sawmill.');
      }
      if (!canPlaceInClearing(state, 'marquise', action.clearingId)) {
        throw new Error('Cannot place wood in that clearing.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId) || !cardMatchesClearing(state, card.suit, action.clearingId, true)) {
        throw new Error('Must spend a card matching the sawmill clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.tokens.push({
        id: `wood_ow_${action.clearingId}_${state.log.length}`,
        owner: 'marquise',
        type: 'wood',
      });
      p.woodInSupply -= 1;
      p.actionsRemaining -= 1;
      addLog(state, 'marquise', `Overworked sawmill in clearing ${action.clearingId} (+1 wood).`);
      break;
    }

    case 'marquiseSpendBird': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Can only spend bird cards for extra actions in Daylight.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || card.suit !== 'bird' || !p.hand.includes(action.cardId)) {
        throw new Error('Must spend a Bird card from hand.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      p.actionsRemaining += 1;
      addLog(state, 'marquise', `Spent ${card.name} (Bird) for +1 Daylight action.`);
      break;
    }

    // === EYRIE DYNASTIES ===
    case 'eyrieAddToDecree': {
      if (action.faction !== 'eyrie' || state.turnPhase !== 'birdsong') {
        throw new Error('Can only add to the Decree in Birdsong.');
      }
      if (p.decreeCardsAddedThisTurn >= 2) {
        throw new Error('Already added 2 cards to the Decree this turn.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) {
        throw new Error('Card not in hand.');
      }
      if (card.suit === 'bird' && p.decreeBirdAddedThisTurn) {
        throw new Error('Only one Bird card may be added to the Decree per turn (7.4.2).');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.decree[action.column].push(action.cardId);
      p.decreeCardsAddedThisTurn += 1;
      if (card.suit === 'bird') p.decreeBirdAddedThisTurn = true;
      addLog(state, 'eyrie', `Added ${card.name} (${card.suit}) to Decree [${action.column.toUpperCase()}].`);
      break;
    }

    case 'eyrieResolveDecree': {
      if (action.faction !== 'eyrie' || state.turnPhase !== 'daylight') {
        throw new Error('Can only resolve the Decree in Daylight.');
      }
      const curCol = getEyrieCurrentDecreeColumn(p);
      if (!curCol || curCol !== action.column) {
        throw new Error(`Must resolve the ${curCol ?? 'next'} Decree column first (7.5.2).`);
      }
      if (!p.decree[action.column].includes(action.cardId) || p.decreeResolved[action.column].includes(action.cardId)) {
        throw new Error('Card is not unresolved in that Decree column.');
      }
      const card = ALL_CARDS[action.cardId]!;
      const c = state.clearings[action.clearingId];
      if (!c || !cardMatchesClearing(state, card.suit, action.clearingId, true)) {
        throw new Error('Clearing does not match the Decree card suit.');
      }

      if (action.column === 'recruit') {
        const wNeeded = p.eyrieLeader === 'charismatic' ? 2 : 1;
        if (
          !c.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') ||
          !canPlaceInClearing(state, 'eyrie', c.id) ||
          p.warriorsInSupply < wNeeded
        ) {
          triggerEyrieTurmoil(state);
          startTurnPhase(state, 'evening');
          break;
        }
        c.warriors.eyrie = (c.warriors.eyrie ?? 0) + wNeeded;
        p.warriorsInSupply -= wNeeded;
        p.decreeResolved.recruit.push(action.cardId);
        addLog(state, 'eyrie', `Decree [Recruit]: Placed ${wNeeded} warrior(s) in clearing ${c.id}.`);
      } else if (action.column === 'move') {
        const toId = action.toClearingId ?? 0;
        const count = action.count ?? 1;
        if (
          count <= 0 ||
          (c.warriors.eyrie ?? 0) < count ||
          !canMoveBetween(state, 'eyrie', c.id, toId)
        ) {
          triggerEyrieTurmoil(state);
          startTurnPhase(state, 'evening');
          break;
        }
        c.warriors.eyrie = (c.warriors.eyrie ?? 0) - count;
        state.clearings[toId]!.warriors.eyrie = (state.clearings[toId]!.warriors.eyrie ?? 0) + count;
        p.decreeResolved.move.push(action.cardId);
        addLog(state, 'eyrie', `Decree [Move]: Moved ${count} warrior(s) from clearing ${c.id} to ${toId}.`);
        if (state.clearings[toId]!.tokens.some((t) => t.type === 'sympathy')) {
          triggerOutrage(state, 'eyrie', toId, 'moved into');
        }
      } else if (action.column === 'battle') {
        const def = action.defender;
        if (!def || !canInitiateBattle(state, 'eyrie', def, c.id)) {
          triggerEyrieTurmoil(state);
          startTurnPhase(state, 'evening');
          break;
        }
        p.decreeResolved.battle.push(action.cardId);
        startBattle(state, c.id, 'eyrie', def);
      } else if (action.column === 'build') {
        if (
          getClearingRuler(state, c.id) !== 'eyrie' ||
          c.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') ||
          openBuildingSlots(c, state) <= 0 ||
          !canPlaceInClearing(state, 'eyrie', c.id) ||
          p.roostsBuilt >= 7
        ) {
          triggerEyrieTurmoil(state);
          startTurnPhase(state, 'evening');
          break;
        }
        c.buildings.push({
          id: `eyrie_roost_${c.id}_${state.log.length}`,
          owner: 'eyrie',
          type: 'roost',
        });
        p.roostsBuilt += 1;
        p.decreeResolved.build.push(action.cardId);
        addLog(state, 'eyrie', `Decree [Build]: Built a roost in clearing ${c.id}.`);
      }

      if (!getEyrieCurrentDecreeColumn(p) && !state.activeBattle && state.pendingPrompts.length === 0) {
        startTurnPhase(state, 'evening');
      }
      break;
    }

    // === WOODLAND ALLIANCE ===
    case 'allianceRevolt': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'birdsong') {
        throw new Error('Alliance can only Revolt in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      if (!c || !c.tokens.some((t) => t.owner === 'alliance' && t.type === 'sympathy')) {
        throw new Error('Must choose a sympathetic clearing to Revolt.');
      }
      const baseSuit = getClearingBaseSuit(state, action.clearingId);
      if (p.basesBuilt[baseSuit] || c.tokens.some((t) => t.type === 'enclave_militant')) {
        throw new Error(`The ${baseSuit} base is already on the map or blocked by a Militant enclave.`);
      }
      if (openBuildingSlots(c, state) <= 0 || !canPlaceInClearing(state, 'alliance', action.clearingId)) {
        throw new Error('Cannot place base in that clearing.');
      }
      const [s1, s2] = action.supporterIds;
      if (!s1 || !s2 || s1 === s2 || !p.supporters.includes(s1) || !p.supporters.includes(s2)) {
        throw new Error('Must spend 2 supporters from your Supporters stack.');
      }
      if (
        !cardMatchesClearing(state, ALL_CARDS[s1]!.suit, action.clearingId, true) ||
        !cardMatchesClearing(state, ALL_CARDS[s2]!.suit, action.clearingId, true)
      ) {
        throw new Error('Both spent supporters must match the clearing suit.');
      }

      p.supporters = p.supporters.filter((id) => id !== s1 && id !== s2);
      discardCard(state, s1);
      discardCard(state, s2);

      // 8.4.1.III Remove all enemy pieces, place base, place warriors = matching sympathetic clearings, +1 officer
      removeAllEnemyPiecesInClearing(state, action.clearingId, 'alliance');
      c.buildings.push({
        id: `alliance_base_${baseSuit}_${action.clearingId}`,
        owner: 'alliance',
        type: `base_${baseSuit}`,
      });
      p.basesBuilt[baseSuit] = true;

      const matchingSymCount = Object.values(state.clearings).filter(
        (cl) =>
          cl.tokens.some((t) => t.type === 'sympathy') &&
          getClearingSuits(state, cl.id).includes(baseSuit),
      ).length;
      const wToPlace = Math.min(matchingSymCount, p.warriorsInSupply);
      c.warriors.alliance = (c.warriors.alliance ?? 0) + wToPlace;
      p.warriorsInSupply -= wToPlace;
      if (p.warriorsInSupply > 0) {
        p.officers += 1;
        p.warriorsInSupply -= 1;
      }
      addLog(state, 'alliance', `REVOLT in clearing ${action.clearingId}! Placed ${baseSuit} base, ${wToPlace} warrior(s), and +1 officer.`);
      break;
    }

    case 'allianceSpreadSympathy': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'birdsong') {
        throw new Error('Alliance can only Spread Sympathy in Birdsong.');
      }
      if (p.sympathyPlaced >= 10) throw new Error('All 10 sympathy tokens are already on the map.');
      const c = state.clearings[action.clearingId];
      if (!c || c.tokens.some((t) => t.type === 'sympathy') || !canPlaceInClearing(state, 'alliance', action.clearingId)) {
        throw new Error('Clearing is already sympathetic or blocked.');
      }
      const symClearings = Object.values(state.clearings)
        .filter((cl) => cl.tokens.some((t) => t.type === 'sympathy'))
        .map((cl) => cl.id);
      if (symClearings.length > 0) {
        const isAdjacentToSym = symClearings.some((sId) =>
          getAdjacentClearings(state, sId).includes(action.clearingId),
        );
        const anyAdjacentUnsymExists = symClearings.some((sId) =>
          getAdjacentClearings(state, sId).some(
            (adjId) =>
              !state.clearings[adjId]!.tokens.some((t) => t.type === 'sympathy') &&
              canPlaceInClearing(state, 'alliance', adjId),
          ),
        );
        if (anyAdjacentUnsymExists && !isAdjacentToSym) {
          throw new Error('Must spread sympathy to a clearing adjacent to an existing sympathetic clearing.');
        }
      }

      const baseCost = ALLIANCE_SYMPATHY_COST[p.sympathyPlaced]!;
      const martialLaw = state.factions.some(
        (f) => f !== 'alliance' && areEnemies(state, 'alliance', f) && countFactionWarriorsInClearing(c, f) >= 3,
      );
      const totalCost = baseCost + (martialLaw ? 1 : 0);
      if (action.supporterIds.length !== totalCost) {
        throw new Error(`Must spend ${totalCost} matching supporter(s)${martialLaw ? ' (includes +1 for Martial Law)' : ''}.`);
      }
      for (const sid of action.supporterIds) {
        if (!p.supporters.includes(sid) || !cardMatchesClearing(state, ALL_CARDS[sid]!.suit, action.clearingId, true)) {
          throw new Error('Invalid supporter cards selected.');
        }
      }
      for (const sid of action.supporterIds) {
        const idx = p.supporters.indexOf(sid);
        if (idx >= 0) p.supporters.splice(idx, 1);
        discardCard(state, sid);
      }

      c.tokens.push({
        id: `sym_${action.clearingId}_${state.log.length}`,
        owner: 'alliance',
        type: 'sympathy',
      });
      const vp = ALLIANCE_SYMPATHY_VP[p.sympathyPlaced]!;
      p.sympathyPlaced += 1;
      addLog(state, 'alliance', `Spread Sympathy to clearing ${action.clearingId} (spent ${totalCost} supporters).`);
      if (vp > 0) scoreVp(state, 'alliance', vp, 'Spread Sympathy');
      break;
    }

    case 'allianceMobilize': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'daylight') {
        throw new Error('Can only Mobilize in Daylight.');
      }
      if (!p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      addSupporterCard(state, action.cardId);
      addLog(state, 'alliance', `Mobilized a card into Supporters (${p.supporters.length} supporters).`);
      break;
    }

    case 'allianceTrain': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'daylight') {
        throw new Error('Can only Train in Daylight.');
      }
      if (p.warriorsInSupply <= 0) throw new Error('No warriors in supply to train as an officer.');
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      const matchesBuiltBase = Object.values(state.clearings).some(
        (c) =>
          c.buildings.some((b) => b.owner === 'alliance') &&
          cardMatchesClearing(state, card.suit, c.id, true),
      );
      if (!matchesBuiltBase) {
        throw new Error('Card suit must match the clearing of a built Alliance base (8.5.3).');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      p.officers += 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'alliance', `Trained a new Officer (${p.officers} total officers).`);
      break;
    }

    case 'allianceRecruit': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'evening') {
        throw new Error('Alliance Military Operations happen in Evening.');
      }
      if (p.militaryOpsRemaining <= 0) throw new Error('No Military Operations remaining.');
      if (p.warriorsInSupply <= 0) throw new Error('No warriors in supply.');
      const c = state.clearings[action.clearingId];
      if (!c || !c.buildings.some((b) => b.owner === 'alliance') || !canPlaceInClearing(state, 'alliance', c.id)) {
        throw new Error('Must recruit at an Alliance base.');
      }
      c.warriors.alliance = (c.warriors.alliance ?? 0) + 1;
      p.warriorsInSupply -= 1;
      p.militaryOpsRemaining -= 1;
      addLog(state, 'alliance', `Military Op [Recruit]: Placed 1 warrior at base in clearing ${c.id}.`);
      break;
    }

    case 'allianceOrganize': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'evening') {
        throw new Error('Alliance Military Operations happen in Evening.');
      }
      if (p.militaryOpsRemaining <= 0) throw new Error('No Military Operations remaining.');
      if (p.sympathyPlaced >= 10) throw new Error('All 10 sympathy tokens are on the map.');
      const c = state.clearings[action.clearingId];
      if (
        !c ||
        (c.warriors.alliance ?? 0) <= 0 ||
        c.tokens.some((t) => t.type === 'sympathy') ||
        !canPlaceInClearing(state, 'alliance', c.id)
      ) {
        throw new Error('Must remove an Alliance warrior from an unsympathetic clearing.');
      }
      c.warriors.alliance = (c.warriors.alliance ?? 1) - 1;
      p.warriorsInSupply += 1;
      c.tokens.push({
        id: `sym_org_${c.id}_${state.log.length}`,
        owner: 'alliance',
        type: 'sympathy',
      });
      const vp = ALLIANCE_SYMPATHY_VP[p.sympathyPlaced]!;
      p.sympathyPlaced += 1;
      p.militaryOpsRemaining -= 1;
      addLog(state, 'alliance', `Military Op [Organize]: Replaced warrior with sympathy in clearing ${c.id}.`);
      if (vp > 0) scoreVp(state, 'alliance', vp, 'Organize Sympathy');
      break;
    }

    // === VAGABOND ===
    case 'vagabondSlip': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'birdsong') {
        throw new Error('Vagabond can only Slip in Birdsong.');
      }
      if (p.slippedThisTurn) throw new Error('Already slipped this turn.');
      p.vagabondClearingOrForest = action.toId;
      p.slippedThisTurn = true;
      addLog(state, action.faction, `Slipped to ${action.toId}.`);
      startTurnPhase(state, 'daylight');
      break;
    }

    case 'vagabondMove': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'daylight') {
        throw new Error('Vagabond moves in Daylight.');
      }
      const toC = state.clearings[action.toClearingId];
      if (!toC || toC.tokens.some((t) => t.type === 'scorched_earth')) {
        throw new Error('Invalid destination clearing.');
      }
      const fromLoc = p.vagabondClearingOrForest;
      if (fromLoc.startsWith('F')) {
        const f = state.forests[fromLoc];
        if (!f || !f.adjacentClearings.includes(action.toClearingId)) {
          throw new Error('Clearing is not adjacent to current forest.');
        }
      } else {
        const fromId = Number(fromLoc);
        if (!canMoveBetween(state, action.faction, fromId, action.toClearingId, { ignoreRule: true })) {
          throw new Error('Cannot move to that clearing.');
        }
      }

      // Check Hostile warriors in destination (9.2.9.IIIb: requires 2 Boots instead of 1)
      const destHasHostileWarriors = state.factions.some(
        (f) => p.relationships[f] === 'hostile' && countFactionWarriorsInClearing(toC, f) > 0,
      );
      const bootsNeeded = destHasHostileWarriors ? 2 : 1;
      const readyBoots = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted && it.type === 'boot');
      if (readyBoots.length < bootsNeeded) {
        throw new Error(`Need ${bootsNeeded} unexhausted Boot(s) to move into clearing ${action.toClearingId}.`);
      }
      for (let i = 0; i < bootsNeeded; i++) {
        readyBoots[i]!.exhausted = true;
      }

      // Moving with Allied warriors (9.2.9.IIb)
      if (
        action.alliedFaction &&
        p.relationships[action.alliedFaction] === 3 &&
        !fromLoc.startsWith('F') &&
        (action.alliedCount ?? 0) > 0
      ) {
        const fromC = state.clearings[Number(fromLoc)]!;
        const availW = fromC.warriors[action.alliedFaction] ?? 0;
        const moveW = Math.min(availW, action.alliedCount ?? 0);
        if (moveW > 0) {
          fromC.warriors[action.alliedFaction] = availW - moveW;
          toC.warriors[action.alliedFaction] = (toC.warriors[action.alliedFaction] ?? 0) + moveW;
        }
      }

      p.vagabondClearingOrForest = String(action.toClearingId);
      addLog(state, action.faction, `Moved to clearing ${action.toClearingId} (exhausted ${bootsNeeded} Boot${bootsNeeded > 1 ? 's' : ''}).`);
      break;
    }

    case 'vagabondExplore': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'daylight') {
        throw new Error('Vagabond can only Explore in Daylight.');
      }
      const cid = Number(p.vagabondClearingOrForest);
      const c = state.clearings[cid];
      if (!c || c.ruinItems.length === 0) throw new Error('No ruin in your current clearing.');
      const torch = p.vagabondItems.find((it) => !it.damaged && !it.exhausted && it.type === 'torch');
      if (!torch) throw new Error('Need an unexhausted Torch to Explore.');
      torch.exhausted = true;
      const item = c.ruinItems.shift()!;
      p.vagabondItems.push({
        id: `${action.faction}_ruin_${item}_${state.log.length}`,
        type: item,
        exhausted: false,
        damaged: false,
        origin: 'R',
      });
      addLog(state, action.faction, `Explored ruin in clearing ${cid} and found ${item}!`);
      scoreVp(state, action.faction, 1, `Explored ruin (${item})`);
      break;
    }

    case 'vagabondAid': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'daylight') {
        throw new Error('Vagabond can only Aid in Daylight.');
      }
      const cid = Number(p.vagabondClearingOrForest);
      if (!cid || !hasFactionPieceInClearing(state, action.targetFaction, cid)) {
        throw new Error('Target faction has no pieces in your clearing.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId) || !cardMatchesClearing(state, card.suit, cid, true)) {
        throw new Error('Must give a card matching your clearing.');
      }
      const exhItem = p.vagabondItems.find((it) => it.id === action.exhaustItemId && !it.damaged && !it.exhausted);
      if (!exhItem) throw new Error('Must exhaust an undamaged face-up item.');

      exhItem.exhausted = true;
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      const targetPlayer = state.players[action.targetFaction]!;
      if (targetPlayer.seatKind === 'bot') {
        discardCard(state, action.cardId);
        scoreVp(state, action.targetFaction, 1, 'Poor Manual Dexterity (Aided)');
      } else {
        targetPlayer.hand.push(action.cardId);
      }

      // Take 1 crafted item if any
      if (targetPlayer.craftedItems.length > 0) {
        const takeIdx = action.takeItem ? targetPlayer.craftedItems.indexOf(action.takeItem) : 0;
        const [taken] = targetPlayer.craftedItems.splice(Math.max(0, takeIdx), 1);
        if (taken) {
          p.vagabondItems.push({
            id: `${action.faction}_aided_${taken}_${state.log.length}`,
            type: taken,
            exhausted: false,
            damaged: false,
            origin: 'crafted',
          });
        }
      }

      // Relationship improvement (9.2.9.I & IIa)
      const rel = p.relationships[action.targetFaction];
      if (rel !== 'hostile' && rel !== undefined) {
        const aidsCount = (p.aidsThisTurn[action.targetFaction] ?? 0) + 1;
        p.aidsThisTurn[action.targetFaction] = aidsCount;
        if (rel === 3) {
          // 9.2.9.IIa Aiding Ally scores 2 VP each time
          scoreVp(state, action.faction, 2, `Aided Ally ${FACTIONS[action.targetFaction].shortName}`);
        } else {
          const neededForNext = rel + 1; // 0->1 needs 1, 1->2 needs 2, 2->3 needs 3
          if (aidsCount >= neededForNext) {
            p.aidsThisTurn[action.targetFaction] = 0;
            const nextLevel = (rel + 1) as 1 | 2 | 3;
            p.relationships[action.targetFaction] = nextLevel;
            const vp = nextLevel === 1 ? 1 : 2;
            scoreVp(state, action.faction, vp, `Improved relationship with ${FACTIONS[action.targetFaction].shortName}`);
          }
        }
      }
      addLog(state, action.faction, `Aided ${FACTIONS[action.targetFaction].shortName} in clearing ${cid}.`);
      break;
    }

    case 'vagabondQuest': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'daylight') {
        throw new Error('Vagabond can only Quest in Daylight.');
      }
      const cid = Number(p.vagabondClearingOrForest);
      const qIdx = state.activeQuests.indexOf(action.questId);
      const quest = ALL_QUESTS[action.questId];
      if (!cid || qIdx < 0 || !quest || !cardMatchesClearing(state, quest.suit, cid, false)) {
        throw new Error('Quest does not match your current clearing.');
      }
      const [id1, id2] = action.itemIds;
      const it1 = p.vagabondItems.find((it) => it.id === id1 && !it.damaged && !it.exhausted);
      const it2 = p.vagabondItems.find((it) => it.id === id2 && !it.damaged && !it.exhausted && it.id !== id1);
      if (!it1 || !it2) throw new Error('Must exhaust two undamaged items.');

      const isCheatCon = p.vagabondCharacter === 'cheat' && !p.specialUsedThisTurn;
      const isAdventurerImprovise = p.vagabondCharacter === 'adventurer' && !p.specialUsedThisTurn;
      const exactMatch =
        (it1.type === quest.items[0] && it2.type === quest.items[1]) ||
        (it1.type === quest.items[1] && it2.type === quest.items[0]);

      if (!exactMatch && !isCheatCon && !isAdventurerImprovise) {
        throw new Error(`Quest requires ${quest.items[0]} and ${quest.items[1]}.`);
      }

      it1.exhausted = true;
      it2.exhausted = true;
      if (!exactMatch && isAdventurerImprovise) {
        p.specialUsedThisTurn = true;
        if (it1.type !== quest.items[0] && it1.type !== quest.items[1]) it1.damaged = true;
        else it2.damaged = true;
      }

      state.activeQuests.splice(qIdx, 1);
      p.completedQuests.push(quest.id);
      if (!exactMatch && isCheatCon) {
        p.specialUsedThisTurn = true;
        state.questDeck.push(quest.id);
      }

      if (action.reward === 'cards') {
        drawCards(state, action.faction, 2);
        addLog(state, action.faction, `Completed Quest "${quest.name}" and drew 2 cards.`);
      } else {
        const matchingCompleted = p.completedQuests.filter((qid) => ALL_QUESTS[qid]?.suit === quest.suit).length;
        scoreVp(state, action.faction, matchingCompleted, `Quest "${quest.name}"`);
      }

      const nextQ = state.questDeck.shift();
      if (nextQ) state.activeQuests.push(nextQ);
      break;
    }

    case 'vagabondStrike': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'daylight') {
        throw new Error('Vagabond can only Strike in Daylight.');
      }
      const cid = Number(p.vagabondClearingOrForest);
      const c = state.clearings[cid];
      if (!c) throw new Error('Must be in a clearing to Strike.');
      const crossbow = p.vagabondItems.find((it) => !it.damaged && !it.exhausted && it.type === 'crossbow');
      if (!crossbow) throw new Error('Need an unexhausted Crossbow to Strike.');
      if (countFactionWarriorsInClearing(c, action.targetFaction) > 0) {
        crossbow.exhausted = true;
        removeWarriorsFromClearing(state, cid, action.targetFaction, 1, action.faction, { inBattle: false });
        addLog(state, action.faction, `Strike! Removed 1 ${FACTIONS[action.targetFaction].shortName} warrior in clearing ${cid}.`);
      } else {
        const bIdx = c.buildings.findIndex((b) => b.owner === action.targetFaction);
        const tIdx = c.tokens.findIndex((t) => t.owner === action.targetFaction);
        if (bIdx < 0 && tIdx < 0) throw new Error('Target has no pieces in your clearing.');
        crossbow.exhausted = true;
        if (bIdx >= 0) removeBuildingFromClearing(state, cid, bIdx, action.faction, false);
        else removeTokenFromClearing(state, cid, tIdx, action.faction, { inBattle: false });
        addLog(state, action.faction, `Strike! Removed a ${FACTIONS[action.targetFaction].shortName} piece in clearing ${cid}.`);
      }
      break;
    }

    case 'vagabondRepair': {
      if ((action.faction !== 'vagabond' && action.faction !== 'vagabond2') || state.turnPhase !== 'daylight') {
        throw new Error('Vagabond can only Repair in Daylight.');
      }
      const damaged = p.vagabondItems.find((it) => it.id === action.damagedItemId && it.damaged);
      const hammer = p.vagabondItems.find(
        (it) => !it.damaged && !it.exhausted && it.type === 'hammer' && it.id !== action.damagedItemId,
      );
      if (!damaged || !hammer) throw new Error('Need an unexhausted Hammer and a damaged item.');
      hammer.exhausted = true;
      damaged.damaged = false;
      addLog(state, action.faction, `Repaired ${damaged.type}.`);
      break;
    }

    case 'vagabondSpecial': {
      executeVagabondSpecialAction(state, action);
      break;
    }

    // === LIZARD CULT ===
    case 'lizardConspiracy': {
      if (action.faction !== 'lizard' || state.turnPhase !== 'birdsong') {
        throw new Error('Lizard Cult performs Conspiracies in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      if (!c || !getClearingSuits(state, action.clearingId).includes(p.outcastSuit)) {
        throw new Error(`Conspiracies can only be performed in ${p.outcastSuit} (Outcast) clearings.`);
      }
      const baseCost = action.kind === 'sanctify' ? 3 : 2;
      const cost = p.outcastHated ? baseCost - 1 : baseCost;
      if (p.acolytes < cost) throw new Error(`Need ${cost} acolytes for ${action.kind}.`);

      if (action.kind === 'crusade') {
        p.acolytes -= cost;
        p.warriorsInSupply += cost;
        if (action.toClearingId && canMoveBetween(state, 'lizard', action.clearingId, action.toClearingId)) {
          const moveW = Math.min(c.warriors.lizard ?? 0, action.count ?? 1);
          if (moveW <= 0) throw new Error('Must move at least 1 warrior in Crusade.');
          c.warriors.lizard = (c.warriors.lizard ?? 0) - moveW;
          state.clearings[action.toClearingId]!.warriors.lizard =
            (state.clearings[action.toClearingId]!.warriors.lizard ?? 0) + moveW;
          if (action.targetFaction && canInitiateBattle(state, 'lizard', action.targetFaction, action.toClearingId)) {
            startBattle(state, action.toClearingId, 'lizard', action.targetFaction);
          }
        } else if (action.targetFaction && canInitiateBattle(state, 'lizard', action.targetFaction, action.clearingId)) {
          startBattle(state, action.clearingId, 'lizard', action.targetFaction);
        } else {
          throw new Error('Invalid Crusade target.');
        }
      } else if (action.kind === 'convert') {
        if (
          !action.targetFaction ||
          (c.warriors[action.targetFaction] ?? 0) <= 0 ||
          p.warriorsInSupply <= 0 ||
          !canPlaceInClearing(state, 'lizard', action.clearingId)
        ) {
          throw new Error('Cannot Convert in that clearing.');
        }
        p.acolytes -= cost;
        p.warriorsInSupply += cost;
        removeWarriorsFromClearing(state, action.clearingId, action.targetFaction, 1, 'lizard');
        c.warriors.lizard = (c.warriors.lizard ?? 0) + 1;
        p.warriorsInSupply -= 1;
        addLog(state, 'lizard', `Convert! Replaced a ${FACTIONS[action.targetFaction].shortName} warrior in clearing ${action.clearingId}.`);
      } else if (action.kind === 'sanctify') {
        const gSuit = getClearingBaseSuit(state, action.clearingId);
        const bIdx = c.buildings.findIndex(
          (b) => b.owner === (action.targetFaction ?? b.owner) && b.owner !== 'lizard',
        );
        if (bIdx < 0 || p.gardensBuilt[gSuit] >= 5 || !canPlaceInClearing(state, 'lizard', action.clearingId)) {
          throw new Error('Cannot Sanctify in that clearing.');
        }
        p.acolytes -= cost;
        p.warriorsInSupply += cost;
        removeBuildingFromClearing(state, action.clearingId, bIdx, 'lizard', false);
        c.buildings.push({
          id: `lizard_garden_${action.clearingId}_${state.log.length}`,
          owner: 'lizard',
          type: `garden_${gSuit}`,
        });
        p.gardensBuilt[gSuit] += 1;
        addLog(state, 'lizard', `Sanctify! Replaced enemy building with a ${gSuit} garden in clearing ${action.clearingId}.`);
      }
      break;
    }

    case 'lizardRitual': {
      if (action.faction !== 'lizard' || state.turnPhase !== 'daylight') {
        throw new Error('Lizard Cult performs Rituals in Daylight.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');

      if (action.kind === 'sacrifice') {
        if (card.suit !== 'bird') throw new Error('Sacrifice requires revealing a Bird card (10.5.4).');
        if (p.warriorsInSupply <= 0) throw new Error('No warriors in supply to place in Acolytes.');
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
        p.warriorsInSupply -= 1;
        p.acolytes += 1;
        addLog(state, 'lizard', `Ritual [Sacrifice]: Revealed ${card.name} to gain +1 Acolyte (${p.acolytes} total).`);
        break;
      }

      // 10.2.2 Hatred of Birds: Bird cards are not wild for Cult rituals!
      if (card.suit === 'bird') {
        throw new Error('Hatred of Birds: Bird cards are not wild for Cult rituals (10.2.2).');
      }

      if (action.kind === 'build') {
        const cid = action.clearingId ?? 0;
        const c = state.clearings[cid];
        const gSuit = getClearingBaseSuit(state, cid);
        if (
          !c ||
          getClearingRuler(state, cid) !== 'lizard' ||
          !cardMatchesClearing(state, card.suit, cid, false) ||
          openBuildingSlots(c, state) <= 0 ||
          p.gardensBuilt[gSuit] >= 5 ||
          !canPlaceInClearing(state, 'lizard', cid)
        ) {
          throw new Error('Cannot Build a garden in that clearing.');
        }
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
        c.buildings.push({
          id: `lizard_garden_${cid}_${state.log.length}`,
          owner: 'lizard',
          type: `garden_${gSuit}`,
        });
        p.gardensBuilt[gSuit] += 1;
        addLog(state, 'lizard', `Ritual [Build]: Built a ${gSuit} garden in clearing ${cid}.`);
      } else if (action.kind === 'recruit') {
        const cid = action.clearingId ?? 0;
        const c = state.clearings[cid];
        if (
          !c ||
          !cardMatchesClearing(state, card.suit, cid, false) ||
          p.warriorsInSupply <= 0 ||
          !canPlaceInClearing(state, 'lizard', cid)
        ) {
          throw new Error('Cannot Recruit in that clearing.');
        }
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
        c.warriors.lizard = (c.warriors.lizard ?? 0) + 1;
        p.warriorsInSupply -= 1;
        addLog(state, 'lizard', `Ritual [Recruit]: Placed 1 warrior in clearing ${cid}.`);
      } else if (action.kind === 'score') {
        if (card.suit !== 'fox' && card.suit !== 'rabbit' && card.suit !== 'mouse') {
          throw new Error('Can only Score fox, rabbit, or mouse gardens.');
        }
        if (p.scoredSuitsThisTurn.includes(card.suit)) {
          throw new Error(`Already scored ${card.suit} gardens this turn.`);
        }
        const gCount = p.gardensBuilt[card.suit];
        if (gCount <= 0) throw new Error(`No ${card.suit} gardens on the map.`);
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        discardCard(state, action.cardId);
        p.scoredSuitsThisTurn.push(card.suit);
        const vp = LIZARD_GARDEN_SCORE_VP[gCount]!;
        scoreVp(state, 'lizard', vp, `${gCount} ${card.suit} Garden(s)`);
      }
      break;
    }

    // === RIVERFOLK COMPANY ===
    case 'riverfolkBuyService': {
      if (state.turnPhase !== 'birdsong' || action.faction === 'riverfolk') {
        throw new Error('Other players buy Riverfolk services at the start of their Birdsong (11.2.6).');
      }
      const rf = state.players.riverfolk;
      if (!rf) throw new Error('Riverfolk Company is not in play.');
      const tradePostsWithBuyer = Object.values(state.clearings).filter(
        (c) =>
          c.tokens.some((t) => t.owner === 'riverfolk' && t.type.startsWith('tradepost_')) &&
          hasFactionPieceInClearing(state, action.faction, c.id),
      ).length;
      if (p.servicesBoughtThisTurn >= 1 + tradePostsWithBuyer) {
        throw new Error('Reached limit of Riverfolk services you can buy this turn (1 + trade posts with your pieces).');
      }
      const cost = rf.serviceCosts[action.service];
      if (action.faction === 'vagabond' || action.faction === 'vagabond2') {
        if (action.service === 'mercenaries') {
          throw new Error('Vagabond cannot buy Riverfolk Mercenaries (11.2.7.IIIb).');
        }
        const readyItems = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
        if (readyItems.length < cost || rf.warriorsInSupply < cost) {
          throw new Error(`Need ${cost} unexhausted items to pay for service.`);
        }
        for (let i = 0; i < cost; i++) {
          readyItems[i]!.exhausted = true;
          rf.payments.push('riverfolk');
          rf.warriorsInSupply -= 1;
        }
      } else {
        if (p.warriorsInSupply < cost) {
          throw new Error(`Need ${cost} warriors in supply to pay for ${action.service}.`);
        }
        for (let i = 0; i < cost; i++) {
          rf.payments.push(action.faction);
          p.warriorsInSupply -= 1;
        }
      }

      if (action.service === 'handCard') {
        if (!action.cardId || !rf.hand.includes(action.cardId)) {
          throw new Error('Must choose a card from the Riverfolk hand.');
        }
        rf.hand.splice(rf.hand.indexOf(action.cardId), 1);
        p.hand.push(action.cardId);
      } else if (action.service === 'riverboats') {
        p.hasRiverboatsThisTurn = true;
      } else if (action.service === 'mercenaries') {
        p.hasMercenariesThisTurn = true;
      }
      p.servicesBoughtThisTurn += 1;
      addLog(state, action.faction, `Bought Riverfolk service [${action.service}] for ${cost} fund(s).`);
      break;
    }

    case 'riverfolkDraw': {
      if (action.faction !== 'riverfolk' || state.turnPhase !== 'daylight') {
        throw new Error('Riverfolk draws in Daylight.');
      }
      if (p.funds.length <= 0) throw new Error('Need 1 Fund to commit.');
      p.committed.push(p.funds.shift()!);
      drawCards(state, 'riverfolk', 1);
      addLog(state, 'riverfolk', 'Committed 1 fund to draw 1 card.');
      break;
    }

    case 'riverfolkRecruit': {
      if (action.faction !== 'riverfolk' || state.turnPhase !== 'daylight') {
        throw new Error('Riverfolk recruits in Daylight.');
      }
      if (p.funds.length <= 0 || p.warriorsInSupply <= 0) {
        throw new Error('Need 1 Fund and 1 warrior in supply.');
      }
      const c = state.clearings[action.clearingId];
      if (!c || !c.isRiver || !canPlaceInClearing(state, 'riverfolk', c.id)) {
        throw new Error('Must recruit in a river clearing.');
      }
      const spentOwner = p.funds.shift()!;
      state.players[spentOwner].warriorsInSupply += 1;
      c.warriors.riverfolk = (c.warriors.riverfolk ?? 0) + 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'riverfolk', `Spent 1 fund to recruit 1 warrior in river clearing ${c.id}.`);
      break;
    }

    case 'riverfolkTradePost': {
      if (action.faction !== 'riverfolk' || state.turnPhase !== 'daylight') {
        throw new Error('Riverfolk builds Trade Posts in Daylight.');
      }
      const c = state.clearings[action.clearingId];
      if (!c || c.tokens.some((t) => t.type.startsWith('tradepost_')) || !canPlaceInClearing(state, 'riverfolk', c.id)) {
        throw new Error('Clearing already has a trade post or is blocked.');
      }
      const ruler = getClearingRuler(state, c.id);
      if (!ruler) throw new Error('Clearing must be ruled by a player to establish a Trade Post (11.5.6.I).');
      const rulerFundsCount = p.funds.filter((f) => f === ruler).length;
      if (rulerFundsCount < 2) {
        throw new Error(`Must spend 2 funds belonging to the clearing's ruler (${FACTIONS[ruler].shortName}).`);
      }
      const suit = getClearingBaseSuit(state, c.id);
      const slotIdx = p.tradePostsBuilt[suit].findIndex((built, i) => !built && !p.tradePostsDestroyed[suit][i]);
      if (slotIdx < 0) throw new Error(`No ${suit} trade posts left on track.`);

      // Spend 2 funds of ruler
      let removed = 0;
      p.funds = p.funds.filter((f) => {
        if (f === ruler && removed < 2) {
          removed += 1;
          state.players[ruler].warriorsInSupply += 1;
          return false;
        }
        return true;
      });

      p.tradePostsBuilt[suit][slotIdx] = true;
      c.tokens.push({
        id: `tp_${suit}_${c.id}`,
        owner: 'riverfolk',
        type: `tradepost_${suit}`,
      });
      if (p.warriorsInSupply > 0) {
        c.warriors.riverfolk = (c.warriors.riverfolk ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }
      addLog(state, 'riverfolk', `Established ${suit} Trade Post with garrison in clearing ${c.id}!`);
      scoreVp(state, 'riverfolk', 2, `Trade Post in clearing ${c.id}`);
      break;
    }

    case 'riverfolkSetPrices': {
      if (action.faction !== 'riverfolk') throw new Error('Only Riverfolk can set service prices.');
      p.serviceCosts = {
        handCard: action.handCard,
        riverboats: action.riverboats,
        mercenaries: action.mercenaries,
      };
      addLog(
        state,
        'riverfolk',
        `Set Service Costs: Hand Card=${action.handCard}, Riverboats=${action.riverboats}, Mercenaries=${action.mercenaries}.`,
      );
      break;
    }

    // === UNDERGROUND DUCHY ===
    case 'duchyBuild': {
      if (action.faction !== 'duchy' || state.turnPhase !== 'daylight') {
        throw new Error('Duchy builds in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No Assembly actions remaining.');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        getClearingRuler(state, c.id) !== 'duchy' ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        openBuildingSlots(c, state) <= 0 ||
        !canPlaceInClearing(state, 'duchy', c.id)
      ) {
        throw new Error('Cannot build in that clearing.');
      }
      if (
        (action.buildingType === 'citadel' && p.citadelsBuilt >= 3) ||
        (action.buildingType === 'market' && p.marketsBuilt >= 3)
      ) {
        throw new Error(`All 3 ${action.buildingType}s are already built.`);
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.revealedCards.push(action.cardId);
      c.buildings.push({
        id: `duchy_${action.buildingType}_${c.id}_${state.log.length}`,
        owner: 'duchy',
        type: action.buildingType,
      });
      if (action.buildingType === 'citadel') p.citadelsBuilt += 1;
      else p.marketsBuilt += 1;
      p.actionsRemaining -= 1;
      addLog(state, 'duchy', `Assembly [Build]: Revealed ${card.name} to build a ${action.buildingType} in clearing ${c.id}.`);
      break;
    }

    case 'duchyRecruit': {
      if (action.faction !== 'duchy' || state.turnPhase !== 'daylight') {
        throw new Error('Duchy recruits in Daylight.');
      }
      if (p.actionsRemaining <= 0 || p.warriorsInSupply <= 0) {
        throw new Error('No Assembly actions or warriors remaining.');
      }
      p.burrowWarriors += 1;
      p.warriorsInSupply -= 1;
      p.actionsRemaining -= 1;
      addLog(state, 'duchy', `Assembly [Recruit]: Placed 1 warrior in the Burrow (${p.burrowWarriors} total).`);
      break;
    }

    case 'duchyDig': {
      if (action.faction !== 'duchy' || state.turnPhase !== 'daylight') {
        throw new Error('Duchy digs in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No Assembly actions remaining.');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        c.tokens.some((t) => t.type === 'tunnel') ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        !canPlaceInClearing(state, 'duchy', c.id)
      ) {
        throw new Error('Cannot Dig a tunnel in that clearing.');
      }
      if (p.tunnelsInSupply <= 0) {
        const oldCid =
          action.removeTunnelClearingId ??
          Object.values(state.clearings).find((cl) => cl.tokens.some((t) => t.type === 'tunnel'))?.id;
        if (!oldCid) throw new Error('No tunnel available to move.');
        const oldC = state.clearings[oldCid]!;
        const tIdx = oldC.tokens.findIndex((t) => t.type === 'tunnel');
        if (tIdx >= 0) {
          oldC.tokens.splice(tIdx, 1);
          p.tunnelsInSupply += 1;
        }
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.tokens.push({
        id: `tunnel_${c.id}_${state.log.length}`,
        owner: 'duchy',
        type: 'tunnel',
      });
      p.tunnelsInSupply -= 1;
      const moveW = Math.min(4, Math.max(1, action.count), p.burrowWarriors);
      p.burrowWarriors -= moveW;
      c.warriors.duchy = (c.warriors.duchy ?? 0) + moveW;
      p.actionsRemaining -= 1;
      addLog(state, 'duchy', `Assembly [Dig]: Placed tunnel in clearing ${c.id} and moved ${moveW} warrior(s) from the Burrow.`);
      break;
    }

    case 'duchyMinister': {
      if (action.faction !== 'duchy' || state.turnPhase !== 'daylight') {
        throw new Error('Ministers act in Daylight.');
      }
      if (
        !p.swayedMinisters.includes(action.ministerId) ||
        p.usedMinistersThisTurn.includes(action.ministerId)
      ) {
        throw new Error('Minister is not available to act.');
      }
      executeDuchyMinisterAction(state, action);
      p.usedMinistersThisTurn.push(action.ministerId);
      break;
    }

    case 'duchySway': {
      if (action.faction !== 'duchy' || state.turnPhase !== 'daylight') {
        throw new Error('Duchy sways in Daylight.');
      }
      if (p.swayedThisTurn) throw new Error('Can only Sway one minister per turn.');
      if (p.swayedMinisters.includes(action.ministerId)) throw new Error('Minister is already swayed.');
      const minDef = DUCHY_MINISTERS[action.ministerId];
      if (p.crownsRemaining[minDef.rank] <= 0) {
        throw new Error(`No ${minDef.rank} crowns remaining.`);
      }
      if (action.cardIds.length !== minDef.cardsRequired) {
        throw new Error(`${minDef.name} requires revealing ${minDef.cardsRequired} cards.`);
      }
      for (const cid of action.cardIds) {
        if (!p.hand.includes(cid)) throw new Error('Card not in hand.');
      }
      for (const cid of action.cardIds) {
        p.hand.splice(p.hand.indexOf(cid), 1);
        p.revealedCards.push(cid);
      }
      p.swayedMinisters.push(action.ministerId);
      p.crownsRemaining[minDef.rank] -= 1;
      p.swayedThisTurn = true;
      addLog(state, 'duchy', `Swayed ${minDef.name} (${minDef.rank})!`);
      scoreVp(state, 'duchy', minDef.crownVp, `Swayed ${minDef.name}`);
      break;
    }

    // === CORVID CONSPIRACY ===
    case 'corvidFlipPlot': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'birdsong') {
        throw new Error('Corvids flip plots in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      const plot = c?.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp);
      if (!c || !plot || (c.warriors.corvid ?? 0) <= 0) {
        throw new Error('Must have a Corvid warrior and a face-down plot token in the clearing (13.4.2).');
      }
      if (isGovernorBlocking(state, 'corvid', c.id)) {
        throw new Error('Governing Assembly prevents flipping tokens here.');
      }
      plot.faceUp = true;
      const totalFaceUpPlots = Object.values(state.clearings).reduce(
        (acc, cl) => acc + cl.tokens.filter((t) => t.owner === 'corvid' && t.type === 'plot' && t.faceUp).length,
        0,
      );
      addLog(state, 'corvid', `Flipped ${plot.plotType?.toUpperCase()} plot in clearing ${c.id}!`);
      scoreVp(state, 'corvid', totalFaceUpPlots, `Flipped ${plot.plotType} plot`);

      if (plot.plotType === 'bomb') {
        // 13.7.1 Bomb: remove all enemy pieces in its clearing, then remove the bomb token
        removeAllEnemyPiecesInClearing(state, c.id, 'corvid');
        const pIdx = c.tokens.indexOf(plot);
        if (pIdx >= 0) removeTokenFromClearing(state, c.id, pIdx, null);
      } else if (plot.plotType === 'extortion') {
        // 13.7.3 Extortion: take a random card from each enemy player with faction pieces in its clearing
        for (const enemy of state.factions) {
          if (enemy !== 'corvid' && areEnemies(state, 'corvid', enemy) && hasFactionPieceInClearing(state, enemy, c.id)) {
            const ep = state.players[enemy]!;
            if (ep.seatKind === 'bot') {
              drawCards(state, 'corvid', 1);
            } else if (ep.hand.length > 0) {
              const [rIdx, nextRng] = rngInt(state.rngState, ep.hand.length);
              state.rngState = nextRng;
              const [stolen] = ep.hand.splice(rIdx, 1);
              if (stolen) p.hand.push(stolen);
            }
          }
        }
      }
      break;
    }

    case 'corvidRecruit': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'birdsong') {
        throw new Error('Corvids recruit in Birdsong.');
      }
      if (p.corvidRecruitedThisTurn) throw new Error('Corvids can only Recruit once per turn.');
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      const targetSuit: ClearingSuit =
        card.suit === 'bird' ? action.chosenSuit ?? 'fox' : card.suit;
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      let placed = 0;
      for (const c of Object.values(state.clearings)) {
        if (
          getClearingSuits(state, c.id).includes(targetSuit) &&
          canPlaceInClearing(state, 'corvid', c.id) &&
          p.warriorsInSupply > 0
        ) {
          c.warriors.corvid = (c.warriors.corvid ?? 0) + 1;
          p.warriorsInSupply -= 1;
          placed += 1;
        }
      }
      p.corvidRecruitedThisTurn = true;
      addLog(state, 'corvid', `Recruited ${placed} warrior(s) in ${targetSuit} clearings.`);
      break;
    }

    case 'corvidPlot': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'daylight') {
        throw new Error('Corvids place plots in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      const c = state.clearings[action.clearingId];
      const wCost = 1 + p.plotsPlacedThisTurn;
      if (
        !c ||
        c.tokens.some((t) => t.type === 'plot') ||
        (c.warriors.corvid ?? 0) < wCost ||
        !p.plotsInSupply.includes(action.plotType) ||
        !canPlaceInClearing(state, 'corvid', c.id)
      ) {
        throw new Error(`Need ${wCost} Corvid warrior(s) and an open clearing to place a plot.`);
      }
      c.warriors.corvid = (c.warriors.corvid ?? 0) - wCost;
      p.warriorsInSupply += wCost;
      p.plotsInSupply.splice(p.plotsInSupply.indexOf(action.plotType), 1);
      c.tokens.push({
        id: `plot_${c.id}_${state.log.length}`,
        owner: 'corvid',
        type: 'plot',
        plotType: action.plotType,
        faceUp: false,
      });
      p.plotsPlacedThisTurn += 1;
      p.actionsRemaining -= 1;
      addLog(state, 'corvid', `Placed a face-down plot token in clearing ${c.id} (removed ${wCost} warrior${wCost > 1 ? 's' : ''}).`);
      break;
    }

    case 'corvidTrick': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'daylight') {
        throw new Error('Corvids use Trick in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      const cA = state.clearings[action.clearingA];
      const cB = state.clearings[action.clearingB];
      const pA = cA?.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot');
      const pB = cB?.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot');
      if (!pA || !pB || action.clearingA === action.clearingB || Boolean(pA.faceUp) !== Boolean(pB.faceUp)) {
        throw new Error('Must swap two face-up or two face-down plot tokens (13.5.4).');
      }
      const tmpType = pA.plotType;
      pA.plotType = pB.plotType;
      pB.plotType = tmpType;
      p.actionsRemaining -= 1;
      addLog(state, 'corvid', `Trick! Swapped plot tokens between clearings ${action.clearingA} and ${action.clearingB}.`);
      break;
    }

    case 'corvidExert': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'evening') {
        throw new Error('Corvids Exert in Evening.');
      }
      p.exertedThisTurn = true;
      state.turnPhase = 'daylight';
      p.actionsRemaining = 1;
      addLog(state, 'corvid', 'Exert! Taking 1 extra Daylight action instead of drawing cards in Evening.');
      break;
    }

    case 'corvidExposure': {
      const c = state.clearings[action.clearingId];
      const plotIdx = c ? c.tokens.findIndex((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp) : -1;
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        plotIdx < 0 ||
        !card ||
        !p.hand.includes(action.cardId) ||
        !hasFactionPieceInClearing(state, action.faction, c.id) ||
        !cardMatchesClearing(state, card.suit, c.id, true)
      ) {
        throw new Error('Cannot attempt Exposure here.');
      }
      const plot = c.tokens[plotIdx]!;
      if (plot.plotType === action.guessedPlot) {
        removeTokenFromClearing(state, c.id, plotIdx, action.faction, { byExposure: true });
        addLog(state, action.faction, `Exposure SUCCESS! ${FACTIONS[action.faction].shortName} guessed ${action.guessedPlot} in clearing ${c.id} (+1 VP)!`);
      } else {
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        state.players.corvid.hand.push(action.cardId);
        addLog(state, action.faction, `Exposure FAILED in clearing ${c.id} (was not ${action.guessedPlot}); gave ${card.name} to Corvids.`);
      }
      break;
    }

    // === LORD OF THE HUNDREDS ===
    case 'hundredsChooseMood': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'birdsong') {
        throw new Error('Hundreds choose Mood in Birdsong.');
      }
      const moodDef = HUNDREDS_MOODS[action.mood];
      if (
        moodDef.blockedByItem &&
        (p.hoardCommand.includes(moodDef.blockedByItem) || p.hoardProwess.includes(moodDef.blockedByItem))
      ) {
        throw new Error(`Cannot choose ${moodDef.name} because ${moodDef.blockedByItem} is in your Hoard (14.4.4).`);
      }
      p.mood = action.mood;
      addLog(state, 'hundreds', `Warlord Mood is now ${moodDef.name}: ${moodDef.text}`);
      startTurnPhase(state, 'daylight');
      break;
    }

    case 'hundredsLavish': {
      if (action.faction !== 'hundreds' || p.mood !== 'lavish') {
        throw new Error('Can only use Lavish when Mood is Lavish.');
      }
      const warlordC = Object.values(state.clearings).find((c) => c.warlord);
      for (const item of action.itemTypes) {
        const cIdx = p.hoardCommand.indexOf(item);
        const pIdx = p.hoardProwess.indexOf(item);
        if (cIdx >= 0) p.hoardCommand.splice(cIdx, 1);
        else if (pIdx >= 0) p.hoardProwess.splice(pIdx, 1);
        else continue;
        if (warlordC && p.warriorsInSupply > 0) {
          const w = Math.min(2, p.warriorsInSupply);
          warlordC.warriors.hundreds = (warlordC.warriors.hundreds ?? 0) + w;
          p.warriorsInSupply -= w;
        }
      }
      break;
    }

    case 'hundredsBuild': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'daylight') {
        throw new Error('Hundreds build Strongholds in Daylight.');
      }
      if (p.commandRemaining <= 0) throw new Error('No Command actions remaining.');
      if (p.strongholdsBuilt >= 6) throw new Error('All 6 Strongholds are built.');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        getClearingRuler(state, c.id) !== 'hundreds' ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        openBuildingSlots(c, state) <= 0 ||
        !canPlaceInClearing(state, 'hundreds', c.id)
      ) {
        throw new Error('Cannot build a Stronghold in that clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.buildings.push({
        id: `stronghold_${c.id}_${state.log.length}`,
        owner: 'hundreds',
        type: 'stronghold',
      });
      p.strongholdsBuilt += 1;
      p.commandRemaining -= 1;
      addLog(state, 'hundreds', `Built a Stronghold in clearing ${c.id}.`);
      break;
    }

    case 'hundredsAdvance': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'daylight') {
        throw new Error('Advance the Warlord happens in Daylight.');
      }
      if (p.advanceRemaining <= 0) throw new Error('No Advance the Warlord actions remaining.');
      let warlordC = Object.values(state.clearings).find((c) => c.warlord);
      if (!warlordC) throw new Error('The Warlord is not on the map.');

      let didMove = false;
      let didBattle = false;
      if (action.toClearingId && action.toClearingId !== warlordC.id) {
        if (!canMoveBetween(state, 'hundreds', warlordC.id, action.toClearingId)) {
          throw new Error('Warlord cannot move to that clearing.');
        }
        const moveW = Math.min(warlordC.warriors.hundreds ?? 0, action.moveCount ?? 0);
        warlordC.warlord = false;
        warlordC.warriors.hundreds = (warlordC.warriors.hundreds ?? 0) - moveW;
        const destC = state.clearings[action.toClearingId]!;
        destC.warlord = true;
        destC.warriors.hundreds = (destC.warriors.hundreds ?? 0) + moveW;
        if (destC.tokens.some((t) => t.type === 'sympathy')) {
          triggerOutrage(state, 'hundreds', destC.id, 'moved into');
        }
        warlordC = destC;
        didMove = true;
        addLog(state, 'hundreds', `Advance the Warlord: Moved Warlord and ${moveW} warrior(s) to clearing ${destC.id}.`);
      }

      if (action.defender && canInitiateBattle(state, 'hundreds', action.defender, warlordC.id)) {
        startBattle(state, warlordC.id, 'hundreds', action.defender, { loot: action.loot });
        didBattle = true;
      }

      p.advanceRemaining -= 1;
      // 14.7.5 Relentless Mood: if you both move and battle, gain +1 extra Warlord action
      if (p.mood === 'relentless' && didMove && didBattle && !p.relentlessBonusStep) {
        p.advanceRemaining += 1;
        p.relentlessBonusStep = true;
      }
      break;
    }

    case 'hundredsIncite': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'evening') {
        throw new Error('Hundreds Incite mobs in Evening.');
      }
      if (p.mobsInSupply <= 0) throw new Error('No mob tokens left in supply.');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        c.tokens.some((t) => t.type === 'mob') ||
        countFactionWarriorsInClearing(c, 'hundreds') <= 0 ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        !canPlaceInClearing(state, 'hundreds', c.id)
      ) {
        throw new Error('Cannot Incite a mob in that clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.tokens.push({
        id: `mob_${c.id}_${state.log.length}`,
        owner: 'hundreds',
        type: 'mob',
      });
      p.mobsInSupply -= 1;
      addLog(state, 'hundreds', `Incite! Placed a Mob token in clearing ${c.id}.`);

      // 14.7.3 Jubilant Mood: if incited in Warlord's clearing, roll mob die up to 4 times
      if (p.mood === 'jubilant' && c.warlord) {
        for (let i = 0; i < 4 && p.mobsInSupply > 0; i++) {
          const { suit, rngState } = rollMobDie(state.rngState);
          state.rngState = rngState;
          const adjTarget = Object.values(state.clearings).find(
            (cl) =>
              !cl.tokens.some((t) => t.type === 'mob') &&
              cardMatchesClearing(state, suit, cl.id, false) &&
              canPlaceInClearing(state, 'hundreds', cl.id) &&
              Object.values(state.clearings).some(
                (mCl) => mCl.tokens.some((t) => t.type === 'mob') && getAdjacentClearings(state, mCl.id).includes(cl.id),
              ),
          );
          if (adjTarget) {
            adjTarget.tokens.push({
              id: `mob_jub_${adjTarget.id}_${state.log.length}_${i}`,
              owner: 'hundreds',
              type: 'mob',
            });
            p.mobsInSupply -= 1;
          }
        }
      }
      break;
    }

    // === KEEPERS IN IRON ===
    case 'keepersEncamp': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'birdsong') {
        throw new Error('Keepers Encamp in Birdsong.');
      }
      if (p.encampedClearingsThisTurn.includes(action.clearingId) || p.waystationsInSupply.length === 0) {
        throw new Error('Cannot Encamp here.');
      }
      const c = state.clearings[action.clearingId];
      if (!c || openBuildingSlots(c, state) <= 0 || !canPlaceInClearing(state, 'keepers', c.id)) {
        throw new Error('No open building slot in that clearing.');
      }
      const totalOnMap = Object.values(state.clearings).reduce(
        (acc, cl) =>
          acc + (cl.warriors.keepers ?? 0) + cl.buildings.filter((b) => b.owner === 'keepers').length,
        0,
      );
      if (totalOnMap === 0) {
        if (!c.isEdge) throw new Error('With no pieces on the map, must Encamp in an edge clearing (15.4.1).');
        if (p.warriorsInSupply > 0) {
          c.warriors.keepers = 1;
          p.warriorsInSupply -= 1;
        }
      } else {
        if ((c.warriors.keepers ?? 0) <= 0) throw new Error('Must replace a Keeper warrior to Encamp.');
        c.warriors.keepers = (c.warriors.keepers ?? 1) - 1;
        p.warriorsInSupply += 1;
      }

      const wsIdx = p.waystationsInSupply.findIndex(
        (ws) => ws.front === action.relicType || ws.back === action.relicType,
      );
      const [ws] = p.waystationsInSupply.splice(wsIdx >= 0 ? wsIdx : 0, 1);
      const chosenType = ws ? (ws.front === action.relicType ? ws.front : ws.back) : action.relicType;
      const otherSide = ws ? (ws.front === chosenType ? ws.back : ws.front) : 'figure';
      c.buildings.push({
        id: `ws_${c.id}_${state.log.length}`,
        owner: 'keepers',
        type: `waystation_${chosenType}`,
        waystationBack: otherSide,
      });
      p.encampedClearingsThisTurn.push(c.id);
      addLog(state, 'keepers', `Encamped a ${chosenType} Waystation in clearing ${c.id}.`);
      break;
    }

    case 'keepersDecamp': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'birdsong') {
        throw new Error('Keepers Decamp in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      const wsIdx = c ? c.buildings.findIndex((b) => b.owner === 'keepers' && b.type.startsWith('waystation_')) : -1;
      if (!c || wsIdx < 0 || p.decampedClearingsThisTurn.includes(c.id)) {
        throw new Error('No Waystation to Decamp in that clearing.');
      }
      removeBuildingFromClearing(state, c.id, wsIdx, null);
      if (p.warriorsInSupply > 0) {
        c.warriors.keepers = (c.warriors.keepers ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }
      p.decampedClearingsThisTurn.push(c.id);
      addLog(state, 'keepers', `Decamped Waystation in clearing ${c.id} (+1 warrior).`);
      break;
    }

    case 'keepersRecruit': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'birdsong') {
        throw new Error('Keepers Recruit in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        !c.buildings.some((b) => b.owner === 'keepers' && b.type.startsWith('waystation_')) ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        p.warriorsInSupply <= 0 ||
        !canPlaceInClearing(state, 'keepers', c.id)
      ) {
        throw new Error('Must spend a card matching a clearing with a Waystation.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      const w = Math.min(2, p.warriorsInSupply);
      c.warriors.keepers = (c.warriors.keepers ?? 0) + w;
      p.warriorsInSupply -= w;
      addLog(state, 'keepers', `Recruited ${w} warrior(s) at Waystation in clearing ${c.id}.`);
      break;
    }

    case 'keepersRetinueAct': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'daylight') {
        throw new Error('Keepers act with Retinue in Daylight.');
      }
      if (
        !p.retinue[action.column].includes(action.cardId) ||
        p.retinueUsedThisTurn[action.column].includes(action.cardId)
      ) {
        throw new Error('Retinue card not available.');
      }
      const card = ALL_CARDS[action.cardId]!;
      const c = state.clearings[action.clearingId];
      if (!c || !cardMatchesClearing(state, card.suit, c.id, true)) {
        throw new Error('Clearing does not match Retinue card suit.');
      }
      p.retinueUsedThisTurn[action.column].push(action.cardId);

      if (action.column === 'move' || (action.column === 'moveRecover' && action.toClearingId)) {
        const toId = action.toClearingId ?? 0;
        const count = Math.min(c.warriors.keepers ?? 0, action.count ?? 1);
        if (count <= 0 || !canMoveBetween(state, 'keepers', c.id, toId)) {
          throw new Error('Illegal Retinue move.');
        }
        c.warriors.keepers = (c.warriors.keepers ?? 0) - count;
        state.clearings[toId]!.warriors.keepers = (state.clearings[toId]!.warriors.keepers ?? 0) + count;
        // 15.2.4 Devout Knights: move up to 1 relic per moving warrior
        let movedRelics = 0;
        for (let i = c.tokens.length - 1; i >= 0 && movedRelics < count; i--) {
          if (c.tokens[i]!.type === 'relic') {
            const [relTok] = c.tokens.splice(i, 1);
            if (relTok) {
              state.clearings[toId]!.tokens.push(relTok);
              movedRelics += 1;
            }
          }
        }
        addLog(state, 'keepers', `Retinue [Move]: Moved ${count} warrior(s)${movedRelics > 0 ? ` and ${movedRelics} relic(s)` : ''} from ${c.id} to ${toId}.`);
      } else if (action.column === 'battleDelve') {
        const enemy =
          action.defender ??
          state.factions.find((f) => f !== 'keepers' && canInitiateBattle(state, 'keepers', f, c.id));
        if (enemy && canInitiateBattle(state, 'keepers', enemy, c.id)) {
          startBattle(state, c.id, 'keepers', enemy);
        }
        // Delve from adjacent forest if ruling with a Keeper warrior (15.5.2.II)
        if (getClearingRuler(state, c.id) === 'keepers' && (c.warriors.keepers ?? 0) > 0) {
          const forest =
            (action.forestId ? state.forests[action.forestId] : undefined) ??
            Object.values(state.forests).find(
              (f) => f.adjacentClearings.includes(c.id) && f.relics.length > 0,
            );
          if (forest && forest.relics.length > 0) {
            const relic = forest.relics.shift()!;
            relic.faceUp = true;
            c.tokens.push({
              id: `relic_tok_${relic.id}`,
              owner: 'keepers',
              type: 'relic',
              relic,
            });
            const ruledAdjCount = forest.adjacentClearings.filter(
              (adjCid) => getClearingRuler(state, adjCid) === 'keepers',
            ).length;
            addLog(state, 'keepers', `Delved ${relic.type} relic (value ${relic.value}) from ${forest.name} into clearing ${c.id}!`);
            if (ruledAdjCount < relic.value) {
              const rIdx = p.retinue.battleDelve.indexOf(action.cardId);
              if (rIdx >= 0) p.retinue.battleDelve.splice(rIdx, 1);
              discardCard(state, action.cardId);
              addLog(state, 'keepers', `Ruled ${ruledAdjCount} < ${relic.value} clearings around ${forest.name}: discarded Retinue card ${card.name}.`);
            }
          }
        }
      } else if (action.column === 'moveRecover') {
        // Recover relics matching a Waystation in this clearing (15.5.2.III)
        const wsTypes = c.buildings
          .filter((b) => b.owner === 'keepers' && b.type.startsWith('waystation_'))
          .map((b) => b.type.replace('waystation_', '') as RelicType);
        const relTokIdx = c.tokens.findIndex(
          (t) => t.type === 'relic' && t.relic && wsTypes.includes(t.relic.type),
        );
        if (relTokIdx < 0) throw new Error('No matching relic and Waystation in that clearing to Recover.');
        const [relTok] = c.tokens.splice(relTokIdx, 1);
        const relic = relTok!.relic!;
        p.recoveredRelics[relic.type].push(relic);
        const minCols = Math.min(
          p.recoveredRelics.figure.length,
          p.recoveredRelics.tablet.length,
          p.recoveredRelics.jewelry.length,
        );
        const completedSetBonus =
          p.recoveredRelics[relic.type].length === minCols ? 2 : 0;
        scoreVp(
          state,
          'keepers',
          relic.value + completedSetBonus,
          `Recovered ${relic.type} relic (value ${relic.value}${completedSetBonus ? ' +2 set bonus' : ''})`,
        );

        const clearingSuits = getClearingSuits(state, c.id);
        const matchingRuledCount = Object.values(state.clearings).filter(
          (cl) =>
            getClearingRuler(state, cl.id) === 'keepers' &&
            getClearingSuits(state, cl.id).some((s) => clearingSuits.includes(s)),
        ).length;
        if (matchingRuledCount < relic.value) {
          const rIdx = p.retinue.moveRecover.indexOf(action.cardId);
          if (rIdx >= 0) p.retinue.moveRecover.splice(rIdx, 1);
          discardCard(state, action.cardId);
          addLog(state, 'keepers', `Ruled ${matchingRuledCount} < ${relic.value} matching clearings: discarded Retinue card ${card.name}.`);
        }
      }
      break;
    }

    case 'keepersAddRetinue': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'evening') {
        throw new Error('Keepers Gather Retinue in Evening.');
      }
      const totalRetinue =
        p.retinue.move.length + p.retinue.battleDelve.length + p.retinue.moveRecover.length;
      if (totalRetinue >= 10) throw new Error('Retinue cannot hold more than 10 cards (15.6.2).');
      if (!p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.retinue[action.column].push(action.cardId);
      addLog(state, 'keepers', `Added ${ALL_CARDS[action.cardId]?.name} to Retinue [${action.column}].`);
      break;
    }

    case 'keepersShiftRetinue': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'evening') {
        throw new Error('Keepers shift Retinue in Evening.');
      }
      const idx = p.retinue[action.fromColumn].indexOf(action.cardId);
      if (idx < 0 || action.fromColumn === action.toColumn) throw new Error('Invalid Retinue shift.');
      p.retinue[action.fromColumn].splice(idx, 1);
      p.retinue[action.toColumn].push(action.cardId);
      addLog(state, 'keepers', `Shifted ${ALL_CARDS[action.cardId]?.name} from ${action.fromColumn} to ${action.toColumn}.`);
      break;
    }

    // === LILYPAD DIASPORA ===
    case 'diasporaRallyOrReconcile': {
      if (action.faction !== 'diaspora' || state.turnPhase !== 'birdsong') {
        throw new Error('Diaspora Rallies or Reconciles in Birdsong.');
      }
      if (p.ralliedOrReconciledThisTurn) throw new Error('Already Rallied or Reconciled this turn.');
      p.ralliedOrReconciledThisTurn = true;
      if (action.mode === 'rally') {
        let placed = 0;
        for (const c of Object.values(state.clearings)) {
          if (
            c.tokens.some((t) => t.type === 'enclave_militant') &&
            p.warriorsInSupply > 0 &&
            canPlaceInClearing(state, 'diaspora', c.id)
          ) {
            c.warriors.diaspora = (c.warriors.diaspora ?? 0) + 1;
            p.warriorsInSupply -= 1;
            placed += 1;
          }
        }
        addLog(state, 'diaspora', `Rally: Placed ${placed} warrior(s) across Militant enclaves.`);
      } else {
        const targetIds =
          action.clearingIds ??
          Object.values(state.clearings)
            .filter((c) => c.tokens.some((t) => t.type === 'enclave_militant'))
            .map((c) => c.id);
        let flipped = 0;
        for (const cid of targetIds) {
          const c = state.clearings[cid];
          const enc = c?.tokens.find((t) => t.type === 'enclave_militant');
          if (enc && !isGovernorBlocking(state, 'diaspora', cid)) {
            enc.type = 'enclave_peaceful';
            flipped += 1;
            const ruler = getClearingRuler(state, cid);
            if (ruler) drawCards(state, ruler, 1, true);
          }
        }
        addLog(state, 'diaspora', `Reconcile: Flipped ${flipped} Militant enclave(s) to Peaceful.`);
      }
      startTurnPhase(state, 'daylight');
      break;
    }

    case 'diasporaSettle': {
      if (action.faction !== 'diaspora' || state.turnPhase !== 'daylight') {
        throw new Error('Diaspora Settles in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No Daylight actions remaining.');
      const destC = state.clearings[action.clearingId];
      if (!destC) throw new Error('Invalid clearing.');
      for (const { fromId, count } of action.fromClearings) {
        const fromC = state.clearings[fromId];
        if (!fromC || count <= 0 || !canMoveBetween(state, 'diaspora', fromId, destC.id)) continue;
        const moveW = Math.min(fromC.warriors.diaspora ?? 0, count);
        fromC.warriors.diaspora = (fromC.warriors.diaspora ?? 0) - moveW;
        destC.warriors.diaspora = (destC.warriors.diaspora ?? 0) + moveW;
      }
      if (
        action.followUp === 'enclave' &&
        getClearingRuler(state, destC.id) === 'diaspora' &&
        !destC.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant') &&
        p.enclavesInSupply > 0 &&
        canPlaceInClearing(state, 'diaspora', destC.id)
      ) {
        destC.tokens.push({
          id: `enclave_${destC.id}_${state.log.length}`,
          owner: 'diaspora',
          type: 'enclave_peaceful',
        });
        p.enclavesInSupply -= 1;
        addLog(state, 'diaspora', `Settle: Placed Peaceful enclave in clearing ${destC.id}.`);
      } else if (
        action.followUp === 'battle' &&
        action.defender &&
        canInitiateBattle(state, 'diaspora', action.defender, destC.id)
      ) {
        startBattle(state, destC.id, 'diaspora', action.defender);
      }
      p.actionsRemaining -= 1;
      break;
    }

    case 'diasporaProvoke': {
      if (action.faction !== 'diaspora' || state.turnPhase !== 'daylight') {
        throw new Error('Diaspora Provokes in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No Daylight actions remaining.');
      const c = state.clearings[action.clearingId];
      if (!c) throw new Error('Invalid clearing.');
      const peaceful = c.tokens.find((t) => t.type === 'enclave_peaceful');
      if (peaceful) {
        peaceful.type = 'enclave_militant';
      } else if (
        !c.tokens.some((t) => t.type === 'enclave_militant') &&
        (c.isRiver || (c.warriors.diaspora ?? 0) > 0) &&
        p.enclavesInSupply > 0 &&
        canPlaceInClearing(state, 'diaspora', c.id)
      ) {
        c.tokens.push({
          id: `enclave_${c.id}_${state.log.length}`,
          owner: 'diaspora',
          type: 'enclave_militant',
        });
        p.enclavesInSupply -= 1;
      } else {
        throw new Error('Cannot Provoke in that clearing.');
      }

      for (const cl of Object.values(state.clearings)) {
        if (
          cl.tokens.some((t) => t.type === 'enclave_militant') &&
          p.warriorsInSupply > 0 &&
          canPlaceInClearing(state, 'diaspora', cl.id)
        ) {
          cl.warriors.diaspora = (cl.warriors.diaspora ?? 0) + 1;
          p.warriorsInSupply -= 1;
        }
      }
      discardRandomCardFromHand(state, 'diaspora');
      p.actionsRemaining -= 1;
      addLog(state, 'diaspora', `Provoke in clearing ${c.id}! Placed 1 warrior at each Militant enclave.`);
      break;
    }

    case 'diasporaIntegrate': {
      if (action.faction !== 'diaspora' || state.turnPhase !== 'evening') {
        throw new Error('Diaspora Integrates in Evening.');
      }
      if (p.integratedThisTurn) throw new Error('Can only Integrate once per turn (16.6.2).');
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId) || !cardMatchesSuit(card.suit, action.suit, true)) {
        throw new Error('Card does not match chosen non-frog suit.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      p.integratedThisTurn = true;
      const peacefulMatching = Object.values(state.clearings).filter(
        (c) =>
          c.tokens.some((t) => t.type === 'enclave_peaceful') &&
          getClearingSuits(state, c.id).includes(action.suit),
      ).length;
      if (peacefulMatching > 0) {
        scoreVp(state, 'diaspora', peacefulMatching, `Integrate (${peacefulMatching} ${action.suit} Peaceful enclaves)`);
      }
      break;
    }

    // === TWILIGHT COUNCIL ===
    case 'councilBirdsongAct': {
      if (action.faction !== 'council' || state.turnPhase !== 'birdsong') {
        throw new Error('Twilight Council reveals cards to act in Birdsong (17.4).');
      }
      const card = ALL_CARDS[action.cardId];
      const c = state.clearings[action.clearingId];
      if (!card || !p.hand.includes(action.cardId) || !c || !cardMatchesClearing(state, card.suit, c.id, true)) {
        throw new Error('Must reveal a card from hand matching the target clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);

      if (action.kind === 'move') {
        const toId = action.toClearingId ?? 0;
        const count = Math.min(c.warriors.council ?? 0, action.count ?? 1);
        if (count <= 0 || !canMoveBetween(state, 'council', c.id, toId)) {
          throw new Error('Illegal Council move.');
        }
        c.warriors.council = (c.warriors.council ?? 0) - count;
        state.clearings[toId]!.warriors.council = (state.clearings[toId]!.warriors.council ?? 0) + count;
        p.revealedCards.push(action.cardId);
        addLog(state, 'council', `Birdsong [Move]: Moved ${count} warrior(s) from ${c.id} to ${toId}.`);
      } else if (action.kind === 'recruit') {
        if (p.warriorsInSupply <= 0 || !canPlaceInClearing(state, 'council', c.id)) {
          throw new Error('Cannot recruit in that clearing.');
        }
        c.warriors.council = (c.warriors.council ?? 0) + 1;
        p.warriorsInSupply -= 1;
        p.revealedCards.push(action.cardId);
        addLog(state, 'council', `Birdsong [Recruit]: Placed 1 warrior in clearing ${c.id}.`);
      } else if (action.kind === 'battle') {
        const def = action.defender;
        if (!def || !canInitiateBattle(state, 'council', def, c.id)) {
          throw new Error('Cannot initiate battle there.');
        }
        // 17.4.3 If an assembly is there, discard the revealed card
        const hasAssembly = c.tokens.some(
          (t) => t.type === 'assembly_closed' || t.type === 'assembly_governing',
        );
        if (hasAssembly) discardCard(state, action.cardId);
        else p.revealedCards.push(action.cardId);
        startBattle(state, c.id, 'council', def);
      } else if (action.kind === 'assemble') {
        if (
          c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing') ||
          p.assembliesInSupply <= 0 ||
          !canPlaceInClearing(state, 'council', c.id)
        ) {
          throw new Error('Cannot place Assembly in that clearing.');
        }
        c.tokens.push({
          id: `assembly_${c.id}_${state.log.length}`,
          owner: 'council',
          type: 'assembly_closed',
        });
        p.assembliesInSupply -= 1;
        const deployLoyalists = Math.min(p.loyalists, action.loyalistsCount ?? p.loyalists);
        if (deployLoyalists > 0) {
          p.loyalists -= deployLoyalists;
          c.warriors.council = (c.warriors.council ?? 0) + deployLoyalists;
        }
        // 17.4.4 If you don't rule the clearing, discard the revealed card
        if (getClearingRuler(state, c.id) !== 'council') {
          discardCard(state, action.cardId);
        } else {
          p.revealedCards.push(action.cardId);
        }
        addLog(state, 'council', `Assemble: Placed Closed Assembly${deployLoyalists > 0 ? ` and ${deployLoyalists} Loyalist(s)` : ''} in clearing ${c.id}.`);
      }
      break;
    }

    case 'councilConvene': {
      if (action.faction !== 'council' || state.turnPhase !== 'evening') {
        throw new Error('Convene Woodfolk happens in Evening.');
      }
      const rIdx = p.revealedCards.indexOf(action.cardId);
      if (rIdx < 0) throw new Error('Card not in revealed cards.');
      const [cid] = p.revealedCards.splice(rIdx, 1);
      const card = ALL_CARDS[cid!]!;

      if (action.kind === 'skip') {
        p.hand.push(card.id);
        break;
      }

      const c = action.clearingId ? state.clearings[action.clearingId] : undefined;
      const assembly = c?.tokens.find(
        (t) => t.type === 'assembly_closed' || t.type === 'assembly_governing',
      );
      if (!c || !assembly) throw new Error('Must choose a clearing with an Assembly.');

      if (action.kind === 'banish') {
        if (card.suit === 'bird' || !cardMatchesClearing(state, card.suit, c.id, false)) {
          throw new Error('Banish requires returning a non-bird card matching the assembly (17.6.1.I).');
        }
        p.hand.push(card.id);
        const def =
          action.defender ??
          state.factions.find((f) => f !== 'council' && canInitiateBattle(state, 'council', f, c.id));
        if (def) {
          startBattle(state, c.id, 'council', def, { banishMode: true });
        }
      } else if (action.kind === 'agitate') {
        if (card.suit === 'bird' || !cardMatchesClearing(state, card.suit, c.id, false)) {
          throw new Error('Agitate requires returning and spending a non-bird card matching the assembly (17.6.1.II).');
        }
        discardCard(state, card.id);
        if (p.loyalists < 4 && p.warriorsInSupply > 0) {
          p.loyalists += 1;
          p.warriorsInSupply -= 1;
        }
        assembly.type = 'assembly_governing';
        addLog(state, 'council', `Agitate! Flipped Assembly in clearing ${c.id} to Governing (+1 Loyalist).`);
      } else if (action.kind === 'empower') {
        if (card.suit !== 'bird') {
          throw new Error('Empower requires returning a Bird card (17.6.1.III).');
        }
        p.hand.push(card.id);
        const [roll, nextRng] = rngInt(state.rngState, 4);
        state.rngState = nextRng;
        const removed = Math.min(c.warriors.council ?? 0, roll);
        c.warriors.council = (c.warriors.council ?? 0) - removed;
        p.warriorsInSupply += removed;
        if (action.empowerChoice === 'vp' && getClearingRuler(state, c.id) === 'council') {
          scoreVp(state, 'council', 1, `Empower Assembly in clearing ${c.id}`);
        } else {
          const toLoyalists = Math.min(4 - p.loyalists, removed);
          p.loyalists += toLoyalists;
          p.warriorsInSupply -= toLoyalists;
        }
      }
      break;
    }

    case 'councilAdjourn': {
      if (action.faction !== 'council' || state.turnPhase !== 'evening') {
        throw new Error('Adjourn happens in Evening.');
      }
      for (const remId of action.removeClearingIds ?? []) {
        const c = state.clearings[remId];
        const idx = c ? c.tokens.findIndex((t) => t.owner === 'council') : -1;
        if (c && idx >= 0) removeTokenFromClearing(state, remId, idx, null);
      }
      for (const c of Object.values(state.clearings)) {
        if (getClearingRuler(state, c.id) === 'council') {
          for (const t of c.tokens) {
            if (t.type === 'assembly_closed') t.type = 'assembly_governing';
          }
        }
      }
      p.adjournedThisTurn = true;
      addLog(state, 'council', 'Adjourn: Flipped all Council-ruled Assemblies to Governing.');
      break;
    }

    // === KNAVES OF THE DEEPWOOD ===
    case 'knavesReady': {
      if (action.faction !== 'knaves' || state.turnPhase !== 'birdsong') {
        throw new Error('Knaves Ready a Captain in Birdsong.');
      }
      if (!p.chosenCaptains.includes(action.captain) || p.retiredCaptains.includes(action.captain)) {
        throw new Error('That Captain is not available.');
      }
      p.actingCaptain = action.captain;
      const onMap =
        Object.values(state.clearings).some((c) => c.captains.includes(action.captain)) ||
        Object.values(state.forests).some((f) => f.captains.includes(action.captain));

      if (!onMap) {
        const targetForest =
          (action.forestId ? state.forests[action.forestId] : undefined) ??
          Object.values(state.forests)[0]!;
        targetForest.captains.push(action.captain);
        // 18.4 Remove Prisoners in that forest and adjacent forests, and take 3 actions instead of 4
        for (const fId of [targetForest.id, ...targetForest.adjacentForests]) {
          const f = state.forests[fId];
          if (f) {
            for (const [fKey, count] of Object.entries(f.prisoners)) {
              const ownerP = state.players[fKey as FactionId];
              if (ownerP && count) ownerP.warriorsInSupply += count;
            }
            f.prisoners = {};
          }
        }
        p.actionsRemaining = 3;
        addLog(state, 'knaves', `Ready: Placed ${KNAVE_CAPTAINS[action.captain].name} in ${targetForest.name} (3 actions).`);
      } else {
        p.actionsRemaining = 4;
        addLog(state, 'knaves', `Ready: ${KNAVE_CAPTAINS[action.captain].name} is Acting Captain (4 actions).`);
      }
      startTurnPhase(state, 'daylight');
      break;
    }

    case 'knavesFilch': {
      if (action.faction !== 'knaves' || state.turnPhase !== 'daylight') {
        throw new Error('Knaves Filch in Daylight.');
      }
      if (p.filchedThisTurn || p.actionsRemaining <= 0 || !p.actingCaptain) {
        throw new Error('Cannot Filch right now.');
      }
      const capClearing = Object.values(state.clearings).find((c) =>
        c.captains.includes(p.actingCaptain!),
      );
      if (!capClearing) throw new Error('Acting Captain must be in a clearing to Filch.');
      if (action.mode === 'steal') {
        const targetF =
          action.targetFaction ??
          state.factions.find(
            (f) =>
              f !== 'knaves' &&
              hasFactionPieceInClearing(state, f, capClearing.id) &&
              state.players[f].craftedItems.length > 0,
          );
        if (!targetF || state.players[targetF].craftedItems.length === 0) {
          throw new Error('No enemy with crafted items in Captain clearing.');
        }
        const stolen = state.players[targetF].craftedItems.shift()!;
        gainItemForFaction(state, 'knaves', stolen, 0);
        addLog(state, 'knaves', `Filch! Stole ${stolen} from ${FACTIONS[targetF].shortName}.`);
      } else if (action.mode === 'craft' && action.cardId) {
        const card = ALL_CARDS[action.cardId];
        if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        if (card.craftItem && state.itemSupply[card.craftItem] > 0) {
          state.itemSupply[card.craftItem] -= 1;
          gainItemForFaction(state, 'knaves', card.craftItem, 0);
          discardCard(state, card.id);
        } else if (card.kind === 'persistent') {
          p.playArea.push(card.id);
        }
        addLog(state, 'knaves', `Filch [Craft]: Crafted ${card.name} with Acting Captain.`);
      }
      p.filchedThisTurn = true;
      p.actionsRemaining -= 1;
      break;
    }

    case 'knavesItemAct': {
      executeKnavesItemAction(state, action);
      break;
    }

    case 'knavesProtect': {
      if (action.faction !== 'knaves' || state.turnPhase !== 'evening') {
        throw new Error('Protect the Weak happens in Evening.');
      }
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        !c.tokens.some((t) => t.type === 'acclaim') ||
        p.protectedAcclaimClearingsThisTurn.includes(c.id) ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        p.warriorsInSupply <= 0 ||
        !canPlaceInClearing(state, 'knaves', c.id)
      ) {
        throw new Error('Cannot Protect the Weak in that clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.warriors.knaves = (c.warriors.knaves ?? 0) + 1;
      p.warriorsInSupply -= 1;
      p.protectedAcclaimClearingsThisTurn.push(c.id);
      addLog(state, 'knaves', `Protect the Weak: Placed 1 Skunk at Acclaim in clearing ${c.id}.`);
      break;
    }

    case 'removeClosedPath': {
      if (state.turnPhase !== 'daylight' || state.usedClosedPathThisTurn) {
        throw new Error('Can only remove one closed path per turn in Daylight (M.4.3).');
      }
      const cpIdx = state.closedPaths.findIndex(
        ([x, y]) =>
          (x === action.clearingA && y === action.clearingB) ||
          (x === action.clearingB && y === action.clearingA),
      );
      if (
        cpIdx < 0 ||
        !p.hand.includes(action.cardId) ||
        (!hasFactionPieceInClearing(state, action.faction, action.clearingA) &&
          !hasFactionPieceInClearing(state, action.faction, action.clearingB))
      ) {
        throw new Error('Must spend a card and have a piece in either linked clearing to open a closed path.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      state.closedPaths.splice(cpIdx, 1);
      state.usedClosedPathThisTurn = true;
      addLog(state, action.faction, `Excavated closed path between clearings ${action.clearingA} and ${action.clearingB} (+1 VP)!`);
      scoreVp(state, action.faction, 1, 'Removed Closed Path');
      break;
    }

    default:
      break;
  }

  return state;
}

function handlePromptAnswer(state: GameState, prompt: GameState['pendingPrompts'][number], choice: string): void {
  const p = state.players[prompt.faction]!;
  switch (prompt.kind) {
    case 'defenderAmbush':
      resolveDefenderAmbushChoice(state, choice);
      break;
    case 'attackerFoilAmbush':
      resolveAttackerFoilChoice(state, choice);
      break;
    case 'fieldHospitals': {
      if (choice !== 'decline' && p.hand.includes(choice) && prompt.clearingId && p.keepClearingId !== null) {
        p.hand.splice(p.hand.indexOf(choice), 1);
        discardCard(state, choice);
        const rescued = Math.min(prompt.count ?? 1, p.warriorsInSupply);
        const keepC = state.clearings[p.keepClearingId]!;
        keepC.warriors.marquise = (keepC.warriors.marquise ?? 0) + rescued;
        p.warriorsInSupply -= rescued;
        addLog(state, 'marquise', `Field Hospitals! Rescued ${rescued} warrior(s) to the Keep.`);
      }
      break;
    }
    case 'outragePayCard': {
      if (p.hand.includes(choice)) {
        p.hand.splice(p.hand.indexOf(choice), 1);
        addSupporterCard(state, choice);
        addLog(state, prompt.faction, `Outrage: Gave ${ALL_CARDS[choice]?.name ?? choice} to Woodland Alliance Supporters.`);
      }
      break;
    }
    case 'discardDownToFive': {
      if (p.hand.includes(choice)) {
        p.hand.splice(p.hand.indexOf(choice), 1);
        discardCard(state, choice);
      }
      checkHandLimitAndEndTurn(state, prompt.faction);
      break;
    }
    case 'chooseHirelingFromSupply': {
      const h = state.hirelings.find((x) => x.id === choice && x.controller === null);
      if (h) {
        h.controller = prompt.faction;
        const maxVp = Math.max(...state.factions.map((f) => state.players[f].vp));
        const isLeader = p.vp >= maxVp && !p.activatedDominance;
        const roll = rollControlDie(state.rngState);
        state.rngState = roll.rngState;
        h.controlMarkers = isLeader ? roll.goldPips : roll.totalPips;
        addLog(state, prompt.faction, `Hired ${h.name} with ${h.controlMarkers} control marker(s)!`);
      }
      break;
    }
    default:
      break;
  }
}

function handleEndPhase(state: GameState, faction: FactionId): void {
  const p = state.players[faction]!;

  if (state.turnPhase === 'birdsong') {
    if (faction === 'eyrie' && p.decreeCardsAddedThisTurn === 0 && p.hand.length > 0) {
      throw new Error('Eyrie must add 1 or 2 cards to the Decree in Birdsong (7.4.2).');
    }
    if (faction === 'diaspora' && !p.ralliedOrReconciledThisTurn) {
      throw new Error('Lilypad Diaspora must either Rally or Reconcile in Birdsong (16.4.2).');
    }
    if (faction === 'knaves' && !p.actingCaptain) {
      throw new Error('Knaves must Ready a Captain in Birdsong (18.4).');
    }
    if (faction === 'hundreds') {
      // Auto-pick a different valid mood if player ended Birdsong without picking
      const validMoods = (Object.keys(HUNDREDS_MOODS) as MoodId[]).filter((m) => {
        if (m === p.mood) return false;
        const blocked = HUNDREDS_MOODS[m].blockedByItem;
        return !blocked || (!p.hoardCommand.includes(blocked) && !p.hoardProwess.includes(blocked));
      });
      if (validMoods.length > 0) p.mood = validMoods[0]!;
    }
    startTurnPhase(state, 'daylight');
    return;
  }

  if (state.turnPhase === 'daylight') {
    if (faction === 'eyrie' && getEyrieCurrentDecreeColumn(p) !== null) {
      triggerEyrieTurmoil(state);
    }
    if (faction === 'corvid' && p.exertedThisTurn) {
      // Exert skips Evening draw (13.6.1)
      checkHandLimitAndEndTurn(state, 'corvid');
      return;
    }
    startTurnPhase(state, 'evening');
    return;
  }

  if (state.turnPhase === 'evening') {
    switch (faction) {
      case 'alliance': {
        const basesCount =
          Number(p.basesBuilt.fox) + Number(p.basesBuilt.rabbit) + Number(p.basesBuilt.mouse);
        drawCards(state, 'alliance', 1 + basesCount);
        checkHandLimitAndEndTurn(state, 'alliance');
        return;
      }
      case 'lizard': {
        const bonusDraws =
          Number(p.gardensBuilt.fox >= 2) +
          Number(p.gardensBuilt.rabbit >= 2) +
          Number(p.gardensBuilt.mouse >= 2);
        drawCards(state, 'lizard', 1 + bonusDraws);
        checkHandLimitAndEndTurn(state, 'lizard');
        return;
      }
      case 'riverfolk': {
        checkHandLimitAndEndTurn(state, 'riverfolk');
        return;
      }
      case 'duchy': {
        const bonusDraws = p.marketsBuilt;
        drawCards(state, 'duchy', 1 + bonusDraws);
        checkHandLimitAndEndTurn(state, 'duchy');
        return;
      }
      case 'corvid': {
        const faceUpExtortions = Object.values(state.clearings).reduce(
          (acc, c) =>
            acc +
            c.tokens.filter((t) => t.owner === 'corvid' && t.type === 'plot' && t.plotType === 'extortion' && t.faceUp)
              .length,
          0,
        );
        drawCards(state, 'corvid', 1 + faceUpExtortions);
        checkHandLimitAndEndTurn(state, 'corvid');
        return;
      }
      case 'hundreds': {
        // 14.6.2 Oppress: Clearings ruled with a Hundreds piece and no enemy pieces
        let oppressedCount = 0;
        for (const c of Object.values(state.clearings)) {
          if (
            getClearingRuler(state, c.id) === 'hundreds' &&
            hasFactionPieceInClearing(state, 'hundreds', c.id)
          ) {
            const anyEnemyPiece = state.factions.some(
              (f) => f !== 'hundreds' && areEnemies(state, 'hundreds', f) && countFactionPiecesInClearing(state, c.id, f) > 0,
            );
            if (!anyEnemyPiece) oppressedCount += 1;
          }
        }
        const oppVp = HUNDREDS_OPPRESS_VP[Math.min(6, oppressedCount)] ?? 0;
        if (oppVp > 0) {
          scoreVp(state, 'hundreds', oppVp, `Oppress (${oppressedCount} clearing${oppressedCount > 1 ? 's' : ''})`);
        }
        // 14.6.3 Draw 1 + Rowdy bonus
        let draws = 1;
        if (p.mood === 'rowdy') {
          const warlordC = Object.values(state.clearings).find((c) => c.warlord);
          const enemiesAtWarlord = warlordC
            ? state.factions
                .filter((f) => f !== 'hundreds' && areEnemies(state, 'hundreds', f))
                .reduce((acc, f) => acc + countFactionPiecesInClearing(state, warlordC.id, f), 0)
            : 0;
          draws += enemiesAtWarlord >= 3 ? 2 : 1;
        }
        drawCards(state, 'hundreds', draws);
        checkHandLimitAndEndTurn(state, 'hundreds');
        return;
      }
      case 'keepers': {
        const wsOnMap = 3 - p.waystationsInSupply.length;
        drawCards(state, 'keepers', 1 + wsOnMap);
        checkHandLimitAndEndTurn(state, 'keepers');
        return;
      }
      case 'diaspora': {
        const peacefulCount = Object.values(state.clearings).filter((c) =>
          c.tokens.some((t) => t.type === 'enclave_peaceful'),
        ).length;
        const bonusDraws = peacefulCount >= 8 ? 3 : peacefulCount >= 4 ? 2 : peacefulCount >= 2 ? 1 : 0;
        drawCards(state, 'diaspora', 1 + bonusDraws, true);
        checkHandLimitAndEndTurn(state, 'diaspora');
        return;
      }
      case 'council': {
        // Return any remaining revealed cards
        p.hand.push(...p.revealedCards);
        p.revealedCards = [];
        // 17.6.3 Adjourn: flip Council-ruled assemblies to Governing
        for (const c of Object.values(state.clearings)) {
          if (getClearingRuler(state, c.id) === 'council') {
            for (const t of c.tokens) {
              if (t.type === 'assembly_closed') t.type = 'assembly_governing';
            }
          }
        }
        // 17.6.4 Oversee: Governing assemblies in clearings with enemy buildings or tokens
        let overseen = 0;
        for (const c of Object.values(state.clearings)) {
          if (c.tokens.some((t) => t.type === 'assembly_governing')) {
            const hasEnemyBldOrTok =
              c.buildings.some((b) => b.owner !== 'council') ||
              c.tokens.some((t) => t.owner !== 'council');
            if (hasEnemyBldOrTok) overseen += 1;
          }
        }
        const ovVp = COUNCIL_OVERSEE_VP[Math.min(6, overseen)] ?? 0;
        if (ovVp > 0) scoreVp(state, 'council', ovVp, `Oversee (${overseen} Governing assemblies)`);
        drawCards(state, 'council', 1);
        checkHandLimitAndEndTurn(state, 'council');
        return;
      }
      case 'knaves': {
        // 18.6.3 Take It Easy if all 3 Captains are retired
        if (p.retiredCaptains.length >= 3) {
          p.retiredCaptains = [];
          for (const st of p.stashItems) st.faceUp = true;
          addLog(state, 'knaves', 'Take It Easy! All 3 Captains and Stash items flipped face up.');
        }
        drawCards(state, 'knaves', 1);
        checkHandLimitAndEndTurn(state, 'knaves');
        return;
      }
      default:
        checkHandLimitAndEndTurn(state, faction);
        return;
    }
  }
}

function executeStandardMove(state: GameState, action: Extract<Action, { type: 'move' }>): void {
  const faction = action.faction;
  const p = state.players[faction]!;
  const fromC = state.clearings[action.fromClearingId];
  const toC = state.clearings[action.toClearingId];
  if (!fromC || !toC || action.count <= 0) throw new Error('Invalid move parameters.');
  if (!canMoveBetween(state, faction, fromC.id, toC.id, { useFerry: action.useFerry })) {
    throw new Error(`Cannot move from clearing ${fromC.id} to ${toC.id} (check paths and Rule).`);
  }

  // Check action budget per faction
  if (faction === 'marquise') {
    if (state.turnPhase !== 'daylight') throw new Error('Marquise moves in Daylight.');
    if (p.marchMovesRemaining > 0) {
      p.marchMovesRemaining -= 1;
    } else if (p.actionsRemaining > 0) {
      p.actionsRemaining -= 1;
      p.marchMovesRemaining = 1; // March grants up to 2 moves (6.5.2)
    } else {
      throw new Error('No actions remaining.');
    }
  } else if (faction === 'alliance') {
    if (state.turnPhase !== 'evening' || p.militaryOpsRemaining <= 0) {
      throw new Error('Alliance moves using Military Operations in Evening.');
    }
    p.militaryOpsRemaining -= 1;
  } else if (faction === 'riverfolk') {
    if (state.turnPhase !== 'daylight' || p.funds.length <= 0) {
      throw new Error('Need 1 Fund to commit for Move.');
    }
    p.committed.push(p.funds.shift()!);
  } else if (faction === 'duchy') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) {
      throw new Error('No Assembly actions remaining.');
    }
    p.actionsRemaining -= 1;
  } else if (faction === 'corvid') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) {
      throw new Error('No Daylight actions remaining.');
    }
    p.actionsRemaining -= 1;
  } else if (faction === 'hundreds') {
    if (state.turnPhase !== 'daylight' || p.commandRemaining <= 0) {
      throw new Error('No Command actions remaining.');
    }
    p.commandRemaining -= 1;
  } else if (faction === 'knaves') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0 || !p.actingCaptain) {
      throw new Error('No Captain actions remaining.');
    }
    if (!fromC.captains.includes(p.actingCaptain)) {
      throw new Error('Acting Captain is not in origin clearing.');
    }
    fromC.captains = fromC.captains.filter((c) => c !== p.actingCaptain);
    toC.captains.push(p.actingCaptain);
    const moveSkunks = Math.min(fromC.warriors.knaves ?? 0, action.moveSkunks ?? (fromC.warriors.knaves ?? 0));
    fromC.warriors.knaves = (fromC.warriors.knaves ?? 0) - moveSkunks;
    toC.warriors.knaves = (toC.warriors.knaves ?? 0) + moveSkunks;
    p.actionsRemaining -= 1;
    addLog(state, 'knaves', `Moved Captain ${p.actingCaptain}${moveSkunks > 0 ? ` and ${moveSkunks} Skunk(s)` : ''} from ${fromC.id} to ${toC.id}.`);
    if (toC.tokens.some((t) => t.type === 'sympathy')) {
      triggerOutrage(state, 'knaves', toC.id, 'moved into');
    }
    return;
  }

  const availW = fromC.warriors[faction] ?? 0;
  const moveW = Math.min(availW, action.count);
  const moveWarlord = Boolean(faction === 'hundreds' && action.moveWarlord && fromC.warlord);
  if (moveW <= 0 && !moveWarlord) throw new Error('No warriors in origin clearing to move.');

  fromC.warriors[faction] = availW - moveW;
  toC.warriors[faction] = (toC.warriors[faction] ?? 0) + moveW;
  if (moveWarlord) {
    fromC.warlord = false;
    toC.warlord = true;
  }

  // Lake Map Ferry (M.3.5)
  if (action.useFerry && state.ferryClearingId === fromC.id && !state.usedFerryThisTurn && toC.isCoastal) {
    fromC.landmarks = fromC.landmarks.filter((l) => l !== 'ferry');
    toC.landmarks.push('ferry');
    state.ferryClearingId = toC.id;
    state.usedFerryThisTurn = true;
    drawCards(state, faction, 1);
    addLog(state, faction, `Took The Ferry from clearing ${fromC.id} to ${toC.id} (+1 card)!`);
  } else {
    addLog(state, faction, `Moved ${moveW}${moveWarlord ? ' + Warlord' : ''} warrior(s) from clearing ${fromC.id} to ${toC.id}.`);
  }

  // Trigger Outrage if destination has sympathy (8.2.6)
  if (toC.tokens.some((t) => t.type === 'sympathy')) {
    triggerOutrage(state, faction, toC.id, 'moved into');
  }
}

function executeStandardBattle(state: GameState, action: Extract<Action, { type: 'battle' }>): void {
  const faction = action.faction;
  const p = state.players[faction]!;
  if (!canInitiateBattle(state, faction, action.defender, action.clearingId)) {
    throw new Error('Cannot initiate battle against that faction in that clearing.');
  }

  if (faction === 'marquise') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) throw new Error('No actions remaining.');
    p.marchMovesRemaining = 0;
    p.actionsRemaining -= 1;
  } else if (faction === 'alliance') {
    if (state.turnPhase !== 'evening' || p.militaryOpsRemaining <= 0) {
      throw new Error('No Military Operations remaining.');
    }
    p.militaryOpsRemaining -= 1;
  } else if (faction === 'vagabond' || faction === 'vagabond2') {
    if (state.turnPhase !== 'daylight') throw new Error('Vagabond battles in Daylight.');
    const sword = p.vagabondItems.find((it) => !it.damaged && !it.exhausted && it.type === 'sword');
    if (!sword) throw new Error('Need an unexhausted Sword to initiate a battle (9.5.2).');
    sword.exhausted = true;
  } else if (faction === 'riverfolk') {
    if (state.turnPhase !== 'daylight' || p.funds.length <= 0) {
      throw new Error('Need 1 Fund to commit for Battle.');
    }
    p.committed.push(p.funds.shift()!);
  } else if (faction === 'duchy') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) {
      throw new Error('No Assembly actions remaining.');
    }
    p.actionsRemaining -= 1;
  } else if (faction === 'corvid') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) {
      throw new Error('No Daylight actions remaining.');
    }
    p.actionsRemaining -= 1;
  } else if (faction === 'hundreds') {
    if (state.turnPhase !== 'daylight' || p.commandRemaining <= 0) {
      throw new Error('No Command actions remaining.');
    }
    p.commandRemaining -= 1;
  } else if (faction === 'knaves') {
    if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) {
      throw new Error('No Captain actions remaining.');
    }
    p.actionsRemaining -= 1;
  }

  startBattle(state, action.clearingId, faction, action.defender, {
    loot: action.loot,
    alliedFaction: action.alliedFaction,
  });
}

function resolveImmediateCraftEffect(state: GameState, faction: FactionId, effectId: string): void {
  if (effectId === 'favor_fox' || effectId === 'favor_rabbit' || effectId === 'favor_mouse') {
    const suit = effectId.replace('favor_', '') as BaseSuit;
    for (const c of Object.values(state.clearings)) {
      if (getClearingSuits(state, c.id).includes(suit)) {
        removeAllEnemyPiecesInClearing(state, c.id, faction);
      }
    }
    addLog(state, faction, `FAVOR OF THE ${suit.toUpperCase()}S! Removed all enemy pieces in all ${suit} clearings!`);
  } else if (effectId === 'frog_envoys') {
    drawCards(state, faction, 2, true);
    const mil = Object.values(state.clearings)
      .flatMap((c) => c.tokens)
      .find((t) => t.type === 'enclave_militant');
    if (mil) mil.type = 'enclave_peaceful';
  }
}

function executePersistentCardAction(
  state: GameState,
  action: Extract<Action, { type: 'usePersistentCard' }>,
): void {
  const p = state.players[action.faction]!;
  const card = ALL_CARDS[action.cardId]!;
  switch (card.effectId) {
    case 'royal_claim': {
      p.playArea.splice(p.playArea.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      const ruled = Object.values(state.clearings).filter(
        (c) => getClearingRuler(state, c.id) === action.faction,
      ).length;
      scoreVp(state, action.faction, ruled, `Royal Claim (${ruled} ruled clearings)`);
      break;
    }
    case 'stand_deliver': {
      const target = action.targetFaction ?? state.factions.find((f) => f !== action.faction && state.players[f].hand.length > 0);
      if (target && state.players[target].hand.length > 0) {
        const [idx, nextRng] = rngInt(state.rngState, state.players[target].hand.length);
        state.rngState = nextRng;
        const [taken] = state.players[target].hand.splice(idx, 1);
        if (taken) p.hand.push(taken);
        scoreVp(state, target, 1, 'Stand and Deliver!');
      }
      break;
    }
    case 'tax_collector': {
      const c =
        (action.clearingId ? state.clearings[action.clearingId] : undefined) ??
        Object.values(state.clearings).find((cl) => (cl.warriors[action.faction] ?? 0) > 0);
      if (c && (c.warriors[action.faction] ?? 0) > 0) {
        c.warriors[action.faction] = (c.warriors[action.faction] ?? 1) - 1;
        p.warriorsInSupply += 1;
        drawCards(state, action.faction, 1);
        addLog(state, action.faction, `Tax Collector: Removed 1 warrior in clearing ${c.id} to draw 1 card.`);
      }
      break;
    }
    case 'command_warren': {
      if (action.clearingId && action.targetFaction && canInitiateBattle(state, action.faction, action.targetFaction, action.clearingId)) {
        startBattle(state, action.clearingId, action.faction, action.targetFaction);
      }
      break;
    }
    case 'cobbler': {
      if (action.clearingId && action.toClearingId && canMoveBetween(state, action.faction, action.clearingId, action.toClearingId)) {
        const fromC = state.clearings[action.clearingId]!;
        const toC = state.clearings[action.toClearingId]!;
        const w = Math.min(fromC.warriors[action.faction] ?? 0, 1);
        if (w > 0) {
          fromC.warriors[action.faction] = (fromC.warriors[action.faction] ?? 0) - w;
          toC.warriors[action.faction] = (toC.warriors[action.faction] ?? 0) + w;
        }
      }
      break;
    }
    case 'chorus_pond': {
      if (state.pondPile.length > 0) {
        p.hand.push(state.pondPile.pop()!);
      }
      break;
    }
    default:
      break;
  }
}

function executeVagabondSpecialAction(
  state: GameState,
  action: Extract<Action, { type: 'vagabondSpecial' }>,
): void {
  const p = state.players[action.faction]!;
  const cid = Number(p.vagabondClearingOrForest);
  const c = state.clearings[cid];
  const charId = p.vagabondCharacter ?? 'thief';

  if (charId === 'gladiator') {
    // V.11.2 Duel: exhaust any item, damage it, remove 1 enemy warrior in clearing to draw 1 card (do not go Hostile)
    const item = p.vagabondItems.find((it) => !it.damaged && !it.exhausted);
    const targetF =
      action.targetFaction ??
      state.factions.find((f) => f !== action.faction && c && (c.warriors[f] ?? 0) > 0);
    if (!c || !item || !targetF || (c.warriors[targetF] ?? 0) <= 0) {
      throw new Error('Cannot use Gladiator Duel right now.');
    }
    item.exhausted = true;
    item.damaged = true;
    c.warriors[targetF] = (c.warriors[targetF] ?? 1) - 1;
    state.players[targetF].warriorsInSupply += 1;
    drawCards(state, action.faction, 1);
    addLog(state, action.faction, `Gladiator Duel! Damaged ${item.type} to remove 1 ${FACTIONS[targetF].shortName} warrior and draw 1 card.`);
    return;
  }

  const torch = p.vagabondItems.find((it) => !it.damaged && !it.exhausted && it.type === 'torch');
  if (!torch) throw new Error('Need an unexhausted Torch for your Special Action.');

  switch (charId) {
    case 'thief': {
      const target =
        action.targetFaction ??
        state.factions.find(
          (f) => f !== action.faction && c && hasFactionPieceInClearing(state, f, c.id) && state.players[f].hand.length > 0,
        );
      if (!c || !target || state.players[target].hand.length === 0) {
        throw new Error('No enemy with cards in your clearing to Steal from.');
      }
      torch.exhausted = true;
      const [idx, nextRng] = rngInt(state.rngState, state.players[target].hand.length);
      state.rngState = nextRng;
      const [stolen] = state.players[target].hand.splice(idx, 1);
      if (stolen) p.hand.push(stolen);
      addLog(state, action.faction, `Thief Steal: Took a random card from ${FACTIONS[target].shortName}.`);
      break;
    }
    case 'tinker': {
      if (!c) throw new Error('Must be in a clearing.');
      const matchIdx = state.discardPile.findIndex((id) =>
        cardMatchesClearing(state, ALL_CARDS[id]!.suit, c.id, true),
      );
      if (matchIdx < 0) throw new Error('No matching card in discard pile for Day Labor.');
      torch.exhausted = true;
      const [taken] = state.discardPile.splice(matchIdx, 1);
      if (taken) p.hand.push(taken);
      addLog(state, action.faction, `Tinker Day Labor: Took ${ALL_CARDS[taken!]?.name} from discard pile.`);
      break;
    }
    case 'ranger': {
      torch.exhausted = true;
      let rep = 0;
      for (const it of p.vagabondItems) {
        if (it.damaged && rep < 3) {
          it.damaged = false;
          rep += 1;
        }
      }
      addLog(state, action.faction, `Ranger Hideout: Repaired ${rep} item(s) and ended Daylight.`);
      startTurnPhase(state, 'evening');
      break;
    }
    case 'vagrant': {
      if (!c) throw new Error('Must be in a clearing.');
      const f1 = action.targetFaction ?? action.faction;
      const f2 =
        action.secondFaction ??
        state.factions.find((f) => f !== f1 && canInitiateBattle(state, f1, f, c.id));
      if (!f2 || !canInitiateBattle(state, f1, f2, c.id)) {
        throw new Error('Cannot Instigate battle in this clearing.');
      }
      torch.exhausted = true;
      startBattle(state, c.id, f1, f2);
      break;
    }
    case 'scoundrel': {
      if (!c) throw new Error('Must be in a clearing.');
      const tIdx = p.vagabondItems.indexOf(torch);
      if (tIdx >= 0) p.vagabondItems.splice(tIdx, 1);
      removeAllEnemyPiecesInClearing(state, c.id, action.faction);
      c.tokens.push({
        id: `scorched_${c.id}`,
        owner: action.faction,
        type: 'scorched_earth',
      });
      addLog(state, action.faction, `SCORCHED EARTH in clearing ${c.id}! Removed all enemy pieces and placed Torch.`);
      break;
    }
    case 'harrier': {
      const destId = action.clearingId ?? 1;
      if (!state.clearings[destId] || state.clearings[destId]!.tokens.some((t) => t.type === 'scorched_earth')) {
        throw new Error('Invalid Glide destination.');
      }
      torch.exhausted = true;
      p.vagabondClearingOrForest = String(destId);
      addLog(state, action.faction, `Harrier Glide: Flew directly to clearing ${destId}!`);
      break;
    }
    default:
      break;
  }
}

function executeDuchyMinisterAction(
  state: GameState,
  action: Extract<Action, { type: 'duchyMinister' }>,
): void {
  const p = state.players.duchy;
  const effectiveMin = action.ministerId === 'mayor' ? action.copiedMinister ?? 'captain' : action.ministerId;

  switch (effectiveMin) {
    case 'foremole': {
      const cid = action.clearingId ?? 0;
      const c = state.clearings[cid];
      const cardId = action.cardIds?.[0] ?? p.hand[0];
      const bType = action.buildingType ?? (p.marketsBuilt < 3 ? 'market' : 'citadel');
      if (
        !c ||
        !cardId ||
        !p.hand.includes(cardId) ||
        getClearingRuler(state, c.id) !== 'duchy' ||
        openBuildingSlots(c, state) <= 0 ||
        !canPlaceInClearing(state, 'duchy', c.id) ||
        (bType === 'citadel' && p.citadelsBuilt >= 3) ||
        (bType === 'market' && p.marketsBuilt >= 3)
      ) {
        throw new Error('Foremole cannot build there.');
      }
      p.hand.splice(p.hand.indexOf(cardId), 1);
      p.revealedCards.push(cardId);
      c.buildings.push({
        id: `foremole_${bType}_${c.id}_${state.log.length}`,
        owner: 'duchy',
        type: bType,
      });
      if (bType === 'citadel') p.citadelsBuilt += 1;
      else p.marketsBuilt += 1;
      addLog(state, 'duchy', `Parliament [Foremole]: Built a ${bType} in clearing ${c.id}.`);
      break;
    }
    case 'captain': {
      if (!action.clearingId || !action.defender || !canInitiateBattle(state, 'duchy', action.defender, action.clearingId)) {
        throw new Error('Captain cannot battle there.');
      }
      startBattle(state, action.clearingId, 'duchy', action.defender);
      break;
    }
    case 'marshal': {
      if (!action.clearingId || !action.toClearingId || !canMoveBetween(state, 'duchy', action.clearingId, action.toClearingId)) {
        throw new Error('Marshal cannot move there.');
      }
      const fromC = state.clearings[action.clearingId]!;
      const toC = state.clearings[action.toClearingId]!;
      const w = Math.max(1, fromC.warriors.duchy ?? 0);
      fromC.warriors.duchy = 0;
      toC.warriors.duchy = (toC.warriors.duchy ?? 0) + w;
      addLog(state, 'duchy', `Parliament [Marshal]: Moved ${w} warrior(s) from ${fromC.id} to ${toC.id}.`);
      break;
    }
    case 'brigadier': {
      if (action.clearingId && action.defender && canInitiateBattle(state, 'duchy', action.defender, action.clearingId)) {
        startBattle(state, action.clearingId, 'duchy', action.defender);
      } else if (action.clearingId && action.toClearingId && canMoveBetween(state, 'duchy', action.clearingId, action.toClearingId)) {
        const fromC = state.clearings[action.clearingId]!;
        const toC = state.clearings[action.toClearingId]!;
        const w = Math.max(1, fromC.warriors.duchy ?? 0);
        fromC.warriors.duchy = 0;
        toC.warriors.duchy = (toC.warriors.duchy ?? 0) + w;
      }
      break;
    }
    case 'banker': {
      const cids = action.cardIds ?? [];
      if (cids.length === 0) throw new Error('Banker requires spending at least 1 card.');
      for (const id of cids) {
        const idx = p.hand.indexOf(id);
        if (idx >= 0) {
          p.hand.splice(idx, 1);
          discardCard(state, id);
        }
      }
      scoreVp(state, 'duchy', cids.length, `Banker (${cids.length} card${cids.length > 1 ? 's' : ''})`);
      break;
    }
    case 'duchess': {
      if (p.tunnelsInSupply === 0) {
        scoreVp(state, 'duchy', 2, 'Duchess of Mud (all 3 tunnels on map)');
      }
      break;
    }
    case 'baron': {
      if (p.marketsBuilt > 0) {
        scoreVp(state, 'duchy', p.marketsBuilt, `Baron of Dirt (${p.marketsBuilt} markets)`);
      }
      break;
    }
    case 'earl': {
      if (p.citadelsBuilt > 0) {
        scoreVp(state, 'duchy', p.citadelsBuilt, `Earl of Stone (${p.citadelsBuilt} citadels)`);
      }
      break;
    }
    default:
      break;
  }
}

function executeKnavesItemAction(
  state: GameState,
  action: Extract<Action, { type: 'knavesItemAct' }>,
): void {
  const p = state.players.knaves;
  if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0 || !p.actingCaptain) {
    throw new Error('No Captain actions remaining.');
  }
  const item = p.stashItems.find((it) => it.id === action.itemId && it.faceUp);
  if (!item) throw new Error('Stash item is not face up.');
  item.faceUp = false;
  p.actionsRemaining -= 1;

  const cap = p.actingCaptain;
  const curClearing = Object.values(state.clearings).find((c) => c.captains.includes(cap));
  const curForest = Object.values(state.forests).find((f) => f.captains.includes(cap));

  switch (action.kind) {
    case 'dash': {
      const dest = action.toClearingOrForest;
      if (!dest) throw new Error('Must choose Dash destination.');
      if (curClearing) curClearing.captains = curClearing.captains.filter((c) => c !== cap);
      if (curForest) curForest.captains = curForest.captains.filter((c) => c !== cap);
      if (dest.startsWith('F') && state.forests[dest]) {
        state.forests[dest]!.captains.push(cap);
      } else if (state.clearings[Number(dest)]) {
        state.clearings[Number(dest)]!.captains.push(cap);
      }
      addLog(state, 'knaves', `Item Action [Dash]: Moved Captain ${cap} to ${dest}.`);
      break;
    }
    case 'assault': {
      if (!curClearing || !action.defender || !canInitiateBattle(state, 'knaves', action.defender, curClearing.id)) {
        throw new Error('Cannot Assault here.');
      }
      startBattle(state, curClearing.id, 'knaves', action.defender, { assaultMode: true });
      break;
    }
    case 'skirmish': {
      const destCid = Number(action.toClearingOrForest);
      if (!curForest || !state.clearings[destCid] || !curForest.adjacentClearings.includes(destCid)) {
        throw new Error('Skirmish moves Captain from a forest into an adjacent clearing.');
      }
      curForest.captains = curForest.captains.filter((c) => c !== cap);
      state.clearings[destCid]!.captains.push(cap);
      const skunksToMove = Math.min(curForest.skunks, action.skunksCount ?? curForest.skunks);
      curForest.skunks -= skunksToMove;
      state.clearings[destCid]!.warriors.knaves = (state.clearings[destCid]!.warriors.knaves ?? 0) + skunksToMove;
      const def =
        action.defender ??
        state.factions.find((f) => f !== 'knaves' && canInitiateBattle(state, 'knaves', f, destCid));
      if (def) {
        startBattle(state, destCid, 'knaves', def, { skirmishMode: true });
      }
      break;
    }
    case 'nab': {
      if (!curClearing || !action.defender || !canInitiateBattle(state, 'knaves', action.defender, curClearing.id)) {
        throw new Error('Cannot Nab here.');
      }
      startBattle(state, curClearing.id, 'knaves', action.defender, { nabMode: true });
      break;
    }
    case 'revel': {
      if (curClearing) {
        const hasAcclaim = curClearing.tokens.some((t) => t.type === 'acclaim');
        if (!hasAcclaim && p.acclaimInSupply > 0 && canPlaceInClearing(state, 'knaves', curClearing.id)) {
          curClearing.tokens.push({
            id: `acclaim_${curClearing.id}_${state.log.length}`,
            owner: 'knaves',
            type: 'acclaim',
          });
          p.acclaimInSupply -= 1;
          if (p.warriorsInSupply > 0) {
            curClearing.warriors.knaves = (curClearing.warriors.knaves ?? 0) + 1;
            p.warriorsInSupply -= 1;
          }
        } else {
          const w = Math.min(2, p.warriorsInSupply);
          curClearing.warriors.knaves = (curClearing.warriors.knaves ?? 0) + w;
          p.warriorsInSupply -= w;
        }
        addLog(state, 'knaves', `Item Action [Revel] in clearing ${curClearing.id}!`);
      } else if (curForest && p.warriorsInSupply > 0) {
        curForest.skunks += 1;
        p.warriorsInSupply -= 1;
      }
      break;
    }
    case 'gift': {
      if (curClearing) {
        const hasAcclaim = curClearing.tokens.some((t) => t.type === 'acclaim');
        if (!hasAcclaim && p.acclaimInSupply > 0 && canPlaceInClearing(state, 'knaves', curClearing.id)) {
          curClearing.tokens.push({
            id: `acclaim_${curClearing.id}_${state.log.length}`,
            owner: 'knaves',
            type: 'acclaim',
          });
          p.acclaimInSupply -= 1;
          drawCards(state, 'knaves', 1);
        } else {
          drawCards(state, 'knaves', 2);
        }
        addLog(state, 'knaves', `Item Action [Gift] in clearing ${curClearing.id}!`);
      } else {
        drawCards(state, 'knaves', 1);
      }
      break;
    }
    case 'serve': {
      if (curClearing && !curClearing.tokens.some((t) => t.type === 'acclaim') && p.acclaimInSupply > 0 && canPlaceInClearing(state, 'knaves', curClearing.id)) {
        curClearing.tokens.push({
          id: `acclaim_${curClearing.id}_${state.log.length}`,
          owner: 'knaves',
          type: 'acclaim',
        });
        p.acclaimInSupply -= 1;
        if (cap === 'tinker') drawCards(state, 'knaves', 1);
        addLog(state, 'knaves', `Item Action [Serve]: Placed Acclaim in clearing ${curClearing.id}.`);
      }
      break;
    }
  }
}

export function waitingForFaction(state: GameState): FactionId | null {
  if (state.phase === 'gameOver') return null;
  if (state.pendingPrompts.length > 0) {
    return state.pendingPrompts[0]!.faction;
  }
  return state.factions[state.activePlayerIndex] ?? null;
}
