import { create } from 'zustand';

// Visual-effects preference. Defaults to off when the OS asks for reduced motion.

const KEY = 'root-fx-enabled';

function initial(): boolean {
  try {
    const saved = globalThis.localStorage?.getItem(KEY);
    if (saved === '0') return false;
    if (saved === '1') return true;
  } catch {
    /* storage unavailable */
  }
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  } catch {
    /* matchMedia unavailable (tests) */
  }
  return true;
}

interface FxPrefs {
  enabled: boolean;
  toggle: () => void;
}

export const useFxPrefs = create<FxPrefs>((set, get) => ({
  enabled: initial(),
  toggle: () => {
    const next = !get().enabled;
    try {
      globalThis.localStorage?.setItem(KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    set({ enabled: next });
  },
}));
