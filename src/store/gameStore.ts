import { create } from 'zustand';
import { applyAction, createGame } from '@/game/engine';
import type { Action, CreateGameOptions, FactionId, GameState } from '@/game/types';

export type ScreenMode = 'menu' | 'lobby' | 'game';

export interface GameSnapshot {
  game: GameState;
}

type BroadcastHandler = (action: Action, before: GameSnapshot, at: number) => void;
type DispatchGuard = (action: Action) => string | null;
type OnlinePredicate = () => boolean;

let broadcastHandler: BroadcastHandler | null = null;
let dispatchGuard: DispatchGuard | null = null;
let onlinePredicate: OnlinePredicate | null = null;

export function registerBroadcastHandler(fn: BroadcastHandler): void {
  broadcastHandler = fn;
}

export function registerDispatchGuard(fn: DispatchGuard): void {
  dispatchGuard = fn;
}

export function registerOnlinePredicate(fn: OnlinePredicate): void {
  onlinePredicate = fn;
}

interface GameStoreState {
  screen: ScreenMode;
  game: GameState | null;
  undoStack: GameState[];
  error: string | null;
  aiSpeedMs: number;
  selectedClearingId: number | null;
  viewingFaction: FactionId | null;
  showRulesModal: boolean;

  setScreen: (screen: ScreenMode) => void;
  startLocalGame: (options: CreateGameOptions) => void;
  setGameState: (game: GameState) => void;
  dispatch: (action: Action) => boolean;
  applyLocal: (action: Action, at?: number) => boolean;
  undo: () => void;
  takeSnapshot: () => GameSnapshot | null;
  restoreSnapshot: (snap: GameSnapshot) => void;
  clearError: () => void;
  setAiSpeedMs: (ms: number) => void;
  setSelectedClearingId: (id: number | null) => void;
  setViewingFaction: (faction: FactionId | null) => void;
  setShowRulesModal: (open: boolean) => void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  screen: 'menu',
  game: null,
  undoStack: [],
  error: null,
  aiSpeedMs: 450,
  selectedClearingId: null,
  viewingFaction: null,
  showRulesModal: false,

  setScreen: (screen) => set({ screen, error: null }),

  startLocalGame: (options) => {
    const game = createGame(options);
    set({
      game,
      screen: 'game',
      undoStack: [],
      error: null,
      selectedClearingId: null,
      viewingFaction: game.factions[0] ?? null,
    });
  },

  setGameState: (game) => {
    set({
      game,
      screen: 'game',
      undoStack: [],
      error: null,
      selectedClearingId: null,
      viewingFaction: game.factions[0] ?? null,
    });
  },

  dispatch: (action) => {
    const cur = get().game;
    if (!cur) return false;

    if (dispatchGuard) {
      const blocked = dispatchGuard(action);
      if (blocked) {
        set({ error: blocked });
        return false;
      }
    }

    const before: GameSnapshot = { game: structuredClone(cur) };
    try {
      const next = applyAction(cur, action);
      const isOnline = onlinePredicate ? onlinePredicate() : false;
      const undoStack = isOnline ? [] : [...get().undoStack.slice(-25), before.game];
      set({ game: next, undoStack, error: null });
      if (isOnline && broadcastHandler) {
        broadcastHandler(action, before, Date.now());
      }
      return true;
    } catch (e) {
      set({ error: (e as Error).message });
      return false;
    }
  },

  applyLocal: (action) => {
    const cur = get().game;
    if (!cur) return false;
    try {
      const next = applyAction(cur, action);
      set({ game: next, error: null });
      return true;
    } catch (e) {
      console.warn('[store] applyLocal ignored invalid action:', (e as Error).message);
      return false;
    }
  },

  undo: () => {
    const isOnline = onlinePredicate ? onlinePredicate() : false;
    if (isOnline) return;
    const stack = get().undoStack;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1]!;
    set({
      game: prev,
      undoStack: stack.slice(0, -1),
      error: null,
    });
  },

  takeSnapshot: () => {
    const g = get().game;
    return g ? { game: structuredClone(g) } : null;
  },

  restoreSnapshot: (snap) => {
    set({ game: structuredClone(snap.game) });
  },

  clearError: () => set({ error: null }),
  setAiSpeedMs: (aiSpeedMs) => set({ aiSpeedMs }),
  setSelectedClearingId: (selectedClearingId) => set({ selectedClearingId }),
  setViewingFaction: (viewingFaction) => set({ viewingFaction }),
  setShowRulesModal: (showRulesModal) => set({ showRulesModal }),
}));
