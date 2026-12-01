import {
  buyRiverfolkBotService,
  canBuyRiverfolkBotService,
  driveBotSeat,
  resumeBotTurn,
  runClockworkBotPhase,
  setupClockworkBot,
  validateBotSeat,
} from './bots';
import { factionModuleFor, factionModuleForActionType } from './factions';
import {
  ALL_CARDS,
  EXILES_DECK_CARDS,
  FACTIONS,
  HIRELING_DEFS,
  KNAVE_CAPTAINS,
  QUEST_DECK,
  STANDARD_DECK_CARDS,
  VAGABOND_CHARACTERS,
} from './cards';
import {
  canInitiateBattle,
  resolveAttackerFoilChoice,
  resolveBattleChoice,
  resolveDefenderAmbushChoice,
  startBattle,
} from './combat';
import { createMapGraph, MAP_SPECS } from './maps';
import { shuffleWithRng } from './rng';
// Setup sequence, maps & landmarks — setup/maps agent
import { answerSetupPrompt, beginSetup, isSetupPrompt, startingCornerChoices, validateSetupOptions } from './setup';
import { answerLandmarkPrompt, applyUseLandmark, landmarkHasOptionalWindow } from './landmarks';
import { takeFerry } from './rules';
// Hirelings (Appendix H) — hirelings agent
import {
  answerHirelingPrompt,
  applyBattleHireling,
  applyUseHireling,
  createActiveHireling,
  runHirelingEndOfTurn,
  setupHirelings,
  applyBanditToll,
  hirelingHasOptionalWindow,
} from './hirelings';
import { popularBandMoveLimit } from './hirelingPieces';
import { canBuyAnyRiverfolkService } from './factions/riverfolk';
// Core crafting / crafted-card / dominance helpers (core rules area)
import {
  answerCardPrompt,
  applyBetterBurrowBank,
  canUsePersistentCardNow,
  resolveBetterBurrowBank,
  resolveCoffinMakers,
  resolveFavor,
  usePersistentCardAction,
} from './cardEffects';
import { craftedItemExtraVp, triggerItemCraftedEffects } from './rules';
import {
  BURROW_ID,
  moveBurrowWarriors,
  warriorsAt,
  addLog,
  addSupporterCard,
  canMoveBetween,
  checkDominanceAtBirdsongStart,
  discardCard,
  drawCards,
  gainItemForFaction,
  getClearingRuler,
  getClearingSuits,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  recordTimeline,
  scoreVp,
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
  PlayerState,
  TurnPhase,
  VagabondCharacterId,
} from './types';

export function createEmptyPlayer(
  seat: CreateGameOptions['seats'][number],
  seatIndex: number,
  allFactions: FactionId[],
): PlayerState {
  const faction = seat.faction;
  const vbChar: VagabondCharacterId =
    seat.vagabondCharacter ?? (faction === 'vagabond2' ? 'vagrant' : 'thief');
  // Bots have no leader (Electric Eyrie, RB 5) and no relationships (Vagabot, RB 7).
  const eyrieLeader = seat.seatKind === 'bot' ? null : seat.eyrieLeader ?? 'commander';
  const knaveCaps: KnaveCaptainId[] = seat.knaveCaptains ?? ['jailor', 'gladiator', 'cheat'];

  const relationships: Partial<Record<FactionId, 'hostile' | 0 | 1 | 2 | 3>> = {};
  if ((faction === 'vagabond' || faction === 'vagabond2') && seat.seatKind !== 'bot') {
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
  // Law of Rootbotics: only the eight Clockwork factions can be seated as bots.
  for (const seat of options.seats) validateBotSeat(seat);
  // Law 5 / 18.2.1 / A.8.1: distinct factions, Knaves vs Vagabond, 5+ corner factions need Advanced Setup.
  validateSetupOptions(options);
  const seed = options.seed ?? 12345;
  let rngState = seed | 0;
  const mapId = options.mapId ?? 'autumn';
  const deckId = options.deckId ?? 'standard';
  const setupMode = options.setupMode ?? 'standard';

  // 5.1.1 / A.4: seating order and first player at random (seatIndex keeps the original seat).
  let seatOrder = options.seats.map((seat, idx) => ({ seat, idx }));
  if (options.randomSeating) {
    const [shuffledSeats, nextRngS] = shuffleWithRng(seatOrder, rngState);
    rngState = nextRngS;
    seatOrder = shuffledSeats;
  }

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
    // The 12 suit markers go on the suited clearing spaces (Marsh flooding spaces have none, M.5.1).
    mapSpec.clearings
      .filter((c) => !c.floodSpace)
      .forEach((c, idx) => {
        suitAssignment![c.id] = shuffledSuits[idx]!;
      });
  }

  const { clearings, forests, closedPaths, ferryClearingId, passClearingId, floodedClearingIds } = createMapGraph(
    mapId,
    suitAssignment,
    { playerCount: options.seats.length },
  );

  const factions = seatOrder.map(({ seat }) => seat.faction);
  const players = {} as Record<FactionId, PlayerState>;
  seatOrder.forEach(({ seat, idx }) => {
    players[seat.faction] = createEmptyPlayer(seat, idx, factions);
  });

  // Build shared deck
  const baseCards = deckId === 'exiles' ? EXILES_DECK_CARDS : STANDARD_DECK_CARDS;
  // (The Frog cards are shuffled in during the Diaspora's setup, after the starting hands: 16.3.4.)
  let deckPool = baseCards.map((c) => c.id);
  // Remove dominance cards in 2-player games (Law 5.1.3)
  if (factions.length <= 2) {
    deckPool = deckPool.filter((cid) => ALL_CARDS[cid]?.kind !== 'dominance');
  }
  // Rootbotics 3.4: with bots and only one or two humans (or in Fully Cooperative Play), remove the four dominance cards.
  const botSeats = options.seats.filter((s) => s.seatKind === 'bot').length;
  if (botSeats > 0 && (options.seats.length - botSeats <= 2 || options.cooperativeBotMode)) {
    deckPool = deckPool.filter((cid) => !(ALL_CARDS[cid]?.kind === 'dominance' && ALL_CARDS[cid]?.suit !== 'frog'));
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

  // Landmarks (A.5) are dealt and set up by the players during the setup sequence (setup.ts).

  // Hirelings (Law A.6)
  const hirelings: ActiveHireling[] = [];
  if (options.useHirelings) {
    const eligibleHirelings = (Object.keys(HIRELING_DEFS) as HirelingId[]).filter((hid) => {
      const assoc = HIRELING_DEFS[hid].associatedFaction;
      // With Advanced Setup the seats are still placeholders; the draft pool excludes factions
      // whose hireling is in play instead (A.6.5).
      if (!assoc || options.setupMode === 'adset') return true;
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
      // A.6.2: the first `demotedCount` of the shuffled hirelings are flipped to their Demoted side.
      hirelings.push(createActiveHireling(hid, idx < demotedCount));
    });
    // Pieces are set up per card (A.6.3) by setupHirelings() before faction setup.
  }

  const state: GameState = {
    version: 1,
    seed,
    rngState,
    mapId,
    deckId,
    setupMode,
    phase: 'setup',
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
    lostCityClearingId: null,
    blackMarketClearingId: null,
    blackMarketCards: [],
    legendaryForgeClearingId: null,
    elderTreetopClearingId: null,
    usedLandmarkThisTurn: false,
    floodedClearingIds,
    setup: null,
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
    ...(options.cooperativeBotMode ? { cooperativeBotMode: true } : {}),
  };

  // Starting hands: 3 cards (5.1.3), or 5 in the Advanced Setup (A.7; three are kept in A.10). Bots draw none.
  for (const f of factions) {
    if (state.players[f].seatKind !== 'bot') {
      drawCards(state, f, setupMode === 'adset' ? 5 : 3);
    }
  }

  // A.6.3 Hireling setup (before factions; last player first, counterclockwise)
  setupHirelings(state);

  // Landmarks (A.5) and faction setups (5.1.7) or the Advanced Setup draft (A.8): a sequence of
  // setup choices (phase 'setup'); the game starts in Birdsong after the last one (setup.ts).
  beginSetup(state, options);
  return state;
}

/**
 * The default starting corner for `faction` (7.3.2 etc.): a free corner opposite an earlier
 * starting corner if possible, else the free corner of highest priority. Marks it as used.
 * (Setups choose through `startingCornerChoices`; this is kept for callers that need a quick pick.)
 */
export function pickAvailableCorner(state: GameState, usedCorners: number[], faction: FactionId = 'eyrie'): number {
  const choices = startingCornerChoices(state, faction).filter((id) => !usedCorners.includes(id));
  const opposite = usedCorners.map((u) => state.clearings[u]?.oppositeCornerId).find((o) => o !== undefined && choices.includes(o));
  const picked =
    opposite ??
    [...choices].sort((a, b) => (state.clearings[a]?.priority ?? 99) - (state.clearings[b]?.priority ?? 99))[0] ??
    Object.values(state.clearings).find((c) => c.isEdge && !usedCorners.includes(c.id))?.id ??
    1;
  usedCorners.push(picked);
  return picked;
}

/**
 * Run (or resume) one faction's setup. Human/AI seats use the faction module's setup step machine
 * (`answer` = the setup choice just made); bot seats use the Law of Rootbotics bot setup.
 * The setup driver (setup.ts) marks the faction done once no choice is pending.
 */
export function performFactionSetup(state: GameState, faction: FactionId, answer?: { step: string; choice: string }): void {
  const p = state.players[faction];
  if (!p) return;

  // Law of Rootbotics: bot seats use the bot faction setup.
  if (p.seatKind === 'bot') {
    if (!answer) setupClockworkBot(state, faction, state.setup?.usedCorners ?? []);
  } else {
    factionModuleFor(faction)?.setup?.(state, p, answer);
  }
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
  state.phaseActions = []; // new array: "at start of" window open again (1.4.1)
  const faction = state.factions[state.activePlayerIndex]!;
  const p = state.players[faction]!;

  if (phase === 'birdsong') {
    resetCraftingActivations(state);
    p.usedPersistentThisTurn = [];
    p.tradeSpacesUsed = {};
    p.craftedItemsExhausted = 0;
    p.informantsReplaceDraw = false;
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

    // Clockwork Bot turn (bots.ts runs the whole turn, pausing for prompts, then calls finishPlayerTurn)
    if (p.seatKind === 'bot') {
      runClockworkBotPhase(state, faction);
      return;
    }

    continueBirdsongStart(state, faction, 'betterBurrowBank');
    return;
  }

  if (phase === 'daylight') {
    factionModuleFor(faction)?.daylight?.(state, p);
    return;
  }

  if (phase === 'evening') {
    // "At start of Evening" cards (Cobbler, Charm Offensive) are used via usePersistentCard in the window.
    factionModuleFor(faction)?.evening?.(state, p);
  }
}

/**
 * Start-of-Birdsong automatic crafted-card effects (Better Burrow Bank, Coffin Makers), then the
 * faction's Birdsong hook. Resumable: the Better Burrow Bank prompt continues at 'coffinMakers'.
 */
export function continueBirdsongStart(state: GameState, faction: FactionId, from: 'betterBurrowBank' | 'coffinMakers'): void {
  const p = state.players[faction]!;
  if (from === 'betterBurrowBank' && resolveBetterBurrowBank(state, faction)) return; // paused for the owner's choice
  resolveCoffinMakers(state, faction);
  if (state.phase === 'gameOver') return;
  factionModuleFor(faction)?.birdsong?.(state, p);
}

/** Phase-action log entry for an action ('card:<effectId>' for crafted cards, 'end:<effectId>' for end-of-phase cards). */
export function phaseActionKey(action: Action): string {
  if (action.type === 'usePersistentCard') {
    const effect = ALL_CARDS[action.cardId]?.effectId ?? action.cardId;
    return END_OF_PHASE_CARDS.has(effect) ? `end:${effect}` : `card:${effect}`;
  }
  return action.type;
}

/**
 * "At start of" window (1.4.1): true until the active player takes anything in this phase other
 * than another start-of-phase effect (start-of-phase cards, buying Riverfolk services in Birdsong).
 */
export function isPhaseStartWindow(state: GameState): boolean {
  return (state.phaseActions ?? []).every(
    (e) =>
      e === 'riverfolkBuyService' ||
      e === 'useHireling' || // start-of-Birdsong hireling actions (Appendix H) are start-of-phase effects too
      (e.startsWith('card:') && START_OF_PHASE_CARDS.has(e.slice(5))),
  );
}

/** "At end of" a phase has begun (an end-of-phase effect resolved): only end-of-phase steps remain (1.4.1). */
export function isPhaseEndLocked(state: GameState): boolean {
  return (state.phaseActions ?? []).some((e) => e.startsWith('end:'));
}

/** Actions still allowed after an end-of-phase effect: other end-of-phase steps and ending the phase. */
const END_OF_PHASE_ACTION_TYPES = new Set<string>(['endPhase', 'answerPrompt', 'hundredsLavish']);

/** Did the active player already take a faction (or generic move/battle) action this phase? */
export function tookFactionActionThisPhase(state: GameState, faction: FactionId): boolean {
  const prefix = faction === 'vagabond2' ? 'vagabond' : faction;
  return (state.phaseActions ?? []).some(
    (e) => e === 'move' || e === 'battle' || e === 'battleHireling' || (e.startsWith(prefix) && e !== 'riverfolkBuyService'),
  );
}

/** Law 3.3.1 / 9.2.8: can `faction` activate one of its dominance cards now? */
export function canActivateAnyDominance(state: GameState, faction: FactionId): boolean {
  const p = state.players[faction];
  if (!p || p.seatKind === 'bot' || state.turnPhase !== 'daylight') return false;
  if (p.activatedDominance || p.coalitionWith || p.vp < 10) return false;
  if (!p.hand.some((id) => ALL_CARDS[id]?.kind === 'dominance')) return false;
  if (faction === 'vagabond' || faction === 'vagabond2') {
    return state.factions.length >= 4 && eligibleCoalitionPartners(state, faction).length > 0;
  }
  return true;
}

/** Law 3.3.4: can `faction` take an available dominance card by spending a matching card? */
export function canTakeAnyDominance(state: GameState, faction: FactionId): boolean {
  const p = state.players[faction];
  if (!p || p.seatKind === 'bot' || state.turnPhase !== 'daylight') return false;
  return state.availableDominance.some((d) => p.hand.some((h) => dominanceSpendMatches(d, h)));
}

/** Law 3.3.4: spent card matches the dominance suit (birds wild, but a bird dominance needs a bird). */
export function dominanceSpendMatches(dominanceCardId: string, spendCardId: string): boolean {
  const dom = ALL_CARDS[dominanceCardId];
  const spend = ALL_CARDS[spendCardId];
  if (!dom || !spend) return false;
  return dom.suit === 'bird' ? spend.suit === 'bird' : spend.suit === 'bird' || spend.suit === dom.suit;
}

/**
 * Law 9.2.8: players a Vagabond may form a coalition with — the player(s) with the fewest victory
 * points among all other players on the score track (ignoring the forming Vagabond), not already in a
 * coalition (neither a coalition Vagabond nor another Vagabond's partner).
 */
export function eligibleCoalitionPartners(state: GameState, vb: FactionId): FactionId[] {
  const scoring = state.factions.filter(
    (f) => f !== vb && !state.players[f]!.activatedDominance && !state.players[f]!.coalitionWith,
  );
  if (scoring.length === 0) return [];
  const minVp = Math.min(...scoring.map((f) => state.players[f]!.vp));
  return scoring.filter(
    (f) =>
      state.players[f]!.vp === minVp &&
      !state.factions.some((o) => o !== vb && state.players[o]!.coalitionWith === f),
  );
}

/**
 * Phase-window policy. Faction hooks must NOT advance phases unconditionally: a phase
 * window must exist whenever the active player could still do something optional in it
 * (buy Riverfolk services at start of Birdsong, use a timed persistent card, activate or
 * take a dominance card in Daylight, Exposure / Entreat / Negotiate, ...).
 *
 * Use `advancePhaseUnlessOptional(state, next)` at the end of an automatic phase hook:
 * it advances only when `hasOptionalWindowActions` says there is nothing optional to do;
 * otherwise the player (or AI) ends the phase with `endPhase`.
 *
 * Core rules own `hasOptionalWindowActions`; extend it when adding timed effects.
 */
export function hasOptionalWindowActions(state: GameState, faction: FactionId, phase: TurnPhase): boolean {
  const p = state.players[faction];
  if (!p || p.seatKind === 'bot') return false;
  if (phase === 'birdsong') {
    // 11.2.6 Buying Services at the start of another player's Birdsong
    const rf = state.players.riverfolk;
    if (rf && rf.seatKind !== 'bot' && canBuyAnyRiverfolkService(state, faction)) {
      return true;
    }
    // Rootbotics 9.2.3: services bought from the Riverfolk Robots
    if (rf && rf.seatKind === 'bot' && canBuyRiverfolkBotService(state, faction)) return true;
  }
  if (phase === 'daylight') {
    // 3.3.1 / 3.3.4 Dominance cards can only be activated or taken in Daylight.
    if (canActivateAnyDominance(state, faction)) return true;
    if (canTakeAnyDominance(state, faction)) return true;
  }
  // Timed crafted persistent cards usable right now (window + a legal use exists).
  if (state.turnPhase === phase && p.playArea.some((id) => canUsePersistentCardNow(state, faction, id))) return true;
  // Hireling actions still available in this phase (Appendix H).
  if (hirelingHasOptionalWindow(state, faction, phase)) return true;
  // Landmark actions (Black Market, Rabbittown) are taken in Daylight.
  if (phase === 'daylight' && landmarkHasOptionalWindow(state, faction)) return true;
  return false;
}

/**
 * effectIds of crafted persistent cards used as actions (`usePersistentCard`), by phase (card text).
 * START_OF_PHASE_CARDS must be used before anything else in the phase, END_OF_PHASE_CARDS after
 * everything else (1.4.1). Cards in none of these sets apply automatically (battle, rule, movement).
 */
export const BIRDSONG_TIMED_CARDS = new Set<string>(['royal_claim', 'stand_deliver', 'saboteurs', 'false_orders', 'eyrie_emigre']);
export const DAYLIGHT_TIMED_CARDS = new Set<string>([
  'tax_collector',
  'command_warren',
  'codebreakers',
  'league_mice',
  'propaganda_bureau',
  'swap_meet',
  'chorus_pond',
  'amphibian_militia',
]);
export const EVENING_TIMED_CARDS = new Set<string>(['cobbler', 'charm_offensive', 'informants']);
export const START_OF_PHASE_CARDS = new Set<string>(['saboteurs', 'command_warren', 'cobbler', 'charm_offensive']);
export const END_OF_PHASE_CARDS = new Set<string>(['eyrie_emigre']);

/** Advance to `next` (or end the turn after Evening) only if nothing optional remains in this window. */
export function advancePhaseUnlessOptional(state: GameState, next: TurnPhase | 'endTurn'): void {
  const faction = state.factions[state.activePlayerIndex]!;
  if (state.pendingPrompts.length > 0 || state.activeBattle) return;
  if (hasOptionalWindowActions(state, faction, state.turnPhase)) return;
  if (next === 'endTurn') checkHandLimitAndEndTurn(state, faction);
  else startTurnPhase(state, next);
}

export function checkHandLimitAndEndTurn(state: GameState, faction: FactionId): void {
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

  // Hirelings at the end of the turn (Law H.1.1 gain from supply, H.1.3 control-marker removal and
  // hand-over). May pause on prompts; hirelings.ts then resumes with completePlayerTurn().
  if (!runHirelingEndOfTurn(state, faction)) return;

  completePlayerTurn(state);
}

/** Advance to the next player clockwise once every end-of-turn step is done. */
export function completePlayerTurn(state: GameState): void {
  if (state.phase === 'gameOver') return;
  // Advance to next player clockwise
  state.activePlayerIndex = (state.activePlayerIndex + 1) % state.factions.length;
  if (state.activePlayerIndex === 0) {
    state.turnNumber += 1;
  }
  recordTimeline(state);
  startTurnPhase(state, 'birdsong');
}

/** Options for crafting (all optional; the `craftCard` action maps onto these). */
export interface CraftOptions {
  /** Riverfolk Export (11.5.3.I): discard the card for 1 warrior in Payments instead of its benefit. */
  exportForFund?: boolean;
  /** Hundreds Contempt for Trade (14.2.3): keep the item for 0 listed VP (default) or remove it for the listed VP. */
  contemptKeepItem?: boolean;
  /**
   * Knaves only (18.2.8): 'filch' = activate the Acting Captain (Filch, 18.5.1.III — no listed VP),
   * 'serve' = activate acclaim matching the Acting Captain's clearing (Serve, 18.5.1.IV.g).
   * The Knaves cannot craft any other way.
   */
  via?: 'filch' | 'serve';
  /** Ids of the crafting pieces (buildings/tokens) to activate; default: a legal set chosen by the engine. */
  pieceIds?: string[];
  /** Riverfolk: owners of the funds to commit (default: the front of the Funds box). */
  fundOwners?: FactionId[];
  /** Diaspora Envoys: clearing of the Militant enclave to flip (default: the first eligible). */
  clearingId?: number;
}

/** A crafting piece that can still be activated this turn (4.1.1). */
export interface CraftingPiece {
  id: string;
  clearingId: number;
  suits: ClearingSuit[];
}

const isVagabondFaction = (f: FactionId) => f === 'vagabond' || f === 'vagabond2';

/**
 * Crafting timing per faction (each faction chapter's "Crafting" rule and phase step order):
 * Marquise first in Daylight (6.5), Eyrie before the Decree (7.5), Hundreds before Command (14.5),
 * Keepers before the Retinue (15.5), Corvids before Flip/Recruit (13.4), Diaspora before
 * Rally/Reconcile (16.4), Council during Inspire (17.6.2), Lizard/Duchy in Evening, Knaves only via
 * Filch/Serve (18.2.8). Returns an error message or null.
 */
export function craftTimingProblem(state: GameState, faction: FactionId, opts: CraftOptions = {}): string | null {
  const p = state.players[faction]!;
  const ph = state.turnPhase;
  const daylight = 'in Daylight';
  switch (faction) {
    case 'marquise':
      if (ph !== 'daylight') return `The Marquise craft ${daylight} (6.2.1).`;
      if (tookFactionActionThisPhase(state, faction)) return 'The Marquise craft first in Daylight, before taking actions (6.5).';
      return null;
    case 'eyrie':
      if (ph !== 'daylight') return `The Eyrie craft ${daylight} (7.2.1).`;
      if (Object.values(p.decreeResolved).some((arr) => arr.length > 0) || tookFactionActionThisPhase(state, faction)) {
        return 'The Eyrie craft before resolving the Decree (7.5).';
      }
      return null;
    case 'hundreds':
      if (ph !== 'daylight') return `The Hundreds craft ${daylight} (14.2.1).`;
      if (
        p.hundredsDaylightStep === 'command' ||
        p.hundredsDaylightStep === 'advance' ||
        tookFactionActionThisPhase(state, faction)
      ) {
        return 'The Hundreds craft before Command the Hundreds (14.5).';
      }
      return null;
    case 'keepers':
      if (ph !== 'daylight') return `The Keepers craft ${daylight} (15.2.3).`;
      if (Object.values(p.retinueUsedThisTurn).some((col) => col.length > 0) || tookFactionActionThisPhase(state, faction)) {
        return 'The Keepers craft before acting with the Retinue (15.5).';
      }
      return null;
    case 'alliance':
    case 'vagabond':
    case 'vagabond2':
    case 'riverfolk':
      return ph === 'daylight' ? null : `${FACTIONS[faction].name} craft ${daylight}.`;
    case 'knaves':
      if (ph !== 'daylight') return `The Knaves craft ${daylight} (18.2.8).`;
      if (!opts.via) return 'The Knaves craft only with Filch or Serve (18.2.8).';
      return null;
    case 'corvid':
      if (ph !== 'birdsong') return 'The Corvids craft in Birdsong (13.2.1).';
      if (tookFactionActionThisPhase(state, faction)) return 'The Corvids craft before flipping and recruiting (13.4).';
      return null;
    case 'diaspora':
      if (ph !== 'birdsong') return 'The Diaspora craft in Birdsong (16.2.7).';
      if (p.ralliedOrReconciledThisTurn || tookFactionActionThisPhase(state, faction)) {
        return 'The Diaspora craft before Rally or Reconcile (16.4).';
      }
      return null;
    case 'lizard':
    case 'duchy':
      return ph === 'evening' ? null : `${FACTIONS[faction].name} craft in Evening.`;
    case 'council':
      if (ph !== 'evening') return 'The Council craft in Evening (17.2.6).';
      if (p.revealedCards.length > 0) return 'The Council craft after Convene Woodfolk (17.6.2).';
      if (p.inspiredThisTurn || p.adjournedThisTurn) return 'The Council craft during Inspire, before Adjourn (17.6.2).';
      return null;
    default:
      return 'This faction cannot craft.';
  }
}

/** Why `faction` cannot craft `cardId` now (null = it can). */
export function craftBlockReason(state: GameState, faction: FactionId, cardId: string, opts: CraftOptions = {}): string | null {
  const p = state.players[faction];
  const card = ALL_CARDS[cardId];
  if (!p || !card || !p.hand.includes(cardId)) return 'That card is not in your hand.';
  if (p.seatKind === 'bot') return 'Bots craft only from their order cards.';
  if (card.kind === 'ambush' || card.kind === 'dominance' || card.kind === 'vizier' || card.kind === 'retainer') {
    return `${card.name} cannot be crafted (2.1.2-2.1.3).`;
  }
  const cost = card.craftCost;
  if (cost.length === 0) return `${card.name} cannot be crafted.`;
  if (opts.exportForFund && faction !== 'riverfolk') return 'Only the Riverfolk can Export (11.5.3.I).';
  if (opts.via && faction !== 'knaves') return 'Only the Knaves craft with Filch or Serve.';

  const timing = craftTimingProblem(state, faction, opts);
  if (timing) return timing;

  // 4.1.4 No duplicate persistent effects (Export ignores the benefit, so it is allowed).
  if (card.kind === 'persistent' && !opts.exportForFund && p.playArea.some((id) => ALL_CARDS[id]?.name === card.name)) {
    return `You already have ${card.name} in your play area (4.1.4).`;
  }

  // 4.1.2 An item not in the supply cannot be crafted (Riverfolk Export ignores the benefit).
  if (card.kind === 'item' && card.craftItem && !opts.exportForFund && (state.itemSupply[card.craftItem] ?? 0) <= 0) {
    return `No ${card.craftItem} left in the item supply (4.1.2).`;
  }

  if (isVagabondFaction(faction)) return vagabondCraftProblem(state, faction, cost);
  if (faction === 'riverfolk') return riverfolkCraftPlan(state, cost, opts.fundOwners) ? null : 'Not enough funds or empty Trade Posts track spaces of those suits (11.5.3).';

  const pieces = getAvailableCraftingPieces(state, faction, opts);
  if (opts.pieceIds) {
    if (opts.pieceIds.length !== cost.length || new Set(opts.pieceIds).size !== opts.pieceIds.length) {
      return `Choose exactly ${cost.length} different crafting piece(s).`;
    }
    const chosen = opts.pieceIds.map((id) => pieces.find((x) => x.id === id));
    if (chosen.some((x) => !x)) return 'Those crafting pieces are not available (each activates once per turn, 4.1.1).';
    return findCraftAssignment(cost, chosen as CraftingPiece[]) ? null : 'Those crafting pieces do not match the cost (4.1.1).';
  }
  return findCraftAssignment(cost, pieces) ? null : 'Not enough unactivated crafting pieces of the required suits (4.1.1).';
}

/**
 * Check if `faction` can currently craft `cardId` (timing, cost, supply, duplicates).
 * The 3-argument form is the standard craft; `opts` covers Export, Filch/Serve and chosen pieces.
 */
export function canCraftCard(state: GameState, faction: FactionId, cardId: string, opts: CraftOptions = {}): boolean {
  return craftBlockReason(state, faction, cardId, opts) === null;
}

/** 9.2.1: the Vagabond activates his pawn (in a clearing) once per undamaged, unexhausted hammer. */
function vagabondCraftProblem(state: GameState, faction: FactionId, cost: (ClearingSuit | 'any')[]): string | null {
  const p = state.players[faction]!;
  const cid = Number(p.vagabondClearingOrForest);
  if (!cid || !state.clearings[cid]) return 'The Vagabond must be in a clearing to craft (9.2.1).';
  if (isGovernorBlocking(state, faction, cid)) return 'A Governing assembly blocks crafting here (17.2.3).';
  const suits = getClearingSuits(state, cid);
  if (!cost.every((req) => req === 'any' || suits.includes(req))) return 'The cost must match your clearing (9.2.1).';
  const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted && it.type === 'hammer').length;
  return ready >= cost.length ? null : `Exhaust ${cost.length} undamaged hammer(s) to craft this (9.2.1).`;
}

/** 11.5.3: empty Trade Posts track spaces still free this turn, per suit (a space is empty once its post is on the map). */
export function riverfolkEmptyTrackSpaces(state: GameState): Record<BaseSuit, number> {
  const p = state.players.riverfolk!;
  const used = p.tradeSpacesUsed ?? {};
  const free = (s: BaseSuit) => Math.max(0, p.tradePostsBuilt[s].filter(Boolean).length - (used[s] ?? 0));
  return { fox: free('fox'), rabbit: free('rabbit'), mouse: free('mouse') };
}

/**
 * 11.5.3: plan a Riverfolk craft — the track suit filled by each cost icon and the funds committed.
 * Frog icons cannot be paid (the tracks only have fox/rabbit/mouse spaces). Null if impossible.
 */
export function riverfolkCraftPlan(
  state: GameState,
  cost: (ClearingSuit | 'any')[],
  fundOwners?: FactionId[],
): { suits: BaseSuit[]; funds: FactionId[] } | null {
  const p = state.players.riverfolk;
  if (!p || p.funds.length < cost.length) return null;
  const free = riverfolkEmptyTrackSpaces(state);
  const suits: BaseSuit[] = [];
  for (const req of cost) {
    if (req === 'any' || req === 'frog') continue;
    if (free[req] <= 0) return null;
    free[req] -= 1;
    suits.push(req);
  }
  for (const req of cost) {
    if (req === 'frog') return null;
    if (req !== 'any') continue;
    const s = (['fox', 'rabbit', 'mouse'] as BaseSuit[]).sort((a, b) => free[b] - free[a])[0]!;
    if (free[s] <= 0) return null;
    free[s] -= 1;
    suits.push(s);
  }
  let funds: FactionId[];
  if (fundOwners) {
    if (fundOwners.length !== cost.length) return null;
    const pool = [...p.funds];
    for (const o of fundOwners) {
      const i = pool.indexOf(o);
      if (i < 0) return null;
      pool.splice(i, 1);
    }
    funds = [...fundOwners];
  } else {
    funds = p.funds.slice(0, cost.length);
  }
  return { suits, funds };
}

/** Is this building/token one of `faction`'s crafting pieces (each faction chapter's "Crafting" rule)? */
function isCraftingPieceType(state: GameState, faction: FactionId, type: string): boolean {
  switch (faction) {
    case 'marquise':
      return type === 'workshop'; // 6.2.1
    case 'eyrie':
      return type === 'roost'; // 7.2.1
    case 'alliance':
      return type === 'sympathy'; // 8.2.1
    case 'lizard':
      return type === `garden_${state.players.lizard?.outcastSuit}`; // 10.2.1 printed suit = Outcast
    case 'duchy':
      return type === 'citadel' || type === 'market'; // 12.2.1
    case 'corvid':
      return type === 'plot'; // 13.2.1 face up or down
    case 'hundreds':
      return type === 'stronghold'; // 14.2.1
    case 'keepers':
      return type.startsWith('waystation_'); // 15.2.3 any type
    case 'diaspora':
      return type === 'enclave_peaceful' || type === 'enclave_militant'; // 16.2.7
    case 'council':
      return type === 'assembly_closed' || type === 'assembly_governing'; // 17.2.6
    case 'knaves':
      return type === 'acclaim'; // 18.2.8 (Serve only)
    default:
      return false;
  }
}

/**
 * Crafting pieces `faction` can still activate this turn (4.1.1: once per turn each), with the suits
 * of their clearings. Only the faction's real crafting pieces count. Knaves: acclaim matching the
 * Acting Captain's clearing (`via: 'serve'`) or the Acting Captain itself (`via: 'filch'`).
 * (Vagabond hammers and Riverfolk track spaces are handled separately.)
 */
export function getAvailableCraftingPieces(state: GameState, faction: FactionId, opts: CraftOptions = {}): CraftingPiece[] {
  const result: CraftingPiece[] = [];
  let knavesSuits: ClearingSuit[] | null = null;
  if (faction === 'knaves') {
    const kp = state.players.knaves;
    const capClearing = kp?.actingCaptain
      ? Object.values(state.clearings).find((c) => c.captains.includes(kp.actingCaptain!))
      : undefined;
    if (!capClearing || !opts.via) return [];
    if (isGovernorBlocking(state, faction, capClearing.id)) return [];
    if (opts.via === 'filch') {
      return [{ id: `captain_${kp!.actingCaptain}`, clearingId: capClearing.id, suits: getClearingSuits(state, capClearing.id) }];
    }
    knavesSuits = getClearingSuits(state, capClearing.id);
  }
  for (const c of Object.values(state.clearings)) {
    if (isGovernorBlocking(state, faction, c.id)) continue;
    const suits = getClearingSuits(state, c.id);
    if (knavesSuits && !suits.some((s) => knavesSuits!.includes(s))) continue; // Serve: matching acclaim only
    for (const b of c.buildings) {
      if (b.owner === faction && !b.craftedThisTurn && isCraftingPieceType(state, faction, b.type)) {
        result.push({ id: b.id, clearingId: c.id, suits });
      }
    }
    for (const t of c.tokens) {
      if (t.owner === faction && !t.craftedThisTurn && isCraftingPieceType(state, faction, t.type)) {
        result.push({ id: t.id, clearingId: c.id, suits });
      }
    }
  }
  return result;
}

/** Suits of each available crafting piece (kept for callers of the old API). */
export function getAvailableCraftingPieceSuits(state: GameState, faction: FactionId, opts: CraftOptions = {}): ClearingSuit[][] {
  return getAvailableCraftingPieces(state, faction, opts).map((x) => x.suits);
}

/** Assign one distinct piece to each cost icon ('any' = any suit, even frog). Returns piece indices or null. */
export function findCraftAssignment(cost: (ClearingSuit | 'any')[], pieces: { suits: ClearingSuit[] }[]): number[] | null {
  // Specific suits first so a wildcard never steals the only matching piece.
  const order = cost.map((_, i) => i).sort((a, b) => Number(cost[a] === 'any') - Number(cost[b] === 'any'));
  const assigned: number[] = new Array(cost.length).fill(-1);
  const used = new Set<number>();
  const go = (k: number): boolean => {
    if (k >= order.length) return true;
    const ci = order[k]!;
    const req = cost[ci]!;
    for (let i = 0; i < pieces.length; i++) {
      if (used.has(i)) continue;
      if (req !== 'any' && !pieces[i]!.suits.includes(req)) continue;
      used.add(i);
      assigned[ci] = i;
      if (go(k + 1)) return true;
      used.delete(i);
    }
    return false;
  };
  return go(0) ? assigned : null;
}

export function canMatchCraftCost(cost: (ClearingSuit | 'any')[], pieces: ClearingSuit[][]): boolean {
  return findCraftAssignment(cost, pieces.map((suits) => ({ suits }))) !== null;
}

/**
 * Pay a crafting cost (4.1.1): activate exactly the chosen/assigned crafting pieces (each once per
 * turn), exhaust Vagabond hammers (9.2.1) or place Riverfolk funds on empty Trade Posts track spaces
 * (11.5.3; they return to Funds at the next Gather). Throws if the cost cannot be paid.
 */
export function consumeCraftingPieces(
  state: GameState,
  faction: FactionId,
  cost: (ClearingSuit | 'any')[],
  opts: CraftOptions = {},
): void {
  const p = state.players[faction]!;
  if (isVagabondFaction(faction)) {
    const problem = vagabondCraftProblem(state, faction, cost);
    if (problem) throw new Error(problem);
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
    const plan = riverfolkCraftPlan(state, cost, opts.fundOwners);
    if (!plan) throw new Error('Not enough funds or empty Trade Posts track spaces (11.5.3).');
    const used = { ...(p.tradeSpacesUsed ?? {}) };
    for (const s of plan.suits) used[s] = (used[s] ?? 0) + 1;
    p.tradeSpacesUsed = used;
    for (const o of plan.funds) {
      p.funds.splice(p.funds.indexOf(o), 1);
      p.committed.push(o);
    }
    return;
  }

  const all = getAvailableCraftingPieces(state, faction, opts);
  const pieces = opts.pieceIds ? opts.pieceIds.map((id) => all.find((x) => x.id === id)).filter((x): x is CraftingPiece => !!x) : all;
  if (opts.pieceIds && pieces.length !== opts.pieceIds.length) throw new Error('Those crafting pieces are not available (4.1.1).');
  const assignment = findCraftAssignment(cost, pieces);
  if (!assignment) throw new Error('Not enough unactivated crafting pieces of the required suits (4.1.1).');
  for (const idx of assignment) {
    const piece = pieces[idx]!;
    if (faction === 'knaves' && opts.via === 'filch') continue; // the Acting Captain (Filch is once per turn)
    const c = state.clearings[piece.clearingId]!;
    const target = c.buildings.find((b) => b.id === piece.id && b.owner === faction) ?? c.tokens.find((t) => t.id === piece.id && t.owner === faction);
    if (target) target.craftedThisTurn = true;
  }
}

/**
 * Item crafting score (3.2.2) for every faction: listed points (Eyrie Disdain for Trade = 1 unless
 * Builder, 7.2.3; Hundreds Contempt for Trade keeps the item for 0 or removes it for the listed
 * points, 14.2.3; Knaves Filch scores none, 18.5.1.III) plus extra crafting points (Master Engravers,
 * Legendary Forge), then "whenever a player crafts an item" triggers (Murine Brokers).
 */
export function resolveItemCraft(state: GameState, faction: FactionId, cardId: string, opts: CraftOptions = {}): void {
  const p = state.players[faction]!;
  const card = ALL_CARDS[cardId]!;
  const item = card.craftItem!;
  state.itemSupply[item] -= 1;
  let listed = card.craftVp ?? 1;
  if (faction === 'eyrie' && p.eyrieLeader !== 'builder') listed = 1;
  let keep = true;
  if (faction === 'hundreds') {
    keep = opts.contemptKeepItem !== false;
    if (keep) listed = 0;
  }
  if (faction === 'knaves' && opts.via === 'filch') listed = 0;
  if (keep) gainItemForFaction(state, faction, item, 0);
  else addLog(state, faction, `Contempt for Trade: ${FACTIONS[faction].shortName} removed the ${item} permanently.`);
  const vp = listed + craftedItemExtraVp(state, faction);
  if (vp > 0) scoreVp(state, faction, vp, `crafted ${card.name}`);
  triggerItemCraftedEffects(state, faction);
}

/**
 * Craft `cardId` from `faction`'s hand (4.1): validate, pay the cost, resolve the item / immediate /
 * persistent effect. Used by the `craftCard` action and by faction actions that craft (Knaves Filch
 * and Serve: pass `{ via: 'filch' | 'serve' }`). Throws with the rule reason if illegal.
 */
export function craftCardFromHand(state: GameState, faction: FactionId, cardId: string, opts: CraftOptions = {}): void {
  const problem = craftBlockReason(state, faction, cardId, opts);
  if (problem) throw new Error(problem);
  const p = state.players[faction]!;
  const card = ALL_CARDS[cardId]!;
  p.hand.splice(p.hand.indexOf(cardId), 1);
  consumeCraftingPieces(state, faction, card.craftCost, opts);

  // Riverfolk Export (11.5.3.I): ignore the crafting benefit, discard the card, 1 warrior to Payments.
  if (faction === 'riverfolk' && opts.exportForFund) {
    discardCard(state, card.id);
    if (p.warriorsInSupply > 0) {
      p.payments.push('riverfolk');
      p.warriorsInSupply -= 1;
    }
    addLog(state, 'riverfolk', `Export: Crafted and discarded ${card.name} to place 1 warrior in Payments.`);
    return;
  }

  if (card.kind === 'item' && card.craftItem) {
    addLog(state, faction, `${FACTIONS[faction].shortName} crafted item ${card.name}!`);
    resolveItemCraft(state, faction, card.id, opts);
    discardCard(state, card.id);
  } else if (card.kind === 'immediate') {
    addLog(state, faction, `${FACTIONS[faction].shortName} crafted immediate effect ${card.name}!`);
    resolveImmediateCraftEffect(state, faction, card.effectId ?? '', opts);
    discardCard(state, card.id);
  } else if (card.kind === 'persistent') {
    p.playArea.push(card.id);
    addLog(state, faction, `${FACTIONS[faction].shortName} crafted persistent effect ${card.name}!`);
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
    resumeBotTurn(state); // a bot turn paused on this prompt continues (no-op otherwise)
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

  // Law of Rootbotics: bots act automatically. An `endPhase` for a bot seat only (re)drives its turn.
  if (p.seatKind === 'bot') {
    if (action.type !== 'endPhase') throw new Error('Clockwork bots take their turns automatically (Law of Rootbotics).');
    driveBotSeat(state);
    return state;
  }

  // Phase-action log ("at start of" / "at end of" windows, 1.4.1; craft-first step order).
  state.phaseActions ??= [];
  const phaseLog = state.phaseActions;
  if (
    isPhaseEndLocked(state) &&
    !END_OF_PHASE_ACTION_TYPES.has(action.type) &&
    !(action.type === 'usePersistentCard' && phaseActionKey(action).startsWith('end:'))
  ) {
    throw new Error('The end of this phase has begun (an "at end of" effect resolved): end the phase (1.4.1).');
  }

  switch (action.type) {
    case 'endPhase': {
      handleEndPhase(state, action.faction);
      break;
    }

    case 'craftCard': {
      craftCardFromHand(state, action.faction, action.cardId, {
        exportForFund: action.exportForFund,
        contemptKeepItem: action.contemptKeepItem,
        pieceIds: action.pieceIds,
        fundOwners: action.fundOwners,
        clearingId: action.clearingId,
      });
      break;
    }

    case 'usePersistentCard': {
      // Ownership, once-per-turn use and the card's timing window are validated in cardEffects.ts.
      usePersistentCardAction(state, action);
      break;
    }

    case 'activateDominance': {
      if (state.turnPhase !== 'daylight') throw new Error('Dominance can only be activated during Daylight (3.3.1).');
      const card = ALL_CARDS[action.cardId];
      if (!card || card.kind !== 'dominance' || !p.hand.includes(action.cardId)) {
        throw new Error('Invalid Dominance card.');
      }
      if (p.activatedDominance || p.coalitionWith) {
        throw new Error('Already activated a Dominance card (3.3.2).');
      }
      // 3.3.1: at least 10 VP to activate — also for a Vagabond forming a coalition (9.2.8).
      if (p.vp < 10) throw new Error('You need at least 10 VP to activate a Dominance card (3.3.1).');

      let target: FactionId | null = null;
      if (action.faction === 'vagabond' || action.faction === 'vagabond2') {
        // 9.2.8 Coalitions: 4+ players; partner has the fewest VP (ties: Vagabond chooses) and is not in a coalition.
        if (state.factions.length < 4) {
          throw new Error('Coalitions require 4 or more players (9.2.8).');
        }
        const eligible = eligibleCoalitionPartners(state, action.faction);
        if (action.coalitionTarget && !eligible.includes(action.coalitionTarget)) {
          throw new Error(`${FACTIONS[action.coalitionTarget]?.name ?? action.coalitionTarget} cannot be your coalition partner: it must have the fewest VP and not be in a coalition (9.2.8).`);
        }
        target = action.coalitionTarget ?? eligible[0] ?? null;
        if (!target) throw new Error('No eligible coalition partner (9.2.8).');
      }

      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.playArea.push(card.id); // 2.1.4 / 3.3.2 the activated card stays in the play area
      if (target) {
        p.coalitionWith = target;
        if (p.relationships[target] === 'hostile') {
          p.relationships[target] = 0;
        }
        addLog(state, action.faction, `${FACTIONS[action.faction].name} activated ${card.name} to form a COALITION with ${FACTIONS[target].name}!`);
      } else {
        p.activatedDominance = card.suit;
        addLog(state, action.faction, `${FACTIONS[action.faction].name} activated ${card.name}!`);
      }
      break;
    }

    case 'takeDominance': {
      if (state.turnPhase !== 'daylight') throw new Error('Can only take available Dominance cards in Daylight (3.3.4).');
      if (!state.availableDominance.includes(action.dominanceCardId)) {
        throw new Error('Dominance card is not available.');
      }
      const domCard = ALL_CARDS[action.dominanceCardId]!;
      const spendCard = ALL_CARDS[action.spendCardId];
      if (!spendCard || !p.hand.includes(action.spendCardId)) {
        throw new Error('Must spend a matching card from hand.');
      }
      // Law 3.3.4: Cannot treat an available bird dominance card as a non-bird suit
      if (!dominanceSpendMatches(action.dominanceCardId, action.spendCardId)) {
        throw new Error('Spent card does not match the Dominance card suit (3.3.4).');
      }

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

    // Hirelings (Appendix H) — src/game/hirelings.ts
    case 'useHireling': {
      applyUseHireling(state, action);
      break;
    }

    case 'battleHireling': {
      applyBattleHireling(state, action);
      break;
    }

    case 'useLandmark': {
      // Landmark actions (Black Market swap, Rabbittown); validation in landmarks.ts.
      applyUseLandmark(state, action, p);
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

    default: {
      // Rootbotics 9.2.3: services bought from the Riverfolk Robots (cost by buyer VP, paid in warriors)
      if (action.type === 'riverfolkBuyService' && state.players.riverfolk?.seatKind === 'bot') {
        buyRiverfolkBotService(state, action);
        break;
      }
      const mod = factionModuleForActionType(action.type);
      if (!mod || !mod.applyAction(state, action, p)) {
        throw new Error(`Action "${action.type}" is not supported for ${FACTIONS[action.faction]?.name ?? action.faction}.`);
      }
      break;
    }
  }

  // Log the action for this phase (skipped if the action moved on to a new phase/turn).
  if (state.phaseActions === phaseLog && action.type !== 'endPhase') phaseLog.push(phaseActionKey(action));
  // 1.4.2 Interrupts: a compound action such as the Marquise's March cannot be interrupted —
  // taking any other action forfeits the March's remaining move.
  if (action.faction === 'marquise' && action.type !== 'move' && p.marchMovesRemaining > 0) p.marchMovesRemaining = 0;

  return state;
}

export function handlePromptAnswer(state: GameState, prompt: GameState['pendingPrompts'][number], choice: string): void {
  const p = state.players[prompt.faction]!;
  if (prompt.options && prompt.options.length > 0 && !prompt.options.some((o) => o.key === choice)) {
    // Prompt answers must be one of the offered options (also guards network clients).
    state.pendingPrompts.unshift(prompt);
    throw new Error(`"${choice}" is not a valid answer to: ${prompt.promptText}`);
  }
  if (prompt.module) {
    const mod = factionModuleFor(prompt.module);
    if (mod?.answerPrompt?.(state, prompt, choice, p)) return;
    throw new Error(`No handler for prompt "${prompt.kind}".`);
  }
  // Setup sequence choices (setup.ts) and landmark prompts (landmarks.ts).
  if (isSetupPrompt(prompt)) {
    answerSetupPrompt(state, prompt, choice);
    return;
  }
  if (prompt.kind === 'landmarkMousehold') {
    answerLandmarkPrompt(state, prompt, choice);
    return;
  }
  switch (prompt.kind) {
    case 'battleChoice':
      resolveBattleChoice(state, choice);
      break;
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
      if (p.hand.includes(choice) && prompt.data?.automated) {
        // Rootbotics 6.2.3 Automated Outrage: the matching card is discarded
        p.hand.splice(p.hand.indexOf(choice), 1);
        discardCard(state, choice);
        addLog(state, prompt.faction, `Automated Outrage: discarded ${ALL_CARDS[choice]?.name ?? choice}.`);
      } else if (p.hand.includes(choice)) {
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
    // Hirelings (H.1.1 gain, H.1.3 hand-over, hireling action choices, ambush vs a hireling)
    case 'chooseHirelingFromSupply':
    case 'giveExpiredHireling':
    case 'hirelingChoice':
    case 'hirelingAmbush':
      answerHirelingPrompt(state, prompt, choice);
      break;
    // Crafted cards (core)
    case 'betterBurrowBank': {
      applyBetterBurrowBank(state, prompt.faction, choice as FactionId);
      continueBirdsongStart(state, prompt.faction, 'coffinMakers');
      break;
    }
    case 'swapMeetGive':
    case 'favorVagabondItems':
      answerCardPrompt(state, prompt, choice);
      break;
    default:
      break;
  }
}

export function handleEndPhase(state: GameState, faction: FactionId): void {
  const p = state.players[faction]!;

  if (state.turnPhase === 'birdsong') {
    factionModuleFor(faction)?.endBirdsong?.(state, p);
    startTurnPhase(state, 'daylight');
    return;
  }

  if (state.turnPhase === 'daylight') {
    if (factionModuleFor(faction)?.endDaylight?.(state, p)) return;
    startTurnPhase(state, 'evening');
    return;
  }

  if (state.turnPhase === 'evening') {
    const mod = factionModuleFor(faction);
    if (mod?.endEvening) mod.endEvening(state, p);
    else checkHandLimitAndEndTurn(state, faction);
    return;
  }
}

export function executeStandardMove(state: GameState, action: Extract<Action, { type: 'move' }>): void {
  const faction = action.faction;
  const p = state.players[faction]!;
  // 12.2.2 The Burrow (virtual clearing BURROW_ID, not in state.clearings): Duchy-only moves via tunnels.
  if (action.fromClearingId === BURROW_ID || action.toClearingId === BURROW_ID) {
    if (action.count <= 0 || !canMoveBetween(state, faction, action.fromClearingId, action.toClearingId)) {
      throw new Error('Only the Duchy can move into or out of the Burrow, and only via a clearing with a tunnel (12.2.2).');
    }
    const burrowMod = factionModuleFor(faction);
    if (!burrowMod?.payForMove) throw new Error(`${FACTIONS[faction].name} cannot take a generic Move.`);
    if (warriorsAt(state, faction, action.fromClearingId) < action.count) throw new Error('Not enough warriors in the origin to move (4.2).');
    if (burrowMod.payForMove(state, p, action) === 'handled') return;
    moveWarriors(state, faction, action.fromClearingId, action.toClearingId, action.count);
    return;
  }
  const fromC = state.clearings[action.fromClearingId];
  const toC = state.clearings[action.toClearingId];
  if (!fromC || !toC || action.count <= 0) throw new Error('Invalid move parameters.');
  if (!canMoveBetween(state, faction, fromC.id, toC.id, { useFerry: action.useFerry })) {
    throw new Error(`Cannot move from clearing ${fromC.id} to ${toC.id} (check paths and Rule).`);
  }
  const mod = factionModuleFor(faction);
  if (!mod?.payForMove) {
    throw new Error(`${FACTIONS[faction].name} cannot take a generic Move; use the faction's own actions.`);
  }
  // The hook validates timing/budget and pays the cost. 'handled' = it performed the move itself.
  if (mod.payForMove(state, p, action) === 'handled') return;

  const availW = fromC.warriors[faction] ?? 0;
  const moveW = Math.min(availW, action.count);
  const moveWarlord = Boolean(faction === 'hundreds' && action.moveWarlord && fromC.warlord);
  if (moveW <= 0 && !moveWarlord) throw new Error('No warriors in origin clearing to move.');
  moveWarriors(state, faction, fromC.id, toC.id, moveW, { useFerry: action.useFerry, moveWarlord });
}

/**
 * Shared warrior movement: moves pieces, handles the Lake Ferry (M.3.5), logs, and
 * triggers Outrage (8.2.6). Does NOT check legality or pay costs — callers do that.
 * Every faction-specific move (Crusade, Dig, Settle, Retinue, Marshal, ...) should use this.
 */
export function moveWarriors(
  state: GameState,
  faction: FactionId,
  fromId: number,
  toId: number,
  count: number,
  opts: { useFerry?: boolean; moveWarlord?: boolean; silent?: boolean; reason?: string } = {},
): void {
  if (fromId === BURROW_ID || toId === BURROW_ID) {
    moveBurrowWarriors(state, faction, fromId, toId, count, opts); // 12.2.2 The Burrow (Duchy only)
    return;
  }
  const fromC = state.clearings[fromId]!;
  const toC = state.clearings[toId]!;
  const availW = fromC.warriors[faction] ?? 0;
  // Popular Band (H): enemies of the Band move 1 fewer warrior out of its clearing (capped like availability).
  const movable = popularBandMoveLimit(state, faction, fromId, availW);
  const moveW = Math.max(0, Math.min(movable, count));
  fromC.warriors[faction] = availW - moveW;
  toC.warriors[faction] = (toC.warriors[faction] ?? 0) + moveW;
  if (opts.moveWarlord) {
    fromC.warlord = false;
    toC.warlord = true;
  }
  // M.3.5 The Ferry moves with the pieces and the mover draws (a bot scores 1 VP, RB 12.1.1).
  if ((moveW > 0 || opts.moveWarlord) && takeFerry(state, faction, fromC.id, toC.id, opts.useFerry)) {
    // logged by takeFerry
  } else if (!opts.silent) {
    addLog(state, faction, `${opts.reason ? `${opts.reason}: ` : ''}Moved ${moveW}${opts.moveWarlord ? ' + Warlord' : ''} warrior(s) from clearing ${fromC.id} to ${toC.id}.`);
  }
  // Highway Bandits (H): an enemy of the Bandits crossing their path loses 1 warrior.
  applyBanditToll(state, faction, fromId, toId, moveW);
  if ((moveW > 0 || opts.moveWarlord) && toC.tokens.some((t) => t.type === 'sympathy')) {
    triggerOutrage(state, faction, toC.id, 'moved into');
  }
}

export function executeStandardBattle(state: GameState, action: Extract<Action, { type: 'battle' }>): void {
  const faction = action.faction;
  const p = state.players[faction]!;
  if (!canInitiateBattle(state, faction, action.defender, action.clearingId)) {
    throw new Error('Cannot initiate battle against that faction in that clearing.');
  }
  const mod = factionModuleFor(faction);
  if (!mod?.payForBattle) {
    throw new Error(`${FACTIONS[faction].name} cannot take a generic Battle; use the faction's own actions.`);
  }
  mod.payForBattle(state, p, action);
  startBattle(state, action.clearingId, faction, action.defender, {
    loot: action.loot,
    alliedFaction: action.alliedFaction,
  });
}

export function resolveImmediateCraftEffect(state: GameState, faction: FactionId, effectId: string, opts: CraftOptions = {}): void {
  if (effectId === 'favor_fox' || effectId === 'favor_rabbit' || effectId === 'favor_mouse') {
    // Remove all enemy pieces in every clearing of the suit; enemy Vagabonds there choose 3 items to damage.
    resolveFavor(state, faction, effectId.replace('favor_', '') as BaseSuit);
  } else if (effectId === 'frog_envoys') {
    drawCards(state, faction, 2);
    // Flip a Militant enclave to Peaceful (crafter's choice via opts.clearingId; not at a Governing assembly, 17.2.3).
    const eligible = Object.values(state.clearings).filter(
      (c) => c.tokens.some((t) => t.type === 'enclave_militant') && !isGovernorBlocking(state, faction, c.id),
    );
    const c = opts.clearingId !== undefined ? eligible.find((x) => x.id === opts.clearingId) : eligible[0];
    if (opts.clearingId !== undefined && !c) throw new Error('Diaspora Envoys: choose a clearing with a Militant enclave.');
    const mil = c?.tokens.find((t) => t.type === 'enclave_militant');
    if (mil) {
      mil.type = 'enclave_peaceful';
      addLog(state, faction, `Diaspora Envoys: flipped the Militant enclave in clearing ${c!.id} to Peaceful.`);
    }
  }
}

/** Use a crafted persistent card (kept for compatibility; see cardEffects.ts `usePersistentCardAction`). */
export function executePersistentCardAction(
  state: GameState,
  action: Extract<Action, { type: 'usePersistentCard' }>,
): void {
  usePersistentCardAction(state, action);
}

export function waitingForFaction(state: GameState): FactionId | null {
  if (state.phase === 'gameOver') return null;
  if (state.pendingPrompts.length > 0) {
    return state.pendingPrompts[0]!.faction;
  }
  return state.factions[state.activePlayerIndex] ?? null;
}
