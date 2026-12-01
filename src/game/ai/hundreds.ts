// Heuristic AI: Lord of the Hundreds.
import {
  ALL_CARDS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  canMoveBetween,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  getAdjacentClearings,
  getClearingRuler,
  openBuildingSlots,
} from '../rules';
import { validHundredsMoods } from '../factions/hundreds';
import type { Action, FactionId, GameState, MoodId } from '../types';
import { tryCandidate } from '../ai';

const MOOD_PREFERENCE: MoodId[] = ['wrathful', 'rowdy', 'stubborn', 'relentless', 'jubilant', 'bitter', 'grandiose', 'lavish'];

function warlordClearingId(state: GameState): number | null {
  return Object.values(state.clearings).find((c) => c.warlord)?.id ?? null;
}

function battleTargets(state: GameState, clearingId: number): FactionId[] {
  return state.factions.filter((f) => f !== 'hundreds' && canInitiateBattle(state, 'hundreds', f, clearingId));
}

/** One Command the Hundreds action (build, else spread warriors), or null. */
function chooseCommand(state: GameState, p: GameState['players']['hundreds']): Action | null {
  if (p.commandRemaining <= 0) return null;
  if (p.strongholdsBuilt < 6) {
    for (const c of Object.values(state.clearings)) {
      if (getClearingRuler(state, c.id) === 'hundreds' && openBuildingSlots(c, state) > 0) {
        const cardId = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
        if (cardId) {
          const bldAct: Action = { type: 'hundredsBuild', faction: 'hundreds', clearingId: c.id, cardId };
          if (tryCandidate(state, bldAct)) return bldAct;
        }
      }
    }
  }
  // Spread warriors to oppress empty clearings
  for (const c of Object.values(state.clearings)) {
    if ((c.warriors.hundreds ?? 0) >= 3) {
      for (const toId of getAdjacentClearings(state, c.id, 'hundreds')) {
        if ((state.clearings[toId]!.warriors.hundreds ?? 0) === 0 && canMoveBetween(state, 'hundreds', c.id, toId)) {
          const mvAct: Action = { type: 'move', faction: 'hundreds', fromClearingId: c.id, toClearingId: toId, count: 2 };
          if (tryCandidate(state, mvAct)) return mvAct;
        }
      }
    }
  }
  return null;
}

/** One Advance the Warlord action (battle here, else move next to enemies and battle), or null. */
function chooseAdvance(state: GameState, p: GameState['players']['hundreds']): Action | null {
  if (p.advanceRemaining <= 0) return null;
  const wId = warlordClearingId(state);
  if (wId === null) return null;
  const warlordC = state.clearings[wId]!;
  const here = battleTargets(state, wId)[0];
  if (here) {
    const advAct: Action = { type: 'hundredsAdvance', faction: 'hundreds', defender: here };
    if (tryCandidate(state, advAct)) return advAct;
  }
  for (const toId of getAdjacentClearings(state, wId, 'hundreds')) {
    if (!canMoveBetween(state, 'hundreds', wId, toId)) continue;
    const def = state.factions.find(
      (f) => f !== 'hundreds' && countFactionWarriorsInClearing(state.clearings[toId]!, f) > 0,
    );
    if (!def) continue;
    const advAct: Action = {
      type: 'hundredsAdvance',
      faction: 'hundreds',
      toClearingId: toId,
      moveCount: Math.max(0, (warlordC.warriors.hundreds ?? 0) - 1),
      defender: def,
    };
    if (tryCandidate(state, advAct)) return advAct;
  }
  return null;
}

export function chooseHundredsAction(state: GameState, p: GameState['players']['hundreds']): Action {
  if (state.turnPhase === 'birdsong') {
    if (!p.moodChosenThisTurn) {
      const valid = validHundredsMoods(p);
      const pick = MOOD_PREFERENCE.find((m) => valid.includes(m)) ?? valid[0];
      if (pick) {
        const mAct: Action = { type: 'hundredsChooseMood', faction: 'hundreds', mood: pick };
        if (tryCandidate(state, mAct)) return mAct;
      }
    }
    // Lavish window: keep the Hoard (it drives Command and Prowess)
    return { type: 'endPhase', faction: 'hundreds' };
  }

  if (state.turnPhase === 'daylight') {
    // 14.7.5 Relentless bonus: battle again in the warlord's clearing if possible
    if (p.relentlessBonusStep) {
      const wId = warlordClearingId(state);
      const def = wId !== null ? battleTargets(state, wId)[0] : undefined;
      if (def) {
        const bonus: Action = { type: 'hundredsAdvance', faction: 'hundreds', defender: def, relentless: true };
        if (tryCandidate(state, bonus)) return bonus;
      }
    }
    // 14.5 Command then Advance (Grandiose: Advance then Command)
    const steps = p.mood === 'grandiose' ? [chooseAdvance, chooseCommand] : [chooseCommand, chooseAdvance];
    for (const step of steps) {
      const act = step(state, p);
      if (act) return act;
    }
  }

  if (state.turnPhase === 'evening') {
    if (p.mobsInSupply > 0 && p.hand.length > 0) {
      for (const c of Object.values(state.clearings)) {
        if (
          countFactionWarriorsInClearing(c, 'hundreds') > 0 &&
          !c.tokens.some((t) => t.type === 'mob') &&
          (c.buildings.some((b) => b.owner !== 'hundreds') || c.ruinItems.length > 0)
        ) {
          const cardId = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
          if (cardId) {
            const incAct: Action = { type: 'hundredsIncite', faction: 'hundreds', clearingId: c.id, cardId };
            if (tryCandidate(state, incAct)) return incAct;
          }
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'hundreds' };
}
