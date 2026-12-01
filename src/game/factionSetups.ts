// Faction setups (Law 6.3-18.3) as resumable step machines. Each faction module's `setup()`
// delegates here. Called once without an answer to start, then once per answered choice; every
// choice the Law gives the player is an `askSetup` request whose default is the former automatic
// choice. A call that returns without a pending request ends the faction's setup.
import { EYRIE_LEADERS, FROG_DECK_CARDS, KNAVE_CAPTAINS, VAGABOND_CHARACTERS } from './cards';
import { shuffleWithRng } from './rng';
import { addLog, canPlaceInClearing, getAdjacentClearings, getClearingBaseSuit, getClearingSuits, openBuildingSlots } from './rules';
import {
  askSetup,
  clearingLabel,
  clearingOptions,
  enemyHomelands,
  mapClearings,
  markStartingClearing,
  setupScratch,
  startingCornerChoices,
} from './setup';
import type {
  BaseSuit,
  EyrieLeaderId,
  GameState,
  KnaveCaptainId,
  PlayerState,
  RelicToken,
  VagabondCharacterId,
} from './types';

export type SetupAnswer = { step: string; choice: string };

const SUITS: BaseSuit[] = ['fox', 'rabbit', 'mouse'];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

function placeWarriors(state: GameState, p: PlayerState, cid: number, n: number): number {
  const c = state.clearings[cid];
  if (!c) return 0;
  const k = Math.max(0, Math.min(n, p.warriorsInSupply));
  if (k > 0) {
    c.warriors[p.faction] = (c.warriors[p.faction] ?? 0) + k;
    p.warriorsInSupply -= k;
  }
  return k;
}

/** Ask for a starting corner; the default is the former automatic pick (opposite corner, then by priority). */
function askCorner(state: GameState, p: PlayerState, text: string, opts: { anyCorner?: boolean } = {}): boolean {
  const ids = startingCornerChoices(state, p.faction, opts);
  return askSetup(state, p, {
    step: 'corner',
    kind: state.setupMode === 'adset' ? 'setupHomeland' : 'setupCorner',
    text,
    options: clearingOptions(state, ids),
    defaultChoice: ids.length ? String(defaultCorner(state, ids)) : undefined,
  });
}

/** Former pickAvailableCorner order: a corner opposite an earlier starting corner first, then by priority. */
function defaultCorner(state: GameState, ids: number[]): number {
  const used = state.setup?.usedCorners ?? [];
  for (const u of used) {
    const opp = state.clearings[u]?.oppositeCornerId;
    if (opp !== undefined && ids.includes(opp)) return opp;
  }
  return [...ids].sort((a, b) => (state.clearings[a]?.priority ?? 99) - (state.clearings[b]?.priority ?? 99))[0]!;
}

/** Entry point used by every faction module's `setup` hook. */
export function factionSetupStep(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  switch (p.faction) {
    case 'marquise':
      return marquiseSetup(state, p, a);
    case 'eyrie':
      return eyrieSetup(state, p, a);
    case 'alliance':
      return allianceSetup(state, p);
    case 'vagabond':
    case 'vagabond2':
      return vagabondSetup(state, p, a);
    case 'lizard':
      return lizardSetup(state, p, a);
    case 'riverfolk':
      return riverfolkSetup(state, p, a);
    case 'duchy':
      return duchySetup(state, p, a);
    case 'corvid':
      return corvidSetup(state, p, a);
    case 'hundreds':
      return hundredsSetup(state, p, a);
    case 'keepers':
      return keepersSetup(state, p, a);
    case 'diaspora':
      return diasporaSetup(state, p, a);
    case 'council':
      return councilSetup(state, p, a);
    case 'knaves':
      return knavesSetup(state, p, a);
  }
}

// ---------------------------------------------------------------------------
// 6.3 Marquise de Cat

const MARQUISE_BUILDINGS = ['sawmill', 'workshop', 'recruiter'] as const;

function marquiseSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    if (!askCorner(state, p, 'Place the keep in a corner clearing (6.3.2). This is your starting clearing.', { anyCorner: true })) {
      throw new Error('No corner clearing is available for the keep.');
    }
    return;
  }
  if (a.step === 'corner') {
    const keepCid = Number(a.choice);
    const keepC = state.clearings[keepCid]!;
    p.keepClearingId = keepCid;
    markStartingClearing(state, p, keepCid);
    keepC.tokens.push({ id: 'keep_token', owner: 'marquise', type: 'keep' });
    // 6.3.3 Garrison: a warrior in each clearing except the diagonally opposite corner.
    for (const c of mapClearings(state)) {
      if (c.id !== keepC.oppositeCornerId && canPlaceInClearing(state, 'marquise', c.id)) placeWarriors(state, p, c.id, 1);
    }
    return askMarquiseBuilding(state, p, 0);
  }
  const idx = MARQUISE_BUILDINGS.indexOf(a.step as (typeof MARQUISE_BUILDINGS)[number]);
  if (idx >= 0) {
    const bType = MARQUISE_BUILDINGS[idx]!;
    state.clearings[Number(a.choice)]!.buildings.push({ id: `marq_start_${bType}`, owner: 'marquise', type: bType });
    if (bType === 'sawmill') p.sawmillsBuilt = 1;
    if (bType === 'workshop') p.workshopsBuilt = 1;
    if (bType === 'recruiter') p.recruitersBuilt = 1;
    return askMarquiseBuilding(state, p, idx + 1);
  }
}

/** 6.3.4 one building at a time, among the keep clearing and adjacent clearings, in any combination. */
function askMarquiseBuilding(state: GameState, p: PlayerState, idx: number): void {
  for (let i = idx; i < MARQUISE_BUILDINGS.length; i++) {
    const bType = MARQUISE_BUILDINGS[i]!;
    const keepCid = p.keepClearingId!;
    const ids = [keepCid, ...getAdjacentClearings(state, keepCid).filter((x) => x !== keepCid && x >= 1)].filter(
      (cid) => state.clearings[cid] && openBuildingSlots(state.clearings[cid]!, state) > 0,
    );
    // Former default: the i-th building goes to the first clearing at list position >= i with room.
    const all = [keepCid, ...getAdjacentClearings(state, keepCid).filter((x) => x !== keepCid && x >= 1)];
    const def = all.find((cid, j) => j >= i && ids.includes(cid)) ?? ids[0];
    if (
      askSetup(state, p, {
        step: bType,
        kind: 'setupBuildings',
        text: `Place your starting ${bType} in the keep clearing or an adjacent clearing (6.3.4).`,
        options: clearingOptions(state, ids),
        defaultChoice: def !== undefined ? String(def) : undefined,
      })
    ) {
      return;
    }
    addLog(state, 'marquise', `No room for the starting ${bType}; it stays on the Buildings track.`);
  }
}

// ---------------------------------------------------------------------------
// 7.3 Eyrie Dynasties

function eyrieSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    if (!askCorner(state, p, 'Place 1 roost and 6 warriors in a corner clearing (7.3.2).')) throw new Error('No corner clearing is available for the Eyrie.');
    return;
  }
  if (a.step === 'corner') {
    const cid = Number(a.choice);
    const c = state.clearings[cid]!;
    markStartingClearing(state, p, cid);
    c.buildings.push({ id: 'eyrie_start_roost', owner: 'eyrie', type: 'roost' });
    p.roostsBuilt = 1;
    placeWarriors(state, p, cid, 6);
    // 7.3.3 Choose a leader.
    const leaders = Object.keys(EYRIE_LEADERS) as EyrieLeaderId[];
    askSetup(state, p, {
      step: 'leader',
      kind: 'setupLeader',
      text: 'Choose your Eyrie leader (7.3.3).',
      options: leaders.map((l) => ({ key: l, label: `${EYRIE_LEADERS[l].name}: ${EYRIE_LEADERS[l].description}` })),
      defaultChoice: p.eyrieLeader ?? 'commander',
    });
    return;
  }
  if (a.step === 'leader') {
    const leader = a.choice as EyrieLeaderId;
    p.eyrieLeader = leader;
    p.availableLeaders = (Object.keys(EYRIE_LEADERS) as EyrieLeaderId[]).filter((l) => l !== leader);
    // 7.3.4 Tuck the two Loyal Viziers into the columns listed on the leader.
    const [col1, col2] = EYRIE_LEADERS[leader].viziers;
    p.decree[col1].push('vizier_1');
    p.decree[col2].push('vizier_2');
  }
}

// ---------------------------------------------------------------------------
// 8.3 Woodland Alliance

function allianceSetup(state: GameState, p: PlayerState): void {
  // 8.3.4 Draw 3 cards and place them face down on the Supporters stack.
  for (let i = 0; i < 3; i++) {
    const cid = state.deck.shift();
    if (cid) p.supporters.push(cid);
  }
}

// ---------------------------------------------------------------------------
// 9.3 Vagabond

function vagabondSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  const other = state.players[p.faction === 'vagabond' ? 'vagabond2' : 'vagabond'];
  if (!a) {
    // 9.3.1 Choose a character (Advanced Setup: the character dealt with the setup card, A.8.2.III).
    const forced = setupScratch(state, p.faction).character as VagabondCharacterId | undefined;
    const taken = other?.setupDone ? other.vagabondCharacter : null;
    const chars = forced ? [forced] : (Object.keys(VAGABOND_CHARACTERS) as VagabondCharacterId[]).filter((c) => c !== taken);
    askSetup(state, p, {
      step: 'character',
      kind: 'setupCharacter',
      text: 'Choose your Vagabond character (9.3.1).',
      options: chars.map((c) => ({
        key: c,
        label: `${VAGABOND_CHARACTERS[c].name} (${VAGABOND_CHARACTERS[c].startingItems.join(', ')}) — ${VAGABOND_CHARACTERS[c].specialName}`,
      })),
      defaultChoice: p.vagabondCharacter && chars.includes(p.vagabondCharacter) ? p.vagabondCharacter : undefined,
    });
    return;
  }
  if (a.step === 'character') {
    const ch = a.choice as VagabondCharacterId;
    p.vagabondCharacter = ch;
    // 9.3.5 Take the "S" items listed on the character card.
    p.vagabondItems = VAGABOND_CHARACTERS[ch].startingItems.map((type, idx) => ({
      id: `${p.faction}_start_${type}_${idx}`,
      type,
      exhausted: false,
      damaged: false,
      origin: 'S' as const,
    }));
    // 9.3.2 Place the pawn in any forest.
    const forestIds = Object.keys(state.forests);
    const takenForest = other?.setupDone ? other.vagabondClearingOrForest : null;
    const def = forestIds.find((f) => f !== takenForest && (p.faction === 'vagabond2' ? f !== forestIds[0] : true)) ?? forestIds[0];
    askSetup(state, p, {
      step: 'forest',
      kind: 'setupVagabondForest',
      text: 'Place your Vagabond pawn in any forest (9.3.2).',
      options: forestIds.map((f) => ({ key: f, label: `${f}: ${state.forests[f]!.name} (clearings ${state.forests[f]!.adjacentClearings.join(', ')})` })),
      defaultChoice: def,
    });
    return;
  }
  if (a.step === 'forest') p.vagabondClearingOrForest = a.choice;
}

// ---------------------------------------------------------------------------
// 10.3 Lizard Cult

function lizardSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    if (!askCorner(state, p, 'Place 4 warriors and a matching garden in a corner clearing (10.3.2).')) {
      throw new Error('No corner clearing is available for the Lizard Cult.');
    }
    return;
  }
  if (a.step === 'corner') {
    const cid = Number(a.choice);
    const c = state.clearings[cid]!;
    markStartingClearing(state, p, cid);
    const suit = getClearingBaseSuit(state, cid);
    c.buildings.push({ id: 'lizard_start_garden', owner: 'lizard', type: `garden_${suit}` });
    p.gardensBuilt[suit] = 1;
    placeWarriors(state, p, cid, 4);
    for (const adjId of getAdjacentClearings(state, cid)) {
      if (adjId >= 1 && canPlaceInClearing(state, 'lizard', adjId)) placeWarriors(state, p, adjId, 1);
    }
    // 10.3.3 Choose the Outcast.
    askSetup(state, p, {
      step: 'outcast',
      kind: 'setupOutcast',
      text: 'Place the outcast marker on any suit (10.3.3).',
      options: SUITS.map((s) => ({ key: s, label: `${cap(s)} Outcast` })),
      defaultChoice: 'fox',
    });
    return;
  }
  if (a.step === 'outcast') {
    p.outcastSuit = a.choice as BaseSuit;
    p.outcastHated = false;
  }
}

// ---------------------------------------------------------------------------
// 11.3 Riverfolk Company

const RIVERFOLK_PRICES = ['handCard', 'riverboats', 'mercenaries'] as const;
const PRICE_LABEL: Record<(typeof RIVERFOLK_PRICES)[number], string> = { handCard: 'Hand Card', riverboats: 'Riverboats', mercenaries: 'Mercenaries' };

function riverfolkSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  const sc = setupScratch(state, 'riverfolk');
  if (a?.step.startsWith('price:')) {
    // 11.3.5 Set a starting price on each Services track (one at a time).
    const svc = a.step.slice(6) as (typeof RIVERFOLK_PRICES)[number];
    p.serviceCosts[svc] = Number(a.choice) as 1 | 2 | 3 | 4;
    return askRiverfolkPrice(state, p, RIVERFOLK_PRICES.indexOf(svc) + 1);
  }
  if (a?.step.startsWith('warrior')) {
    placeWarriors(state, p, Number(a.choice), 1);
    sc.placed = Number(sc.placed ?? 0) + 1;
  }
  // 11.3.2 Place 4 warriors in any clearings touching the river (one at a time).
  const placed = Number(sc.placed ?? 0);
  if (placed < 4 && p.warriorsInSupply > 0) {
    const river = mapClearings(state)
      .filter((c) => c.isRiver && canPlaceInClearing(state, 'riverfolk', c.id))
      .map((c) => c.id);
    if (
      askSetup(state, p, {
        step: `warrior${placed + 1}`,
        kind: 'setupRiverfolk',
        text: `Place a warrior in a clearing touching the river (11.3.2, ${placed + 1} of 4).`,
        options: clearingOptions(state, river),
        defaultChoice: river.length ? String(river[placed % river.length]) : undefined,
      })
    ) {
      return;
    }
  }
  // 11.3.4 Gain starting funds: 3 warriors in Payments.
  for (let i = 0; i < 3 && p.warriorsInSupply > 0; i++) {
    p.payments.push('riverfolk');
    p.warriorsInSupply -= 1;
  }
  askRiverfolkPrice(state, p, 0);
}

function askRiverfolkPrice(state: GameState, p: PlayerState, idx: number): void {
  const svc = RIVERFOLK_PRICES[idx];
  if (!svc) return;
  askSetup(state, p, {
    step: `price:${svc}`,
    kind: 'setupPrices',
    text: `Set your starting ${PRICE_LABEL[svc]} price (11.3.5).`,
    options: [1, 2, 3, 4].map((v) => ({ key: String(v), label: `${PRICE_LABEL[svc]}: ${v} fund${v > 1 ? 's' : ''}` })),
    defaultChoice: String(p.serviceCosts[svc] ?? 2),
  });
}

// ---------------------------------------------------------------------------
// 12.3 Underground Duchy

function duchySetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    if (!askCorner(state, p, 'Surface: place 2 warriors and a tunnel in a corner clearing (12.3.3).')) {
      throw new Error('No corner clearing is available for the Duchy.');
    }
    return;
  }
  if (a.step === 'corner') {
    const cid = Number(a.choice);
    const c = state.clearings[cid]!;
    markStartingClearing(state, p, cid);
    c.tokens.push({ id: 'duchy_start_tunnel', owner: 'duchy', type: 'tunnel' });
    p.tunnelsInSupply -= 1;
    placeWarriors(state, p, cid, 2);
    // ...and 2 warriors in each clearing adjacent to it, except the Burrow.
    for (const adjId of getAdjacentClearings(state, cid)) {
      if (adjId >= 1 && canPlaceInClearing(state, 'duchy', adjId) && p.warriorsInSupply >= 2) placeWarriors(state, p, adjId, 2);
    }
  }
}

// ---------------------------------------------------------------------------
// 13.3 Corvid Conspiracy

function corvidSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  let idx = 0;
  if (a) {
    placeWarriors(state, p, Number(a.choice), 1);
    idx = SUITS.indexOf(a.step as BaseSuit) + 1;
  }
  // 13.3.2 Scatter: a warrior in any clearing of each suit.
  for (let i = idx; i < SUITS.length; i++) {
    const suit = SUITS[i]!;
    const ids = mapClearings(state)
      .filter((c) => getClearingSuits(state, c.id).includes(suit) && canPlaceInClearing(state, 'corvid', c.id))
      .map((c) => c.id);
    if (p.warriorsInSupply <= 0) return;
    if (
      askSetup(state, p, {
        step: suit,
        kind: 'setupCorvidScatter',
        text: `Scatter: place a warrior in a ${suit} clearing (13.3.2).`,
        options: clearingOptions(state, ids),
        defaultChoice: ids.length ? String(ids[0]) : undefined,
      })
    ) {
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// 14.3 Lord of the Hundreds

function hundredsSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    if (!askCorner(state, p, 'Garrison: place the warlord, 4 warriors and a stronghold in a corner clearing (14.3.2).')) {
      throw new Error('No corner clearing is available for the Hundreds.');
    }
    return;
  }
  if (a.step === 'corner') {
    const cid = Number(a.choice);
    const c = state.clearings[cid]!;
    markStartingClearing(state, p, cid);
    c.warlord = true;
    placeWarriors(state, p, cid, 4);
    c.buildings.push({ id: 'hundreds_start_stronghold', owner: 'hundreds', type: 'stronghold' });
    p.strongholdsBuilt = 1;
    // 14.3.4 Get Stubborn.
    p.mood = 'stubborn';
  }
}

// ---------------------------------------------------------------------------
// 15.3 Keepers in Iron

function keepersSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    // 15.3.1 Shuffle the 12 relics face down and place one randomly in each forest.
    const relicPool: RelicToken[] = [];
    const values: (1 | 2 | 3)[] = [1, 2, 3, 3];
    for (const rType of ['figure', 'tablet', 'jewelry'] as const) {
      values.forEach((val, idx) => relicPool.push({ id: `relic_${rType}_${idx}_${val}`, type: rType, value: val, faceUp: false }));
    }
    const [shuffled, next] = shuffleWithRng(relicPool, state.rngState);
    state.rngState = next;
    for (const f of Object.values(state.forests)) {
      const r = shuffled.shift();
      if (r) f.relics.push(r);
    }
    setupScratch(state, 'keepers').relics = shuffled;
    if (!askCorner(state, p, 'Place 4 warriors in a corner clearing (15.3.3).')) throw new Error('No corner clearing is available for the Keepers.');
    return;
  }
  if (a.step === 'corner') {
    const cid = Number(a.choice);
    markStartingClearing(state, p, cid);
    placeWarriors(state, p, cid, 4);
    // ...then 4 warriors in a clearing on the map edge adjacent to it.
    const enemy = state.setupMode === 'adset' ? enemyHomelands(state, 'keepers') : [];
    const adj = getAdjacentClearings(state, cid).filter((x) => x >= 1 && x !== cid && canPlaceInClearing(state, 'keepers', x));
    const edge = adj.filter((x) => state.clearings[x]?.isEdge && !enemy.includes(x));
    const ids = edge.length > 0 ? edge : adj;
    if (
      askSetup(state, p, {
        step: 'edge',
        kind: 'setupKeepersSecond',
        text: `Place 4 warriors in a map-edge clearing adjacent to ${clearingLabel(state, cid)} (15.3.3).`,
        options: clearingOptions(state, ids),
      })
    ) {
      return;
    }
    return keepersPlaceRemainingRelics(state);
  }
  if (a.step === 'edge') {
    const cid = Number(a.choice);
    markStartingClearing(state, p, cid, false);
    placeWarriors(state, p, cid, 4);
    keepersPlaceRemainingRelics(state);
  }
}

/** 15.3.4 Remaining relics, as evenly as possible, among forests not adjacent to clearings with Keepers warriors. */
function keepersPlaceRemainingRelics(state: GameState): void {
  const remaining = (setupScratch(state, 'keepers').relics as RelicToken[] | undefined) ?? [];
  const forests = Object.values(state.forests);
  const far = forests.filter((f) => !f.adjacentClearings.some((cid) => (state.clearings[cid]?.warriors.keepers ?? 0) > 0));
  const targets = far.length > 0 ? far : forests;
  let i = 0;
  for (const r of remaining) {
    targets[i % targets.length]!.relics.push(r);
    i += 1;
  }
  setupScratch(state, 'keepers').relics = [];
}

// ---------------------------------------------------------------------------
// 16.3 Lilypad Diaspora

function diasporaSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    const enemy = state.setupMode === 'adset' ? enemyHomelands(state, 'diaspora') : [];
    const river = mapClearings(state).filter((c) => c.isRiver && !enemy.includes(c.id) && canPlaceInClearing(state, 'diaspora', c.id));
    const ids = (river.length > 0 ? river : mapClearings(state).filter((c) => canPlaceInClearing(state, 'diaspora', c.id))).map((c) => c.id);
    askSetup(state, p, {
      step: 'clearing',
      kind: 'setupHomeland',
      text: 'Place 5 warriors and a Peaceful enclave in a clearing on the river (16.3.2).',
      options: clearingOptions(state, ids),
    });
    return;
  }
  if (a.step === 'clearing') {
    const cid = Number(a.choice);
    markStartingClearing(state, p, cid, false);
    placeWarriors(state, p, cid, 5);
    state.clearings[cid]!.tokens.push({ id: 'diaspora_start_enclave', owner: 'diaspora', type: 'enclave_peaceful' });
    p.enclavesInSupply -= 1;
    // 16.3.3 two players: remove the Frog Dominance card; 16.3.4 shuffle the Frog cards into the deck.
    const frogs = FROG_DECK_CARDS.filter((c) => !(state.factions.length <= 2 && c.kind === 'dominance')).map((c) => c.id);
    const [deck, next] = shuffleWithRng([...state.deck, ...frogs], state.rngState);
    state.deck = deck;
    state.rngState = next;
    addLog(state, 'diaspora', `Shuffled ${frogs.length} Frog cards into the shared deck (16.3.4).`);
  }
}

// ---------------------------------------------------------------------------
// 17.3 Twilight Council

function councilSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  if (!a) {
    if (!askCorner(state, p, 'Place 4 warriors in a corner clearing (17.3.2). This is your starting clearing.', { anyCorner: true })) {
      throw new Error('No corner clearing is available for the Council.');
    }
    return;
  }
  if (a.step === 'corner') {
    const cid = Number(a.choice);
    markStartingClearing(state, p, cid);
    placeWarriors(state, p, cid, 4);
    // ...and 2 warriors in a different clearing.
    const all = mapClearings(state).filter((c) => c.id !== cid && canPlaceInClearing(state, 'council', c.id));
    const def = all.find((c) => !c.isCorner) ?? all[0];
    askSetup(state, p, {
      step: 'second',
      kind: 'setupCouncilSecondary',
      text: 'Place 2 warriors in a different clearing (17.3.2).',
      options: clearingOptions(state, all.map((c) => c.id)),
      defaultChoice: def ? String(def.id) : undefined,
    });
    return;
  }
  if (a.step === 'second') placeWarriors(state, p, Number(a.choice), 2);
}

// ---------------------------------------------------------------------------
// 18.3 Knaves of the Deepwood

function knavesSetup(state: GameState, p: PlayerState, a?: SetupAnswer): void {
  const scratch = setupScratch(state, 'knaves');
  const picked = (scratch.picked as KnaveCaptainId[] | undefined) ?? [];
  if (a?.step.startsWith('captain')) {
    picked.push(a.choice as KnaveCaptainId);
    scratch.picked = picked;
  } else if (a?.step.startsWith('forest')) {
    const capId = p.chosenCaptains[Number(a.step.slice(6)) - 1]!;
    const f = state.forests[a.choice]!;
    f.captains.push(capId);
    if (p.warriorsInSupply > 0) {
      f.skunks += 1;
      p.warriorsInSupply -= 1;
    }
  }
  // 18.3.2 Choose 3 Captain cards (Advanced Setup: 3 of the 4 dealt, A.8.2.IV).
  if (!a || a.step.startsWith('captain')) {
    if (picked.length < 3) {
      const dealt = scratch.captains as KnaveCaptainId[] | undefined;
      const pool = (dealt ?? (Object.keys(KNAVE_CAPTAINS) as KnaveCaptainId[])).filter((c) => !picked.includes(c));
      const preferred = p.chosenCaptains.find((c) => pool.includes(c) && !picked.includes(c));
      askSetup(state, p, {
        step: `captain${picked.length + 1}`,
        kind: 'setupCaptains',
        text: `Choose a Captain card (18.3.2, ${picked.length + 1} of 3).`,
        options: pool.map((c) => ({ key: c, label: `${KNAVE_CAPTAINS[c].name} (${KNAVE_CAPTAINS[c].startingItems.join(', ')}): ${KNAVE_CAPTAINS[c].abilityText}` })),
        defaultChoice: preferred,
      });
      return;
    }
    p.chosenCaptains = [...picked];
    // 18.3.4 Place the 6 items shown on the chosen Captain cards face up in the Stash.
    p.stashItems = picked.flatMap((capId, cIdx) =>
      KNAVE_CAPTAINS[capId].startingItems.map((type, iIdx) => ({ id: `knave_start_${cIdx}_${iIdx}_${type}`, type, faceUp: true })),
    );
  }
  // 18.3.3 Place 1 Captain warrior and 1 Skunk each in three different forests.
  const placedCount = Object.values(state.forests).reduce((n, f) => n + f.captains.filter((c) => p.chosenCaptains.includes(c)).length, 0);
  if (placedCount >= p.chosenCaptains.length) return;
  const capId = p.chosenCaptains[placedCount]!;
  const free = Object.values(state.forests).filter((f) => f.captains.length === 0);
  askSetup(state, p, {
    step: `forest${placedCount + 1}`,
    kind: 'setupKnavesForests',
    text: `Place Captain ${KNAVE_CAPTAINS[capId].name} and a Skunk in a forest (18.3.3).`,
    options: free.map((f) => ({ key: f.id, label: `${f.id}: ${f.name} (clearings ${f.adjacentClearings.join(', ')})` })),
    defaultChoice: free[0]?.id,
  });
}
