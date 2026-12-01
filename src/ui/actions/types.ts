import type { Action, FactionId, GameState, PlayerState } from '@/game/types';

/** Shared props handed to every faction's action component. */
export interface FactionActionProps {
  game: GameState;
  p: PlayerState;
  activeFaction: FactionId;
  /** Clearing currently selected on the board (defaults to 1). */
  curClearingId: number;
  /** Card currently selected in the hand strip ('' if none). */
  effectiveCardId: string;
  onDispatch: (action: Action) => boolean;
  /** Current selections in the shared Move bar. */
  moveFrom: number;
  moveTo: number;
  moveCount: number;
}
