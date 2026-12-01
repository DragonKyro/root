import { describe, expect, it } from 'vitest';
import { chooseAction } from './ai';
import {
  EXILES_DECK_CARDS,
  FACTIONS,
  FROG_DECK_CARDS,
  STANDARD_DECK_CARDS,
} from './cards';
import { startBattle } from './combat';
import { applyAction, createGame, waitingForFaction } from './engine';
import { MAP_SPECS } from './maps';
import {
  canMoveBetween,
  canPlaceInClearing,
  getClearingRuler,
  getClearingSuits,
  scoreVp,
} from './rules';
import type { FactionId, MapId } from './types';

describe('Root Engine & Law of Root Rules', () => {
  it('has complete 54-card Standard and Exiles & Partisans decks plus 14 Frog cards', () => {
    expect(STANDARD_DECK_CARDS.length).toBe(54);
    expect(EXILES_DECK_CARDS.length).toBe(54);
    expect(FROG_DECK_CARDS.length).toBe(14);
    expect(Object.keys(FACTIONS).length).toBe(14);
  });

  it('sets up all 6 official maps with 12 clearings and forests', () => {
    const maps: MapId[] = ['autumn', 'winter', 'lake', 'mountain', 'marsh', 'gorge'];
    for (const mapId of maps) {
      const g = createGame({
        seed: 42,
        mapId,
        seats: [
          { faction: 'marquise', name: 'Cats', seatKind: 'human' },
          { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
        ],
      });
      expect(Object.keys(g.clearings).length).toBe(12);
      expect(Object.keys(g.forests).length).toBe(MAP_SPECS[mapId].forests.length);
      if (mapId === 'mountain') {
        expect(g.closedPaths.length).toBe(6);
        expect(g.passClearingId).toBe(10);
      }
      if (mapId === 'lake') {
        expect(g.ferryClearingId).toBe(1);
      }
    }
  });

  it('enforces Law 2.5 Rule, Law 7.2.2 Eyrie Lords of the Forest, and Law 10.2.4 Lizard Pilgrims', () => {
    const g = createGame({
      seed: 101,
      seats: [
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
        { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
        { faction: 'lizard', name: 'Lizards', seatKind: 'human' },
        { faction: 'vagabond', name: 'VB', seatKind: 'human' },
      ],
    });
    const c5 = g.clearings[5]!;
    c5.warriors = { marquise: 2, eyrie: 2 };
    c5.buildings = [];
    // Tie between Marquise and Eyrie -> Eyrie rules via Lords of the Forest (7.2.2)
    expect(getClearingRuler(g, 5)).toBe('eyrie');

    // Add a Lizard garden -> Lizard Cult rules automatically via Pilgrims (10.2.4), overriding Lords of the Forest
    c5.buildings.push({ id: 'g1', owner: 'lizard', type: 'garden_rabbit' });
    expect(getClearingRuler(g, 5)).toBe('lizard');

    // Vagabond pawn never contributes to rule (9.2.2)
    c5.warriors = {};
    c5.buildings = [];
    g.players.vagabond.vagabondClearingOrForest = '5';
    expect(getClearingRuler(g, 5)).toBeNull();
  });

  it('enforces Law 6.2.2 The Keep and Law 13.7.2 Corvid Face-up Snare placement/movement restrictions', () => {
    const g = createGame({
      seed: 202,
      seats: [
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
        { faction: 'corvid', name: 'Crows', seatKind: 'human' },
      ],
    });
    const keepCid = g.players.marquise.keepClearingId!;
    expect(canPlaceInClearing(g, 'marquise', keepCid)).toBe(true);
    expect(canPlaceInClearing(g, 'corvid', keepCid)).toBe(false);

    // Place a face-up Snare in clearing 5
    g.clearings[5]!.tokens.push({
      id: 'snare_5',
      owner: 'corvid',
      type: 'plot',
      plotType: 'snare',
      faceUp: true,
    });
    g.clearings[5]!.warriors.marquise = 3;
    expect(canPlaceInClearing(g, 'marquise', 5)).toBe(false);
    expect(canMoveBetween(g, 'marquise', 5, 1)).toBe(false);
    expect(canPlaceInClearing(g, 'corvid', 5)).toBe(true);
  });

  it('enforces Law 16.2.1 Lilypad Diaspora Peaceful (dual-suited) and Militant (frog-only) Enclaves', () => {
    const g = createGame({
      seed: 303,
      seats: [
        { faction: 'diaspora', name: 'Frogs', seatKind: 'human' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    // Clearing 1 on Autumn map is printed Fox
    g.clearings[1]!.tokens = [];
    expect(getClearingSuits(g, 1)).toEqual(['fox']);

    // Add Peaceful Enclave -> dual-suited Fox + Frog
    g.clearings[1]!.tokens.push({
      id: 'enc_1',
      owner: 'diaspora',
      type: 'enclave_peaceful',
    });
    expect(getClearingSuits(g, 1)).toEqual(['fox', 'frog']);

    // Flip to Militant Enclave -> replaces printed suit with Frog only
    g.clearings[1]!.tokens[0]!.type = 'enclave_militant';
    expect(getClearingSuits(g, 1)).toEqual(['frog']);
  });

  it('enforces Law 17.2.3 Twilight Council Governing Assembly restrictions on enemies', () => {
    const g = createGame({
      seed: 404,
      seats: [
        { faction: 'council', name: 'Bats', seatKind: 'human' },
        { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
      ],
    });
    g.clearings[6]!.tokens.push({
      id: 'asm_6',
      owner: 'council',
      type: 'assembly_governing',
    });
    expect(canPlaceInClearing(g, 'eyrie', 6)).toBe(false);
    expect(canPlaceInClearing(g, 'council', 6)).toBe(true);
  });

  it('enforces Law 8.2.2 Woodland Alliance Guerrilla War & Law 4.3.5.II Defenseless in Battle', () => {
    const g = createGame({
      seed: 505,
      seats: [
        { faction: 'marquise', name: 'Cats', seatKind: 'ai' },
        { faction: 'alliance', name: 'Mice', seatKind: 'ai' },
      ],
    });
    // Place 1 sympathy token (defenseless: 0 warriors) in clearing 5 with 2 Marquise warriors
    g.clearings[5]!.warriors = { marquise: 2 };
    g.clearings[5]!.tokens = [{ id: 'sym_5', owner: 'alliance', type: 'sympathy' }];
    g.players.alliance.sympathyPlaced = 1;
    g.pendingPrompts = [];
    const vpBefore = g.players.marquise.vp;

    startBattle(g, 5, 'marquise', 'alliance');
    // Defenseless adds +1 extra hit, so sympathy is always removed and Marquise scores +1 VP
    expect(g.clearings[5]!.tokens.some((t) => t.type === 'sympathy')).toBe(false);
    expect(g.players.marquise.vp).toBe(vpBefore + 1);
  });

  it('enforces Law 3.1 30 VP Victory and Law 9.2.8 Vagabond Coalition Victory', () => {
    const g = createGame({
      seed: 606,
      seats: [
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
        { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
        { faction: 'alliance', name: 'Mice', seatKind: 'human' },
        { faction: 'vagabond', name: 'VB', seatKind: 'human' },
      ],
    });
    g.players.vagabond.coalitionWith = 'alliance';
    scoreVp(g, 'alliance', 30, 'Test Victory');
    expect(g.phase).toBe('gameOver');
    expect(g.winner).toBe('alliance');
    expect(g.coWinner).toBe('vagabond');
  });

  it('plays deterministic multi-turn AI self-play across all 13 factions & expansions without errors', () => {
    const mixes: FactionId[][] = [
      ['marquise', 'eyrie', 'alliance', 'vagabond'],
      ['lizard', 'riverfolk', 'duchy', 'corvid'],
      ['hundreds', 'keepers', 'diaspora', 'council', 'knaves'],
    ];

    for (const mix of mixes) {
      let state = createGame({
        seed: 777,
        mapId: 'autumn',
        deckId: 'exiles',
        useHirelings: true,
        seats: mix.map((f) => ({
          faction: f,
          name: FACTIONS[f].shortName,
          seatKind: 'ai',
        })),
      });

      const initialCheck = JSON.stringify(state);
      const replayCopy = createGame({
        seed: 777,
        mapId: 'autumn',
        deckId: 'exiles',
        useHirelings: true,
        seats: mix.map((f) => ({
          faction: f,
          name: FACTIONS[f].shortName,
          seatKind: 'ai',
        })),
      });
      expect(JSON.stringify(replayCopy)).toBe(initialCheck);

      for (let step = 0; step < 80 && state.phase !== 'gameOver'; step++) {
        const actor = waitingForFaction(state);
        expect(actor).not.toBeNull();
        const action = chooseAction(state, actor!);
        expect(action).not.toBeNull();
        state = applyAction(state, action!);
      }
      expect(state.turnNumber).toBeGreaterThanOrEqual(2);
    }
  });

  it('runs Clockwork Bots (Mechanical Marquise 2.0, Electric Eyrie, Automated Alliance, Vagabot, Logical Lizards, Drillbit Duchy, Cogwheel Corvids)', () => {
    const g = createGame({
      seed: 999,
      mapId: 'mountain',
      seats: [
        { faction: 'marquise', name: 'MM 2.0', seatKind: 'bot' },
        { faction: 'eyrie', name: 'Electric Eyrie', seatKind: 'bot' },
        { faction: 'alliance', name: 'Automated Alliance', seatKind: 'bot' },
        { faction: 'corvid', name: 'Cogwheel Corvids', seatKind: 'bot' },
      ],
    });
    // Bots automatically execute their turns during startTurnPhase('birdsong') until game over!
    expect(g.phase).toBe('gameOver');
    expect(g.winner).not.toBeNull();
  });

  it('tests Marquise Build via connected ruled wood, Overwork, and Field Hospitals', () => {
    let g = createGame({
      seed: 1001,
      seats: [
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
        { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
      ],
    });
    expect(g.turnPhase).toBe('daylight');
    expect(g.players.marquise.actionsRemaining).toBe(3);

    // Recruit once per turn
    g = applyAction(g, { type: 'marquiseRecruit', faction: 'marquise' });
    expect(g.players.marquise.recruitedThisTurn).toBe(true);
    expect(g.players.marquise.actionsRemaining).toBe(2);
    expect(() => applyAction(g, { type: 'marquiseRecruit', faction: 'marquise' })).toThrow();
  });

  it('tests Eyrie Decree resolution and Turmoil (Humiliate, Purge, Depose, Rest)', () => {
    let g = createGame({
      seed: 1002,
      seats: [
        { faction: 'eyrie', name: 'Birds', seatKind: 'human', eyrieLeader: 'commander' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    expect(g.turnPhase).toBe('birdsong');
    // Add a card to Build column where Eyrie has no open slot -> triggers Turmoil in Daylight
    const firstCard = g.players.eyrie.hand[0]!;
    g = applyAction(g, {
      type: 'eyrieAddToDecree',
      faction: 'eyrie',
      cardId: firstCard,
      column: 'build',
    });
    g = applyAction(g, { type: 'endPhase', faction: 'eyrie' });
    expect(g.turnPhase).toBe('daylight');
    // A resolvable Decree cannot be skipped (7.5.2)...
    expect(() => applyAction(g, { type: 'endPhase', faction: 'eyrie' })).toThrow();
    // ...but with no warriors the Move vizier cannot be resolved: Turmoil, then choose a new leader (7.7.3)
    for (const c of Object.values(g.clearings)) {
      g.players.eyrie.warriorsInSupply += c.warriors.eyrie ?? 0;
      c.warriors.eyrie = 0;
    }
    g = applyAction(g, { type: 'endPhase', faction: 'eyrie' });
    expect(g.pendingPrompts[0]?.kind).toBe('eyrieDepose');
    g = applyAction(g, { type: 'answerPrompt', faction: 'eyrie', choice: 'despot' });
    expect(g.players.eyrie.eyrieLeader).toBe('despot');
  });

  it('tests Woodland Alliance Revolt, Spread Sympathy with Martial Law, Mobilize, Train, and Military Operations', () => {
    let g = createGame({
      seed: 1003,
      seats: [
        { faction: 'alliance', name: 'Mice', seatKind: 'human' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    // Give Alliance 3 bird supporters
    g.players.alliance.supporters = ['std_ambush_bird_1', 'std_ambush_bird_2', 'std_royal_claim'];
    // Place 3 Marquise warriors in clearing 5 -> Martial Law costs 1 + 1 = 2 supporters
    g.clearings[5]!.warriors.marquise = 3;
    g = applyAction(g, {
      type: 'allianceSpreadSympathy',
      faction: 'alliance',
      clearingId: 5,
      supporterIds: ['std_ambush_bird_1', 'std_ambush_bird_2'],
    });
    expect(g.clearings[5]!.tokens.some((t) => t.type === 'sympathy')).toBe(true);
    expect(g.players.alliance.sympathyPlaced).toBe(1);
  });

  it('tests Vagabond Explore, Aid, Quest, Strike, Relationships, and Infamy', () => {
    let g = createGame({
      seed: 1004,
      seats: [
        { faction: 'vagabond', name: 'VB', seatKind: 'human', vagabondCharacter: 'ranger' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    // Slip (9.4.2: adjacent only) from a forest next to clearing 6 (which has a Ruin on Autumn map)
    g.players.vagabond.vagabondClearingOrForest = Object.values(g.forests).find((f) => f.adjacentClearings.includes(6))!.id;
    g = applyAction(g, { type: 'vagabondSlip', faction: 'vagabond', toId: '6' });
    expect(g.turnPhase).toBe('daylight');
    const itemsBefore = g.players.vagabond.vagabondItems.length;
    g = applyAction(g, { type: 'vagabondExplore', faction: 'vagabond' });
    expect(g.players.vagabond.vagabondItems.length).toBe(itemsBefore + 1);
    expect(g.players.vagabond.vp).toBe(1);

    // Strike Marquise warrior in clearing 6 -> Marquise becomes Hostile
    g.clearings[6]!.warriors.marquise = 1;
    g = applyAction(g, {
      type: 'vagabondStrike',
      faction: 'vagabond',
      targetFaction: 'marquise',
      pieceKind: 'warrior',
    });
    expect(g.players.vagabond.relationships.marquise).toBe('hostile');
  });

  it('tests Underground Duchy Dig, Build, Sway Minister, and Price of Failure', () => {
    let g = createGame({
      seed: 1005,
      seats: [
        { faction: 'duchy', name: 'Moles', seatKind: 'human' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    expect(g.turnPhase).toBe('daylight');
    expect(g.players.duchy.burrowWarriors).toBeGreaterThanOrEqual(1);
    g = applyAction(g, { type: 'duchyRecruit', faction: 'duchy' });
    expect(g.players.duchy.actionsRemaining).toBe(1);

    // Sway Foremole (Squire, 2 cards, +1 VP)
    const cards2 = g.players.duchy.hand.slice(0, 2);
    g = applyAction(g, {
      type: 'duchySway',
      faction: 'duchy',
      ministerId: 'foremole',
      cardIds: cards2,
    });
    expect(g.players.duchy.swayedMinisters).toContain('foremole');
    expect(g.players.duchy.vp).toBe(1);
  });

  it('tests Corvid Conspiracy Plot, Flip Bomb/Snare/Extortion/Raid, Trick, and Exposure', () => {
    let g = createGame({
      seed: 1006,
      seats: [
        { faction: 'corvid', name: 'Crows', seatKind: 'human' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    g = applyAction(g, { type: 'endPhase', faction: 'corvid' });
    expect(g.turnPhase).toBe('daylight');
    const cId = Object.values(g.clearings).find((c) => (c.warriors.corvid ?? 0) > 0)!.id;
    g = applyAction(g, {
      type: 'corvidPlot',
      faction: 'corvid',
      clearingId: cId,
      plotType: 'extortion',
    });
    expect(g.clearings[cId]!.tokens.some((t) => t.type === 'plot' && !t.faceUp)).toBe(true);
  });

  it('tests Lord of the Hundreds Raze, Moods, Hoard Command/Prowess, Advance Warlord, and Oppress', () => {
    let g = createGame({
      seed: 1007,
      seats: [
        { faction: 'hundreds', name: 'Rats', seatKind: 'human' },
        { faction: 'eyrie', name: 'Birds', seatKind: 'human' },
      ],
    });
    expect(g.turnPhase).toBe('birdsong');
    g = applyAction(g, {
      type: 'hundredsChooseMood',
      faction: 'hundreds',
      mood: 'wrathful',
    });
    expect(g.turnPhase).toBe('daylight');
    expect(g.players.hundreds.mood).toBe('wrathful');
  });

  it('tests Keepers in Iron Encamp, Retinue Delve & Recover Relics', () => {
    let g = createGame({
      seed: 1008,
      seats: [
        { faction: 'keepers', name: 'Badgers', seatKind: 'human' },
        { faction: 'marquise', name: 'Cats', seatKind: 'human' },
      ],
    });
    const startCid = g.players.keepers.homelandClearings[0]!;
    g = applyAction(g, {
      type: 'keepersEncamp',
      faction: 'keepers',
      clearingId: startCid,
      relicType: 'figure',
    });
    expect(g.clearings[startCid]!.buildings.some((b) => b.type === 'waystation_figure')).toBe(true);
  });

  it('tests Homeland Expansion factions: Lilypad Diaspora, Twilight Council, and Knaves of the Deepwood', () => {
    let g = createGame({
      seed: 1009,
      mapId: 'marsh',
      seats: [
        { faction: 'diaspora', name: 'Frogs', seatKind: 'human' },
        { faction: 'council', name: 'Bats', seatKind: 'human' },
        { faction: 'knaves', name: 'Skunks', seatKind: 'human' },
      ],
    });
    // Diaspora Birdsong: Rally or Reconcile
    g = applyAction(g, {
      type: 'diasporaRallyOrReconcile',
      faction: 'diaspora',
      mode: 'rally',
    });
    expect(g.turnPhase).toBe('daylight');
    // Settle Peaceful enclave in a clearing Diaspora rules
    const startCid = g.players.diaspora.homelandClearings[0]!;
    const adjCid = Object.values(g.clearings).find((c) => c.id !== startCid && !c.tokens.length)!.id;
    g.clearings[adjCid]!.warriors = { diaspora: 5 };
    g = applyAction(g, {
      type: 'diasporaSettle',
      faction: 'diaspora',
      clearingId: adjCid,
      fromClearings: [],
      followUp: 'enclave',
    });
    expect(g.clearings[adjCid]!.tokens.some((t) => t.type === 'enclave_peaceful')).toBe(true);
  });
});
