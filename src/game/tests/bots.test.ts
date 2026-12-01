// Clockwork bots (Law of Rootbotics): unit scenarios + self-play with bots.
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../ai';
import { runBotStepsForTest } from '../bots';
import { drawTopCard } from '../bots/common';
import { applyAction, createGame, waitingForFaction } from '../engine';
import {
  areClearingsConnectedByPath,
  getAdjacentClearings,
  removeAllEnemyPiecesInClearing,
  removeBuildingFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
  triggerOutrage,
} from '../rules';
import { warriorTotal } from '../selfplay';
import type { CreateGameOptions, FactionId, GameState, MapId, SeatKind } from '../types';

type Seat = { faction: FactionId; kind: SeatKind; difficulty?: CreateGameOptions['seats'][number]['botDifficulty'] };

function game(seats: Seat[], extra: Partial<CreateGameOptions> = {}): GameState {
  let g = createGame({
    seed: 7,
    mapId: 'autumn',
    deckId: 'standard',
    ...extra,
    seats: seats.map((s) => ({ faction: s.faction, name: s.faction, seatKind: s.kind, botDifficulty: s.difficulty })),
  });
  // Answer setup choices (human seats) with their defaults so scenarios start in play.
  for (let i = 0; i < 50 && g.phase === 'setup' && g.pendingPrompts.length > 0; i++) {
    const pr = g.pendingPrompts[0]!;
    g = applyAction(g, { type: 'answerPrompt', faction: pr.faction, choice: pr.defaultChoice ?? pr.options![0]!.key });
  }
  return g;
}

/** Empty the board so a scenario can be built by hand. */
function clearBoard(state: GameState): void {
  for (const c of Object.values(state.clearings)) {
    c.warriors = {};
    c.buildings = [];
    c.tokens = [];
  }
}

function put(state: GameState, f: FactionId, cid: number, n: number): void {
  const c = state.clearings[cid]!;
  c.warriors[f] = (c.warriors[f] ?? 0) + n;
}

function logHas(state: GameState, re: RegExp): boolean {
  return state.log.some((l) => re.test(l.text));
}

function suitOf(state: GameState, cid: number): string {
  const c = state.clearings[cid]!;
  return (c.printedSuit ?? c.suitMarker)!;
}

function clearingOfSuit(state: GameState, suit: string, not: number[] = []): number {
  return Object.values(state.clearings).find((c) => suitOf(state, c.id) === suit && !not.includes(c.id))!.id;
}

describe('Clockwork bots: seating and setup', () => {
  it('only Clockwork factions can be bots (and only Vagabot characters)', () => {
    expect(() => game([{ faction: 'marquise', kind: 'ai' }, { faction: 'hundreds', kind: 'bot' }])).toThrow(/no Clockwork bot/);
    expect(() =>
      createGame({
        seed: 1,
        seats: [
          { faction: 'marquise', name: 'm', seatKind: 'ai' },
          { faction: 'vagabond', name: 'v', seatKind: 'bot', vagabondCharacter: 'harrier' },
        ],
      }),
    ).toThrow(/Vagabot/);
  });

  it('bot Eyrie has no leader, the Vagabot has no relationships', () => {
    const g = game([
      { faction: 'marquise', kind: 'ai' },
      { faction: 'eyrie', kind: 'bot' },
      { faction: 'vagabond', kind: 'bot' },
    ]);
    expect(g.players.eyrie.eyrieLeader).toBeNull();
    expect(g.players.vagabond.relationships).toEqual({});
    // Vagabot setup: a forest adjacent to the most clearings, one quest, 4 items
    expect(g.players.vagabond.vagabondClearingOrForest).toMatch(/^F/);
    expect(g.players.vagabond.vagabondItems.length).toBeGreaterThanOrEqual(4);
  });

  it('removes the dominance cards with one or two humans (RB 3.4)', () => {
    const doms = (g: GameState) =>
      [...g.deck, ...g.discardPile, ...g.lostSoulsPile, ...g.factions.flatMap((f) => g.players[f].hand)].filter((id) =>
        id.startsWith('std_dom_'),
      ).length;
    const twoHumans = game([
      { faction: 'marquise', kind: 'ai' },
      { faction: 'eyrie', kind: 'ai' },
      { faction: 'corvid', kind: 'bot' },
    ]);
    expect(doms(twoHumans)).toBe(0);
    const threeHumans = game([
      { faction: 'marquise', kind: 'ai' },
      { faction: 'eyrie', kind: 'ai' },
      { faction: 'alliance', kind: 'ai' },
      { faction: 'corvid', kind: 'bot' },
    ]);
    expect(doms(threeHumans)).toBeGreaterThan(0);
  });

  it('Logical Lizards start with three Lost Souls; Riverfolk Robots with a Market and one payment', () => {
    const g = game([
      { faction: 'marquise', kind: 'ai' },
      { faction: 'lizard', kind: 'bot' },
      { faction: 'riverfolk', kind: 'bot' },
    ]);
    // (bots have not taken a turn yet: the AI seat is first)
    expect(g.lostSoulsPile.length).toBeGreaterThanOrEqual(3);
    expect(g.players.riverfolk.hand.length).toBe(5);
    expect(g.players.riverfolk.payments).toEqual(['riverfolk']);
    expect(g.players.lizard.bot?.conspiracyIndex).toBe(4);
  });
});

describe('Mechanical Marquise 2.0', () => {
  it('scores the ordered Buildings track without an invented 1-VP floor (4.6.1)', () => {
    const g = game([{ faction: 'eyrie', kind: 'ai' }, { faction: 'marquise', kind: 'bot' }]);
    g.players.marquise.sawmillsBuilt = 1;
    g.players.marquise.vp = 0;
    runBotStepsForTest(g, 'marquise', ['score'], 'std_ambush_fox');
    expect(g.players.marquise.vp).toBe(0);
    g.players.marquise.sawmillsBuilt = 3;
    runBotStepsForTest(g, 'marquise', ['score'], 'std_ambush_fox');
    expect(g.players.marquise.vp).toBe(2);
  });

  it('recruits four warriors evenly among ordered ruled clearings (easy: three)', () => {
    for (const [difficulty, total] of [['default', 4], ['easy', 3]] as const) {
      const g = game([{ faction: 'eyrie', kind: 'ai' }, { faction: 'marquise', kind: 'bot', difficulty }]);
      clearBoard(g);
      const foxes = Object.values(g.clearings).filter((c) => suitOf(g, c.id) === 'fox').map((c) => c.id).slice(0, 2);
      for (const cid of foxes) put(g, 'marquise', cid, 1);
      const before = g.players.marquise.warriorsInSupply;
      runBotStepsForTest(g, 'marquise', ['recruit'], 'std_ambush_fox');
      expect(before - g.players.marquise.warriorsInSupply).toBe(total);
      expect(foxes.map((cid) => g.clearings[cid]!.warriors.marquise)).toEqual(
        total === 4 ? [3, 3] : [3, 2],
      );
    }
  });

  it('Expands (draws a new order and repeats Daylight) when it built nothing (4.5.5)', () => {
    const g = game([{ faction: 'eyrie', kind: 'ai' }, { faction: 'marquise', kind: 'bot' }]);
    clearBoard(g);
    g.players.marquise.sawmillsBuilt = 0;
    g.players.marquise.workshopsBuilt = 0;
    g.players.marquise.recruitersBuilt = 0;
    runBotStepsForTest(g, 'marquise', ['expand'], 'std_ambush_fox');
    expect(logHas(g, /Expand: new order card/)).toBe(true);
  });
});

describe('Electric Eyrie', () => {
  it('deals an extra hit with the largest Decree column (5.5.1.III) and never uses Commander', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'eyrie', kind: 'bot' }]);
    clearBoard(g);
    const rabbit = clearingOfSuit(g, 'rabbit');
    put(g, 'eyrie', rabbit, 3);
    put(g, 'marquise', rabbit, 1);
    g.players.eyrie.decree = { recruit: [], move: [], battle: ['std_cobbler_1', 'std_command_warren_1', 'std_command_warren_2'], build: ['vizier_1', 'vizier_2'] };
    runBotStepsForTest(g, 'eyrie', ['battle:rabbit']);
    expect(logHas(g, /rabbit column is the largest/)).toBe(true);
    expect(g.players.eyrie.eyrieLeader).toBeNull();
  });

  it('A New Roost only goes to an ordered clearing; failing it causes turmoil (5.4.4, 5.7)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'eyrie', kind: 'bot' }]);
    clearBoard(g);
    g.players.eyrie.roostsBuilt = 0;
    g.players.eyrie.vp = 5;
    runBotStepsForTest(g, 'eyrie', ['newRoost'], 'std_ambush_fox');
    const roost = Object.values(g.clearings).find((c) => c.buildings.some((b) => b.type === 'roost'));
    expect(roost && suitOf(g, roost.id)).toBe('fox');
    expect(roost!.warriors.eyrie).toBe(4);

    // every fox clearing full -> turmoil: lose 1 VP per bird card in the Decree (2 viziers)
    clearBoard(g);
    g.players.eyrie.roostsBuilt = 0;
    for (const c of Object.values(g.clearings)) {
      if (suitOf(g, c.id) === 'fox') {
        for (let i = 0; i < c.slots; i++) c.buildings.push({ id: `blk_${c.id}_${i}`, owner: 'marquise', type: 'sawmill' });
      }
    }
    g.players.eyrie.decree.build = ['vizier_1', 'vizier_2'];
    const vp = g.players.eyrie.vp;
    const t = runBotStepsForTest(g, 'eyrie', ['newRoost', '@phase:daylight', 'recruitAll', '@phase:evening', 'score'], 'std_ambush_fox');
    expect(g.players.eyrie.vp).toBe(vp - 2);
    expect(t.queue).toEqual([]);
    expect(logHas(g, /TURMOIL/)).toBe(true);
  });
});

describe('Automated Alliance', () => {
  it('scores 5 VP when it cannot spread sympathy (6.5.1.II)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'alliance', kind: 'bot' }]);
    g.players.alliance.sympathyPlaced = 10;
    const vp = g.players.alliance.vp;
    runBotStepsForTest(g, 'alliance', ['spread'], 'std_ambush_fox');
    expect(g.players.alliance.vp).toBe(vp + 5);
  });

  it('Automated Outrage only for humans: bots never trigger it, a human with no matching card gives 1 VP', () => {
    const g = game([
      { faction: 'marquise', kind: 'human' },
      { faction: 'eyrie', kind: 'bot' },
      { faction: 'alliance', kind: 'bot' },
    ]);
    const vp = g.players.alliance.vp;
    triggerOutrage(g, 'eyrie', 1, 'moved into');
    expect(g.players.alliance.vp).toBe(vp);
    g.players.marquise.hand = [];
    triggerOutrage(g, 'marquise', 1, 'moved into');
    expect(g.players.alliance.vp).toBe(vp + 1);
    // two matching cards -> the human chooses which to discard
    g.players.marquise.hand = ['std_ambush_bird_1', 'std_ambush_bird_2'];
    triggerOutrage(g, 'marquise', 1, 'moved into');
    expect(g.pendingPrompts[0]?.kind).toBe('outragePayCard');
    const after = applyAction(g, { type: 'answerPrompt', faction: 'marquise', choice: 'std_ambush_bird_2' });
    expect(after.players.marquise.hand).toEqual(['std_ambush_bird_1']);
    expect(after.players.alliance.supporters).toEqual([]);
  });

  it('Crackdown removes sympathy matching a removed base (6.2.4)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'alliance', kind: 'bot' }]);
    clearBoard(g);
    const [a, b] = Object.values(g.clearings).filter((c) => suitOf(g, c.id) === 'rabbit').map((c) => c.id);
    g.clearings[a!]!.buildings.push({ id: 'base_r', owner: 'alliance', type: 'base_rabbit' });
    g.players.alliance.basesBuilt.rabbit = true;
    g.clearings[b!]!.tokens.push({ id: 'sym1', owner: 'alliance', type: 'sympathy' });
    const fox = clearingOfSuit(g, 'fox');
    g.clearings[fox]!.tokens.push({ id: 'sym2', owner: 'alliance', type: 'sympathy' });
    g.players.alliance.sympathyPlaced = 2;
    removeBuildingFromClearing(g, a!, 0, 'marquise');
    expect(g.clearings[b!]!.tokens.some((t) => t.type === 'sympathy')).toBe(false);
    expect(g.clearings[fox]!.tokens.some((t) => t.type === 'sympathy')).toBe(true);
  });

  it('Revolt targets the ordered sympathetic clearing with the most enemy pieces (6.4.3)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'alliance', kind: 'bot' }]);
    clearBoard(g);
    const foxes = Object.values(g.clearings).filter((c) => suitOf(g, c.id) === 'fox').map((c) => c.id);
    for (const cid of foxes.slice(0, 2)) g.clearings[cid]!.tokens.push({ id: `s${cid}`, owner: 'alliance', type: 'sympathy' });
    put(g, 'marquise', foxes[1]!, 3);
    runBotStepsForTest(g, 'alliance', ['revolt'], 'std_ambush_fox');
    expect(g.clearings[foxes[1]!]!.buildings.some((b) => b.type === 'base_fox')).toBe(true);
    expect(g.clearings[foxes[1]!]!.warriors.marquise ?? 0).toBe(0);
  });
  it('can revolt in a clearing whose slots are all filled by enemy buildings', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'alliance', kind: 'bot' }]);
    clearBoard(g);
    const fox = Object.values(g.clearings).find((c) => suitOf(g, c.id) === 'fox' && c.ruinItems.length === 0)!;
    for (let i = 0; i < fox.slots; i++) fox.buildings.push({ id: `w${i}`, owner: 'marquise', type: 'workshop' });
    g.players.marquise.workshopsBuilt = fox.slots;
    fox.tokens.push({ id: 'sy', owner: 'alliance', type: 'sympathy' });
    const vp = g.players.alliance.vp;
    runBotStepsForTest(g, 'alliance', ['revolt'], 'std_ambush_fox');
    expect(fox.buildings.map((b) => b.type)).toEqual(['base_fox']);
    expect(g.players.alliance.vp).toBe(vp + fox.slots);
  });
});

describe('Vagabot', () => {
  it('moves to the nearest ruin exhausting one item per move, then explores (7.5.1)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'vagabond', kind: 'bot' }]);
    const p = g.players.vagabond;
    const ruin = Object.values(g.clearings).find((c) => c.ruinItems.length > 0)!;
    const start = getAdjacentClearings(g, ruin.id, 'vagabond').find((id) => g.clearings[id]!.ruinItems.length === 0)!;
    p.vagabondClearingOrForest = String(start);
    const items = p.vagabondItems.length;
    runBotStepsForTest(g, 'vagabond', ['act:explore'], 'std_ambush_fox');
    expect(p.vagabondClearingOrForest).toBe(String(ruin.id));
    expect(p.vagabondItems.length).toBe(items + 1);
    expect(p.vagabondItems.filter((it) => it.exhausted).length).toBe(2); // one move + one explore
    expect(g.players.vagabond.vp).toBe(0); // no VP for exploring
  });

  it('Battle Track: 6 undamaged items -> max hits 2 and one item cannot be exhausted (7.2.4)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'vagabond', kind: 'bot' }]);
    const p = g.players.vagabond;
    p.vagabondItems = Array.from({ length: 6 }, (_, i) => ({ id: `it${i}`, type: 'boot' as const, exhausted: false, damaged: false }));
    runBotStepsForTest(g, 'vagabond', ['act:repair']); // syncs the track (nothing to repair)
    expect(p.bot?.trackItemIds?.length).toBe(1);
    // with all satchel items exhausted the Vagabot stops taking actions
    for (const it of p.vagabondItems) if (!p.bot!.trackItemIds!.includes(it.id)) it.exhausted = true;
    const t = runBotStepsForTest(g, 'vagabond', ['act:battle', 'act:aid', '@phase:evening', 'refresh']);
    expect(t.queue).toEqual([]);
    expect(p.vagabondItems.filter((it) => it.exhausted).length).toBe(0); // refreshed 5 (<= 6) satchel items
  });

  it('slips into a forest and skips Daylight with two or fewer undamaged items (7.4.3)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'vagabond', kind: 'bot' }]);
    const p = g.players.vagabond;
    p.vagabondClearingOrForest = '1';
    p.vagabondItems.forEach((it, i) => (it.damaged = i > 1));
    runBotStepsForTest(g, 'vagabond', ['slip', '@phase:daylight', 'daylight', '@phase:evening', 'repairAll'], 'std_item_bag_bird');
    expect(p.vagabondClearingOrForest).toMatch(/^F/);
    expect(p.vagabondItems.every((it) => !it.damaged)).toBe(true); // repaired everything in the forest
  });

  it('scores 1 VP per warrior it removes as attacker, without Infamy/Hostile (7.5.4)', () => {
    const g = game([{ faction: 'eyrie', kind: 'ai' }, { faction: 'vagabond', kind: 'bot' }]);
    g.activePlayerIndex = 1;
    g.activeBattle = { clearingId: 1, attacker: 'vagabond', defender: 'eyrie' } as GameState['activeBattle'];
    put(g, 'eyrie', 1, 2);
    const vp = g.players.vagabond.vp;
    removeWarriorsFromClearing(g, 1, 'eyrie', 2, 'vagabond', { inBattle: true });
    expect(g.players.vagabond.vp).toBe(vp + 2);
    expect(g.players.vagabond.relationships.eyrie).toBeUndefined();
  });
});

describe('Logical Lizards', () => {
  it('orders from the most common Lost Souls suit (ties -> bird) and empties Lost Souls each Evening', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'lizard', kind: 'bot' }]);
    g.lostSoulsPile = ['std_ambush_fox', 'std_tax_collector_1', 'std_cobbler_1'];
    runBotStepsForTest(g, 'lizard', ['setOrder']);
    expect(g.players.lizard.bot?.lizardOrder).toBe('fox');
    g.lostSoulsPile = ['std_ambush_fox', 'std_cobbler_1'];
    runBotStepsForTest(g, 'lizard', ['setOrder']);
    expect(g.players.lizard.bot?.lizardOrder).toBe('bird');
    // a full Daylight + Evening: Lost Souls ends with the revealed suit cards + one crafted card
    // top of Lost Souls = end of the array: mouse, bird, rabbit, fox are revealed
    g.lostSoulsPile = ['std_scouting_1', 'std_cobbler_1', 'std_ambush_fox', 'std_ambush_rabbit', 'std_armorers_1', 'std_ambush_mouse'];
    runBotStepsForTest(g, 'lizard', ['rituals', 'score', 'discardLostSouls', 'returnRevealed', 'craft']);
    expect(g.lostSoulsPile.length).toBe(4); // 3 suit rituals (the bird went to the discard) + 1 card from the deck
    expect(g.lostSoulsPile.slice(0, 3)).toEqual(['std_ambush_fox', 'std_ambush_rabbit', 'std_ambush_mouse']); // first revealed on top
    expect(g.discardPile).toContain('std_armorers_1');
    expect(g.discardPile).toContain('std_cobbler_1');
  });

  it('easy difficulty performs three rituals', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'lizard', kind: 'bot', difficulty: 'easy' }]);
    g.lostSoulsPile = ['std_scouting_1', 'std_cobbler_1', 'std_ambush_fox', 'std_ambush_rabbit', 'std_ambush_mouse'];
    runBotStepsForTest(g, 'lizard', ['rituals']);
    expect(g.players.lizard.revealedCards.length).toBe(3);
  });

  it('Robot Revenge puts exactly one removed warrior into Acolytes (8.2.2)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'lizard', kind: 'bot' }]);
    put(g, 'lizard', 5, 3);
    const acolytes = g.players.lizard.acolytes;
    removeWarriorsFromClearing(g, 5, 'lizard', 3, 'marquise', { inBattle: true, isDefendingInBattle: true });
    expect(g.players.lizard.acolytes).toBe(acolytes + 1);
  });

  it('conspiracies walk the track and consume acolytes (8.4.2)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'lizard', kind: 'bot' }]);
    clearBoard(g);
    const fox = clearingOfSuit(g, 'fox');
    put(g, 'marquise', fox, 2);
    g.players.lizard.acolytes = 1;
    g.players.lizard.bot!.lizardOrder = 'fox';
    g.players.lizard.bot!.conspiracyIndex = 4; // next: Convert
    runBotStepsForTest(g, 'lizard', ['conspire']);
    expect(g.players.lizard.acolytes).toBe(0);
    expect(g.clearings[fox]!.warriors.lizard).toBe(1);
    expect(g.clearings[fox]!.warriors.marquise).toBe(1);
  });
});

describe('Riverfolk Robots', () => {
  it('sells services for 2/3/4 warriors by buyer VP and not to dominance players (9.2.3)', () => {
    let g = game([{ faction: 'riverfolk', kind: 'bot' }, { faction: 'marquise', kind: 'human' }]);
    // the bot took its first turn; now it is the Marquise's Birdsong (services window)
    expect(g.factions[g.activePlayerIndex]).toBe('marquise');
    expect(g.turnPhase).toBe('birdsong');
    g.players.marquise.vp = 12;
    const card = g.players.riverfolk.hand[0]!;
    const supply = g.players.marquise.warriorsInSupply;
    g = applyAction(g, { type: 'riverfolkBuyService', faction: 'marquise', service: 'handCard', cardId: card });
    expect(g.players.marquise.hand).toContain(card);
    expect(g.players.marquise.warriorsInSupply).toBe(supply - 3);
    expect(g.players.riverfolk.payments.filter((f) => f === 'marquise').length).toBe(3);
    const dom = structuredClone(g);
    dom.players.marquise.activatedDominance = 'fox';
    expect(() => applyAction(dom, { type: 'riverfolkBuyService', faction: 'marquise', service: 'riverboats' })).toThrow(/dominance/);
  });

  it('scores the top payer in Evening and returns those warriors (9.6.1)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'riverfolk', kind: 'bot' }]);
    g.players.riverfolk.payments = ['marquise', 'marquise', 'riverfolk'];
    g.players.marquise.warriorsInSupply -= 2;
    const vp = g.players.riverfolk.vp;
    runBotStepsForTest(g, 'riverfolk', ['score']);
    expect(g.players.riverfolk.vp).toBe(vp + 2);
    expect(g.players.riverfolk.payments).toEqual(['riverfolk']);
  });

  it('a removed trade post returns to the bot board (9.2.2)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'riverfolk', kind: 'bot' }]);
    clearBoard(g);
    runBotStepsForTest(g, 'riverfolk', ['buildGarrison'], 'std_ambush_fox');
    const c = Object.values(g.clearings).find((x) => x.tokens.some((t) => t.type === 'tradepost_fox'))!;
    expect(c).toBeDefined();
    expect(g.players.riverfolk.tradePostsBuilt.fox.filter(Boolean).length).toBe(1);
    removeAllEnemyPiecesInClearing(g, c.id, 'marquise');
    expect(g.players.riverfolk.tradePostsBuilt.fox.filter(Boolean).length).toBe(0);
  });
});

describe('Drillbit Duchy', () => {
  it('recruits from its supply into the Burrow (10.4.3) and digs with four warriors (10.5.1)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'duchy', kind: 'bot' }]);
    const p = g.players.duchy;
    const total = warriorTotal(g, 'duchy');
    p.burrowWarriors = 0;
    p.warriorsInSupply = total - Object.values(g.clearings).reduce((n, c) => n + (c.warriors.duchy ?? 0), 0);
    runBotStepsForTest(g, 'duchy', ['recruit'], 'std_ambush_fox');
    expect(p.burrowWarriors).toBe(2 + p.citadelsBuilt + (p.swayedMinisters.includes('foremole') ? 1 : 0));
    expect(warriorTotal(g, 'duchy')).toBe(total);
    p.burrowWarriors += 2;
    p.warriorsInSupply -= 2;
    runBotStepsForTest(g, 'duchy', ['dig'], 'std_ambush_fox');
    const dug = Object.values(g.clearings).find((c) => suitOf(g, c.id) === 'fox' && (c.warriors.duchy ?? 0) >= 4);
    expect(dug?.tokens.some((t) => t.type === 'tunnel')).toBe(true);
    expect(warriorTotal(g, 'duchy')).toBe(total);
  });

  it('Cost of Errors removes the crown closest to the bottom (10.2.1)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'duchy', kind: 'bot' }]);
    clearBoard(g);
    g.players.duchy.swayedMinisters = ['captain', 'baron', 'mayor'];
    g.clearings[1]!.buildings.push({ id: 'mk', owner: 'duchy', type: 'market' });
    g.players.duchy.marketsBuilt = 1;
    removeBuildingFromClearing(g, 1, 0, 'marquise');
    expect(g.players.duchy.swayedMinisters).toEqual(['captain', 'mayor']);
  });

  it('Sway: topmost ordered minister, bottommost on a bird order (10.6.3)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'duchy', kind: 'bot' }]);
    g.players.duchy.swayedMinisters = [];
    runBotStepsForTest(g, 'duchy', ['sway'], 'std_scouting_1'); // mouse
    expect(g.players.duchy.swayedMinisters).toEqual(['foremole']);
    runBotStepsForTest(g, 'duchy', ['sway'], 'std_armorers_1'); // bird
    expect(g.players.duchy.swayedMinisters).toEqual(['foremole', 'duchess']);
  });
});

describe('Cogwheel Corvids', () => {
  it('recruits two warriors in each of two ordered clearings and plots once (11.4.3, 11.5.3)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'corvid', kind: 'bot' }]);
    clearBoard(g);
    const before = g.players.corvid.warriorsInSupply;
    runBotStepsForTest(g, 'corvid', ['recruit'], 'std_ambush_fox');
    expect(before - g.players.corvid.warriorsInSupply).toBe(4);
    const plots = g.players.corvid.plotsInSupply.length;
    runBotStepsForTest(g, 'corvid', ['plot'], 'std_ambush_fox');
    expect(g.players.corvid.plotsInSupply.length).toBe(plots - 1);
  });

  it('Evening scores face-up extortion plots (11.6.1)', () => {
    const g = game([{ faction: 'marquise', kind: 'ai' }, { faction: 'corvid', kind: 'bot' }]);
    g.clearings[2]!.tokens.push({ id: 'p1', owner: 'corvid', type: 'plot', plotType: 'extortion', faceUp: true });
    g.clearings[3]!.tokens.push({ id: 'p2', owner: 'corvid', type: 'plot', plotType: 'extortion', faceUp: false });
    const vp = g.players.corvid.vp;
    runBotStepsForTest(g, 'corvid', ['score']);
    expect(g.players.corvid.vp).toBe(vp + 1);
  });

  it('a bomb removes only two pieces of each bot, warriors first (11.8.1)', () => {
    const g = game([
      { faction: 'eyrie', kind: 'ai' },
      { faction: 'marquise', kind: 'bot' },
      { faction: 'corvid', kind: 'bot' },
    ]);
    clearBoard(g);
    put(g, 'marquise', 5, 3);
    put(g, 'eyrie', 5, 2);
    g.clearings[5]!.buildings.push({ id: 'sw', owner: 'marquise', type: 'sawmill' });
    removeAllEnemyPiecesInClearing(g, 5, 'corvid', { bomb: true });
    expect(g.clearings[5]!.warriors.marquise).toBe(1);
    expect(g.clearings[5]!.buildings.length).toBe(1);
    expect(g.clearings[5]!.warriors.eyrie ?? 0).toBe(0);
  });

  it('bots facing a snare remove it instead of placing (11.8.2)', () => {
    const g = game([
      { faction: 'eyrie', kind: 'ai' },
      { faction: 'marquise', kind: 'bot' },
      { faction: 'corvid', kind: 'ai' },
    ]);
    clearBoard(g);
    const foxes = Object.values(g.clearings).filter((c) => suitOf(g, c.id) === 'fox').map((c) => c.id);
    put(g, 'marquise', foxes[0]!, 1);
    g.clearings[foxes[0]!]!.tokens.push({ id: 'sn', owner: 'corvid', type: 'plot', plotType: 'snare', faceUp: true });
    const supply = g.players.marquise.warriorsInSupply;
    runBotStepsForTest(g, 'marquise', ['recruit'], 'std_ambush_fox');
    expect(g.clearings[foxes[0]!]!.tokens.some((t) => t.plotType === 'snare')).toBe(false);
    expect(g.players.marquise.warriorsInSupply).toBe(supply);
  });
});

describe('Cross-cutting bot rules', () => {
  it('a failed Exposure against bot Corvids is discarded and scores them 1 VP (2.8.1)', () => {
    const g = game([{ faction: 'marquise', kind: 'human' }, { faction: 'corvid', kind: 'bot' }]);
    const cid = Object.values(g.clearings).find((c) => (c.warriors.marquise ?? 0) > 0)!.id;
    g.clearings[cid]!.tokens.push({ id: 'pl', owner: 'corvid', type: 'plot', plotType: 'raid', faceUp: false });
    g.players.marquise.hand = ['std_ambush_bird_1'];
    const vp = g.players.corvid.vp;
    g.turnPhase = 'daylight';
    const after = applyAction(g, { type: 'corvidExposure', faction: 'marquise', clearingId: cid, cardId: 'std_ambush_bird_1', guessedPlot: 'bomb' });
    expect(after.players.corvid.hand).toEqual([]);
    expect(after.players.corvid.vp).toBe(vp + 1);
  });

  it('bots use the Ferry as a path between coastal clearings and score 1 VP for it (12.1.1)', () => {
    const g = game([{ faction: 'eyrie', kind: 'ai' }, { faction: 'marquise', kind: 'bot' }], { mapId: 'lake' });
    clearBoard(g);
    const ferry = g.ferryClearingId!;
    const far = Object.values(g.clearings).find(
      (c) => c.isCoastal && c.id !== ferry && !areClearingsConnectedByPath(g, ferry, c.id),
    )!;
    put(g, 'marquise', ferry, 5);
    put(g, 'eyrie', far.id, 3);
    const vp = g.players.marquise.vp;
    g.usedFerryThisTurn = false;
    runBotStepsForTest(g, 'marquise', [`moveFrom:${ferry}`]);
    expect(g.clearings[far.id]!.warriors.marquise).toBe(2);
    expect(g.ferryClearingId).toBe(far.id);
    expect(g.players.marquise.vp).toBe(vp + 1);
  });

  it('the bot order deck reshuffles the discard pile (2.7)', () => {
    const g = game([{ faction: 'eyrie', kind: 'ai' }, { faction: 'marquise', kind: 'bot' }]);
    const pool = [...g.deck];
    g.discardPile = pool;
    g.deck = [];
    const top = drawTopCard(g);
    expect(top).not.toBeNull();
    expect([top!, ...g.deck].sort()).toEqual([...pool].sort());
    expect([top!, ...g.deck]).not.toEqual(pool);
  });

  it('a Thief stealing from a bot draws a card instead (2.8.1)', () => {
    const g = game([{ faction: 'vagabond', kind: 'human' }, { faction: 'eyrie', kind: 'bot' }]);
    const p = g.players.vagabond;
    const cid = Object.values(g.clearings).find((c) => (c.warriors.eyrie ?? 0) > 0)!.id;
    p.vagabondClearingOrForest = String(cid);
    g.turnPhase = 'daylight';
    const torch = p.vagabondItems.find((it) => it.type === 'torch')!;
    const hand = p.hand.length;
    const after = applyAction(g, { type: 'vagabondSpecial', faction: 'vagabond', targetFaction: 'eyrie', itemId: torch.id });
    expect(after.players.vagabond.hand.length).toBe(hand + 1);
  });

  it('a bot turn pauses for a human prompt and resumes after the answer', () => {
    const g = game([{ faction: 'corvid', kind: 'bot' }, { faction: 'marquise', kind: 'human' }], { seed: 5 });
    // corvid bot battled the Marquise during its first turn; Field Hospitals waits for the human
    if (g.pendingPrompts.length > 0) {
      expect(g.factions[g.activePlayerIndex]).toBe('corvid');
      expect(g.players.corvid.bot?.turn).toBeDefined();
      let after = g;
      for (let i = 0; i < 10 && after.pendingPrompts.length > 0 && after.factions[after.activePlayerIndex] === 'corvid'; i++) {
        const prompt = after.pendingPrompts[0]!;
        after = applyAction(after, { type: 'answerPrompt', faction: prompt.faction, choice: prompt.options![prompt.options!.length - 1]!.key });
      }
      expect(after.factions[after.activePlayerIndex]).toBe('marquise');
      expect(after.players.corvid.bot?.turn).toBeUndefined();
    } else {
      expect(g.factions[g.activePlayerIndex]).toBe('marquise');
    }
  });

  it('Fully Cooperative Play: bots win at 30 VP; the humans win only when every human has 30', () => {
    const seats: Seat[] = [
      { faction: 'marquise', kind: 'ai' },
      { faction: 'eyrie', kind: 'ai' },
      { faction: 'corvid', kind: 'bot' },
    ];
    const a = game(seats, { cooperativeBotMode: true });
    scoreVp(a, 'marquise', 30, 'test');
    expect(a.phase).toBe('playing');
    scoreVp(a, 'eyrie', 30, 'test');
    expect(a.phase).toBe('gameOver');
    expect([a.winner, a.coWinner].sort()).toEqual(['eyrie', 'marquise']);
    const b = game(seats, { cooperativeBotMode: true });
    scoreVp(b, 'corvid', 30, 'test');
    expect(b.winner).toBe('corvid');
  });
});

// ---------------------------------------------------------------------------
// Self-play with bots
// ---------------------------------------------------------------------------

const START: Partial<Record<FactionId, number>> = { marquise: 25, eyrie: 20, alliance: 10, lizard: 25, riverfolk: 15, duchy: 20, corvid: 15, hundreds: 20, keepers: 15, diaspora: 20, council: 20, knaves: 10 };

function invariantErrors(state: GameState, where: string): string[] {
  const errs: string[] = [];
  for (const f of state.factions) {
    const start = START[f];
    if (start !== undefined && warriorTotal(state, f) !== start) errs.push(`${where}: ${f} warriors ${warriorTotal(state, f)} != ${start}`);
    if (state.players[f].warriorsInSupply < 0) errs.push(`${where}: ${f} supply < 0`);
  }
  for (const [k, v] of Object.entries(state.itemSupply)) if (v < 0) errs.push(`${where}: item ${k} < 0`);
  const botErrors = state.log.filter((l) => l.text.startsWith('BOT ERROR'));
  if (botErrors.length) errs.push(`${where}: ${botErrors[0]!.text}`);
  return errs;
}

function playMixed(seats: Seat[], mapId: MapId, seed: number, maxSteps = 2500): { state: GameState; errors: string[] } {
  let state = game(seats, { mapId, seed });
  const errors = invariantErrors(state, 'start');
  let steps = 0;
  let idle = 0;
  let last = '';
  while (state.phase !== 'gameOver' && steps < maxSteps && errors.length < 5) {
    const actor = waitingForFaction(state)!;
    const action = chooseAction(state, actor);
    if (!action) {
      errors.push(`no action for ${actor}`);
      break;
    }
    try {
      state = applyAction(state, action);
    } catch (e) {
      errors.push(`${actor} ${action.type}: ${(e as Error).message}`);
      state = applyAction(state, { type: 'endPhase', faction: actor });
    }
    steps += 1;
    errors.push(...invariantErrors(state, `step ${steps}`));
    const sig = `${state.turnNumber}|${state.activePlayerIndex}|${state.turnPhase}|${state.log.length}|${state.pendingPrompts.length}`;
    if (sig === last) {
      if (++idle > 40) errors.push('stalled');
    } else {
      idle = 0;
      last = sig;
    }
  }
  return { state, errors };
}

describe('Self-play with Clockwork bots', () => {
  const ALL_BOT: { map: MapId; seats: FactionId[]; seed: number }[] = [
    { map: 'autumn', seats: ['marquise', 'eyrie', 'alliance', 'vagabond'], seed: 31 },
    { map: 'winter', seats: ['lizard', 'riverfolk', 'duchy', 'corvid'], seed: 32 },
    { map: 'lake', seats: ['marquise', 'lizard', 'riverfolk', 'vagabond2'], seed: 33 },
    { map: 'mountain', seats: ['eyrie', 'alliance', 'duchy', 'corvid', 'vagabond'], seed: 34 },
    { map: 'gorge', seats: ['vagabond', 'vagabond2', 'lizard', 'duchy'], seed: 35 },
  ];
  for (const g of ALL_BOT) {
    it(`all bots on ${g.map}: ${g.seats.join(', ')}`, () => {
      const state = game(g.seats.map((f) => ({ faction: f, kind: 'bot' })), { mapId: g.map, seed: g.seed });
      expect(state.phase).toBe('gameOver');
      expect(state.turnNumber).toBeGreaterThanOrEqual(3);
      expect(invariantErrors(state, 'end')).toEqual([]);
    });
  }

  const MIXED: { map: MapId; seats: Seat[]; seed: number }[] = [
    {
      map: 'autumn',
      seed: 41,
      seats: [
        { faction: 'marquise', kind: 'ai' },
        { faction: 'eyrie', kind: 'bot' },
        { faction: 'alliance', kind: 'bot', difficulty: 'challenging' },
        { faction: 'vagabond', kind: 'bot' },
      ],
    },
    {
      map: 'winter',
      seed: 42,
      seats: [
        { faction: 'duchy', kind: 'ai' },
        { faction: 'lizard', kind: 'bot', difficulty: 'easy' },
        { faction: 'riverfolk', kind: 'bot' },
        { faction: 'corvid', kind: 'bot', difficulty: 'nightmare' },
      ],
    },
    {
      map: 'lake',
      seed: 43,
      seats: [
        { faction: 'eyrie', kind: 'ai' },
        { faction: 'hundreds', kind: 'ai' },
        { faction: 'marquise', kind: 'bot' },
        { faction: 'riverfolk', kind: 'bot' },
      ],
    },
    {
      map: 'mountain',
      seed: 44,
      seats: [
        { faction: 'vagabond', kind: 'ai' },
        { faction: 'alliance', kind: 'bot' },
        { faction: 'duchy', kind: 'bot' },
        { faction: 'vagabond2', kind: 'bot' },
      ],
    },
  ];
  for (const g of MIXED) {
    it(`AI + bots on ${g.map}: ${g.seats.map((s) => `${s.faction}(${s.kind})`).join(', ')}`, () => {
      const res = playMixed(g.seats, g.map, g.seed);
      expect(res.errors, res.errors.slice(0, 6).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
