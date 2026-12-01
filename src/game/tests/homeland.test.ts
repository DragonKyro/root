// Homeland factions: Lilypad Diaspora (16), Twilight Council (17), Knaves of the Deepwood (18, App. K).
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, COUNCIL_INSPIRE_DRAW_ICONS } from '../cards';
import { applyAction, createGame } from '../engine';
import { MAP_SPECS } from '../maps';
import {
  canMoveBetween,
  drawCards,
  getClearingSuits,
  prefersPondDraw,
  removeAllEnemyPiecesInClearing,
  removeBuildingFromClearing,
  removeTokenFromClearing,
} from '../rules';
import { playSelfGame } from '../selfplay';
import type { Action, FactionId, GameState, MapId, SeatKind, TokenType, TurnPhase } from '../types';

function game(factions: FactionId[], seatKind: SeatKind = 'human'): GameState {
  const s = createGame({
    seed: 7,
    mapId: 'autumn',
    deckId: 'standard',
    seats: factions.map((f) => ({ faction: f, name: f, seatKind })),
  });
  // Empty board so each test places exactly what it needs.
  s.phase = 'playing';
  s.pendingPrompts = [];
  s.activeBattle = null;
  for (const c of Object.values(s.clearings)) {
    c.warriors = {};
    c.tokens = [];
    c.buildings = [];
    c.captains = [];
    c.ruinItems = [];
  }
  for (const f of Object.values(s.forests)) {
    f.captains = [];
    f.skunks = 0;
    f.prisoners = {};
  }
  for (const f of s.factions) s.players[f].hand = [];
  return s;
}

function setTurn(s: GameState, f: FactionId, phase: TurnPhase): void {
  s.activePlayerIndex = s.factions.indexOf(f);
  s.turnPhase = phase;
}

const act = (s: GameState, a: Action) => applyAction(s, a);
const tok = (s: GameState, cid: number, type: TokenType, owner: FactionId) =>
  s.clearings[cid]!.tokens.push({ id: `${type}_${cid}_${Math.random()}`, owner, type });
const paths = MAP_SPECS.autumn.paths;
/** Two clearings linked by a path. */
const [A, B] = paths[0]!;
/** A clearing linked (by path or river) to neither A nor B. */
const links = [...paths, ...MAP_SPECS.autumn.riverLinks];
const FAR = [...Array(12).keys()]
  .map((i) => i + 1)
  .find((c) => c !== A && c !== B && !links.some(([x, y]) => (x === c && (y === A || y === B)) || (y === c && (x === A || x === B))))!;

describe('Lilypad Diaspora', () => {
  it('cannot use the generic move or battle (16.5)', () => {
    const s = game(['diaspora', 'marquise']);
    setTurn(s, 'diaspora', 'daylight');
    s.clearings[A]!.warriors.diaspora = 3;
    s.clearings[A]!.warriors.marquise = 1;
    expect(() => act(s, { type: 'move', faction: 'diaspora', fromClearingId: A, toClearingId: B, count: 1 })).toThrow();
    expect(() => act(s, { type: 'battle', faction: 'diaspora', clearingId: A, defender: 'marquise' })).toThrow();
  });

  it('Settle validates moves: once per origin, legal adjacency, then places a Peaceful enclave (16.5.1)', () => {
    const s = game(['diaspora', 'marquise']);
    setTurn(s, 'diaspora', 'daylight');
    s.players.diaspora.actionsRemaining = 3;
    s.clearings[A]!.warriors.diaspora = 3;
    s.clearings[FAR]!.warriors.diaspora = 2;
    expect(() =>
      act(s, { type: 'diasporaSettle', faction: 'diaspora', clearingId: B, fromClearings: [{ fromId: A, count: 1 }, { fromId: A, count: 1 }], followUp: 'none' }),
    ).toThrow(/at most once/);
    expect(() =>
      act(s, { type: 'diasporaSettle', faction: 'diaspora', clearingId: B, fromClearings: [{ fromId: FAR, count: 1 }], followUp: 'none' }),
    ).toThrow(/cannot move/);
    expect(() =>
      act(s, { type: 'diasporaSettle', faction: 'diaspora', clearingId: B, fromClearings: [{ fromId: A, count: 4 }], followUp: 'none' }),
    ).toThrow(/invalid number/);
    const n = act(s, { type: 'diasporaSettle', faction: 'diaspora', clearingId: B, fromClearings: [{ fromId: A, count: 3 }], followUp: 'enclave' });
    expect(n.clearings[B]!.warriors.diaspora).toBe(3);
    expect(n.clearings[B]!.tokens.some((t) => t.type === 'enclave_peaceful')).toBe(true);
    expect(n.players.diaspora.actionsRemaining).toBe(2);
  });

  it('Settle refuses an enclave where the Diaspora does not rule', () => {
    const s = game(['diaspora', 'marquise']);
    setTurn(s, 'diaspora', 'daylight');
    s.players.diaspora.actionsRemaining = 3;
    s.clearings[A]!.warriors.diaspora = 1;
    s.clearings[B]!.warriors.marquise = 3;
    s.clearings[A]!.warriors.marquise = 0;
    expect(() =>
      act(s, { type: 'diasporaSettle', faction: 'diaspora', clearingId: B, fromClearings: [{ fromId: A, count: 1 }], followUp: 'enclave' }),
    ).toThrow(/rule/);
  });

  it('Retaliate battles at EACH Militant enclave even when the first pauses on an Ambush (16.6.1)', () => {
    const s = game(['diaspora', 'marquise']);
    setTurn(s, 'diaspora', 'daylight');
    for (const cid of [A, FAR]) {
      tok(s, cid, 'enclave_militant', 'diaspora');
      s.clearings[cid]!.warriors.diaspora = 2;
      s.clearings[cid]!.warriors.marquise = 1;
    }
    s.players.marquise.hand = ['std_ambush_bird_1', 'std_ambush_bird_2'];
    const first = Math.min(A, FAR);
    const second = Math.max(A, FAR);
    let n = act(s, { type: 'endPhase', faction: 'diaspora' });
    expect(n.turnPhase).toBe('evening');
    expect(n.pendingPrompts[0]?.kind).toBe('defenderAmbush');
    expect(n.activeBattle?.clearingId).toBe(first);
    n = act(n, { type: 'answerPrompt', faction: 'marquise', choice: 'decline' });
    // The second Retaliate battle starts after the first one ends.
    expect(n.activeBattle?.clearingId ?? n.pendingPrompts[0]?.clearingId).toBe(second);
  });

  it('Retaliate lets the Diaspora choose the defender when several enemies are there', () => {
    const s = game(['diaspora', 'marquise', 'council']);
    setTurn(s, 'diaspora', 'daylight');
    tok(s, A, 'enclave_militant', 'diaspora');
    s.clearings[A]!.warriors = { diaspora: 2, marquise: 1, council: 1 };
    const n = act(s, { type: 'endPhase', faction: 'diaspora' });
    const prompt = n.pendingPrompts[0]!;
    expect(prompt.kind).toBe('diasporaRetaliateDefender');
    expect(prompt.options!.map((o) => o.key).sort()).toEqual(['council', 'marquise']);
    const m = act(n, { type: 'answerPrompt', faction: 'diaspora', choice: 'council' });
    expect(m.log.some((l) => /Council|council/.test(l.text))).toBe(true);
  });

  it('Pond: taking the first card from the Pond is optional for every player (16.2.3.I)', () => {
    const s = game(['diaspora', 'marquise']);
    s.pondPile = ['frog_envoy_1'];
    const top = s.deck[0];
    expect(prefersPondDraw(s, 'marquise')).toBe(false);
    drawCards(s, 'marquise', 1);
    expect(s.players.marquise.hand).toEqual([top]);
    setTurn(s, 'marquise', 'birdsong');
    const n = act(s, { type: 'diasporaSetPondDraw', faction: 'marquise', enabled: true });
    drawCards(n, 'marquise', 2);
    expect(n.players.marquise.hand).toContain('frog_envoy_1');
    expect(n.pondPile).toEqual([]);
    const ai = game(['diaspora', 'marquise'], 'ai');
    expect(prefersPondDraw(ai, 'diaspora')).toBe(true);
    expect(prefersPondDraw(ai, 'marquise')).toBe(false);
  });

  it('Negotiations: an enemy flips a Militant enclave, giving the ruler a card, once per turn (16.2.6)', () => {
    const s = game(['diaspora', 'marquise']);
    setTurn(s, 'marquise', 'daylight');
    tok(s, A, 'enclave_militant', 'diaspora');
    tok(s, B, 'enclave_militant', 'diaspora');
    s.clearings[A]!.warriors = { diaspora: 2, marquise: 1 };
    s.clearings[B]!.warriors = { diaspora: 2, marquise: 1 };
    s.players.marquise.hand = ['std_item_bag_bird'];
    expect(() => act(s, { type: 'diasporaNegotiate', faction: 'marquise', clearingId: A })).toThrow(/give/);
    const n = act(s, { type: 'diasporaNegotiate', faction: 'marquise', clearingId: A, cardId: 'std_item_bag_bird' });
    expect(n.clearings[A]!.tokens.some((t) => t.type === 'enclave_peaceful')).toBe(true);
    expect(n.players.diaspora.hand).toContain('std_item_bag_bird');
    expect(() => act(n, { type: 'diasporaNegotiate', faction: 'marquise', clearingId: B })).toThrow(/once/);
  });

  it('Fears Come to Pass outside battle, but not at a Governing assembly (16.2.5, 17.2.3)', () => {
    const s = game(['diaspora', 'marquise', 'council']);
    for (const cid of [A, B, FAR]) tok(s, cid, 'enclave_peaceful', 'diaspora');
    s.clearings[B]!.warriors.marquise = 1;
    s.clearings[FAR]!.warriors.marquise = 1;
    tok(s, FAR, 'assembly_governing', 'council');
    removeTokenFromClearing(s, A, 0, 'marquise');
    expect(s.clearings[B]!.tokens.some((t) => t.type === 'enclave_militant')).toBe(true);
    expect(s.clearings[B]!.warriors.diaspora).toBe(1);
    expect(s.clearings[FAR]!.tokens.some((t) => t.type === 'enclave_peaceful')).toBe(true);
  });
});

describe('Twilight Council', () => {
  it('keeps a Daylight window after Sleep when something optional exists (17.5)', () => {
    const s = game(['council', 'marquise']);
    setTurn(s, 'council', 'birdsong');
    s.players.council.hand = ['std_item_bag_bird'];
    s.availableDominance = ['std_dom_fox'];
    const n = act(s, { type: 'endPhase', faction: 'council' });
    expect(n.turnPhase).toBe('daylight');
    const t = game(['council', 'marquise']);
    setTurn(t, 'council', 'birdsong');
    expect(act(t, { type: 'endPhase', faction: 'council' }).turnPhase).toBe('evening');
  });

  it('cannot use the generic move; Birdsong Move reveals a matching card and needs rule (17.4.1)', () => {
    const s = game(['council', 'marquise']);
    setTurn(s, 'council', 'birdsong');
    s.clearings[A]!.warriors.council = 3;
    s.players.council.hand = ['std_item_bag_bird'];
    const birdMove: Action = { type: 'councilBirdsongAct', faction: 'council', cardId: 'std_item_bag_bird', kind: 'move', clearingId: A, toClearingId: B, count: 2 };
    expect(() => act(s, { type: 'move', faction: 'council', fromClearingId: A, toClearingId: B, count: 1 })).toThrow();
    const n = act(s, birdMove);
    expect(n.clearings[B]!.warriors.council).toBe(2);
    expect(n.players.council.revealedCards).toEqual(['std_item_bag_bird']);
    const t = game(['council', 'marquise']);
    setTurn(t, 'council', 'birdsong');
    t.clearings[A]!.warriors = { council: 1, marquise: 2 };
    t.clearings[B]!.warriors = { marquise: 2 };
    t.players.council.hand = ['std_item_bag_bird'];
    expect(() => act(t, { ...birdMove, count: 1 })).toThrow(/cannot move/);
  });

  it('Entreat: an enemy closes a Governing assembly, the Council chooses Loyalists (17.2.4)', () => {
    const s = game(['council', 'marquise']);
    setTurn(s, 'marquise', 'daylight');
    tok(s, A, 'assembly_governing', 'council');
    tok(s, B, 'assembly_closed', 'council');
    s.players.council.loyalists = 2;
    s.players.council.warriorsInSupply -= 2;
    expect(() => act(s, { type: 'councilEntreat', faction: 'marquise', clearingId: B })).toThrow(/Governing/);
    const n = act(s, { type: 'councilEntreat', faction: 'marquise', clearingId: A });
    expect(n.clearings[A]!.tokens.some((t) => t.type === 'assembly_closed')).toBe(true);
    const prompt = n.pendingPrompts[0]!;
    expect(prompt.faction).toBe('council');
    expect(prompt.options!.map((o) => o.key)).toEqual(['gain', 'place_2', 'place_1', 'none']);
    const m = act(n, { type: 'answerPrompt', faction: 'council', choice: 'place_2' });
    expect(m.clearings[A]!.warriors.council).toBe(2);
    expect(m.players.council.loyalists).toBe(0);
  });

  it('Inspire draws per Assemblies-track icon only if nothing was crafted, and closes Convene (17.6.2)', () => {
    const s = game(['council', 'marquise']);
    setTurn(s, 'council', 'evening');
    for (const cid of [A, B, FAR]) tok(s, cid, 'assembly_closed', 'council');
    s.players.council.assembliesInSupply = 3;
    s.players.council.revealedCards = ['std_item_bag_bird'];
    const n = act(s, { type: 'councilInspireDraw', faction: 'council' });
    expect(n.players.council.hand.length).toBe(1 + COUNCIL_INSPIRE_DRAW_ICONS[3]);
    expect(n.players.council.revealedCards).toEqual([]);
    expect(() => act(n, { type: 'councilInspireDraw', faction: 'council' })).toThrow();
    const t = game(['council', 'marquise']);
    setTurn(t, 'council', 'evening');
    for (const cid of [A, B, FAR]) tok(t, cid, 'assembly_closed', 'council');
    t.players.council.assembliesInSupply = 3;
    t.clearings[A]!.tokens[0]!.craftedThisTurn = true;
    expect(act(t, { type: 'councilInspireDraw', faction: 'council' }).players.council.hand.length).toBe(0);
  });

  it('Banish passes the Council-chosen destination to the battle (17.6.1.I)', () => {
    const s = game(['council', 'marquise']);
    setTurn(s, 'council', 'evening');
    const suit = getClearingSuits(s, A).find((x) => x !== 'frog')!;
    const card = Object.values(ALL_CARDS).find((c) => c.deck === 'standard' && c.suit === suit && c.kind !== 'ambush')!;
    tok(s, A, 'assembly_closed', 'council');
    s.clearings[A]!.warriors = { council: 2, marquise: 2 };
    s.players.council.revealedCards = [card.id];
    s.players.marquise.hand = ['std_ambush_bird_1'];
    const banish: Action = { type: 'councilConvene', faction: 'council', cardId: card.id, kind: 'banish', clearingId: A, defender: 'marquise', banishDestinationId: FAR };
    expect(() => act(s, banish)).toThrow(/destination/);
    const n = act(s, { ...banish, banishDestinationId: B });
    expect(n.activeBattle?.banishMode).toBe(true);
    expect(n.activeBattle?.banishDestinationId).toBe(B);
  });

  it('Governors block enemy removal and flips outside battle (17.2.3)', () => {
    const s = game(['council', 'marquise', 'diaspora']);
    tok(s, A, 'assembly_governing', 'council');
    s.clearings[A]!.warriors.marquise = 2;
    s.clearings[A]!.buildings.push({ id: 'saw', owner: 'marquise', type: 'sawmill' });
    removeAllEnemyPiecesInClearing(s, A, 'diaspora');
    expect(s.clearings[A]!.warriors.marquise).toBe(2);
    expect(removeBuildingFromClearing(s, A, 0, 'diaspora')).toBeNull();
    expect(removeBuildingFromClearing(s, A, 0, 'diaspora', true)).toBe('sawmill');
    tok(s, A, 'enclave_peaceful', 'diaspora');
    s.clearings[A]!.warriors.diaspora = 1;
    setTurn(s, 'diaspora', 'daylight');
    s.players.diaspora.actionsRemaining = 3;
    expect(() => act(s, { type: 'diasporaProvoke', faction: 'diaspora', clearingId: A })).toThrow(/Governing/);
  });
});

describe('Knaves of the Deepwood', () => {
  function knaves(captain: 'ranger' | 'vagrant' | 'cheat' | 'harrier' | 'jailor' | 'thief' | 'tinker' = 'jailor') {
    const s = game(['knaves', 'marquise']);
    setTurn(s, 'knaves', 'daylight');
    const p = s.players.knaves;
    p.chosenCaptains = [captain, 'gladiator', 'scoundrel'].filter((c, i, a) => a.indexOf(c) === i) as typeof p.chosenCaptains;
    p.actingCaptain = captain;
    p.actionsRemaining = 4;
    p.stashItems = [];
    return s;
  }
  const forest = (s: GameState) => Object.values(s.forests)[0]!;

  it('item actions are tied to item types, with Ranger / Vagrant / Cheat exceptions (18.5.1.IV, K)', () => {
    const s = knaves('jailor');
    const f = forest(s);
    f.captains.push('jailor');
    s.players.knaves.stashItems = [{ id: 'bag', type: 'bag', faceUp: true }, { id: 'tea', type: 'tea', faceUp: true }];
    expect(() => act(s, { type: 'knavesItemAct', faction: 'knaves', itemId: 'bag', kind: 'dash', toClearingOrForest: String(f.adjacentClearings[0]) })).toThrow(/boot/);

    const v = knaves('vagrant');
    forest(v).captains.push('vagrant');
    v.players.knaves.stashItems = [{ id: 'bag', type: 'bag', faceUp: true }, { id: 'bag2', type: 'bag', faceUp: true }];
    const n = act(v, { type: 'knavesItemAct', faction: 'knaves', itemId: 'bag', kind: 'revel' });
    expect(forest(n).skunks).toBe(1);
    expect(() => act(n, { type: 'knavesItemAct', faction: 'knaves', itemId: 'bag2', kind: 'revel' })).toThrow();

    const c = knaves('cheat');
    forest(c).captains.push('cheat');
    c.players.knaves.stashItems = [{ id: 'bag', type: 'bag', faceUp: true }, { id: 'tea', type: 'tea', faceUp: true }];
    const to = String(forest(c).adjacentClearings[0]);
    const m = act(c, { type: 'knavesItemAct', faction: 'knaves', itemId: 'bag', secondItemId: 'tea', kind: 'dash', toClearingOrForest: to });
    expect(m.clearings[Number(to)]!.captains).toContain('cheat');
    expect(m.players.knaves.stashItems.every((it) => !it.faceUp)).toBe(true);
  });

  it('moves in/out of forests ignore rule, clearing-to-clearing needs rule (18.2.4)', () => {
    const s = knaves();
    const f = Object.values(s.forests).find((x) => x.adjacentClearings.includes(A) && x.adjacentClearings.length > 1)!;
    f.captains.push('jailor');
    s.clearings[A]!.warriors.marquise = 2;
    s.clearings[B]!.warriors.marquise = 2;
    expect(canMoveBetween(s, 'knaves', A, B)).toBe(false);
    const n = act(s, { type: 'knavesMove', faction: 'knaves', to: String(A) });
    expect(n.clearings[A]!.captains).toContain('jailor');
    expect(() => act(n, { type: 'knavesMove', faction: 'knaves', to: String(B) })).toThrow(/rule/);
    expect(() => act(n, { type: 'move', faction: 'knaves', fromClearingId: A, toClearingId: B, count: 1 })).toThrow();
    const back = act(n, { type: 'knavesMove', faction: 'knaves', to: f.id });
    expect(back.forests[f.id]!.captains).toContain('jailor');
    expect(back.players.knaves.actionsRemaining).toBe(2);
  });

  it("battles only in the Acting Captain's clearing (18.5.1.II)", () => {
    const s = knaves();
    s.clearings[A]!.captains.push('jailor');
    s.clearings[B]!.warriors = { knaves: 2, marquise: 1 };
    s.clearings[A]!.warriors.marquise = 1;
    expect(() => act(s, { type: 'battle', faction: 'knaves', clearingId: B, defender: 'marquise' })).toThrow(/Acting Captain/);
    expect(act(s, { type: 'battle', faction: 'knaves', clearingId: A, defender: 'marquise' }).players.knaves.actionsRemaining).toBe(3);
  });

  it('Dash: up to two adjacent moves ignoring rule with Skunks; Harrier three (18.5.1.IV.a, K.8.2)', () => {
    const s = knaves();
    const f = Object.values(s.forests).find((x) => x.adjacentClearings.includes(A))!;
    f.captains.push('jailor');
    f.skunks = 1;
    s.clearings[A]!.warriors.marquise = 3;
    s.clearings[B]!.warriors.marquise = 3;
    s.players.knaves.stashItems = [{ id: 'boot', type: 'boot', faceUp: true }];
    const dash: Action = { type: 'knavesItemAct', faction: 'knaves', itemId: 'boot', kind: 'dash', toClearingOrForest: String(A), secondTo: String(B), skunksCount: 1 };
    const n = act(s, dash);
    expect(n.clearings[B]!.captains).toContain('jailor');
    expect(n.clearings[B]!.warriors.knaves).toBe(1);
    expect(() => act(s, { ...dash, toClearingOrForest: String(FAR), secondTo: undefined })).toThrow(/adjacent/);
    const back = MAP_SPECS.autumn.paths.find(([x, y]) => (x === B || y === B) && x !== A && y !== A)!;
    const third = String(back[0] === B ? back[1] : back[0]);
    expect(() => act(s, { ...dash, thirdTo: third })).toThrow(/up to 2/);
    const h = knaves('harrier');
    Object.values(h.forests).find((x) => x.adjacentClearings.includes(A))!.captains.push('harrier');
    h.players.knaves.stashItems = [{ id: 'boot', type: 'boot', faceUp: true }];
    expect(act(h, { ...dash, skunksCount: 0, thirdTo: third }).clearings[Number(third)]!.captains).toContain('harrier');
  });

  it("Filch: steal only from an enemy in the Captain's clearing; craft scores no VP (18.5.1.III)", () => {
    const s = knaves();
    s.clearings[A]!.captains.push('jailor');
    s.players.marquise.craftedItems = ['boot'];
    expect(() => act(s, { type: 'knavesFilch', faction: 'knaves', mode: 'steal', targetFaction: 'marquise' })).toThrow(/Captain's clearing/);
    s.clearings[A]!.warriors.marquise = 1;
    const n = act(s, { type: 'knavesFilch', faction: 'knaves', mode: 'steal', targetFaction: 'marquise' });
    expect(n.players.marquise.craftedItems).toEqual([]);
    expect(n.players.knaves.stashItems.some((it) => it.type === 'boot' && it.faceUp)).toBe(true);
    expect(() => act(n, { type: 'knavesFilch', faction: 'knaves', mode: 'steal' })).toThrow(/once/);

    const t = knaves();
    const suit = getClearingSuits(t, A)[0]!;
    const card = Object.values(ALL_CARDS).find((c) => c.deck === 'standard' && c.kind === 'item' && c.craftCost.length === 1 && c.craftCost[0] === suit)!;
    const wrong = Object.values(ALL_CARDS).find((c) => c.deck === 'standard' && c.kind === 'item' && c.craftCost.length === 2)!;
    t.clearings[A]!.captains.push('jailor');
    t.players.knaves.hand = [card.id, wrong.id];
    expect(() => act(t, { type: 'knavesFilch', faction: 'knaves', mode: 'craft', cardId: wrong.id })).toThrow(/single crafting piece/);
    const m = act(t, { type: 'knavesFilch', faction: 'knaves', mode: 'craft', cardId: card.id });
    expect(m.players.knaves.vp).toBe(0);
    expect(m.players.knaves.stashItems.some((it) => it.type === card.craftItem)).toBe(true);
  });

  it('Serve crafts with matching acclaim and scores the listed points (18.5.1.IV.g)', () => {
    const s = knaves();
    const suit = getClearingSuits(s, A)[0]!;
    const card = Object.values(ALL_CARDS).find((c) => c.deck === 'standard' && c.kind === 'item' && c.craftCost.length === 1 && c.craftCost[0] === suit)!;
    s.clearings[A]!.captains.push('jailor');
    tok(s, A, 'acclaim', 'knaves');
    s.players.knaves.acclaimInSupply -= 1;
    s.players.knaves.hand = [card.id];
    s.players.knaves.stashItems = [{ id: 'hammer', type: 'hammer', faceUp: true }];
    const n = act(s, { type: 'knavesItemAct', faction: 'knaves', itemId: 'hammer', kind: 'serve', craftCardIds: [card.id] });
    expect(n.players.knaves.vp).toBe(card.craftVp ?? 1);
    expect(n.clearings[A]!.tokens.find((t) => t.type === 'acclaim')!.craftedThisTurn).toBe(true);
  });

  it('Revel places only 1 Skunk when acclaim cannot be placed (18.5.1.IV.e)', () => {
    const s = knaves();
    s.clearings[A]!.captains.push('jailor');
    s.players.knaves.acclaimInSupply = 0;
    s.players.knaves.stashItems = [{ id: 'tea', type: 'tea', faceUp: true }];
    const n = act(s, { type: 'knavesItemAct', faction: 'knaves', itemId: 'tea', kind: 'revel' });
    expect(n.clearings[A]!.warriors.knaves).toBe(1);
  });

  it('Nab: if the Captain was not hit it may move for free after the battle (18.5.1.IV.d)', () => {
    const s = knaves();
    s.clearings[A]!.captains.push('jailor');
    s.clearings[A]!.buildings.push({ id: 'saw', owner: 'marquise', type: 'sawmill' });
    s.players.knaves.stashItems = [{ id: 'bag', type: 'bag', faceUp: true }];
    const n = act(s, { type: 'knavesItemAct', faction: 'knaves', itemId: 'bag', kind: 'nab', defender: 'marquise' });
    expect(n.players.knaves.knavesBonusMove).toBe('nab');
    const f = Object.values(n.forests).find((x) => x.adjacentClearings.includes(A))!;
    const m = act(n, { type: 'knavesMove', faction: 'knaves', to: f.id });
    expect(m.players.knaves.actionsRemaining).toBe(3);
    expect(m.players.knaves.knavesBonusMove).toBeNull();
  });

  it('Run Away: the enemy who removed acclaim chooses the forest (18.2.7)', () => {
    const s = knaves();
    const cid = Object.values(s.clearings).find((c) => Object.values(s.forests).filter((f) => f.adjacentClearings.includes(c.id)).length > 1)!.id;
    tok(s, cid, 'acclaim', 'knaves');
    removeTokenFromClearing(s, cid, 0, 'marquise');
    const prompt = s.pendingPrompts[0]!;
    expect(prompt.kind).toBe('knavesRunAway');
    expect(prompt.faction).toBe('marquise');
    const choice = prompt.options![1]!.key;
    const n = act(s, { type: 'answerPrompt', faction: 'marquise', choice });
    expect(n.forests[choice]!.skunks).toBe(1);
  });

  it('Take It Easy: the enemy with most Prisoners releases them into a chosen clearing (18.6.3)', () => {
    const s = knaves();
    setTurn(s, 'knaves', 'evening');
    const p = s.players.knaves;
    p.actingCaptain = null;
    p.retiredCaptains = [...p.chosenCaptains];
    p.stashItems = [{ id: 'bag', type: 'bag', faceUp: false }];
    const f = Object.values(s.forests).find((x) => x.adjacentClearings.includes(A))!;
    f.prisoners.marquise = 2;
    const n = act(s, { type: 'endPhase', faction: 'knaves' });
    const prompt = n.pendingPrompts[0]!;
    expect(prompt.kind).toBe('takeItEasyRelease');
    expect(prompt.faction).toBe('marquise');
    const m = act(n, { type: 'answerPrompt', faction: 'marquise', choice: String(A) });
    expect(m.clearings[A]!.warriors.marquise).toBe(2);
    expect(m.forests[f.id]!.prisoners.marquise ?? 0).toBe(0);
    expect(m.players.knaves.retiredCaptains).toEqual([]);
    expect(m.players.knaves.stashItems[0]!.faceUp).toBe(true);
    expect(m.factions[m.activePlayerIndex]).not.toBe('knaves');
  });
});

describe('Homeland self-play', () => {
  const GAMES: { map: MapId; seats: FactionId[]; seed: number }[] = [
    { map: 'autumn', seats: ['marquise', 'alliance', 'diaspora', 'council', 'knaves'], seed: 21 },
    { map: 'winter', seats: ['duchy', 'diaspora', 'council', 'knaves'], seed: 22 },
    { map: 'marsh', seats: ['lizard', 'riverfolk', 'diaspora', 'knaves'], seed: 23 },
    { map: 'mountain', seats: ['corvid', 'alliance', 'council', 'diaspora'], seed: 24 },
    { map: 'lake', seats: ['hundreds', 'keepers', 'diaspora', 'council', 'knaves'], seed: 25 },
  ];
  for (const g of GAMES) {
    it(`${g.map}: ${g.seats.join(', ')}`, () => {
      const res = playSelfGame(g.seats, { mapId: g.map, seed: g.seed, maxSteps: 1200 });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
