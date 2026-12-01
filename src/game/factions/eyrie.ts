// Eyrie Dynasties: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  EYRIE_LEADERS,
  EYRIE_ROOST_VP,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import {
  addLog,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  drawCards,
  getAdjacentClearings,
  getClearingRuler,
  getEyrieCurrentDecreeColumn,
  openBuildingSlots,
  scoreVp,
  triggerEyrieTurmoil,
  isFerryMove,
} from '../rules';
import type {
  Action,
  BattleContext,
  CardSuit,
  DecreeColumn,
  EyrieLeaderId,
  GameState,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  hasOptionalWindowActions,
  moveWarriors,
  startTurnPhase,
} from '../engine';
import type { FactionModule } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

export type ResolveDecreeAction = Extract<Action, { type: 'eyrieResolveDecree' }>;

export const DECREE_COLUMNS: DecreeColumn[] = ['recruit', 'move', 'battle', 'build'];

/** 7.8.2 Charismatic places two warriors per Recruit. */
function recruitCount(p: PlayerState): number {
  return p.eyrieLeader === 'charismatic' ? 2 : 1;
}

function hasRoost(state: GameState, cid: number): boolean {
  return state.clearings[cid]?.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') ?? false;
}

/** Why the Eyrie cannot Recruit in `cid` (null = legal). 7.5.2.I */
function recruitProblem(state: GameState, p: PlayerState, cid: number): string | null {
  if (!hasRoost(state, cid)) return 'Recruit needs a clearing with a roost (7.5.2.I).';
  if (!canPlaceInClearing(state, 'eyrie', cid)) return 'Eyrie pieces cannot be placed in that clearing.';
  if (p.warriorsInSupply < recruitCount(p)) return 'Not enough warriors in supply to fully Recruit.';
  return null;
}

/** Why the Eyrie cannot Build in `cid` (null = legal). 7.5.2.IV */
function buildProblem(state: GameState, p: PlayerState, cid: number): string | null {
  const c = state.clearings[cid]!;
  if (getClearingRuler(state, cid) !== 'eyrie') return 'Build needs a clearing you rule (7.5.2.IV).';
  if (c.buildings.some((b) => b.type === 'roost')) return 'That clearing already has a roost.';
  if (openBuildingSlots(c, state) <= 0) return 'No open building slot in that clearing.';
  if (!canPlaceInClearing(state, 'eyrie', cid)) return 'Eyrie pieces cannot be placed in that clearing.';
  if (p.roostsBuilt >= 7) return 'No roosts left on your Roosts track.';
  return null;
}

function moveDestinations(state: GameState, from: number): { to: number; useFerry?: boolean }[] {
  const out: { to: number; useFerry?: boolean }[] = [];
  for (const to of getAdjacentClearings(state, from, 'eyrie')) {
    if (canMoveBetween(state, 'eyrie', from, to)) out.push({ to });
  }
  if (state.ferryClearingId === from && !state.usedFerryThisTurn) {
    for (const c of Object.values(state.clearings)) {
      if (c.id !== from && isFerryMove(state, from, c.id) && !out.some((o) => o.to === c.id) && canMoveBetween(state, 'eyrie', from, c.id, { useFerry: true })) {
        out.push({ to: c.id, useFerry: true });
      }
    }
  }
  return out;
}

/**
 * Every legal way to resolve one Decree card (one entry per clearing / destination / defender;
 * Move entries carry count 1). Empty = the Eyrie cannot take the action: turmoil (7.7).
 */
export function eyrieDecreeOptions(state: GameState, p: PlayerState, column: DecreeColumn, cardId: string): ResolveDecreeAction[] {
  const suit: CardSuit | undefined = ALL_CARDS[cardId]?.suit;
  if (!suit) return [];
  const base = { type: 'eyrieResolveDecree' as const, faction: 'eyrie' as const, column, cardId };
  const out: ResolveDecreeAction[] = [];
  for (const c of Object.values(state.clearings)) {
    if (!cardMatchesClearing(state, suit, c.id, true)) continue;
    if (column === 'recruit') {
      if (!recruitProblem(state, p, c.id)) out.push({ ...base, clearingId: c.id });
    } else if (column === 'build') {
      if (!buildProblem(state, p, c.id)) out.push({ ...base, clearingId: c.id });
    } else if (column === 'move') {
      if ((c.warriors.eyrie ?? 0) <= 0) continue;
      for (const d of moveDestinations(state, c.id)) {
        out.push({ ...base, clearingId: c.id, toClearingId: d.to, count: 1, ...(d.useFerry ? { useFerry: true } : {}) });
      }
    } else {
      for (const f of state.factions) {
        if (f !== 'eyrie' && canInitiateBattle(state, 'eyrie', f, c.id)) out.push({ ...base, clearingId: c.id, defender: f });
      }
    }
  }
  return out;
}

/** Unresolved cards of the current column that cannot be resolved right now. */
export function eyrieBlockedDecreeCards(state: GameState, p: PlayerState): string[] {
  const col = getEyrieCurrentDecreeColumn(p);
  if (!col) return [];
  return unresolvedCards(p, col).filter((cid) => eyrieDecreeOptions(state, p, col, cid).length === 0);
}

/** Unresolved card ids of a column (handles duplicate ids such as the two viziers). */
export function unresolvedCards(p: PlayerState, col: DecreeColumn): string[] {
  const left = [...p.decreeResolved[col]];
  return p.decree[col].filter((cid) => {
    const i = left.indexOf(cid);
    if (i >= 0) {
      left.splice(i, 1);
      return false;
    }
    return true;
  });
}

/** Turmoil (7.7) and then Rest: Evening starts once the new leader is chosen. */
function fallIntoTurmoil(state: GameState): void {
  triggerEyrieTurmoil(state);
  if (!state.pendingPrompts.some((pr) => pr.kind === 'eyrieDepose')) startTurnPhase(state, 'evening');
}

/** After a Decree card resolves: when the Decree is done, Daylight ends unless a window is open. */
function maybeFinishDecree(state: GameState): void {
  const p = state.players.eyrie;
  if (!p || state.turnPhase !== 'daylight' || state.factions[state.activePlayerIndex] !== 'eyrie') return;
  if (getEyrieCurrentDecreeColumn(p) !== null) return;
  advancePhaseUnlessOptional(state, 'evening');
}

/** 7.7.3 Depose: place the chosen face-up leader and tuck the Loyal Viziers. */
function appointLeader(state: GameState, p: PlayerState, leader: EyrieLeaderId): void {
  if (!EYRIE_LEADERS[leader]) throw new Error('Unknown Eyrie leader.');
  if (!p.availableLeaders.includes(leader)) throw new Error(`${EYRIE_LEADERS[leader].name} is face down and cannot be chosen (7.7.3).`);
  p.availableLeaders = p.availableLeaders.filter((l) => l !== leader);
  p.eyrieLeader = leader;
  const tucked = DECREE_COLUMNS.some((col) => p.decree[col].includes('vizier_1'));
  if (!tucked) {
    const [col1, col2] = EYRIE_LEADERS[leader].viziers;
    p.decree[col1].push('vizier_1');
    p.decree[col2].push('vizier_2');
  }
  addLog(state, 'eyrie', `Appointed new leader: ${EYRIE_LEADERS[leader].name}.`);
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === EYRIE DYNASTIES ===
    case 'eyrieAddToDecree': {
      if (action.faction !== 'eyrie' || state.turnPhase !== 'birdsong') {
        throw new Error('Can only add to the Decree in Birdsong.');
      }
      if (!DECREE_COLUMNS.includes(action.column)) throw new Error('Unknown Decree column.');
      if (p.decreeCardsAddedThisTurn >= 2) {
        throw new Error('Already added 2 cards to the Decree this turn.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) {
        throw new Error('Card not in hand.');
      }
      if (card.suit === 'bird' && p.decreeBirdAddedThisTurn) {
        throw new Error('Only one Bird card may be added to the Decree per turn (7.4.2).');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.decree[action.column].push(action.cardId);
      p.decreeCardsAddedThisTurn += 1;
      if (card.suit === 'bird') p.decreeBirdAddedThisTurn = true;
      addLog(state, 'eyrie', `Added ${card.name} (${card.suit}) to Decree [${action.column.toUpperCase()}].`);
      break;
    }

    case 'eyrieChooseLeader': {
      // Normally answered through the Turmoil prompt; the action covers a leaderless Eyrie.
      if (action.faction !== 'eyrie') throw new Error('Only the Eyrie choose a leader.');
      if (p.eyrieLeader !== null) {
        throw new Error('The Eyrie choose a new leader only when deposed in Turmoil (7.7.3).');
      }
      appointLeader(state, p, action.leader);
      break;
    }

    case 'eyrieResolveDecree': {
      if (action.faction !== 'eyrie' || state.turnPhase !== 'daylight') {
        throw new Error('Can only resolve the Decree in Daylight.');
      }
      if (!DECREE_COLUMNS.includes(action.column)) throw new Error('Unknown Decree column.');
      const curCol = getEyrieCurrentDecreeColumn(p);
      if (!curCol) throw new Error('The Decree is already resolved.');
      if (curCol !== action.column) {
        throw new Error(`Must resolve the ${curCol} Decree column first (7.5.2).`);
      }
      if (!unresolvedCards(p, action.column).includes(action.cardId)) {
        throw new Error('Card is not unresolved in that Decree column.');
      }
      const card = ALL_CARDS[action.cardId]!;
      const c = state.clearings[action.clearingId];
      if (!c) throw new Error('Unknown clearing.');
      if (!cardMatchesClearing(state, card.suit, action.clearingId, true)) {
        throw new Error(`Clearing ${action.clearingId} does not match the ${card.suit} Decree card (7.5.2).`);
      }

      if (action.column === 'recruit') {
        const problem = recruitProblem(state, p, c.id);
        if (problem) throw new Error(problem);
        const w = recruitCount(p);
        c.warriors.eyrie = (c.warriors.eyrie ?? 0) + w;
        p.warriorsInSupply -= w;
        p.decreeResolved.recruit.push(action.cardId);
        addLog(state, 'eyrie', `Decree [Recruit]: Placed ${w} warrior(s) in clearing ${c.id}.`);
      } else if (action.column === 'move') {
        const toId = action.toClearingId;
        const count = action.count ?? 1;
        if (toId === undefined || !state.clearings[toId]) throw new Error('Choose a destination clearing for the Decree move.');
        if (!Number.isInteger(count) || count < 1) throw new Error('Must move at least one warrior (7.5.2.II).');
        if ((c.warriors.eyrie ?? 0) < count) throw new Error(`Only ${c.warriors.eyrie ?? 0} Eyrie warrior(s) in clearing ${c.id}.`);
        if (!canMoveBetween(state, 'eyrie', c.id, toId, { useFerry: action.useFerry })) {
          throw new Error(`Cannot move from clearing ${c.id} to ${toId} (check paths and rule, 4.2).`);
        }
        p.decreeResolved.move.push(action.cardId);
        moveWarriors(state, 'eyrie', c.id, toId, count, { useFerry: action.useFerry, reason: 'Decree [Move]' });
      } else if (action.column === 'battle') {
        const def = action.defender;
        if (!def || !state.factions.includes(def)) throw new Error('Choose a defender for the Decree battle.');
        if (!canInitiateBattle(state, 'eyrie', def, c.id)) {
          throw new Error(`Cannot battle that faction in clearing ${c.id}.`);
        }
        p.decreeResolved.battle.push(action.cardId);
        addLog(state, 'eyrie', `Decree [Battle]: battling in clearing ${c.id}.`);
        // The battle may pause for prompts; afterBattle continues the Decree.
        startBattle(state, c.id, 'eyrie', def, { continuation: { module: 'eyrie', kind: 'decreeBattle' } });
        return true;
      } else {
        const problem = buildProblem(state, p, c.id);
        if (problem) throw new Error(problem);
        c.buildings.push({
          id: `eyrie_roost_${c.id}_${state.log.length}`,
          owner: 'eyrie',
          type: 'roost',
        });
        p.roostsBuilt += 1;
        p.decreeResolved.build.push(action.cardId);
        addLog(state, 'eyrie', `Decree [Build]: Built a roost in clearing ${c.id}.`);
      }

      if (state.pendingPrompts.length === 0 && !state.activeBattle) maybeFinishDecree(state);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 7.3 Faction Setup: roost corner, leader, viziers (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(state: GameState, p: PlayerState): void {
  // 7.4.1 Emergency Orders
  if (p.hand.length === 0) {
    drawCards(state, 'eyrie', 1);
    addLog(state, 'eyrie', 'Emergency Orders: Eyrie had no cards in hand and drew 1 card.');
  }
  p.decreeCardsAddedThisTurn = 0;
  p.decreeBirdAddedThisTurn = false;
  // 7.4.2 Add to the Decree is the player's action; 7.4.3 A New Roost runs when Birdsong ends.
}

/** 7.4.3: clearings with the fewest warriors where a roost and warriors can be placed. */
export function eyrieNewRoostCandidates(state: GameState): number[] {
  const open = Object.values(state.clearings).filter(
    (c) => openBuildingSlots(c, state) > 0 && canPlaceInClearing(state, 'eyrie', c.id),
  );
  if (open.length === 0) return [];
  const warriorsIn = (cid: number) =>
    state.factions.reduce((s, f) => s + countFactionWarriorsInClearing(state.clearings[cid]!, f), 0);
  const fewest = Math.min(...open.map((c) => warriorsIn(c.id)));
  return open.filter((c) => warriorsIn(c.id) === fewest).map((c) => c.id);
}

function placeNewRoost(state: GameState, p: PlayerState, cid: number): void {
  const target = state.clearings[cid]!;
  target.buildings.push({ id: `eyrie_new_roost_${state.turnNumber}_${cid}`, owner: 'eyrie', type: 'roost' });
  p.roostsBuilt += 1;
  const wPlace = Math.min(3, p.warriorsInSupply);
  target.warriors.eyrie = (target.warriors.eyrie ?? 0) + wPlace;
  p.warriorsInSupply -= wPlace;
  addLog(state, 'eyrie', `A New Roost: Placed 1 roost and ${wPlace} warriors in clearing ${cid}.`);
}

function endBirdsong(state: GameState, p: PlayerState): void {
  if (p.decreeCardsAddedThisTurn === 0 && p.hand.length > 0) {
    throw new Error('Eyrie must add 1 or 2 cards to the Decree in Birdsong (7.4.2).');
  }
  // 7.4.3 A New Roost (after adding to the Decree)
  if (p.roostsBuilt > 0) return;
  const candidates = eyrieNewRoostCandidates(state);
  if (candidates.length === 0) return;
  if (candidates.length === 1 || p.seatKind !== 'human') {
    placeNewRoost(state, p, candidates[0]!);
    return;
  }
  state.pendingPrompts.push({
    id: `eyrie_new_roost_${state.log.length}`,
    kind: 'eyrieNewRoost',
    faction: 'eyrie',
    module: 'eyrie',
    promptText: 'A New Roost: choose a clearing with the fewest warriors for your roost and three warriors (7.4.3).',
    options: candidates.map((cid) => ({ key: String(cid), label: `Clearing #${cid}` })),
  } satisfies PendingPrompt);
}

function daylight(_state: GameState, p: PlayerState): void {
  p.decreeResolved = { recruit: [], move: [], battle: [], build: [] };
}

function endDaylight(state: GameState, p: PlayerState): boolean {
  const col = getEyrieCurrentDecreeColumn(p);
  if (col === null) return false;
  // 7.7: turmoil happens only when a Decree action truly cannot be taken.
  const blocked = eyrieBlockedDecreeCards(state, p);
  if (blocked.length === 0) {
    throw new Error(`You must resolve the Decree (7.5.2): every ${col.toUpperCase()} card can still be resolved.`);
  }
  addLog(state, 'eyrie', `Cannot resolve ${ALL_CARDS[blocked[0]!]?.name ?? blocked[0]} in [${col.toUpperCase()}].`);
  fallIntoTurmoil(state);
  return true;
}

function evening(state: GameState, p: PlayerState): void {
  // 7.6.1 Score the rightmost empty space of the Roosts track.
  const vp = EYRIE_ROOST_VP[Math.min(7, p.roostsBuilt)] ?? 0;
  if (vp > 0) scoreVp(state, 'eyrie', vp, `${p.roostsBuilt} Roost(s)`);
  if (state.phase === 'gameOver' || state.pendingPrompts.length > 0 || state.activeBattle) return;
  // 7.6.2 happens when Evening ends, after any start-of-Evening window.
  if (hasOptionalWindowActions(state, 'eyrie', 'evening')) return;
  endEvening(state, p);
}

function endEvening(state: GameState, p: PlayerState): void {
  // 7.6.2 Draw one card plus one per uncovered draw bonus (3rd and 6th roost), then discard to five.
  const bonusDraws = p.roostsBuilt >= 6 ? 2 : p.roostsBuilt >= 3 ? 1 : 0;
  drawCards(state, 'eyrie', 1 + bonusDraws);
  checkHandLimitAndEndTurn(state, 'eyrie');
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  if (prompt.kind === 'eyrieDepose') {
    appointLeader(state, p, choice as EyrieLeaderId);
    // 7.7.4 Rest: end Daylight and begin Evening.
    if (state.turnPhase === 'daylight' && state.factions[state.activePlayerIndex] === 'eyrie') {
      startTurnPhase(state, 'evening');
    }
    return true;
  }
  if (prompt.kind === 'eyrieNewRoost') {
    const cid = Number(choice);
    if (p.roostsBuilt > 0 || !eyrieNewRoostCandidates(state).includes(cid)) {
      throw new Error('That clearing is no longer a legal place for A New Roost.');
    }
    placeNewRoost(state, p, cid);
    return true;
  }
  return false;
}

function afterBattle(state: GameState, battle: BattleContext): void {
  if (battle.continuation?.kind === 'decreeBattle' && state.pendingPrompts.length === 0) maybeFinishDecree(state);
}

export const eyrieModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  daylight,
  evening,
  endEvening,
  endBirdsong,
  endDaylight,
  answerPrompt,
  afterBattle,
};
