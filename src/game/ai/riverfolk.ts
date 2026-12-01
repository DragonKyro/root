// Heuristic AI: Riverfolk.
import {
  canPlaceInClearing,
} from '../rules';
import type { Action, FactionId, GameState } from '../types';
import { tryCandidate } from '../ai';
import { riverfolkServiceBlocker } from '../factions/riverfolk';

/** Prices the AI sets in Evening (11.6.2): dearer hand cards when the public hand is big. */
function desiredPrices(p: GameState['players']['riverfolk']): { handCard: 1 | 2 | 3 | 4; riverboats: 1 | 2 | 3 | 4; mercenaries: 1 | 2 | 3 | 4 } {
  return {
    handCard: p.hand.length >= 4 ? 3 : 2,
    riverboats: 2,
    mercenaries: p.funds.length + p.payments.length >= 6 ? 3 : 2,
  };
}

export function chooseRiverfolkAction(state: GameState, p: GameState['players']['riverfolk']): Action {
  if (state.turnPhase === 'daylight') {
    // Establish Trade Post if 2 matching ruler funds available
    for (const c of Object.values(state.clearings)) {
      const tAct: Action = { type: 'riverfolkTradePost', faction: 'riverfolk', clearingId: c.id };
      if (tryCandidate(state, tAct)) return tAct;
    }
    // Recruit if low warriors on map
    if (p.funds.length >= 3 && p.warriorsInSupply > 3) {
      const riverC = Object.values(state.clearings).find((c) => c.isRiver && canPlaceInClearing(state, 'riverfolk', c.id));
      if (riverC) {
        const recAct: Action = { type: 'riverfolkRecruit', faction: 'riverfolk', clearingId: riverC.id };
        if (tryCandidate(state, recAct)) return recAct;
      }
    }
    // Draw if hand < 3 and funds >= 3
    if (p.hand.length < 3 && p.funds.length >= 3) {
      const drwAct: Action = { type: 'riverfolkDraw', faction: 'riverfolk' };
      if (tryCandidate(state, drwAct)) return drwAct;
    }
  }
  if (state.turnPhase === 'evening') {
    // 11.6.2 Set Costs (only when they differ, so the AI does not loop)
    const want = desiredPrices(p);
    if (want.handCard !== p.serviceCosts.handCard || want.riverboats !== p.serviceCosts.riverboats || want.mercenaries !== p.serviceCosts.mercenaries) {
      const act: Action = { type: 'riverfolkSetPrices', faction: 'riverfolk', ...want };
      if (tryCandidate(state, act)) return act;
    }
  }
  return { type: 'endPhase', faction: 'riverfolk' };
}

/**
 * Service purchase for OTHER factions' AIs at the start of their Birdsong (11.2.6). Buys a
 * Riverfolk hand card when the buyer has warriors to spare and a small hand. Not wired by
 * default (ai.ts would call it before the faction AI in Birdsong).
 */
export function chooseRiverfolkServicePurchase(state: GameState, buyer: FactionId): Action | null {
  const rf = state.players.riverfolk;
  const p = state.players[buyer];
  if (!rf || !p || buyer === 'riverfolk' || rf.hand.length === 0) return null;
  if (riverfolkServiceBlocker(state, buyer, 'handCard') !== null) return null;
  const isVb = buyer === 'vagabond' || buyer === 'vagabond2';
  if (p.hand.length >= 4 || (!isVb && p.warriorsInSupply < rf.serviceCosts.handCard + 4)) return null;
  const act: Action = { type: 'riverfolkBuyService', faction: buyer, service: 'handCard', cardId: rf.hand[0]! };
  return tryCandidate(state, act) ? act : null;
}
