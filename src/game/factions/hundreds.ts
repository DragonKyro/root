// Lord of the Hundreds: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  HUNDREDS_MOODS,
  HUNDREDS_OPPRESS_VP,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import { rollMobDie } from '../rng';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  discardCard,
  drawCards,
  gainItemForFaction,
  getAdjacentClearings,
  getClearingRuler,
  getHundredsCommand,
  getHundredsProwess,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  openBuildingSlots,
  removeBuildingFromClearing,
  removeTokenFromClearing,
  scoreVp,
} from '../rules';
import type {
  Action,
  CardSuit,
  ClearingState,
  GameState,
  ItemType,
  MoodId,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  moveWarriors,
} from '../engine';
import type { FactionModule, MoveAction, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

type DaylightStep = 'craft' | 'command' | 'advance';

/** Moods the Hundreds may switch to: a different mood that shows no item in the Hoard (14.4.4). */
export function validHundredsMoods(p: PlayerState): MoodId[] {
  return (Object.keys(HUNDREDS_MOODS) as MoodId[]).filter((m) => {
    if (m === p.mood) return false;
    const blocked = HUNDREDS_MOODS[m].blockedByItem;
    return !blocked || (!p.hoardCommand.includes(blocked) && !p.hoardProwess.includes(blocked));
  });
}

/** 14.5 Craft -> Command -> Advance; Grandiose (14.7.2) swaps Command and Advance. */
function daylightOrder(p: PlayerState): DaylightStep[] {
  return p.mood === 'grandiose' ? ['craft', 'advance', 'command'] : ['craft', 'command', 'advance'];
}

function enterDaylightStep(state: GameState, p: PlayerState, step: DaylightStep): void {
  if (state.turnPhase !== 'daylight') throw new Error('Command the Hundreds and Advance the Warlord happen in Daylight (14.5).');
  const order = daylightOrder(p);
  if (order.indexOf(step) < order.indexOf(p.hundredsDaylightStep ?? 'craft')) {
    throw new Error(
      p.mood === 'grandiose'
        ? 'Grandiose: Command the Hundreds comes after Advance the Warlord, so you can no longer Advance (14.7.2).'
        : 'Advance the Warlord comes after Command the Hundreds, so you can no longer Command (14.5).',
    );
  }
  p.hundredsDaylightStep = step;
}

/** Validate step order and pay one Command action (Move, Battle, Build). */
function useCommand(state: GameState, p: PlayerState): void {
  enterDaylightStep(state, p, 'command');
  if (p.commandRemaining <= 0) throw new Error('No Command actions remaining (14.5.2).');
  p.commandRemaining -= 1;
  p.relentlessBonusStep = false;
}

function warlordClearing(state: GameState): ClearingState | undefined {
  return Object.values(state.clearings).find((c) => c.warlord);
}

function hasMob(c: ClearingState): boolean {
  return c.tokens.some((t) => t.type === 'mob');
}

/** Clearings a mob can spread to for `suit`: no mob, matching, adjacent to a mob clearing (14.4.1 / 14.7.3). */
export function mobSpreadTargets(state: GameState, suit: CardSuit): number[] {
  const mobIds = Object.values(state.clearings).filter(hasMob).map((c) => c.id);
  return Object.values(state.clearings)
    .filter(
      (cl) =>
        !hasMob(cl) &&
        cardMatchesClearing(state, suit, cl.id, false) &&
        canPlaceInClearing(state, 'hundreds', cl.id) &&
        mobIds.some((mId) => getAdjacentClearings(state, mId).includes(cl.id)),
    )
    .map((cl) => cl.id);
}

/** AI default: the target with the most enemy buildings/tokens (most to raze next turn). */
function bestMobTarget(state: GameState, ids: number[]): number {
  const value = (id: number) => {
    const c = state.clearings[id]!;
    return (
      c.buildings.filter((b) => b.owner !== 'hundreds').length +
      c.tokens.filter((t) => t.owner !== 'hundreds').length +
      (c.ruinItems.length > 0 ? 1 : 0)
    );
  };
  return [...ids].sort((a, b) => value(b) - value(a) || a - b)[0]!;
}

function placeMob(state: GameState, p: PlayerState, clearingId: number, why: string): void {
  const c = state.clearings[clearingId]!;
  if (p.mobsInSupply <= 0) return;
  c.tokens.push({ id: `mob_${c.id}_${state.log.length}_${p.mobsInSupply}`, owner: 'hundreds', type: 'mob' });
  p.mobsInSupply -= 1;
  addLog(state, 'hundreds', `${why}: placed a mob in clearing ${c.id}.`);
}

/** Roll the mob die and place a mob (choice if several targets). Returns true if paused for a prompt. */
function rollAndSpreadMob(state: GameState, p: PlayerState, context: 'raze' | 'jubilant', jubilantRemaining = 0): boolean {
  if (p.mobsInSupply <= 0) return false;
  const { suit, rngState } = rollMobDie(state.rngState);
  state.rngState = rngState;
  const targets = mobSpreadTargets(state, suit);
  const why = context === 'raze' ? `Mob die rolled ${suit}` : `Jubilant: mob die rolled ${suit}`;
  if (targets.length === 0) {
    addLog(state, 'hundreds', `${why}: no clearing for the mob.`);
    return false;
  }
  if (targets.length > 1 && p.seatKind === 'human') {
    state.pendingPrompts.push({
      id: `mob_spread_${context}_${state.log.length}`,
      kind: 'hundredsMobSpread',
      faction: 'hundreds',
      module: 'hundreds',
      promptText: `${why}: choose the clearing for the new mob.`,
      options: targets.map((id) => ({ key: String(id), label: `Mob in clearing ${id}` })),
      defaultChoice: String(bestMobTarget(state, targets)),
      data: { context, jubilantRemaining },
    });
    return true;
  }
  placeMob(state, p, targets.length === 1 ? targets[0]! : bestMobTarget(state, targets), why);
  return false;
}

/** 14.7.3 Jubilant: offer up to `remaining` more rolls (humans choose; AI always rolls). */
function offerJubilant(state: GameState, p: PlayerState, remaining: number): void {
  while (remaining > 0 && p.mobsInSupply > 0 && state.phase !== 'gameOver') {
    if (p.seatKind === 'human') {
      state.pendingPrompts.push({
        id: `jubilant_${state.log.length}_${remaining}`,
        kind: 'hundredsJubilant',
        faction: 'hundreds',
        module: 'hundreds',
        promptText: `Jubilant: roll the mob die to spread a mob? (${remaining} roll(s) left)`,
        options: [
          { key: 'roll', label: 'Roll the mob die' },
          { key: 'stop', label: 'Stop' },
        ],
        defaultChoice: 'roll',
        data: { remaining },
      });
      return;
    }
    if (rollAndSpreadMob(state, p, 'jubilant', remaining - 1)) return;
    remaining -= 1;
  }
}

/** 14.4.1 Raze removals in one mob clearing (enemy buildings and tokens; not at Governing assemblies). */
function razeRemovals(state: GameState, clearingId: number): void {
  const c = state.clearings[clearingId]!;
  if (isGovernorBlocking(state, 'hundreds', clearingId)) {
    addLog(state, 'hundreds', `Raze: Governors protect clearing ${clearingId} (17.2.3).`);
    return;
  }
  for (let i = c.buildings.length - 1; i >= 0; i--) {
    const b = c.buildings[i];
    if (b && b.owner !== 'hundreds' && areEnemies(state, 'hundreds', b.owner)) {
      removeBuildingFromClearing(state, clearingId, i, 'hundreds', false);
    }
  }
  for (let i = c.tokens.length - 1; i >= 0; i--) {
    const t = c.tokens[i];
    if (t && t.owner !== 'hundreds' && t.type !== 'mob' && areEnemies(state, 'hundreds', t.owner)) {
      removeTokenFromClearing(state, clearingId, i, 'hundreds', { inBattle: false });
    }
  }
}

function takeRuinItem(state: GameState, clearingId: number, item: ItemType): void {
  const c = state.clearings[clearingId]!;
  const idx = c.ruinItems.indexOf(item);
  if (idx < 0) return;
  c.ruinItems.splice(idx, 1);
  addLog(state, 'hundreds', `Raze: took ${item} from the ruin in clearing ${clearingId}${c.ruinItems.length === 0 ? ' (ruin removed)' : ''}.`);
  gainItemForFaction(state, 'hundreds', item, 0);
}

/** Items the Hundreds may take from a ruin. 9.7.3: with two "R" sets (two Vagabonds) they cannot take
 * an "R" item type they already hold (the Hoard does not track which items came from ruins). */
function legalRuinItems(state: GameState, p: PlayerState, clearingId: number): ItemType[] {
  const c = state.clearings[clearingId]!;
  // 17.2.3 Governors: items are pieces (G.19), so they cannot be taken at a Governing assembly.
  if (isGovernorBlocking(state, 'hundreds', clearingId)) return [];
  const twoRSets = Boolean(state.players.vagabond2);
  const held = new Set<ItemType>([...p.hoardCommand, ...p.hoardProwess]);
  return [...new Set(c.ruinItems)].filter((it) => !twoRSets || !held.has(it));
}

type BirdsongProgress =
  | { stage: 'raze'; mobs: number[] }
  | { stage: 'spread' | 'recruit' | 'anoint' | 'mood' };

/** Runs the Birdsong steps in order (14.4), pausing for the Hundreds' choices. */
function continueBirdsong(state: GameState, p: PlayerState, progress: BirdsongProgress): void {
  let stage = progress.stage;
  if (progress.stage === 'raze') {
    const mobs = progress.mobs;
    for (let i = 0; i < mobs.length; i++) {
      const cid = mobs[i]!;
      razeRemovals(state, cid);
      if (state.phase === 'gameOver') return;
      const legal = legalRuinItems(state, p, cid);
      if (legal.length > 1 && p.seatKind === 'human') {
        state.pendingPrompts.push({
          id: `raze_item_${cid}_${state.log.length}`,
          kind: 'hundredsRazeItem',
          faction: 'hundreds',
          module: 'hundreds',
          clearingId: cid,
          promptText: `Raze: take one item from the ruin in clearing ${cid} (9.7.3).`,
          options: legal.map((it) => ({ key: it, label: `Take ${it}` })),
          data: { clearingId: cid, mobs: mobs.slice(i + 1) },
        });
        return;
      }
      if (legal.length > 0) takeRuinItem(state, cid, legal[0]!);
      else if (state.clearings[cid]!.ruinItems.length > 0) addLog(state, 'hundreds', `Raze: cannot take an item from the ruin in clearing ${cid} (9.7.3).`);
    }
    stage = 'spread';
  }
  if (stage === 'spread') {
    // After resolving all mobs, roll the mob die once (mandatory) and spread a mob
    if (Object.values(state.clearings).some(hasMob) && rollAndSpreadMob(state, p, 'raze')) return;
    stage = 'recruit';
  }
  if (stage === 'recruit') {
    // 14.4.2 Recruit: Prowess warriors at the warlord, then one per stronghold
    const prowess = getHundredsProwess(p);
    const warlordC = warlordClearing(state);
    if (warlordC && p.warriorsInSupply > 0 && canPlaceInClearing(state, 'hundreds', warlordC.id)) {
      const w = Math.min(prowess, p.warriorsInSupply);
      warlordC.warriors.hundreds = (warlordC.warriors.hundreds ?? 0) + w;
      p.warriorsInSupply -= w;
    }
    for (const c of Object.values(state.clearings)) {
      const shCount = c.buildings.filter((b) => b.owner === 'hundreds' && b.type === 'stronghold').length;
      if (shCount > 0 && p.warriorsInSupply > 0 && canPlaceInClearing(state, 'hundreds', c.id)) {
        const w = Math.min(shCount, p.warriorsInSupply);
        c.warriors.hundreds = (c.warriors.hundreds ?? 0) + w;
        p.warriorsInSupply -= w;
      }
    }
    stage = 'anoint';
  }
  if (stage === 'anoint') {
    // 14.4.3 Anoint: replace a Hundreds warrior with the warlord, else place it in any clearing
    if (!warlordClearing(state)) {
      const withWarrior = Object.values(state.clearings)
        .filter((c) => (c.warriors.hundreds ?? 0) > 0 && canPlaceInClearing(state, 'hundreds', c.id))
        .sort((a, b) => (b.warriors.hundreds ?? 0) - (a.warriors.hundreds ?? 0));
      const replace = withWarrior.length > 0;
      const candidates = replace
        ? withWarrior
        : Object.values(state.clearings).filter((c) => canPlaceInClearing(state, 'hundreds', c.id));
      if (candidates.length > 1 && p.seatKind === 'human') {
        state.pendingPrompts.push({
          id: `anoint_${state.log.length}`,
          kind: 'hundredsAnoint',
          faction: 'hundreds',
          module: 'hundreds',
          promptText: replace
            ? 'Anoint: choose a Hundreds warrior to replace with the warlord (14.4.3).'
            : 'Anoint: choose a clearing to place the warlord (14.4.3).',
          options: candidates.map((c) => ({
            key: String(c.id),
            label: replace ? `Clearing ${c.id} (${c.warriors.hundreds} warriors)` : `Clearing ${c.id}`,
          })),
          data: { replace },
        });
        return;
      }
      if (candidates[0]) anoint(state, p, candidates[0].id, replace);
    }
    stage = 'mood';
  }
  // 14.4.4 Choose Mood: the player's action. A Lavish warlord with no other legal mood remains Lavish.
  if (validHundredsMoods(p).length === 0) {
    p.moodChosenThisTurn = true;
    addLog(state, 'hundreds', 'No other mood can be chosen: the warlord remains Lavish (14.4.4).');
    endOfBirdsong(state, p);
  }
}

function anoint(state: GameState, p: PlayerState, clearingId: number, replace: boolean): void {
  const c = state.clearings[clearingId]!;
  if (replace) {
    c.warriors.hundreds = (c.warriors.hundreds ?? 1) - 1;
    p.warriorsInSupply += 1;
  }
  c.warlord = true;
  addLog(state, 'hundreds', replace ? `Anoint: replaced a warrior in clearing ${c.id} with the warlord.` : `Anoint: placed the warlord in clearing ${c.id}.`);
}

/** After the mood is set: open the Lavish window (14.7.4) or move on to Daylight. */
function endOfBirdsong(state: GameState, p: PlayerState): void {
  if (p.mood === 'lavish' && !p.lavishUsedThisTurn && p.hoardCommand.length + p.hoardProwess.length > 0) {
    addLog(state, 'hundreds', 'Lavish: you may remove Hoard items for 2 warriors each before ending Birdsong.');
    return;
  }
  advancePhaseUnlessOptional(state, 'daylight');
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === LORD OF THE HUNDREDS ===
    case 'hundredsChooseMood': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'birdsong') {
        throw new Error('Hundreds choose Mood in Birdsong.');
      }
      if (p.moodChosenThisTurn) throw new Error('You already chose a mood this Birdsong (14.4.4).');
      if (action.mood === p.mood) throw new Error('Choose a different mood than your current one (14.4.4).');
      const moodDef = HUNDREDS_MOODS[action.mood];
      if (!moodDef) throw new Error('Unknown mood.');
      if (
        moodDef.blockedByItem &&
        (p.hoardCommand.includes(moodDef.blockedByItem) || p.hoardProwess.includes(moodDef.blockedByItem))
      ) {
        throw new Error(`Cannot choose ${moodDef.name} because ${moodDef.blockedByItem} is in your Hoard (14.4.4).`);
      }
      p.mood = action.mood;
      p.moodChosenThisTurn = true;
      addLog(state, 'hundreds', `Warlord Mood is now ${moodDef.name}: ${moodDef.text}`);
      endOfBirdsong(state, p);
      break;
    }

    case 'hundredsLavish': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'birdsong') {
        throw new Error('Lavish happens at the end of Birdsong (14.7.4).');
      }
      if (p.mood !== 'lavish') throw new Error('Can only use Lavish when Mood is Lavish.');
      if (!p.moodChosenThisTurn) throw new Error('Choose your mood first: Lavish is at the end of Birdsong (14.7.4).');
      if (p.lavishUsedThisTurn) throw new Error('Lavish can be used once per turn (14.7.4).');
      const command = [...p.hoardCommand];
      const prowess = [...p.hoardProwess];
      for (const item of action.itemTypes) {
        const cIdx = command.indexOf(item);
        const pIdx = prowess.indexOf(item);
        if (cIdx >= 0) command.splice(cIdx, 1);
        else if (pIdx >= 0) prowess.splice(pIdx, 1);
        else throw new Error(`No ${item} left in your Hoard to remove.`);
      }
      // Removed permanently; the remaining items shift left (arrays stay packed).
      p.hoardCommand = command;
      p.hoardProwess = prowess;
      p.lavishUsedThisTurn = true;
      const warlordC = warlordClearing(state);
      let placed = 0;
      if (warlordC && canPlaceInClearing(state, 'hundreds', warlordC.id)) {
        placed = Math.min(2 * action.itemTypes.length, p.warriorsInSupply);
        warlordC.warriors.hundreds = (warlordC.warriors.hundreds ?? 0) + placed;
        p.warriorsInSupply -= placed;
      }
      addLog(state, 'hundreds', `Lavish: removed ${action.itemTypes.length} item(s) from the Hoard and placed ${placed} warrior(s) at the warlord.`);
      advancePhaseUnlessOptional(state, 'daylight');
      break;
    }

    case 'hundredsBuild': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'daylight') {
        throw new Error('Hundreds build Strongholds in Daylight.');
      }
      if (p.strongholdsBuilt >= 6) throw new Error('All 6 Strongholds are built.');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        getClearingRuler(state, c.id) !== 'hundreds' ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        openBuildingSlots(c, state) <= 0 ||
        !canPlaceInClearing(state, 'hundreds', c.id)
      ) {
        throw new Error('Cannot build a Stronghold in that clearing.');
      }
      useCommand(state, p);
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.buildings.push({
        id: `stronghold_${c.id}_${state.log.length}`,
        owner: 'hundreds',
        type: 'stronghold',
      });
      p.strongholdsBuilt += 1;
      addLog(state, 'hundreds', `Built a Stronghold in clearing ${c.id}.`);
      break;
    }

    case 'hundredsAdvance': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'daylight') {
        throw new Error('Advance the Warlord happens in Daylight.');
      }
      let warlordC = warlordClearing(state);
      if (!warlordC) throw new Error('The Warlord is not on the map.');
      const wantsMove = action.toClearingId !== undefined && action.toClearingId !== warlordC.id;
      const wantsBattle = Boolean(action.defender);
      if (!wantsMove && !wantsBattle) throw new Error('Advance the Warlord: move the warlord and/or battle in its clearing (14.5.3).');
      const bonus = Boolean(action.relentless);
      if (bonus) {
        // 14.7.5 Relentless: then EITHER move the warlord OR battle in its clearing
        if (!p.relentlessBonusStep) throw new Error('Relentless: only right after an Advance that both moved and battled (14.7.5).');
        if (wantsMove && wantsBattle) throw new Error('Relentless: either move or battle, not both (14.7.5).');
        p.relentlessBonusStep = false;
      } else {
        enterDaylightStep(state, p, 'advance');
        if (p.advanceRemaining <= 0) throw new Error('No Advance the Warlord actions remaining.');
        p.advanceRemaining -= 1;
        p.relentlessBonusStep = false;
      }

      if (wantsMove) {
        const toId = action.toClearingId!;
        if (!state.clearings[toId] || !canMoveBetween(state, 'hundreds', warlordC.id, toId, { useFerry: action.useFerry })) {
          throw new Error('Warlord cannot move to that clearing.');
        }
        const avail = warlordC.warriors.hundreds ?? 0;
        const n = action.moveCount ?? 0;
        if (!Number.isInteger(n) || n < 0 || n > avail) throw new Error(`Move 0-${avail} Hundreds warriors with the warlord.`);
        moveWarriors(state, 'hundreds', warlordC.id, toId, n, {
          useFerry: action.useFerry,
          moveWarlord: true,
          reason: bonus ? 'Relentless' : 'Advance the Warlord',
        });
        warlordC = state.clearings[toId]!;
      }

      if (wantsBattle) {
        if (!canInitiateBattle(state, 'hundreds', action.defender!, warlordC.id)) {
          throw new Error("Cannot battle that faction in the warlord's clearing.");
        }
        startBattle(state, warlordC.id, 'hundreds', action.defender!, { loot: action.loot });
      }

      if (!bonus && p.mood === 'relentless' && wantsMove && wantsBattle && state.phase !== 'gameOver') {
        p.relentlessBonusStep = true;
        addLog(state, 'hundreds', 'Relentless: may now move the warlord or battle in its clearing once more.');
      }
      break;
    }

    case 'hundredsIncite': {
      if (action.faction !== 'hundreds' || state.turnPhase !== 'evening') {
        throw new Error('Hundreds Incite mobs in Evening.');
      }
      if (p.mobsInSupply <= 0) throw new Error('No mob tokens left in supply.');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        hasMob(c) ||
        countFactionWarriorsInClearing(c, 'hundreds') <= 0 ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        !canPlaceInClearing(state, 'hundreds', c.id)
      ) {
        throw new Error('Cannot Incite a mob in that clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      placeMob(state, p, c.id, 'Incite');

      // 14.7.3 Jubilant: Incite in the warlord's clearing -> may roll the mob die up to four times
      if (p.mood === 'jubilant' && c.warlord) offerJubilant(state, p, 4);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 14.3 Faction Setup: Garrison corner, Stubborn (choice via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(state: GameState, p: PlayerState): void {
  p.moodChosenThisTurn = false;
  p.lavishUsedThisTurn = false;
  p.relentlessBonusStep = false;
  p.hundredsDaylightStep = undefined;
  // 14.4.1 Raze, then mob spread, 14.4.2 Recruit, 14.4.3 Anoint; 14.4.4 Choose Mood is the player's action
  const mobs = Object.values(state.clearings).filter(hasMob).map((c) => c.id);
  continueBirdsong(state, p, { stage: 'raze', mobs });
}

function daylight(_state: GameState, p: PlayerState): void {
  p.hundredsDaylightStep = 'craft';
  p.relentlessBonusStep = false;
  p.commandRemaining = getHundredsCommand(p);
  p.advanceRemaining = getHundredsProwess(p);
}

/** H.3.2: hireling pieces the Hundreds do not control are enemy pieces. */
function enemyHirelingPieces(state: GameState, c: ClearingState): number {
  let n = 0;
  for (const [hid, cnt] of Object.entries(c.hirelingWarriors)) {
    if (!cnt) continue;
    const h = state.hirelings.find((x) => x.id === hid);
    if (h?.controller !== 'hundreds') n += cnt;
  }
  return n;
}

function enemyPiecesIn(state: GameState, c: ClearingState): number {
  return (
    state.factions
      .filter((f) => f !== 'hundreds' && areEnemies(state, 'hundreds', f))
      .reduce((acc, f) => acc + countFactionPiecesInClearing(state, c.id, f), 0) + enemyHirelingPieces(state, c)
  );
}

function endEvening(state: GameState, p: PlayerState): void {
  // 14.6.2 Oppress: Clearings ruled with a Hundreds piece and no enemy pieces
  let oppressedCount = 0;
  for (const c of Object.values(state.clearings)) {
    if (
      getClearingRuler(state, c.id) === 'hundreds' &&
      hasFactionPieceInClearing(state, 'hundreds', c.id) &&
      enemyPiecesIn(state, c) === 0
    ) {
      oppressedCount += 1;
    }
  }
  const oppVp = HUNDREDS_OPPRESS_VP[Math.min(6, oppressedCount)] ?? 0;
  if (oppVp > 0) {
    scoreVp(state, 'hundreds', oppVp, `Oppress (${oppressedCount} clearing${oppressedCount > 1 ? 's' : ''})`);
  }
  if (state.phase === 'gameOver') return;
  // 14.6.3 Draw 1 + 14.7.6 Rowdy bonus
  let draws = 1;
  if (p.mood === 'rowdy') {
    const warlordC = warlordClearing(state);
    draws += warlordC && enemyPiecesIn(state, warlordC) >= 3 ? 2 : 1;
  }
  drawCards(state, 'hundreds', draws);
  checkHandLimitAndEndTurn(state, 'hundreds');
}

function payForMove(state: GameState, p: PlayerState, _action: MoveAction): 'standard' | 'handled' {
  useCommand(state, p);
  return 'standard';
}

function payForBattle(state: GameState, p: PlayerState, _action: BattleAction): void {
  useCommand(state, p);
}

function endBirdsong(_state: GameState, p: PlayerState): void {
  // 14.4.4 Choose Mood is mandatory (a Lavish warlord with no legal mood remains Lavish)
  if (!p.moodChosenThisTurn && validHundredsMoods(p).length > 0) {
    throw new Error('Choose a new mood before ending Birdsong (14.4.4).');
  }
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  switch (prompt.kind) {
    case 'hundredsHoardOverflow': {
      // 14.2.4.I: the point was scored when the item was gained; this only picks which item is removed.
      const item = (prompt.data as { item: ItemType }).item;
      if (choice === 'gained') {
        addLog(state, 'hundreds', `Hoard full: removed the gained ${item} permanently.`);
        return true;
      }
      const track = p.hoardCommand.includes(choice as ItemType) ? p.hoardCommand : p.hoardProwess;
      const idx = track.indexOf(choice as ItemType);
      if (idx < 0) return false;
      track.splice(idx, 1);
      track.push(item);
      addLog(state, 'hundreds', `Hoard full: removed a ${choice} permanently to keep the ${item}.`);
      return true;
    }
    case 'hundredsRazeItem': {
      const data = prompt.data as { clearingId: number; mobs: number[] };
      takeRuinItem(state, data.clearingId, choice as ItemType);
      continueBirdsong(state, p, { stage: 'raze', mobs: data.mobs });
      return true;
    }
    case 'hundredsMobSpread': {
      const data = prompt.data as { context: 'raze' | 'jubilant'; jubilantRemaining?: number };
      placeMob(state, p, Number(choice), data.context === 'raze' ? 'Mob spread' : 'Jubilant');
      if (data.context === 'raze') continueBirdsong(state, p, { stage: 'recruit' });
      else offerJubilant(state, p, data.jubilantRemaining ?? 0);
      return true;
    }
    case 'hundredsAnoint': {
      const data = prompt.data as { replace: boolean };
      anoint(state, p, Number(choice), data.replace);
      continueBirdsong(state, p, { stage: 'mood' });
      return true;
    }
    case 'hundredsJubilant': {
      const remaining = (prompt.data as { remaining: number }).remaining;
      if (choice === 'roll' && !rollAndSpreadMob(state, p, 'jubilant', remaining - 1)) {
        offerJubilant(state, p, remaining - 1);
      }
      return true;
    }
    default:
      return false;
  }
}

export const hundredsModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  daylight,
  endEvening,
  payForMove,
  payForBattle,
  endBirdsong,
  answerPrompt,
};
