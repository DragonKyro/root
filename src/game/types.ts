export type BaseSuit = 'fox' | 'rabbit' | 'mouse';
export type ClearingSuit = 'fox' | 'rabbit' | 'mouse' | 'frog';
export type CardSuit = 'fox' | 'rabbit' | 'mouse' | 'bird' | 'frog';

export type MapId = 'autumn' | 'winter' | 'lake' | 'mountain' | 'marsh' | 'gorge';
export type DeckId = 'standard' | 'exiles';
export type SetupMode = 'standard' | 'adset';

export type FactionId =
  | 'marquise'
  | 'eyrie'
  | 'alliance'
  | 'vagabond'
  | 'lizard'
  | 'riverfolk'
  | 'vagabond2'
  | 'duchy'
  | 'corvid'
  | 'hundreds'
  | 'keepers'
  | 'diaspora'
  | 'council'
  | 'knaves';

export type SeatKind = 'human' | 'ai' | 'bot';
export type BotDifficulty = 'easy' | 'default' | 'challenging' | 'nightmare';

export type TurnPhase = 'birdsong' | 'daylight' | 'evening';

export type ItemType = 'boot' | 'bag' | 'crossbow' | 'hammer' | 'sword' | 'tea' | 'coins' | 'torch' | 'club';

export type CraftableItemType = 'boot' | 'bag' | 'crossbow' | 'hammer' | 'sword' | 'tea' | 'coins';

export type EyrieLeaderId = 'builder' | 'charismatic' | 'commander' | 'despot';
export type DecreeColumn = 'recruit' | 'move' | 'battle' | 'build';

export type VagabondCharacterId =
  | 'thief'
  | 'tinker'
  | 'ranger'
  | 'vagrant'
  | 'arbiter'
  | 'scoundrel'
  | 'adventurer'
  | 'harrier'
  | 'ronin'
  | 'cheat'
  | 'gladiator'
  | 'jailor';

export type KnaveCaptainId = VagabondCharacterId;

export type MinisterId =
  | 'foremole'
  | 'captain'
  | 'marshal'
  | 'brigadier'
  | 'banker'
  | 'mayor'
  | 'duchess'
  | 'baron'
  | 'earl';

export type MinisterRank = 'squire' | 'noble' | 'lord';

export type PlotType = 'bomb' | 'snare' | 'extortion' | 'raid';

export type MoodId =
  | 'bitter'
  | 'grandiose'
  | 'jubilant'
  | 'lavish'
  | 'relentless'
  | 'rowdy'
  | 'stubborn'
  | 'wrathful';

export type RelicType = 'figure' | 'tablet' | 'jewelry';
export type RetinueColumn = 'move' | 'battleDelve' | 'moveRecover';

export type LandmarkId =
  | 'tower'
  | 'ferry'
  | 'lostCity'
  | 'blackMarket'
  | 'legendaryForge'
  | 'elderTreetop'
  | 'foxburrow'
  | 'rabbittown'
  | 'mousehold';

export type HirelingId =
  | 'forestPatrol'
  | 'lastDynasty'
  | 'springUprising'
  | 'theExile'
  | 'riverfolkFlotilla'
  | 'warmSunProphets'
  | 'highwayBandits'
  | 'sunwardExpedition'
  | 'corvidSpies'
  | 'furiousProtector'
  | 'flameBearers'
  | 'vaultKeepers'
  | 'popularBand';

export type BuildingType =
  | 'sawmill'
  | 'workshop'
  | 'recruiter'
  | 'roost'
  | 'base_fox'
  | 'base_rabbit'
  | 'base_mouse'
  | 'garden_fox'
  | 'garden_rabbit'
  | 'garden_mouse'
  | 'citadel'
  | 'market'
  | 'stronghold'
  | 'waystation_figure'
  | 'waystation_tablet'
  | 'waystation_jewelry';

export type TokenType =
  | 'keep'
  | 'wood'
  | 'sympathy'
  | 'tradepost_fox'
  | 'tradepost_rabbit'
  | 'tradepost_mouse'
  | 'tunnel'
  | 'plot'
  | 'mob'
  | 'relic'
  | 'enclave_peaceful'
  | 'enclave_militant'
  | 'assembly_closed'
  | 'assembly_governing'
  | 'acclaim'
  | 'scorched_earth';

export interface RelicToken {
  id: string;
  type: RelicType;
  value: 1 | 2 | 3;
  faceUp: boolean;
}

export interface PlotToken {
  id: string;
  type: PlotType;
  faceUp: boolean;
  craftedThisTurn?: boolean;
}

export interface BuildingInstance {
  id: string;
  owner: FactionId;
  type: BuildingType;
  craftedThisTurn?: boolean;
  waystationBack?: RelicType;
}

export interface TokenInstance {
  id: string;
  owner: FactionId;
  type: TokenType;
  craftedThisTurn?: boolean;
  plotType?: PlotType;
  faceUp?: boolean;
  relic?: RelicToken;
}

export interface ClearingState {
  id: number; // 1..12 (0 = The Burrow)
  name: string;
  x: number;
  y: number;
  priority: number; // 1..12
  printedSuit: BaseSuit | null;
  suitMarker: BaseSuit | null;
  slots: number; // total building slots including ruin slots
  ruinItems: ItemType[]; // if non-empty, a Ruin occupies 1 building slot
  hasRuinSlot: boolean;
  isCorner: boolean;
  oppositeCornerId?: number;
  isEdge: boolean;
  isRiver: boolean;
  isCoastal: boolean;
  flooded?: boolean;
  landmarks: LandmarkId[];
  warriors: Partial<Record<FactionId, number>>;
  warlord?: boolean; // Lord of the Hundreds warlord present
  captains: KnaveCaptainId[]; // Knaves captains present
  buildings: BuildingInstance[];
  tokens: TokenInstance[];
  hirelingWarriors: Partial<Record<HirelingId, number>>;
}

export interface ForestState {
  id: string; // e.g. 'F1'..'F7'
  name: string;
  x: number;
  y: number;
  adjacentClearings: number[];
  adjacentForests: string[];
  relics: RelicToken[];
  captains: KnaveCaptainId[];
  skunks: number;
  prisoners: Partial<Record<FactionId, number>>;
}

export interface CardDef {
  id: string;
  name: string;
  deck: DeckId | 'frog' | 'retainer' | 'vizier' | 'spy';
  suit: CardSuit;
  kind: 'ambush' | 'dominance' | 'item' | 'persistent' | 'immediate' | 'vizier' | 'retainer';
  craftCost: (ClearingSuit | 'any')[];
  craftItem?: CraftableItemType;
  craftVp?: number;
  effectId?: string;
  text: string;
}

export interface QuestDef {
  id: string;
  name: string;
  suit: BaseSuit;
  items: [ItemType, ItemType];
}

export interface VagabondItem {
  id: string;
  type: ItemType;
  exhausted: boolean;
  damaged: boolean;
  origin?: 'S' | 'R' | 'crafted';
}

export type RelationshipLevel = 'hostile' | 0 | 1 | 2 | 3; // 0=Indifferent, 1=+1VP, 2=+2VP, 3=Allied(+2VP)

export interface ActiveHireling {
  id: HirelingId;
  name: string;
  associatedFaction?: FactionId;
  demoted: boolean;
  controller: FactionId | null;
  controlMarkers: number;
  usedDaylightThisTurn?: boolean;
  usedBirdsongThisTurn?: boolean;
}

export interface PlayerState {
  faction: FactionId;
  name: string;
  seatIndex: number;
  seatKind: SeatKind;
  botDifficulty?: BotDifficulty;
  vp: number;
  hand: string[]; // CardDef.id[]
  playArea: string[]; // Persistent crafted CardDef.id[]
  usedPersistentThisTurn: string[];
  craftedItems: CraftableItemType[];
  activatedDominance: CardSuit | null;
  coalitionWith: FactionId | null;
  warriorsInSupply: number;
  homelandClearings: number[];
  setupDone: boolean;

  // Marquise de Cat
  woodInSupply: number;
  sawmillsBuilt: number;
  workshopsBuilt: number;
  recruitersBuilt: number;
  keepClearingId: number | null;
  recruitedThisTurn: boolean;
  actionsRemaining: number;
  marchMovesRemaining: number;

  // Eyrie Dynasties
  eyrieLeader: EyrieLeaderId | null;
  availableLeaders: EyrieLeaderId[];
  decree: Record<DecreeColumn, string[]>; // CardDef.id[]
  decreeResolved: Record<DecreeColumn, string[]>;
  decreeCardsAddedThisTurn: number;
  decreeBirdAddedThisTurn: boolean;
  roostsBuilt: number;

  // Woodland Alliance
  supporters: string[]; // CardDef.id[]
  officers: number;
  sympathyPlaced: number;
  basesBuilt: Record<BaseSuit, boolean>;
  militaryOpsRemaining: number;

  // Vagabond (and Vagabond2)
  vagabondCharacter: VagabondCharacterId | null;
  vagabondClearingOrForest: string; // clearing id as string '1'..'12' or forest id 'F1'..'F7'
  vagabondItems: VagabondItem[];
  relationships: Partial<Record<FactionId, RelationshipLevel>>;
  aidsThisTurn: Partial<Record<FactionId, number>>;
  completedQuests: string[]; // QuestDef.id[]
  slippedThisTurn: boolean;
  specialUsedThisTurn: boolean;

  // Lizard Cult
  acolytes: number;
  outcastSuit: BaseSuit;
  outcastHated: boolean;
  gardensBuilt: Record<BaseSuit, number>;
  revealedCards: string[];
  scoredSuitsThisTurn: BaseSuit[];

  // Riverfolk Company
  funds: FactionId[]; // warrior owners in Funds box
  payments: FactionId[]; // warrior owners in Payments box
  committed: FactionId[]; // warrior owners in Committed box
  tradePostsBuilt: Record<BaseSuit, boolean[]>; // 3 per suit
  tradePostsDestroyed: Record<BaseSuit, boolean[]>; // permanently removed
  serviceCosts: {
    handCard: 1 | 2 | 3 | 4;
    riverboats: 1 | 2 | 3 | 4;
    mercenaries: 1 | 2 | 3 | 4;
  };
  servicesBoughtThisTurn: number;
  hasRiverboatsThisTurn: boolean;
  hasMercenariesThisTurn: boolean;

  // Underground Duchy
  burrowWarriors: number;
  tunnelsInSupply: number;
  citadelsBuilt: number;
  marketsBuilt: number;
  swayedMinisters: MinisterId[];
  usedMinistersThisTurn: MinisterId[];
  crownsRemaining: Record<MinisterRank, number>;
  swayedThisTurn: boolean;

  // Corvid Conspiracy
  plotsInSupply: PlotType[];
  plotsPlacedThisTurn: number;
  corvidRecruitedThisTurn: boolean;
  exertedThisTurn: boolean;

  // Lord of the Hundreds
  mood: MoodId;
  hoardCommand: ItemType[]; // max 4: boot, bag, coins
  hoardProwess: ItemType[]; // max 4: hammer, tea, sword, crossbow, club
  strongholdsBuilt: number;
  mobsInSupply: number;
  commandRemaining: number;
  advanceRemaining: number;
  relentlessBonusStep?: boolean;

  // Keepers in Iron
  waystationsInSupply: { front: RelicType; back: RelicType }[];
  retinue: Record<RetinueColumn, string[]>;
  retinueUsedThisTurn: Record<RetinueColumn, string[]>;
  recoveredRelics: Record<RelicType, RelicToken[]>;
  encampedClearingsThisTurn: number[];
  decampedClearingsThisTurn: number[];

  // Lilypad Diaspora
  enclavesInSupply: number;
  ralliedOrReconciledThisTurn: boolean;
  integratedThisTurn: boolean;
  negotiatedThisTurn: boolean;

  // Twilight Council
  assembliesInSupply: number;
  loyalists: number; // max 4 on player board
  inspiredThisTurn: boolean;
  adjournedThisTurn: boolean;

  // Knaves of the Deepwood
  chosenCaptains: KnaveCaptainId[];
  retiredCaptains: KnaveCaptainId[];
  actingCaptain: KnaveCaptainId | null;
  stashItems: { id: string; type: ItemType; faceUp: boolean }[];
  acclaimInSupply: number;
  filchedThisTurn: boolean;
  captainSpecialUsedThisTurn: boolean;
  protectedAcclaimClearingsThisTurn: number[];
}

export interface BattleContext {
  clearingId: number;
  attacker: FactionId;
  defender: FactionId;
  step: 'ambush' | 'foilAmbush' | 'beforeRoll' | 'roll' | 'afterRoll' | 'done';
  defenderAmbushed?: string; // CardDef.id
  lootingDeclared?: boolean;
  banishMode?: boolean;
  assaultMode?: boolean;
  skirmishMode?: boolean;
  nabMode?: boolean;
  arbiterEnlisted?: boolean;
  rolledHigh?: number;
  rolledLow?: number;
  attackerExtraHits: number;
  defenderExtraHits: number;
  attackerIgnoreHits: number;
  defenderIgnoreHits: number;
  alliedFactionWithVagabond?: FactionId;
  alliedHitsTaken?: number;
  vagabondItemsDamagedInBattle?: number;
}

export type PromptKind =
  | 'setupCorner'
  | 'setupBuildings'
  | 'setupKeepersSecond'
  | 'setupCorvidScatter'
  | 'setupRiverfolk'
  | 'setupVagabondForest'
  | 'setupCouncilSecondary'
  | 'setupKnavesForests'
  | 'adsetChooseFaction'
  | 'adsetKeepCards'
  | 'defenderAmbush'
  | 'attackerFoilAmbush'
  | 'fieldHospitals'
  | 'outragePayCard'
  | 'discardDownToFive'
  | 'vagabondDiscardItems'
  | 'banishDestination'
  | 'takeItEasyRelease'
  | 'chooseHirelingFromSupply'
  | 'giveExpiredHireling';

export interface PendingPrompt {
  id: string;
  kind: PromptKind;
  faction: FactionId;
  promptText: string;
  clearingId?: number;
  count?: number;
  targetFaction?: FactionId;
  options?: { key: string; label: string }[];
}

export interface GameLogEntry {
  id: number;
  turn: number;
  faction: FactionId;
  phase: TurnPhase;
  text: string;
  timestamp?: number;
}

export interface TimelinePoint {
  step: number;
  turn: number;
  activeFaction: FactionId;
  vp: Record<FactionId, number>;
  handSize: Record<FactionId, number>;
  warriorsOnMap: Record<FactionId, number>;
  buildingsOnMap: Record<FactionId, number>;
  clearingsRuled: Record<FactionId, number>;
}

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  mapId: MapId;
  deckId: DeckId;
  setupMode: SetupMode;
  phase: 'setup' | 'playing' | 'gameOver';
  turnNumber: number;
  activePlayerIndex: number;
  turnPhase: TurnPhase;
  subStep: string;
  factions: FactionId[];
  players: Record<FactionId, PlayerState>;
  clearings: Record<number, ClearingState>; // 1..12
  forests: Record<string, ForestState>;
  closedPaths: [number, number][]; // Mountain map closed paths
  usedClosedPathThisTurn: boolean;
  ferryClearingId: number | null; // Lake map ferry clearing
  usedFerryThisTurn: boolean;
  passClearingId: number | null; // Mountain map tower clearing
  lostCityClearingId: number | null;
  blackMarketClearingId: number | null;
  blackMarketCards: string[];
  legendaryForgeClearingId: number | null;
  elderTreetopClearingId: number | null;
  usedLandmarkThisTurn: boolean;
  deck: string[];
  discardPile: string[];
  lostSoulsPile: string[]; // Lizard Cult
  pondPile: string[]; // Lilypad Diaspora Frog discard pile
  availableDominance: string[]; // Dominance cards discarded to map
  questDeck: string[];
  activeQuests: string[]; // 3 face-up QuestDef.id
  itemSupply: Record<CraftableItemType, number>;
  hirelings: ActiveHireling[];
  hirelingThresholdsClaimed: Record<4 | 8 | 12, boolean>;
  adsetPool: {
    faction: FactionId;
    isMilitant: boolean;
    locked?: boolean;
    vagabondCharacter?: VagabondCharacterId;
    knaveCaptains?: KnaveCaptainId[];
  }[];
  pendingPrompts: PendingPrompt[];
  activeBattle: BattleContext | null;
  winner: FactionId | null;
  coWinner: FactionId | null;
  winReason: string | null;
  log: GameLogEntry[];
  timeline: TimelinePoint[];
}

export interface CreateGameOptions {
  seed?: number;
  mapId?: MapId;
  deckId?: DeckId;
  setupMode?: SetupMode;
  useLandmarks?: LandmarkId[];
  useHirelings?: boolean;
  cooperativeBotMode?: boolean;
  seats: {
    faction: FactionId;
    name: string;
    seatKind: SeatKind;
    botDifficulty?: BotDifficulty;
    eyrieLeader?: EyrieLeaderId;
    vagabondCharacter?: VagabondCharacterId;
    knaveCaptains?: KnaveCaptainId[];
  }[];
}

export type Action =
  | { type: 'answerPrompt'; faction: FactionId; choice: string; cards?: string[] }
  | { type: 'endPhase'; faction: FactionId }
  | { type: 'craftCard'; faction: FactionId; cardId: string; pieceIds?: string[]; exportForFund?: boolean; contemptKeepItem?: boolean }
  | { type: 'usePersistentCard'; faction: FactionId; cardId: string; targetFaction?: FactionId; clearingId?: number; toClearingId?: number; suit?: ClearingSuit }
  | { type: 'activateDominance'; faction: FactionId; cardId: string; coalitionTarget?: FactionId }
  | { type: 'takeDominance'; faction: FactionId; dominanceCardId: string; spendCardId: string }
  | { type: 'move'; faction: FactionId; fromClearingId: number; toClearingId: number; count: number; useFerry?: boolean; moveRelicId?: string; moveAlliedFaction?: FactionId; moveAlliedCount?: number; moveWarlord?: boolean; moveSkunks?: number }
  | { type: 'battle'; faction: FactionId; clearingId: number; defender: FactionId; loot?: boolean; alliedFaction?: FactionId }
  // Marquise
  | { type: 'marquiseBuild'; faction: FactionId; clearingId: number; buildingType: 'sawmill' | 'workshop' | 'recruiter' }
  | { type: 'marquiseRecruit'; faction: FactionId }
  | { type: 'marquiseOverwork'; faction: FactionId; clearingId: number; cardId: string }
  | { type: 'marquiseSpendBird'; faction: FactionId; cardId: string }
  // Eyrie
  | { type: 'eyrieAddToDecree'; faction: FactionId; cardId: string; column: DecreeColumn }
  | { type: 'eyrieChooseLeader'; faction: FactionId; leader: EyrieLeaderId }
  | { type: 'eyrieResolveDecree'; faction: FactionId; column: DecreeColumn; cardId: string; clearingId: number; toClearingId?: number; count?: number; defender?: FactionId }
  // Woodland Alliance
  | { type: 'allianceRevolt'; faction: FactionId; clearingId: number; supporterIds: [string, string] }
  | { type: 'allianceSpreadSympathy'; faction: FactionId; clearingId: number; supporterIds: string[] }
  | { type: 'allianceMobilize'; faction: FactionId; cardId: string }
  | { type: 'allianceTrain'; faction: FactionId; cardId: string }
  | { type: 'allianceRecruit'; faction: FactionId; clearingId: number }
  | { type: 'allianceOrganize'; faction: FactionId; clearingId: number }
  // Vagabond
  | { type: 'vagabondSlip'; faction: FactionId; toId: string }
  | { type: 'vagabondMove'; faction: FactionId; toClearingId: number; alliedFaction?: FactionId; alliedCount?: number }
  | { type: 'vagabondExplore'; faction: FactionId }
  | { type: 'vagabondAid'; faction: FactionId; targetFaction: FactionId; cardId: string; exhaustItemId: string; takeItem?: CraftableItemType }
  | { type: 'vagabondQuest'; faction: FactionId; questId: string; itemIds: [string, string]; reward: 'vp' | 'cards' }
  | { type: 'vagabondStrike'; faction: FactionId; targetFaction: FactionId; pieceKind: 'warrior' | 'building' | 'token' }
  | { type: 'vagabondRepair'; faction: FactionId; damagedItemId: string; hammerItemId?: string }
  | { type: 'vagabondSpecial'; faction: FactionId; targetFaction?: FactionId; secondFaction?: FactionId; cardId?: string; clearingId?: number; itemId?: string }
  // Lizard Cult
  | { type: 'lizardConspiracy'; faction: FactionId; kind: 'crusade' | 'convert' | 'sanctify'; clearingId: number; toClearingId?: number; targetFaction?: FactionId; count?: number }
  | { type: 'lizardRitual'; faction: FactionId; kind: 'build' | 'recruit' | 'score' | 'sacrifice'; cardId: string; clearingId?: number }
  // Riverfolk Company
  | { type: 'riverfolkBuyService'; faction: FactionId; service: 'handCard' | 'riverboats' | 'mercenaries'; cardId?: string; itemIds?: string[] }
  | { type: 'riverfolkRecruit'; faction: FactionId; clearingId: number }
  | { type: 'riverfolkDraw'; faction: FactionId }
  | { type: 'riverfolkTradePost'; faction: FactionId; clearingId: number }
  | { type: 'riverfolkSetPrices'; faction: FactionId; handCard: 1 | 2 | 3 | 4; riverboats: 1 | 2 | 3 | 4; mercenaries: 1 | 2 | 3 | 4 }
  // Underground Duchy
  | { type: 'duchyBuild'; faction: FactionId; clearingId: number; buildingType: 'citadel' | 'market'; cardId: string }
  | { type: 'duchyRecruit'; faction: FactionId }
  | { type: 'duchyDig'; faction: FactionId; clearingId: number; cardId: string; count: number; removeTunnelClearingId?: number }
  | { type: 'duchyMinister'; faction: FactionId; ministerId: MinisterId; cardIds?: string[]; clearingId?: number; toClearingId?: number; buildingType?: 'citadel' | 'market'; defender?: FactionId; copiedMinister?: MinisterId }
  | { type: 'duchySway'; faction: FactionId; ministerId: MinisterId; cardIds: string[] }
  // Corvid Conspiracy
  | { type: 'corvidFlipPlot'; faction: FactionId; clearingId: number }
  | { type: 'corvidRecruit'; faction: FactionId; cardId: string; chosenSuit?: BaseSuit }
  | { type: 'corvidPlot'; faction: FactionId; clearingId: number; plotType: PlotType }
  | { type: 'corvidTrick'; faction: FactionId; clearingA: number; clearingB: number }
  | { type: 'corvidExert'; faction: FactionId }
  | { type: 'corvidExposure'; faction: FactionId; clearingId: number; cardId: string; guessedPlot: PlotType }
  // Lord of the Hundreds
  | { type: 'hundredsChooseMood'; faction: FactionId; mood: MoodId }
  | { type: 'hundredsLavish'; faction: FactionId; itemTypes: ItemType[] }
  | { type: 'hundredsBuild'; faction: FactionId; clearingId: number; cardId: string }
  | { type: 'hundredsAdvance'; faction: FactionId; toClearingId?: number; moveCount?: number; defender?: FactionId; loot?: boolean }
  | { type: 'hundredsIncite'; faction: FactionId; clearingId: number; cardId: string }
  // Keepers in Iron
  | { type: 'keepersEncamp'; faction: FactionId; clearingId: number; relicType: RelicType }
  | { type: 'keepersDecamp'; faction: FactionId; clearingId: number }
  | { type: 'keepersRecruit'; faction: FactionId; clearingId: number; cardId: string }
  | { type: 'keepersRetinueAct'; faction: FactionId; column: RetinueColumn; cardId: string; clearingId: number; toClearingId?: number; count?: number; defender?: FactionId; forestId?: string; relicId?: string }
  | { type: 'keepersAddRetinue'; faction: FactionId; cardId: string; column: RetinueColumn }
  | { type: 'keepersShiftRetinue'; faction: FactionId; cardId: string; fromColumn: RetinueColumn; toColumn: RetinueColumn }
  // Lilypad Diaspora
  | { type: 'diasporaRallyOrReconcile'; faction: FactionId; mode: 'rally' | 'reconcile'; clearingIds?: number[] }
  | { type: 'diasporaSettle'; faction: FactionId; clearingId: number; fromClearings: { fromId: number; count: number }[]; followUp: 'enclave' | 'battle' | 'none'; defender?: FactionId }
  | { type: 'diasporaProvoke'; faction: FactionId; clearingId: number }
  | { type: 'diasporaIntegrate'; faction: FactionId; cardId: string; suit: BaseSuit }
  | { type: 'diasporaNegotiate'; faction: FactionId; clearingId: number; cardId?: string }
  // Twilight Council
  | { type: 'councilBirdsongAct'; faction: FactionId; cardId: string; kind: 'move' | 'recruit' | 'battle' | 'assemble'; clearingId: number; toClearingId?: number; count?: number; defender?: FactionId; loyalistsCount?: number }
  | { type: 'councilConvene'; faction: FactionId; cardId: string; kind: 'banish' | 'agitate' | 'empower' | 'skip'; clearingId?: number; defender?: FactionId; empowerChoice?: 'loyalists' | 'vp' }
  | { type: 'councilInspireDraw'; faction: FactionId }
  | { type: 'councilAdjourn'; faction: FactionId; removeClearingIds?: number[] }
  | { type: 'councilEntreat'; faction: FactionId; clearingId: number }
  // Knaves of the Deepwood
  | { type: 'knavesReady'; faction: FactionId; captain: KnaveCaptainId; forestId?: string }
  | { type: 'knavesFilch'; faction: FactionId; mode: 'steal' | 'craft'; targetFaction?: FactionId; itemType?: CraftableItemType; cardId?: string }
  | { type: 'knavesItemAct'; faction: FactionId; itemId: string; kind: 'dash' | 'assault' | 'skirmish' | 'nab' | 'revel' | 'gift' | 'serve'; toClearingOrForest?: string; secondTo?: string; defender?: FactionId; skunksCount?: number }
  | { type: 'knavesProtect'; faction: FactionId; clearingId: number; cardId: string }
  // Map & Landmark & Hireling actions
  | { type: 'removeClosedPath'; faction: FactionId; clearingA: number; clearingB: number; cardId: string }
  | { type: 'useLandmark'; faction: FactionId; landmark: LandmarkId; cardId?: string; swapIndex?: number }
  | { type: 'useHireling'; faction: FactionId; hirelingId: HirelingId; clearingId?: number; toClearingId?: number; targetFaction?: FactionId };
