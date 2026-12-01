// Self-play harness: drives all-AI games through the real engine and checks
// invariants after every step. Used by selfplay.test.ts and handy for debugging:
//   npx vitest run src/game/selfplay.test.ts
import { chooseAction } from './ai';
import { applyAction, createGame, waitingForFaction } from './engine';
import type { CreateGameOptions, FactionId, GameState, MapId, SeatKind } from './types';

export interface SelfPlayResult {
  state: GameState;
  steps: number;
  errors: string[];
}

/** Every place a faction's warriors can be. Must stay constant over the game. */
export function warriorTotal(state: GameState, f: FactionId): number {
  const p = state.players[f];
  if (!p) return 0;
  let n = p.warriorsInSupply;
  for (const c of Object.values(state.clearings)) n += c.warriors[f] ?? 0;
  for (const fr of Object.values(state.forests)) n += fr.prisoners[f] ?? 0;
  const rf = state.players.riverfolk;
  if (rf) n += [...rf.funds, ...rf.payments, ...rf.committed].filter((x) => x === f).length;
  if (f === 'alliance') n += p.officers;
  if (f === 'duchy') n += p.burrowWarriors;
  if (f === 'lizard') n += p.acolytes;
  if (f === 'council') n += p.loyalists;
  if (f === 'knaves') for (const fr of Object.values(state.forests)) n += fr.skunks;
  return n;
}

function checkInvariants(state: GameState, start: Record<string, number>, where: string): string[] {
  const errs: string[] = [];
  for (const f of state.factions) {
    if (f === 'vagabond' || f === 'vagabond2') continue;
    const p = state.players[f]!;
    if (p.warriorsInSupply < 0) errs.push(`${where}: ${f} warriorsInSupply < 0`);
    const tot = warriorTotal(state, f);
    if (tot !== start[f]) {
      errs.push(`${where}: ${f} warrior total ${tot} != ${start[f]} (warriors created or lost)`);
      start[f] = tot; // report each leak once
    }
  }
  for (const c of Object.values(state.clearings)) {
    for (const [f, n] of Object.entries(c.warriors)) if ((n ?? 0) < 0) errs.push(`${where}: negative ${f} warriors in ${c.id}`);
  }
  for (const [item, n] of Object.entries(state.itemSupply)) if (n < 0) errs.push(`${where}: item supply ${item} < 0`);
  const cards = state.deck.length + state.discardPile.length;
  if (!Number.isFinite(cards)) errs.push(`${where}: card count broken`);
  return errs;
}

export function playSelfGame(
  seats: FactionId[],
  opts: { seed?: number; mapId?: MapId; maxSteps?: number; seatKind?: SeatKind; extra?: Partial<CreateGameOptions> } = {},
): SelfPlayResult {
  const errors: string[] = [];
  let state = createGame({
    seed: opts.seed ?? 1,
    mapId: opts.mapId ?? 'autumn',
    deckId: 'standard',
    ...opts.extra,
    seats: seats.map((f) => ({ faction: f, name: f, seatKind: opts.seatKind ?? 'ai' })),
  });
  const start: Record<string, number> = {};
  for (const f of state.factions) start[f] = warriorTotal(state, f);
  let steps = 0;
  let idle = 0;
  let lastSig = '';
  const maxSteps = opts.maxSteps ?? 1500;
  while (state.phase !== 'gameOver' && steps < maxSteps) {
    const actor = waitingForFaction(state);
    if (!actor) {
      errors.push(`step ${steps}: nobody to act`);
      break;
    }
    const action = chooseAction(state, actor);
    if (!action) {
      errors.push(`step ${steps}: AI returned no action for ${actor} (${state.turnPhase})`);
      break;
    }
    try {
      state = applyAction(state, action);
    } catch (e) {
      errors.push(`step ${steps}: ${actor} ${action.type} threw: ${(e as Error).message}`);
      try {
        state = applyAction(state, { type: 'endPhase', faction: actor });
      } catch (e2) {
        errors.push(`step ${steps}: ${actor} could not end ${state.turnPhase}: ${(e2 as Error).message}`);
        break;
      }
    }
    steps += 1;
    errors.push(...checkInvariants(state, start, `step ${steps} (${actor} ${action.type})`));
    if (errors.length > 20) break;
    const sig = `${state.turnNumber}|${state.activePlayerIndex}|${state.turnPhase}|${state.log.length}|${state.pendingPrompts.length}`;
    if (sig === lastSig) {
      idle += 1;
      if (idle > 40) {
        errors.push(`step ${steps}: stalled (${actor} in ${state.turnPhase})`);
        break;
      }
    } else {
      idle = 0;
      lastSig = sig;
    }
  }
  return { state, steps, errors };
}
