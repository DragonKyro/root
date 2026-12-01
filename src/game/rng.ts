// Deterministic seeded PRNG (mulberry32) threaded through GameState.rngState.
// Never use Math.random() inside src/game/.

export function nextRng(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) | 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, nextState];
}

export function rngInt(state: number, maxExclusive: number): [number, number] {
  if (maxExclusive <= 1) return [0, state];
  const [u, next] = nextRng(state);
  return [Math.floor(u * maxExclusive), next];
}

export function shuffleWithRng<T>(items: readonly T[], state: number): [T[], number] {
  const copy = [...items];
  let cur = state;
  for (let i = copy.length - 1; i > 0; i--) {
    const [j, next] = rngInt(cur, i + 1);
    cur = next;
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return [copy, cur];
}

/** Root battle dice: two 12-sided dice numbered 0, 1, 2, 3 (three faces of each). */
export function rollBattleDice(state: number): { high: number; low: number; rngState: number } {
  const [d1, s1] = rngInt(state, 4);
  const [d2, s2] = rngInt(s1, 4);
  return {
    high: Math.max(d1, d2),
    low: Math.min(d1, d2),
    rngState: s2,
  };
}

/** Lord of the Hundreds Mob Die: faces are fox, rabbit, mouse. */
export function rollMobDie(state: number): { suit: 'fox' | 'rabbit' | 'mouse'; rngState: number } {
  const suits: ('fox' | 'rabbit' | 'mouse')[] = ['fox', 'rabbit', 'mouse'];
  const [idx, next] = rngInt(state, 3);
  return { suit: suits[idx]!, rngState: next };
}

/** Hireling Control Die: 6 faces with gold pips (1-2) and red pips (0-2). */
export function rollControlDie(state: number): { goldPips: number; totalPips: number; rngState: number } {
  // Official Control Die faces: (1 gold, 0 red), (1 gold, 1 red), (1 gold, 1 red), (1 gold, 2 red), (2 gold, 0 red), (2 gold, 1 red)
  const faces = [
    { gold: 1, total: 1 },
    { gold: 1, total: 2 },
    { gold: 1, total: 2 },
    { gold: 1, total: 3 },
    { gold: 2, total: 2 },
    { gold: 2, total: 3 },
  ];
  const [idx, next] = rngInt(state, faces.length);
  const face = faces[idx]!;
  return { goldPips: face.gold, totalPips: face.total, rngState: next };
}
