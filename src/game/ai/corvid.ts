// Heuristic AI: Corvid.
// Birdsong follows the Law's order (13.4): crafting (done by the generic AI before this) -> Flip -> Recruit.
import {
  ALL_CARDS,
} from '../cards';
import {
  getAdjacentClearings,
  getClearingSuits,
} from '../rules';
import type { Action, BaseSuit, FactionId, GameState, PlotType } from '../types';
import { tryCandidate } from '../ai';
import { corvidExposureBlocker } from '../factions/corvid';

function bestRecruitSuit(state: GameState): BaseSuit {
  const counts: Record<BaseSuit, number> = { fox: 0, rabbit: 0, mouse: 0 };
  for (const c of Object.values(state.clearings)) {
    for (const s of getClearingSuits(state, c.id)) if (s !== 'frog') counts[s] += 1;
  }
  return (['fox', 'rabbit', 'mouse'] as const).reduce((a, b) => (counts[b] > counts[a] ? b : a));
}

function chooseDaylightAction(state: GameState, p: GameState['players']['corvid']): Action | null {
  if (p.actionsRemaining <= 0) return null;
  // Place Plot where enough Corvid warriors
  const wCost = 1 + p.plotsPlacedThisTurn;
  const plotType = p.plotsInSupply[0];
  if (plotType) {
    for (const c of Object.values(state.clearings)) {
      if ((c.warriors.corvid ?? 0) >= wCost + 1 && !c.tokens.some((t) => t.type === 'plot')) {
        const plotAct: Action = { type: 'corvidPlot', faction: 'corvid', clearingId: c.id, plotType };
        if (tryCandidate(state, plotAct)) return plotAct;
      }
    }
  }
  // Move to clearing without plot
  for (const c of Object.values(state.clearings)) {
    if ((c.warriors.corvid ?? 0) >= 2 && c.tokens.some((t) => t.type === 'plot')) {
      const destId = getAdjacentClearings(state, c.id, 'corvid').find(
        (id) => !state.clearings[id]?.tokens.some((t) => t.type === 'plot'),
      );
      if (destId) {
        const mvAct: Action = { type: 'move', faction: 'corvid', fromClearingId: c.id, toClearingId: destId, count: 1 };
        if (tryCandidate(state, mvAct)) return mvAct;
      }
    }
  }
  return null;
}

export function chooseCorvidAction(state: GameState, p: GameState['players']['corvid']): Action {
  if (state.turnPhase === 'birdsong') {
    // Flip any facedown plot with a Corvid warrior
    if ((p.corvidBirdsongStep ?? 'craft') !== 'recruit') {
      for (const c of Object.values(state.clearings)) {
        if (
          (c.warriors.corvid ?? 0) > 0 &&
          c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp)
        ) {
          const flipAct: Action = { type: 'corvidFlipPlot', faction: 'corvid', clearingId: c.id };
          if (tryCandidate(state, flipAct)) return flipAct;
        }
      }
    }
    // Recruit once per turn
    if (!p.corvidRecruitedThisTurn && p.hand.length > 0 && p.warriorsInSupply > 0) {
      const cardId = p.hand.find((cid) => ALL_CARDS[cid]?.suit !== 'bird') ?? p.hand[0]!;
      const recAct: Action = { type: 'corvidRecruit', faction: 'corvid', cardId, chosenSuit: bestRecruitSuit(state) };
      if (tryCandidate(state, recAct)) return recAct;
    }
    return { type: 'endPhase', faction: 'corvid' };
  }

  if (state.turnPhase === 'daylight') {
    const act = chooseDaylightAction(state, p);
    if (act) return act;
  }

  if (state.turnPhase === 'evening') {
    // Exert when the draw would be wasted (full hand) and a plot can be placed.
    if (!p.exertedThisTurn && p.hand.length >= 5) {
      const exert: Action = { type: 'corvidExert', faction: 'corvid' };
      if (tryCandidate(state, exert)) return exert;
    }
    if (p.exertedThisTurn) {
      const act = chooseDaylightAction(state, p);
      if (act) return act;
    }
  }

  return { type: 'endPhase', faction: 'corvid' };
}

/**
 * Exposure helper for OTHER factions' AIs (13.2.4): returns a guess when an enemy of the
 * Corvids has a matching non-bird card to spare in a clearing with a facedown plot. Guesses
 * from public information only (face-up plots; the supply is face down). Not wired by default.
 */
export function chooseCorvidExposure(state: GameState, faction: FactionId): Action | null {
  const corvid = state.players.corvid;
  const p = state.players[faction];
  if (!corvid || !p || p.hand.length < 3) return null;
  const onMapDown: Record<PlotType, number> = { bomb: 2, snare: 2, extortion: 2, raid: 2 };
  for (const c of Object.values(state.clearings)) {
    for (const t of c.tokens) if (t.type === 'plot' && t.faceUp && t.plotType) onMapDown[t.plotType] -= 1;
  }
  const guess = (Object.keys(onMapDown) as PlotType[]).reduce((a, b) => (onMapDown[b] > onMapDown[a] ? b : a));
  for (const c of Object.values(state.clearings)) {
    if (corvidExposureBlocker(state, faction, c.id) !== null) continue;
    const cardId = p.hand.find((cid) => ALL_CARDS[cid]?.suit !== 'bird' && corvidExposureBlocker(state, faction, c.id, cid) === null);
    if (!cardId) continue;
    const act: Action = { type: 'corvidExposure', faction, clearingId: c.id, cardId, guessedPlot: guess };
    if (tryCandidate(state, act)) return act;
  }
  return null;
}
