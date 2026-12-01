// Base factions (Law ch. 6-9, App. V): Marquise, Eyrie, Alliance, Vagabond (both seats).
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../ai';
import { ALL_CARDS, ALL_QUESTS } from '../cards';
import { applyAction, canCraftCard, createGame, startTurnPhase, waitingForFaction } from '../engine';
import { marquiseDrawBonus } from '../factions/marquise';
import { eyrieDecreeOptions } from '../factions/eyrie';
import { vagabondItemLoad } from '../factions/vagabond';
import { getAdjacentClearings, getClearingSuits } from '../rules';
import { warriorTotal } from '../selfplay';
import type {
  Action,
  EyrieLeaderId,
  FactionId,
  GameState,
  ItemType,
  MapId,
  VagabondCharacterId,
  VagabondItem,
} from '../types';

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function game(
  seats: FactionId[],
  opts: { mapId?: MapId; seed?: number; chars?: Partial<Record<FactionId, VagabondCharacterId>>; leader?: EyrieLeaderId } = {},
): GameState {
  return createGame({
    seed: opts.seed ?? 7,
    mapId: opts.mapId ?? 'autumn',
    deckId: 'standard',
    seats: seats.map((f) => ({
      faction: f,
      name: f,
      seatKind: 'human',
      vagabondCharacter: opts.chars?.[f],
      eyrieLeader: f === 'eyrie' ? opts.leader : undefined,
    })),
  });
}

const act = (g: GameState, a: Action) => applyAction(g, a);

/** Remove every piece from the map (supplies are refilled) so a test can build its own scenario. */
function emptyBoard(g: GameState): void {
  for (const c of Object.values(g.clearings)) {
    for (const [f, n] of Object.entries(c.warriors)) {
      const p = g.players[f as FactionId];
      if (p) p.warriorsInSupply += n ?? 0;
    }
    c.warriors = {};
    c.buildings = [];
    c.tokens = [];
  }
  for (const f of g.factions) {
    const p = g.players[f]!;
    p.sawmillsBuilt = 0;
    p.workshopsBuilt = 0;
    p.recruitersBuilt = 0;
    p.roostsBuilt = 0;
    p.sympathyPlaced = 0;
    p.basesBuilt = { fox: false, rabbit: false, mouse: false };
    p.woodInSupply = 8;
  }
}

/** Two adjacent clearings (by path) and a third clearing adjacent to neither. */
function adjacentPair(g: GameState): { a: number; b: number; far: number } {
  for (const c of Object.values(g.clearings)) {
    const adj = getAdjacentClearings(g, c.id);
    if (adj.length === 0) continue;
    const b = adj[0]!;
    const far = Object.values(g.clearings).find(
      (x) => x.id !== c.id && x.id !== b && !adj.includes(x.id) && !getAdjacentClearings(g, b).includes(x.id),
    );
    if (far) return { a: c.id, b, far: far.id };
  }
  throw new Error('map has no suitable clearings');
}

function setItems(g: GameState, f: FactionId, items: (ItemType | [ItemType, 'exhausted' | 'damaged' | 'both'])[]): VagabondItem[] {
  const p = g.players[f]!;
  p.vagabondItems = items.map((spec, i) => {
    const [type, state] = Array.isArray(spec) ? spec : [spec, undefined];
    return {
      id: `${f}_t_${type}_${i}`,
      type,
      exhausted: state === 'exhausted' || state === 'both',
      damaged: state === 'damaged' || state === 'both',
      origin: 'S',
    };
  });
  return p.vagabondItems;
}

/** A card id in the standard deck with the given suit (not an ambush/dominance). */
function cardOfSuit(g: GameState, suit: string, exclude: string[] = []): string {
  const all = [...g.deck, ...g.discardPile, ...g.factions.flatMap((f) => g.players[f]!.hand)];
  const id = all.find(
    (cid) => ALL_CARDS[cid]?.suit === suit && ALL_CARDS[cid]?.kind !== 'ambush' && ALL_CARDS[cid]?.kind !== 'dominance' && !exclude.includes(cid),
  );
  if (!id) throw new Error(`no ${suit} card`);
  return id;
}

function giveCard(g: GameState, f: FactionId, cardId: string): void {
  for (const o of g.factions) {
    const h = g.players[o]!.hand;
    if (h.includes(cardId)) h.splice(h.indexOf(cardId), 1);
  }
  if (g.deck.includes(cardId)) g.deck.splice(g.deck.indexOf(cardId), 1);
  if (g.discardPile.includes(cardId)) g.discardPile.splice(g.discardPile.indexOf(cardId), 1);
  g.players[f]!.hand.push(cardId);
}

/** Make `f` the active player in `phase` without running phase hooks. */
function setTurn(g: GameState, f: FactionId, phase: GameState['turnPhase']): void {
  g.activePlayerIndex = g.factions.indexOf(f);
  g.turnPhase = phase;
  g.pendingPrompts = [];
}

function clearingOfSuit(g: GameState, suit: string): number {
  return Object.values(g.clearings).find((c) => getClearingSuits(g, c.id).includes(suit as 'fox'))!.id;
}

// ---------------------------------------------------------------------------------------------
// Marquise de Cat
// ---------------------------------------------------------------------------------------------

describe('Marquise de Cat', () => {
  it('draw bonuses are on the 3rd and 5th recruiter spaces (faction board) and are drawn when Evening ends', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => marquiseDrawBonus({ recruitersBuilt: n } as GameState['players']['marquise']))).toEqual([
      0, 0, 1, 1, 2, 2,
    ]);
    let g = game(['marquise', 'eyrie']);
    expect(g.turnPhase).toBe('daylight');
    g.players.marquise.recruitersBuilt = 3;
    g.players.marquise.hand = g.players.marquise.hand.slice(0, 1);
    g = act(g, { type: 'endPhase', faction: 'marquise' });
    expect(g.players.marquise.hand.length).toBe(3); // 1 + 1 + bonus 1
    expect(g.factions[g.activePlayerIndex]).toBe('eyrie');
  });

  it('Birdsong stays open for Riverfolk services (X6) and advances when nothing is optional', () => {
    const withRf = game(['marquise', 'riverfolk']);
    expect(withRf.turnPhase).toBe('birdsong');
    expect(act(withRf, { type: 'endPhase', faction: 'marquise' }).turnPhase).toBe('daylight');
    expect(game(['marquise', 'eyrie']).turnPhase).toBe('daylight');
  });

  it('chooses where scarce Birdsong wood goes (6.4, 1.5.4)', () => {
    let g = game(['marquise', 'eyrie']);
    emptyBoard(g);
    const { a, b } = adjacentPair(g);
    for (const cid of [a, b]) g.clearings[cid]!.buildings.push({ id: `saw_${cid}`, owner: 'marquise', type: 'sawmill' });
    g.players.marquise.sawmillsBuilt = 2;
    g.players.marquise.woodInSupply = 1;
    startTurnPhase(g, 'birdsong');
    expect(g.pendingPrompts[0]?.kind).toBe('marquisePlaceWood');
    g = act(g, { type: 'answerPrompt', faction: 'marquise', choice: String(b) });
    expect(g.clearings[b]!.tokens.filter((t) => t.type === 'wood').length).toBe(1);
    expect(g.clearings[a]!.tokens.filter((t) => t.type === 'wood').length).toBe(0);
    expect(g.turnPhase).toBe('daylight');
  });

  it('Build spends the chosen connected wood (6.5.4.II) and rejects unconnected wood', () => {
    const g = game(['marquise', 'eyrie']);
    emptyBoard(g);
    const { a, b, far } = adjacentPair(g);
    g.clearings[a]!.warriors.marquise = 2;
    g.clearings[b]!.warriors.marquise = 2;
    g.clearings[far]!.warriors.marquise = 2;
    for (const cid of [a, b, far]) g.clearings[cid]!.tokens.push({ id: `w_${cid}`, owner: 'marquise', type: 'wood' });
    g.players.marquise.sawmillsBuilt = 2; // next sawmill costs 2
    expect(() =>
      act(g, { type: 'marquiseBuild', faction: 'marquise', clearingId: a, buildingType: 'sawmill', woodFrom: [a, far] }),
    ).toThrow(/connected/);
    expect(() =>
      act(g, { type: 'marquiseBuild', faction: 'marquise', clearingId: a, buildingType: 'sawmill', woodFrom: [a, a] }),
    ).toThrow(/only 1 wood/);
    const g2 = act(g, { type: 'marquiseBuild', faction: 'marquise', clearingId: a, buildingType: 'sawmill', woodFrom: [b, a] });
    expect(g2.clearings[b]!.tokens.some((t) => t.type === 'wood')).toBe(false);
    expect(g2.clearings[far]!.tokens.some((t) => t.type === 'wood')).toBe(true);
  });

  it('crafts before actions (6.5) and chooses recruiter placements when warriors run short (1.5.4)', () => {
    let g = game(['marquise', 'eyrie']);
    emptyBoard(g);
    const { a, b } = adjacentPair(g);
    for (const cid of [a, b]) {
      g.clearings[cid]!.buildings.push({ id: `rec_${cid}`, owner: 'marquise', type: 'recruiter' });
      g.clearings[cid]!.buildings.push({ id: `ws_${cid}`, owner: 'marquise', type: 'workshop' });
      g.clearings[cid]!.warriors.marquise = 1;
    }
    g.players.marquise.recruitersBuilt = 2;
    g.players.marquise.workshopsBuilt = 2;
    const suit = getClearingSuits(g, a)[0]!;
    const craftable = Object.keys(ALL_CARDS).find(
      (id) => ALL_CARDS[id]!.kind === 'item' && ALL_CARDS[id]!.craftCost.length === 1 && ALL_CARDS[id]!.craftCost[0] === suit,
    )!;
    giveCard(g, 'marquise', craftable);
    g.players.marquise.warriorsInSupply = 1;
    expect(canCraftCard(g, 'marquise', craftable)).toBe(true);
    expect(() => act(g, { type: 'marquiseRecruit', faction: 'marquise', placeAt: [a, b] })).toThrow(/exactly 1/);
    g = act(g, { type: 'marquiseRecruit', faction: 'marquise', placeAt: [b] });
    expect(g.clearings[b]!.warriors.marquise).toBe(2);
    expect(g.clearings[a]!.warriors.marquise).toBe(1);
    expect(canCraftCard(g, 'marquise', craftable)).toBe(false);
  });

  it('March cannot be interrupted (1.4.2): another action forfeits the second move', () => {
    let g = game(['marquise', 'eyrie']);
    emptyBoard(g);
    const { a, b } = adjacentPair(g);
    g.clearings[a]!.warriors.marquise = 4;
    g.clearings[a]!.buildings.push({ id: 'rec', owner: 'marquise', type: 'recruiter' });
    g.players.marquise.recruitersBuilt = 1;
    g = act(g, { type: 'move', faction: 'marquise', fromClearingId: a, toClearingId: b, count: 1 });
    expect(g.players.marquise.actionsRemaining).toBe(2);
    expect(g.players.marquise.marchMovesRemaining).toBe(1);
    g = act(g, { type: 'marquiseRecruit', faction: 'marquise' });
    expect(g.players.marquise.marchMovesRemaining).toBe(0);
    g = act(g, { type: 'move', faction: 'marquise', fromClearingId: a, toClearingId: b, count: 1 });
    expect(g.players.marquise.actionsRemaining).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Eyrie Dynasties
// ---------------------------------------------------------------------------------------------

describe('Eyrie Dynasties', () => {
  function eyrieDaylight(leader: EyrieLeaderId = 'commander') {
    const g = game(['eyrie', 'marquise', 'alliance'], { leader });
    setTurn(g, 'eyrie', 'daylight');
    g.players.eyrie.decreeResolved = { recruit: [], move: [], battle: [], build: [] };
    return g;
  }

  it('rejects malformed Decree input instead of falling into turmoil (7.7)', () => {
    const g = eyrieDaylight('commander'); // viziers on Move and Battle
    const opts = eyrieDecreeOptions(g, g.players.eyrie, 'move', 'vizier_1');
    expect(opts.length).toBeGreaterThan(0);
    const from = opts[0]!.clearingId;
    const bad: Action[] = [
      { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'move', cardId: 'vizier_1', clearingId: from, toClearingId: opts[0]!.toClearingId, count: 0 },
      { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'move', cardId: 'vizier_1', clearingId: from },
      { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'battle', cardId: 'vizier_2', clearingId: from, defender: 'marquise' },
      { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'move', cardId: 'not_a_card', clearingId: from, toClearingId: opts[0]!.toClearingId },
    ];
    for (const a of bad) expect(() => act(g, a)).toThrow();
    // ending Daylight while the Decree can be resolved is refused, too
    expect(() => act(g, { type: 'endPhase', faction: 'eyrie' })).toThrow(/must resolve/);
    expect(g.players.eyrie.eyrieLeader).toBe('commander');
  });

  it('Decree moves use moveWarriors: Ferry and Outrage apply (X1, X8)', () => {
    let g = eyrieDaylight('commander');
    emptyBoard(g);
    const { a, b } = adjacentPair(g);
    g.clearings[a]!.warriors.eyrie = 3;
    g.clearings[a]!.buildings.push({ id: 'roost', owner: 'eyrie', type: 'roost' });
    g.players.eyrie.roostsBuilt = 1;
    g.clearings[b]!.tokens.push({ id: 'sym', owner: 'alliance', type: 'sympathy' });
    g.players.eyrie.hand = [];
    const supportersBefore = g.players.alliance.supporters.length;
    g = act(g, { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'move', cardId: 'vizier_1', clearingId: a, toClearingId: b, count: 2 });
    expect(g.clearings[b]!.warriors.eyrie).toBe(2);
    // no matching cards: the Alliance draws a supporter from the deck (8.2.6)
    expect(g.players.alliance.supporters.length).toBe(supportersBefore + 1);
  });

  it('turmoil only when a card truly cannot be resolved; the player chooses the new leader (7.7.3)', () => {
    let g = eyrieDaylight('commander');
    for (const c of Object.values(g.clearings)) {
      g.players.eyrie.warriorsInSupply += c.warriors.eyrie ?? 0;
      c.warriors.eyrie = 0;
    }
    g.players.eyrie.vp = 5;
    const vpBefore = g.players.eyrie.vp;
    g = act(g, { type: 'endPhase', faction: 'eyrie' });
    expect(g.players.eyrie.vp).toBe(vpBefore - 2); // Humiliate: two bird viziers
    const prompt = g.pendingPrompts[0]!;
    expect(prompt.kind).toBe('eyrieDepose');
    expect(prompt.options!.map((o) => o.key).sort()).toEqual(['builder', 'charismatic', 'despot']);
    g = act(g, { type: 'answerPrompt', faction: 'eyrie', choice: 'charismatic' });
    expect(g.players.eyrie.eyrieLeader).toBe('charismatic');
    expect(g.players.eyrie.decree.recruit).toContain('vizier_1');
    expect(g.players.eyrie.decree.battle).toContain('vizier_2');
    expect(g.players.eyrie.availableLeaders).not.toContain('commander');
    expect(g.turnPhase === 'evening' || g.factions[g.activePlayerIndex] !== 'eyrie').toBe(true);
  });

  it('A New Clutch flips all leaders face up, including the deposed one (7.7.3.I)', () => {
    let g = eyrieDaylight('despot');
    g.players.eyrie.availableLeaders = [];
    for (const c of Object.values(g.clearings)) {
      g.players.eyrie.warriorsInSupply += c.warriors.eyrie ?? 0;
      c.warriors.eyrie = 0;
    }
    g = act(g, { type: 'endPhase', faction: 'eyrie' });
    expect(g.pendingPrompts[0]!.options!.map((o) => o.key).sort()).toEqual(['builder', 'charismatic', 'commander', 'despot']);
    g = act(g, { type: 'answerPrompt', faction: 'eyrie', choice: 'despot' });
    expect(g.players.eyrie.eyrieLeader).toBe('despot');
  });

  it('eyrieChooseLeader is refused while a leader is in place', () => {
    const g = eyrieDaylight('commander');
    expect(() => act(g, { type: 'eyrieChooseLeader', faction: 'eyrie', leader: 'builder' })).toThrow(/7\.7\.3/);
  });

  it('Decree battle resolves through startBattle and Daylight ends once the Decree is done', () => {
    let g = eyrieDaylight('commander');
    emptyBoard(g);
    const { a } = adjacentPair(g);
    g.players.eyrie.decree = { recruit: [], move: [], battle: ['vizier_2'], build: [] };
    g.clearings[a]!.warriors.eyrie = 3;
    g.clearings[a]!.warriors.marquise = 1;
    g.players.marquise.hand = [];
    g.players.marquise.seatKind = 'ai';
    g = act(g, { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'battle', cardId: 'vizier_2', clearingId: a, defender: 'marquise' });
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[a]!.warriors.marquise ?? 0).toBe(0); // commander + defenseless hits
    expect(g.turnPhase === 'evening' || g.factions[g.activePlayerIndex] !== 'eyrie').toBe(true);
  });

  it('A New Roost happens after adding to the Decree, at a clearing of the player\'s choice (7.4.3)', () => {
    let g = game(['eyrie', 'marquise']);
    emptyBoard(g);
    setTurn(g, 'eyrie', 'birdsong');
    g.players.eyrie.decreeCardsAddedThisTurn = 0;
    const card = g.players.eyrie.hand[0]!;
    g = act(g, { type: 'eyrieAddToDecree', faction: 'eyrie', cardId: card, column: 'recruit' });
    g = act(g, { type: 'endPhase', faction: 'eyrie' });
    const prompt = g.pendingPrompts[0]!;
    expect(prompt.kind).toBe('eyrieNewRoost');
    const pick = Number(prompt.options![1]!.key);
    g = act(g, { type: 'answerPrompt', faction: 'eyrie', choice: String(pick) });
    expect(g.clearings[pick]!.buildings.some((b) => b.type === 'roost')).toBe(true);
    expect(g.clearings[pick]!.warriors.eyrie).toBe(3);
    expect(g.players.eyrie.roostsBuilt).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Woodland Alliance
// ---------------------------------------------------------------------------------------------

describe('Woodland Alliance', () => {
  function allianceBirdsong() {
    const g = game(['alliance', 'marquise', 'eyrie']);
    emptyBoard(g);
    setTurn(g, 'alliance', 'birdsong');
    g.players.alliance.allianceSpreadThisTurn = false;
    return g;
  }

  it('Revolt removes enemy buildings first, so full slots do not block it (8.4.1.III)', () => {
    let g = allianceBirdsong();
    const c = Object.values(g.clearings).find((x) => x.slots === 1 && x.ruinItems.length === 0)!;
    c.tokens.push({ id: 'sym', owner: 'alliance', type: 'sympathy' });
    g.players.alliance.sympathyPlaced = 1;
    c.buildings.push({ id: 'saw', owner: 'marquise', type: 'sawmill' });
    g.players.marquise.sawmillsBuilt = 1;
    c.warriors.marquise = 2;
    g.players.alliance.supporters = ['std_ambush_bird_1', 'std_ambush_bird_2'];
    g = act(g, { type: 'allianceRevolt', faction: 'alliance', clearingId: c.id, supporterIds: ['std_ambush_bird_1', 'std_ambush_bird_2'] });
    expect(c.id && g.clearings[c.id]!.buildings.map((b) => b.type)).toEqual([`base_${getClearingSuits(g, c.id)[0]}`]);
    expect(g.clearings[c.id]!.warriors.marquise ?? 0).toBe(0);
    expect(g.players.alliance.vp).toBe(1);
    expect(g.players.alliance.officers).toBe(1);
  });

  it('Spread Sympathy rejects duplicate supporters and non-adjacent clearings (8.4.2)', () => {
    const g = allianceBirdsong();
    const { a, far } = adjacentPair(g);
    g.clearings[a]!.tokens.push({ id: 'sym', owner: 'alliance', type: 'sympathy' });
    g.players.alliance.sympathyPlaced = 1;
    // Every clearing adjacent to `a` is sympathetic too: the Law still requires adjacency.
    for (const adj of getAdjacentClearings(g, a)) g.clearings[adj]!.tokens.push({ id: `sym${adj}`, owner: 'alliance', type: 'sympathy' });
    g.players.alliance.supporters = ['std_ambush_bird_1', 'std_ambush_bird_2', 'std_royal_claim'];
    const nonAdjacent = Object.values(g.clearings).find(
      (c) => !c.tokens.length && !Object.values(g.clearings).some((s) => s.tokens.length && getAdjacentClearings(g, s.id).includes(c.id)),
    );
    if (nonAdjacent) {
      expect(() =>
        act(g, { type: 'allianceSpreadSympathy', faction: 'alliance', clearingId: nonAdjacent.id, supporterIds: ['std_royal_claim'] }),
      ).toThrow(/adjacent/);
    }
    // duplicate supporter ids (cost 2 at the 4th+ token)
    g.players.alliance.sympathyPlaced = 3;
    const target = Object.values(g.clearings).find(
      (c) => !c.tokens.length && Object.values(g.clearings).some((s) => s.tokens.length && getAdjacentClearings(g, s.id).includes(c.id)),
    )!;
    expect(() =>
      act(g, { type: 'allianceSpreadSympathy', faction: 'alliance', clearingId: target.id, supporterIds: ['std_royal_claim', 'std_royal_claim'] }),
    ).toThrow(/once/);
    void far;
  });

  it('Revolt cannot follow Spread Sympathy in the same Birdsong (8.4)', () => {
    let g = allianceBirdsong();
    const { a, b } = adjacentPair(g);
    g.clearings[a]!.tokens.push({ id: 'sym', owner: 'alliance', type: 'sympathy' });
    g.players.alliance.sympathyPlaced = 1;
    g.players.alliance.supporters = ['std_ambush_bird_1', 'std_ambush_bird_2', 'std_royal_claim'];
    g = act(g, { type: 'allianceSpreadSympathy', faction: 'alliance', clearingId: b, supporterIds: ['std_royal_claim'] });
    expect(() =>
      act(g, { type: 'allianceRevolt', faction: 'alliance', clearingId: a, supporterIds: ['std_ambush_bird_1', 'std_ambush_bird_2'] }),
    ).toThrow(/before Spread/);
  });

  it('losing the last base lets the Alliance choose which supporters to keep (8.2.4)', () => {
    let g = game(['marquise', 'alliance']);
    emptyBoard(g);
    const { a } = adjacentPair(g);
    const suit = getClearingSuits(g, a)[0]!;
    g.clearings[a]!.buildings.push({ id: 'base', owner: 'alliance', type: `base_${suit}` as 'base_fox' });
    g.players.alliance.basesBuilt[suit as 'fox'] = true;
    const other = (['fox', 'rabbit', 'mouse'] as const).find((s) => s !== suit)!;
    const sups: string[] = [];
    for (let i = 0; i < 7; i++) sups.push(cardOfSuit(g, other, sups));
    g.players.alliance.supporters = sups;
    g.clearings[a]!.warriors.marquise = 3;
    g.players.marquise.actionsRemaining = 3;
    g.players.alliance.hand = [];
    g = act(g, { type: 'battle', faction: 'marquise', clearingId: a, defender: 'alliance' });
    while (g.pendingPrompts.length > 0 && g.pendingPrompts[0]!.kind !== 'allianceDiscardSupporters') {
      const pr = g.pendingPrompts[0]!;
      g = act(g, { type: 'answerPrompt', faction: pr.faction, choice: pr.defaultChoice ?? pr.options![0]!.key });
    }
    expect(g.players.alliance.basesBuilt[suit as 'fox']).toBe(false); // defenseless: at least one hit
    expect(g.pendingPrompts[0]?.kind).toBe('allianceDiscardSupporters');
    const keepLast = sups[6]!;
    g = act(g, { type: 'answerPrompt', faction: 'alliance', choice: sups[0]! });
    g = act(g, { type: 'answerPrompt', faction: 'alliance', choice: sups[1]! });
    expect(g.players.alliance.supporters.length).toBe(5);
    expect(g.players.alliance.supporters).toContain(keepLast);
  });

  it('a human Vagabond chooses the three items Full Removal damages during a Revolt (9.2.2.I)', () => {
    let g = game(['alliance', 'vagabond', 'marquise']);
    emptyBoard(g);
    setTurn(g, 'alliance', 'birdsong');
    const { a } = adjacentPair(g);
    g.clearings[a]!.tokens.push({ id: 'sym', owner: 'alliance', type: 'sympathy' });
    g.players.alliance.sympathyPlaced = 1;
    g.players.alliance.supporters = ['std_ambush_bird_1', 'std_ambush_bird_2'];
    g.players.vagabond.vagabondClearingOrForest = String(a);
    setItems(g, 'vagabond', ['boot', 'sword', 'torch', 'hammer', ['crossbow', 'exhausted']]);
    g = act(g, { type: 'allianceRevolt', faction: 'alliance', clearingId: a, supporterIds: ['std_ambush_bird_1', 'std_ambush_bird_2'] });
    expect(g.pendingPrompts[0]?.kind).toBe('vagabondFullRemovalDamage');
    for (const pick of ['boot:ready', 'torch:ready', 'hammer:ready']) {
      g = act(g, { type: 'answerPrompt', faction: 'vagabond', choice: pick });
    }
    const dmg = g.players.vagabond.vagabondItems.filter((it) => it.damaged).map((it) => it.type).sort();
    expect(dmg).toEqual(['boot', 'hammer', 'torch']);
    expect(g.clearings[a]!.buildings.some((b) => b.owner === 'alliance')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Vagabond
// ---------------------------------------------------------------------------------------------

describe('Vagabond', () => {
  function vbDaylight(char: VagabondCharacterId, extra: FactionId[] = ['marquise']) {
    const g = game(['vagabond', ...extra], { chars: { vagabond: char } });
    setTurn(g, 'vagabond', 'daylight');
    return g;
  }

  it('Slip only moves to an adjacent clearing or forest (9.4.2)', () => {
    const g = game(['vagabond', 'marquise']);
    setTurn(g, 'vagabond', 'birdsong');
    const forest = Object.values(g.forests)[0]!;
    g.players.vagabond.vagabondClearingOrForest = forest.id;
    const notAdj = Object.values(g.clearings).find((c) => !forest.adjacentClearings.includes(c.id))!;
    expect(() => act(g, { type: 'vagabondSlip', faction: 'vagabond', toId: String(notAdj.id) })).toThrow(/adjacent/);
    expect(() => act(g, { type: 'vagabondSlip', faction: 'vagabond', toId: 'nowhere' })).toThrow();
    const ok = act(g, { type: 'vagabondSlip', faction: 'vagabond', toId: String(forest.adjacentClearings[0]) });
    expect(ok.players.vagabond.vagabondClearingOrForest).toBe(String(forest.adjacentClearings[0]));
    if (forest.adjacentForests[0]) {
      expect(act(g, { type: 'vagabondSlip', faction: 'vagabond', toId: forest.adjacentForests[0] }).players.vagabond.vagabondClearingOrForest).toBe(
        forest.adjacentForests[0],
      );
    }
  });

  it('forest Rest repairs damaged items only, then Evening draws and checks the item limit (9.6)', () => {
    let g = vbDaylight('thief');
    g.players.vagabond.vagabondClearingOrForest = Object.keys(g.forests)[0]!;
    setItems(g, 'vagabond', [['boot', 'both'], ['sword', 'exhausted'], 'torch']);
    const hand = g.players.vagabond.hand.length;
    g = act(g, { type: 'endPhase', faction: 'vagabond' });
    const items = g.players.vagabond.vagabondItems;
    expect(items.find((it) => it.type === 'boot')).toMatchObject({ damaged: false, exhausted: false });
    expect(items.find((it) => it.type === 'sword')!.exhausted).toBe(true); // not refreshed by Rest
    expect(g.players.vagabond.hand.length).toBe(Math.min(5, hand + 1));
  });

  it('item limit: a human chooses which items to remove (9.6.4)', () => {
    let g = vbDaylight('thief');
    g.players.vagabond.vagabondClearingOrForest = String(adjacentPair(g).a);
    setItems(g, 'vagabond', ['boot', 'boot', 'sword', 'torch', 'hammer', 'crossbow', ['sword', 'damaged'], ['torch', 'exhausted']]);
    expect(vagabondItemLoad(g.players.vagabond)).toEqual({ count: 8, limit: 6 });
    g.players.vagabond.hand = [];
    g = act(g, { type: 'endPhase', faction: 'vagabond' });
    expect(g.pendingPrompts[0]?.kind).toBe('vagabondDiscardItems');
    g = act(g, { type: 'answerPrompt', faction: 'vagabond', choice: 'boot:ready' });
    g = act(g, { type: 'answerPrompt', faction: 'vagabond', choice: 'hammer:ready' });
    const types = g.players.vagabond.vagabondItems.map((it) => it.type).sort();
    expect(types).toEqual(['boot', 'crossbow', 'sword', 'sword', 'torch', 'torch']);
    expect(g.factions[g.activePlayerIndex]).toBe('marquise');
  });

  it('Refresh: a human picks the items when more are exhausted than the budget (9.4.1)', () => {
    let g = vbDaylight('thief');
    setItems(g, 'vagabond', [
      ['boot', 'exhausted'],
      ['sword', 'exhausted'],
      ['torch', 'exhausted'],
      ['hammer', 'exhausted'],
      ['crossbow', 'exhausted'],
    ]);
    setTurn(g, 'vagabond', 'birdsong');
    startTurnPhase(g, 'birdsong');
    expect(g.pendingPrompts[0]?.kind).toBe('vagabondRefresh');
    for (const pick of ['crossbow', 'hammer', 'torch']) g = act(g, { type: 'answerPrompt', faction: 'vagabond', choice: pick });
    const ready = g.players.vagabond.vagabondItems.filter((it) => !it.exhausted).map((it) => it.type).sort();
    expect(ready).toEqual(['crossbow', 'hammer', 'torch']);
  });

  it('Aid may take no item; a named item must exist (9.5.4)', () => {
    const g = vbDaylight('thief');
    const cid = Object.values(g.clearings).find((c) => (c.warriors.marquise ?? 0) > 0)!.id;
    g.players.vagabond.vagabondClearingOrForest = String(cid);
    g.players.marquise.craftedItems = ['boot'];
    const card = cardOfSuit(g, getClearingSuits(g, cid)[0]!);
    giveCard(g, 'vagabond', card);
    const item = g.players.vagabond.vagabondItems.find((it) => it.type === 'tea')!;
    expect(() =>
      act(g, { type: 'vagabondAid', faction: 'vagabond', targetFaction: 'marquise', cardId: card, exhaustItemId: item.id, takeItem: 'sword' }),
    ).toThrow(/no sword/);
    const g2 = act(g, { type: 'vagabondAid', faction: 'vagabond', targetFaction: 'marquise', cardId: card, exhaustItemId: item.id, declineItem: true });
    expect(g2.players.marquise.craftedItems).toEqual(['boot']);
    expect(g2.players.vagabond.relationships.marquise).toBe(1);
  });

  it('Strike: pieceKind is honoured and only enemies can be struck (9.5.6)', () => {
    const g = vbDaylight('ranger');
    emptyBoard(g);
    const { a } = adjacentPair(g);
    g.players.vagabond.vagabondClearingOrForest = String(a);
    g.clearings[a]!.warriors.marquise = 1;
    g.clearings[a]!.buildings.push({ id: 'saw', owner: 'marquise', type: 'sawmill' });
    g.players.marquise.sawmillsBuilt = 1;
    expect(() => act(g, { type: 'vagabondStrike', faction: 'vagabond', targetFaction: 'marquise', pieceKind: 'building' })).toThrow(/warrior/);
    expect(() => act(g, { type: 'vagabondStrike', faction: 'vagabond', targetFaction: 'vagabond', pieceKind: 'warrior' })).toThrow(/enemy/);
    g.clearings[a]!.warriors.marquise = 0;
    const g2 = act(g, { type: 'vagabondStrike', faction: 'vagabond', targetFaction: 'marquise', pieceKind: 'building' });
    expect(g2.clearings[a]!.buildings.length).toBe(0);
    expect(g2.players.vagabond.vp).toBe(1);
  });

  it('Tinker takes the chosen discard; Thief needs a target with pieces in the clearing (V.1, V.2)', () => {
    const g = vbDaylight('tinker');
    emptyBoard(g);
    const { a, far } = adjacentPair(g);
    g.players.vagabond.vagabondClearingOrForest = String(a);
    const suit = getClearingSuits(g, a)[0]!;
    const c1 = cardOfSuit(g, suit);
    const c2 = cardOfSuit(g, suit, [c1]);
    for (const cid of [c1, c2]) {
      giveCard(g, 'marquise', cid);
      g.players.marquise.hand.splice(g.players.marquise.hand.indexOf(cid), 1);
      g.discardPile.push(cid);
    }
    const g2 = act(g, { type: 'vagabondSpecial', faction: 'vagabond', cardId: c2 });
    expect(g2.players.vagabond.hand).toContain(c2);
    expect(g2.discardPile).toContain(c1);

    const t = vbDaylight('thief');
    emptyBoard(t);
    t.players.vagabond.vagabondClearingOrForest = String(a);
    t.clearings[far]!.warriors.marquise = 1;
    expect(() => act(t, { type: 'vagabondSpecial', faction: 'vagabond', targetFaction: 'marquise' })).toThrow(/V\.1\.2/);
  });

  it('specials are Daylight actions (9.5.9) and abilities without an action are refused', () => {
    const g = game(['vagabond', 'marquise'], { chars: { vagabond: 'ranger' } });
    setTurn(g, 'vagabond', 'birdsong');
    expect(() => act(g, { type: 'vagabondSpecial', faction: 'vagabond' })).toThrow(/Daylight/);
    for (const char of ['ronin', 'arbiter', 'jailor', 'cheat', 'adventurer'] as const) {
      const d = vbDaylight(char);
      const torchesBefore = d.players.vagabond.vagabondItems.filter((it) => it.exhausted).length;
      expect(() => act(d, { type: 'vagabondSpecial', faction: 'vagabond' })).toThrow();
      expect(d.players.vagabond.vagabondItems.filter((it) => it.exhausted).length).toBe(torchesBefore);
    }
  });

  it('Ranger Hideout repairs the chosen items and ends Daylight (V.3.2)', () => {
    let g = vbDaylight('ranger');
    g.players.vagabond.vagabondClearingOrForest = String(adjacentPair(g).a); // not in a forest (no Rest)
    const items = setItems(g, 'vagabond', ['torch', ['boot', 'damaged'], ['sword', 'damaged'], ['crossbow', 'damaged'], ['hammer', 'damaged']]);
    g = act(g, { type: 'vagabondSpecial', faction: 'vagabond', itemIds: [items[1]!.id, items[4]!.id] });
    const fixed = g.players.vagabond.vagabondItems.filter((it) => !it.damaged).map((it) => it.type).sort();
    expect(fixed).toEqual(['boot', 'hammer', 'torch']);
    expect(g.turnPhase === 'evening' || g.factions[g.activePlayerIndex] !== 'vagabond').toBe(true);
  });

  it('Gladiator Duel damages the chosen item and does not make the target Hostile (V.11.2)', () => {
    const g = vbDaylight('gladiator');
    emptyBoard(g);
    const { a } = adjacentPair(g);
    g.players.vagabond.vagabondClearingOrForest = String(a);
    g.clearings[a]!.warriors.marquise = 2;
    const items = setItems(g, 'vagabond', ['boot', 'torch', 'hammer']);
    const g2 = act(g, { type: 'vagabondSpecial', faction: 'vagabond', targetFaction: 'marquise', itemId: items[2]!.id });
    expect(g2.clearings[a]!.warriors.marquise).toBe(1);
    expect(g2.players.vagabond.vagabondItems.find((it) => it.type === 'hammer')).toMatchObject({ damaged: true, exhausted: true });
    expect(g2.players.vagabond.relationships.marquise).toBe(0);
  });

  it('Adventurer Improvise replaces only one listed item; Cheat Con reshuffles the quest (V.7.2, V.10.2)', () => {
    const g = vbDaylight('adventurer');
    const qid = g.activeQuests[0]!;
    const qDef = ALL_QUESTS[qid]!;
    g.players.vagabond.vagabondClearingOrForest = String(clearingOfSuit(g, qDef.suit));
    const other = (['boot', 'sword', 'torch', 'hammer', 'crossbow', 'tea', 'coins', 'bag'] as ItemType[]).filter((t) => !qDef.items.includes(t));
    const items = setItems(g, 'vagabond', [other[0]!, other[1]!, qDef.items[0]]);
    expect(() =>
      act(g, { type: 'vagabondQuest', faction: 'vagabond', questId: qid, itemIds: [items[0]!.id, items[1]!.id], reward: 'vp' }),
    ).toThrow(/only one/);
    const ok = act(g, { type: 'vagabondQuest', faction: 'vagabond', questId: qid, itemIds: [items[2]!.id, items[0]!.id], reward: 'vp' });
    expect(ok.players.vagabond.vagabondItems.find((it) => it.id === items[0]!.id)).toMatchObject({ damaged: true, exhausted: true });

    const c = vbDaylight('cheat');
    const cq = c.activeQuests[0]!;
    const cDef = ALL_QUESTS[cq]!;
    c.players.vagabond.vagabondClearingOrForest = String(clearingOfSuit(c, cDef.suit));
    const cOther = (['boot', 'sword', 'torch', 'hammer', 'crossbow', 'tea', 'coins', 'bag'] as ItemType[]).filter((t) => !cDef.items.includes(t));
    const ci = setItems(c, 'vagabond', [cOther[0]!, cOther[1]!]);
    const deckBefore = c.questDeck.length;
    const con = act(c, { type: 'vagabondQuest', faction: 'vagabond', questId: cq, itemIds: [ci[0]!.id, ci[1]!.id], reward: 'vp' });
    expect(con.players.vagabond.completedQuests).not.toContain(cq);
    expect(con.questDeck).toContain(cq);
    expect(con.questDeck.length).toBe(deckBefore); // one drawn, one shuffled in
    expect(con.players.vagabond.vp).toBe(1);
  });

  it('Jailor Coerce spends a matching card instead of an item, once per turn, then loses 1 VP (V.12.2)', () => {
    const g = vbDaylight('jailor');
    emptyBoard(g);
    const { a, b } = adjacentPair(g);
    g.players.vagabond.vagabondClearingOrForest = String(a);
    g.players.vagabond.vp = 3;
    setItems(g, 'vagabond', [['boot', 'exhausted'], 'crossbow', 'torch']);
    const card = cardOfSuit(g, getClearingSuits(g, a)[0]!);
    giveCard(g, 'vagabond', card);
    const g2 = act(g, { type: 'vagabondMove', faction: 'vagabond', toClearingId: b, coerceCardId: card });
    expect(g2.players.vagabond.vagabondClearingOrForest).toBe(String(b));
    expect(g2.players.vagabond.vp).toBe(2);
    expect(g2.discardPile).toContain(card);
    const card2 = cardOfSuit(g2, getClearingSuits(g2, b)[0]!, [card]);
    giveCard(g2, 'vagabond', card2);
    expect(() => act(g2, { type: 'vagabondMove', faction: 'vagabond', toClearingId: a, coerceCardId: card2 })).toThrow(/once per turn/);
  });

  it('two Vagabonds: Explore lets the Vagabond pick the item, never a duplicate "R" item (9.7.3)', () => {
    const g = game(['vagabond', 'vagabond2', 'marquise'], { chars: { vagabond: 'thief', vagabond2: 'tinker' } });
    setTurn(g, 'vagabond', 'daylight');
    const ruin = Object.values(g.clearings).find((c) => c.ruinItems.length > 0)!;
    ruin.ruinItems = ['sword', 'bag'];
    g.players.vagabond.vagabondClearingOrForest = String(ruin.id);
    setItems(g, 'vagabond', ['torch', 'torch']);
    g.players.vagabond.vagabondItems.push({ id: 'r_bag', type: 'bag', exhausted: false, damaged: false, origin: 'R' });
    expect(() => act(g, { type: 'vagabondExplore', faction: 'vagabond', itemType: 'bag' })).toThrow(/9\.7\.3/);
    const g2 = act(g, { type: 'vagabondExplore', faction: 'vagabond', itemType: 'sword' });
    expect(g2.clearings[ruin.id]!.ruinItems).toEqual(['bag']);
    // exploring a ruin that only holds a forbidden item exhausts the torch but takes nothing (no VP)
    const g3 = act(g2, { type: 'vagabondExplore', faction: 'vagabond' });
    expect(g3.clearings[ruin.id]!.ruinItems).toEqual(['bag']);
    expect(g3.players.vagabond.vp).toBe(g2.players.vagabond.vp);
  });

  it('Allied warriors moving with the Vagabond go through moveWarriors: the ally pays Outrage (9.2.9.IIb, 8.2.6)', () => {
    const g = game(['vagabond', 'marquise', 'alliance']);
    emptyBoard(g);
    setTurn(g, 'vagabond', 'daylight');
    const { a, b } = adjacentPair(g);
    g.players.vagabond.vagabondClearingOrForest = String(a);
    g.players.vagabond.relationships.marquise = 3;
    g.clearings[a]!.warriors.marquise = 3;
    g.clearings[b]!.tokens.push({ id: 'sym', owner: 'alliance', type: 'sympathy' });
    g.players.marquise.hand = [];
    const sup = g.players.alliance.supporters.length;
    expect(() => act(g, { type: 'vagabondMove', faction: 'vagabond', toClearingId: b, alliedFaction: 'alliance', alliedCount: 1 })).toThrow(/Allied/);
    const g2 = act(g, { type: 'vagabondMove', faction: 'vagabond', toClearingId: b, alliedFaction: 'marquise', alliedCount: 2 });
    expect(g2.clearings[b]!.warriors.marquise).toBe(2);
    expect(g2.players.alliance.supporters.length).toBe(sup + 1);
  });

  it('the Vagabond can take the Ferry (M.3.5)', () => {
    const g = game(['vagabond', 'marquise'], { mapId: 'lake' });
    setTurn(g, 'vagabond', 'daylight');
    const ferry = g.ferryClearingId!;
    const dest = Object.values(g.clearings).find((c) => c.isCoastal && c.id !== ferry && !getAdjacentClearings(g, ferry, 'vagabond').includes(c.id))!;
    g.players.vagabond.vagabondClearingOrForest = String(ferry);
    expect(() => act(g, { type: 'vagabondMove', faction: 'vagabond', toClearingId: dest.id })).toThrow();
    const hand = g.players.vagabond.hand.length;
    const g2 = act(g, { type: 'vagabondMove', faction: 'vagabond', toClearingId: dest.id, useFerry: true });
    expect(g2.ferryClearingId).toBe(dest.id);
    expect(g2.players.vagabond.hand.length).toBe(hand + 1);
  });
});

// ---------------------------------------------------------------------------------------------
// Self-play with the base factions (extra lineups / characters / leaders)
// ---------------------------------------------------------------------------------------------

function selfPlay(
  seats: { faction: FactionId; char?: VagabondCharacterId; leader?: EyrieLeaderId }[],
  mapId: MapId,
  seed: number,
  maxSteps = 700,
): { errors: string[]; state: GameState } {
  let state = createGame({
    seed,
    mapId,
    deckId: 'standard',
    seats: seats.map((s) => ({ faction: s.faction, name: s.faction, seatKind: 'ai', vagabondCharacter: s.char, eyrieLeader: s.leader })),
  });
  const start: Record<string, number> = {};
  for (const f of state.factions) start[f] = warriorTotal(state, f);
  const errors: string[] = [];
  let idle = 0;
  let last = '';
  for (let step = 0; step < maxSteps && state.phase !== 'gameOver'; step++) {
    const actor = waitingForFaction(state)!;
    const action = chooseAction(state, actor);
    if (!action) {
      errors.push(`step ${step}: no action for ${actor}`);
      break;
    }
    try {
      state = applyAction(state, action);
    } catch (e) {
      errors.push(`step ${step}: ${actor} ${action.type} threw: ${(e as Error).message}`);
      try {
        state = applyAction(state, { type: 'endPhase', faction: actor });
      } catch (e2) {
        errors.push(`step ${step}: ${actor} could not end ${state.turnPhase}: ${(e2 as Error).message}`);
        break;
      }
    }
    for (const f of state.factions) {
      if (f === 'vagabond' || f === 'vagabond2') continue;
      if (warriorTotal(state, f) !== start[f]) {
        errors.push(`step ${step}: ${f} warrior total changed (${action.type})`);
        start[f] = warriorTotal(state, f);
      }
    }
    const sig = `${state.turnNumber}|${state.activePlayerIndex}|${state.turnPhase}|${state.log.length}|${state.pendingPrompts.length}`;
    idle = sig === last ? idle + 1 : 0;
    last = sig;
    if (idle > 40) {
      errors.push(`step ${step}: stalled (${actor} in ${state.turnPhase})`);
      break;
    }
    if (errors.length > 10) break;
  }
  return { errors, state };
}

describe('base faction self-play', () => {
  const games: { map: MapId; seed: number; seats: { faction: FactionId; char?: VagabondCharacterId; leader?: EyrieLeaderId }[] }[] = [
    { map: 'autumn', seed: 21, seats: [{ faction: 'marquise' }, { faction: 'eyrie', leader: 'charismatic' }, { faction: 'alliance' }, { faction: 'vagabond', char: 'tinker' }] },
    { map: 'winter', seed: 22, seats: [{ faction: 'eyrie', leader: 'despot' }, { faction: 'alliance' }, { faction: 'vagabond', char: 'ranger' }, { faction: 'vagabond2', char: 'gladiator' }] },
    { map: 'lake', seed: 23, seats: [{ faction: 'marquise' }, { faction: 'riverfolk' }, { faction: 'vagabond', char: 'harrier' }, { faction: 'eyrie', leader: 'builder' }] },
    { map: 'mountain', seed: 24, seats: [{ faction: 'alliance' }, { faction: 'marquise' }, { faction: 'vagabond', char: 'jailor' }, { faction: 'corvid' }] },
    { map: 'autumn', seed: 25, seats: [{ faction: 'vagabond', char: 'adventurer' }, { faction: 'vagabond2', char: 'cheat' }, { faction: 'marquise' }, { faction: 'alliance' }] },
  ];
  for (const g of games) {
    it(`${g.map}: ${g.seats.map((s) => s.char ?? s.leader ?? s.faction).join(', ')}`, () => {
      const res = selfPlay(g.seats, g.map, g.seed);
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
