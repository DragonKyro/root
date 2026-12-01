import { describe, expect, it } from 'vitest';
import { ALL_CARDS, FROG_DECK_CARDS } from '../cards';
import { applyAction, createGame } from '../engine';
import { effectiveMapLinks, MAP_SPECS } from '../maps';
import { areClearingsConnectedByRiver, canMoveBetween, getAdjacentClearings, removeWarriorsFromClearing } from '../rules';
import { playSelfGame } from '../selfplay';
import type { CreateGameOptions, FactionId, GameState, LandmarkId, MapId, SeatKind } from '../types';

function game(seats: FactionId[], extra: Partial<CreateGameOptions> = {}, kind: SeatKind = 'human'): GameState {
  return createGame({ seed: 7, mapId: 'autumn', deckId: 'standard', ...extra, seats: seats.map((f) => ({ faction: f, name: f, seatKind: kind })) });
}

/** Answer every pending setup prompt with its default (or `pick` when it returns a key). */
function finishSetup(g: GameState, pick: (kind: string, options: string[], faction: FactionId) => string | undefined = () => undefined): GameState {
  let s = g;
  for (let i = 0; i < 200 && s.phase === 'setup'; i++) {
    const pr = s.pendingPrompts[0]!;
    const keys = (pr.options ?? []).map((o) => o.key);
    const choice = pick(pr.kind, keys, pr.faction) ?? pr.defaultChoice ?? keys[0]!;
    s = applyAction(s, { type: 'answerPrompt', faction: pr.faction, choice });
  }
  return s;
}

const pathSet = (mapId: MapId) => new Set(MAP_SPECS[mapId].paths.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));

describe('Maps: graphs verified against the printed maps', () => {
  it('Autumn (Fall) adjacency table: 18 paths, no 12-8 or 11-7', () => {
    const expected: Record<number, number[]> = {
      1: [5, 9, 10], 2: [5, 6, 10], 3: [6, 7, 11], 4: [8, 9, 12], 5: [1, 2], 6: [2, 3, 11],
      7: [3, 8, 12], 8: [4, 7], 9: [1, 4, 12], 10: [1, 2, 12], 11: [3, 6, 12], 12: [4, 7, 9, 10, 11],
    };
    const g = game(['marquise', 'eyrie']);
    expect(MAP_SPECS.autumn.paths).toHaveLength(18);
    for (const [cid, adj] of Object.entries(expected)) {
      expect(getAdjacentClearings(g, Number(cid)).sort((a, b) => a - b)).toEqual(adj);
    }
  });

  it('Mountain has the open 9-10 path, Gorge the 1-5 path; rivers follow the printed art', () => {
    expect(pathSet('mountain').has('9-10')).toBe(true);
    expect(MAP_SPECS.mountain.closedPaths).toHaveLength(6);
    expect(pathSet('gorge').has('1-5')).toBe(true);
    const mtn = game(['marquise', 'eyrie'], { mapId: 'mountain' });
    expect(areClearingsConnectedByRiver(mtn, 2, 10)).toBe(true);
    expect(areClearingsConnectedByRiver(mtn, 10, 4)).toBe(true);
    expect(areClearingsConnectedByRiver(mtn, 5, 10)).toBe(false);
    const gorge = game(['marquise', 'eyrie'], { mapId: 'gorge' });
    expect(areClearingsConnectedByRiver(gorge, 1, 10)).toBe(false);
    expect(areClearingsConnectedByRiver(gorge, 10, 12)).toBe(true);
  });

  it('forest counts and symmetric, consistent forest adjacency on every map', () => {
    const counts: Record<MapId, number> = { autumn: 7, winter: 8, lake: 9, mountain: 10, marsh: 7, gorge: 8 };
    for (const mapId of Object.keys(counts) as MapId[]) {
      const spec = MAP_SPECS[mapId];
      expect(spec.forests, mapId).toHaveLength(counts[mapId]);
      const ids = new Set(spec.clearings.map((c) => c.id));
      for (const f of spec.forests) {
        expect(f.adjacentClearings.every((c) => ids.has(c)), `${mapId} ${f.id}`).toBe(true);
        for (const o of f.adjacentForests) {
          expect(spec.forests.find((x) => x.id === o)?.adjacentForests, `${mapId} ${f.id}<->${o}`).toContain(f.id);
        }
      }
    }
  });

  it('Lake coastal forests are adjacent to their two neighbouring coastal forests (M.3.4)', () => {
    const lake = MAP_SPECS.lake.forests;
    const coastal = lake.filter((f) => f.adjacentClearings.filter((c) => [1, 10, 11, 12].includes(c)).length >= 2);
    expect(coastal).toHaveLength(4);
    for (const f of coastal) {
      expect(f.adjacentForests.filter((o) => coastal.some((c) => c.id === o))).toHaveLength(2);
    }
  });

  it('Marsh 1-4 players: three flooded spaces, bridged by their flood markers; 4 ruins (M.5)', () => {
    const g = game(['marquise', 'eyrie', 'alliance', 'vagabond'], { mapId: 'marsh' });
    expect(Object.keys(g.clearings)).toHaveLength(12);
    expect(g.floodedClearingIds).toEqual([13, 14, 15]);
    expect(getAdjacentClearings(g, 5)).toContain(2); // through the dark green marker
    expect(getAdjacentClearings(g, 1)).toContain(11); // brown marker
    expect(getAdjacentClearings(g, 10)).not.toContain(11 + 3); // flooded path to space 14
    expect(getAdjacentClearings(g, 6).sort((a, b) => a - b)).toEqual([2, 3, 10, 11]);
    expect(Object.values(g.clearings).filter((c) => c.ruinItems.length > 0).map((c) => c.id).sort((a, b) => a - b)).toEqual([6, 10, 11, 12]);
    for (const f of Object.values(g.forests)) expect(f.adjacentClearings.some((c) => c >= 13)).toBe(false);
  });

  it('Marsh 5+ players: Mousehold, Foxburrow and Rabbittown in the unsuited spaces', () => {
    const g = game(['marquise', 'eyrie', 'alliance', 'vagabond', 'riverfolk'], { mapId: 'marsh' });
    expect(Object.keys(g.clearings)).toHaveLength(15);
    expect(g.clearings[13]!.landmarks).toContain('mousehold');
    expect(g.clearings[14]!.landmarks).toContain('rabbittown');
    expect(g.clearings[15]!.landmarks).toContain('foxburrow');
    expect(g.clearings[14]!.suitMarker).toBe('rabbit');
    expect(effectiveMapLinks('marsh', []).paths).toHaveLength(21);
  });
});

describe('Setup sequence (Law 5.1, faction setups)', () => {
  it('non-interactive setup reproduces the former automatic choices and starts in Birdsong', () => {
    const g = game(['marquise', 'eyrie']);
    expect(g.phase).toBe('playing');
    expect(g.setup).toBeNull();
    expect(g.players.marquise.keepClearingId).toBe(1);
    expect(g.clearings[3]!.buildings.some((b) => b.type === 'roost')).toBe(true);
    expect(g.activePlayerIndex).toBe(0);
    expect(g.log.some((l) => l.text.startsWith('Game started'))).toBe(true);
  });

  it('interactive setup prompts every human choice in setup order', () => {
    let g = game(['eyrie', 'marquise'], { interactiveSetup: true });
    expect(g.phase).toBe('setup');
    const seen: string[] = [];
    g = finishSetup(g, (kind, options, faction) => {
      seen.push(`${faction}:${kind}`);
      if (faction === 'marquise' && kind === 'setupCorner') return '2';
      if (kind === 'setupLeader') return options.includes('despot') ? 'despot' : undefined;
      return undefined;
    });
    expect(seen).toEqual([
      'marquise:setupCorner',
      'marquise:setupBuildings',
      'marquise:setupBuildings',
      'marquise:setupBuildings',
      // (only one legal corner is left for the Eyrie: applied without asking)
      'eyrie:setupLeader',
    ]);
    expect(g.phase).toBe('playing');
    expect(g.players.marquise.keepClearingId).toBe(2);
    expect(g.clearings[4]!.warriors.marquise ?? 0).toBe(0); // opposite corner of the keep
    // 7.3.2: the Eyrie must take the corner opposite the keep.
    expect(g.clearings[4]!.buildings.some((b) => b.type === 'roost')).toBe(true);
    expect(g.players.eyrie.eyrieLeader).toBe('despot');
    expect(g.factions[g.activePlayerIndex]).toBe('eyrie');
  });

  it('rejects answers that are not legal setup options', () => {
    const g = game(['marquise', 'eyrie'], { interactiveSetup: true });
    expect(() => applyAction(g, { type: 'answerPrompt', faction: 'marquise', choice: '10' })).toThrow();
  });

  it('Vagabond, Lizard, Riverfolk, Corvid choices are applied', () => {
    let g = game(['vagabond', 'lizard', 'riverfolk', 'corvid'], { interactiveSetup: true, mapId: 'winter' });
    let riverPick = 0;
    g = finishSetup(g, (kind, options) => {
      if (kind === 'setupCharacter') return 'ranger';
      if (kind === 'setupVagabondForest') return options[options.length - 1];
      if (kind === 'setupOutcast') return 'mouse';
      if (kind === 'setupRiverfolk') return options[Math.min(riverPick++, options.length - 1)];
      if (kind === 'setupPrices') return '3';
      if (kind === 'setupCorvidScatter') return options[options.length - 1];
      return undefined;
    });
    const vb = g.players.vagabond;
    expect(vb.vagabondCharacter).toBe('ranger');
    expect(vb.vagabondItems.map((i) => i.type).sort()).toEqual(['boot', 'crossbow', 'sword', 'torch']);
    expect(vb.vagabondClearingOrForest).toBe('F8');
    expect(g.players.lizard.outcastSuit).toBe('mouse');
    expect(g.players.riverfolk.serviceCosts).toEqual({ handCard: 3, riverboats: 3, mercenaries: 3 });
    expect(Object.values(g.clearings).reduce((n, c) => n + (c.warriors.riverfolk ?? 0), 0)).toBe(4);
    expect(g.players.riverfolk.payments).toHaveLength(3);
    expect(Object.values(g.clearings).reduce((n, c) => n + (c.warriors.corvid ?? 0), 0)).toBe(3);
  });

  it('Knaves choose 3 captains (stash follows) and 3 different forests', () => {
    let g = game(['marquise', 'knaves'], { interactiveSetup: true });
    g = finishSetup(g, (kind, options) => (kind === 'setupCaptains' ? options.find((o) => ['ronin', 'harrier', 'tinker'].includes(o)) : undefined));
    const kn = g.players.knaves;
    expect([...kn.chosenCaptains].sort()).toEqual(['harrier', 'ronin', 'tinker']);
    expect(kn.stashItems).toHaveLength(6);
    const forests = Object.values(g.forests).filter((f) => f.captains.length > 0);
    expect(forests).toHaveLength(3);
    expect(forests.reduce((n, f) => n + f.skunks, 0)).toBe(3);
  });

  it('Keepers choose an adjacent map-edge clearing; Council a second clearing', () => {
    let g = game(['keepers', 'council'], { interactiveSetup: true });
    g = finishSetup(g, (kind, options) => (kind === 'setupKeepersSecond' || kind === 'setupCouncilSecondary' ? options[options.length - 1] : undefined));
    const [corner, edge] = g.players.keepers.homelandClearings;
    expect(g.clearings[corner!]!.isCorner).toBe(true);
    expect(g.clearings[edge!]!.isEdge).toBe(true);
    expect(getAdjacentClearings(g, corner!)).toContain(edge);
    expect(Object.values(g.forests).reduce((n, f) => n + f.relics.length, 0)).toBe(12);
    expect(Object.values(g.clearings).reduce((n, c) => n + (c.warriors.council ?? 0), 0)).toBe(6);
  });

  it('two Vagabonds: a random one sets up first (9.7.1) and they cannot share a character', () => {
    const firstAsked = new Set<FactionId>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      let g = createGame({ seed, mapId: 'autumn', interactiveSetup: true, seats: ['vagabond', 'vagabond2', 'marquise'].map((f) => ({ faction: f as FactionId, name: f, seatKind: 'human' as SeatKind })) });
      const asked: FactionId[] = [];
      g = finishSetup(g, (kind, _o, faction) => {
        if (kind === 'setupCharacter') asked.push(faction);
        return kind === 'setupCharacter' && _o.includes('thief') ? 'thief' : undefined;
      });
      firstAsked.add(asked[0]!);
      expect(g.players.vagabond.vagabondCharacter).not.toBe(g.players.vagabond2.vagabondCharacter);
    }
    expect([...firstAsked].sort()).toEqual(['vagabond', 'vagabond2']);
  });

  it('random seating shuffles turn order but keeps seat indices', () => {
    const seats: FactionId[] = ['marquise', 'eyrie', 'alliance', 'vagabond'];
    const orders = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5]) {
      const g = game(seats, { seed, randomSeating: true });
      orders.add(g.factions.join(','));
      for (const f of seats) expect(g.players[f].seatIndex).toBe(seats.indexOf(f));
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('Frog cards are not dealt in starting hands; they are shuffled into the deck at Diaspora setup', () => {
    const frogIds = new Set(FROG_DECK_CARDS.map((c) => c.id));
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      let g = createGame({ seed, mapId: 'autumn', interactiveSetup: true, seats: ['marquise', 'eyrie', 'diaspora'].map((f) => ({ faction: f as FactionId, name: f, seatKind: 'human' as SeatKind })) });
      for (const f of g.factions) expect(g.players[f].hand.some((c) => frogIds.has(c))).toBe(false);
      g = finishSetup(g);
      expect(g.deck.filter((c) => frogIds.has(c))).toHaveLength(14);
    }
    // 16.3.3: two players remove the Frog Dominance card.
    const two = game(['marquise', 'diaspora']);
    const frogsInPlay = [...two.deck, ...two.players.marquise.hand, ...two.players.diaspora.hand].filter((c) => frogIds.has(c));
    expect(frogsInPlay).toHaveLength(13);
    expect(frogsInPlay.some((c) => ALL_CARDS[c]?.kind === 'dominance')).toBe(false);
  });

  it('RB 3.4: with one or two humans plus bots, no dominance cards', () => {
    const g = createGame({
      seed: 3,
      mapId: 'autumn',
      seats: [
        { faction: 'eyrie', name: 'h1', seatKind: 'human' },
        { faction: 'alliance', name: 'h2', seatKind: 'human' },
        { faction: 'marquise', name: 'bot', seatKind: 'bot' },
      ],
    });
    const all = [...g.deck, ...g.players.eyrie.hand, ...g.players.alliance.hand, ...g.players.alliance.supporters];
    expect(all.some((c) => ALL_CARDS[c]?.kind === 'dominance')).toBe(false);
  });

  it('createGame enforces Knaves/Vagabond exclusivity and Advanced Setup for 5+ corner factions', () => {
    expect(() => game(['knaves', 'vagabond'])).toThrow(/18\.2\.1/);
    expect(() => game(['marquise', 'eyrie', 'lizard', 'duchy', 'hundreds'])).toThrow(/Advanced Setup/);
    const g = game(['marquise', 'eyrie', 'lizard', 'duchy', 'hundreds'], { setupMode: 'adset', adsetFactions: ['marquise', 'eyrie', 'lizard', 'duchy', 'hundreds', 'keepers'] }, 'ai');
    expect(g.phase).toBe('playing');
    const homes = g.factions.flatMap((f) => g.players[f].homelandClearings);
    expect(new Set(homes).size).toBe(homes.length);
  });
});

describe('Advanced Setup (Appendix A)', () => {
  it('deals one more setup card than players with a militant first, drafts in reverse turn order, keeps 3 of 5 cards', () => {
    let g = game(['marquise', 'eyrie', 'alliance'], { setupMode: 'adset', interactiveSetup: true, seed: 11 });
    expect(g.adsetPool).toHaveLength(4);
    expect(g.adsetPool[0]!.isMilitant).toBe(true);
    for (const f of g.factions) expect(g.players[f].hand).toHaveLength(5);
    const chooserSeats: number[] = [];
    let lastPoolKeys: string[] = [];
    g = finishSetup(g, (kind, options, faction) => {
      if (kind === 'adsetChooseFaction') {
        chooserSeats.push(g.players[faction]?.seatIndex ?? -1);
        lastPoolKeys = options;
      }
      return undefined;
    });
    expect(lastPoolKeys.length).toBeGreaterThan(0);
    expect(g.phase).toBe('playing');
    for (const f of g.factions) expect(g.players[f].hand).toHaveLength(3);
    // Seat indices survive the faction draft (online seat ownership follows the index).
    expect(g.factions.map((f) => g.players[f].seatIndex).sort()).toEqual([0, 1, 2]);
    expect(g.factions.every((f) => g.adsetPool.some((c) => c.faction === f))).toBe(true);
  });

  it('a locked last insurgent cannot be chosen before a militant', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const g = game(['marquise', 'eyrie', 'alliance'], { setupMode: 'adset', interactiveSetup: true, seed });
      const locked = g.adsetPool.find((c) => c.locked);
      if (!locked) continue;
      const pr = g.pendingPrompts[0]!;
      expect(pr.kind).toBe('adsetChooseFaction');
      expect((pr.options ?? []).some((o) => o.key === locked.faction)).toBe(false);
      return;
    }
    throw new Error('no seed produced a locked insurgent');
  });

  it('two players draft only militant factions; the Vagabond card brings its character', () => {
    const g = game(['marquise', 'eyrie'], { setupMode: 'adset', seed: 5 }, 'ai');
    expect(g.adsetPool.every((c) => c.isMilitant)).toBe(true);
    let found = false;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const h = game(['marquise', 'eyrie', 'alliance', 'duchy'], { setupMode: 'adset', seed, adsetFactions: ['marquise', 'eyrie', 'vagabond', 'alliance', 'corvid'] }, 'ai');
      const vbCard = h.adsetPool.find((c) => c.faction === 'vagabond');
      if (vbCard && h.players.vagabond) {
        expect(h.players.vagabond.vagabondCharacter).toBe(vbCard.vagabondCharacter);
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  });
});

describe('Landmarks (A.5, Appendix L)', () => {
  it('deals 1 of the chosen landmarks and the last player sets it up', () => {
    let g = game(['marquise', 'eyrie', 'alliance'], { useLandmarks: ['lostCity', 'blackMarket', 'elderTreetop'], landmarkCount: 1, interactiveSetup: true });
    const pr = g.pendingPrompts[0]!;
    expect(pr.kind).toBe('setupLandmark');
    expect(pr.faction).toBe(g.factions[2]);
    g = finishSetup(g);
    const placed = Object.values(g.clearings).flatMap((c) => c.landmarks).filter((l) => l !== 'ferry' && l !== 'tower');
    expect(placed).toHaveLength(1);
  });

  it('Black Market swap: once per turn in Daylight with a piece there', () => {
    let g = game(['marquise', 'eyrie'], { useLandmarks: ['blackMarket'] });
    const cid = g.blackMarketClearingId!;
    expect(g.blackMarketCards).toHaveLength(3);
    g.turnPhase = 'daylight';
    g.clearings[cid]!.warriors.marquise = Math.max(1, g.clearings[cid]!.warriors.marquise ?? 0);
    const give = g.players.marquise.hand[0]!;
    const take = g.blackMarketCards[1]!;
    const after = applyAction(g, { type: 'useLandmark', faction: 'marquise', landmark: 'blackMarket', cardId: give, swapIndex: 1 });
    expect(after.players.marquise.hand).toContain(take);
    expect(after.blackMarketCards[1]).toBe(give);
    expect(() => applyAction(after, { type: 'useLandmark', faction: 'marquise', landmark: 'blackMarket', cardId: take, swapIndex: 0 })).toThrow(/already/);
    expect(() => applyAction(g, { type: 'useLandmark', faction: 'marquise', landmark: 'lostCity' })).toThrow();
  });

  it('Rabbittown places a warrior per other rabbit clearing with your pieces, then battles', () => {
    const g = game(['marquise', 'eyrie', 'alliance', 'vagabond', 'riverfolk'], { mapId: 'marsh' });
    const rt = 14;
    g.turnPhase = 'daylight';
    const rabbitCard = Object.values(ALL_CARDS).find((c) => c.deck === 'standard' && c.suit === 'rabbit' && c.kind === 'item')!.id;
    g.players.marquise.hand = [rabbitCard];
    g.clearings[rt]!.warriors = { eyrie: 1 };
    const expected = Object.values(g.clearings).filter((c) => c.id !== rt && c.suitMarker === 'rabbit' && (c.warriors.marquise ?? 0) > 0).length;
    expect(expected).toBeGreaterThan(0);
    const after = applyAction(g, { type: 'useLandmark', faction: 'marquise', landmark: 'rabbittown', cardId: rabbitCard, defender: 'eyrie' });
    expect(after.players.marquise.hand).not.toContain(rabbitCard);
    expect(after.log.some((l) => l.text.includes(`placed ${expected} warrior(s)`))).toBe(true);
    expect(after.log.some((l) => /battle|Battle/.test(l.text))).toBe(true);
    // Once per turn.
    after.players.marquise.hand = [rabbitCard];
    expect(() => applyAction(after, { type: 'useLandmark', faction: 'marquise', landmark: 'rabbittown', cardId: rabbitCard })).toThrow();
  });

  it('Mousehold is optional for humans and respects placement limits', () => {
    const g = game(['marquise', 'eyrie', 'alliance', 'vagabond', 'riverfolk'], { mapId: 'marsh' });
    const mouse = Object.values(g.clearings).find((c) => c.id !== 13 && c.suitMarker === 'mouse')!;
    mouse.warriors.eyrie = 3;
    removeWarriorsFromClearing(g, mouse.id, 'eyrie', 2, 'marquise', { inBattle: true });
    const pr = g.pendingPrompts.find((p) => p.kind === 'landmarkMousehold')!;
    expect(pr.faction).toBe('eyrie');
    expect(pr.count).toBe(2);
    g.pendingPrompts = [pr];
    const declined = applyAction(g, { type: 'answerPrompt', faction: 'eyrie', choice: 'decline' });
    expect(declined.clearings[13]!.warriors.eyrie ?? 0).toBe(0);
    const placed = applyAction(g, { type: 'answerPrompt', faction: 'eyrie', choice: 'place' });
    expect(placed.clearings[13]!.warriors.eyrie).toBe(2);
    // The keep blocks placement there for enemies of the Marquise.
    const h = game(['marquise', 'eyrie', 'alliance', 'vagabond', 'riverfolk'], { mapId: 'marsh' });
    h.clearings[13]!.tokens.push({ id: 'k2', owner: 'marquise', type: 'keep' });
    const m2 = Object.values(h.clearings).find((c) => c.id !== 13 && c.suitMarker === 'mouse')!;
    m2.warriors.eyrie = 2;
    removeWarriorsFromClearing(h, m2.id, 'eyrie', 1, 'marquise', { inBattle: true });
    expect(h.pendingPrompts.some((p) => p.kind === 'landmarkMousehold')).toBe(false);
  });

  it('Foxburrow adjacency applies only while moving', () => {
    const g = game(['marquise', 'eyrie', 'alliance', 'vagabond', 'riverfolk'], { mapId: 'marsh' });
    const fox = Object.values(g.clearings).find((c) => c.id !== 15 && c.suitMarker === 'fox' && !getAdjacentClearings(g, 15).includes(c.id))!;
    expect(getAdjacentClearings(g, fox.id, 'marquise')).not.toContain(15);
    expect(getAdjacentClearings(g, fox.id, 'marquise', { moving: true })).toContain(15);
    g.clearings[fox.id]!.warriors = { marquise: 5 };
    g.clearings[fox.id]!.buildings = [];
    expect(canMoveBetween(g, 'marquise', fox.id, 15)).toBe(true);
  });

  it('the Ferry moves with the pieces, once per turn, and works for any faction move', () => {
    let g = game(['marquise', 'eyrie'], { mapId: 'lake' });
    g.turnPhase = 'daylight';
    g.players.marquise.actionsRemaining = 3;
    g.clearings[1]!.warriors = { marquise: 4 };
    g.clearings[1]!.buildings = [];
    g.clearings[10]!.warriors = {};
    expect(canMoveBetween(g, 'marquise', 1, 10)).toBe(false);
    expect(canMoveBetween(g, 'marquise', 1, 10, { useFerry: true })).toBe(true);
    const hand = g.players.marquise.hand.length;
    g = applyAction(g, { type: 'move', faction: 'marquise', fromClearingId: 1, toClearingId: 10, count: 2, useFerry: true });
    expect(g.ferryClearingId).toBe(10);
    expect(g.clearings[10]!.landmarks).toContain('ferry');
    expect(g.players.marquise.hand.length).toBe(hand + 1);
    expect(canMoveBetween(g, 'marquise', 10, 12, { useFerry: true })).toBe(false);
  });
});

describe('Self-play on new setups', () => {
  const LINEUPS: { map: MapId; seats: FactionId[]; seed: number; extra?: Partial<CreateGameOptions> }[] = [
    { map: 'marsh', seats: ['marquise', 'eyrie', 'alliance', 'vagabond', 'riverfolk'], seed: 31 },
    { map: 'autumn', seats: ['marquise', 'eyrie', 'alliance', 'corvid'], seed: 32, extra: { setupMode: 'adset' } },
    { map: 'mountain', seats: ['marquise', 'eyrie', 'lizard', 'duchy', 'hundreds'], seed: 33, extra: { setupMode: 'adset', adsetFactions: ['marquise', 'eyrie', 'lizard', 'duchy', 'hundreds', 'keepers', 'council'] } },
    { map: 'winter', seats: ['marquise', 'eyrie', 'alliance'], seed: 34, extra: { useLandmarks: ['lostCity', 'blackMarket', 'legendaryForge', 'elderTreetop'] as LandmarkId[], landmarkCount: 2, randomSeating: true } },
    { map: 'gorge', seats: ['duchy', 'lizard', 'knaves', 'diaspora'], seed: 35, extra: { useLandmarks: ['ferry', 'rabbittown', 'mousehold', 'foxburrow'] as LandmarkId[], landmarkCount: 2 } },
    { map: 'marsh', seats: ['council', 'diaspora', 'hundreds', 'keepers', 'lizard', 'corvid'], seed: 36 },
    { map: 'lake', seats: ['eyrie', 'riverfolk', 'knaves', 'duchy'], seed: 37, extra: { setupMode: 'adset', adsetFactions: ['eyrie', 'riverfolk', 'knaves', 'duchy', 'corvid', 'alliance'], useLandmarks: ['blackMarket'] as LandmarkId[] } },
  ];
  for (const l of LINEUPS) {
    it(`${l.map}: ${l.seats.join(', ')} ${l.extra?.setupMode ?? ''}`, () => {
      const res = playSelfGame(l.seats, { mapId: l.map, seed: l.seed, maxSteps: 700, extra: l.extra });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
