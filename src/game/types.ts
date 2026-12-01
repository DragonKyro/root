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

/** Law of Rootbotics: a resumable bot turn (steps run in order; pauses while a prompt/battle is pending). */
export interface BotTurnState {
  queue: string[];
  /** Current order card (RB 2.7), if the bot uses one. */
  order: string | null;
  data: Record<string, unknown>;
}

/** Per-bot persistent state (JSON-serialisable). Only set for seatKind === 'bot'. */
export interface BotPlayerState {
  turn?: BotTurnState;
  /** Vagabot quest card (RB 7.3.3). */
  quest?: string | null;
  /** Vagabot items on the Battle Track (RB 7.2.4). */
  trackItemIds?: string[];
  /** Logical Lizards Conspiracy track position 0..4 (RB 8.3.3 / 8.4.2). */
  conspiracyIndex?: number;
  /** Logical Lizards current order (RB 8.4.1). */
  lizardOrder?: CardSuit;
  /** Drillbit Duchy Cost of Errors: one crown per removal event (RB 10.2.1). */
  costOfErrorsStamp?: string;
}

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
  /** H.1.3: gained during the turn now ending (exempt from that turn's control-marker removal). */
  gainedThisTurn?: boolean;
  /** Hireling warriors not on the map (warriors on the map live in ClearingState.hirelingWarriors). */
  warriorsInSupply?: number;
  /** Hireling pawn (Exile, Flotilla, Protector): clearing id, or null while in the supply. */
  pawnClearingId?: number | null;
  /** Hireling buildings on the map (Vaults): one clearing id per building. */
  buildings?: number[];
  buildingsInSupply?: number;
  /** Hireling tokens on the map (Footholds): one clearing id per token. */
  tokens?: number[];
  tokensInSupply?: number;
  /** Highway Bandits: paths (clearing pairs) holding a Bandit warrior. */
  pathPieces?: [number, number][];
  /** Multi-step once-per-Daylight action in progress (The Exile): steps left this Daylight. */
  stepsRemaining?: number;
}

export interface PlayerState {
  faction: FactionId;
  name: string;
  seatIndex: number;
  seatKind: SeatKind;
  botDifficulty?: BotDifficulty;
  /** Clockwork bot state (Law of Rootbotics). */
  bot?: BotPlayerState;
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
  /** Core crafting/card state (all optional; reset at the owner's Birdsong). */
  /** Riverfolk: Trade Posts track spaces filled by crafting this turn, per suit (11.5.3). */
  tradeSpacesUsed?: Partial<Record<BaseSuit, number>>;
  /** Crafted items exhausted this turn (League of Adventurous Mice); refreshed at the owner's Birdsong. */
  craftedItemsExhausted?: number;
  /** Codebreakers: the last hand this player inspected (shown only to this player in the UI). */
  inspectedHand?: { faction: FactionId; cards: string[]; turn: number };
  /** Informants: this Evening's draw is replaced by the ambush card already taken. */
  informantsReplaceDraw?: boolean;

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
  /** 8.4: set once the Alliance spreads sympathy this Birdsong (Revolt comes first). */
  allianceSpreadThisTurn?: boolean;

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
  /** Warriors in the Burrow. The Burrow is the virtual clearing BURROW_ID (= 0, rules.ts); it is NOT in state.clearings. */
  burrowWarriors: number;
  /** Daylight step marker (12.5): later steps lock earlier ones. */
  duchyDaylightStep?: 'assembly' | 'parliament' | 'sway';
  /** Brigadier (or Mayor copying it) took its first move/battle; the second must be the same kind and follow immediately. */
  brigadierPending?: { minister: MinisterId; kind: 'move' | 'battle' } | null;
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
  /** Birdsong step marker (13.4: Craft -> Flip -> Recruit). Later steps lock earlier ones. */
  corvidBirdsongStep?: 'craft' | 'flip' | 'recruit';

  // Lord of the Hundreds
  mood: MoodId;
  hoardCommand: ItemType[]; // max 4: boot, bag, coins
  hoardProwess: ItemType[]; // max 4: hammer, tea, sword, crossbow, club
  strongholdsBuilt: number;
  mobsInSupply: number;
  commandRemaining: number;
  advanceRemaining: number;
  /** 14.7.5 Relentless: an extra warlord move OR battle is available right now (after an Advance that moved and battled). */
  relentlessBonusStep?: boolean;
  /** Daylight step reached (14.5; Grandiose 14.7.2 swaps command/advance). Later steps lock earlier ones. */
  hundredsDaylightStep?: 'craft' | 'command' | 'advance';
  /** 14.4.4 Choose Mood done this Birdsong. */
  moodChosenThisTurn?: boolean;
  /** 14.7.4 Lavish used this turn (once, at the end of Birdsong). */
  lavishUsedThisTurn?: boolean;

  // Keepers in Iron
  waystationsInSupply: { front: RelicType; back: RelicType }[];
  retinue: Record<RetinueColumn, string[]>;
  retinueUsedThisTurn: Record<RetinueColumn, string[]>;
  recoveredRelics: Record<RelicType, RelicToken[]>;
  encampedClearingsThisTurn: number[];
  decampedClearingsThisTurn: number[];
  /** 15.4 Birdsong step reached (Encamp -> Decamp -> Recruit). Later steps lock earlier ones. */
  keepersBirdsongStep?: 'encamp' | 'decamp' | 'recruit';
  /** 15.6.2 Gather Retinue: 'add' (any number of adds) or 'shift' (exactly one shift) chosen this Evening. */
  keepersGatherMode?: 'add' | 'shift';

  // Lilypad Diaspora
  enclavesInSupply: number;
  ralliedOrReconciledThisTurn: boolean;
  integratedThisTurn: boolean;
  negotiatedThisTurn: boolean;
  /**
   * 16.2.3.I The Pond (any player): take the first card of each draw from the top of the Pond.
   * Undefined = default (AI Diaspora: yes; everyone else: no). Set with `diasporaSetPondDraw`.
   */
  drawFromPond?: boolean;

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
  /** Optional free move of the Acting Captain pending after Nab (18.5.1.IV.d) or Thief's Filch (K.1.2). */
  knavesBonusMove?: 'nab' | 'thief' | null;
}

/** Mid-battle decisions (combat.ts); answered through a prompt when a human must choose. */
export type BattleChoiceKind =
  | 'ambush'
  | 'foil'
  | 'bitter'
  | 'arbiterEnlist'
  | 'brutalTactics'
  | 'sappers'
  | 'armorers'
  | 'partisans'
  | 'knavesArbiter'
  | 'knavesJailor'
  | 'extraSplit'
  | 'removePiece'
  | 'allySplit'
  | 'damageItem'
  | 'loot'
  | 'swiftStrike';

/** Hits one side still has to take in the current Deal Hits step (4.3.6 / 4.3.1.II). */
export interface BattleHitAssignment {
  target: FactionId;
  dealer: FactionId;
  hits: number;
  /** The target is the defender (Peacekeepers / Enclave Defense / Banish apply). */
  defenderSide: boolean;
  ambush?: boolean;
  /** Progress: own warriors -> extra defending warriors -> buildings & tokens (Vagabond: ally split -> items). */
  phase?: 'warriors' | 'extra' | 'pieces' | 'items';
  /** Hits already taken in this assignment (Mercenaries odd/even split, 11.2.7.IIIa). */
  taken?: number;
}

export interface BattleContext {
  clearingId: number;
  attacker: FactionId;
  defender: FactionId;
  step: 'ambush' | 'foilAmbush' | 'ambushHits' | 'beforeRoll' | 'roll' | 'afterRoll' | 'count' | 'dealHits' | 'loot' | 'end' | 'done';
  /** Pending decision; the battle is paused until resolveBattleChoice receives one of `options`. */
  awaiting?: { kind: BattleChoiceKind; faction: FactionId; options: string[] };
  /** False during Clockwork bot turns (they run synchronously): human choices then use the default. */
  canPause?: boolean;
  hitQueue?: BattleHitAssignment[];
  /** Optional before/after-roll effects still to offer, as `${BattleChoiceKind}:${FactionId}`. */
  effectQueue?: string[];
  attackerRolledHits?: number;
  defenderRolledHits?: number;
  /** K.12.2 Jailor: the attacker deals this many fewer hits. */
  attackerHitReduction?: number;
  /** A "ignore the first hit you take" effect was already used by that side this battle. */
  attackerFirstHitIgnored?: boolean;
  defenderFirstHitIgnored?: boolean;
  /** Enemy buildings/tokens removed by each side in this battle (7.8.4 Despot). */
  removedByAttacker?: number;
  removedByDefender?: number;
  /** 16.2.5: the Diaspora defended a Peaceful enclave in this battle. */
  peacefulEnclaveDefending?: boolean;
  /** V.5.2: the Arbiter Vagabond enlisted by the defender. */
  arbiterFaction?: FactionId;
  /** 18.2.6 Prisoners taken by the Knaves in this battle. */
  prisonersTaken?: number;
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
  /** Council Banish: the single destination the Council chose for banished warriors (17.6.1.I). */
  banishDestinationId?: number;
  /** V.4.2 Instigate: the Vagrant who forced this battle scores removed buildings/tokens as if he removed them. */
  instigator?: FactionId;
  /** V.9.2 Swift Strike uses this battle, per Ronin. */
  swiftStrikesUsed?: Partial<Record<FactionId, number>>;
  /**
   * Resume a paused compound action after the battle ends (e.g. Keepers Battle-then-Delve,
   * Crusade move-then-battle, Retaliate's next battle). finishBattle calls
   * factionModuleFor(module).afterBattle(state, battle).
   */
  continuation?: { module: FactionId; kind: string; data?: Record<string, unknown> };
  /** 12.2.3 Price of Failure already paid for this battle (one removal event). */
  duchyPriceOfFailurePaid?: boolean;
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
  // Setup & landmarks (setup.ts / landmarks.ts; answered through data.setupStep / kind)
  | 'setupLeader'
  | 'setupOutcast'
  | 'setupCharacter'
  | 'setupCaptains'
  | 'setupPrices'
  | 'setupHomeland'
  | 'setupLandmark'
  | 'landmarkMousehold'
  | 'defenderAmbush'
  | 'attackerFoilAmbush'
  /** Any other mid-battle decision (combat.ts resolveBattleChoice). */
  | 'battleChoice'
  | 'fieldHospitals'
  | 'outragePayCard'
  | 'discardDownToFive'
  | 'vagabondDiscardItems'
  // Core crafted-card prompts
  | 'betterBurrowBank'
  | 'swapMeetGive'
  | 'favorVagabondItems'
  // Base factions (module prompts)
  | 'marquisePlaceWood'
  | 'eyrieDepose'
  | 'eyrieNewRoost'
  | 'allianceDiscardSupporters'
  | 'vagabondRefresh'
  | 'vagabondFullRemovalDamage'
  | 'banishDestination'
  | 'takeItEasyRelease'
  // Riverfolk & Underworld (module prompts)
  | 'duchyPriceOfFailure'
  | 'riverfolkTradeDisruption'
  | 'corvidBombVagabondDamage'
  // Marauder (module prompts)
  | 'hundredsHoardOverflow'
  | 'hundredsRazeItem'
  | 'hundredsMobSpread'
  | 'hundredsAnoint'
  | 'hundredsJubilant'
  | 'keepersDelve'
  | 'keepersPrizedTrophies'
  // Homeland (module prompts)
  | 'diasporaRetaliateDefender'
  | 'councilEntreatChoice'
  | 'knavesRunAway'
  | 'knavesTakeItEasyTie'
  | 'chooseHirelingFromSupply'
  | 'giveExpiredHireling'
  /** Hireling action/ability choice that pauses mid-resolution (data.step says which). */
  | 'hirelingChoice'
  /** Defender may play an ambush card against an attacking hireling (H.3.5 forbids the controller's ambushes). */
  | 'hirelingAmbush';

export interface PendingPrompt {
  id: string;
  kind: PromptKind;
  faction: FactionId;
  promptText: string;
  clearingId?: number;
  count?: number;
  targetFaction?: FactionId;
  options?: { key: string; label: string }[];
  /** Faction module that handles the answer (FactionModule.answerPrompt); absent = core engine. */
  module?: FactionId;
  /** Free-form context for resuming the paused flow (must stay JSON-serialisable). */
  data?: Record<string, unknown>;
  /** Choice AI/bots should pick by default (otherwise the first option). */
  defaultChoice?: string;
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
  /** H.1.1: hireling markers a player took from the score track; they gain that many hirelings at the end of their turn. */
  hirelingGainsPending?: Partial<Record<FactionId, number>>;
  /** End-of-turn hireling steps (H.1.1/H.1.3) in progress for this faction (paused on a prompt). */
  hirelingEndOfTurn?: { faction: FactionId; stage: 'gain' | 'give' };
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
  /** All co-winners (Vagabond coalitions, 9.2.8); `coWinner` is the first of these. */
  coWinners?: FactionId[];
  /**
   * Action types the active player took in the current phase (reset by startTurnPhase), e.g.
   * 'marquiseBuild', 'craftCard', 'card:command_warren'. Used for "at start of"/"at end of"
   * windows (1.4.1) and step order (e.g. Marquise crafts before actions, 6.5).
   */
  phaseActions?: string[];
  /** Coffin Makers: warriors removed since its owner's last Birdsong (counted, not stored). */
  coffinMakersCount?: number;
  log: GameLogEntry[];
  timeline: TimelinePoint[];
  /** Law of Rootbotics "Fully Cooperative Play" (humans vs bots). */
  cooperativeBotMode?: boolean;
  /** Marsh (M.5.1-M.5.2): flooding spaces covered by flood markers (not clearings; absent from `clearings`). */
  floodedClearingIds?: number[];
  /** Setup sequence in progress (phase 'setup'); null once the game has started. */
  setup?: SetupState | null;
  /** Landmark uses this turn, keyed by landmark: `${turnNumber}:${activePlayerIndex}` of the last use. */
  landmarkUses?: Partial<Record<LandmarkId, string>>;
}

/** One step of the setup sequence (Law 5.1 / Appendix A). */
export type SetupTask =
  | { kind: 'faction'; faction: FactionId }
  | { kind: 'landmark'; landmark: LandmarkId; faction: FactionId }
  | { kind: 'adsetChoose'; faction: FactionId }
  | { kind: 'adsetKeep'; faction: FactionId; returned: number };

/** A setup choice waiting for its answer (prompted for humans in interactive setup, else auto-answered). */
export interface SetupRequest {
  faction: FactionId;
  step: string;
  kind: PromptKind;
  text: string;
  options: { key: string; label: string }[];
  defaultChoice: string;
  clearingId?: number;
}

export interface SetupState {
  /** Humans answer setup prompts themselves; otherwise every choice takes its default. */
  interactive: boolean;
  queue: SetupTask[];
  current: SetupTask | null;
  awaiting: SetupRequest | null;
  /** Starting corner clearings already taken (Marquise keep, Eyrie roost, ... 7.3.2). */
  usedCorners: number[];
  /** Per-faction scratch data for multi-step setups (JSON-serialisable). */
  scratch: Partial<Record<FactionId, Record<string, unknown>>>;
  /** Advanced Setup: factions already chosen in the draft (A.8.3). */
  chosen: FactionId[];
}

export interface CreateGameOptions {
  seed?: number;
  mapId?: MapId;
  deckId?: DeckId;
  setupMode?: SetupMode;
  /** A.5.1: the landmark cards chosen for the deal (the deal is random). */
  useLandmarks?: LandmarkId[];
  /** A.5.1: play with one or two landmarks (default: 2 if at least two were chosen). */
  landmarkCount?: 1 | 2;
  useHirelings?: boolean;
  cooperativeBotMode?: boolean;
  /** Human seats answer every setup choice through prompts (phase 'setup'); default: automatic choices. */
  interactiveSetup?: boolean;
  /** 5.1.1 / A.4: determine the seating order and first player randomly (default: seats in the given order). */
  randomSeating?: boolean;
  /** A.8.1: factions in the Advanced Setup draft pool (default: every faction except Vagabond II and the Knaves). */
  adsetFactions?: FactionId[];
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
  /**
   * pieceIds: ids of the crafting pieces (buildings/tokens) to activate (default: engine picks a legal set).
   * fundOwners: Riverfolk — owners of the funds to commit (default: from the front of Funds).
   */
  | { type: 'craftCard'; faction: FactionId; cardId: string; pieceIds?: string[]; exportForFund?: boolean; contemptKeepItem?: boolean; fundOwners?: FactionId[]; clearingId?: number }
  /**
   * Crafted persistent card use. clearingId/toClearingId/count = a move (Cobbler, Eyrie Emigre, League,
   * False Orders, Amphibian Militia) or battle clearing (Command Warren, League); targetFaction = the other
   * player / defender; targetCardId = Saboteurs target card or Informants ambush card; spendCardId = card
   * spent (Propaganda Bureau); itemId = Vagabond/Knaves item exhausted (League of Adventurous Mice).
   */
  | { type: 'usePersistentCard'; faction: FactionId; cardId: string; targetFaction?: FactionId; clearingId?: number; toClearingId?: number; count?: number; suit?: ClearingSuit; targetCardId?: string; spendCardId?: string; itemId?: string }
  | { type: 'activateDominance'; faction: FactionId; cardId: string; coalitionTarget?: FactionId }
  | { type: 'takeDominance'; faction: FactionId; dominanceCardId: string; spendCardId: string }
  | { type: 'move'; faction: FactionId; fromClearingId: number; toClearingId: number; count: number; useFerry?: boolean; moveRelicId?: string; moveAlliedFaction?: FactionId; moveAlliedCount?: number; moveWarlord?: boolean; moveSkunks?: number; /** Riverfolk: owner of the fund to commit (11.5.1) */ fundOwner?: FactionId }
  | { type: 'battle'; faction: FactionId; clearingId: number; defender: FactionId; loot?: boolean; alliedFaction?: FactionId; /** Riverfolk: owner of the fund to commit (11.5.2) */ fundOwner?: FactionId }
  // Marquise
  | { type: 'marquiseBuild'; faction: FactionId; clearingId: number; buildingType: 'sawmill' | 'workshop' | 'recruiter'; /** 6.5.4.II: clearing to take each wood from (one entry per wood); default nearest first. */ woodFrom?: number[] }
  | { type: 'marquiseRecruit'; faction: FactionId; /** 1.5.4: recruiter clearings to place at when warriors run short (one entry per warrior). */ placeAt?: number[] }
  | { type: 'marquiseOverwork'; faction: FactionId; clearingId: number; cardId: string }
  | { type: 'marquiseSpendBird'; faction: FactionId; cardId: string }
  // Eyrie
  | { type: 'eyrieAddToDecree'; faction: FactionId; cardId: string; column: DecreeColumn }
  | { type: 'eyrieChooseLeader'; faction: FactionId; leader: EyrieLeaderId }
  | { type: 'eyrieResolveDecree'; faction: FactionId; column: DecreeColumn; cardId: string; clearingId: number; toClearingId?: number; count?: number; defender?: FactionId; useFerry?: boolean }
  // Woodland Alliance
  | { type: 'allianceRevolt'; faction: FactionId; clearingId: number; supporterIds: [string, string] }
  | { type: 'allianceSpreadSympathy'; faction: FactionId; clearingId: number; supporterIds: string[] }
  | { type: 'allianceMobilize'; faction: FactionId; cardId: string }
  | { type: 'allianceTrain'; faction: FactionId; cardId: string }
  | { type: 'allianceRecruit'; faction: FactionId; clearingId: number }
  | { type: 'allianceOrganize'; faction: FactionId; clearingId: number }
  // Vagabond
  // Vagabond. `coerceCardId` (Jailor Coerce, V.12.2): spend a card matching the clearing instead of exhausting one item.
  | { type: 'vagabondSlip'; faction: FactionId; toId: string }
  | { type: 'vagabondMove'; faction: FactionId; toClearingId: number; alliedFaction?: FactionId; alliedCount?: number; useFerry?: boolean; coerceCardId?: string }
  | { type: 'vagabondExplore'; faction: FactionId; /** 9.7.3: item to take when the ruin holds several. */ itemType?: ItemType; coerceCardId?: string }
  | { type: 'vagabondAid'; faction: FactionId; targetFaction: FactionId; cardId: string; exhaustItemId: string; /** Item to take from their Crafted Items box (default: first). */ takeItem?: CraftableItemType; /** 9.5.4 "may take": take no item. */ declineItem?: boolean; coerceCardId?: string }
  | { type: 'vagabondQuest'; faction: FactionId; questId: string; itemIds: [string, string]; reward: 'vp' | 'cards'; coerceCardId?: string }
  | { type: 'vagabondStrike'; faction: FactionId; targetFaction: FactionId; pieceKind: 'warrior' | 'building' | 'token'; /** Building/token id when not striking a warrior. */ pieceId?: string; coerceCardId?: string }
  | { type: 'vagabondRepair'; faction: FactionId; damagedItemId: string; hammerItemId?: string; coerceCardId?: string }
  | { type: 'vagabondSpecial'; faction: FactionId; targetFaction?: FactionId; secondFaction?: FactionId; cardId?: string; clearingId?: number; itemId?: string; /** Ranger Hideout: damaged items to repair (up to 3). */ itemIds?: string[] }
  // Lizard Cult
  | { type: 'lizardConspiracy'; faction: FactionId; kind: 'crusade' | 'convert' | 'sanctify'; clearingId: number; toClearingId?: number; targetFaction?: FactionId; count?: number; useFerry?: boolean; buildingId?: string }
  | { type: 'lizardRitual'; faction: FactionId; kind: 'build' | 'recruit' | 'score' | 'sacrifice'; cardId: string; clearingId?: number }
  // Riverfolk Company
  | { type: 'riverfolkBuyService'; faction: FactionId; service: 'handCard' | 'riverboats' | 'mercenaries'; cardId?: string; itemIds?: string[] }
  | { type: 'riverfolkRecruit'; faction: FactionId; clearingId: number; fundOwner?: FactionId }
  | { type: 'riverfolkDraw'; faction: FactionId; fundOwner?: FactionId }
  | { type: 'riverfolkTradePost'; faction: FactionId; clearingId: number }
  | { type: 'riverfolkSetPrices'; faction: FactionId; handCard: 1 | 2 | 3 | 4; riverboats: 1 | 2 | 3 | 4; mercenaries: 1 | 2 | 3 | 4 }
  // Underground Duchy
  | { type: 'duchyBuild'; faction: FactionId; clearingId: number; buildingType: 'citadel' | 'market'; cardId: string }
  | { type: 'duchyRecruit'; faction: FactionId }
  | { type: 'duchyDig'; faction: FactionId; clearingId: number; cardId: string; count: number; removeTunnelClearingId?: number }
  | { type: 'duchyMinister'; faction: FactionId; ministerId: MinisterId; cardIds?: string[]; clearingId?: number; toClearingId?: number; buildingType?: 'citadel' | 'market'; defender?: FactionId; copiedMinister?: MinisterId; count?: number; useFerry?: boolean }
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
  /** Advance the Warlord (14.5.3). `relentless`: the 14.7.5 bonus step (move OR battle, costs no Advance). */
  | { type: 'hundredsAdvance'; faction: FactionId; toClearingId?: number; moveCount?: number; defender?: FactionId; loot?: boolean; useFerry?: boolean; relentless?: boolean }
  | { type: 'hundredsIncite'; faction: FactionId; clearingId: number; cardId: string }
  // Keepers in Iron
  /** `backType` picks which two-sided waystation shows `relicType` (15.4.1). */
  | { type: 'keepersEncamp'; faction: FactionId; clearingId: number; relicType: RelicType; backType?: RelicType }
  /** `relicType`: which waystation to decamp when the clearing has several. */
  | { type: 'keepersDecamp'; faction: FactionId; clearingId: number; relicType?: RelicType }
  | { type: 'keepersRecruit'; faction: FactionId; clearingId: number; cardId: string }
  /**
   * Act with Retinue (15.5.2). Move: toClearingId/count/useFerry, `relicIds` = relics carried (max 1 per warrior).
   * Battle then Delve: `defender`; `delve: false` skips the delve; `forestId`/`relicId` choose the relic (omitted = ask/auto).
   * Recover (moveRecover without toClearingId): `relicIds` = relics to take, in order (omitted = auto).
   */
  | { type: 'keepersRetinueAct'; faction: FactionId; column: RetinueColumn; cardId: string; clearingId: number; toClearingId?: number; count?: number; defender?: FactionId; forestId?: string; relicId?: string; relicIds?: string[]; useFerry?: boolean; delve?: boolean }
  | { type: 'keepersAddRetinue'; faction: FactionId; cardId: string; column: RetinueColumn }
  | { type: 'keepersShiftRetinue'; faction: FactionId; cardId: string; fromColumn: RetinueColumn; toColumn: RetinueColumn }
  // Lilypad Diaspora
  | { type: 'diasporaRallyOrReconcile'; faction: FactionId; mode: 'rally' | 'reconcile'; clearingIds?: number[] }
  | { type: 'diasporaSettle'; faction: FactionId; clearingId: number; fromClearings: { fromId: number; count: number; useFerry?: boolean }[]; followUp: 'enclave' | 'battle' | 'none'; defender?: FactionId }
  | { type: 'diasporaProvoke'; faction: FactionId; clearingId: number }
  | { type: 'diasporaIntegrate'; faction: FactionId; cardId: string; suit: BaseSuit }
  | { type: 'diasporaNegotiate'; faction: FactionId; clearingId: number; cardId?: string }
  /** 16.2.3.I Any player: whether the first card of each of your draws comes from the top of the Pond. */
  | { type: 'diasporaSetPondDraw'; faction: FactionId; enabled: boolean }
  // Twilight Council
  | { type: 'councilBirdsongAct'; faction: FactionId; cardId: string; kind: 'move' | 'recruit' | 'battle' | 'assemble'; clearingId: number; toClearingId?: number; count?: number; useFerry?: boolean; defender?: FactionId; loyalistsCount?: number }
  | { type: 'councilConvene'; faction: FactionId; cardId: string; kind: 'banish' | 'agitate' | 'empower' | 'skip'; clearingId?: number; defender?: FactionId; banishDestinationId?: number; empowerChoice?: 'loyalists' | 'vp' }
  | { type: 'councilInspireDraw'; faction: FactionId }
  | { type: 'councilAdjourn'; faction: FactionId; removeClearingIds?: number[] }
  | { type: 'councilEntreat'; faction: FactionId; clearingId: number }
  // Knaves of the Deepwood (locations: clearing id as string '1'..'12' or forest id 'F1'..)
  | { type: 'knavesReady'; faction: FactionId; captain: KnaveCaptainId; forestId?: string }
  | { type: 'knavesMove'; faction: FactionId; to: string; skunks?: number; useFerry?: boolean }
  | { type: 'knavesFilch'; faction: FactionId; mode: 'steal' | 'craft'; targetFaction?: FactionId; itemType?: CraftableItemType; cardId?: string }
  /**
   * Item action (18.5.1.IV). Dash: toClearingOrForest/secondTo/thirdTo (Harrier). Skirmish: toClearingOrForest = destination.
   * Assault (Ronin): optional toClearingOrForest = move before battle. Serve: craftCardIds when acclaim is already there.
   * Cheat: secondItemId = second item flipped. skunksCount = Skunks moving with the Captain.
   */
  | { type: 'knavesItemAct'; faction: FactionId; itemId: string; kind: 'dash' | 'assault' | 'skirmish' | 'nab' | 'revel' | 'gift' | 'serve'; toClearingOrForest?: string; secondTo?: string; thirdTo?: string; defender?: FactionId; skunksCount?: number; useFerry?: boolean; secondItemId?: string; craftCardIds?: string[] }
  | { type: 'knavesProtect'; faction: FactionId; clearingId: number; cardId: string }
  // Map & Landmark & Hireling actions
  | { type: 'removeClosedPath'; faction: FactionId; clearingA: number; clearingB: number; cardId: string }
  | { type: 'useLandmark'; faction: FactionId; landmark: LandmarkId; cardId?: string; swapIndex?: number; defender?: FactionId }
  | {
      /** Take a controlled hireling's action (Appendix H.2); parameters per hireling (see src/game/hirelings.ts). */
      type: 'useHireling';
      faction: FactionId;
      hirelingId: HirelingId;
      clearingId?: number;
      toClearingId?: number;
      targetFaction?: FactionId;
      /** Second faction: battle defender for Warm Sun Prophets' forced battle. */
      defender?: FactionId;
      /** Enemy hireling targeted by a battle or removal. */
      targetHireling?: HirelingId;
      fromClearingId?: number;
      count?: number;
      cardId?: string;
      pieceKind?: 'warrior' | 'building' | 'token';
      /** Rat Smugglers: take a move or a battle. */
      mode?: 'move' | 'battle';
    }
  /** Battle an enemy hireling's pieces with your own faction (paid like the generic Battle; H.3.2). */
  | { type: 'battleHireling'; faction: FactionId; clearingId: number; hirelingId: HirelingId };
