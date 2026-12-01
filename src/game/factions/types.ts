import type { Action, BattleContext, GameState, PendingPrompt, PlayerState } from '../types';

export type MoveAction = Extract<Action, { type: 'move' }>;
export type BattleAction = Extract<Action, { type: 'battle' }>;

/**
 * Per-faction engine module. `applyAction` returns true when it handled the action
 * (the faction's own action types); the hooks run automatically at phase changes.
 */
export interface FactionModule {
  applyAction(state: GameState, action: Action, p: PlayerState): boolean;
  /**
   * Faction setup (Law 5.1.7 / A.8.3 / faction chapter "Faction Setup"), a resumable step machine:
   * called once without `answer` to start, then once per answered choice (`askSetup` in setup.ts).
   * The setup is finished when a call returns without asking a new question.
   */
  setup?(state: GameState, p: PlayerState, answer?: { step: string; choice: string }): void;
  /** Automatic start-of-Birdsong steps. May advance the phase itself. */
  birdsong?(state: GameState, p: PlayerState): void;
  /** Automatic start-of-Daylight steps. May advance the phase itself. */
  daylight?(state: GameState, p: PlayerState): void;
  /** Automatic start-of-Evening steps. May end the turn itself. */
  evening?(state: GameState, p: PlayerState): void;
  /** Called when the player ends Evening: draw, discard and end turn. Default: hand limit + end turn. */
  endEvening?(state: GameState, p: PlayerState): void;
  /** Validation / automatic steps when the player ends Birdsong (throw to refuse). */
  endBirdsong?(state: GameState, p: PlayerState): void;
  /** When the player ends Daylight. Return true if the hook handled the transition itself. */
  endDaylight?(state: GameState, p: PlayerState): boolean;
  /**
   * Generic `move` action: validate timing/budget and pay. Factions without this hook
   * cannot use the generic Move (they move only through their own actions).
   * Return 'handled' if the hook performed the move itself.
   */
  payForMove?(state: GameState, p: PlayerState, action: MoveAction): 'standard' | 'handled';
  /** Generic `battle` action: validate timing/budget and pay. Missing = generic Battle not allowed. */
  payForBattle?(state: GameState, p: PlayerState, action: BattleAction): void;
  /**
   * Answer a prompt this module created (prompt.module === this faction). `p` is the
   * player answering. Return true if handled.
   */
  answerPrompt?(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean;
  /** Resume a compound action after a battle started with `continuation: { module: <this faction>, ... }`. */
  afterBattle?(state: GameState, battle: BattleContext): void;
}
