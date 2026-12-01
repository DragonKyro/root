// Heuristic AI: Lizard.
// The Cult moves and battles only through Crusade (10.4.3.I); it never uses the generic Move/Battle.
import {
  ALL_CARDS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  areEnemies,
  canMoveBetween,
  cardMatchesClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  getAdjacentClearings,
  getClearingRuler,
  getClearingSuits,
  openBuildingSlots,
} from '../rules';
import type { Action, FactionId, GameState } from '../types';
import { tryCandidate } from '../ai';
import { conspiracyCost } from '../factions/lizard';

function chooseConspiracy(state: GameState, p: GameState['players']['lizard']): Action | null {
  const outcastClearings = Object.values(state.clearings).filter((c) => getClearingSuits(state, c.id).includes(p.outcastSuit));
  const tryAct = (a: Action) => (tryCandidate(state, a) ? a : null);

  // Sanctify an enemy building (scores and builds a garden)
  if (p.acolytes >= conspiracyCost(p, 'sanctify')) {
    for (const c of outcastClearings) {
      const b = c.buildings.find((x) => x.owner !== 'lizard' && areEnemies(state, 'lizard', x.owner));
      if (!b) continue;
      const act = tryAct({ type: 'lizardConspiracy', faction: 'lizard', kind: 'sanctify', clearingId: c.id, buildingId: b.id });
      if (act) return act;
    }
  }

  if (p.acolytes >= conspiracyCost(p, 'crusade')) {
    // Crusade: battle where the Cult outnumbers an enemy
    for (const c of outcastClearings) {
      const mine = c.warriors.lizard ?? 0;
      for (const f of state.factions) {
        if (f === 'lizard' || !canInitiateBattle(state, 'lizard', f, c.id)) continue;
        if (mine >= 2 && countFactionWarriorsInClearing(c, f) < mine) {
          const act = tryAct({ type: 'lizardConspiracy', faction: 'lizard', kind: 'crusade', clearingId: c.id, targetFaction: f });
          if (act) return act;
        }
      }
    }
    // Crusade: move out of a crowded Outcast clearing, battling at the destination if possible
    for (const c of outcastClearings) {
      const mine = c.warriors.lizard ?? 0;
      if (mine < 3) continue;
      for (const toId of getAdjacentClearings(state, c.id, 'lizard')) {
        if (!canMoveBetween(state, 'lizard', c.id, toId)) continue;
        const count = mine - 1;
        const dest = state.clearings[toId]!;
        const target: FactionId | undefined = state.factions.find(
          (f) => f !== 'lizard' && areEnemies(state, 'lizard', f) && countFactionPiecesInClearing(state, toId, f) > 0 && countFactionWarriorsInClearing(dest, f) < count,
        );
        const act = tryAct({ type: 'lizardConspiracy', faction: 'lizard', kind: 'crusade', clearingId: c.id, toClearingId: toId, count, targetFaction: target });
        if (act) return act;
      }
    }
  }

  // Convert an enemy warrior
  if (p.acolytes >= conspiracyCost(p, 'convert')) {
    for (const c of outcastClearings) {
      const enemyWarOwner = state.factions.find((f) => f !== 'lizard' && areEnemies(state, 'lizard', f) && (c.warriors[f] ?? 0) > 0);
      if (!enemyWarOwner) continue;
      const act = tryAct({ type: 'lizardConspiracy', faction: 'lizard', kind: 'convert', clearingId: c.id, targetFaction: enemyWarOwner });
      if (act) return act;
    }
  }
  return null;
}

export function chooseLizardAction(state: GameState, p: GameState['players']['lizard']): Action {
  if (state.turnPhase === 'birdsong') {
    const act = chooseConspiracy(state, p);
    if (act) return act;
    return { type: 'endPhase', faction: 'lizard' };
  }

  if (state.turnPhase === 'daylight') {
    for (const cardId of p.hand) {
      const card = ALL_CARDS[cardId]!;
      if (card.suit === 'bird') {
        const sacAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'sacrifice', cardId };
        if (tryCandidate(state, sacAct)) return sacAct;
        continue;
      }
      // Score if >= 2 gardens of this suit and not yet scored
      if (
        (card.suit === 'fox' || card.suit === 'rabbit' || card.suit === 'mouse') &&
        p.gardensBuilt[card.suit] >= 2 &&
        !p.scoredSuitsThisTurn.includes(card.suit)
      ) {
        const scAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'score', cardId };
        if (tryCandidate(state, scAct)) return scAct;
      }
      // Build garden where ruled
      for (const c of Object.values(state.clearings)) {
        if (cardMatchesClearing(state, card.suit, c.id, false) && getClearingRuler(state, c.id) === 'lizard' && openBuildingSlots(c, state) > 0) {
          const bldAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'build', cardId, clearingId: c.id };
          if (tryCandidate(state, bldAct)) return bldAct;
        }
      }
      // Recruit warrior
      for (const c of Object.values(state.clearings)) {
        if (cardMatchesClearing(state, card.suit, c.id, false)) {
          const recAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'recruit', cardId, clearingId: c.id };
          if (tryCandidate(state, recAct)) return recAct;
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'lizard' };
}
