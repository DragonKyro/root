// Heuristic AI: Alliance.
import {
  ALL_CARDS,
} from '../cards';
import {
  canMoveBetween,
  cardMatchesClearing,
  getAdjacentClearings,
} from '../rules';
import type { Action, GameState } from '../types';
import { tryCandidate } from '../ai';
import { allianceCanSpreadTo, allianceRevoltProblem, allianceSpreadCost } from '../factions/alliance';

/** Matching supporters, non-birds first (birds are wild, keep them for later). */
function matchingSupporters(state: GameState, supporters: string[], clearingId: number): string[] {
  return supporters
    .filter((sid) => cardMatchesClearing(state, ALL_CARDS[sid]!.suit, clearingId, true))
    .sort((a, b) => Number(ALL_CARDS[a]?.suit === 'bird') - Number(ALL_CARDS[b]?.suit === 'bird'));
}

export function chooseAllianceAction(state: GameState, p: GameState['players']['alliance']): Action {
  if (state.turnPhase === 'birdsong') {
    // 8.4.1 Revolt first (it is locked once sympathy is spread)
    if (!p.allianceSpreadThisTurn) {
      for (const c of Object.values(state.clearings)) {
        if (allianceRevoltProblem(state, p, c.id)) continue;
        const matchingSups = matchingSupporters(state, p.supporters, c.id);
        if (matchingSups.length >= 2) {
          const revAct: Action = {
            type: 'allianceRevolt',
            faction: 'alliance',
            clearingId: c.id,
            supporterIds: [matchingSups[0]!, matchingSups[1]!],
          };
          if (tryCandidate(state, revAct)) return revAct;
        }
      }
    }

    // 8.4.2 Spread Sympathy
    if (p.sympathyPlaced < 10) {
      for (const c of Object.values(state.clearings)) {
        if (!allianceCanSpreadTo(state, c.id)) continue;
        const totalCost = allianceSpreadCost(state, p, c.id);
        const matchingSups = matchingSupporters(state, p.supporters, c.id);
        if (matchingSups.length >= totalCost) {
          const symAct: Action = {
            type: 'allianceSpreadSympathy',
            faction: 'alliance',
            clearingId: c.id,
            supporterIds: matchingSups.slice(0, totalCost),
          };
          if (tryCandidate(state, symAct)) return symAct;
        }
      }
    }
    return { type: 'endPhase', faction: 'alliance' };
  }

  if (state.turnPhase === 'daylight') {
    // Train if base is on map and officers < 4
    const anyBase = p.basesBuilt.fox || p.basesBuilt.rabbit || p.basesBuilt.mouse;
    if (anyBase && p.officers < 4 && p.warriorsInSupply > 1) {
      for (const cardId of p.hand) {
        const trainAct: Action = { type: 'allianceTrain', faction: 'alliance', cardId };
        if (tryCandidate(state, trainAct)) return trainAct;
      }
    }
    // Mobilize cards into Supporters if stack has capacity
    if ((anyBase || p.supporters.length < 5) && p.hand.length > 0) {
      const mobAct: Action = { type: 'allianceMobilize', faction: 'alliance', cardId: p.hand[0]! };
      if (tryCandidate(state, mobAct)) return mobAct;
    }
    return { type: 'endPhase', faction: 'alliance' };
  }

  if (state.turnPhase === 'evening') {
    if (p.militaryOpsRemaining > 0) {
      // Organize if warrior is in unsympathetic clearing
      for (const c of Object.values(state.clearings)) {
        if (
          (c.warriors.alliance ?? 0) > 0 &&
          !c.tokens.some((t) => t.type === 'sympathy') &&
          !c.buildings.some((b) => b.owner === 'alliance') &&
          p.sympathyPlaced < 10
        ) {
          const orgAct: Action = { type: 'allianceOrganize', faction: 'alliance', clearingId: c.id };
          if (tryCandidate(state, orgAct)) return orgAct;
        }
      }
      // Recruit at a base
      if (p.warriorsInSupply > 0) {
        for (const c of Object.values(state.clearings)) {
          if (c.buildings.some((b) => b.owner === 'alliance')) {
            const recAct: Action = { type: 'allianceRecruit', faction: 'alliance', clearingId: c.id };
            if (tryCandidate(state, recAct)) return recAct;
          }
        }
      }
      // Move from base to unsympathetic clearing
      for (const c of Object.values(state.clearings)) {
        if ((c.warriors.alliance ?? 0) >= 2) {
          for (const toId of getAdjacentClearings(state, c.id, 'alliance')) {
            const dest = state.clearings[toId];
            if (dest && !dest.tokens.some((t) => t.type === 'sympathy') && canMoveBetween(state, 'alliance', c.id, toId)) {
              const mvAct: Action = { type: 'move', faction: 'alliance', fromClearingId: c.id, toClearingId: toId, count: 1 };
              if (tryCandidate(state, mvAct)) return mvAct;
            }
          }
        }
      }
    }
  }
  return { type: 'endPhase', faction: 'alliance' };
}
