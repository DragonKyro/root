// Hirelings (Law Appendix H, setup A.6) — gaining/losing, rule, actions, battles, self-play.
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../ai';
import { HIRELING_DEFS } from '../cards';
import { applyAction, createGame } from '../engine';
import {
  applyBanditToll,
  createActiveHireling,
  offerFelinePhysicians,
  removeEnemyHirelingPiecesInClearing,
  rollForControl,
  setupHirelings,
} from '../hirelings';
import { popularBandMoveLimit } from '../hirelingPieces';
import { rollControlDie } from '../rng';
import { areClearingsConnectedByPath, getClearingRuler, scoreVp, triggerItemCraftedEffects } from '../rules';
import { playSelfGame } from '../selfplay';
import type { Action, FactionId, GameState, HirelingId, MapId } from '../types';

function newGame(seats: FactionId[], opts: { seed?: number; mapId?: MapId; useHirelings?: boolean } = {}): GameState {
  return createGame({
    seed: opts.seed ?? 5,
    mapId: opts.mapId ?? 'autumn',
    deckId: 'standard',
    useHirelings: opts.useHirelings ?? true,
    seats: seats.map((f) => ({ faction: f, name: f, seatKind: 'human' as const })),
  });
}

/** Replace the dealt hirelings with an explicit set (all in the supply, no pieces on the map). */
function withHirelings(g: GameState, list: [HirelingId, boolean][]): void {
  for (const c of Object.values(g.clearings)) c.hirelingWarriors = {};
  g.hirelings = list.map(([id, demoted]) => createActiveHireling(id, demoted));
  g.hirelingThresholdsClaimed = { 4: false, 8: false, 12: false };
  g.hirelingGainsPending = {};
}

function clearBoard(g: GameState): void {
  for (const c of Object.values(g.clearings)) {
    c.warriors = {};
    c.buildings = [];
    c.tokens = [];
    c.ruinItems = [];
    c.hirelingWarriors = {};
  }
}

function act(g: GameState, a: Action): GameState {
  return applyAction(g, a);
}

/** Answer every pending prompt with the AI's (default) choice. */
function settle(g: GameState): GameState {
  let guard = 0;
  while (g.pendingPrompts.length > 0 && guard++ < 50) g = act(g, chooseAction(g, g.pendingPrompts[0]!.faction)!);
  return g;
}

/** End phases of the active (human) player until the next player's turn starts, answering prompts. */
function endTurn(g: GameState): GameState {
  const start = g.activePlayerIndex;
  let guard = 0;
  while (g.activePlayerIndex === start && guard++ < 30) {
    if (g.pendingPrompts.length > 0) g = settle(g);
    else g = act(g, { type: 'endPhase', faction: g.factions[g.activePlayerIndex]! });
  }
  return settle(g);
}

/** End the active player's phases until a hireling end-of-turn prompt appears (or the turn passes). */
function endUntilHirelingPrompt(g: GameState): GameState {
  const start = g.activePlayerIndex;
  let guard = 0;
  while (g.activePlayerIndex === start && guard++ < 30) {
    const pr = g.pendingPrompts[0];
    if (pr && (pr.kind === 'chooseHirelingFromSupply' || pr.kind === 'giveExpiredHireling')) break;
    if (pr) g = act(g, chooseAction(g, pr.faction)!);
    else g = act(g, { type: 'endPhase', faction: g.factions[g.activePlayerIndex]! });
  }
  return g;
}

function toDaylight(g: GameState): GameState {
  let guard = 0;
  while (g.turnPhase === 'birdsong' && guard++ < 5) g = act(g, { type: 'endPhase', faction: g.factions[g.activePlayerIndex]! });
  return g;
}

function control(g: GameState, id: HirelingId, f: FactionId, markers = 2): void {
  const h = g.hirelings.find((x) => x.id === id)!;
  h.controller = f;
  h.controlMarkers = markers;
}

function hirelingPieceTotal(g: GameState, id: HirelingId): number {
  const h = g.hirelings.find((x) => x.id === id)!;
  const onMap = Object.values(g.clearings).reduce((s, c) => s + (c.hirelingWarriors[id] ?? 0), 0);
  return onMap + (h.warriorsInSupply ?? 0) + (h.pathPieces?.length ?? 0);
}

describe('Hireling setup (A.6)', () => {
  it('deals three hirelings, demotes by player count and excludes associated factions (A.6.2, A.6.5)', () => {
    const lineups: FactionId[][] = [
      ['lizard', 'riverfolk'],
      ['lizard', 'riverfolk', 'duchy'],
      ['marquise', 'vagabond', 'duchy', 'corvid'],
      ['eyrie', 'alliance', 'hundreds', 'keepers', 'knaves'],
    ];
    for (const seats of lineups) {
      const g = newGame(seats);
      expect(g.hirelings).toHaveLength(3);
      expect(g.hirelings.filter((h) => h.demoted)).toHaveLength(Math.max(0, Math.min(3, seats.length - 2)));
      for (const h of g.hirelings) {
        expect(seats).not.toContain(HIRELING_DEFS[h.id].associatedFaction);
        if (seats.includes('vagabond') || seats.includes('knaves')) expect(h.id).not.toBe('theExile');
        // Demoted sides own no pieces; promoted sides own exactly the printed pieces.
        const total = hirelingPieceTotal(g, h.id);
        expect(total).toBe(h.demoted ? 0 : HIRELING_DEFS[h.id].pieces.warriors ?? 0);
      }
    }
  });

  it('sets up each promoted hireling per its card, last player first going counterclockwise (A.6.3)', () => {
    const g = newGame(['lizard', 'riverfolk', 'duchy'], { useHirelings: false });
    withHirelings(g, [
      ['forestPatrol', false],
      ['theExile', false],
      ['popularBand', true],
    ]);
    g.log = [];
    setupHirelings(g);
    const corners = Object.values(g.clearings).filter((c) => c.isCorner);
    for (const c of corners) expect(c.hirelingWarriors.forestPatrol).toBe(1);
    const exile = g.hirelings[1]!;
    expect(exile.pawnClearingId).not.toBeNull();
    expect(g.clearings[exile.pawnClearingId!]!.hasRuinSlot).toBe(true);
    // Last player (duchy) sets up the first hireling, then riverfolk (counterclockwise).
    expect(g.log[0]!.faction).toBe('duchy');
    expect(g.log[1]!.faction).toBe('riverfolk');
    expect(g.log).toHaveLength(2); // the demoted Street Band has no setup
  });
});

describe('Gaining and losing hirelings (H.1)', () => {
  it('takes the marker when the score enters 4 and gains the hireling only at the END of the turn (H.1.1)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [
      ['springUprising', true],
      ['highwayBandits', false],
      ['popularBand', false],
    ]);
    g = toDaylight(g);
    scoreVp(g, 'marquise', 4, 'test');
    expect(g.pendingPrompts).toHaveLength(0);
    expect(g.hirelingThresholdsClaimed[4]).toBe(true);
    expect(g.hirelingGainsPending?.marquise).toBe(1);
    expect(g.hirelings.every((h) => h.controller === null)).toBe(true);

    // End the turn: the player chooses a hireling card from the supply.
    g = endUntilHirelingPrompt(g);
    expect(g.pendingPrompts[0]?.kind).toBe('chooseHirelingFromSupply');
    expect(g.activePlayerIndex).toBe(0);
    expect(g.pendingPrompts[0]!.options!.map((o) => o.key).sort()).toEqual(['highwayBandits', 'popularBand', 'springUprising']);
    g = act(g, { type: 'answerPrompt', faction: 'marquise', choice: 'popularBand' });
    const band = g.hirelings.find((h) => h.id === 'popularBand')!;
    expect(band.controller).toBe('marquise');
    expect(band.controlMarkers).toBeGreaterThanOrEqual(1);
    expect(band.gainedThisTurn).toBeFalsy();
    expect(g.activePlayerIndex).toBe(1); // the turn then ends
    expect(g.hirelingGainsPending?.marquise).toBe(0);
  });

  it('a later threshold is not re-claimed and reaching several thresholds gains several hirelings', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [
      ['springUprising', true],
      ['highwayBandits', false],
      ['popularBand', false],
    ]);
    g = toDaylight(g);
    scoreVp(g, 'marquise', 9, 'test');
    expect(g.hirelingGainsPending?.marquise).toBe(2);
    scoreVp(g, 'lizard', 9, 'test');
    expect(g.hirelingGainsPending?.lizard ?? 0).toBe(0); // 4 and 8 already taken
    g = endTurn(g);
    expect(g.hirelings.filter((h) => h.controller === 'marquise')).toHaveLength(2);
  });

  it('control roll: gold pips only for the (tied) leader; dominance players are ignored for "most VP" (H.1.2)', () => {
    const g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['popularBand', false], ['highwayBandits', false], ['springUprising', true]]);
    g.players.marquise.vp = 5;
    g.players.lizard.vp = 20;
    g.players.lizard.activatedDominance = 'fox';
    g.players.duchy.vp = 3;
    const h = g.hirelings[0]!;
    h.controller = 'marquise';
    const expected = rollControlDie(g.rngState);
    rollForControl(g, h);
    expect(h.controlMarkers).toBe(expected.goldPips);

    // The dominance player itself always counts all pips.
    const h2 = g.hirelings[1]!;
    h2.controller = 'lizard';
    const expected2 = rollControlDie(g.rngState);
    rollForControl(g, h2);
    expect(h2.controlMarkers).toBe(expected2.totalPips);

    // A trailing player counts all pips.
    const h3 = g.hirelings[2]!;
    h3.controller = 'duchy';
    const expected3 = rollControlDie(g.rngState);
    rollForControl(g, h3);
    expect(h3.controlMarkers).toBe(expected3.totalPips);
  });

  it('removes control markers only for hirelings gained on previous turns, then the controller picks who receives it (H.1.3)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['popularBand', false], ['highwayBandits', false], ['springUprising', true]]);
    g = toDaylight(g);
    scoreVp(g, 'marquise', 4, 'test');
    g = settle(endUntilHirelingPrompt(g)); // AI default pick from the supply
    const gained = g.hirelings.find((h) => h.controller === 'marquise')!;
    const markers = gained.controlMarkers;
    expect(markers).toBeGreaterThanOrEqual(1); // not reduced on the turn it was gained

    // Lizard and Duchy turns: no change to Marquise's hireling.
    g = endTurn(g);
    g = endTurn(g);
    expect(g.hirelings.find((h) => h.id === gained.id)!.controlMarkers).toBe(markers);

    // Next Marquise turn end: one marker removed; with 1 marker the card expires and must be given away.
    g.hirelings.find((h) => h.id === gained.id)!.controlMarkers = 1;
    g = toDaylight(g);
    g = endUntilHirelingPrompt(g);
    const prompt = g.pendingPrompts[0]!;
    expect(prompt.kind).toBe('giveExpiredHireling');
    expect(prompt.faction).toBe('marquise');
    expect(prompt.options!.map((o) => o.key).sort()).toEqual(['duchy', 'lizard']);
    g = act(g, { type: 'answerPrompt', faction: 'marquise', choice: 'duchy' });
    const after = g.hirelings.find((h) => h.id === gained.id)!;
    expect(after.controller).toBe('duchy');
    expect(after.controlMarkers).toBeGreaterThanOrEqual(1); // rolled immediately
    expect(g.factions[g.activePlayerIndex]).toBe('lizard');
  });

  it('Spring Uprising when-hired: places an Uprising warrior in a matching clearing if none are on the map (H.2.1)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['springUprising', false]]);
    g = toDaylight(g);
    scoreVp(g, 'marquise', 4, 'test');
    g = endTurn(g);
    const h = g.hirelings[0]!;
    expect(h.controller).toBe('marquise');
    const onMap = Object.values(g.clearings).filter((c) => (c.hirelingWarriors.springUprising ?? 0) > 0);
    expect(onMap).toHaveLength(1);
    expect(h.warriorsInSupply).toBe(3);
  });
});

describe('Rule with hirelings (H.3.1)', () => {
  it('uncontrolled hirelings rule as if they were players; ties block rule except Lords of the Forest', () => {
    const g = newGame(['eyrie', 'lizard', 'duchy']);
    withHirelings(g, [['popularBand', false]]);
    clearBoard(g);
    const c = g.clearings[5]!;
    c.hirelingWarriors.popularBand = 2;
    c.warriors.duchy = 1;
    expect(getClearingRuler(g, 5)).toBeNull();
    c.warriors.duchy = 2;
    expect(getClearingRuler(g, 5)).toBeNull(); // tie with the hireling
    c.warriors.duchy = 3;
    expect(getClearingRuler(g, 5)).toBe('duchy');
    c.warriors = { eyrie: 2 };
    expect(getClearingRuler(g, 5)).toBe('eyrie'); // 7.2.2 rules ties, also against a hireling
    c.warriors = {};
    expect(getClearingRuler(g, 5)).toBeNull();
  });

  it("controlled hireling warriors and buildings count as the controller's for rule, dominance included", () => {
    const g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['vaultKeepers', false]]);
    clearBoard(g);
    control(g, 'vaultKeepers', 'duchy');
    const c = g.clearings[6]!;
    c.warriors = { duchy: 1, lizard: 2 };
    c.hirelingWarriors.vaultKeepers = 1;
    g.hirelings[0]!.buildings = [6];
    expect(getClearingRuler(g, 6)).toBe('duchy');
    expect(getClearingRuler(g, 6, true)).toBe('duchy');
    // Hireling pieces alone suffice for the controller (H.3.1).
    c.warriors = {};
    expect(getClearingRuler(g, 6)).toBe('duchy');
  });
});

describe('Hireling actions and battles (H.2, H.3)', () => {
  it('Forest Patrol moves and battles with Patrol warriors only; the controller scores nothing (H.3.4, H.3.6)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['forestPatrol', false]]);
    control(g, 'forestPatrol', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[1]!.hirelingWarriors.forestPatrol = 3;
    g.hirelings[0]!.warriorsInSupply = 9;
    g.clearings[1]!.warriors.marquise = 2; // Marquise rules origin (5 vs 0) — her warriors stay put
    g.clearings[5]!.buildings = [{ id: 'gx', owner: 'lizard', type: 'garden_rabbit' }];
    const vpBefore = g.players.marquise.vp;
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 1, toClearingId: 5, count: 3, targetFaction: 'lizard' });
    g = settle(g);
    expect(g.clearings[1]!.warriors.marquise).toBe(2);
    expect((g.clearings[5]!.hirelingWarriors.forestPatrol ?? 0) + (g.hirelings[0]!.warriorsInSupply ?? 0)).toBe(12);
    expect(g.players.marquise.vp).toBe(vpBefore);
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 5, targetFaction: 'lizard' })).toThrow(/already acted/);
  });

  it('rejects actions by non-controllers, in the wrong phase, and for ability-only hirelings', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['forestPatrol', false], ['lastDynasty', true]]);
    control(g, 'forestPatrol', 'lizard');
    control(g, 'lastDynasty', 'marquise');
    g.clearings[1]!.hirelingWarriors.forestPatrol = 1;
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 1, toClearingId: 5 })).toThrow(/do not control/);
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'lastDynasty' })).toThrow(/ability/);
    control(g, 'forestPatrol', 'marquise');
    g.turnPhase = 'evening';
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 1, toClearingId: 5 })).toThrow(/Daylight/);
  });

  it('a player battles an enemy hireling with their faction (paid like Battle) and scores for its buildings (H.3.6)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['vaultKeepers', false]]);
    g = toDaylight(g);
    clearBoard(g);
    const h = g.hirelings[0]!;
    g.clearings[9]!.warriors.marquise = 4;
    h.buildings = [9];
    h.buildingsInSupply = 5;
    const actions = g.players.marquise.actionsRemaining;
    const vp = g.players.marquise.vp;
    g = act(g, { type: 'battleHireling', faction: 'marquise', clearingId: 9, hirelingId: 'vaultKeepers' });
    g = settle(g);
    expect(g.players.marquise.actionsRemaining).toBe(actions - 1);
    // Defenseless vault: at least the +1 extra hit removes it.
    expect(g.hirelings[0]!.buildings).toEqual([]);
    expect(g.players.marquise.vp).toBe(vp + 1);
    // Own hireling is not an enemy.
    control(g, 'vaultKeepers', 'marquise');
    g.hirelings[0]!.buildings = [9];
    expect(() => act(g, { type: 'battleHireling', faction: 'marquise', clearingId: 9, hirelingId: 'vaultKeepers' })).toThrow(/not your enemy/);
  });

  it('hireling battle hits remove faction pieces without VP and still trigger Outrage (H.3.6, H.3.7)', () => {
    let g = newGame(['marquise', 'alliance', 'duchy']);
    withHirelings(g, [['lastDynasty', false]]);
    control(g, 'lastDynasty', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[2]!.hirelingWarriors.lastDynasty = 3;
    g.hirelings[0]!.warriorsInSupply = 2;
    g.clearings[2]!.tokens = [{ id: 'sym2', owner: 'alliance', type: 'sympathy' }];
    g.players.alliance.hand = [];
    const vp = g.players.marquise.vp;
    const supporters = g.players.alliance.supporters.length;
    g.players.marquise.hand = [];
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'lastDynasty', clearingId: 2, targetFaction: 'alliance' });
    g = settle(g);
    expect(g.clearings[2]!.tokens.some((t) => t.type === 'sympathy')).toBe(false);
    expect(g.players.marquise.vp).toBe(vp);
    // Outrage: Marquise had no matching card, so a card from the deck went to the supporters.
    expect(g.players.alliance.supporters.length).toBe(supporters + 1);
  });

  it('a defender may ambush an attacking hireling; the hireling controller may not', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['forestPatrol', false]]);
    control(g, 'forestPatrol', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[1]!.hirelingWarriors.forestPatrol = 2;
    g.clearings[1]!.warriors.lizard = 1;
    const ambush = 'std_ambush_bird_1';
    g.players.lizard.hand = [ambush];
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 1, targetFaction: 'lizard' });
    expect(g.pendingPrompts[0]?.kind).toBe('hirelingAmbush');
    expect(g.pendingPrompts[0]?.faction).toBe('lizard');
    g = act(g, { type: 'answerPrompt', faction: 'lizard', choice: ambush });
    // 2 ambush hits remove both attacking Patrol warriors, so the battle ends (4.3.1).
    expect(g.clearings[1]!.hirelingWarriors.forestPatrol ?? 0).toBe(0);
    expect(g.clearings[1]!.warriors.lizard).toBe(1);
    expect(g.players.lizard.hand).not.toContain(ambush);
  });

  it('The Exile exhausts crafted items, one step each (move ignoring rule / remove a warrior)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['theExile', false]]);
    control(g, 'theExile', 'duchy');
    g.activePlayerIndex = 2;
    g.turnPhase = 'daylight';
    clearBoard(g);
    const h = g.hirelings[0]!;
    h.pawnClearingId = 1;
    g.clearings[1]!.warriors.lizard = 2;
    g.players.duchy.craftedItems = ['boot', 'sword'];
    g = act(g, { type: 'useHireling', faction: 'duchy', hirelingId: 'theExile', count: 2, targetFaction: 'lizard', pieceKind: 'warrior' });
    expect(g.clearings[1]!.warriors.lizard).toBe(1);
    expect(g.players.duchy.craftedItemsExhausted).toBe(2);
    const adj = Object.values(g.clearings).find((c) => c.id !== 1 && areClearingsConnectedByPath(g, 1, c.id))!.id;
    g = act(g, { type: 'useHireling', faction: 'duchy', hirelingId: 'theExile', toClearingId: adj });
    expect(g.hirelings[0]!.pawnClearingId).toBe(adj);
    expect(() => act(g, { type: 'useHireling', faction: 'duchy', hirelingId: 'theExile', toClearingId: 1 })).toThrow(/already acted/);
  });

  it('Highway Bandits sit on paths and take a toll from enemies crossing; Popular Band holds back 1 warrior', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['highwayBandits', false], ['popularBand', false]]);
    control(g, 'highwayBandits', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'highwayBandits', clearingId: 1, toClearingId: 5 });
    expect(g.hirelings[0]!.pathPieces).toEqual([[1, 5]]);
    expect(hirelingPieceTotal(g, 'highwayBandits')).toBe(4);
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'highwayBandits', clearingId: 1, toClearingId: 5 })).toThrow();
    g.clearings[5]!.warriors.lizard = 3;
    expect(applyBanditToll(g, 'lizard', 1, 5, 3)).toBe(1);
    expect(g.clearings[5]!.warriors.lizard).toBe(2);
    expect(applyBanditToll(g, 'marquise', 1, 5, 3)).toBe(0); // controller is not an enemy
    g.clearings[5]!.hirelingWarriors.popularBand = 1;
    expect(popularBandMoveLimit(g, 'lizard', 5, 2)).toBe(1);
    expect(popularBandMoveLimit(g, 'lizard', 1, 2)).toBe(2);
  });

  it('Vault Keepers place a Vault (filling a slot) and a Keeper warrior in a clearing the controller rules', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['vaultKeepers', false]]);
    control(g, 'vaultKeepers', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[1]!.warriors.marquise = 1; // clearing 1 has 1 slot
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'vaultKeepers', clearingId: 1 });
    expect(g.hirelings[0]!.buildings).toEqual([1]);
    expect(g.clearings[1]!.hirelingWarriors.vaultKeepers).toBe(1);
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'vaultKeepers', clearingId: 2 })).toThrow();
  });

  it('"remove all enemy pieces" effects remove enemy hireling pieces and score their buildings/tokens', () => {
    const g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['sunwardExpedition', false], ['vaultKeepers', false]]);
    control(g, 'vaultKeepers', 'marquise');
    clearBoard(g);
    const exp = g.hirelings[0]!;
    g.clearings[7]!.hirelingWarriors = { sunwardExpedition: 2, vaultKeepers: 1 };
    exp.warriorsInSupply = 6;
    exp.tokens = [7];
    exp.tokensInSupply = 2;
    const vp = g.players.marquise.vp;
    removeEnemyHirelingPiecesInClearing(g, 7, 'marquise');
    expect(g.clearings[7]!.hirelingWarriors.sunwardExpedition ?? 0).toBe(0);
    expect(g.clearings[7]!.hirelingWarriors.vaultKeepers).toBe(1); // own hireling untouched
    expect(exp.tokens).toEqual([]);
    expect(g.players.marquise.vp).toBe(vp + 1);
  });

  it('Street Band gives a card to another player and draws 1; The Brigand exhausts an item to draw', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['popularBand', true], ['theExile', true]]);
    control(g, 'popularBand', 'marquise');
    control(g, 'theExile', 'marquise');
    g = toDaylight(g);
    const card = g.players.marquise.hand[0]!;
    const handSize = g.players.marquise.hand.length;
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'popularBand', cardId: card, targetFaction: 'lizard' });
    expect(g.players.lizard.hand).toContain(card);
    expect(g.players.marquise.hand.length).toBe(handSize);
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'theExile' })).toThrow(/crafted item/);
    g.players.marquise.craftedItems = ['tea'];
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'theExile' });
    expect(g.players.marquise.hand.length).toBe(handSize + 1);
  });
});

describe('More hireling actions', () => {
  it('Spring Uprising (start of Birdsong): places a matching Uprising warrior and removes 1 enemy piece; not after other Birdsong actions', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['springUprising', false]]);
    control(g, 'springUprising', 'marquise');
    clearBoard(g);
    for (const c of Object.values(g.clearings)) c.buildings = [{ id: `d${c.id}`, owner: 'duchy', type: 'market' }];
    g.turnPhase = 'birdsong';
    g.phaseActions = ['marquiseBuild'];
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'springUprising' })).toThrow(/start of Birdsong/);
    g.phaseActions = [];
    const vp = g.players.marquise.vp;
    g = settle(act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'springUprising' }));
    const placed = Object.values(g.clearings).filter((c) => (c.hirelingWarriors.springUprising ?? 0) > 0);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.buildings).toHaveLength(0); // the Duchy market there was removed
    expect(g.players.marquise.vp).toBe(vp); // H.3.6
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'springUprising' })).toThrow();
  });

  it('Flame Bearers move and burn an enemy building without scoring', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['flameBearers', false]]);
    control(g, 'flameBearers', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[1]!.hirelingWarriors.flameBearers = 2;
    g.hirelings[0]!.warriorsInSupply = 4;
    g.clearings[5]!.buildings = [{ id: 'g5', owner: 'lizard', type: 'garden_rabbit' }];
    const vp = g.players.marquise.vp;
    g = settle(act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'flameBearers', clearingId: 1, toClearingId: 5, targetFaction: 'lizard', pieceKind: 'building' }));
    expect(g.clearings[5]!.hirelingWarriors.flameBearers).toBe(2);
    expect(g.clearings[5]!.buildings).toHaveLength(0);
    expect(g.players.marquise.vp).toBe(vp);
  });

  it('Warm Sun Prophets force an enemy of the controller to battle another player', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['warmSunProphets', false]]);
    control(g, 'warmSunProphets', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[6]!.warriors = { lizard: 3, duchy: 2, marquise: 1 };
    g.players.duchy.hand = [];
    expect(() =>
      act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'warmSunProphets', clearingId: 6, targetFaction: 'marquise', defender: 'duchy' }),
    ).toThrow(/enemy/);
    const vp = g.players.marquise.vp;
    g = settle(act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'warmSunProphets', clearingId: 6, targetFaction: 'lizard', defender: 'duchy' }));
    expect(g.clearings[6]!.hirelingWarriors.warmSunProphets).toBe(1);
    expect(g.log.some((l) => l.text.includes('Lizard') && l.text.includes('Battle in clearing 6'))).toBe(true);
    expect((g.clearings[6]!.warriors.duchy ?? 0) + (g.clearings[6]!.warriors.lizard ?? 0)).toBeLessThanOrEqual(5);
    expect(g.players.marquise.vp).toBe(vp);
  });

  it('hireling moves need the controller to rule origin or destination (H.3.1, 4.2)', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['forestPatrol', false]]);
    control(g, 'forestPatrol', 'marquise');
    g = toDaylight(g);
    clearBoard(g);
    g.clearings[1]!.hirelingWarriors.forestPatrol = 1;
    g.clearings[1]!.warriors.lizard = 3;
    g.clearings[5]!.warriors.lizard = 3;
    expect(() => act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 1, toClearingId: 5 })).toThrow(/rule/);
    g.clearings[1]!.warriors.lizard = 0;
    g = act(g, { type: 'useHireling', faction: 'marquise', hirelingId: 'forestPatrol', clearingId: 1, toClearingId: 5 });
    expect(g.clearings[5]!.hirelingWarriors.forestPatrol).toBe(1);
  });
});

describe('Controller abilities (demoted sides)', () => {
  it('Mole Artisans: the controller draws 1 card whenever they craft an item', () => {
    const g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['sunwardExpedition', true]]);
    control(g, 'sunwardExpedition', 'duchy');
    const before = g.players.duchy.hand.length;
    triggerItemCraftedEffects(g, 'duchy');
    expect(g.players.duchy.hand.length).toBe(before + 1);
    triggerItemCraftedEffects(g, 'lizard');
    expect(g.players.lizard.hand.length).toBe(3);
  });

  it('Feline Physicians: spend a matching card to place warriors removed in battle in a clearing you rule', () => {
    let g = newGame(['marquise', 'lizard', 'duchy']);
    withHirelings(g, [['forestPatrol', true]]);
    control(g, 'forestPatrol', 'lizard');
    clearBoard(g);
    g.clearings[1]!.warriors.lizard = 2; // only clearing Lizard rules
    g.players.lizard.hand = ['std_item_hammer_fox'];
    g.players.lizard.warriorsInSupply = 10;
    offerFelinePhysicians(g, 'lizard', 1, 2); // clearing 1 is fox on Autumn
    expect(g.pendingPrompts[0]?.kind).toBe('hirelingChoice');
    g = act(g, { type: 'answerPrompt', faction: 'lizard', choice: 'std_item_hammer_fox' });
    expect(g.clearings[1]!.warriors.lizard).toBe(4);
    expect(g.players.lizard.hand).toEqual([]);
  });
});

describe('Self-play with hirelings (engine invariants)', () => {
  const GAMES: { map: MapId; seats: FactionId[]; seed: number }[] = [
    { map: 'autumn', seats: ['marquise', 'eyrie'], seed: 31 },
    { map: 'autumn', seats: ['lizard', 'riverfolk', 'duchy'], seed: 32 },
    { map: 'winter', seats: ['hundreds', 'keepers', 'corvid', 'alliance'], seed: 33 },
    { map: 'lake', seats: ['eyrie', 'riverfolk', 'duchy', 'diaspora', 'council'], seed: 34 },
    { map: 'mountain', seats: ['lizard', 'corvid', 'knaves'], seed: 35 },
    { map: 'gorge', seats: ['duchy', 'diaspora', 'council'], seed: 36 },
  ];
  for (const gm of GAMES) {
    it(`${gm.map}: ${gm.seats.join(', ')} + hirelings`, () => {
      const res = playSelfGame(gm.seats, { mapId: gm.map, seed: gm.seed, maxSteps: 900, extra: { useHirelings: true } });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
      for (const h of res.state.hirelings) {
        expect(hirelingPieceTotal(res.state, h.id)).toBe(h.demoted ? 0 : HIRELING_DEFS[h.id].pieces.warriors ?? 0);
        expect(h.controlMarkers).toBeGreaterThanOrEqual(0);
      }
    }, 120_000);
  }
});
