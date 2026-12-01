import type {
  CardDef,
  DecreeColumn,
  EyrieLeaderId,
  FactionId,
  HirelingId,
  ItemType,
  KnaveCaptainId,
  LandmarkId,
  MinisterId,
  MinisterRank,
  MoodId,
  QuestDef,
  VagabondCharacterId,
} from './types';

export interface FactionMeta {
  id: FactionId;
  name: string;
  shortName: string;
  letter: string; // Setup order A..N
  reach: number;
  isMilitant: boolean;
  color: string;
  accent: string;
  expansion: 'base' | 'riverfolk' | 'underworld' | 'marauder' | 'homeland';
  summary: string;
  craftingPieceLabel: string;
}

export const FACTIONS: Record<FactionId, FactionMeta> = {
  marquise: {
    id: 'marquise',
    name: 'Marquise de Cat',
    shortName: 'Marquise',
    letter: 'A',
    reach: 10,
    isMilitant: true,
    color: '#e06d2b',
    accent: '#f7b27d',
    expansion: 'base',
    summary: 'Industrial empire that scores by constructing Sawmills, Workshops, and Recruiters powered by connected wood.',
    craftingPieceLabel: 'Workshops (Daylight)',
  },
  eyrie: {
    id: 'eyrie',
    name: 'Eyrie Dynasties',
    shortName: 'Eyrie',
    letter: 'B',
    reach: 7,
    isMilitant: true,
    color: '#3468b0',
    accent: '#8cb5f2',
    expansion: 'base',
    summary: 'Proud avian aristocracy bound by an ever-growing Decree; scores each Evening from Roosts on the map.',
    craftingPieceLabel: 'Roosts (Daylight)',
  },
  alliance: {
    id: 'alliance',
    name: 'Woodland Alliance',
    shortName: 'Alliance',
    letter: 'C',
    reach: 3,
    isMilitant: false,
    color: '#4e9b47',
    accent: '#9bd894',
    expansion: 'base',
    summary: 'Guerrilla rebels who gather Supporters through Outrage, incite Revolts to place Bases, and Spread Sympathy.',
    craftingPieceLabel: 'Sympathy Tokens (Daylight)',
  },
  vagabond: {
    id: 'vagabond',
    name: 'Vagabond',
    shortName: 'Vagabond',
    letter: 'D',
    reach: 5,
    isMilitant: false,
    color: '#7a7d82',
    accent: '#d0d3d8',
    expansion: 'base',
    summary: 'Lone adventurer who explores Ruins, completes Quests, and Aids or turns Hostile against warring factions.',
    craftingPieceLabel: 'Hammers in Clearing (Daylight)',
  },
  lizard: {
    id: 'lizard',
    name: 'Lizard Cult',
    shortName: 'Lizard Cult',
    letter: 'E',
    reach: 2,
    isMilitant: false,
    color: '#c9b82c',
    accent: '#f2e679',
    expansion: 'riverfolk',
    summary: 'Zealous sect whose Gardens rule clearings automatically and whose Acolytes perform Conspiracies in the Outcast suit.',
    craftingPieceLabel: 'Outcast Gardens (Evening)',
  },
  riverfolk: {
    id: 'riverfolk',
    name: 'Riverfolk Company',
    shortName: 'Riverfolk',
    letter: 'F',
    reach: 5,
    isMilitant: false,
    color: '#3ba69c',
    accent: '#8ce3da',
    expansion: 'riverfolk',
    summary: 'Mercantile otters selling Hand Cards, Riverboats, and Mercenaries for warrior Funds to build Trade Posts and score Dividends.',
    craftingPieceLabel: 'Empty Trade Post Track Spaces (Daylight)',
  },
  vagabond2: {
    id: 'vagabond2',
    name: 'Second Vagabond',
    shortName: 'Vagabond II',
    letter: 'G',
    reach: 2,
    isMilitant: false,
    color: '#575a66',
    accent: '#b4b8c7',
    expansion: 'riverfolk',
    summary: 'A rival lone wanderer competing for Ruins, Quests, and Woodland renown alongside the first Vagabond.',
    craftingPieceLabel: 'Hammers in Clearing (Daylight)',
  },
  duchy: {
    id: 'duchy',
    name: 'Underground Duchy',
    shortName: 'Duchy',
    letter: 'H',
    reach: 8,
    isMilitant: true,
    color: '#b57c50',
    accent: '#e8bc96',
    expansion: 'underworld',
    summary: 'Subterranean empire emerging from the Burrow via Tunnels to build Citadels & Markets and Sway Ministers.',
    craftingPieceLabel: 'Citadels & Markets (Evening)',
  },
  corvid: {
    id: 'corvid',
    name: 'Corvid Conspiracy',
    shortName: 'Corvids',
    letter: 'I',
    reach: 3,
    isMilitant: false,
    color: '#7a49a5',
    accent: '#c59be8',
    expansion: 'underworld',
    summary: 'Nimble operative network hatching hidden Bomb, Snare, Extortion, and Raid Plots while evading Exposure.',
    craftingPieceLabel: 'Plot Tokens (Birdsong)',
  },
  hundreds: {
    id: 'hundreds',
    name: 'Lord of the Hundreds',
    shortName: 'Hundreds',
    letter: 'J',
    reach: 9,
    isMilitant: true,
    color: '#c43535',
    accent: '#f28d8d',
    expansion: 'marauder',
    summary: 'Demagogue Warlord with shifting Moods, a growing Hoard of items, razing Mobs, and Oppress scoring.',
    craftingPieceLabel: 'Strongholds (Daylight)',
  },
  keepers: {
    id: 'keepers',
    name: 'Keepers in Iron',
    shortName: 'Keepers',
    letter: 'K',
    reach: 8,
    isMilitant: true,
    color: '#6e7f91',
    accent: '#b8c7d6',
    expansion: 'marauder',
    summary: 'Order of devout badger knights using a Retinue to Delve ancient Relics from forests and Recover them at Waystations.',
    craftingPieceLabel: 'Waystations (Daylight)',
  },
  diaspora: {
    id: 'diaspora',
    name: 'Lilypad Diaspora',
    shortName: 'Diaspora',
    letter: 'L',
    reach: 7,
    isMilitant: true,
    color: '#5fa343',
    accent: '#b2e39a',
    expansion: 'homeland',
    summary: 'Frog communities balancing Peaceful and Militant Enclaves, introducing Frog cards and The Pond discard pile.',
    craftingPieceLabel: 'Enclaves (Birdsong)',
  },
  council: {
    id: 'council',
    name: 'Twilight Council',
    shortName: 'Council',
    letter: 'M',
    reach: 4,
    isMilitant: false,
    color: '#8c5638',
    accent: '#d9a484',
    expansion: 'homeland',
    summary: 'Nocturnal bat mediators convening Closed and Governing Assemblies, Deploying Loyalists, and acting as Peacekeepers.',
    craftingPieceLabel: 'Assemblies (Evening)',
  },
  knaves: {
    id: 'knaves',
    name: 'Knaves of the Deepwood',
    shortName: 'Knaves',
    letter: 'N',
    reach: 4,
    isMilitant: false,
    color: '#3a7d5c',
    accent: '#8cd4af',
    expansion: 'homeland',
    summary: 'Band of three Captains and Skunk crews who capture enemy warriors as forest Prisoners and spread Acclaim.',
    craftingPieceLabel: 'Acting Captain or Acclaim (Daylight)',
  },
};

// Building tracks & scoring tables per Law of Root and Faction Boards
export const MARQUISE_BUILDING_COST = [0, 1, 2, 3, 3, 4] as const;
export const MARQUISE_SAWMILL_VP = [0, 1, 2, 3, 4, 5] as const;
export const MARQUISE_WORKSHOP_VP = [0, 2, 2, 3, 4, 5] as const;
export const MARQUISE_RECRUITER_VP = [0, 1, 2, 3, 3, 4] as const;

export const EYRIE_ROOST_VP = [0, 0, 1, 2, 3, 4, 4, 5] as const; // index = roostsBuilt (1..7)

export const ALLIANCE_SYMPATHY_COST = [1, 1, 1, 2, 2, 2, 3, 3, 3, 3] as const;
export const ALLIANCE_SYMPATHY_VP = [0, 1, 1, 1, 2, 2, 3, 4, 4, 4] as const;

export const LIZARD_GARDEN_SCORE_VP = [0, 0, 2, 2, 3, 4] as const; // index = gardensBuilt (1..5)

export const HUNDREDS_OPPRESS_VP = [0, 1, 1, 2, 2, 3, 4] as const; // index = min(6, ruledClearingsWithNoEnemies)

export const COUNCIL_OVERSEE_VP = [0, 1, 2, 2, 3, 4, 4] as const; // index = Governing assemblies with enemy buildings/tokens

/**
 * 17.6.2 Inspire: card draw icons showing on the Assemblies track, index = assemblies taken off the
 * track (6 - assembliesInSupply). UNVERIFIED: the faction board is not in docs/; this assumes icons
 * under the 3rd and 5th spaces (like the Marquise recruiter track). Fix here if the board differs.
 */
export const COUNCIL_INSPIRE_DRAW_ICONS = [0, 0, 0, 1, 1, 2, 2] as const;

export const EYRIE_LEADERS: Record<
  EyrieLeaderId,
  { id: EyrieLeaderId; name: string; viziers: [DecreeColumn, DecreeColumn]; description: string }
> = {
  builder: {
    id: 'builder',
    name: 'Builder',
    viziers: ['recruit', 'move'],
    description: 'Loyal Viziers start on Recruit and Move. Ignore Disdain for Trade (score full VP when crafting items).',
  },
  charismatic: {
    id: 'charismatic',
    name: 'Charismatic',
    viziers: ['recruit', 'battle'],
    description: 'Loyal Viziers start on Recruit and Battle. Place 2 warriors instead of 1 on each Recruit action.',
  },
  commander: {
    id: 'commander',
    name: 'Commander',
    viziers: ['move', 'battle'],
    description: 'Loyal Viziers start on Move and Battle. Deal +1 extra hit as attacker in battle.',
  },
  despot: {
    id: 'despot',
    name: 'Despot',
    viziers: ['move', 'build'],
    description: 'Loyal Viziers start on Move and Build. Score +1 extra VP whenever removing at least one enemy building or token in battle.',
  },
};

export const VAGABOND_CHARACTERS: Record<
  VagabondCharacterId,
  { id: VagabondCharacterId; name: string; expansion: string; startingItems: ItemType[]; specialName: string; specialText: string }
> = {
  thief: {
    id: 'thief',
    name: 'Thief',
    expansion: 'Base',
    startingItems: ['boot', 'torch', 'tea', 'sword'],
    specialName: 'Steal',
    specialText: 'Exhaust Torch to take a random card from a player in your clearing.',
  },
  tinker: {
    id: 'tinker',
    name: 'Tinker',
    expansion: 'Base',
    startingItems: ['boot', 'torch', 'bag', 'hammer'],
    specialName: 'Day Labor',
    specialText: 'Exhaust Torch to take a card from the discard pile matching your clearing.',
  },
  ranger: {
    id: 'ranger',
    name: 'Ranger',
    expansion: 'Base',
    startingItems: ['boot', 'torch', 'crossbow', 'sword'],
    specialName: 'Hideout',
    specialText: 'Exhaust Torch to repair up to 3 damaged items, then immediately end Daylight.',
  },
  vagrant: {
    id: 'vagrant',
    name: 'Vagrant',
    expansion: 'Riverfolk',
    startingItems: ['coins', 'torch', 'boot'],
    specialName: 'Instigate',
    specialText: 'Exhaust Torch to force a player in your clearing to battle another player there (you score removed buildings/tokens).',
  },
  arbiter: {
    id: 'arbiter',
    name: 'Arbiter',
    expansion: 'Riverfolk',
    startingItems: ['boot', 'torch', 'sword', 'sword'],
    specialName: 'Protector',
    specialText: 'Defenders in your clearing may enlist you before rolling (+1 VP to you, add your Swords to their max rolled hits).',
  },
  scoundrel: {
    id: 'scoundrel',
    name: 'Scoundrel',
    expansion: 'Riverfolk',
    startingItems: ['boot', 'boot', 'torch', 'crossbow'],
    specialName: 'Scorched Earth',
    specialText: 'Exhaust and place Torch in your clearing to remove all enemy pieces there and permanently block placement/movement into it.',
  },
  adventurer: {
    id: 'adventurer',
    name: 'Adventurer',
    expansion: 'Vagabond Pack',
    startingItems: ['boot', 'torch', 'hammer'],
    specialName: 'Improvise',
    specialText: 'Once per turn when Questing, treat one unexhausted item as any item and damage it.',
  },
  harrier: {
    id: 'harrier',
    name: 'Harrier',
    expansion: 'Vagabond Pack',
    startingItems: ['coins', 'torch', 'sword', 'crossbow'],
    specialName: 'Glide',
    specialText: 'Exhaust Torch to move your pawn to any clearing on the map, ignoring paths and Hostile boot cost.',
  },
  ronin: {
    id: 'ronin',
    name: 'Ronin',
    expansion: 'Vagabond Pack',
    startingItems: ['boot', 'boot', 'torch', 'sword'],
    specialName: 'Swift Strike',
    specialText: 'In battle after rolling, you may exhaust a Sword to deal 1 extra hit.',
  },
  cheat: {
    id: 'cheat',
    name: 'Cheat',
    expansion: 'Homeland',
    startingItems: ['boot', 'tea', 'crossbow', 'torch'],
    specialName: 'Con',
    specialText: 'Once per turn, complete a Quest by exhausting any two items and shuffling the quest back into the quest deck.',
  },
  gladiator: {
    id: 'gladiator',
    name: 'Gladiator',
    expansion: 'Homeland',
    startingItems: ['boot', 'torch', 'hammer'],
    specialName: 'Duel',
    specialText: 'Exhaust and damage any item to remove 1 enemy warrior in your clearing and draw 1 card without going Hostile.',
  },
  jailor: {
    id: 'jailor',
    name: 'Jailor',
    expansion: 'Homeland',
    startingItems: ['boot', 'crossbow', 'torch'],
    specialName: 'Coerce',
    specialText: 'Once per turn, spend a card matching your clearing to treat it as exhausting any item, then lose 1 VP.',
  },
};

export const KNAVE_CAPTAINS: Record<
  KnaveCaptainId,
  { id: KnaveCaptainId; name: string; startingItems: [ItemType, ItemType]; abilityText: string }
> = {
  thief: { id: 'thief', name: 'Thief', startingItems: ['boot', 'bag'], abilityText: 'After you Filch, you may move the Thief.' },
  tinker: { id: 'tinker', name: 'Tinker', startingItems: ['bag', 'hammer'], abilityText: 'After you Serve, draw 1 card.' },
  ranger: { id: 'ranger', name: 'Ranger', startingItems: ['sword', 'crossbow'], abilityText: 'Once per turn, as an action, flip any item down to Assault, Skirmish, or Nab.' },
  vagrant: { id: 'vagrant', name: 'Vagrant', startingItems: ['tea', 'coins'], abilityText: 'Once per turn, as an action, flip any item down to Revel, Gift, or Serve.' },
  arbiter: { id: 'arbiter', name: 'Arbiter', startingItems: ['sword', 'coins'], abilityText: 'In Assault battles, take 1 extra hit to deal 1 extra hit.' },
  scoundrel: { id: 'scoundrel', name: 'Scoundrel', startingItems: ['crossbow', 'tea'], abilityText: 'When you Skirmish, you may move from a clearing instead of a forest (do not ignore 1 hit).' },
  adventurer: { id: 'adventurer', name: 'Adventurer', startingItems: ['hammer', 'coins'], abilityText: 'After you place acclaim at a ruin, draw 1 card.' },
  harrier: { id: 'harrier', name: 'Harrier', startingItems: ['boot', 'crossbow'], abilityText: 'When you Dash, you may move the Harrier up to 3 times instead of 2.' },
  ronin: { id: 'ronin', name: 'Ronin', startingItems: ['boot', 'sword'], abilityText: 'When you Assault, the Ronin may move before the battle.' },
  cheat: { id: 'cheat', name: 'Cheat', startingItems: ['boot', 'tea'], abilityText: 'As an action, flip two items down to take any item action.' },
  gladiator: { id: 'gladiator', name: 'Gladiator', startingItems: ['sword', 'hammer'], abilityText: 'When you Assault, draw 1 card at the start of battle.' },
  jailor: { id: 'jailor', name: 'Jailor', startingItems: ['crossbow', 'bag'], abilityText: 'In Nab battles, deal 1 less hit to ignore 1 rolled hit you take.' },
};

export const DUCHY_MINISTERS: Record<
  MinisterId,
  { id: MinisterId; name: string; rank: MinisterRank; cardsRequired: number; crownVp: number; text: string }
> = {
  foremole: { id: 'foremole', name: 'Foremole', rank: 'squire', cardsRequired: 2, crownVp: 1, text: 'Reveal any card to place a citadel or market in any clearing you rule.' },
  captain: { id: 'captain', name: 'Captain', rank: 'squire', cardsRequired: 2, crownVp: 1, text: 'Initiate a battle.' },
  marshal: { id: 'marshal', name: 'Marshal', rank: 'squire', cardsRequired: 2, crownVp: 1, text: 'Take a move.' },
  brigadier: { id: 'brigadier', name: 'Brigadier', rank: 'noble', cardsRequired: 3, crownVp: 2, text: 'Take up to two moves or initiate up to two battles.' },
  banker: { id: 'banker', name: 'Banker', rank: 'noble', cardsRequired: 3, crownVp: 2, text: 'Spend any number of cards of the same suit to score VP in equal number.' },
  mayor: { id: 'mayor', name: 'Mayor', rank: 'noble', cardsRequired: 3, crownVp: 2, text: 'Take the action of any swayed noble or squire.' },
  duchess: { id: 'duchess', name: 'Duchess of Mud', rank: 'lord', cardsRequired: 4, crownVp: 3, text: 'Score 2 VP if all three tunnels are on the map.' },
  baron: { id: 'baron', name: 'Baron of Dirt', rank: 'lord', cardsRequired: 4, crownVp: 3, text: 'Score 1 VP per market on the map.' },
  earl: { id: 'earl', name: 'Earl of Stone', rank: 'lord', cardsRequired: 4, crownVp: 3, text: 'Score 1 VP per citadel on the map.' },
};

export const HUNDREDS_MOODS: Record<
  MoodId,
  { id: MoodId; name: string; blockedByItem: ItemType | null; text: string }
> = {
  bitter: { id: 'bitter', name: 'Bitter', blockedByItem: 'hammer', text: 'Before rolling in Warlord battle, may remove mobs in/adjacent to Warlord clearing to place equal warriors at Warlord.' },
  grandiose: { id: 'grandiose', name: 'Grandiose', blockedByItem: 'tea', text: 'Perform Advance the Warlord before Command the Hundreds.' },
  jubilant: { id: 'jubilant', name: 'Jubilant', blockedByItem: 'boot', text: 'When you Incite in your Warlord clearing, roll the mob die up to 4 times to spread mobs.' },
  lavish: { id: 'lavish', name: 'Lavish', blockedByItem: null, text: 'At end of Birdsong, may remove items from your Hoard to place 2 warriors per item at your Warlord.' },
  relentless: { id: 'relentless', name: 'Relentless', blockedByItem: 'bag', text: 'When you Advance the Warlord and both move and battle, you may take an extra Warlord move or battle.' },
  rowdy: { id: 'rowdy', name: 'Rowdy', blockedByItem: 'coins', text: 'In Evening, draw +1 card (+2 cards if Warlord clearing has 3+ enemy pieces).' },
  stubborn: { id: 'stubborn', name: 'Stubborn', blockedByItem: 'crossbow', text: 'In battle in your Warlord clearing, ignore the first hit you take.' },
  wrathful: { id: 'wrathful', name: 'Wrathful', blockedByItem: 'sword', text: 'As attacker in battle in your Warlord clearing, deal 1 extra hit.' },
};

export const QUEST_DECK: QuestDef[] = [
  { id: 'q_fox_1', name: 'Expel Bandits', suit: 'fox', items: ['sword', 'sword'] },
  { id: 'q_fox_2', name: 'Fend Off a Bear', suit: 'fox', items: ['torch', 'crossbow'] },
  { id: 'q_fox_3', name: 'Fundraising', suit: 'fox', items: ['tea', 'coins'] },
  { id: 'q_fox_4', name: 'Give a Speech', suit: 'fox', items: ['torch', 'tea'] },
  { id: 'q_fox_5', name: 'Repair a Shed', suit: 'fox', items: ['torch', 'hammer'] },
  { id: 'q_rabbit_1', name: 'Errand', suit: 'rabbit', items: ['tea', 'boot'] },
  { id: 'q_rabbit_2', name: 'Expel Bandits', suit: 'rabbit', items: ['sword', 'sword'] },
  { id: 'q_rabbit_3', name: 'Fend Off a Bear', suit: 'rabbit', items: ['torch', 'crossbow'] },
  { id: 'q_rabbit_4', name: 'Give a Speech', suit: 'rabbit', items: ['torch', 'tea'] },
  { id: 'q_rabbit_5', name: 'Serve in the Soup Kitchens', suit: 'rabbit', items: ['torch', 'bag'] },
  { id: 'q_mouse_1', name: 'Errand', suit: 'mouse', items: ['tea', 'boot'] },
  { id: 'q_mouse_2', name: 'Escort', suit: 'mouse', items: ['boot', 'boot'] },
  { id: 'q_mouse_3', name: 'Expel Bandits', suit: 'mouse', items: ['sword', 'crossbow'] },
  { id: 'q_mouse_4', name: 'Guard Duty', suit: 'mouse', items: ['torch', 'sword'] },
  { id: 'q_mouse_5', name: 'Logistics Help', suit: 'mouse', items: ['boot', 'bag'] },
];

export const SPECIAL_CARDS: Record<string, CardDef> = {
  vizier_1: { id: 'vizier_1', name: 'Loyal Vizier', deck: 'vizier', suit: 'bird', kind: 'vizier', craftCost: [], text: 'Eyrie Loyal Vizier (Bird).' },
  vizier_2: { id: 'vizier_2', name: 'Loyal Vizier', deck: 'vizier', suit: 'bird', kind: 'vizier', craftCost: [], text: 'Eyrie Loyal Vizier (Bird).' },
  retainer_1: { id: 'retainer_1', name: 'Faithful Retainer', deck: 'retainer', suit: 'bird', kind: 'retainer', craftCost: [], text: 'Keepers Faithful Retainer (Bird). Permanently removed when discarded.' },
  retainer_2: { id: 'retainer_2', name: 'Faithful Retainer', deck: 'retainer', suit: 'bird', kind: 'retainer', craftCost: [], text: 'Keepers Faithful Retainer (Bird). Permanently removed when discarded.' },
  retainer_3: { id: 'retainer_3', name: 'Faithful Retainer', deck: 'retainer', suit: 'bird', kind: 'retainer', craftCost: [], text: 'Keepers Faithful Retainer (Bird). Permanently removed when discarded.' },
};

// Complete 54-card Standard Shared Deck
export const STANDARD_DECK_CARDS: CardDef[] = [
  // 5 Ambush cards
  { id: 'std_ambush_bird_1', name: 'Ambush! (Bird)', deck: 'standard', suit: 'bird', kind: 'ambush', craftCost: [], text: 'At start of battle, defender may play to deal 2 immediate hits, unless attacker foils with a matching ambush.' },
  { id: 'std_ambush_bird_2', name: 'Ambush! (Bird)', deck: 'standard', suit: 'bird', kind: 'ambush', craftCost: [], text: 'At start of battle, defender may play to deal 2 immediate hits, unless attacker foils with a matching ambush.' },
  { id: 'std_ambush_fox', name: 'Ambush! (Fox)', deck: 'standard', suit: 'fox', kind: 'ambush', craftCost: [], text: 'At start of battle in a fox clearing, defender may play to deal 2 immediate hits.' },
  { id: 'std_ambush_rabbit', name: 'Ambush! (Rabbit)', deck: 'standard', suit: 'rabbit', kind: 'ambush', craftCost: [], text: 'At start of battle in a rabbit clearing, defender may play to deal 2 immediate hits.' },
  { id: 'std_ambush_mouse', name: 'Ambush! (Mouse)', deck: 'standard', suit: 'mouse', kind: 'ambush', craftCost: [], text: 'At start of battle in a mouse clearing, defender may play to deal 2 immediate hits.' },

  // 4 Dominance cards
  { id: 'std_dom_fox', name: 'Fox Dominance', deck: 'standard', suit: 'fox', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule 3 fox clearings at the start of your Birdsong.' },
  { id: 'std_dom_rabbit', name: 'Rabbit Dominance', deck: 'standard', suit: 'rabbit', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule 3 rabbit clearings at the start of your Birdsong.' },
  { id: 'std_dom_mouse', name: 'Mouse Dominance', deck: 'standard', suit: 'mouse', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule 3 mouse clearings at the start of your Birdsong.' },
  { id: 'std_dom_bird', name: 'Bird Dominance', deck: 'standard', suit: 'bird', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule two clearings in opposite corners at the start of your Birdsong.' },

  // 12 Item Crafting Cards
  { id: 'std_item_bag_bird', name: 'Birdy Bindle', deck: 'standard', suit: 'bird', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'std_item_boot_bird', name: 'Woodland Runners', deck: 'standard', suit: 'bird', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'std_item_sword_bird', name: 'Arms Trader', deck: 'standard', suit: 'bird', kind: 'item', craftCost: ['fox', 'fox'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'std_item_crossbow_bird', name: 'Crossbow (Bird)', deck: 'standard', suit: 'bird', kind: 'item', craftCost: ['fox'], craftItem: 'crossbow', craftVp: 1, text: 'Craft a Crossbow (+1 VP).' },
  { id: 'std_item_hammer_fox', name: 'Anvil', deck: 'standard', suit: 'fox', kind: 'item', craftCost: ['fox'], craftItem: 'hammer', craftVp: 2, text: 'Craft a Hammer (+2 VP).' },
  { id: 'std_item_sword_fox', name: 'Foxfolk Steel', deck: 'standard', suit: 'fox', kind: 'item', craftCost: ['fox', 'fox'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'std_item_tea_fox', name: 'Root Tea (Fox)', deck: 'standard', suit: 'fox', kind: 'item', craftCost: ['mouse'], craftItem: 'tea', craftVp: 2, text: 'Craft a Root Tea (+2 VP).' },
  { id: 'std_item_boot_fox', name: 'Travel Gear (Fox)', deck: 'standard', suit: 'fox', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'std_item_coins_fox', name: 'Protection Racket', deck: 'standard', suit: 'fox', kind: 'item', craftCost: ['rabbit', 'rabbit'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },
  { id: 'std_item_bag_rabbit', name: 'Smuggler\'s Trail', deck: 'standard', suit: 'rabbit', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'std_item_tea_rabbit', name: 'Root Tea (Rabbit)', deck: 'standard', suit: 'rabbit', kind: 'item', craftCost: ['mouse'], craftItem: 'tea', craftVp: 2, text: 'Craft a Root Tea (+2 VP).' },
  { id: 'std_item_boot_rabbit', name: 'A Visit to Friends', deck: 'standard', suit: 'rabbit', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'std_item_coins_rabbit', name: 'Bake Sale', deck: 'standard', suit: 'rabbit', kind: 'item', craftCost: ['rabbit', 'rabbit'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },
  { id: 'std_item_crossbow_mouse', name: 'Crossbow (Mouse)', deck: 'standard', suit: 'mouse', kind: 'item', craftCost: ['fox'], craftItem: 'crossbow', craftVp: 1, text: 'Craft a Crossbow (+1 VP).' },
  { id: 'std_item_sword_mouse', name: 'Sword (Mouse)', deck: 'standard', suit: 'mouse', kind: 'item', craftCost: ['fox', 'fox'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'std_item_tea_mouse', name: 'Root Tea (Mouse)', deck: 'standard', suit: 'mouse', kind: 'item', craftCost: ['mouse'], craftItem: 'tea', craftVp: 2, text: 'Craft a Root Tea (+2 VP).' },
  { id: 'std_item_bag_mouse', name: 'Mouse-in-a-Sack', deck: 'standard', suit: 'mouse', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'std_item_boot_mouse', name: 'Travel Gear (Mouse)', deck: 'standard', suit: 'mouse', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'std_item_coins_mouse', name: 'Investments', deck: 'standard', suit: 'mouse', kind: 'item', craftCost: ['rabbit', 'rabbit'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },
  { id: 'std_item_bag_fox', name: 'Gently Used Knapsack', deck: 'standard', suit: 'fox', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },

  // Favor Cards (3)
  { id: 'std_favor_foxes', name: 'Favor of the Foxes', deck: 'standard', suit: 'fox', kind: 'immediate', craftCost: ['fox', 'fox', 'fox'], effectId: 'favor_fox', text: 'Remove all enemy pieces in all fox clearings, then discard.' },
  { id: 'std_favor_rabbits', name: 'Favor of the Rabbits', deck: 'standard', suit: 'rabbit', kind: 'immediate', craftCost: ['rabbit', 'rabbit', 'rabbit'], effectId: 'favor_rabbit', text: 'Remove all enemy pieces in all rabbit clearings, then discard.' },
  { id: 'std_favor_mice', name: 'Favor of the Mice', deck: 'standard', suit: 'mouse', kind: 'immediate', craftCost: ['mouse', 'mouse', 'mouse'], effectId: 'favor_mouse', text: 'Remove all enemy pieces in all mouse clearings, then discard.' },

  // Persistent Effect Cards (Base Deck: 21 cards)
  { id: 'std_armorers_1', name: 'Armorers', deck: 'standard', suit: 'bird', kind: 'persistent', craftCost: ['fox'], effectId: 'armorers', text: 'In battle, may discard this to ignore all rolled hits taken.' },
  { id: 'std_armorers_2', name: 'Armorers', deck: 'standard', suit: 'fox', kind: 'persistent', craftCost: ['fox'], effectId: 'armorers', text: 'In battle, may discard this to ignore all rolled hits taken.' },
  { id: 'std_sappers_1', name: 'Sappers', deck: 'standard', suit: 'bird', kind: 'persistent', craftCost: ['mouse'], effectId: 'sappers', text: 'In battle as defender, may discard this to deal an extra hit.' },
  { id: 'std_sappers_2', name: 'Sappers', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'sappers', text: 'In battle as defender, may discard this to deal an extra hit.' },
  { id: 'std_brutal_1', name: 'Brutal Tactics', deck: 'standard', suit: 'bird', kind: 'persistent', craftCost: ['fox', 'fox'], effectId: 'brutal_tactics', text: 'In battle as attacker, may deal an extra hit, but defender scores 1 VP.' },
  { id: 'std_brutal_2', name: 'Brutal Tactics', deck: 'standard', suit: 'fox', kind: 'persistent', craftCost: ['fox', 'fox'], effectId: 'brutal_tactics', text: 'In battle as attacker, may deal an extra hit, but defender scores 1 VP.' },
  { id: 'std_royal_claim', name: 'Royal Claim', deck: 'standard', suit: 'bird', kind: 'persistent', craftCost: ['any', 'any', 'any', 'any'], effectId: 'royal_claim', text: 'In Birdsong, may discard this to score 1 VP per clearing you rule.' },
  { id: 'std_stand_deliver_1', name: 'Stand and Deliver!', deck: 'standard', suit: 'fox', kind: 'persistent', craftCost: ['mouse', 'mouse', 'mouse'], effectId: 'stand_deliver', text: 'In Birdsong, may take a random card from another player; that player scores 1 VP.' },
  { id: 'std_stand_deliver_2', name: 'Stand and Deliver!', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['mouse', 'mouse', 'mouse'], effectId: 'stand_deliver', text: 'In Birdsong, may take a random card from another player; that player scores 1 VP.' },
  { id: 'std_tax_collector_1', name: 'Tax Collector', deck: 'standard', suit: 'fox', kind: 'persistent', craftCost: ['fox', 'rabbit', 'mouse'], effectId: 'tax_collector', text: 'Once in Daylight, may remove 1 of your warriors from the map to draw 1 card.' },
  { id: 'std_tax_collector_2', name: 'Tax Collector', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['fox', 'rabbit', 'mouse'], effectId: 'tax_collector', text: 'Once in Daylight, may remove 1 of your warriors from the map to draw 1 card.' },
  { id: 'std_tax_collector_3', name: 'Tax Collector', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['fox', 'rabbit', 'mouse'], effectId: 'tax_collector', text: 'Once in Daylight, may remove 1 of your warriors from the map to draw 1 card.' },
  { id: 'std_command_warren_1', name: 'Command Warren', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'command_warren', text: 'At start of Daylight, may initiate a battle.' },
  { id: 'std_command_warren_2', name: 'Command Warren', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'command_warren', text: 'At start of Daylight, may initiate a battle.' },
  { id: 'std_burrow_bank_1', name: 'Better Burrow Bank', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'better_burrow_bank', text: 'At start of Birdsong, you and another player draw 1 card.' },
  { id: 'std_burrow_bank_2', name: 'Better Burrow Bank', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'better_burrow_bank', text: 'At start of Birdsong, you and another player draw 1 card.' },
  { id: 'std_cobbler_1', name: 'Cobbler', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'cobbler', text: 'At start of Evening, may take a move.' },
  { id: 'std_cobbler_2', name: 'Cobbler', deck: 'standard', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'cobbler', text: 'At start of Evening, may take a move.' },
  { id: 'std_scouting_1', name: 'Scouting Party', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['mouse', 'mouse'], effectId: 'scouting_party', text: 'You are unaffected by Ambush cards.' },
  { id: 'std_scouting_2', name: 'Scouting Party', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['mouse', 'mouse'], effectId: 'scouting_party', text: 'You are unaffected by Ambush cards.' },
  { id: 'std_codebreakers_1', name: 'Codebreakers', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'codebreakers', text: 'Once in Daylight, may inspect another player\'s hand.' },
  { id: 'std_codebreakers_2', name: 'Codebreakers', deck: 'standard', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'codebreakers', text: 'Once in Daylight, may inspect another player\'s hand.' },
];

// Complete 54-card Exiles and Partisans Deck
export const EXILES_DECK_CARDS: CardDef[] = [
  // 5 Ambush
  { id: 'ep_ambush_bird_1', name: 'Ambush! (Bird)', deck: 'exiles', suit: 'bird', kind: 'ambush', craftCost: [], text: 'At start of battle, defender may play to deal 2 immediate hits.' },
  { id: 'ep_ambush_bird_2', name: 'Ambush! (Bird)', deck: 'exiles', suit: 'bird', kind: 'ambush', craftCost: [], text: 'At start of battle, defender may play to deal 2 immediate hits.' },
  { id: 'ep_ambush_fox', name: 'Ambush! (Fox)', deck: 'exiles', suit: 'fox', kind: 'ambush', craftCost: [], text: 'At start of battle in a fox clearing, defender may play to deal 2 immediate hits.' },
  { id: 'ep_ambush_rabbit', name: 'Ambush! (Rabbit)', deck: 'exiles', suit: 'rabbit', kind: 'ambush', craftCost: [], text: 'At start of battle in a rabbit clearing, defender may play to deal 2 immediate hits.' },
  { id: 'ep_ambush_mouse', name: 'Ambush! (Mouse)', deck: 'exiles', suit: 'mouse', kind: 'ambush', craftCost: [], text: 'At start of battle in a mouse clearing, defender may play to deal 2 immediate hits.' },

  // 4 Dominance
  { id: 'ep_dom_fox', name: 'Fox Dominance', deck: 'exiles', suit: 'fox', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule 3 fox clearings at the start of your Birdsong.' },
  { id: 'ep_dom_rabbit', name: 'Rabbit Dominance', deck: 'exiles', suit: 'rabbit', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule 3 rabbit clearings at the start of your Birdsong.' },
  { id: 'ep_dom_mouse', name: 'Mouse Dominance', deck: 'exiles', suit: 'mouse', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule 3 mouse clearings at the start of your Birdsong.' },
  { id: 'ep_dom_bird', name: 'Bird Dominance', deck: 'exiles', suit: 'bird', kind: 'dominance', craftCost: [], text: 'Win immediately if you rule two clearings in opposite corners at the start of your Birdsong.' },

  // 20 Item Cards
  { id: 'ep_item_bag_bird', name: 'Birdy Bindle', deck: 'exiles', suit: 'bird', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'ep_item_boot_bird', name: 'Woodland Runners', deck: 'exiles', suit: 'bird', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'ep_item_sword_bird', name: 'Arms Trader', deck: 'exiles', suit: 'bird', kind: 'item', craftCost: ['fox', 'fox'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'ep_item_crossbow_bird', name: 'Crossbow (Bird)', deck: 'exiles', suit: 'bird', kind: 'item', craftCost: ['fox'], craftItem: 'crossbow', craftVp: 1, text: 'Craft a Crossbow (+1 VP).' },
  { id: 'ep_item_hammer_fox', name: 'Anvil', deck: 'exiles', suit: 'fox', kind: 'item', craftCost: ['fox'], craftItem: 'hammer', craftVp: 2, text: 'Craft a Hammer (+2 VP).' },
  { id: 'ep_item_sword_fox', name: 'Foxfolk Steel', deck: 'exiles', suit: 'fox', kind: 'item', craftCost: ['fox', 'fox'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'ep_item_tea_fox', name: 'Root Tea (Fox)', deck: 'exiles', suit: 'fox', kind: 'item', craftCost: ['mouse'], craftItem: 'tea', craftVp: 2, text: 'Craft a Root Tea (+2 VP).' },
  { id: 'ep_item_boot_fox', name: 'Travel Gear (Fox)', deck: 'exiles', suit: 'fox', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'ep_item_coins_fox', name: 'Protection Racket', deck: 'exiles', suit: 'fox', kind: 'item', craftCost: ['rabbit', 'rabbit'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },
  { id: 'ep_item_bag_fox', name: 'Gently Used Knapsack', deck: 'exiles', suit: 'fox', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'ep_item_bag_rabbit', name: 'Smuggler\'s Trail', deck: 'exiles', suit: 'rabbit', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'ep_item_tea_rabbit', name: 'Root Tea (Rabbit)', deck: 'exiles', suit: 'rabbit', kind: 'item', craftCost: ['mouse'], craftItem: 'tea', craftVp: 2, text: 'Craft a Root Tea (+2 VP).' },
  { id: 'ep_item_boot_rabbit', name: 'A Visit to Friends', deck: 'exiles', suit: 'rabbit', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'ep_item_coins_rabbit', name: 'Bake Sale', deck: 'exiles', suit: 'rabbit', kind: 'item', craftCost: ['rabbit', 'rabbit'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },
  { id: 'ep_item_crossbow_mouse', name: 'Crossbow (Mouse)', deck: 'exiles', suit: 'mouse', kind: 'item', craftCost: ['fox'], craftItem: 'crossbow', craftVp: 1, text: 'Craft a Crossbow (+1 VP).' },
  { id: 'ep_item_sword_mouse', name: 'Sword (Mouse)', deck: 'exiles', suit: 'mouse', kind: 'item', craftCost: ['fox', 'fox'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'ep_item_tea_mouse', name: 'Root Tea (Mouse)', deck: 'exiles', suit: 'mouse', kind: 'item', craftCost: ['mouse'], craftItem: 'tea', craftVp: 2, text: 'Craft a Root Tea (+2 VP).' },
  { id: 'ep_item_bag_mouse', name: 'Mouse-in-a-Sack', deck: 'exiles', suit: 'mouse', kind: 'item', craftCost: ['mouse'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'ep_item_boot_mouse', name: 'Travel Gear (Mouse)', deck: 'exiles', suit: 'mouse', kind: 'item', craftCost: ['rabbit'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'ep_item_coins_mouse', name: 'Investments', deck: 'exiles', suit: 'mouse', kind: 'item', craftCost: ['rabbit', 'rabbit'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },

  // Exiles & Partisans Persistent Effects (25 cards)
  { id: 'ep_saboteurs_1', name: 'Saboteurs', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['any'], effectId: 'saboteurs', text: 'At start of Birdsong, may discard this to discard an enemy crafted card.' },
  { id: 'ep_saboteurs_2', name: 'Saboteurs', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['any'], effectId: 'saboteurs', text: 'At start of Birdsong, may discard this to discard an enemy crafted card.' },
  { id: 'ep_saboteurs_3', name: 'Saboteurs', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['any'], effectId: 'saboteurs', text: 'At start of Birdsong, may discard this to discard an enemy crafted card.' },
  { id: 'ep_soup_kitchens', name: 'Soup Kitchens', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['fox', 'rabbit', 'mouse'], effectId: 'soup_kitchens', text: 'Your tokens now count toward rule, and each of your tokens counts twice.' },
  { id: 'ep_boat_builders', name: 'Boat Builders', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['any', 'any'], effectId: 'boat_builders', text: 'You treat rivers as paths.' },
  { id: 'ep_corvid_planners', name: 'Corvid Planners', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['any', 'any'], effectId: 'corvid_planners', text: 'While moving, you ignore rule.' },
  { id: 'ep_eyrie_emigre', name: 'Eyrie Emigre', deck: 'exiles', suit: 'bird', kind: 'persistent', craftCost: ['fox', 'fox'], effectId: 'eyrie_emigre', text: 'At end of Birdsong, you may take a move, then you must initiate a battle in the destination clearing. If you cannot, discard this card.' },
  { id: 'ep_fox_partisans', name: 'Fox Partisans', deck: 'exiles', suit: 'fox', kind: 'persistent', craftCost: ['fox'], effectId: 'fox_partisans', text: 'In battle in a fox clearing, may deal 1 extra hit and discard all non-fox cards.' },
  { id: 'ep_rabbit_partisans', name: 'Rabbit Partisans', deck: 'exiles', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit'], effectId: 'rabbit_partisans', text: 'In battle in a rabbit clearing, may deal 1 extra hit and discard all non-rabbit cards.' },
  { id: 'ep_mouse_partisans', name: 'Mouse Partisans', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'mouse_partisans', text: 'In battle in a mouse clearing, may deal 1 extra hit and discard all non-mouse cards.' },
  { id: 'ep_tunnels_1', name: 'Tunnels', deck: 'exiles', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit'], effectId: 'tunnels_card', text: 'You treat clearings with any of your crafting pieces as adjacent.' },
  { id: 'ep_tunnels_2', name: 'Tunnels', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'tunnels_card', text: 'You treat clearings with any of your crafting pieces as adjacent.' },
  { id: 'ep_charm_1', name: 'Charm Offensive', deck: 'exiles', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit'], effectId: 'charm_offensive', text: 'At start of Evening, may draw 1 card and choose another player to score 1 VP.' },
  { id: 'ep_charm_2', name: 'Charm Offensive', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'charm_offensive', text: 'At start of Evening, may draw 1 card and choose another player to score 1 VP.' },
  { id: 'ep_league_mice_1', name: 'League of Adventurous Mice', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'league_mice', text: 'Once in Daylight, may exhaust a crafted item to take a move or initiate a battle.' },
  { id: 'ep_league_mice_2', name: 'League of Adventurous Mice', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse'], effectId: 'league_mice', text: 'Once in Daylight, may exhaust a crafted item to take a move or initiate a battle.' },
  { id: 'ep_murine_brokers', name: 'Murine Brokers', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse', 'mouse'], effectId: 'murine_brokers', text: 'Whenever another player crafts an item, draw 1 card.' },
  { id: 'ep_master_engravers', name: 'Master Engravers', deck: 'exiles', suit: 'mouse', kind: 'persistent', craftCost: ['mouse', 'mouse'], effectId: 'master_engravers', text: 'Whenever you craft an item, score 1 extra VP.' },
  { id: 'ep_propaganda_1', name: 'Propaganda Bureau', deck: 'exiles', suit: 'fox', kind: 'persistent', craftCost: ['any', 'any', 'any'], effectId: 'propaganda_bureau', text: 'Once in Daylight, may spend a card to replace an enemy warrior in a matching clearing with your warrior.' },
  { id: 'ep_false_orders_1', name: 'False Orders', deck: 'exiles', suit: 'fox', kind: 'persistent', craftCost: ['fox'], effectId: 'false_orders', text: 'In Birdsong, may discard this to force an enemy to move half their warriors (rounded up) from a clearing.' },
  { id: 'ep_false_orders_2', name: 'False Orders', deck: 'exiles', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit'], effectId: 'false_orders', text: 'In Birdsong, may discard this to force an enemy to move half their warriors (rounded up) from a clearing.' },
  { id: 'ep_informants_1', name: 'Informants', deck: 'exiles', suit: 'fox', kind: 'persistent', craftCost: ['fox', 'fox'], effectId: 'informants', text: 'In Evening, if you would draw cards, may discard this to instead take 1 Ambush card from the discard pile.' },
  { id: 'ep_informants_2', name: 'Informants', deck: 'exiles', suit: 'fox', kind: 'persistent', craftCost: ['fox', 'fox'], effectId: 'informants', text: 'In Evening, if you would draw cards, may discard this to instead take 1 Ambush card from the discard pile.' },
  { id: 'ep_swap_meet_1', name: 'Swap Meet', deck: 'exiles', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit'], effectId: 'swap_meet', text: 'Once in Daylight, may take a random card from another player and give them a card.' },
  { id: 'ep_coffin_makers', name: 'Coffin Makers', deck: 'exiles', suit: 'rabbit', kind: 'persistent', craftCost: ['rabbit', 'rabbit'], effectId: 'coffin_makers', text: 'At start of Birdsong, score 1 VP per 5 warriors removed since your last turn, then return them to supplies.' },
];

// Homeland Expansion 14 Frog Cards
export const FROG_DECK_CARDS: CardDef[] = [
  { id: 'frog_dom', name: 'Frog Dominance', deck: 'frog', suit: 'frog', kind: 'dominance', craftCost: [], text: 'Win at start of Birdsong if you rule at least two enclaves on the river (Enclave Defense active).' },
  { id: 'frog_ambush', name: 'Ambush! (Frog)', deck: 'frog', suit: 'frog', kind: 'ambush', craftCost: [], text: 'At start of battle in a frog clearing, defender may play to deal 2 immediate hits.' },
  { id: 'frog_item_boot', name: 'Lilypad Striders', deck: 'frog', suit: 'frog', kind: 'item', craftCost: ['frog'], craftItem: 'boot', craftVp: 1, text: 'Craft a Boot (+1 VP).' },
  { id: 'frog_item_bag', name: 'Reed Basket', deck: 'frog', suit: 'frog', kind: 'item', craftCost: ['frog'], craftItem: 'bag', craftVp: 1, text: 'Craft a Bag (+1 VP).' },
  { id: 'frog_item_tea', name: 'Pond Brew', deck: 'frog', suit: 'frog', kind: 'item', craftCost: ['frog'], craftItem: 'tea', craftVp: 2, text: 'Craft Root Tea (+2 VP).' },
  { id: 'frog_item_sword', name: 'Marsh Pike', deck: 'frog', suit: 'frog', kind: 'item', craftCost: ['frog', 'frog'], craftItem: 'sword', craftVp: 2, text: 'Craft a Sword (+2 VP).' },
  { id: 'frog_item_coins', name: 'River Toll', deck: 'frog', suit: 'frog', kind: 'item', craftCost: ['frog', 'frog'], craftItem: 'coins', craftVp: 3, text: 'Craft Coins (+3 VP).' },
  { id: 'frog_item_hammer', name: 'Driftwood Mallet', deck: 'frog', suit: 'frog', kind: 'item', craftCost: ['frog'], craftItem: 'hammer', craftVp: 2, text: 'Craft a Hammer (+2 VP).' },
  { id: 'frog_envoy_1', name: 'Diaspora Envoys', deck: 'frog', suit: 'frog', kind: 'immediate', craftCost: ['frog'], effectId: 'frog_envoys', text: 'Draw 2 cards and flip a Militant enclave to Peaceful.' },
  { id: 'frog_envoy_2', name: 'Diaspora Envoys', deck: 'frog', suit: 'frog', kind: 'immediate', craftCost: ['frog'], effectId: 'frog_envoys', text: 'Draw 2 cards and flip a Militant enclave to Peaceful.' },
  { id: 'frog_chorus_1', name: 'Chorus of the Pond', deck: 'frog', suit: 'frog', kind: 'persistent', craftCost: ['frog'], effectId: 'chorus_pond', text: 'Once in Daylight, may draw the top card of the Pond.' },
  { id: 'frog_chorus_2', name: 'Chorus of the Pond', deck: 'frog', suit: 'frog', kind: 'persistent', craftCost: ['frog'], effectId: 'chorus_pond', text: 'Once in Daylight, may draw the top card of the Pond.' },
  { id: 'frog_militia_1', name: 'Amphibian Militia', deck: 'frog', suit: 'frog', kind: 'persistent', craftCost: ['frog', 'frog'], effectId: 'amphibian_militia', text: 'Once in Daylight, may force Diaspora warriors to move from a clearing with an enclave.' },
  { id: 'frog_militia_2', name: 'Amphibian Militia', deck: 'frog', suit: 'frog', kind: 'persistent', craftCost: ['frog', 'frog'], effectId: 'amphibian_militia', text: 'Once in Daylight, may force Diaspora warriors to move from a clearing with an enclave.' },
];

export const ALL_CARDS: Record<string, CardDef> = Object.fromEntries(
  [...STANDARD_DECK_CARDS, ...EXILES_DECK_CARDS, ...FROG_DECK_CARDS, ...Object.values(SPECIAL_CARDS)].map((c) => [c.id, c]),
);

export const ALL_QUESTS: Record<string, QuestDef> = Object.fromEntries(QUEST_DECK.map((q) => [q.id, q]));

export const LANDMARK_DEFS: Record<LandmarkId, { id: LandmarkId; name: string; description: string }> = {
  tower: { id: 'tower', name: 'The Tower (The Pass)', description: 'At the end of your Evening, if you rule the clearing with the Tower, score 1 VP.' },
  ferry: { id: 'ferry', name: 'The Ferry', description: 'Once per turn, when moving from the Ferry clearing, you may move to another coastal/river clearing along with the Ferry and draw 1 card.' },
  lostCity: { id: 'lostCity', name: 'Lost City', description: 'The clearing with the Lost City has all three base suits (Fox, Rabbit, and Mouse).' },
  blackMarket: { id: 'blackMarket', name: 'Black Market', description: 'Once per turn in Daylight, a player with pieces here may swap 1 card from their hand with 1 of the 3 face-down Black Market cards.' },
  legendaryForge: { id: 'legendaryForge', name: 'Legendary Forge', description: 'Whenever a player crafts an item of a type at the Legendary Forge, they score +1 extra VP.' },
  elderTreetop: { id: 'elderTreetop', name: 'Elder Treetop', description: 'Adds 1 extra building slot to its clearing.' },
  foxburrow: { id: 'foxburrow', name: 'Foxburrow', description: 'Adds the Fox suit to its clearing. While moving, treat all Fox clearings as adjacent to Foxburrow.' },
  rabbittown: { id: 'rabbittown', name: 'Rabbittown', description: 'Adds the Rabbit suit to its clearing. Once in Daylight, spend a Rabbit card to place 1 warrior here per other Rabbit clearing with your pieces, then battle here.' },
  mousehold: { id: 'mousehold', name: 'Mousehold', description: 'Adds the Mouse suit to its clearing. In battle, whenever your warriors are removed from another Mouse clearing, you may place them at Mousehold.' },
};

/** Timing of a hireling side's action (H.2.2-H.2.4); 'ability' = passive only. */
export type HirelingTiming = 'birdsong' | 'daylight' | 'ability';

/**
 * Hireling cards (Appendix H). Texts below are the rules this engine implements (src/game/hirelings.ts).
 * Piece counts follow Law C.4.3 / C.12.3; promoted sides own the pieces, demoted sides have none
 * (Marauder guide p.12). Setup lines, when-hired actions and exact action wording are not in the Law
 * PDFs; apart from Spring Uprising's when-hired action and Bluebird Nobles (quoted in the Marauder
 * guide) they are this implementation's reading of the printed cards.
 */
export const HIRELING_DEFS: Record<
  HirelingId,
  {
    id: HirelingId;
    promotedName: string;
    demotedName: string;
    associatedFaction?: FactionId;
    promotedText: string;
    demotedText: string;
    promotedTiming: HirelingTiming;
    demotedTiming: HirelingTiming;
    /** A.6.3 setup line of the promoted side (absent = no setup). */
    setupText?: string;
    /** H.2.1 when-hired action of the promoted side. */
    whenHiredText?: string;
    /** Promoted-side pieces. pawnStrength = warriors the pawn counts as for rolled hits. */
    pieces: { warriors?: number; warriorName?: string; pawn?: string; pawnStrength?: number; buildings?: number; buildingName?: string; tokens?: number; tokenName?: string };
  }
> = {
  forestPatrol: {
    id: 'forestPatrol',
    promotedName: 'Forest Patrol',
    demotedName: 'Feline Physicians',
    associatedFaction: 'marquise',
    promotedText: 'Once in Daylight: Move Patrol warriors from one clearing, then you may battle with the Patrol warriors in their clearing.',
    demotedText: 'Controller: Whenever any number of your warriors are removed in battle, you may spend a card matching their clearing to place them in a clearing you rule.',
    promotedTiming: 'daylight',
    demotedTiming: 'ability',
    setupText: 'Place 1 Patrol warrior in each corner clearing.',
    pieces: { warriors: 12, warriorName: 'Patrol' },
  },
  lastDynasty: {
    id: 'lastDynasty',
    promotedName: 'Last Dynasty',
    demotedName: 'Bluebird Nobles',
    associatedFaction: 'eyrie',
    promotedText: 'Once in Daylight: Place up to 2 Dynasty warriors in a clearing with Dynasty warriors (any clearing if none are on the map), then you may move Dynasty warriors from there and battle with them in their clearing.',
    demotedText: 'Controller: You rule clearings when tied for presence.',
    promotedTiming: 'daylight',
    demotedTiming: 'ability',
    setupText: 'Place 2 Dynasty warriors in a random corner clearing.',
    pieces: { warriors: 5, warriorName: 'Dynasty' },
  },
  springUprising: {
    id: 'springUprising',
    promotedName: 'Spring Uprising',
    demotedName: 'Rabbit Scouts',
    associatedFaction: 'alliance',
    promotedText: 'Start of Birdsong: You may roll the uprising die to place an Uprising warrior in a matching clearing, then remove 1 enemy piece there.',
    demotedText: 'Controller: As defender in battle, deal +1 extra hit when both dice show the same number.',
    promotedTiming: 'birdsong',
    demotedTiming: 'ability',
    whenHiredText: 'If no Uprising warriors are on the map, roll the uprising die and place an Uprising warrior in a matching clearing.',
    pieces: { warriors: 4, warriorName: 'Uprising' },
  },
  theExile: {
    id: 'theExile',
    promotedName: 'The Exile',
    demotedName: 'The Brigand',
    associatedFaction: 'vagabond',
    promotedText: 'Once in Daylight: Exhaust any number of your crafted items. For each, move the Exile to an adjacent clearing (ignoring rule) or remove 1 enemy warrior in its clearing.',
    demotedText: 'Once in Daylight: Exhaust 1 of your crafted items to draw 1 card.',
    promotedTiming: 'daylight',
    demotedTiming: 'daylight',
    setupText: 'Place the Exile in a random clearing with a ruin.',
    pieces: { pawn: 'Exile', pawnStrength: 0 },
  },
  riverfolkFlotilla: {
    id: 'riverfolkFlotilla',
    promotedName: 'Riverfolk Flotilla',
    demotedName: 'Otter Divers',
    associatedFaction: 'riverfolk',
    promotedText: 'Start of Birdsong: You may move the Flotilla along a river to an adjacent clearing, then you may battle with it (it counts as 2 warriors for rolled hits and is never removed).',
    demotedText: 'Controller: You treat rivers as paths.',
    promotedTiming: 'birdsong',
    demotedTiming: 'ability',
    setupText: 'Place the Flotilla in a random river clearing.',
    pieces: { pawn: 'Flotilla', pawnStrength: 2 },
  },
  warmSunProphets: {
    id: 'warmSunProphets',
    promotedName: 'Warm Sun Prophets',
    demotedName: 'Lizard Envoys',
    associatedFaction: 'lizard',
    promotedText: 'Once in Daylight: Place a Prophet warrior in any clearing, then force an enemy player with warriors there to battle another player there (that player scores as normal).',
    demotedText: 'Once in Daylight: Reveal a card to place 1 of your warriors in a matching clearing.',
    promotedTiming: 'daylight',
    demotedTiming: 'daylight',
    pieces: { warriors: 4, warriorName: 'Prophet' },
  },
  highwayBandits: {
    id: 'highwayBandits',
    promotedName: 'Highway Bandits',
    demotedName: 'Bandit Gangs',
    promotedText: 'Once in Daylight: Place a Bandit warrior on a path without one (never a river). Whenever an enemy of the Bandits moves warriors along a path with a Bandit, they remove 1 of those warriors.',
    demotedText: 'Once in Daylight: Move your warriors from a clearing on the map edge, then you may battle with your warriors in a clearing on the map edge.',
    promotedTiming: 'daylight',
    demotedTiming: 'daylight',
    pieces: { warriors: 4, warriorName: 'Bandit' },
  },
  sunwardExpedition: {
    id: 'sunwardExpedition',
    promotedName: 'Sunward Expedition',
    demotedName: 'Mole Artisans',
    associatedFaction: 'duchy',
    promotedText: 'Once in Daylight: Place up to 2 Expedition warriors and a Foothold (if none there) in a clearing with or adjacent to an Expedition piece (any clearing if none are on the map).',
    demotedText: 'Controller: Whenever you craft an item, draw 1 card.',
    promotedTiming: 'daylight',
    demotedTiming: 'ability',
    pieces: { warriors: 8, warriorName: 'Expedition', tokens: 3, tokenName: 'Foothold' },
  },
  corvidSpies: {
    id: 'corvidSpies',
    promotedName: 'Corvid Spies',
    demotedName: 'Raven Sentries',
    associatedFaction: 'corvid',
    promotedText: 'Once in Daylight: Place 1 Spy warrior in any clearing, then you may move 1 Spy warrior to an adjacent clearing (Spies ignore rule when moving).',
    demotedText: 'Controller: Your warriors are Nimble when moving from clearings with 1 warrior.',
    promotedTiming: 'daylight',
    demotedTiming: 'ability',
    pieces: { warriors: 6, warriorName: 'Spy' },
  },
  furiousProtector: {
    id: 'furiousProtector',
    promotedName: 'Furious Protector',
    demotedName: 'Stoic Protector',
    promotedText: "Start of Birdsong: You may move the Protector to any clearing. Enemies cannot battle your faction pieces in the Protector's clearing.",
    demotedText: 'Controller: Ignore the first hit you take when defending in battle.',
    promotedTiming: 'birdsong',
    demotedTiming: 'ability',
    setupText: 'Place the Protector in a random clearing.',
    pieces: { pawn: 'Protector', pawnStrength: 0 },
  },
  flameBearers: {
    id: 'flameBearers',
    promotedName: 'Flame Bearers',
    demotedName: 'Rat Smugglers',
    associatedFaction: 'hundreds',
    promotedText: 'Once in Daylight: Move Bearer warriors from one clearing, then remove 1 enemy building or token in their clearing.',
    demotedText: 'Once in Daylight: Exhaust 1 of your crafted items to take a move or a battle with your faction.',
    promotedTiming: 'daylight',
    demotedTiming: 'daylight',
    setupText: 'Place 2 Bearer warriors in a random non-corner clearing on the map edge.',
    pieces: { warriors: 6, warriorName: 'Bearer' },
  },
  vaultKeepers: {
    id: 'vaultKeepers',
    promotedName: 'Vault Keepers',
    demotedName: 'Badger Bodyguards',
    associatedFaction: 'keepers',
    promotedText: 'Once in Daylight: Place a Vault building (needs an open building slot) and a Keeper warrior in a clearing you rule.',
    demotedText: 'Controller: In battle at a clearing with your building, ignore the first hit you take.',
    promotedTiming: 'daylight',
    demotedTiming: 'ability',
    pieces: { warriors: 6, warriorName: 'Keeper', buildings: 6, buildingName: 'Vault' },
  },
  popularBand: {
    id: 'popularBand',
    promotedName: 'Popular Band',
    demotedName: 'Street Band',
    promotedText: 'Once in Daylight: Place a Band warrior in any clearing. Enemies of the Band moving warriors out of a clearing with Band warriors must move 1 fewer warrior.',
    demotedText: 'Once in Daylight: Give a card from your hand to another player, then draw 1 card.',
    promotedTiming: 'daylight',
    demotedTiming: 'daylight',
    pieces: { warriors: 5, warriorName: 'Band' },
  },
};
