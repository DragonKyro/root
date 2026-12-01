// Heuristic AI: Marquise.
import {
  ALL_CARDS,
  MARQUISE_BUILDING_COST,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  countConnectedWood,
  getAdjacentClearings,
  getClearingRuler,
  openBuildingSlots,
} from '../rules';
import type { Action, GameState } from '../types';
import { tryCandidate } from '../ai';

export function chooseMarquiseAction(state: GameState, p: GameState['players']['marquise']): Action {
  if (state.turnPhase === 'daylight') {
    if (p.actionsRemaining <= 0) {
      const birdCard = p.hand.find((cid) => ALL_CARDS[cid]?.suit === 'bird');
      if (birdCard) {
        const spendAct: Action = { type: 'marquiseSpendBird', faction: 'marquise', cardId: birdCard };
        if (tryCandidate(state, spendAct)) return spendAct;
      }
      return { type: 'endPhase', faction: 'marquise' };
    }

    // Build if possible
    for (const bType of ['sawmill', 'recruiter', 'workshop'] as const) {
      const builtCount =
        bType === 'sawmill' ? p.sawmillsBuilt : bType === 'workshop' ? p.workshopsBuilt : p.recruitersBuilt;
      if (builtCount >= 6) continue;
      const cost = MARQUISE_BUILDING_COST[builtCount]!;
      for (const c of Object.values(state.clearings)) {
        if (
          getClearingRuler(state, c.id) === 'marquise' &&
          openBuildingSlots(c, state) > 0 &&
          canPlaceInClearing(state, 'marquise', c.id) &&
          countConnectedWood(state, c.id) >= cost
        ) {
          const buildAct: Action = { type: 'marquiseBuild', faction: 'marquise', clearingId: c.id, buildingType: bType };
          if (tryCandidate(state, buildAct)) return buildAct;
        }
      }
    }

    // Recruit if not yet recruited and have supply
    if (!p.recruitedThisTurn && p.warriorsInSupply >= 2 && p.recruitersBuilt > 0) {
      const recAct: Action = { type: 'marquiseRecruit', faction: 'marquise' };
      if (tryCandidate(state, recAct)) return recAct;
    }

    // Overwork if close to next building cost
    if (p.woodInSupply > 0 && p.hand.length >= 2) {
      for (const c of Object.values(state.clearings)) {
        if (c.buildings.some((b) => b.owner === 'marquise' && b.type === 'sawmill')) {
          const matchCard = p.hand.find(
            (cid) => ALL_CARDS[cid]?.suit !== 'bird' && cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, false),
          );
          if (matchCard) {
            const owAct: Action = { type: 'marquiseOverwork', faction: 'marquise', clearingId: c.id, cardId: matchCard };
            if (tryCandidate(state, owAct)) return owAct;
          }
        }
      }
    }

    // Battle where Marquise has >= 2 warriors and enemy has buildings/tokens or weak warriors
    for (const c of Object.values(state.clearings)) {
      if ((c.warriors.marquise ?? 0) >= 2) {
        const enemy = state.factions.find((f) => f !== 'marquise' && canInitiateBattle(state, 'marquise', f, c.id));
        if (enemy) {
          const batAct: Action = { type: 'battle', faction: 'marquise', clearingId: c.id, defender: enemy };
          if (tryCandidate(state, batAct)) return batAct;
        }
      }
    }

    // Move from crowded clearing (>3 warriors)
    for (const c of Object.values(state.clearings)) {
      const w = c.warriors.marquise ?? 0;
      if (w >= 3) {
        for (const toId of getAdjacentClearings(state, c.id, 'marquise')) {
          if (canMoveBetween(state, 'marquise', c.id, toId)) {
            const mvAct: Action = {
              type: 'move',
              faction: 'marquise',
              fromClearingId: c.id,
              toClearingId: toId,
              count: w - 2,
            };
            if (tryCandidate(state, mvAct)) return mvAct;
          }
        }
      }
    }
  }
  return { type: 'endPhase', faction: 'marquise' };
}
