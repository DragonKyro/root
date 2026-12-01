import { describe, expect, it } from 'vitest';
import { playSelfGame } from './selfplay';
import type { FactionId, MapId } from './types';

// Each faction appears in at least one lineup; each map is played at least once.
const GAMES: { map: MapId; seats: FactionId[]; seed: number }[] = [
  { map: 'autumn', seats: ['marquise', 'eyrie', 'alliance', 'vagabond'], seed: 11 },
  { map: 'winter', seats: ['lizard', 'riverfolk', 'duchy', 'corvid'], seed: 12 },
  { map: 'lake', seats: ['hundreds', 'keepers', 'diaspora', 'council', 'knaves'], seed: 13 },
  { map: 'mountain', seats: ['marquise', 'vagabond', 'vagabond2', 'duchy', 'keepers'], seed: 14 },
  { map: 'marsh', seats: ['eyrie', 'alliance', 'lizard', 'diaspora'], seed: 15 },
  { map: 'gorge', seats: ['riverfolk', 'corvid', 'hundreds', 'council', 'knaves'], seed: 16 },
];

describe('AI self-play (engine invariants)', () => {
  for (const g of GAMES) {
    it(`${g.map}: ${g.seats.join(', ')}`, () => {
      const res = playSelfGame(g.seats, { mapId: g.map, seed: g.seed, maxSteps: 900 });
      expect(res.errors, res.errors.slice(0, 8).join('\n')).toEqual([]);
      // the game must actually progress
      expect(res.state.phase === 'gameOver' || res.state.turnNumber >= 3).toBe(true);
    }, 120_000);
  }
});
