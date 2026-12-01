// Lizard Cult, Riverfolk Company, Underground Duchy, Corvid Conspiracy (Law ch. 10-13).
import { beforeEach, describe, expect, it } from 'vitest';
import { STANDARD_DECK_CARDS } from '../cards';
import { applyAction, createGame, startTurnPhase } from '../engine';
import {
  BURROW_ID,
  canMoveBetween,
  getAdjacentClearings,
  removeAllEnemyPiecesInClearing,
  removeBuildingFromClearing,
  removeTokenFromClearing,
} from '../rules';
import { playSelfGame } from '../selfplay';
import type { Action, BattleContext, CardSuit, FactionId, GameState, MapId, SeatKind } from '../types';

// Autumn map suits: fox 1,6,8,12 · rabbit 3,4,5,10 · mouse 2,7,9,11. Paths include 1-5, 1-9, 1-10, 12-4, 12-8.

function game(seats: FactionId[], seatKind: SeatKind = 'human', extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState {
  const g = createGame({ seed: 7, mapId: 'autumn', deckId: 'standard', ...extra, seats: seats.map((f) => ({ faction: f, name: f, seatKind })) });
  // Blank board so each test sets up exactly what it needs.
  for (const c of Object.values(g.clearings)) {
    c.warriors = {};
    c.buildings = [];
    c.tokens = [];
  }
  for (const f of seats) {
    g.players[f].hand = [];
    g.players[f].warriorsInSupply = 20;
  }
  g.pendingPrompts = [];
  return g;
}

/** Put `faction` on turn in `phase` (runs that phase's automatic hook). */
function turn(g: GameState, faction: FactionId, phase: GameState['turnPhase']): void {
  g.activePlayerIndex = g.factions.indexOf(faction);
  startTurnPhase(g, phase);
}

const used = new Set<string>();
beforeEach(() => used.clear());
function card(suit: CardSuit): string {
  const c = STANDARD_DECK_CARDS.find((x) => x.suit === suit && x.kind !== 'ambush' && x.kind !== 'dominance' && !used.has(x.id));
  if (!c) throw new Error(`no ${suit} card`);
  used.add(c.id);
  return c.id;
}

const act = (g: GameState, a: Action) => applyAction(g, a);
const tunnel = (g: GameState, cid: number) => g.clearings[cid]!.tokens.push({ id: `t${cid}`, owner: 'duchy', type: 'tunnel' });
const building = (g: GameState, cid: number, owner: FactionId, type: 'citadel' | 'market' | 'garden_fox' | 'workshop' | 'roost') =>
  g.clearings[cid]!.buildings.push({ id: `${owner}_${type}_${cid}_${g.clearings[cid]!.buildings.length}`, owner, type });

describe('Underground Duchy — the Burrow (12.2.2)', () => {
  it('is adjacent to every tunnel clearing, for the Duchy only', () => {
    const g = game(['duchy', 'corvid']);
    tunnel(g, 1);
    tunnel(g, 7);
    expect(getAdjacentClearings(g, BURROW_ID, 'duchy').sort()).toEqual([1, 7]);
    expect(getAdjacentClearings(g, 1, 'duchy')).toContain(BURROW_ID);
    expect(getAdjacentClearings(g, 2, 'duchy')).not.toContain(BURROW_ID);
    expect(getAdjacentClearings(g, 1, 'corvid')).not.toContain(BURROW_ID);
    expect(getAdjacentClearings(g, 1)).not.toContain(BURROW_ID);
    expect(canMoveBetween(g, 'corvid', 1, BURROW_ID)).toBe(false);
    expect(canMoveBetween(g, 'duchy', BURROW_ID, 7)).toBe(true);
    expect(canMoveBetween(g, 'duchy', BURROW_ID, 2)).toBe(false);
    // Nothing generic iterates the Burrow
    expect(g.clearings[BURROW_ID]).toBeUndefined();
  });

  it('allows Move in and out of the Burrow (one Assembly action each)', () => {
    let g = game(['duchy', 'corvid']);
    tunnel(g, 1);
    tunnel(g, 7);
    g.clearings[1]!.warriors.corvid = 3; // the Duchy does not rule clearing 1, but always rules the Burrow
    g.players.duchy.burrowWarriors = 3;
    turn(g, 'duchy', 'daylight');
    g = act(g, { type: 'move', faction: 'duchy', fromClearingId: BURROW_ID, toClearingId: 1, count: 2 });
    expect(g.players.duchy.burrowWarriors).toBe(1);
    expect(g.clearings[1]!.warriors.duchy).toBe(2);
    g = act(g, { type: 'move', faction: 'duchy', fromClearingId: 1, toClearingId: BURROW_ID, count: 1 });
    expect(g.players.duchy.burrowWarriors).toBe(2);
    expect(g.players.duchy.actionsRemaining).toBe(0);
    expect(() => act(g, { type: 'move', faction: 'duchy', fromClearingId: BURROW_ID, toClearingId: 7, count: 1 })).toThrow(/Assembly/);
  });

  it('Dig validates the Burrow, the count and tunnel removal (12.5.1.V, 12.2.4)', () => {
    let g = game(['duchy', 'corvid']);
    turn(g, 'duchy', 'daylight');
    const fox = card('fox');
    g.players.duchy.hand = [fox];
    g.players.duchy.burrowWarriors = 0;
    expect(() => act(g, { type: 'duchyDig', faction: 'duchy', clearingId: 1, cardId: fox, count: 1 })).toThrow(/Burrow/);
    g.players.duchy.burrowWarriors = 5;
    expect(() => act(g, { type: 'duchyDig', faction: 'duchy', clearingId: 1, cardId: fox, count: 5 })).toThrow(/1 to 4/);
    expect(() => act(g, { type: 'duchyDig', faction: 'duchy', clearingId: 1, cardId: fox, count: 2, removeTunnelClearingId: 9 })).toThrow(/all three/);
    // All three tunnels on the map: the chosen one is removed first.
    tunnel(g, 2);
    tunnel(g, 3);
    tunnel(g, 4);
    g.players.duchy.tunnelsInSupply = 0;
    g = act(g, { type: 'duchyDig', faction: 'duchy', clearingId: 1, cardId: fox, count: 4, removeTunnelClearingId: 3 });
    expect(g.clearings[3]!.tokens.some((t) => t.type === 'tunnel')).toBe(false);
    expect(g.clearings[1]!.tokens.some((t) => t.type === 'tunnel')).toBe(true);
    expect(g.players.duchy.tunnelsInSupply).toBe(0);
    expect(g.clearings[1]!.warriors.duchy).toBe(4);
    expect(g.players.duchy.burrowWarriors).toBe(1);
  });

  it('Marshal moves the chosen number of warriors and never creates warriors (4.2)', () => {
    let g = game(['duchy', 'corvid']);
    g.players.duchy.swayedMinisters = ['marshal'];
    g.clearings[1]!.warriors.duchy = 3;
    turn(g, 'duchy', 'daylight');
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'marshal', clearingId: 2, toClearingId: 5, count: 1 })).toThrow();
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'marshal', clearingId: 1, toClearingId: 5, count: 4 })).toThrow(/1 to 3/);
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'marshal', clearingId: 1, toClearingId: 5, count: 2 });
    expect(g.clearings[1]!.warriors.duchy).toBe(1);
    expect(g.clearings[5]!.warriors.duchy).toBe(2);
  });

  it('Brigadier takes up to two moves (or two battles), not one of each', () => {
    let g = game(['duchy', 'corvid']);
    g.players.duchy.swayedMinisters = ['brigadier', 'captain'];
    g.clearings[1]!.warriors.duchy = 4;
    g.clearings[9]!.warriors.corvid = 1;
    turn(g, 'duchy', 'daylight');
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'brigadier', clearingId: 1, toClearingId: 5, count: 1 });
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'brigadier', clearingId: 9, defender: 'corvid' })).toThrow(/not one of each/);
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'brigadier', clearingId: 1, toClearingId: 9, count: 2 });
    expect(g.clearings[5]!.warriors.duchy).toBe(1);
    expect(g.clearings[9]!.warriors.duchy).toBe(2);
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'brigadier', clearingId: 1, toClearingId: 10, count: 1 })).toThrow();
  });

  it('Mayor copies only a swayed noble or squire', () => {
    let g = game(['duchy', 'corvid']);
    g.players.duchy.swayedMinisters = ['mayor', 'marshal', 'earl'];
    g.clearings[1]!.warriors.duchy = 2;
    turn(g, 'duchy', 'daylight');
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'mayor' })).toThrow(/choose/);
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'mayor', copiedMinister: 'captain', clearingId: 1, defender: 'corvid' })).toThrow(/swayed/);
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'mayor', copiedMinister: 'earl' })).toThrow(/noble or squire/);
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'mayor', copiedMinister: 'mayor' })).toThrow();
    // Marshal already used this turn: the Mayor may still take its action.
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'marshal', clearingId: 1, toClearingId: 5, count: 1 });
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'mayor', copiedMinister: 'marshal', clearingId: 1, toClearingId: 9, count: 1 });
    expect(g.clearings[9]!.warriors.duchy).toBe(1);
  });

  it('Banker spends same-suit cards from hand (birds wild)', () => {
    let g = game(['duchy', 'corvid']);
    g.players.duchy.swayedMinisters = ['banker'];
    const [f1, f2, m1, b1] = [card('fox'), card('fox'), card('mouse'), card('bird')];
    g.players.duchy.hand = [f1, f2, m1, b1];
    turn(g, 'duchy', 'daylight');
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'banker', cardIds: [f1, m1] })).toThrow(/same suit/);
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'banker', cardIds: [f1, 'not_a_card'] })).toThrow();
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'banker', cardIds: [f1, f1] })).toThrow();
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'banker', cardIds: [f1, f2, b1] });
    expect(g.players.duchy.vp).toBe(3);
    expect(g.players.duchy.hand).toEqual([m1]);
  });

  it('enforces Assembly -> Parliament -> Sway (12.5)', () => {
    let g = game(['duchy', 'corvid']);
    g.players.duchy.swayedMinisters = ['baron'];
    turn(g, 'duchy', 'daylight');
    g = act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'baron' });
    expect(() => act(g, { type: 'duchyRecruit', faction: 'duchy' })).toThrow(/Assembly, then Parliament/);
    g.clearings[1]!.warriors.duchy = 1;
    g.clearings[2]!.warriors.duchy = 1;
    const [a, b] = [card('fox'), card('mouse')];
    g.players.duchy.hand = [a, b];
    g = act(g, { type: 'duchySway', faction: 'duchy', ministerId: 'captain', cardIds: [a, b] });
    g.players.duchy.swayedMinisters.push('marshal');
    expect(() => act(g, { type: 'duchyMinister', faction: 'duchy', ministerId: 'marshal', clearingId: 1, toClearingId: 5 })).toThrow(/Parliament, then Sway/);
  });

  it('Sway needs one matching clearing with a Duchy piece per revealed card (12.5.3.II)', () => {
    const g = game(['duchy', 'corvid']);
    g.clearings[1]!.warriors.duchy = 1; // fox
    g.players.duchy.burrowWarriors = 5; // the Burrow is unsuited
    const [f1, f2, r1, bird] = [card('fox'), card('fox'), card('rabbit'), card('bird')];
    g.players.duchy.hand = [f1, f2, r1, bird];
    turn(g, 'duchy', 'daylight');
    expect(() => act(g, { type: 'duchySway', faction: 'duchy', ministerId: 'captain', cardIds: [f1, r1] })).toThrow(/12.5.3/);
    expect(() => act(g, { type: 'duchySway', faction: 'duchy', ministerId: 'captain', cardIds: [f1, f2] })).toThrow(/12.5.3/);
    g.clearings[2]!.warriors.duchy = 1; // mouse: the bird is wild
    const ok = act(g, { type: 'duchySway', faction: 'duchy', ministerId: 'captain', cardIds: [f1, bird] });
    expect(ok.players.duchy.swayedMinisters).toContain('captain');
  });

  it('Price of Failure fires once per removal event; the Duchy chooses among tied ministers (12.2.3)', () => {
    // One battle removes two buildings: one minister lost.
    const g = game(['duchy', 'corvid']);
    g.players.duchy.seatKind = 'ai';
    g.players.duchy.swayedMinisters = ['captain', 'brigadier', 'earl'];
    building(g, 11, 'duchy', 'citadel');
    building(g, 11, 'duchy', 'market');
    g.activeBattle = { clearingId: 11, attacker: 'corvid', defender: 'duchy' } as BattleContext;
    removeBuildingFromClearing(g, 11, 0, 'corvid', true);
    removeBuildingFromClearing(g, 11, 0, 'corvid', true);
    expect(g.players.duchy.swayedMinisters.sort()).toEqual(['brigadier', 'captain']);
    // A Bomb (one effect) also counts once.
    building(g, 7, 'duchy', 'citadel');
    building(g, 7, 'duchy', 'market');
    g.activeBattle = null;
    removeAllEnemyPiecesInClearing(g, 7, 'corvid');
    expect(g.players.duchy.swayedMinisters).toEqual(['captain']);
    // Separate events each cost a minister.
    building(g, 2, 'duchy', 'market');
    removeBuildingFromClearing(g, 2, 0, 'corvid');
    expect(g.players.duchy.swayedMinisters).toEqual([]);
  });

  it('asks a human Duchy which tied minister returns', () => {
    let g = game(['duchy', 'corvid']);
    g.players.duchy.swayedMinisters = ['baron', 'earl', 'captain'];
    g.players.duchy.hand = [card('fox')];
    building(g, 2, 'duchy', 'market');
    turn(g, 'corvid', 'daylight');
    removeBuildingFromClearing(g, 2, 0, 'corvid');
    expect(g.pendingPrompts[0]?.kind).toBe('duchyPriceOfFailure');
    expect(g.pendingPrompts[0]?.options?.map((o) => o.key).sort()).toEqual(['baron', 'earl']);
    g = act(g, { type: 'answerPrompt', faction: 'duchy', choice: 'earl' });
    expect(g.players.duchy.swayedMinisters.sort()).toEqual(['baron', 'captain']);
    expect(g.players.duchy.hand).toEqual([]); // then discards a random card
    expect(g.players.duchy.crownsRemaining.lord).toBe(3); // the crown is not returned to the board
  });

  it('Duchy Birdsong leaves a window to buy Riverfolk services (11.2.6)', () => {
    const g = game(['duchy', 'riverfolk']);
    g.players.riverfolk.hand = [card('rabbit')];
    turn(g, 'duchy', 'birdsong');
    expect(g.turnPhase).toBe('birdsong');
    const g2 = act(g, { type: 'riverfolkBuyService', faction: 'duchy', service: 'riverboats' });
    expect(g2.players.duchy.hasRiverboatsThisTurn).toBe(true);
    // Without the Riverfolk the Duchy Birdsong advances on its own.
    const solo = game(['duchy', 'corvid']);
    turn(solo, 'duchy', 'birdsong');
    expect(solo.turnPhase).toBe('daylight');
  });
});

describe('Lizard Cult (ch. 10)', () => {
  it('cannot use the generic Move/Battle; Crusade moves then may battle (10.4.3.I)', () => {
    let g = game(['lizard', 'corvid']);
    turn(g, 'lizard', 'birdsong');
    const p = g.players.lizard;
    p.outcastSuit = 'fox';
    p.outcastHated = false;
    p.acolytes = 4;
    g.clearings[1]!.warriors.lizard = 3; // fox
    g.clearings[5]!.warriors.corvid = 1;
    g.turnPhase = 'daylight';
    expect(() => act(g, { type: 'move', faction: 'lizard', fromClearingId: 1, toClearingId: 5, count: 1 })).toThrow(/generic Move/);
    g.turnPhase = 'birdsong';
    expect(() => act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'crusade', clearingId: 1, toClearingId: 5, count: 4 })).toThrow(/1 to 3/);
    expect(() => act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'crusade', clearingId: 1, toClearingId: 3, count: 1 })).toThrow(/cannot move/);
    g = act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'crusade', clearingId: 1, toClearingId: 5, count: 2, targetFaction: 'corvid' });
    expect(g.players.lizard.acolytes).toBe(2);
    expect(g.clearings[1]!.warriors.lizard).toBe(1);
    expect(g.log.some((l) => l.text.includes('Battle in clearing 5'))).toBe(true);
  });

  it('Sanctify places a garden of the Outcast suit (10.4.3.III) and needs an enemy building', () => {
    let g = game(['lizard', 'corvid'], 'human', { useLandmarks: ['lostCity'] });
    const lc = g.lostCityClearingId!;
    const printed = g.clearings[lc]!.printedSuit!;
    const outcast = (['fox', 'rabbit', 'mouse'] as const).find((s) => s !== printed)!;
    turn(g, 'lizard', 'birdsong');
    g.players.lizard.outcastSuit = outcast;
    g.players.lizard.outcastHated = false;
    g.players.lizard.acolytes = 3;
    const before = g.players.lizard.gardensBuilt[outcast];
    g.clearings[lc]!.slots = 3;
    g.clearings[lc]!.ruinItems = [];
    building(g, lc, 'lizard', 'garden_fox');
    expect(() => act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'sanctify', clearingId: lc })).toThrow(/Sanctify/);
    g.clearings[lc]!.buildings = [];
    g.clearings[lc]!.buildings.push({ id: 'enemyB', owner: 'corvid', type: 'workshop' });
    g = act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'sanctify', clearingId: lc, buildingId: 'enemyB' });
    expect(g.clearings[lc]!.buildings.map((b) => b.type)).toEqual([`garden_${outcast}`]);
    expect(g.players.lizard.gardensBuilt[outcast]).toBe(before + 1);
  });

  it('Convert targets enemy warriors only and can use the returned acolytes', () => {
    let g = game(['lizard', 'corvid']);
    turn(g, 'lizard', 'birdsong');
    g.players.lizard.outcastSuit = 'mouse';
    g.players.lizard.outcastHated = false;
    g.players.lizard.acolytes = 2;
    g.players.lizard.warriorsInSupply = 0;
    g.clearings[2]!.warriors.corvid = 2;
    g.clearings[2]!.warriors.lizard = 1;
    expect(() => act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'convert', clearingId: 2, targetFaction: 'lizard' })).toThrow(/Convert/);
    g = act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'convert', clearingId: 2, targetFaction: 'corvid' });
    expect(g.clearings[2]!.warriors.corvid).toBe(1);
    expect(g.clearings[2]!.warriors.lizard).toBe(2);
  });
});

describe('Riverfolk Company (ch. 11)', () => {
  it('services are bought only at the start of the buyer Birdsong, within the limit (11.2.6)', () => {
    let g = game(['lizard', 'riverfolk']);
    const rfCard = card('rabbit');
    g.players.riverfolk.hand = [rfCard, card('fox')];
    g.players.lizard.acolytes = 0;
    turn(g, 'lizard', 'birdsong');
    g = act(g, { type: 'riverfolkBuyService', faction: 'lizard', service: 'handCard', cardId: rfCard });
    expect(g.players.lizard.hand).toEqual([rfCard]);
    expect(g.players.riverfolk.payments.filter((f) => f === 'lizard')).toHaveLength(2);
    expect(() => act(g, { type: 'riverfolkBuyService', faction: 'lizard', service: 'riverboats' })).toThrow(/limit/);
    // A trade post with the buyer's pieces raises the limit; any other Birdsong action closes the window.
    g.clearings[1]!.tokens.push({ id: 'tp', owner: 'riverfolk', type: 'tradepost_fox' });
    g.clearings[1]!.warriors.lizard = 1;
    const g2 = act(g, { type: 'riverfolkBuyService', faction: 'lizard', service: 'riverboats' });
    expect(g2.players.lizard.hasRiverboatsThisTurn).toBe(true);
    g.players.lizard.acolytes = 3;
    g.players.lizard.outcastSuit = 'fox';
    g.clearings[1]!.warriors.corvid = 0;
    g.clearings[1]!.warriors.riverfolk = 1;
    g = act(g, { type: 'lizardConspiracy', faction: 'lizard', kind: 'convert', clearingId: 1, targetFaction: 'riverfolk' });
    expect(() => act(g, { type: 'riverfolkBuyService', faction: 'lizard', service: 'riverboats' })).toThrow(/start of your Birdsong/);
  });

  it('the Vagabond chooses which items to exhaust and cannot buy Mercenaries', () => {
    let g = game(['vagabond', 'riverfolk']);
    const vb = g.players.vagabond;
    vb.vagabondItems = [
      { id: 'i1', type: 'boot', exhausted: false, damaged: false },
      { id: 'i2', type: 'sword', exhausted: false, damaged: false },
      { id: 'i3', type: 'torch', exhausted: false, damaged: false },
    ];
    turn(g, 'vagabond', 'birdsong');
    expect(() => act(g, { type: 'riverfolkBuyService', faction: 'vagabond', service: 'mercenaries' })).toThrow(/Mercenaries/);
    expect(() => act(g, { type: 'riverfolkBuyService', faction: 'vagabond', service: 'riverboats', itemIds: ['i1'] })).toThrow(/exactly 2/);
    g = act(g, { type: 'riverfolkBuyService', faction: 'vagabond', service: 'riverboats', itemIds: ['i1', 'i3'] });
    expect(g.players.vagabond.vagabondItems.map((i) => i.exhausted)).toEqual([true, false, true]);
  });

  it('lets the Riverfolk choose which fund to commit or spend (11.5)', () => {
    let g = game(['riverfolk', 'lizard']);
    const rf = g.players.riverfolk;
    turn(g, 'riverfolk', 'daylight');
    rf.funds = ['lizard', 'lizard', 'riverfolk'];
    g.deck = [card('fox'), card('fox')];
    expect(() => act(g, { type: 'riverfolkDraw', faction: 'riverfolk', fundOwner: 'corvid' })).toThrow();
    g = act(g, { type: 'riverfolkDraw', faction: 'riverfolk', fundOwner: 'lizard' });
    expect(g.players.riverfolk.funds).toEqual(['lizard', 'riverfolk']);
    expect(g.players.riverfolk.committed).toEqual(['lizard']);
    // Default keeps pairs: with [lizard, lizard, riverfolk] the lone riverfolk fund is used.
    g.players.riverfolk.funds = ['lizard', 'lizard', 'riverfolk'];
    g = act(g, { type: 'riverfolkRecruit', faction: 'riverfolk', clearingId: 4 });
    expect(g.players.riverfolk.funds).toEqual(['lizard', 'lizard']);
    // Generic move commits the chosen fund.
    g.clearings[4]!.warriors.riverfolk = 2;
    g = act(g, { type: 'move', faction: 'riverfolk', fromClearingId: 4, toClearingId: 7, count: 1, fundOwner: 'lizard' });
    expect(g.players.riverfolk.funds).toEqual(['lizard']);
  });

  it('Evening: discard down to five first, then Set Costs, then end the turn (11.6)', () => {
    let g = game(['riverfolk', 'lizard']);
    turn(g, 'riverfolk', 'daylight');
    expect(() => act(g, { type: 'riverfolkSetPrices', faction: 'riverfolk', handCard: 3, riverboats: 1, mercenaries: 4 })).toThrow(/Evening/);
    g.players.riverfolk.hand = [card('fox'), card('fox'), card('mouse'), card('mouse'), card('rabbit'), card('rabbit'), card('bird')];
    g = act(g, { type: 'endPhase', faction: 'riverfolk' });
    expect(g.turnPhase).toBe('evening');
    expect(g.pendingPrompts[0]?.kind).toBe('discardDownToFive');
    g = act(g, { type: 'answerPrompt', faction: 'riverfolk', choice: g.pendingPrompts[0]!.options![0]!.key });
    g = act(g, { type: 'answerPrompt', faction: 'riverfolk', choice: g.pendingPrompts[0]!.options![0]!.key });
    expect(g.players.riverfolk.hand).toHaveLength(5);
    expect(g.turnPhase).toBe('evening');
    expect(g.factions[g.activePlayerIndex]).toBe('riverfolk');
    expect(() => act(g, { type: 'riverfolkSetPrices', faction: 'riverfolk', handCard: 5 as never, riverboats: 1, mercenaries: 4 })).toThrow();
    g = act(g, { type: 'riverfolkSetPrices', faction: 'riverfolk', handCard: 3, riverboats: 1, mercenaries: 4 });
    expect(g.players.riverfolk.serviceCosts).toEqual({ handCard: 3, riverboats: 1, mercenaries: 4 });
    g = act(g, { type: 'endPhase', faction: 'riverfolk' });
    expect(g.factions[g.activePlayerIndex]).toBe('lizard');
  });

  it('Trade Disruption: the Riverfolk choose which half of their funds to remove (11.2.5.I)', () => {
    let g = game(['riverfolk', 'corvid']);
    g.players.riverfolk.funds = ['corvid', 'corvid', 'riverfolk', 'riverfolk'];
    g.clearings[1]!.tokens.push({ id: 'tp', owner: 'riverfolk', type: 'tradepost_fox' });
    turn(g, 'corvid', 'daylight');
    removeTokenFromClearing(g, 1, 0, 'corvid');
    expect(g.pendingPrompts[0]?.kind).toBe('riverfolkTradeDisruption');
    g = act(g, { type: 'answerPrompt', faction: 'riverfolk', choice: 'riverfolk' });
    expect(g.pendingPrompts[0]?.kind).toBe('riverfolkTradeDisruption');
    g = act(g, { type: 'answerPrompt', faction: 'riverfolk', choice: 'corvid' });
    expect(g.players.riverfolk.funds.sort()).toEqual(['corvid', 'riverfolk']);
    expect(g.pendingPrompts).toHaveLength(0);
    // With a single owner left there is no choice: it resolves at once.
    g.players.riverfolk.funds = ['corvid', 'corvid', 'corvid'];
    g.clearings[2]!.tokens.push({ id: 'tp2', owner: 'riverfolk', type: 'tradepost_mouse' });
    removeTokenFromClearing(g, 2, 0, 'corvid');
    expect(g.players.riverfolk.funds).toEqual(['corvid']);
  });
});

describe('Corvid Conspiracy (ch. 13)', () => {
  it('Birdsong order is Craft -> Flip -> Recruit (13.4)', () => {
    let g = game(['corvid', 'lizard']);
    g.clearings[1]!.warriors.corvid = 1;
    g.clearings[1]!.tokens.push({ id: 'p1', owner: 'corvid', type: 'plot', plotType: 'snare', faceUp: false });
    g.clearings[2]!.warriors.corvid = 1;
    g.clearings[2]!.tokens.push({ id: 'p2', owner: 'corvid', type: 'plot', plotType: 'raid', faceUp: false });
    const fox = card('fox');
    g.players.corvid.hand = [fox];
    turn(g, 'corvid', 'birdsong');
    g = act(g, { type: 'corvidFlipPlot', faction: 'corvid', clearingId: 1 });
    g = act(g, { type: 'corvidRecruit', faction: 'corvid', cardId: fox });
    expect(() => act(g, { type: 'corvidFlipPlot', faction: 'corvid', clearingId: 2 })).toThrow(/Craft, then Flip Plots, then Recruit/);
  });

  it('Exposure: an enemy on its own turn, with pieces there and a matching card (13.2.4)', () => {
    let g = game(['lizard', 'corvid', 'riverfolk']);
    g.clearings[1]!.tokens.push({ id: 'p1', owner: 'corvid', type: 'plot', plotType: 'snare', faceUp: false });
    const [fox, mouse, fox2] = [card('fox'), card('mouse'), card('fox')];
    g.players.lizard.hand = [fox, mouse, fox2];
    g.players.corvid.hand = [card('rabbit')];
    turn(g, 'corvid', 'daylight');
    expect(() => act(g, { type: 'corvidExposure', faction: 'corvid', clearingId: 1, cardId: g.players.corvid.hand[0]!, guessedPlot: 'snare' })).toThrow(/enemy/);
    turn(g, 'lizard', 'daylight');
    expect(() => act(g, { type: 'corvidExposure', faction: 'lizard', clearingId: 1, cardId: fox, guessedPlot: 'snare' })).toThrow(/pieces/);
    g.clearings[1]!.warriors.lizard = 1;
    expect(() => act(g, { type: 'corvidExposure', faction: 'lizard', clearingId: 1, cardId: mouse, guessedPlot: 'snare' })).toThrow(/matching/);
    g = act(g, { type: 'corvidExposure', faction: 'lizard', clearingId: 1, cardId: fox, guessedPlot: 'bomb' });
    expect(g.players.corvid.hand).toContain(fox);
    g = act(g, { type: 'corvidExposure', faction: 'lizard', clearingId: 1, cardId: fox2, guessedPlot: 'snare' });
    expect(g.clearings[1]!.tokens.some((t) => t.type === 'plot')).toBe(false);
    expect(g.players.lizard.vp).toBe(1);
    expect(g.players.lizard.hand).toContain(fox2);
    // The Riverfolk Evening window is already their last step (Set Costs): no Exposure (1.4.3).
    g.clearings[2]!.tokens.push({ id: 'p2', owner: 'corvid', type: 'plot', plotType: 'raid', faceUp: false });
    g.clearings[2]!.warriors.riverfolk = 1;
    const m = card('mouse');
    g.players.riverfolk.hand = [m];
    turn(g, 'riverfolk', 'evening');
    expect(() => act(g, { type: 'corvidExposure', faction: 'riverfolk', clearingId: 2, cardId: m, guessedPlot: 'raid' })).toThrow(/last step/);
  });

  it('a Bomb lets a human Vagabond choose the 3 items damaged by Full Removal (9.2.2.I)', () => {
    let g = game(['corvid', 'vagabond']);
    g.clearings[1]!.warriors.corvid = 1;
    g.clearings[1]!.tokens.push({ id: 'pb', owner: 'corvid', type: 'plot', plotType: 'bomb', faceUp: false });
    const vb = g.players.vagabond;
    vb.vagabondClearingOrForest = '1';
    vb.vagabondItems = ['boot', 'sword', 'torch', 'tea', 'bag'].map((type, i) => ({ id: `v${i}`, type: type as never, exhausted: false, damaged: false }));
    turn(g, 'corvid', 'birdsong');
    g = act(g, { type: 'corvidFlipPlot', faction: 'corvid', clearingId: 1 });
    expect(g.pendingPrompts[0]?.kind).toBe('corvidBombVagabondDamage');
    for (const id of ['v4', 'v0', 'v2']) g = act(g, { type: 'answerPrompt', faction: 'vagabond', choice: id });
    expect(g.players.vagabond.vagabondItems.filter((i) => i.damaged).map((i) => i.id).sort()).toEqual(['v0', 'v2', 'v4']);
    expect(g.pendingPrompts).toHaveLength(0);
    expect(g.clearings[1]!.tokens.some((t) => t.type === 'plot')).toBe(false);
  });

  it('Exert grants exactly one Daylight action in Evening and skips the draw (13.6.1)', () => {
    let g = game(['corvid', 'lizard']);
    g.clearings[1]!.warriors.corvid = 4;
    g.clearings[9]!.warriors.corvid = 4;
    turn(g, 'corvid', 'daylight');
    g = act(g, { type: 'endPhase', faction: 'corvid' });
    expect(g.turnPhase).toBe('evening');
    expect(() => act(g, { type: 'corvidPlot', faction: 'corvid', clearingId: 1, plotType: 'bomb' })).toThrow(/Exert/);
    g = act(g, { type: 'corvidExert', faction: 'corvid' });
    expect(() => act(g, { type: 'corvidExert', faction: 'corvid' })).toThrow(/Already/);
    g = act(g, { type: 'corvidPlot', faction: 'corvid', clearingId: 1, plotType: 'bomb' });
    expect(() => act(g, { type: 'corvidPlot', faction: 'corvid', clearingId: 9, plotType: 'snare' })).toThrow(/one action/);
    const deck = g.deck.length;
    g = act(g, { type: 'endPhase', faction: 'corvid' });
    expect(g.deck.length).toBe(deck);
    expect(g.factions[g.activePlayerIndex]).toBe('lizard');
  });
});

describe('Self-play with Riverfolk & Underworld factions', () => {
  const LINEUPS: { map: MapId; seats: FactionId[]; seed: number; seatKind?: SeatKind }[] = [
    { map: 'autumn', seats: ['duchy', 'lizard', 'riverfolk', 'corvid'], seed: 21 },
    { map: 'lake', seats: ['riverfolk', 'duchy', 'corvid', 'lizard'], seed: 22 },
    { map: 'mountain', seats: ['corvid', 'riverfolk', 'duchy'], seed: 23 },
    // Human seats driven by the AI exercise the human-only prompts (Price of Failure, Trade Disruption, discards).
    { map: 'winter', seats: ['lizard', 'riverfolk', 'duchy', 'corvid'], seed: 24, seatKind: 'human' },
  ];
  for (const l of LINEUPS) {
    it(`${l.map}: ${l.seats.join(', ')}${l.seatKind ? ` (${l.seatKind})` : ''}`, () => {
      const res = playSelfGame(l.seats, { mapId: l.map, seed: l.seed, maxSteps: 900, seatKind: l.seatKind });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
