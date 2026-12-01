// Setup sequence (Law 5.1 Standard Setup, Appendix A Advanced Setup, A.5 landmarks).
//
// createGame() builds the board and then hands over to `beginSetup`, which queues the setup
// tasks (landmarks, faction setups or the Advanced Setup draft, starting hands) and runs them.
// Every player choice the Law gives is a `SetupRequest` (askSetup): in interactive setup a human
// seat answers it through a prompt (state.phase === 'setup'); AI/bot seats — and every seat when
// setup is not interactive — take the request's default (= the former automatic choice).
// After the last task the game starts (finishSetup → Birdsong of the first player).
import { ALL_CARDS, FACTIONS, KNAVE_CAPTAINS, LANDMARK_DEFS, VAGABOND_CHARACTERS } from './cards';
import { createEmptyPlayer, performFactionSetup, startTurnPhase } from './engine';
import { landmarkSetupChoices, placeLandmark } from './landmarks';
import { MAP_SPECS } from './maps';
import { shuffleWithRng } from './rng';
import { addLog, canPlaceInClearing, getAdjacentClearings, getClearingSuits, recordTimeline } from './rules';
import type {
  ClearingState,
  CreateGameOptions,
  FactionId,
  GameState,
  KnaveCaptainId,
  LandmarkId,
  PendingPrompt,
  PlayerState,
  SetupRequest,
  SetupState,
  SetupTask,
  VagabondCharacterId,
} from './types';

/** Factions whose Law setup starts in a corner clearing (5: five or more need Advanced Setup). */
export const CORNER_SETUP_FACTIONS: readonly FactionId[] = ['marquise', 'eyrie', 'lizard', 'duchy', 'hundreds', 'keepers', 'council'];

/** Default Advanced Setup draft pool (A.8.1): everything except the second Vagabond and the Knaves (exclusive with the Vagabond). */
export const DEFAULT_ADSET_FACTIONS: readonly FactionId[] = [
  'marquise', 'eyrie', 'alliance', 'vagabond', 'lizard', 'riverfolk', 'duchy', 'corvid', 'hundreds', 'keepers', 'diaspora', 'council',
];

const isVagabond = (f: FactionId) => f === 'vagabond' || f === 'vagabond2';

// ---------------------------------------------------------------------------
// Validation (createGame)

/** Throws for setups the Law forbids. */
export function validateSetupOptions(options: CreateGameOptions): void {
  const seats = options.seats;
  if (seats.length < 2) throw new Error('Root needs at least two players.');
  const factions = seats.map((s) => s.faction);
  if (new Set(factions).size !== factions.length) throw new Error('Each seat must play a distinct faction.');
  const adset = (options.setupMode ?? 'standard') === 'adset';
  if (!adset) {
    // 18.2.1 Exclusive with Vagabond.
    if (factions.includes('knaves') && factions.some(isVagabond)) {
      throw new Error('The Knaves of the Deepwood cannot be played in the same game as the Vagabond (18.2.1).');
    }
    // 5: five or more factions that start in corner clearings need the Advanced Setup.
    const corner = factions.filter((f) => CORNER_SETUP_FACTIONS.includes(f));
    if (corner.length >= 5) {
      throw new Error(
        `${corner.length} factions start in corner clearings (${corner.map((f) => FACTIONS[f].shortName).join(', ')}): use the Advanced Setup (Law 5).`,
      );
    }
  } else {
    const pool = options.adsetFactions ?? DEFAULT_ADSET_FACTIONS;
    // A.8.1: the draft pool cannot include both the Vagabond and the Knaves.
    if (pool.includes('knaves') && pool.some(isVagabond)) {
      throw new Error('The Advanced Setup draft pool cannot include both the Vagabond and the Knaves of the Deepwood (A.8.1).');
    }
    const botFactions = seats.filter((s) => s.seatKind === 'bot').map((s) => s.faction);
    if (pool.includes('knaves') && botFactions.some(isVagabond)) {
      throw new Error('The Knaves of the Deepwood cannot be played with a Vagabot (18.2.1).');
    }
  }
}

// ---------------------------------------------------------------------------
// Small helpers used by the faction setups

export function setupState(state: GameState): SetupState {
  state.setup ??= { interactive: false, queue: [], current: null, awaiting: null, usedCorners: [], scratch: {}, chosen: [] };
  return state.setup;
}

/** Per-faction setup scratch data (JSON-serialisable). */
export function setupScratch(state: GameState, faction: FactionId): Record<string, unknown> {
  const s = setupState(state);
  s.scratch[faction] ??= {};
  return s.scratch[faction]!;
}

export function clearingLabel(state: GameState, cid: number): string {
  const c = state.clearings[cid];
  if (!c) return `Clearing ${cid}`;
  const suits = getClearingSuits(state, cid).map((s) => s[0]!.toUpperCase() + s.slice(1)).join('/');
  const tags = [c.isCorner ? 'corner' : '', c.isEdge && !c.isCorner ? 'edge' : '', c.isRiver ? 'river' : ''].filter(Boolean);
  return `Clearing ${cid} · ${suits}${tags.length ? ` (${tags.join(', ')})` : ''}`;
}

export function clearingOptions(state: GameState, ids: number[]): { key: string; label: string }[] {
  return ids.map((id) => ({ key: String(id), label: clearingLabel(state, id) }));
}

export function mapClearings(state: GameState): ClearingState[] {
  return Object.values(state.clearings)
    .filter((c) => c.id >= 1)
    .sort((a, b) => a.id - b.id);
}

/** Homeland clearings chosen by every other player (A.8.3.I). */
export function enemyHomelands(state: GameState, faction: FactionId): number[] {
  return state.factions.filter((f) => f !== faction).flatMap((f) => state.players[f]?.homelandClearings ?? []);
}

/** A.8.3.II: prefer homelands not adjacent to enemy homelands ("set up as far away as able"). */
function farFromEnemyHomelands(state: GameState, faction: FactionId, ids: number[]): number[] {
  const enemy = enemyHomelands(state, faction);
  if (enemy.length === 0) return ids;
  const far = ids.filter((id) => !getAdjacentClearings(state, id).some((a) => enemy.includes(a)));
  return far.length > 0 ? far : ids;
}

/**
 * Legal starting clearings for a faction that sets up in a corner (7.3.2, 10.3.2, 12.3.3, 14.3.2,
 * 15.3.3): a corner that is not another player's starting corner and, if possible, is diagonally
 * opposite a starting corner. `anyCorner` (Marquise 6.3.2, Council 17.3.2) drops the opposite rule.
 * In the Advanced Setup the corner becomes a homeland choice (A.8.3): not an enemy homeland, as far
 * from enemy homelands as able; if every corner is taken, any map-edge clearing.
 */
export function startingCornerChoices(state: GameState, faction: FactionId, opts: { anyCorner?: boolean } = {}): number[] {
  const used = setupState(state).usedCorners;
  const all = mapClearings(state).sort((a, b) => a.priority - b.priority);
  const corners = all.filter((c) => c.isCorner);
  const canStart = (id: number) => canPlaceInClearing(state, faction, id);
  if (state.setupMode === 'adset') {
    const enemy = enemyHomelands(state, faction);
    const ok = (c: ClearingState) => !enemy.includes(c.id) && !used.includes(c.id) && canStart(c.id);
    let pool = corners.filter(ok);
    if (pool.length === 0) pool = all.filter((c) => c.isEdge && ok(c));
    if (pool.length === 0) pool = all.filter(ok);
    return farFromEnemyHomelands(state, faction, pool.map((c) => c.id));
  }
  const free = corners.filter((c) => !used.includes(c.id) && canStart(c.id)).map((c) => c.id);
  if (opts.anyCorner) {
    return free.length > 0 ? free : corners.filter((c) => canStart(c.id)).map((c) => c.id);
  }
  const opposite = free.filter((id) => used.some((u) => state.clearings[u]?.oppositeCornerId === id));
  return opposite.length > 0 ? opposite : free;
}

/** Record a starting corner clearing (it becomes unavailable to later corner factions). */
export function markStartingClearing(state: GameState, p: PlayerState, cid: number, isCornerStart = true): void {
  const s = setupState(state);
  if (isCornerStart && !s.usedCorners.includes(cid)) s.usedCorners.push(cid);
  if (!p.homelandClearings.includes(cid)) p.homelandClearings.push(cid);
}

/**
 * Ask the faction's player a setup question. Returns false (and asks nothing) when there is no
 * legal answer. A single legal answer is applied without asking.
 */
export function askSetup(
  state: GameState,
  p: PlayerState,
  req: { step: string; kind: SetupRequest['kind']; text: string; options: { key: string; label: string }[]; defaultChoice?: string; clearingId?: number },
): boolean {
  if (req.options.length === 0) return false;
  const def = req.defaultChoice !== undefined && req.options.some((o) => o.key === req.defaultChoice) ? req.defaultChoice : req.options[0]!.key;
  setupState(state).awaiting = {
    faction: p.faction,
    step: req.step,
    kind: req.kind,
    text: req.text,
    options: req.options,
    defaultChoice: def,
    ...(req.clearingId !== undefined ? { clearingId: req.clearingId } : {}),
  };
  return true;
}

// ---------------------------------------------------------------------------
// Setup sequence

/** Build the setup queue for createGame and run it (finishing setup if nothing needs a human). */
export function beginSetup(state: GameState, options: CreateGameOptions): void {
  const s = setupState(state);
  s.interactive = Boolean(options.interactiveSetup);
  state.phase = 'setup';
  const n = state.factions.length;
  const bots = state.factions.filter((f) => state.players[f]!.seatKind === 'bot');
  const tasks: SetupTask[] = [];

  // A.5 Landmarks: deal 1-2 of the chosen landmark cards; the last (and second-to-last) player
  // in turn order sets each up.
  const dealt = dealLandmarks(state, options);
  const landmarkTasks: SetupTask[] = dealt.map((lm, i) => ({ kind: 'landmark', landmark: lm, faction: state.factions[(n - 1 - (i % n) + n) % n]! }));

  if (state.setupMode === 'adset') {
    // A.3: bots are set up by the Law of Rootbotics (standard bot setups), before the draft.
    for (const f of setupOrder(state, bots)) tasks.push({ kind: 'faction', faction: f });
    tasks.push(...landmarkTasks);
    // A.8.2 deal the faction setup cards, A.8.3 choose from the last player counterclockwise.
    dealAdsetPool(state, options);
    const drafters = [...state.factions].reverse().filter((f) => state.players[f]!.seatKind !== 'bot');
    for (const f of drafters) tasks.push({ kind: 'adsetChoose', faction: f });
  } else {
    tasks.push(...landmarkTasks);
    // 5.1.7 Set up factions in setup order (A, B, C ...).
    for (const f of setupOrder(state, state.factions)) tasks.push({ kind: 'faction', faction: f });
  }
  s.queue = tasks;
  runSetup(state);
}

/** Setup order (5.1.7) by faction letter; with two Vagabonds a random one takes the first Vagabond slot (9.7.1). */
function setupOrder(state: GameState, factions: FactionId[]): FactionId[] {
  const order = [...factions].sort((a, b) => FACTIONS[a].letter.localeCompare(FACTIONS[b].letter));
  const i1 = order.indexOf('vagabond');
  const i2 = order.indexOf('vagabond2');
  if (i1 >= 0 && i2 >= 0) {
    const [[first], next] = shuffleWithRng([0, 1], state.rngState);
    state.rngState = next;
    if (first === 1) {
      order[i1] = 'vagabond2';
      order[i2] = 'vagabond';
    }
  }
  return order;
}

/** A.5.1-A.5.2: shuffle the chosen landmark cards and deal the chosen number. */
function dealLandmarks(state: GameState, options: CreateGameOptions): LandmarkId[] {
  const onMap = new Set(Object.values(state.clearings).flatMap((c) => c.landmarks));
  // Suited landmarks already printed into the Marsh (5+ players) cannot be dealt again.
  const chosen = [...new Set(options.useLandmarks ?? [])].filter(
    (lm) => LANDMARK_DEFS[lm] && !(onMap.has(lm) && (lm === 'mousehold' || lm === 'foxburrow' || lm === 'rabbittown')),
  );
  if (chosen.length === 0) return [];
  const count = Math.min(chosen.length, options.landmarkCount ?? Math.min(2, chosen.length));
  const [shuffled, next] = shuffleWithRng(chosen, state.rngState);
  state.rngState = next;
  return shuffled.slice(0, count);
}

/** A.8.2 Deal the faction setup cards (one militant first, then one per drafting player). */
function dealAdsetPool(state: GameState, options: CreateGameOptions): void {
  const botFactions = state.factions.filter((f) => state.players[f]!.seatKind === 'bot');
  const drafters = state.factions.length - botFactions.length;
  // A.6.5 factions whose hireling is in play cannot be played (the Exile/Brigand removes both Vagabonds and the Knaves).
  const blocked = new Set<FactionId>();
  for (const h of state.hirelings) {
    if (!h.associatedFaction) continue;
    blocked.add(h.associatedFaction);
    if (h.associatedFaction === 'vagabond') ['vagabond', 'vagabond2', 'knaves'].forEach((f) => blocked.add(f as FactionId));
  }
  let candidates = [...new Set(options.adsetFactions ?? DEFAULT_ADSET_FACTIONS)].filter(
    (f) => FACTIONS[f] && !botFactions.includes(f) && !blocked.has(f),
  );
  // A Vagabot in play keeps the Knaves out (18.2.1); a second Vagabond needs the first.
  if (botFactions.some(isVagabond)) candidates = candidates.filter((f) => f !== 'knaves');
  if (candidates.includes('vagabond2') && !candidates.includes('vagabond') && !botFactions.includes('vagabond')) {
    candidates = candidates.filter((f) => f !== 'vagabond2');
  }
  // A.8.2.I two players: remove the insurgent setup cards.
  if (drafters + botFactions.length <= 2) candidates = candidates.filter((f) => FACTIONS[f].isMilitant);
  const militants = candidates.filter((f) => FACTIONS[f].isMilitant);
  if (militants.length === 0) throw new Error('The Advanced Setup draft pool needs at least one militant faction (A.8.2).');
  if (candidates.length < drafters) throw new Error(`The Advanced Setup draft pool has ${candidates.length} factions for ${drafters} players.`);
  let rng = state.rngState;
  const [shM, r1] = shuffleWithRng(militants, rng);
  rng = r1;
  const firstMilitant = shM[0]!;
  const [rest, r2] = shuffleWithRng(candidates.filter((f) => f !== firstMilitant), rng);
  rng = r2;
  const dealt = [firstMilitant, ...rest.slice(0, drafters)];
  const usedChars = new Set<VagabondCharacterId>(
    botFactions.filter(isVagabond).map((f) => state.players[f]!.vagabondCharacter).filter((c): c is VagabondCharacterId => Boolean(c)),
  );
  const [chars, r3] = shuffleWithRng(
    (Object.keys(VAGABOND_CHARACTERS) as VagabondCharacterId[]).filter((c) => !usedChars.has(c)),
    rng,
  );
  rng = r3;
  const [caps, r4] = shuffleWithRng(Object.keys(KNAVE_CAPTAINS) as KnaveCaptainId[], rng);
  rng = r4;
  state.rngState = rng;
  state.adsetPool = dealt.map((f, i) => ({
    faction: f,
    isMilitant: FACTIONS[f].isMilitant,
    // A.8.2.II lock the last dealt card if it is an insurgent.
    ...(i === dealt.length - 1 && !FACTIONS[f].isMilitant ? { locked: true } : {}),
    // A.8.2.III-IV characters / captains dealt with the Vagabond and Knaves cards.
    ...(isVagabond(f) ? { vagabondCharacter: chars.shift()! } : {}),
    ...(f === 'knaves' ? { knaveCaptains: caps.slice(0, 4) } : {}),
  }));
  addLog(
    state,
    state.factions[0]!,
    `Advanced Setup pool: ${state.adsetPool.map((c) => `${FACTIONS[c.faction].shortName}${c.locked ? ' (locked)' : ''}`).join(', ')}.`,
  );
}

/** Run setup tasks until a human must answer (interactive) or setup is complete. */
export function runSetup(state: GameState): void {
  const s = state.setup;
  if (!s) return;
  for (let guard = 0; guard < 5000; guard++) {
    if (s.awaiting) {
      const req = s.awaiting;
      const p = state.players[req.faction];
      if (s.interactive && p?.seatKind === 'human' && req.options.length > 1) {
        pushSetupPrompt(state, req);
        return;
      }
      s.awaiting = null;
      resumeTask(state, { step: req.step, choice: req.defaultChoice });
      continue;
    }
    if (s.current) {
      completeTask(state, s.current);
      s.current = null;
      continue;
    }
    const next = s.queue.shift();
    if (!next) {
      finishSetup(state);
      return;
    }
    s.current = next;
    startTask(state, next);
  }
  throw new Error('Setup did not finish (internal error).');
}

function pushSetupPrompt(state: GameState, req: SetupRequest): void {
  if (state.pendingPrompts.some((pr) => pr.data?.setupStep === req.step && pr.faction === req.faction)) return;
  const p = state.players[req.faction];
  state.pendingPrompts.push({
    id: `setup_${req.faction}_${req.step}_${state.log.length}_${state.pendingPrompts.length}`,
    kind: req.kind,
    faction: req.faction,
    promptText: state.setupMode === 'adset' && req.kind === 'adsetChooseFaction' ? `${p?.name ?? ''}: ${req.text}` : req.text,
    options: req.options,
    defaultChoice: req.defaultChoice,
    ...(req.clearingId !== undefined ? { clearingId: req.clearingId } : {}),
    data: { setupStep: req.step },
  });
}

/** True if a prompt belongs to the setup sequence (handled by answerSetupPrompt). */
export function isSetupPrompt(prompt: PendingPrompt): boolean {
  return typeof prompt.data?.setupStep === 'string';
}

/** handlePromptAnswer route for setup prompts. */
export function answerSetupPrompt(state: GameState, prompt: PendingPrompt, choice: string): void {
  const s = state.setup;
  const req = s?.awaiting;
  if (!s || !req || req.faction !== prompt.faction || req.step !== prompt.data?.setupStep) {
    throw new Error('That setup choice is no longer pending.');
  }
  if (!req.options.some((o) => o.key === choice)) throw new Error(`"${choice}" is not a legal setup choice.`);
  s.awaiting = null;
  resumeTask(state, { step: req.step, choice });
  runSetup(state);
}

function startTask(state: GameState, task: SetupTask): void {
  switch (task.kind) {
    case 'faction':
      performFactionSetup(state, task.faction);
      return;
    case 'landmark': {
      const p = state.players[task.faction]!;
      const { options, defaultChoice } = landmarkSetupChoices(state, task.landmark);
      if (
        !askSetup(state, p, {
          step: `landmark:${task.landmark}`,
          kind: 'setupLandmark',
          text: `Set up ${LANDMARK_DEFS[task.landmark].name} (A.5.3): choose its clearing.`,
          options: clearingOptions(state, options),
          defaultChoice: defaultChoice !== null ? String(defaultChoice) : undefined,
        })
      ) {
        addLog(state, task.faction, `${LANDMARK_DEFS[task.landmark].name} could not be set up (no legal clearing).`);
      }
      return;
    }
    case 'adsetChoose':
      askAdsetChoice(state, task.faction);
      return;
    case 'adsetKeep':
      askAdsetReturn(state, task);
      return;
  }
}

function resumeTask(state: GameState, answer: { step: string; choice: string }): void {
  const task = state.setup?.current;
  if (!task) return;
  switch (task.kind) {
    case 'faction':
      performFactionSetup(state, task.faction, answer);
      return;
    case 'landmark':
      placeLandmark(state, task.landmark, Number(answer.choice), task.faction);
      return;
    case 'adsetChoose':
      applyAdsetChoice(state, task.faction, answer.choice);
      return;
    case 'adsetKeep':
      applyAdsetReturn(state, task, answer.choice);
      return;
  }
}

function completeTask(state: GameState, task: SetupTask): void {
  if (task.kind === 'faction') {
    const p = state.players[task.faction];
    if (p) p.setupDone = true;
  }
  // After the last drafted faction is set up, A.10: every player chooses three of five cards to keep.
  const s = state.setup;
  if (
    s &&
    state.setupMode === 'adset' &&
    (task.kind === 'faction' || task.kind === 'adsetChoose') &&
    s.chosen.length > 0 &&
    !s.queue.some((t) => t.kind === 'adsetChoose' || t.kind === 'faction' || t.kind === 'adsetKeep')
  ) {
    for (const f of state.factions) {
      const p = state.players[f]!;
      if (p.seatKind !== 'bot' && p.hand.length > 3) s.queue.push({ kind: 'adsetKeep', faction: f, returned: 0 });
    }
  }
}

function finishSetup(state: GameState): void {
  if (state.setupMode === 'adset') {
    // A.10: shuffle the shared deck after the returned cards were put on it.
    const [deck, next] = shuffleWithRng(state.deck, state.rngState);
    state.deck = deck;
    state.rngState = next;
    fixVagabondRelationships(state);
    fixTwoVagabondRuins(state);
  }
  state.setup = null;
  state.phase = 'playing';
  state.activePlayerIndex = 0;
  state.turnNumber = 1;
  addLog(
    state,
    state.factions[0]!,
    `Game started on ${MAP_SPECS[state.mapId].name} (${state.deckId === 'exiles' ? 'Exiles & Partisans' : 'Standard'} deck). Turn order: ${state.factions.map((f) => FACTIONS[f].shortName).join(', ')}.`,
  );
  startTurnPhase(state, 'birdsong');
  recordTimeline(state);
}

/**
 * 9.7.1: with two Vagabonds each ruin holds two "R" items. createGame decided this from the seat
 * factions, which are only placeholders in the Advanced Setup, so reconcile it with the draft.
 */
function fixTwoVagabondRuins(state: GameState): void {
  const two = state.factions.includes('vagabond') && state.factions.includes('vagabond2');
  const ruins = Object.values(state.clearings).filter((c) => c.ruinItems.length > 0);
  if (two && ruins.every((c) => c.ruinItems.length === 1)) {
    const [items, next] = shuffleWithRng(['boot', 'bag', 'hammer', 'sword'] as const, state.rngState);
    state.rngState = next;
    ruins.forEach((c, i) => c.ruinItems.push(items[i % items.length]!));
  } else if (!two) {
    for (const c of ruins) c.ruinItems = c.ruinItems.slice(0, 1);
  }
}

/** 9.3.6: relationship markers for every non-Vagabond faction actually in play. */
function fixVagabondRelationships(state: GameState): void {
  for (const vb of state.factions.filter(isVagabond)) {
    const p = state.players[vb]!;
    const rel: PlayerState['relationships'] = {};
    for (const f of state.factions) if (!isVagabond(f)) rel[f] = p.relationships[f] ?? 0;
    p.relationships = rel;
  }
}

// ---------------------------------------------------------------------------
// Advanced Setup draft (A.8.3) and starting hands (A.10)

function adsetOptions(state: GameState): { key: string; label: string }[] {
  const s = setupState(state);
  const militantChosen = s.chosen.some((f) => FACTIONS[f].isMilitant);
  return state.adsetPool
    .filter((c) => !s.chosen.includes(c.faction) && (!c.locked || militantChosen))
    .map((c) => ({
      key: c.faction,
      label: `${FACTIONS[c.faction].name}${c.isMilitant ? ' (militant)' : ''}${c.vagabondCharacter ? ` — ${VAGABOND_CHARACTERS[c.vagabondCharacter].name}` : ''}${c.knaveCaptains ? ` — captains ${c.knaveCaptains.map((k) => KNAVE_CAPTAINS[k].name).join(', ')}` : ''}`,
    }));
}

function askAdsetChoice(state: GameState, faction: FactionId): void {
  const p = state.players[faction]!;
  const options = adsetOptions(state);
  if (options.length === 0) throw new Error('No faction setup card left to choose (A.8.3).');
  // AI default: keep the faction this seat was configured with when it is in the pool.
  const preferred = options.find((o) => o.key === faction)?.key;
  askSetup(state, p, {
    step: 'adsetFaction',
    kind: 'adsetChooseFaction',
    text: 'Choose a faction setup card from the pool and set it up (A.8.3).',
    options,
    defaultChoice: preferred,
  });
}

/**
 * A seat drafted faction `chosen`: re-key its player state (the seat index stays the same, so
 * online seat ownership follows the index). A seat that still holds `chosen` as its placeholder
 * swaps placeholders with this seat.
 */
function applyAdsetChoice(state: GameState, seatFaction: FactionId, chosenKey: string): void {
  const s = setupState(state);
  const chosen = chosenKey as FactionId;
  const card = state.adsetPool.find((c) => c.faction === chosen);
  if (!card) throw new Error('That faction setup card is not in the pool.');
  if (chosen !== seatFaction) {
    const from = state.players[seatFaction]!;
    const other = state.players[chosen];
    if (other) {
      // Another undrafted seat used `chosen` as its placeholder: give it ours.
      const j = state.factions.indexOf(chosen);
      state.players[seatFaction] = rebuildPlayer(state, other, seatFaction);
      state.factions[j] = seatFaction;
      s.queue = s.queue.map((t) => (t.kind === 'adsetChoose' && t.faction === chosen ? { ...t, faction: seatFaction } : t));
    } else {
      delete (state.players as Partial<Record<FactionId, PlayerState>>)[seatFaction];
    }
    const i = state.factions.indexOf(seatFaction);
    state.players[chosen] = rebuildPlayer(state, from, chosen);
    state.factions[i] = chosen;
  }
  s.chosen.push(chosen);
  const p = state.players[chosen]!;
  if (card.vagabondCharacter) setupScratch(state, chosen).character = card.vagabondCharacter;
  if (card.knaveCaptains) setupScratch(state, chosen).captains = card.knaveCaptains;
  addLog(state, chosen, `${p.name} chose ${FACTIONS[chosen].name} from the Advanced Setup pool.`);
  // A.8.3: set up immediately, before the next player chooses.
  s.queue.unshift({ kind: 'faction', faction: chosen });
}

function rebuildPlayer(state: GameState, from: PlayerState, faction: FactionId): PlayerState {
  // Seats named after their placeholder faction (AI seats, default human names) take the new faction's name.
  const genericName = from.seatKind !== 'human' || from.name === FACTIONS[from.faction].name || from.name === FACTIONS[from.faction].shortName;
  const np = createEmptyPlayer(
    {
      faction,
      name: genericName ? FACTIONS[faction].shortName : from.name,
      seatKind: from.seatKind,
      ...(from.botDifficulty ? { botDifficulty: from.botDifficulty } : {}),
    },
    from.seatIndex,
    state.factions.map((f) => (f === from.faction ? faction : f)),
  );
  np.hand = [...from.hand];
  return np;
}

function askAdsetReturn(state: GameState, task: Extract<SetupTask, { kind: 'adsetKeep' }>): void {
  const p = state.players[task.faction]!;
  if (p.hand.length <= 3) return;
  // AI default: return the weakest card (non-bird, non-dominance, last drawn first).
  const ranked = [...p.hand].sort((a, b) => cardKeepScore(a) - cardKeepScore(b));
  askSetup(state, p, {
    step: `adsetReturn${task.returned + 1}`,
    kind: 'adsetKeepCards',
    text: `Choose your starting hand (A.10): put a card back on the deck (${task.returned + 1} of ${p.hand.length - 3 + task.returned}).`,
    options: p.hand.map((cid) => ({ key: cid, label: `Return ${ALL_CARDS[cid]?.name ?? cid} (${ALL_CARDS[cid]?.suit ?? '?'})` })),
    defaultChoice: ranked[0],
  });
}

function cardKeepScore(cid: string): number {
  const c = ALL_CARDS[cid];
  if (!c) return 0;
  if (c.suit === 'bird') return 3;
  if (c.kind === 'ambush' || c.kind === 'dominance') return 2;
  return 1;
}

function applyAdsetReturn(state: GameState, task: Extract<SetupTask, { kind: 'adsetKeep' }>, cid: string): void {
  const p = state.players[task.faction]!;
  const idx = p.hand.indexOf(cid);
  if (idx < 0) throw new Error('That card is not in your hand.');
  p.hand.splice(idx, 1);
  state.deck.unshift(cid);
  task.returned += 1;
  if (p.hand.length > 3) askAdsetReturn(state, task);
}
