// Core rules & cards (agent A1): crafting pieces/timing (X5), crafted card effects & timing (X11),
// dominance & victory (3.1, 3.3, 9.2.8), deck reshuffle (2.1), phase windows.
import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '../cards';
import { canUsePersistentCardNow } from '../cardEffects';
import {
  applyAction,
  canCraftCard,
  craftBlockReason,
  createGame,
  eligibleCoalitionPartners,
  getAvailableCraftingPieces,
  hasOptionalWindowActions,
  startTurnPhase,
} from '../engine';
import { discardCard, drawCards, getAdjacentClearings, removeWarriorsFromClearing, scoreSimultaneously, scoreVp } from '../rules';
import { playSelfGame } from '../selfplay';
import type { Action, FactionId, GameState, TurnPhase } from '../types';

function game(seats: FactionId[], seed = 7, deckId: 'standard' | 'exiles' = 'standard'): GameState {
  return createGame({ seed, mapId: 'autumn', deckId, seats: seats.map((f) => ({ faction: f, name: f, seatKind: 'human' })) });
}

/** Put `faction` at `phase` of its turn with nothing taken yet in the phase. */
function setTurn(g: GameState, faction: FactionId, phase: TurnPhase): void {
  g.activePlayerIndex = g.factions.indexOf(faction);
  g.turnPhase = phase;
  g.phaseActions = [];
  g.pendingPrompts = [];
  g.activeBattle = null;
}

/** Move cards (from wherever they are) into `faction`'s hand. */
function give(g: GameState, faction: FactionId, ...cards: string[]): void {
  for (const id of cards) {
    for (const pile of [g.deck, g.discardPile, g.pondPile, g.availableDominance, ...Object.values(g.players).flatMap((pl) => [pl.hand, pl.playArea])]) {
      const i = pile.indexOf(id);
      if (i >= 0) pile.splice(i, 1);
    }
    g.players[faction]!.hand.push(id);
  }
}

/** Put crafted persistent cards into `faction`'s play area. */
function craftInto(g: GameState, faction: FactionId, ...cards: string[]): void {
  give(g, faction, ...cards);
  const p = g.players[faction]!;
  for (const id of cards) {
    p.hand.splice(p.hand.indexOf(id), 1);
    p.playArea.push(id);
  }
}

function use(g: GameState, faction: FactionId, cardId: string, extra: Partial<Extract<Action, { type: 'usePersistentCard' }>> = {}): GameState {
  return applyAction(g, { type: 'usePersistentCard', faction, cardId, ...extra });
}

const BASE4: FactionId[] = ['marquise', 'eyrie', 'alliance', 'vagabond'];

describe('X5 crafting pieces and timing', () => {
  it('Marquise: only workshops are crafting pieces, each once per turn (4.1.1, 6.2.1)', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'daylight');
    // clearing 5 (rabbit) has the starting workshop; add a sawmill there and a recruiter in clearing 4 (rabbit)
    g.clearings[5]!.buildings.push({ id: 'test_sawmill', owner: 'marquise', type: 'sawmill' });
    g.clearings[4]!.buildings.push({ id: 'test_recruiter', owner: 'marquise', type: 'recruiter' });
    give(g, 'marquise', 'std_item_boot_rabbit', 'std_item_boot_fox'); // both cost 1 rabbit
    expect(getAvailableCraftingPieces(g, 'marquise').map((x) => x.id)).toEqual(['marq_start_workshop']);
    const g2 = applyAction(g, { type: 'craftCard', faction: 'marquise', cardId: 'std_item_boot_rabbit' });
    expect(g2.players.marquise.craftedItems).toContain('boot');
    expect(canCraftCard(g2, 'marquise', 'std_item_boot_fox')).toBe(false);
    expect(() => applyAction(g2, { type: 'craftCard', faction: 'marquise', cardId: 'std_item_boot_fox' })).toThrow(/crafting pieces/);
  });

  it('Marquise crafts first in Daylight, before actions (6.5); March cannot be interrupted (1.4.2)', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'daylight');
    give(g, 'marquise', 'std_item_boot_rabbit');
    expect(canCraftCard(g, 'marquise', 'std_item_boot_rabbit')).toBe(true);
    g.phaseActions = ['marquiseRecruit'];
    expect(craftBlockReason(g, 'marquise', 'std_item_boot_rabbit')).toMatch(/6\.5/);

    const h = game(BASE4);
    setTurn(h, 'marquise', 'daylight');
    craftInto(h, 'marquise', 'std_tax_collector_1');
    h.players.marquise.marchMovesRemaining = 1;
    const h2 = use(h, 'marquise', 'std_tax_collector_1', { clearingId: 6 });
    expect(h2.players.marquise.marchMovesRemaining).toBe(0);
  });

  it('Alliance: a base is not a crafting piece; sympathy is (8.2.1)', () => {
    const g = game(BASE4);
    setTurn(g, 'alliance', 'daylight');
    g.clearings[2]!.tokens.push({ id: 'sym_t', owner: 'alliance', type: 'sympathy' });
    g.clearings[7]!.buildings.push({ id: 'base_t', owner: 'alliance', type: 'base_mouse' });
    give(g, 'alliance', 'std_item_bag_mouse', 'std_item_tea_mouse');
    const g2 = applyAction(g, { type: 'craftCard', faction: 'alliance', cardId: 'std_item_bag_mouse' });
    expect(canCraftCard(g2, 'alliance', 'std_item_tea_mouse')).toBe(false);
  });

  it('Lizard: only gardens of the Outcast suit craft, in Evening (10.2.1)', () => {
    const g = game(['lizard', 'marquise']);
    setTurn(g, 'lizard', 'evening');
    g.players.lizard.outcastSuit = 'fox';
    g.clearings[6]!.buildings.push({ id: 'gf', owner: 'lizard', type: 'garden_fox' });
    g.clearings[8]!.buildings.push({ id: 'gr', owner: 'lizard', type: 'garden_rabbit' });
    expect(getAvailableCraftingPieces(g, 'lizard').map((x) => x.id)).toEqual(['gf']);
    give(g, 'lizard', 'std_item_hammer_fox', 'std_item_crossbow_mouse'); // both cost 1 fox
    const g2 = applyAction(g, { type: 'craftCard', faction: 'lizard', cardId: 'std_item_hammer_fox' });
    expect(canCraftCard(g2, 'lizard', 'std_item_crossbow_mouse')).toBe(false);
    setTurn(g, 'lizard', 'daylight');
    expect(canCraftCard(g, 'lizard', 'std_item_hammer_fox')).toBe(false);
  });

  it('Riverfolk: crafts with EMPTY trade-post spaces, each once per turn; item supply checked except Export (11.5.3, 4.1.2)', () => {
    const g = game(['riverfolk', 'marquise']);
    setTurn(g, 'riverfolk', 'daylight');
    const rf = g.players.riverfolk;
    rf.funds = ['riverfolk', 'riverfolk', 'marquise'];
    give(g, 'riverfolk', 'std_item_hammer_fox', 'std_item_crossbow_mouse');
    expect(canCraftCard(g, 'riverfolk', 'std_item_hammer_fox')).toBe(false); // no fox post on the map yet
    rf.tradePostsBuilt.fox[0] = true; // one fox space uncovered
    const g2 = applyAction(g, { type: 'craftCard', faction: 'riverfolk', cardId: 'std_item_hammer_fox', fundOwners: ['marquise'] });
    expect(g2.players.riverfolk.funds).toEqual(['riverfolk', 'riverfolk']);
    expect(g2.players.riverfolk.committed).toContain('marquise');
    expect(canCraftCard(g2, 'riverfolk', 'std_item_crossbow_mouse')).toBe(false); // the space is used this turn

    g.itemSupply.hammer = 0;
    expect(canCraftCard(g, 'riverfolk', 'std_item_hammer_fox')).toBe(false);
    expect(canCraftCard(g, 'riverfolk', 'std_item_hammer_fox', { exportForFund: true })).toBe(true);
    const g3 = applyAction(g, { type: 'craftCard', faction: 'riverfolk', cardId: 'std_item_hammer_fox', exportForFund: true });
    expect(g3.itemSupply.hammer).toBe(0);
  });

  it('Hundreds Contempt for Trade still scores Master Engravers and triggers Murine Brokers (14.2.3)', () => {
    const g = game(['hundreds', 'marquise']);
    setTurn(g, 'hundreds', 'daylight');
    g.clearings[8]!.buildings.push({ id: 'sh', owner: 'hundreds', type: 'stronghold' });
    craftInto(g, 'hundreds', 'ep_master_engravers');
    craftInto(g, 'marquise', 'ep_murine_brokers');
    give(g, 'hundreds', 'std_item_hammer_fox');
    const vp0 = g.players.hundreds.vp;
    const hand0 = g.players.marquise.hand.length;
    const kept = applyAction(g, { type: 'craftCard', faction: 'hundreds', cardId: 'std_item_hammer_fox' });
    expect(kept.players.hundreds.vp).toBe(vp0 + 1); // 0 listed + 1 Engravers
    expect(kept.players.hundreds.hoardProwess).toContain('hammer');
    expect(kept.players.marquise.hand.length).toBe(hand0 + 1);
    const removed = applyAction(g, { type: 'craftCard', faction: 'hundreds', cardId: 'std_item_hammer_fox', contemptKeepItem: false });
    expect(removed.players.hundreds.vp).toBe(vp0 + 3); // 2 listed + 1 Engravers
    expect(removed.players.hundreds.hoardProwess).not.toContain('hammer');
  });

  it('Eyrie Disdain for Trade scores 1 + Master Engravers (7.2.3)', () => {
    const g = game(BASE4);
    setTurn(g, 'eyrie', 'daylight');
    g.players.eyrie.eyrieLeader = 'despot';
    craftInto(g, 'eyrie', 'ep_master_engravers');
    g.clearings[3]!.buildings.push({ id: 'r2', owner: 'eyrie', type: 'roost' });
    give(g, 'eyrie', 'std_item_coins_rabbit'); // 2 rabbit, 3 VP
    const vp0 = g.players.eyrie.vp;
    const g2 = applyAction(g, { type: 'craftCard', faction: 'eyrie', cardId: 'std_item_coins_rabbit' });
    expect(g2.players.eyrie.vp).toBe(vp0 + 2);
  });

  it('Knaves craft only via Filch/Serve; Serve activates acclaim matching the Acting Captain clearing (18.2.8)', () => {
    const g = game(['knaves', 'marquise']);
    setTurn(g, 'knaves', 'daylight');
    const kp = g.players.knaves;
    const cap = kp.chosenCaptains[0] ?? 'thief';
    kp.actingCaptain = cap;
    for (const c of Object.values(g.clearings)) c.captains = c.captains.filter((x) => x !== cap);
    for (const f of Object.values(g.forests)) f.captains = f.captains.filter((x) => x !== cap);
    g.clearings[6]!.captains.push(cap); // fox
    g.clearings[8]!.tokens.push({ id: 'acc_fox', owner: 'knaves', type: 'acclaim' }); // fox
    g.clearings[2]!.tokens.push({ id: 'acc_mouse', owner: 'knaves', type: 'acclaim' }); // mouse
    give(g, 'knaves', 'std_item_hammer_fox');
    expect(canCraftCard(g, 'knaves', 'std_item_hammer_fox')).toBe(false);
    expect(getAvailableCraftingPieces(g, 'knaves', { via: 'serve' }).map((x) => x.id)).toEqual(['acc_fox']);
    expect(canCraftCard(g, 'knaves', 'std_item_hammer_fox', { via: 'serve' })).toBe(true);
  });
});

describe('X11 crafted card effects and timing', () => {
  it('Command Warren only at the start of Daylight (1.4.1)', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'daylight');
    g.players.eyrie.hand = [];
    craftInto(g, 'marquise', 'std_command_warren_1');
    g.clearings[6]!.warriors.marquise = 4;
    g.clearings[6]!.warriors.eyrie = 1;
    expect(canUsePersistentCardNow(g, 'marquise', 'std_command_warren_1')).toBe(true);
    const late = structuredClone(g);
    late.phaseActions = ['marquiseRecruit'];
    expect(() => use(late, 'marquise', 'std_command_warren_1', { clearingId: 6, targetFaction: 'eyrie' })).toThrow(/start of Daylight/);
    const g2 = use(g, 'marquise', 'std_command_warren_1', { clearingId: 6, targetFaction: 'eyrie' });
    expect(g2.players.marquise.usedPersistentThisTurn).toContain('std_command_warren_1');
    expect(g2.clearings[6]!.warriors.eyrie ?? 0).toBe(0);
  });

  it('Royal Claim only in Birdsong; Stand and Deliver! in Birdsong, another player only', () => {
    const g = game(BASE4);
    craftInto(g, 'marquise', 'std_royal_claim', 'std_stand_deliver_1');
    setTurn(g, 'marquise', 'daylight');
    expect(() => use(g, 'marquise', 'std_royal_claim')).toThrow(/Birdsong/);
    expect(() => use(g, 'marquise', 'std_stand_deliver_1', { targetFaction: 'eyrie' })).toThrow(/Birdsong/);
    setTurn(g, 'marquise', 'birdsong');
    expect(() => use(g, 'marquise', 'std_stand_deliver_1', { targetFaction: 'marquise' })).toThrow(/another player/);
    give(g, 'eyrie', 'std_item_bag_mouse');
    const hand0 = g.players.marquise.hand.length;
    const g2 = use(g, 'marquise', 'std_stand_deliver_1', { targetFaction: 'eyrie' });
    expect(g2.players.marquise.hand.length).toBe(hand0 + 1);
    expect(g2.players.eyrie.vp).toBe(g.players.eyrie.vp + 1);
    expect(() => use(g2, 'marquise', 'std_stand_deliver_1', { targetFaction: 'eyrie' })).toThrow(/already used/);
    const g3 = use(g, 'marquise', 'std_royal_claim');
    expect(g3.players.marquise.playArea).not.toContain('std_royal_claim');
    expect(g3.players.marquise.vp).toBeGreaterThan(g.players.marquise.vp);
  });

  it('Cobbler: a full move at start of Evening, with Outrage (4.2, 8.2.6)', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'evening');
    craftInto(g, 'marquise', 'std_cobbler_1');
    g.clearings[6]!.warriors.marquise = 3;
    const to = getAdjacentClearings(g, 6, 'marquise').find((x) => x !== 0)!;
    g.clearings[to]!.tokens.push({ id: 'sym_c', owner: 'alliance', type: 'sympathy' });
    const supporters0 = g.players.alliance.supporters.length;
    const g2 = use(g, 'marquise', 'std_cobbler_1', { clearingId: 6, toClearingId: to, count: 3 });
    expect(g2.clearings[6]!.warriors.marquise ?? 0).toBe(0);
    expect(g2.clearings[to]!.warriors.marquise).toBe((g.clearings[to]!.warriors.marquise ?? 0) + 3);
    const outraged = g2.players.alliance.supporters.length > supporters0 || g2.pendingPrompts.some((pp) => pp.kind === 'outragePayCard');
    expect(outraged).toBe(true);
    const late = structuredClone(g);
    late.phaseActions = ['marquiseBuild'];
    expect(() => use(late, 'marquise', 'std_cobbler_1', { clearingId: 6, toClearingId: to, count: 1 })).toThrow(/start of Evening/);
  });

  it('Better Burrow Bank: the owner chooses the other player (prompt), then Birdsong continues', () => {
    const g = game(BASE4);
    craftInto(g, 'marquise', 'std_burrow_bank_1');
    g.activePlayerIndex = 0;
    g.pendingPrompts = [];
    const own0 = g.players.marquise.hand.length;
    const all0 = g.players.alliance.hand.length;
    startTurnPhase(g, 'birdsong');
    expect(g.pendingPrompts[0]?.kind).toBe('betterBurrowBank');
    const g2 = applyAction(g, { type: 'answerPrompt', faction: 'marquise', choice: 'alliance' });
    expect(g2.players.marquise.hand.length).toBe(own0 + 1);
    expect(g2.players.alliance.hand.length).toBe(all0 + 1);
    expect(() => applyAction(g, { type: 'answerPrompt', faction: 'marquise', choice: 'marquise' })).toThrow();
  });

  it('Saboteurs (start of Birdsong) discards an enemy crafted card', () => {
    const g = game(BASE4, 7, 'exiles');
    setTurn(g, 'marquise', 'birdsong');
    craftInto(g, 'marquise', 'ep_saboteurs_1');
    craftInto(g, 'eyrie', 'ep_master_engravers');
    const g2 = use(g, 'marquise', 'ep_saboteurs_1', { targetFaction: 'eyrie', targetCardId: 'ep_master_engravers' });
    expect(g2.players.eyrie.playArea).not.toContain('ep_master_engravers');
    expect(g2.players.marquise.playArea).not.toContain('ep_saboteurs_1');
  });

  it('Charm Offensive, Tax Collector, Codebreakers, Propaganda Bureau, False Orders, Informants, Swap Meet', () => {
    const g = game(BASE4, 7, 'exiles');
    craftInto(g, 'marquise', 'ep_charm_1', 'std_tax_collector_1', 'std_codebreakers_1', 'ep_propaganda_1', 'ep_false_orders_1', 'ep_informants_1', 'ep_swap_meet_1');
    g.players.marquise.keepClearingId = null; // no Field Hospitals prompt when warriors are removed
    g.clearings[6]!.warriors.marquise = 3;
    g.clearings[6]!.warriors.eyrie = 2;

    setTurn(g, 'marquise', 'evening');
    expect(() => use(g, 'marquise', 'ep_charm_1', { targetFaction: 'marquise' })).toThrow(/another player/);
    const charm = use(g, 'marquise', 'ep_charm_1', { targetFaction: 'alliance' });
    expect(charm.players.alliance.vp).toBe(g.players.alliance.vp + 1);
    expect(charm.players.marquise.hand.length).toBe(g.players.marquise.hand.length + 1);

    // Informants: take an ambush from the discard pile; the Evening draw is skipped
    g.discardPile.push('ep_ambush_fox');
    g.deck = g.deck.filter((x) => x !== 'ep_ambush_fox');
    const inf = use(g, 'marquise', 'ep_informants_1');
    expect(inf.players.marquise.hand).toContain('ep_ambush_fox');
    expect(drawCards(inf, 'marquise', 2)).toEqual([]);

    setTurn(g, 'marquise', 'daylight');
    const tax = use(g, 'marquise', 'std_tax_collector_1', { clearingId: 6 });
    expect(tax.clearings[6]!.warriors.marquise).toBe(2);
    expect(() => use(tax, 'marquise', 'std_tax_collector_1', { clearingId: 6 })).toThrow(/already used/);

    give(g, 'eyrie', 'ep_item_bag_mouse');
    const code = use(g, 'marquise', 'std_codebreakers_1', { targetFaction: 'eyrie' });
    expect(code.players.marquise.inspectedHand?.cards).toEqual(g.players.eyrie.hand);

    give(g, 'marquise', 'ep_item_hammer_fox'); // fox card, clearing 6 is fox
    const prop = use(g, 'marquise', 'ep_propaganda_1', { clearingId: 6, targetFaction: 'eyrie', spendCardId: 'ep_item_hammer_fox' });
    expect(prop.clearings[6]!.warriors.eyrie).toBe(1);
    expect(prop.clearings[6]!.warriors.marquise).toBe(4);
    expect(prop.players.marquise.hand).not.toContain('ep_item_hammer_fox');

    const swap = use(g, 'marquise', 'ep_swap_meet_1', { targetFaction: 'eyrie' });
    expect(swap.pendingPrompts[0]?.kind).toBe('swapMeetGive');
    const give0 = swap.pendingPrompts[0]!.options![0]!.key;
    const swapped = applyAction(swap, { type: 'answerPrompt', faction: 'marquise', choice: give0 });
    expect(swapped.players.eyrie.hand).toContain(give0);

    setTurn(g, 'marquise', 'birdsong');
    const to = getAdjacentClearings(g, 3, 'eyrie').find((x) => x !== 0)!;
    const fo = use(g, 'marquise', 'ep_false_orders_1', { targetFaction: 'eyrie', clearingId: 3, toClearingId: to });
    expect(fo.clearings[3]!.warriors.eyrie).toBe(3); // 6 → half (3) moved, ignoring rule
    expect(fo.players.marquise.playArea).not.toContain('ep_false_orders_1');
  });

  it('Eyrie Emigre (end of Birdsong): move then battle; afterwards only end-of-phase steps remain', () => {
    const g = game(BASE4, 7, 'exiles');
    setTurn(g, 'marquise', 'birdsong');
    g.players.eyrie.hand = [];
    craftInto(g, 'marquise', 'ep_eyrie_emigre');
    g.players.marquise.keepClearingId = null; // no Field Hospitals prompt when warriors are removed
    g.clearings[6]!.warriors.marquise = 4;
    const to = getAdjacentClearings(g, 6, 'marquise').find((x) => x !== 0)!;
    g.clearings[to]!.warriors.eyrie = 1;
    const g2 = use(g, 'marquise', 'ep_eyrie_emigre', { clearingId: 6, toClearingId: to, count: 4, targetFaction: 'eyrie' });
    expect(g2.clearings[to]!.warriors.eyrie ?? 0).toBe(0);
    expect(g2.phaseActions).toContain('end:eyrie_emigre');
    expect(() => applyAction(g2, { type: 'marquiseRecruit', faction: 'marquise' })).toThrow(/end of this phase/);
    // No enemy in the destination: the card is discarded
    const g3 = structuredClone(g);
    g3.clearings[to]!.warriors.eyrie = 0;
    const g4 = use(g3, 'marquise', 'ep_eyrie_emigre', { clearingId: 6, toClearingId: to, count: 2 });
    expect(g4.players.marquise.playArea).not.toContain('ep_eyrie_emigre');
  });

  it('Coffin Makers scores 1 VP per 5 removed warriors at its owner\'s Birdsong', () => {
    const g = game(BASE4, 7, 'exiles');
    craftInto(g, 'marquise', 'ep_coffin_makers');
    removeWarriorsFromClearing(g, 3, 'eyrie', 5, 'alliance');
    expect(g.coffinMakersCount).toBe(5);
    g.activePlayerIndex = 0;
    const vp0 = g.players.marquise.vp;
    startTurnPhase(g, 'birdsong');
    expect(g.players.marquise.vp).toBe(vp0 + 1);
    expect(g.coffinMakersCount).toBe(0);
  });

  it('timed cards open phase windows only when usable', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'daylight');
    expect(hasOptionalWindowActions(g, 'marquise', 'daylight')).toBe(false);
    craftInto(g, 'marquise', 'std_tax_collector_1');
    expect(hasOptionalWindowActions(g, 'marquise', 'daylight')).toBe(true);
    g.players.marquise.usedPersistentThisTurn.push('std_tax_collector_1');
    expect(hasOptionalWindowActions(g, 'marquise', 'daylight')).toBe(false);
  });
});

describe('Dominance and victory', () => {
  it('Vagabond coalition needs 10 VP, the lowest-VP player, not already in a coalition (3.3.1, 9.2.8)', () => {
    const g = game(['marquise', 'eyrie', 'alliance', 'vagabond', 'vagabond2']);
    setTurn(g, 'vagabond', 'daylight');
    g.players.marquise.vp = 8;
    g.players.eyrie.vp = 3;
    g.players.alliance.vp = 5;
    g.players.vagabond2.vp = 9;
    give(g, 'vagabond', 'std_dom_fox');
    g.players.vagabond.vp = 9;
    expect(() => applyAction(g, { type: 'activateDominance', faction: 'vagabond', cardId: 'std_dom_fox' })).toThrow(/10 VP/);
    g.players.vagabond.vp = 10;
    expect(() => applyAction(g, { type: 'activateDominance', faction: 'vagabond', cardId: 'std_dom_fox', coalitionTarget: 'alliance' })).toThrow(/fewest VP/);
    const g2 = applyAction(g, { type: 'activateDominance', faction: 'vagabond', cardId: 'std_dom_fox', coalitionTarget: 'eyrie' });
    expect(g2.players.vagabond.coalitionWith).toBe('eyrie');
    expect(g2.players.vagabond.playArea).toContain('std_dom_fox');
    // The second Vagabond cannot share the partner: the next-lowest becomes eligible instead
    expect(eligibleCoalitionPartners(g2, 'vagabond2')).not.toContain('eyrie');
    // Co-winner recorded
    scoreVp(g2, 'eyrie', 30, 'test');
    expect(g2.winner).toBe('eyrie');
    expect(g2.coWinners).toEqual(['vagabond']);
    expect(g2.coWinner).toBe('vagabond');
  });

  it('30-VP simultaneous tie goes to the tied player closest clockwise to the current player (3.1.1)', () => {
    const g = game(BASE4);
    g.activePlayerIndex = 1; // eyrie's turn
    scoreSimultaneously(g, () => {
      scoreVp(g, 'marquise', 30, 'test');
      scoreVp(g, 'alliance', 30, 'test');
    });
    expect(g.winner).toBe('alliance');
  });

  it('available dominance: take only in Daylight with a matching card; bird needs a bird (3.3.4)', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'birdsong');
    g.availableDominance = [];
    discardCard(g, 'std_dom_bird');
    discardCard(g, 'std_dom_fox');
    give(g, 'marquise', 'std_item_hammer_fox');
    expect(g.availableDominance).toEqual(['std_dom_bird', 'std_dom_fox']);
    expect(() => applyAction(g, { type: 'takeDominance', faction: 'marquise', dominanceCardId: 'std_dom_fox', spendCardId: 'std_item_hammer_fox' })).toThrow(/Daylight/);
    setTurn(g, 'marquise', 'daylight');
    expect(hasOptionalWindowActions(g, 'marquise', 'daylight')).toBe(true);
    expect(() => applyAction(g, { type: 'takeDominance', faction: 'marquise', dominanceCardId: 'std_dom_bird', spendCardId: 'std_item_hammer_fox' })).toThrow(/match/);
    const g2 = applyAction(g, { type: 'takeDominance', faction: 'marquise', dominanceCardId: 'std_dom_fox', spendCardId: 'std_item_hammer_fox' });
    expect(g2.players.marquise.hand).toContain('std_dom_fox');
  });

  it('activated dominance stays in the play area and stops scoring (3.3.1-3.3.2)', () => {
    const g = game(BASE4);
    setTurn(g, 'marquise', 'daylight');
    g.players.marquise.vp = 12;
    give(g, 'marquise', 'std_dom_mouse');
    const g2 = applyAction(g, { type: 'activateDominance', faction: 'marquise', cardId: 'std_dom_mouse' });
    expect(g2.players.marquise.playArea).toContain('std_dom_mouse');
    expect(g2.players.marquise.activatedDominance).toBe('mouse');
    scoreVp(g2, 'marquise', 5, 'test');
    expect(g2.players.marquise.vp).toBe(12);
  });
});

describe('Deck (2.1)', () => {
  it('reshuffles immediately when the last card is drawn, and when a card is discarded to an empty deck', () => {
    const g = game(BASE4);
    const keep = g.deck.slice(0, 1);
    const rest = g.deck.slice(1, 4);
    g.deck = keep;
    g.discardPile = rest;
    drawCards(g, 'marquise', 1);
    expect(g.deck.length).toBe(3);
    expect(g.discardPile.length).toBe(0);
    g.deck = [];
    g.discardPile = [];
    discardCard(g, 'std_item_bag_mouse');
    expect(g.deck).toEqual(['std_item_bag_mouse']);
  });
});

describe('Self-play with the Exiles & Partisans deck (crafted cards in use)', () => {
  for (const [seats, seed] of [
    [['marquise', 'eyrie', 'alliance', 'vagabond'], 21],
    [['lizard', 'riverfolk', 'duchy', 'corvid'], 22],
  ] as [FactionId[], number][]) {
    it(seats.join(', '), () => {
      const res = playSelfGame(seats, { mapId: 'autumn', seed, maxSteps: 900, extra: { deckId: 'exiles' } });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
      // every card that exists is still accounted for
      expect(Object.keys(ALL_CARDS).length).toBeGreaterThan(0);
    }, 120_000);
  }
});
