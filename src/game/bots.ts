// Law of Rootbotics (Clockwork Expansion 1 & 2): automated bot turn driver.
//
// A bot turn is a queue of steps (strings, so a paused turn stays JSON-serialisable in
// PlayerState.bot.turn). The driver runs steps until the queue is empty, pausing whenever a
// prompt or battle is pending (e.g. a human answering a Field Hospitals prompt during a bot
// battle). `resumeBotTurn` continues a paused turn; the engine calls it after prompt answers.
// Consecutive bot turns are run in a loop (not recursively), so all-bot games cannot blow the stack.
import { FACTIONS } from './cards';
import { finishPlayerTurn } from './engine';
import { addLog, scoreVp } from './rules';
import type { BotTurnState, FactionId, GameState, PlayerState, TurnPhase } from './types';
import { allianceBot } from './bots/alliance';
import { type BotImpl } from './bots/common';
import { corvidBot } from './bots/corvid';
import { duchyBot } from './bots/duchy';
import { eyrieBot } from './bots/eyrie';
import { lizardBot } from './bots/lizard';
import { marquiseBot } from './bots/marquise';
import { CLOCKWORK_BOT_FACTIONS, isClockworkBotFaction, VAGABOT_CHARACTERS } from './bots/meta';
import { riverfolkBot } from './bots/riverfolk';
import { vagabotBot } from './bots/vagabot';

export {
  buyRiverfolkBotService,
  canBuyRiverfolkBotService,
  riverfolkBotServiceBlocker,
  riverfolkBotServiceCost,
} from './bots/riverfolk';
export { CLOCKWORK_BOT_FACTIONS, isClockworkBotFaction, VAGABOT_CHARACTERS };

const BOTS: Partial<Record<FactionId, BotImpl>> = {
  marquise: marquiseBot,
  eyrie: eyrieBot,
  alliance: allianceBot,
  vagabond: vagabotBot,
  vagabond2: vagabotBot,
  lizard: lizardBot,
  riverfolk: riverfolkBot,
  duchy: duchyBot,
  corvid: corvidBot,
};

/** All-bot games have no human to stop them: end them after this many rounds. */
export const ALL_BOT_ROUND_LIMIT = 200;
const MAX_STEPS_PER_TURN = 4000;

/** createGame validation: only factions with a Clockwork bot may be seated as bots. */
export function validateBotSeat(seat: { faction: FactionId; seatKind: string; vagabondCharacter?: string }): void {
  if (seat.seatKind !== 'bot') return;
  if (!isClockworkBotFaction(seat.faction)) {
    throw new Error(
      `${FACTIONS[seat.faction].name} has no Clockwork bot (Law of Rootbotics covers ${CLOCKWORK_BOT_FACTIONS.map((f) => FACTIONS[f].shortName).join(', ')}). Seat it as a human or heuristic AI.`,
    );
  }
  if (
    (seat.faction === 'vagabond' || seat.faction === 'vagabond2') &&
    seat.vagabondCharacter &&
    !VAGABOT_CHARACTERS.includes(seat.vagabondCharacter as (typeof VAGABOT_CHARACTERS)[number])
  ) {
    throw new Error(`The Vagabot can be ${VAGABOT_CHARACTERS.join(', ')} (RB 7.7); "${seat.vagabondCharacter}" is a Vagabond-only character.`);
  }
}

/** Faction setup for a bot seat (replaces the human faction setup). */
export function setupClockworkBot(state: GameState, faction: FactionId, usedCorners: number[] = []): void {
  const p = state.players[faction];
  const impl = BOTS[faction];
  if (!p || !impl) throw new Error(`${FACTIONS[faction].name} has no Clockwork bot.`);
  p.bot ??= {};
  p.hand = [];
  impl.setup(state, p, usedCorners);
}

let driving = false;
let queuedTurn = false;

/** Called by startTurnPhase('birdsong') when the active seat is a bot. */
export function runClockworkBotPhase(state: GameState, faction: FactionId): void {
  const p = state.players[faction];
  const impl = BOTS[faction];
  if (!p) return;
  p.bot ??= {};
  const t: BotTurnState = { queue: [], order: null, data: {} };
  p.bot.turn = t;
  if (impl) impl.plan(state, p, t);
  else addLog(state, faction, `${FACTIONS[faction].name} has no Clockwork bot; the turn passes.`);
  t.queue.push('@nightmare');
  if (driving) {
    queuedTurn = true;
    return;
  }
  drive(state);
}

/**
 * Test helper: run specific bot steps for `faction` (any active player) without ending a turn.
 * Returns the turn state (steps stop early if a prompt/battle is pending).
 */
export function runBotStepsForTest(state: GameState, faction: FactionId, steps: string[], order: string | null = null): BotTurnState {
  const p = state.players[faction]!;
  p.bot ??= {};
  const t: BotTurnState = { queue: [...steps], order, data: {} };
  p.bot.turn = t;
  continueTurn(state, faction, p);
  p.bot.turn = undefined;
  return t;
}

/**
 * Recovery for a bot seat that is the active player with nothing pending: continue its turn, or
 * start it if it never began (e.g. a flow reached the bot's Birdsong without startTurnPhase).
 */
export function driveBotSeat(state: GameState): void {
  if (driving || state.phase !== 'playing' || state.pendingPrompts.length > 0 || state.activeBattle) return;
  const f = state.factions[state.activePlayerIndex]!;
  const p = state.players[f];
  if (p?.seatKind !== 'bot') return;
  if (p.bot?.turn) drive(state);
  else runClockworkBotPhase(state, f);
}

/** Continue a paused bot turn (after a prompt was answered or a battle finished). Safe to call anytime. */
export function resumeBotTurn(state: GameState): void {
  if (driving || state.phase !== 'playing') return;
  if (state.pendingPrompts.length > 0 || state.activeBattle) return;
  const p = state.players[state.factions[state.activePlayerIndex]!];
  if (p?.seatKind !== 'bot' || !p.bot?.turn) return;
  drive(state);
}

function drive(state: GameState): void {
  driving = true;
  try {
    for (;;) {
      queuedTurn = false;
      if (state.phase !== 'playing') return;
      const f = state.factions[state.activePlayerIndex]!;
      const p = state.players[f]!;
      if (p.seatKind !== 'bot' || !p.bot?.turn) return;
      if (!continueTurn(state, f, p)) return; // paused (or game over)
      p.bot.turn = undefined;
      if (state.factions.every((x) => state.players[x]!.seatKind === 'bot') && state.turnNumber >= ALL_BOT_ROUND_LIMIT) {
        endAllBotGame(state);
        return;
      }
      finishPlayerTurn(state); // starts the next turn; a bot's turn is queued, not run recursively
      if (!queuedTurn) return;
    }
  } finally {
    driving = false;
  }
}

function continueTurn(state: GameState, f: FactionId, p: PlayerState): boolean {
  const t = p.bot!.turn!;
  const impl = BOTS[f];
  let steps = 0;
  while (t.queue.length > 0) {
    if (state.phase !== 'playing') return false;
    if (state.pendingPrompts.length > 0 || state.activeBattle) return false;
    if (++steps > MAX_STEPS_PER_TURN) {
      addLog(state, f, `${FACTIONS[f].shortName} bot: step limit reached, ending the turn.`);
      t.queue = [];
      break;
    }
    const raw = t.queue.shift()!;
    const [name, ...args] = raw.split(':');
    if (name === '@phase') {
      state.turnPhase = args[0] as TurnPhase;
      continue;
    }
    if (name === '@nightmare') {
      if (p.botDifficulty === 'nightmare') scoreVp(state, f, 1, 'Nightmare difficulty');
      continue;
    }
    try {
      impl?.step(state, p, t, name!, args);
    } catch (e) {
      // A bot bug must not brick the game (the human's action that started the bot turn would fail).
      addLog(state, f, `BOT ERROR in step "${raw}": ${(e as Error).message}`);
    }
  }
  return state.phase === 'playing';
}

function endAllBotGame(state: GameState): void {
  const best = [...state.factions].sort((a, b) => state.players[b]!.vp - state.players[a]!.vp)[0]!;
  state.phase = 'gameOver';
  state.winner = best;
  state.winReason = `All-bot game stopped after ${ALL_BOT_ROUND_LIMIT} rounds; ${FACTIONS[best].name} leads.`;
  addLog(state, best, state.winReason);
}
