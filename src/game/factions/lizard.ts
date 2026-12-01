// Lizard Cult: faction actions and phase hooks (split out of engine.ts).
// The Cult has no generic Move/Battle (no payForMove/payForBattle hooks): it moves and battles
// only through the Crusade conspiracy (10.4.3.I).
import {
  ALL_CARDS,
  FACTIONS,
  LIZARD_GARDEN_SCORE_VP,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  discardCard,
  drawCards,
  getClearingBaseSuit,
  getClearingRuler,
  getClearingSuits,
  isGovernorBlocking,
  openBuildingSlots,
  removeBuildingFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
} from '../rules';
import type {
  Action,
  BaseSuit,
  GameState,
  PlayerState,
} from '../types';
import {
  checkHandLimitAndEndTurn,
  moveWarriors,
} from '../engine';
import type { FactionModule } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

const isBaseSuit = (s: string | undefined): s is BaseSuit => s === 'fox' || s === 'rabbit' || s === 'mouse';

/** Conspiracy cost (10.4.3): Crusade/Convert 2, Sanctify 3; one fewer if the Outcast is Hated. */
export function conspiracyCost(p: PlayerState, kind: 'crusade' | 'convert' | 'sanctify'): number {
  const base = kind === 'sanctify' ? 3 : 2;
  return p.outcastHated ? base - 1 : base;
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === LIZARD CULT ===
    case 'lizardConspiracy': {
      if (action.faction !== 'lizard' || state.turnPhase !== 'birdsong') {
        throw new Error('Lizard Cult performs Conspiracies in Birdsong (10.4.3).');
      }
      const c = state.clearings[action.clearingId];
      if (!c || !getClearingSuits(state, action.clearingId).includes(p.outcastSuit)) {
        throw new Error(`Conspiracies can only be performed in ${p.outcastSuit} (Outcast) clearings (10.4.3).`);
      }
      if (action.kind !== 'crusade' && isGovernorBlocking(state, 'lizard', action.clearingId)) {
        throw new Error('A Governing assembly prevents replacing pieces there (17.2.3).');
      }
      const cost = conspiracyCost(p, action.kind);
      if (p.acolytes < cost) throw new Error(`Need ${cost} acolytes for ${action.kind}.`);
      // Spend acolytes, returning them to the supply (validation below throws on the cloned state).
      p.acolytes -= cost;
      p.warriorsInSupply += cost;

      if (action.kind === 'crusade') {
        // 10.4.3.I Battle in an Outcast clearing, or move (at least one warrior) from an Outcast
        // clearing and then, if you wish, battle in the destination.
        if (action.toClearingId !== undefined) {
          const avail = c.warriors.lizard ?? 0;
          const count = action.count ?? 1;
          if (!Number.isInteger(count) || count < 1 || count > avail) {
            throw new Error(`Crusade: move 1 to ${avail} warrior(s) from clearing ${c.id} (4.2).`);
          }
          if (!canMoveBetween(state, 'lizard', c.id, action.toClearingId, { useFerry: action.useFerry })) {
            throw new Error(`Crusade: cannot move from clearing ${c.id} to ${action.toClearingId} (check paths and rule).`);
          }
          if (action.targetFaction) {
            // Checked again after the move; this early check gives a clear error before moving.
            const dest = state.clearings[action.toClearingId];
            if (!dest || !areEnemies(state, 'lizard', action.targetFaction)) throw new Error('Crusade: invalid battle target.');
          }
          moveWarriors(state, 'lizard', c.id, action.toClearingId, count, { useFerry: action.useFerry, reason: 'Crusade' });
          if (action.targetFaction) {
            if (!canInitiateBattle(state, 'lizard', action.targetFaction, action.toClearingId)) {
              throw new Error(`Crusade: cannot battle ${FACTIONS[action.targetFaction].shortName} in clearing ${action.toClearingId}.`);
            }
            startBattle(state, action.toClearingId, 'lizard', action.targetFaction);
          }
        } else {
          if (!action.targetFaction || !canInitiateBattle(state, 'lizard', action.targetFaction, c.id)) {
            throw new Error('Crusade: choose an enemy to battle in this Outcast clearing, or a destination to move to.');
          }
          addLog(state, 'lizard', `Crusade! Battling ${FACTIONS[action.targetFaction].shortName} in clearing ${c.id}.`);
          startBattle(state, c.id, 'lizard', action.targetFaction);
        }
      } else if (action.kind === 'convert') {
        // 10.4.3.II Replace an enemy warrior with a Cult warrior (must be able to remove and place).
        const target = action.targetFaction;
        if (
          !target ||
          target === 'lizard' ||
          !areEnemies(state, 'lizard', target) ||
          (c.warriors[target] ?? 0) <= 0 ||
          p.warriorsInSupply <= 0 ||
          !canPlaceInClearing(state, 'lizard', action.clearingId)
        ) {
          throw new Error('Convert: choose an enemy warrior in this Outcast clearing that you can replace (10.4.3.II).');
        }
        removeWarriorsFromClearing(state, action.clearingId, target, 1, 'lizard');
        c.warriors.lizard = (c.warriors.lizard ?? 0) + 1;
        p.warriorsInSupply -= 1;
        addLog(state, 'lizard', `Convert! Replaced a ${FACTIONS[target].shortName} warrior in clearing ${action.clearingId}.`);
      } else if (action.kind === 'sanctify') {
        // 10.4.3.III Replace an enemy building with a garden of the OUTCAST suit.
        const gSuit = p.outcastSuit;
        const bIdx = c.buildings.findIndex(
          (b) =>
            (action.buildingId ? b.id === action.buildingId : b.owner === (action.targetFaction ?? b.owner)) &&
            b.owner !== 'lizard' &&
            areEnemies(state, 'lizard', b.owner),
        );
        if (bIdx < 0 || p.gardensBuilt[gSuit] >= 5 || !canPlaceInClearing(state, 'lizard', action.clearingId)) {
          throw new Error(`Sanctify: choose an enemy building here and have a ${gSuit} garden available (10.4.3.III).`);
        }
        const removed = removeBuildingFromClearing(state, action.clearingId, bIdx, 'lizard', false);
        if (!removed) throw new Error('Sanctify: that building cannot be removed.');
        c.buildings.push({
          id: `lizard_garden_${action.clearingId}_${state.log.length}`,
          owner: 'lizard',
          type: `garden_${gSuit}`,
        });
        p.gardensBuilt[gSuit] += 1;
        addLog(state, 'lizard', `Sanctify! Replaced a ${removed} with a ${gSuit} garden in clearing ${action.clearingId}.`);
      }
      break;
    }

    case 'lizardRitual': {
      if (action.faction !== 'lizard' || state.turnPhase !== 'daylight') {
        throw new Error('Lizard Cult performs Rituals in Daylight.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');

      if (action.kind === 'sacrifice') {
        if (card.suit !== 'bird') throw new Error('Sacrifice requires revealing a Bird card (10.5.4).');
        if (p.warriorsInSupply <= 0) throw new Error('No warriors in supply to place in Acolytes.');
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
        p.warriorsInSupply -= 1;
        p.acolytes += 1;
        addLog(state, 'lizard', `Ritual [Sacrifice]: Revealed ${card.name} to gain +1 Acolyte (${p.acolytes} total).`);
        break;
      }

      // 10.2.2 Hatred of Birds: Bird cards are not wild for Cult rituals!
      if (card.suit === 'bird') {
        throw new Error('Hatred of Birds: Bird cards are not wild for Cult rituals (10.2.2).');
      }

      if (action.kind === 'build') {
        const cid = action.clearingId ?? 0;
        const c = state.clearings[cid];
        // 10.5.1 The garden's printed suit matches the clearing's suit (the revealed card's suit in multi-suit clearings).
        const gSuit: BaseSuit = isBaseSuit(card.suit) ? card.suit : getClearingBaseSuit(state, cid);
        if (
          !c ||
          !isBaseSuit(card.suit) ||
          getClearingRuler(state, cid) !== 'lizard' ||
          !cardMatchesClearing(state, card.suit, cid, false) ||
          openBuildingSlots(c, state) <= 0 ||
          p.gardensBuilt[gSuit] >= 5 ||
          !canPlaceInClearing(state, 'lizard', cid)
        ) {
          throw new Error('Cannot Build a garden in that clearing.');
        }
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
        c.buildings.push({
          id: `lizard_garden_${cid}_${state.log.length}`,
          owner: 'lizard',
          type: `garden_${gSuit}`,
        });
        p.gardensBuilt[gSuit] += 1;
        addLog(state, 'lizard', `Ritual [Build]: Built a ${gSuit} garden in clearing ${cid}.`);
      } else if (action.kind === 'recruit') {
        const cid = action.clearingId ?? 0;
        const c = state.clearings[cid];
        if (
          !c ||
          !cardMatchesClearing(state, card.suit, cid, false) ||
          p.warriorsInSupply <= 0 ||
          !canPlaceInClearing(state, 'lizard', cid)
        ) {
          throw new Error('Cannot Recruit in that clearing.');
        }
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
        c.warriors.lizard = (c.warriors.lizard ?? 0) + 1;
        p.warriorsInSupply -= 1;
        addLog(state, 'lizard', `Ritual [Recruit]: Placed 1 warrior in clearing ${cid}.`);
      } else if (action.kind === 'score') {
        if (card.suit !== 'fox' && card.suit !== 'rabbit' && card.suit !== 'mouse') {
          throw new Error('Can only Score fox, rabbit, or mouse gardens.');
        }
        if (p.scoredSuitsThisTurn.includes(card.suit)) {
          throw new Error(`Already scored ${card.suit} gardens this turn.`);
        }
        const gCount = p.gardensBuilt[card.suit];
        if (gCount <= 0) throw new Error(`No ${card.suit} gardens on the map.`);
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        discardCard(state, action.cardId);
        p.scoredSuitsThisTurn.push(card.suit);
        const vp = LIZARD_GARDEN_SCORE_VP[gCount]!;
        scoreVp(state, 'lizard', vp, `${gCount} ${card.suit} Garden(s)`);
      }
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 10.3 Faction Setup: starting corner, garden, warriors, Outcast (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(state: GameState, p: PlayerState): void {
  // 10.4.1 Adjust Outcast from Lost Souls (ignoring birds)
  const counts: Record<BaseSuit, number> = { fox: 0, rabbit: 0, mouse: 0 };
  for (const cid of state.lostSoulsPile) {
    const s = ALL_CARDS[cid]?.suit;
    if (s === 'fox' || s === 'rabbit' || s === 'mouse') {
      counts[s] += 1;
    }
  }
  const maxCount = Math.max(counts.fox, counts.rabbit, counts.mouse);
  const topSuits = (['fox', 'rabbit', 'mouse'] as const).filter(
    (s) => counts[s] === maxCount && maxCount > 0,
  );
  if (topSuits.length === 1) {
    const newSuit = topSuits[0]!;
    if (p.outcastSuit === newSuit) {
      p.outcastHated = true;
    } else {
      p.outcastSuit = newSuit;
      p.outcastHated = false;
    }
  } else {
    p.outcastHated = true;
  }
  // 10.4.2 Discard Lost Souls to discard pile
  for (const cid of state.lostSoulsPile) {
    discardCard(state, cid, true);
  }
  state.lostSoulsPile = [];
  addLog(
    state,
    'lizard',
    `Birdsong: Outcast is now ${p.outcastHated ? 'HATED ' : ''}${p.outcastSuit.toUpperCase()}.`,
  );
}

function daylight(_state: GameState, p: PlayerState): void {
  p.scoredSuitsThisTurn = [];
}

function evening(_state: GameState, p: PlayerState): void {
  // 10.6.1 Return revealed cards to hand
  p.hand.push(...p.revealedCards);
  p.revealedCards = [];
}

function endEvening(state: GameState, p: PlayerState): void {
  const bonusDraws =
    Number(p.gardensBuilt.fox >= 2) +
    Number(p.gardensBuilt.rabbit >= 2) +
    Number(p.gardensBuilt.mouse >= 2);
  drawCards(state, 'lizard', 1 + bonusDraws);
  checkHandLimitAndEndTurn(state, 'lizard');
}

export const lizardModule: FactionModule = { applyAction, setup, birdsong, daylight, evening, endEvening };
