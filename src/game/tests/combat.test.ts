import { describe, expect, it } from 'vitest';
import { canInitiateBattle, resolveBattleChoice, startBattle } from '../combat';
import { applyAction, createGame } from '../engine';
import { factionModuleFor } from '../factions';
import { rollBattleDice } from '../rng';
import { ALL_CARDS } from '../cards';
import { damageVagabondItems, getAdjacentClearings, getClearingSuits, removeWarriorsFromClearing } from '../rules';
import { playSelfGame } from '../selfplay';
import type { FactionId, GameState, SeatKind } from '../types';

function game(seats: [FactionId, SeatKind][], seed = 7): GameState {
  const g = createGame({
    seed,
    mapId: 'autumn',
    deckId: 'standard',
    seats: seats.map(([faction, seatKind]) => ({ faction, name: faction, seatKind })),
  });
  for (const c of Object.values(g.clearings)) {
    c.warriors = {};
    c.buildings = [];
    c.tokens = [];
    c.warlord = false;
    c.captains = [];
  }
  for (const f of Object.values(g.forests)) {
    f.captains = [];
    f.prisoners = {};
    f.relics = [];
  }
  g.pendingPrompts = [];
  for (const f of g.factions) {
    g.players[f].hand = [];
    g.players[f].playArea = [];
  }
  if (g.players.eyrie) g.players.eyrie.eyrieLeader = 'builder';
  return g;
}

/** Make the next battle roll come out as (high, low). */
function forceRoll(g: GameState, high: number, low: number): void {
  for (let s = 1; s < 200000; s++) {
    const r = rollBattleDice(s);
    if (r.high === high && r.low === low) {
      g.rngState = s;
      return;
    }
  }
  throw new Error('no seed');
}

function answer(g: GameState, choice: string): GameState {
  const p = g.pendingPrompts[0];
  if (!p) throw new Error('no prompt');
  return applyAction(g, { type: 'answerPrompt', faction: p.faction, choice });
}

function optionKeys(g: GameState): string[] {
  return (g.pendingPrompts[0]?.options ?? []).map((o) => o.key);
}

describe('Battle (Law 4.3)', () => {
  it('4.3.6: the side taking hits chooses which building/token is removed (human prompt)', () => {
    let g = game([['eyrie', 'human'], ['marquise', 'human']]);
    const c = g.clearings[5]!;
    c.warriors.eyrie = 3;
    c.buildings = [
      { id: 'saw5', owner: 'marquise', type: 'sawmill' },
      { id: 'ws5', owner: 'marquise', type: 'workshop' },
    ];
    c.tokens = [{ id: 'wood5', owner: 'marquise', type: 'wood' }];
    forceRoll(g, 1, 0); // 1 rolled hit + 1 defenseless = 2 hits on 3 pieces
    const vp = g.players.eyrie.vp;
    startBattle(g, 5, 'eyrie', 'marquise');
    expect(g.activeBattle).not.toBeNull();
    expect(g.pendingPrompts[0]!.faction).toBe('marquise');
    expect(optionKeys(g).sort()).toEqual(['b:saw5', 'b:ws5', 't:wood5']);
    g = answer(g, 'b:ws5');
    expect(g.pendingPrompts[0]!.faction).toBe('marquise');
    g = answer(g, 'b:saw5');
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[5]!.tokens.map((t) => t.id)).toEqual(['wood5']);
    expect(g.clearings[5]!.buildings).toHaveLength(0);
    expect(g.players.eyrie.vp).toBe(vp + 2);
  });

  it('4.3.6: warriors are removed before buildings/tokens and invalid answers are rejected', () => {
    let g = game([['eyrie', 'human'], ['marquise', 'human']]);
    const c = g.clearings[5]!;
    c.warriors = { eyrie: 3, marquise: 1 };
    c.buildings = [
      { id: 'saw5', owner: 'marquise', type: 'sawmill' },
      { id: 'ws5', owner: 'marquise', type: 'workshop' },
    ];
    forceRoll(g, 2, 0);
    startBattle(g, 5, 'eyrie', 'marquise');
    // 2 hits: the warrior first (automatic), then one building (choice)
    expect(g.clearings[5]!.warriors.marquise ?? 0).toBe(0);
    expect(optionKeys(g).sort()).toEqual(['b:saw5', 'b:ws5']);
    expect(() => answer(g, 'b:nope')).toThrow();
    g = answer(g, 'b:saw5');
    expect(g.clearings[5]!.buildings.map((b) => b.id)).toEqual(['ws5']);
  });

  it('AI defender allocates hits inline with the default (no prompt)', () => {
    const g = game([['eyrie', 'human'], ['marquise', 'ai']]);
    const c = g.clearings[1]!;
    c.warriors.eyrie = 3;
    c.buildings = [{ id: 'saw1', owner: 'marquise', type: 'sawmill' }];
    c.tokens = [
      { id: 'keep1', owner: 'marquise', type: 'keep' },
      { id: 'wood1', owner: 'marquise', type: 'wood' },
    ];
    g.players.marquise.keepClearingId = 1;
    forceRoll(g, 1, 0);
    startBattle(g, 1, 'eyrie', 'marquise');
    expect(g.pendingPrompts).toHaveLength(0);
    expect(g.activeBattle).toBeNull();
    // default: tokens other than the keep, then buildings, then the keep
    expect(g.clearings[1]!.tokens.map((t) => t.type)).toEqual(['keep']);
    expect(g.clearings[1]!.buildings).toHaveLength(0);
  });

  it('RB 1.2.1: a bot removes its tokens before its buildings', () => {
    const g = game([['eyrie', 'human'], ['marquise', 'bot']]);
    const c = g.clearings[1]!;
    c.warriors.eyrie = 3;
    c.buildings = [
      { id: 'saw1', owner: 'marquise', type: 'sawmill' },
      { id: 'rec1', owner: 'marquise', type: 'recruiter' },
    ];
    c.tokens = [{ id: 'keep1', owner: 'marquise', type: 'keep' }];
    g.players.marquise.keepClearingId = 1;
    forceRoll(g, 0, 0); // defenseless: exactly 1 hit
    startBattle(g, 1, 'eyrie', 'marquise');
    expect(g.clearings[1]!.tokens).toHaveLength(0);
    expect(g.clearings[1]!.buildings).toHaveLength(2);
  });

  it('7.8.4 Despot scores only for enemy buildings/tokens the Eyrie removes', () => {
    // Eyrie defending: losing its own roost gives no Despot bonus
    const g = game([['marquise', 'human'], ['eyrie', 'ai']]);
    g.players.eyrie.eyrieLeader = 'despot';
    const c = g.clearings[5]!;
    c.warriors.marquise = 3;
    c.buildings = [{ id: 'roost5', owner: 'eyrie', type: 'roost' }];
    forceRoll(g, 1, 0);
    const eyrieVp = g.players.eyrie.vp;
    startBattle(g, 5, 'marquise', 'eyrie');
    expect(g.clearings[5]!.buildings).toHaveLength(0);
    expect(g.players.eyrie.vp).toBe(eyrieVp);

    // Eyrie attacking: removing a building scores 1 + 1 (Despot)
    const h = game([['eyrie', 'human'], ['marquise', 'ai']]);
    h.players.eyrie.eyrieLeader = 'despot';
    h.clearings[5]!.warriors.eyrie = 3;
    h.clearings[5]!.buildings = [{ id: 'saw5', owner: 'marquise', type: 'sawmill' }];
    forceRoll(h, 1, 0);
    const vp = h.players.eyrie.vp;
    startBattle(h, 5, 'eyrie', 'marquise');
    expect(h.players.eyrie.vp).toBe(vp + 2);
  });

  it('Electric Eyrie (bot) gets no Commander extra hit; attackerExtraHits is applied', () => {
    const g = game([['eyrie', 'human'], ['marquise', 'ai']]);
    g.players.eyrie.seatKind = 'bot';
    g.players.eyrie.eyrieLeader = 'commander';
    g.clearings[5]!.warriors = { eyrie: 3, marquise: 3 };
    forceRoll(g, 2, 1);
    startBattle(g, 5, 'eyrie', 'marquise');
    expect(g.clearings[5]!.warriors.marquise).toBe(1);

    const h = game([['eyrie', 'human'], ['marquise', 'ai']]);
    h.players.eyrie.seatKind = 'bot';
    h.clearings[5]!.warriors = { eyrie: 3, marquise: 3 };
    forceRoll(h, 1, 1);
    startBattle(h, 5, 'eyrie', 'marquise', { attackerExtraHits: 1 });
    expect(h.clearings[5]!.warriors.marquise).toBe(1);
  });

  it('Brutal Tactics, Sappers and Armorers are optional', () => {
    let g = game([['marquise', 'human'], ['eyrie', 'human']]);
    g.players.marquise.playArea = ['std_brutal_1'];
    g.players.eyrie.playArea = ['std_sappers_1'];
    g.clearings[5]!.warriors = { marquise: 3, eyrie: 3 };
    forceRoll(g, 2, 1);
    const eyrieVp = g.players.eyrie.vp;
    startBattle(g, 5, 'marquise', 'eyrie');
    expect(g.pendingPrompts[0]!.faction).toBe('marquise');
    g = answer(g, 'decline'); // no Brutal Tactics
    expect(g.pendingPrompts[0]!.faction).toBe('eyrie');
    g = answer(g, 'decline'); // keep Sappers
    expect(g.activeBattle).toBeNull();
    expect(g.players.eyrie.vp).toBe(eyrieVp);
    expect(g.players.eyrie.playArea).toEqual(['std_sappers_1']);
    expect(g.clearings[5]!.warriors.eyrie).toBe(1);
    expect(g.clearings[5]!.warriors.marquise).toBe(2);

    // Armorers: the defender ignores all rolled hits taken
    let h = game([['marquise', 'human'], ['eyrie', 'human']]);
    h.players.eyrie.playArea = ['std_armorers_1'];
    h.clearings[5]!.warriors = { marquise: 3, eyrie: 3 };
    forceRoll(h, 3, 1);
    startBattle(h, 5, 'marquise', 'eyrie');
    expect(h.pendingPrompts[0]!.faction).toBe('eyrie');
    h = answer(h, 'use');
    expect(h.clearings[5]!.warriors.eyrie).toBe(3);
    expect(h.clearings[5]!.warriors.marquise).toBe(2);
    expect(h.players.eyrie.playArea).toEqual([]);
  });

  it('4.3.1: ambush prompt still works and a Vagabond attacker is never "wiped out" by it', () => {
    const g = game([['vagabond', 'human'], ['marquise', 'ai']]);
    const vb = g.players.vagabond;
    vb.vagabondClearingOrForest = '5';
    vb.vagabondItems = [
      { id: 's1', type: 'sword', exhausted: true, damaged: false },
      { id: 'b1', type: 'boot', exhausted: false, damaged: false },
    ];
    g.players.marquise.hand = ['std_ambush_bird_1'];
    g.clearings[5]!.warriors.marquise = 1;
    g.clearings[5]!.buildings = [{ id: 'saw5', owner: 'marquise', type: 'sawmill' }];
    forceRoll(g, 0, 0);
    startBattle(g, 5, 'vagabond', 'marquise');
    // AI defender ambushes: 2 hits damage both items, the battle still rolls dice
    expect(vb.vagabondItems.every((it) => it.damaged)).toBe(true);
    expect(g.log.some((l) => l.text.includes('Battle ended immediately'))).toBe(false);
    expect(g.log.some((l) => l.text.includes('rolled 0-0'))).toBe(true);
    expect(g.activeBattle).toBeNull();
  });

  it('4.3.1: defender ambush and attacker foil prompts for humans', () => {
    let g = game([['marquise', 'human'], ['eyrie', 'human']]);
    g.players.eyrie.hand = ['std_ambush_bird_1'];
    g.players.marquise.hand = ['std_ambush_bird_2'];
    g.clearings[5]!.warriors = { marquise: 2, eyrie: 1 };
    forceRoll(g, 1, 1);
    startBattle(g, 5, 'marquise', 'eyrie');
    expect(g.pendingPrompts[0]!.kind).toBe('defenderAmbush');
    g = answer(g, 'std_ambush_bird_1');
    expect(g.pendingPrompts[0]!.kind).toBe('attackerFoilAmbush');
    g = answer(g, 'std_ambush_bird_2');
    expect(g.activeBattle).toBeNull();
    expect(g.discardPile).toEqual(expect.arrayContaining(['std_ambush_bird_1', 'std_ambush_bird_2']));
    expect(g.clearings[5]!.warriors.eyrie ?? 0).toBe(0);
    expect(g.clearings[5]!.warriors.marquise).toBe(1);
  });

  it('9.2.9.IIc: allied warriors are validated', () => {
    const g = game([['vagabond', 'human'], ['marquise', 'ai'], ['alliance', 'ai']]);
    g.players.vagabond.vagabondClearingOrForest = '5';
    g.players.vagabond.vagabondItems = [{ id: 's1', type: 'sword', exhausted: false, damaged: false }];
    g.clearings[5]!.warriors = { marquise: 2, alliance: 2 };
    g.players.vagabond.relationships.alliance = 2;
    expect(() => startBattle(g, 5, 'vagabond', 'marquise', { alliedFaction: 'alliance' })).toThrow(/Allied/);
    g.players.vagabond.relationships.alliance = 3;
    expect(() => startBattle(g, 5, 'vagabond', 'alliance', { alliedFaction: 'alliance' })).toThrow(/9\.2\.9/);
    expect(g.activeBattle).toBeNull();
  });

  it('9.2.9.IId: the Vagabond chooses the ally/item split; ally becomes Hostile if it took more hits', () => {
    let g = game([['vagabond', 'human'], ['marquise', 'ai'], ['alliance', 'ai']]);
    const vb = g.players.vagabond;
    vb.vagabondClearingOrForest = '5';
    vb.vagabondItems = [
      { id: 's1', type: 'sword', exhausted: true, damaged: false },
      { id: 'b1', type: 'boot', exhausted: false, damaged: false },
      { id: 't1', type: 'tea', exhausted: false, damaged: false },
    ];
    vb.relationships.alliance = 3;
    g.clearings[5]!.warriors = { marquise: 3, alliance: 3 };
    forceRoll(g, 2, 2);
    startBattle(g, 5, 'vagabond', 'marquise', { alliedFaction: 'alliance' });
    expect(g.pendingPrompts[0]!.faction).toBe('vagabond');
    expect(optionKeys(g)).toEqual(['ally:0', 'ally:1', 'ally:2']);
    g = answer(g, 'ally:2');
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[5]!.warriors.alliance).toBe(1);
    expect(g.players.vagabond.relationships.alliance).toBe('hostile');
  });

  it('9.2.7: the Vagabond chooses which item is damaged; damageVagabondItems accepts a list', () => {
    let g = game([['marquise', 'human'], ['vagabond', 'human']]);
    const vb = g.players.vagabond;
    vb.vagabondClearingOrForest = '5';
    vb.vagabondItems = [
      { id: 's1', type: 'sword', exhausted: false, damaged: false },
      { id: 'b1', type: 'boot', exhausted: false, damaged: false },
      { id: 't1', type: 'tea', exhausted: true, damaged: false },
    ];
    g.clearings[5]!.warriors.marquise = 3;
    forceRoll(g, 1, 1);
    startBattle(g, 5, 'marquise', 'vagabond');
    expect(g.pendingPrompts[0]!.faction).toBe('vagabond');
    expect(g.pendingPrompts[0]!.defaultChoice).toBe('item:t1');
    g = answer(g, 'item:b1');
    expect(g.players.vagabond.vagabondItems.find((i) => i.id === 'b1')!.damaged).toBe(true);
    expect(g.players.vagabond.vagabondItems.filter((i) => i.damaged)).toHaveLength(1);

    const h = game([['marquise', 'human'], ['vagabond', 'human']]);
    h.players.vagabond.vagabondItems = [
      { id: 'x', type: 'sword', exhausted: false, damaged: false },
      { id: 'y', type: 'boot', exhausted: true, damaged: false },
      { id: 'z', type: 'tea', exhausted: false, damaged: false },
    ];
    expect(() => damageVagabondItems(h, 'vagabond', 3, ['x', 'x'])).toThrow();
    expect(damageVagabondItems(h, 'vagabond', 2, ['z'])).toBe(2);
    expect(h.players.vagabond.vagabondItems.filter((i) => i.damaged).map((i) => i.id).sort()).toEqual(['y', 'z']);
  });

  it('11.2.7.III: the buyer battles with Mercenaries only, and hits alternate before buildings', () => {
    const g = game([['marquise', 'human'], ['eyrie', 'ai'], ['riverfolk', 'ai']]);
    g.turnPhase = 'daylight';
    g.players.marquise.hasMercenariesThisTurn = true;
    const c = g.clearings[5]!;
    c.warriors = { riverfolk: 2, eyrie: 1 };
    expect(canInitiateBattle(g, 'marquise', 'eyrie', 5)).toBe(true);
    expect(canInitiateBattle(g, 'marquise', 'riverfolk', 5)).toBe(false);

    // Buyer with 1 own + 3 mercs + a sawmill takes 3 hits: own, merc, merc — the sawmill survives.
    c.warriors = { marquise: 1, riverfolk: 3, eyrie: 3 };
    c.buildings = [{ id: 'saw5', owner: 'marquise', type: 'sawmill' }];
    g.players.eyrie.playArea = [];
    forceRoll(g, 3, 3);
    startBattle(g, 5, 'marquise', 'eyrie');
    expect(c.warriors.marquise ?? 0).toBe(0);
    expect(c.warriors.riverfolk).toBe(1);
    expect(c.buildings).toHaveLength(1);
  });

  it('15.2.4 Devout Knights ignore only one hit even after an ambush', () => {
    const g = game([['keepers', 'human'], ['marquise', 'ai']]);
    const c = g.clearings[5]!;
    c.warriors = { keepers: 4, marquise: 3 };
    c.tokens = [{ id: 'relic5', owner: 'keepers', type: 'relic', relic: { id: 'r', type: 'figure', value: 1, faceUp: false } }];
    g.players.marquise.hand = ['std_ambush_bird_1'];
    forceRoll(g, 2, 2);
    startBattle(g, 5, 'keepers', 'marquise');
    // ambush 2 hits -> 1 taken (first ignored); main battle 2 hits taken in full
    expect(c.warriors.keepers).toBe(1);
  });

  it('14.7.1 Bitter: the Hundreds may remove mobs here and in adjacent clearings', () => {
    let g = game([['hundreds', 'human'], ['marquise', 'ai']]);
    const h = g.players.hundreds;
    h.mood = 'bitter';
    const c = g.clearings[1]!;
    c.warlord = true;
    c.warriors = { hundreds: 1, marquise: 3 };
    const adj = getAdjacentClearings(g, 1)[0]!;
    c.tokens = [{ id: 'mob1', owner: 'hundreds', type: 'mob' }];
    g.clearings[adj]!.tokens = [{ id: 'mobA', owner: 'hundreds', type: 'mob' }];
    const supply = h.warriorsInSupply;
    forceRoll(g, 0, 0);
    startBattle(g, 1, 'hundreds', 'marquise');
    expect(g.pendingPrompts[0]!.faction).toBe('hundreds');
    expect(optionKeys(g)).toContain(`mob:${adj}`);
    g = answer(g, `mob:${adj}`);
    expect(g.pendingPrompts[0]!.faction).toBe('hundreds');
    g = answer(g, 'done');
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[adj]!.tokens).toHaveLength(0);
    expect(g.clearings[1]!.tokens.some((t) => t.type === 'mob')).toBe(true);
    expect(g.players.hundreds.warriorsInSupply).toBe(supply - 1);
    expect(g.clearings[1]!.warriors.hundreds).toBe(2);
  });

  it('14.2.5 Looters: declaration validated and the Hundreds choose the item', () => {
    const bad = game([['hundreds', 'human'], ['marquise', 'ai'], ['vagabond', 'ai']]);
    bad.clearings[1]!.warriors = { hundreds: 3, marquise: 1 };
    expect(() => startBattle(bad, 1, 'hundreds', 'marquise', { loot: true })).toThrow(/14\.2\.5/);
    bad.players.vagabond.vagabondClearingOrForest = '1';
    bad.players.vagabond.craftedItems = ['boot'];
    expect(() => startBattle(bad, 1, 'hundreds', 'vagabond', { loot: true })).toThrow(/14\.2\.5/);

    let g = game([['hundreds', 'human'], ['marquise', 'ai']]);
    g.players.hundreds.mood = 'stubborn';
    g.players.hundreds.hoardCommand = [];
    g.players.hundreds.hoardProwess = [];
    g.players.marquise.craftedItems = ['boot', 'sword'];
    g.clearings[1]!.warriors = { hundreds: 3, marquise: 1 };
    forceRoll(g, 3, 0);
    startBattle(g, 1, 'hundreds', 'marquise', { loot: true });
    // Looters deal no rolled hits; the Hundreds still rule the clearing and choose the item.
    expect(g.pendingPrompts[0]!.faction).toBe('hundreds');
    expect(optionKeys(g).sort()).toEqual(['loot:boot', 'loot:sword']);
    g = answer(g, 'loot:sword');
    expect(g.players.marquise.craftedItems).toEqual(['boot']);
    expect(g.players.hundreds.hoardProwess).toContain('sword');
    expect(g.clearings[1]!.warriors.marquise).toBe(1);
  });

  it('17.6.1.I Banish: warriors move to the chosen destination as one move (Outrage), destination validated', () => {
    const g = game([['council', 'human'], ['marquise', 'ai'], ['alliance', 'ai']]);
    const c = g.clearings[1]!;
    c.warriors = { council: 3, marquise: 3 };
    c.tokens = [{ id: 'asm1', owner: 'council', type: 'assembly_governing' }];
    const [dest, other] = getAdjacentClearings(g, 1).sort((a, b) => a - b) as [number, number];
    g.clearings[dest]!.tokens = [{ id: 'sym', owner: 'alliance', type: 'sympathy' }];
    g.players.marquise.hand = [];
    const notAdjacent = Object.values(g.clearings).find((x) => x.id !== 1 && !getAdjacentClearings(g, 1).includes(x.id))!.id;
    expect(() => startBattle(g, 1, 'council', 'marquise', { banishMode: true, banishDestinationId: notAdjacent })).toThrow(/17\.6\.1/);
    forceRoll(g, 2, 2);
    const supporters = g.players.alliance.supporters.length;
    startBattle(g, 1, 'council', 'marquise', { banishMode: true, banishDestinationId: dest });
    expect(c.warriors.marquise).toBe(1);
    expect(g.clearings[dest]!.warriors.marquise).toBe(2);
    expect(g.clearings[other]!.warriors.marquise ?? 0).toBe(0);
    // Council ignores rolled hits taken
    expect(c.warriors.council).toBe(3);
    // Outrage: Marquise had no matching card -> Alliance drew a supporter from the deck
    expect(g.players.alliance.supporters.length).toBeGreaterThanOrEqual(supporters);
    expect(g.log.some((l) => /Outrage|outrage/.test(l.text))).toBe(true);
  });

  it('16.2.2.Ib Peacekeepers + Enclave Defense: the Diaspora chooses the split', () => {
    let g = game([['marquise', 'human'], ['diaspora', 'human'], ['council', 'ai'], ['eyrie', 'ai']]);
    g.players.eyrie.activatedDominance = 'frog';
    const c = g.clearings[1]!;
    c.warriors = { marquise: 3, council: 2, eyrie: 2 };
    c.tokens = [
      { id: 'enc1', owner: 'diaspora', type: 'enclave_militant' },
      { id: 'asm1', owner: 'council', type: 'assembly_closed' },
    ];
    forceRoll(g, 2, 0);
    startBattle(g, 1, 'marquise', 'diaspora');
    expect(g.pendingPrompts[0]!.faction).toBe('diaspora');
    expect(optionKeys(g)).toEqual(['split:2', 'split:1', 'split:0']);
    g = answer(g, 'split:0');
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[1]!.warriors.council).toBe(2);
    expect(g.clearings[1]!.warriors.eyrie ?? 0).toBe(0);
    expect(g.clearings[1]!.tokens.some((t) => t.id === 'enc1')).toBe(true);
  });

  it('16.2.2.Ia Enclave Defense warriors take hits after the Diaspora warriors', () => {
    const g = game([['marquise', 'human'], ['diaspora', 'ai'], ['eyrie', 'ai']]);
    g.players.eyrie.activatedDominance = 'frog';
    const c = g.clearings[1]!;
    c.warriors = { marquise: 3, diaspora: 1, eyrie: 2 };
    c.tokens = [{ id: 'enc1', owner: 'diaspora', type: 'enclave_militant' }];
    forceRoll(g, 3, 0);
    startBattle(g, 1, 'marquise', 'diaspora');
    expect(c.warriors.diaspora ?? 0).toBe(0);
    expect(c.warriors.eyrie ?? 0).toBe(0);
    expect(c.tokens.some((t) => t.id === 'enc1')).toBe(true);
  });

  it('16.2.5 Fears Come to Pass triggers even when the defending enclave was destroyed', () => {
    const g = game([['marquise', 'human'], ['diaspora', 'ai']]);
    const c = g.clearings[1]!;
    c.warriors = { marquise: 3 };
    c.tokens = [{ id: 'enc1', owner: 'diaspora', type: 'enclave_peaceful' }];
    const far = g.clearings[11]!;
    far.warriors = { marquise: 1 };
    far.tokens = [{ id: 'enc11', owner: 'diaspora', type: 'enclave_peaceful' }];
    forceRoll(g, 1, 0);
    startBattle(g, 1, 'marquise', 'diaspora');
    expect(c.tokens).toHaveLength(0);
    expect(far.tokens[0]!.type).toBe('enclave_militant');
  });

  it('V.5.2 Protector: the defender may enlist the Arbiter', () => {
    let g = game([['marquise', 'human'], ['eyrie', 'human'], ['vagabond', 'ai']]);
    const vb = g.players.vagabond;
    vb.vagabondCharacter = 'arbiter';
    vb.vagabondClearingOrForest = '5';
    vb.vagabondItems = [
      { id: 's1', type: 'sword', exhausted: false, damaged: false },
      { id: 's2', type: 'sword', exhausted: false, damaged: false },
    ];
    g.clearings[5]!.warriors = { marquise: 3, eyrie: 1 };
    const arbVp = vb.vp;
    forceRoll(g, 3, 3);
    startBattle(g, 5, 'marquise', 'eyrie');
    expect(g.pendingPrompts[0]!.faction).toBe('eyrie');
    g = answer(g, 'enlist');
    expect(g.players.vagabond.vp).toBe(arbVp + 1);
    // defender's max rolled hits = 1 warrior + 2 swords = 3
    expect(g.clearings[5]!.warriors.marquise).toBe(0);
  });

  it('K.12.2 Jailor is optional', () => {
    let g = game([['knaves', 'human'], ['marquise', 'ai']]);
    g.players.knaves.actingCaptain = 'jailor';
    g.clearings[5]!.warriors = { knaves: 2, marquise: 2 };
    g.clearings[5]!.captains = ['jailor'];
    forceRoll(g, 2, 1);
    startBattle(g, 5, 'knaves', 'marquise', { nabMode: true });
    expect(g.pendingPrompts[0]!.faction).toBe('knaves');
    g = answer(g, 'decline');
    expect(g.activeBattle).toBeNull();
    expect(g.clearings[5]!.warriors.knaves).toBe(1);
  });

  it('battles cannot overlap, and paused battles resume exactly once into the continuation', () => {
    const mod = factionModuleFor('keepers')!;
    const original = mod.afterBattle;
    let calls = 0;
    mod.afterBattle = () => {
      calls += 1;
    };
    try {
      let g = game([['keepers', 'human'], ['marquise', 'human']]);
      g.clearings[5]!.warriors = { keepers: 4, marquise: 1 };
      g.players.marquise.hand = ['std_ambush_bird_1'];
      forceRoll(g, 1, 1);
      startBattle(g, 5, 'keepers', 'marquise', { continuation: { module: 'keepers', kind: 'test' } });
      expect(calls).toBe(0);
      expect(() => startBattle(g, 5, 'keepers', 'marquise')).toThrow(/4\.3/);
      g = answer(g, 'std_ambush_bird_1');
      expect(g.activeBattle).toBeNull();
      expect(g.log.some((l) => l.text.includes('rolled 1-1'))).toBe(true);
      expect(calls).toBe(1);

      // Early end (ambush wipes the attacker) also runs the continuation once
      let h = game([['keepers', 'human'], ['marquise', 'human']]);
      h.clearings[5]!.warriors = { keepers: 1, marquise: 1 };
      h.players.marquise.hand = ['std_ambush_bird_1'];
      startBattle(h, 5, 'keepers', 'marquise', { continuation: { module: 'keepers', kind: 'test' } });
      h = answer(h, 'std_ambush_bird_1');
      expect(h.activeBattle).toBeNull();
      expect(h.log.some((l) => l.text.includes('Battle ended immediately'))).toBe(true);
      expect(calls).toBe(2);
    } finally {
      mod.afterBattle = original;
    }
  });

  it('14.7.7 Stubborn ignores the first hit once', () => {
    const g = game([['marquise', 'human'], ['hundreds', 'ai']]);
    g.players.hundreds.mood = 'stubborn';
    const c = g.clearings[1]!;
    c.warlord = true;
    c.warriors = { marquise: 3, hundreds: 3 };
    forceRoll(g, 3, 0);
    startBattle(g, 1, 'marquise', 'hundreds');
    expect(c.warriors.hundreds).toBe(1);
    expect(c.warlord).toBe(true);
  });

  it('Partisans (E&P): optional extra hit, then discard every non-matching card (birds too)', () => {
    let g = game([['marquise', 'human'], ['eyrie', 'ai']]);
    const fox = Object.values(g.clearings).find((x) => getClearingSuits(g, x.id).includes('fox'))!;
    g.players.marquise.playArea = ['ep_fox_partisans'];
    g.players.marquise.hand = ['std_item_hammer_fox', 'std_ambush_bird_1', 'std_item_tea_fox'];
    g.players.marquise.hand.push(Object.keys(ALL_CARDS).find((id) => ALL_CARDS[id]!.suit === 'rabbit' && ALL_CARDS[id]!.deck === 'standard')!);
    fox.warriors = { marquise: 3, eyrie: 3 };
    forceRoll(g, 1, 0);
    startBattle(g, fox.id, 'marquise', 'eyrie');
    expect(g.pendingPrompts[0]!.defaultChoice).toBe('decline');
    g = answer(g, 'use');
    expect(g.players.marquise.hand.sort()).toEqual(['std_item_hammer_fox', 'std_item_tea_fox']);
    expect(g.clearings[fox.id]!.warriors.eyrie).toBe(1);
  });

  it('18.5.1.IV.d Nab: a hit Acting Captain escapes to an adjacent forest', () => {
    const g = game([['knaves', 'human'], ['marquise', 'ai']]);
    g.players.knaves.actingCaptain = 'ranger';
    const c = g.clearings[5]!;
    c.captains = ['ranger'];
    c.warriors = { marquise: 2 };
    forceRoll(g, 1, 1);
    startBattle(g, 5, 'knaves', 'marquise', { nabMode: true });
    expect(c.captains).toEqual([]);
    expect(Object.values(g.forests).some((f) => f.captains.includes('ranger') && f.adjacentClearings.includes(5))).toBe(true);
  });

  it('17.2.5 Peacekeepers: Council warriors defend and take hits before the defender\'s buildings', () => {
    const g = game([['marquise', 'human'], ['eyrie', 'ai'], ['council', 'ai']]);
    const c = g.clearings[1]!;
    c.warriors = { marquise: 3, council: 1 };
    c.buildings = [{ id: 'roost1', owner: 'eyrie', type: 'roost' }];
    c.tokens = [{ id: 'asm1', owner: 'council', type: 'assembly_closed' }];
    forceRoll(g, 1, 1);
    startBattle(g, 1, 'marquise', 'eyrie');
    // not defenseless (Council warriors defend): 1 hit, taken by the Council warrior; the roost survives
    expect(c.warriors.council ?? 0).toBe(0);
    expect(c.buildings).toHaveLength(1);
    expect(c.warriors.marquise).toBe(2);
  });

  it('resolveBattleChoice rejects answers when nothing is pending', () => {
    const g = game([['marquise', 'human'], ['eyrie', 'human']]);
    expect(() => resolveBattleChoice(g, 'use')).toThrow();
  });

  it('RB 8.2.2 Robot Revenge: a bot Lizard sends only one removed warrior to the Acolytes box', () => {
    const g = game([['marquise', 'human'], ['lizard', 'bot']]);
    g.clearings[5]!.warriors.lizard = 3;
    const ac = g.players.lizard.acolytes;
    removeWarriorsFromClearing(g, 5, 'lizard', 3, 'marquise', { isDefendingInBattle: true, inBattle: true });
    expect(g.players.lizard.acolytes).toBe(ac + 1);
  });
});

describe('Battle self-play (combat-heavy lineups)', () => {
  const lineups: { seats: FactionId[]; seed: number }[] = [
    { seats: ['marquise', 'alliance', 'vagabond', 'hundreds'], seed: 11 },
    { seats: ['keepers', 'council', 'diaspora', 'knaves'], seed: 12 },
    { seats: ['marquise', 'lizard', 'hundreds', 'keepers'], seed: 13 },
  ];
  for (const l of lineups) {
    it(`${l.seats.join(', ')} raises no battle errors`, () => {
      const res = playSelfGame(l.seats, { seed: l.seed, maxSteps: 900 });
      const battleErrors = res.errors.filter((e) => /battle|hit|ambush|4\.3|9\.2\.9|14\.2\.5|17\.6\.1/i.test(e));
      expect(battleErrors, battleErrors.join('\n')).toEqual([]);
    });
  }
});
