// Lord of the Hundreds (Law ch. 14) & Keepers in Iron (Law ch. 15) rules tests.
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../ai';
import { applyAction, createGame } from '../engine';
import { gainItemForFaction, getAdjacentClearings, removeTokenFromClearing } from '../rules';
import { playSelfGame } from '../selfplay';
import type { Action, FactionId, GameState, MapId, RelicToken } from '../types';

function settle(g: GameState): GameState {
  let guard = 0;
  while (g.pendingPrompts.length > 0 && guard++ < 50) {
    g = applyAction(g, chooseAction(g, g.pendingPrompts[0]!.faction)!);
  }
  return g;
}

function newGame(seats: FactionId[], opts: { seed?: number; mapId?: MapId } = {}): GameState {
  return settle(
    createGame({
      seed: opts.seed ?? 7,
      mapId: opts.mapId ?? 'autumn',
      deckId: 'standard',
      seats: seats.map((f) => ({ faction: f, name: f, seatKind: 'human' as const })),
    }),
  );
}

/** Empty the board (pieces, ruins, relics) so scenarios can be built explicitly. */
function clearBoard(g: GameState): void {
  for (const c of Object.values(g.clearings)) {
    c.warriors = {};
    c.buildings = [];
    c.tokens = [];
    c.ruinItems = [];
    c.warlord = false;
    c.hirelingWarriors = {};
  }
  for (const f of Object.values(g.forests)) f.relics = [];
}

function act(g: GameState, a: Action): GameState {
  return applyAction(g, a);
}

/** Two adjacent clearings plus a forest adjacent to the first one. */
function scenarioClearings(g: GameState): { a: number; b: number; forestId: string } {
  for (const f of Object.values(g.forests)) {
    for (const a of f.adjacentClearings) {
      const b = getAdjacentClearings(g, a)[0];
      if (b !== undefined) return { a, b, forestId: f.id };
    }
  }
  throw new Error('no scenario');
}

function relic(id: string, type: RelicToken['type'], value: RelicToken['value'], faceUp = true): RelicToken {
  return { id, type, value, faceUp };
}

function relicToken(r: RelicToken) {
  return { id: `relic_tok_${r.id}`, owner: 'keepers' as const, type: 'relic' as const, relic: r };
}

/** End phases (answering other players' prompts) until `faction` is the active player. */
function passTurnTo(g: GameState, faction: FactionId): GameState {
  let guard = 0;
  while (g.factions[g.activePlayerIndex] !== faction && guard++ < 50) {
    const pr = g.pendingPrompts[0];
    g = pr ? applyAction(g, chooseAction(g, pr.faction)!) : applyAction(g, { type: 'endPhase', faction: g.factions[g.activePlayerIndex]! });
  }
  return g;
}

function toDaylight(g: GameState, faction: FactionId): GameState {
  return act(g, { type: 'endPhase', faction });
}

// ---------------------------------------------------------------------------
describe('Keepers in Iron', () => {
  it('Gather Retinue: add any number OR shift exactly one card; 10-card cap (15.6.2)', () => {
    let g = newGame(['keepers', 'marquise']);
    g.turnPhase = 'evening';
    const k = g.players.keepers;
    k.hand = ['std_item_bag_fox', 'std_item_tea_rabbit', 'std_item_coins_mouse'];
    g = act(g, { type: 'keepersAddRetinue', faction: 'keepers', cardId: 'std_item_bag_fox', column: 'move' });
    g = act(g, { type: 'keepersAddRetinue', faction: 'keepers', cardId: 'std_item_tea_rabbit', column: 'battleDelve' });
    expect(g.players.keepers.retinue.move).toContain('std_item_bag_fox');
    expect(() =>
      act(g, { type: 'keepersShiftRetinue', faction: 'keepers', cardId: 'retainer_1', fromColumn: 'move', toColumn: 'moveRecover' }),
    ).toThrow(/OR shift/);

    let h = newGame(['keepers', 'marquise']);
    h.turnPhase = 'evening';
    h = act(h, { type: 'keepersShiftRetinue', faction: 'keepers', cardId: 'retainer_1', fromColumn: 'move', toColumn: 'moveRecover' });
    expect(h.players.keepers.retinue.moveRecover).toEqual(['retainer_3', 'retainer_1']);
    expect(() =>
      act(h, { type: 'keepersShiftRetinue', faction: 'keepers', cardId: 'retainer_2', fromColumn: 'battleDelve', toColumn: 'move' }),
    ).toThrow(/exactly one/);
    h.players.keepers.hand = ['std_item_bag_fox'];
    expect(() => act(h, { type: 'keepersAddRetinue', faction: 'keepers', cardId: 'std_item_bag_fox', column: 'move' })).toThrow(/not both/);

    const full = newGame(['keepers', 'marquise']);
    full.turnPhase = 'evening';
    full.players.keepers.retinue.move.push('a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7');
    full.players.keepers.hand = ['std_item_bag_fox'];
    expect(() => act(full, { type: 'keepersAddRetinue', faction: 'keepers', cardId: 'std_item_bag_fox', column: 'move' })).toThrow(/10/);
  });

  it('generic move and battle are refused; the Retinue Move needs a destination and carries only chosen relics (15.2.4)', () => {
    let g = newGame(['keepers', 'marquise']);
    clearBoard(g);
    const { a, b } = scenarioClearings(g);
    g.clearings[a]!.warriors = { keepers: 3 };
    const r1 = relic('r1', 'figure', 1);
    const r2 = relic('r2', 'tablet', 2);
    g.clearings[a]!.tokens = [relicToken(r1), relicToken(r2)];
    g = toDaylight(g, 'keepers');
    expect(() => act(g, { type: 'move', faction: 'keepers', fromClearingId: a, toClearingId: b, count: 1 })).toThrow();
    expect(() => act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'move', cardId: 'retainer_1', clearingId: a })).toThrow(
      /destination/,
    );
    expect(() =>
      act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'move', cardId: 'retainer_1', clearingId: a, toClearingId: b, count: 1, relicIds: ['r1', 'r2'] }),
    ).toThrow(/one relic per/);
    const moved = act(g, {
      type: 'keepersRetinueAct',
      faction: 'keepers',
      column: 'move',
      cardId: 'retainer_1',
      clearingId: a,
      toClearingId: b,
      count: 2,
      relicIds: ['r2'],
    });
    expect(moved.clearings[b]!.warriors.keepers).toBe(2);
    expect(moved.clearings[b]!.tokens.map((t) => t.relic?.id)).toEqual(['r2']);
    expect(moved.clearings[a]!.tokens.map((t) => t.relic?.id)).toEqual(['r1']);
    // No relic chosen -> none moves
    const g2 = structuredClone(g);
    const plain = act(g2, { type: 'keepersRetinueAct', faction: 'keepers', column: 'move', cardId: 'retainer_1', clearingId: a, toClearingId: b, count: 1 });
    expect(plain.clearings[b]!.tokens).toEqual([]);
  });

  it('Retinue Move triggers Outrage (8.2.6)', () => {
    let g = newGame(['keepers', 'alliance']);
    clearBoard(g);
    const { a, b } = scenarioClearings(g);
    g.clearings[a]!.warriors = { keepers: 2 };
    g.clearings[b]!.tokens = [{ id: 'sym', owner: 'alliance', type: 'sympathy' }];
    g.players.keepers.hand = [];
    g = toDaylight(g, 'keepers');
    const before = g.players.alliance.supporters.length;
    g = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'move', cardId: 'retainer_1', clearingId: a, toClearingId: b, count: 1 });
    expect(g.players.alliance.supporters.length).toBe(before + 1);
  });

  it('Retinue columns are resolved left to right (15.5.2)', () => {
    let g = newGame(['keepers', 'marquise']);
    clearBoard(g);
    const { a, b } = scenarioClearings(g);
    g.clearings[a]!.warriors = { keepers: 3 };
    g = toDaylight(g, 'keepers');
    g = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a, delve: false });
    expect(() =>
      act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'move', cardId: 'retainer_1', clearingId: a, toClearingId: b, count: 1 }),
    ).toThrow(/left to right/);
    // moving right is fine
    g = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'moveRecover', cardId: 'retainer_3', clearingId: a, toClearingId: b, count: 1 });
    expect(g.clearings[b]!.warriors.keepers).toBe(1);
  });

  it('Delve: adjacent forest only, chosen relic, optional; Faithful Retainer removed permanently on discard (15.5.2.II)', () => {
    let g = newGame(['keepers', 'marquise']);
    clearBoard(g);
    const { a, forestId } = scenarioClearings(g);
    const far = Object.values(g.forests).find((f) => !f.adjacentClearings.includes(a))!;
    g.clearings[a]!.warriors = { keepers: 2 };
    g.forests[forestId]!.relics = [relic('fA', 'figure', 1, false), relic('jA', 'jewelry', 3, false)];
    far.relics = [relic('tFar', 'tablet', 1, false)];
    g = toDaylight(g, 'keepers');
    expect(() =>
      act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a, forestId: far.id, relicId: 'tFar' }),
    ).toThrow(/adjacent/);
    const skipped = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a, delve: false });
    expect(skipped.clearings[a]!.tokens).toEqual([]);
    // Human without a pre-chosen relic: asked which relic (or none)
    const asked = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a });
    expect(asked.pendingPrompts[0]?.kind).toBe('keepersDelve');
    expect(asked.pendingPrompts[0]!.options!.map((o) => o.key)).toEqual([`${forestId}|fA`, `${forestId}|jA`, 'skip']);
    // Chosen relic: value 3 > ruled clearings around the forest -> card discarded; a Retainer leaves the game
    const discardBefore = g.discardPile.length;
    const delved = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a, forestId, relicId: 'jA' });
    const tok = delved.clearings[a]!.tokens.find((t) => t.relic?.id === 'jA');
    expect(tok?.relic?.faceUp).toBe(true);
    expect(delved.players.keepers.retinue.battleDelve).toEqual([]);
    expect(delved.discardPile.length).toBe(discardBefore);
  });

  it('Battle then Delve: must battle if able; delves only after the battle resolves (Ambush pause)', () => {
    let g = newGame(['keepers', 'marquise']);
    clearBoard(g);
    const { a, forestId } = scenarioClearings(g);
    g.clearings[a]!.warriors = { keepers: 4, marquise: 1 };
    g.forests[forestId]!.relics = [relic('f1', 'figure', 1, false)];
    g.players.marquise.hand = ['std_ambush_bird_1'];
    g = toDaylight(g, 'keepers');
    // Eyrie-less game: only Marquise to battle; an illegal defender is refused (no silent skip)
    expect(() =>
      act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a, defender: 'eyrie' }),
    ).toThrow(/Cannot battle/);
    g = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'battleDelve', cardId: 'retainer_2', clearingId: a, forestId, relicId: 'f1' });
    // Battle is paused for the Marquise's Ambush decision: no delve yet
    expect(g.pendingPrompts[0]?.kind).toBe('defenderAmbush');
    expect(g.clearings[a]!.tokens.some((t) => t.type === 'relic')).toBe(false);
    g = act(g, { type: 'answerPrompt', faction: 'marquise', choice: 'decline' });
    g = settle(g);
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[a]!.tokens.some((t) => t.relic?.id === 'f1')).toBe(true);
  });

  it('Recover: chosen relics in order, stops after a discard; invalid orders refused (15.5.2.III)', () => {
    let g = newGame(['keepers', 'marquise']);
    clearBoard(g);
    const { a } = scenarioClearings(g);
    g.clearings[a]!.warriors = { keepers: 2 };
    g.clearings[a]!.buildings = [{ id: 'ws1', owner: 'keepers', type: 'waystation_tablet', waystationBack: 'figure' }];
    g.players.keepers.waystationsInSupply = g.players.keepers.waystationsInSupply.filter((w) => w.front !== 'tablet');
    const t1 = relic('t1', 'tablet', 1);
    const t2 = relic('t2', 'tablet', 2);
    const t3 = relic('t3', 'tablet', 3);
    g.clearings[a]!.tokens = [relicToken(t1), relicToken(t2), relicToken(t3)];
    g = toDaylight(g, 'keepers');
    // Rule exactly 1 matching clearing -> taking t2 first ends the action, so [t2, t1] is invalid
    expect(() =>
      act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'moveRecover', cardId: 'retainer_3', clearingId: a, relicIds: ['t2', 't1'] }),
    ).toThrow(/Recover ends/);
    const vp0 = g.players.keepers.vp;
    const r = act(g, { type: 'keepersRetinueAct', faction: 'keepers', column: 'moveRecover', cardId: 'retainer_3', clearingId: a, relicIds: ['t1', 't3'] });
    expect(r.players.keepers.recoveredRelics.tablet.map((x) => x.id)).toEqual(['t1', 't3']);
    expect(r.players.keepers.vp).toBe(vp0 + 1 + 3);
    expect(r.players.keepers.retinue.moveRecover).toEqual([]);
    expect(r.clearings[a]!.tokens.map((t) => t.relic?.id)).toEqual(['t2']);
  });

  it('Birdsong order Encamp -> Decamp -> Recruit, and the waystation side is chosen (15.4)', () => {
    let g = newGame(['keepers', 'marquise']);
    clearBoard(g);
    const { a, b } = scenarioClearings(g);
    g.clearings[a]!.warriors = { keepers: 3 };
    g.clearings[a]!.slots = 3;
    g.clearings[b]!.warriors = { keepers: 2 };
    g.clearings[b]!.buildings = [{ id: 'old', owner: 'keepers', type: 'waystation_figure', waystationBack: 'jewelry' }];
    g.players.keepers.waystationsInSupply = [
      { front: 'tablet', back: 'figure' },
      { front: 'jewelry', back: 'tablet' },
    ];
    g.players.keepers.hand = ['std_item_bag_bird'];
    // tablet is on both waystations: backType picks the jewelry/tablet one
    g = act(g, { type: 'keepersEncamp', faction: 'keepers', clearingId: a, relicType: 'tablet', backType: 'jewelry' });
    expect(g.clearings[a]!.buildings[0]).toMatchObject({ type: 'waystation_tablet', waystationBack: 'jewelry' });
    expect(g.players.keepers.waystationsInSupply).toEqual([{ front: 'tablet', back: 'figure' }]);
    expect(() => act(g, { type: 'keepersEncamp', faction: 'keepers', clearingId: b, relicType: 'jewelry' })).toThrow(/can show/);
    g = act(g, { type: 'keepersDecamp', faction: 'keepers', clearingId: b });
    expect(() => act(g, { type: 'keepersEncamp', faction: 'keepers', clearingId: b, relicType: 'figure' })).toThrow(/15\.4/);
    g = act(g, { type: 'keepersRecruit', faction: 'keepers', clearingId: a, cardId: 'std_item_bag_bird' });
    expect(() => act(g, { type: 'keepersDecamp', faction: 'keepers', clearingId: a })).toThrow(/15\.4/);
  });

  it('Prized Trophies: the human remover chooses any forest and scores 2 (15.2.5)', () => {
    const g = newGame(['marquise', 'keepers']);
    clearBoard(g);
    const { a } = scenarioClearings(g);
    const r = relic('rx', 'jewelry', 2);
    g.clearings[a]!.tokens = [relicToken(r)];
    const vp0 = g.players.marquise.vp;
    removeTokenFromClearing(g, a, 0, 'marquise');
    expect(g.players.marquise.vp).toBe(vp0 + 2);
    const prompt = g.pendingPrompts[0]!;
    expect(prompt.kind).toBe('keepersPrizedTrophies');
    expect(prompt.options!.length).toBe(Object.keys(g.forests).length);
    const target = Object.values(g.forests).find((f) => !f.adjacentClearings.includes(a))!;
    const after = act(g, { type: 'answerPrompt', faction: 'marquise', choice: target.id });
    expect(after.forests[target.id]!.relics.map((x) => x.id)).toEqual(['rx']);
    expect(after.forests[target.id]!.relics[0]!.faceUp).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('Lord of the Hundreds', () => {
  it('Hoard holds duplicate items; Command/Prowess follow items gained mid-Daylight (14.2.4, 14.5)', () => {
    let g = newGame(['hundreds', 'marquise']);
    g = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'wrathful' });
    expect(g.turnPhase).toBe('daylight');
    const h = g.players.hundreds;
    expect(h.commandRemaining).toBe(1);
    gainItemForFaction(g, 'hundreds', 'boot', 0);
    gainItemForFaction(g, 'hundreds', 'boot', 0);
    gainItemForFaction(g, 'hundreds', 'boot', 0);
    expect(h.hoardCommand).toEqual(['boot', 'boot', 'boot']);
    expect(h.commandRemaining).toBe(3);
    gainItemForFaction(g, 'hundreds', 'sword', 0);
    expect(h.advanceRemaining).toBe(2);
  });

  it('Hoard overflow scores 1 and lets the Hundreds remove any item on that track (14.2.4.I)', () => {
    let g = newGame(['hundreds', 'marquise']);
    const h = g.players.hundreds;
    h.hoardCommand = ['boot', 'boot', 'bag', 'bag'];
    const vp0 = h.vp;
    gainItemForFaction(g, 'hundreds', 'coins', 0);
    expect(h.vp).toBe(vp0 + 1);
    expect(g.pendingPrompts[0]?.kind).toBe('hundredsHoardOverflow');
    g = act(g, { type: 'answerPrompt', faction: 'hundreds', choice: 'bag' });
    expect([...g.players.hundreds.hoardCommand].sort()).toEqual(['bag', 'boot', 'boot', 'coins']);
  });

  it('Choose Mood: different mood, once; must choose before ending Birdsong (14.4.4)', () => {
    let g = newGame(['hundreds', 'marquise']);
    expect(() => act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'stubborn' })).toThrow(/different/);
    expect(() => act(g, { type: 'endPhase', faction: 'hundreds' })).toThrow(/mood/);
    g.players.hundreds.hoardProwess = ['sword'];
    expect(() => act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'wrathful' })).toThrow(/Hoard/);
  });

  it('Lavish: once, at the end of Birdsong, 2 warriors per removed item (14.7.4)', () => {
    let g = newGame(['hundreds', 'marquise']);
    const h = g.players.hundreds;
    h.hoardCommand = ['boot', 'boot'];
    h.hoardProwess = ['tea'];
    const w = Object.values(g.clearings).find((c) => c.warlord)!;
    const before = w.warriors.hundreds ?? 0;
    expect(() => act(g, { type: 'hundredsLavish', faction: 'hundreds', itemTypes: ['boot'] })).toThrow();
    g = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'lavish' });
    expect(g.turnPhase).toBe('birdsong'); // Lavish window
    expect(() => act(g, { type: 'hundredsLavish', faction: 'hundreds', itemTypes: ['boot', 'boot', 'boot'] })).toThrow(/No boot/);
    g = act(g, { type: 'hundredsLavish', faction: 'hundreds', itemTypes: ['boot', 'tea'] });
    expect(g.players.hundreds.hoardCommand).toEqual(['boot']);
    expect(g.players.hundreds.hoardProwess).toEqual([]);
    expect(g.clearings[w.id]!.warriors.hundreds).toBe(before + 4);
    expect(g.turnPhase).toBe('daylight');
    g.turnPhase = 'birdsong';
    expect(() => act(g, { type: 'hundredsLavish', faction: 'hundreds', itemTypes: ['boot'] })).toThrow(/once/);
  });

  it('Command before Advance; Grandiose reverses the order (14.5, 14.7.2)', () => {
    let g = newGame(['hundreds', 'marquise']);
    clearBoard(g);
    const { a, b } = scenarioClearings(g);
    g.clearings[a]!.warlord = true;
    g.clearings[a]!.warriors = { hundreds: 4 };
    const base = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'wrathful' });
    const advanced = act(base, { type: 'hundredsAdvance', faction: 'hundreds', toClearingId: b, moveCount: 1 });
    expect(() => act(advanced, { type: 'move', faction: 'hundreds', fromClearingId: a, toClearingId: b, count: 1 })).toThrow(/Command/);
    const commanded = act(base, { type: 'move', faction: 'hundreds', fromClearingId: a, toClearingId: b, count: 1 });
    expect(commanded.players.hundreds.hundredsDaylightStep).toBe('command');

    const grand = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'grandiose' });
    const gc = act(grand, { type: 'move', faction: 'hundreds', fromClearingId: a, toClearingId: b, count: 1 });
    expect(() => act(gc, { type: 'hundredsAdvance', faction: 'hundreds', toClearingId: b, moveCount: 1 })).toThrow(/Grandiose/);
    const ga = act(grand, { type: 'hundredsAdvance', faction: 'hundreds', toClearingId: b, moveCount: 1 });
    expect(() => act(ga, { type: 'move', faction: 'hundreds', fromClearingId: a, toClearingId: b, count: 1 })).not.toThrow();
  });

  it('Relentless: after moving and battling, one extra move OR battle, reset each turn (14.7.5)', () => {
    let g = newGame(['hundreds', 'marquise']);
    clearBoard(g);
    const { a, b } = scenarioClearings(g);
    g.clearings[a]!.warlord = true;
    g.clearings[a]!.warriors = { hundreds: 6 };
    g.clearings[b]!.warriors = { marquise: 6 };
    g.players.marquise.hand = [];
    g = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'relentless' });
    const adv0 = g.players.hundreds.advanceRemaining;
    g = settle(act(g, { type: 'hundredsAdvance', faction: 'hundreds', toClearingId: b, moveCount: 5, defender: 'marquise' }));
    expect(g.players.hundreds.relentlessBonusStep).toBe(true);
    expect(g.players.hundreds.advanceRemaining).toBe(adv0 - 1);
    expect(() =>
      act(g, { type: 'hundredsAdvance', faction: 'hundreds', toClearingId: a, moveCount: 0, defender: 'marquise', relentless: true }),
    ).toThrow(/either/);
    if ((g.clearings[b]!.warriors.marquise ?? 0) > 0 && g.clearings[b]!.warlord) {
      const bonus = settle(act(g, { type: 'hundredsAdvance', faction: 'hundreds', defender: 'marquise', relentless: true }));
      expect(bonus.players.hundreds.relentlessBonusStep).toBe(false);
      expect(bonus.players.hundreds.advanceRemaining).toBe(adv0 - 1);
      expect(() => act(bonus, { type: 'hundredsAdvance', faction: 'hundreds', defender: 'marquise', relentless: true })).toThrow(/Relentless/);
    }
  });

  it('Raze: two-item ruin and mob spread are chosen; Governors protect; Anoint clearing chosen (14.4)', () => {
    let g = newGame(['marquise', 'hundreds']);
    clearBoard(g);
    const { a } = scenarioClearings(g);
    g.clearings[a]!.tokens = [{ id: 'mob1', owner: 'hundreds', type: 'mob' }, { id: 'wood1', owner: 'marquise', type: 'wood' }];
    g.clearings[a]!.buildings = [{ id: 'saw', owner: 'marquise', type: 'sawmill' }];
    g.clearings[a]!.ruinItems = ['hammer', 'boot'];
    // warlord absent; Hundreds warriors in two clearings -> Anoint asks
    const others = Object.values(g.clearings).filter((c) => c.id !== a).slice(0, 2);
    for (const c of others) c.warriors = { hundreds: 2 };
    g.players.hundreds.mobsInSupply = 4;
    g = passTurnTo(g, 'hundreds');
    expect(g.clearings[a]!.buildings).toEqual([]);
    expect(g.clearings[a]!.tokens.map((t) => t.type)).toEqual(['mob']);
    const vp = g.players.hundreds.vp;
    expect(vp).toBeGreaterThanOrEqual(2);
    expect(g.pendingPrompts[0]?.kind).toBe('hundredsRazeItem');
    g = act(g, { type: 'answerPrompt', faction: 'hundreds', choice: 'boot' });
    expect(g.players.hundreds.hoardCommand).toEqual(['boot']);
    expect(g.clearings[a]!.ruinItems).toEqual(['hammer']);
    // mob spread (if several targets) and anoint prompts follow, in order
    while (g.pendingPrompts[0]?.kind === 'hundredsMobSpread') {
      g = act(g, { type: 'answerPrompt', faction: 'hundreds', choice: g.pendingPrompts[0].options![0]!.key });
    }
    expect(g.pendingPrompts[0]?.kind).toBe('hundredsAnoint');
    const choice = String(others[1]!.id);
    g = act(g, { type: 'answerPrompt', faction: 'hundreds', choice });
    expect(g.clearings[others[1]!.id]!.warlord).toBe(true);

    // Governors: no removal at a Governing assembly
    const h = newGame(['council', 'hundreds']);
    clearBoard(h);
    h.clearings[a]!.tokens = [
      { id: 'mob1', owner: 'hundreds', type: 'mob' },
      { id: 'gov', owner: 'council', type: 'assembly_governing' },
    ];
    h.clearings[a]!.warriors = { council: 1 };
    const hh = passTurnTo(h, 'hundreds');
    expect(hh.clearings[a]!.tokens.some((t) => t.type === 'assembly_governing')).toBe(true);
  });

  it('Oppress and Rowdy count enemy hireling pieces (H.3.2)', () => {
    let g = newGame(['hundreds', 'marquise']);
    clearBoard(g);
    const ids = Object.keys(g.clearings).map(Number).slice(0, 3);
    for (const id of ids) g.clearings[id]!.warriors = { hundreds: 1 };
    g.clearings[ids[0]!]!.warlord = true;
    g.hirelings = [{ id: 'forestPatrol', name: 'Forest Patrol', demoted: false, controller: null, controlMarkers: 0 }];
    g.clearings[ids[0]!]!.hirelingWarriors = { forestPatrol: 1 };
    g.clearings[ids[1]!]!.warriors = { hundreds: 2 };
    g.clearings[ids[1]!]!.hirelingWarriors = { forestPatrol: 1 };
    g = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'wrathful' });
    g = act(g, { type: 'endPhase', faction: 'hundreds' });
    const vp0 = g.players.hundreds.vp;
    g = act(g, { type: 'endPhase', faction: 'hundreds' });
    // Only one clearing without enemy pieces -> 1 VP (3 clearings would be 2 VP)
    expect(g.players.hundreds.vp).toBe(vp0 + 1);
  });

  it('Jubilant: the human chooses whether to roll again (14.7.3)', () => {
    let g = newGame(['hundreds', 'marquise']);
    clearBoard(g);
    const { a } = scenarioClearings(g);
    g.clearings[a]!.warlord = true;
    g.clearings[a]!.warriors = { hundreds: 2 };
    g = act(g, { type: 'hundredsChooseMood', faction: 'hundreds', mood: 'jubilant' });
    g = act(g, { type: 'endPhase', faction: 'hundreds' });
    expect(g.turnPhase).toBe('evening');
    g.players.hundreds.hand = ['std_item_bag_bird'];
    g = act(g, { type: 'hundredsIncite', faction: 'hundreds', clearingId: a, cardId: 'std_item_bag_bird' });
    expect(g.pendingPrompts[0]?.kind).toBe('hundredsJubilant');
    const mobs = g.players.hundreds.mobsInSupply;
    g = act(g, { type: 'answerPrompt', faction: 'hundreds', choice: 'stop' });
    expect(g.pendingPrompts).toEqual([]);
    expect(g.players.hundreds.mobsInSupply).toBe(mobs);
  });
});

// ---------------------------------------------------------------------------
describe('Marauder self-play', () => {
  const games: { map: MapId; seats: FactionId[]; seed: number; seatKind: 'ai' | 'human' }[] = [
    { map: 'autumn', seats: ['hundreds', 'keepers', 'marquise', 'alliance'], seed: 21, seatKind: 'ai' },
    { map: 'winter', seats: ['keepers', 'hundreds', 'eyrie', 'vagabond'], seed: 22, seatKind: 'ai' },
    { map: 'lake', seats: ['keepers', 'hundreds', 'riverfolk'], seed: 23, seatKind: 'ai' },
    { map: 'autumn', seats: ['hundreds', 'keepers', 'marquise', 'alliance'], seed: 24, seatKind: 'human' },
    { map: 'mountain', seats: ['keepers', 'hundreds', 'duchy', 'corvid'], seed: 25, seatKind: 'human' },
  ];
  for (const s of games) {
    it(`${s.map} (${s.seatKind}): ${s.seats.join(', ')}`, () => {
      const res = playSelfGame(s.seats, { mapId: s.map, seed: s.seed, maxSteps: 900, seatKind: s.seatKind });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
