// Deterministic Heuristic AI for all 13 Root factions (+ Vagabond II).
import {
  ALL_CARDS,
} from './cards';
import { applyAction, canCraftCard } from './engine';
import type { Action, FactionId, GameState } from './types';
import { chooseMarquiseAction } from './ai/marquise';
import { chooseEyrieAction } from './ai/eyrie';
import { chooseAllianceAction } from './ai/alliance';
import { chooseVagabondAction } from './ai/vagabond';
import { chooseLizardAction } from './ai/lizard';
import { chooseRiverfolkAction, chooseRiverfolkServicePurchase } from './ai/riverfolk';
import { chooseDuchyAction } from './ai/duchy';
import { chooseCorvidAction, chooseCorvidExposure } from './ai/corvid';
import { chooseHundredsAction } from './ai/hundreds';
import { chooseKeepersAction } from './ai/keepers';
import { chooseDiasporaAction } from './ai/diaspora';
import { chooseCouncilAction } from './ai/council';
import { chooseKnavesAction } from './ai/knaves';
import { chooseHirelingAction } from './ai/hirelings';
import { chooseDominanceAction, choosePersistentCardUse } from './ai/coreCards';

export function tryCandidate(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}

export function chooseAction(state: GameState, faction: FactionId): Action | null {
  if (state.phase === 'gameOver') return null;

  // 1. Answer pending prompt if owned by this faction
  if (state.pendingPrompts.length > 0) {
    const prompt = state.pendingPrompts[0]!;
    if (prompt.faction !== faction) return null;
    const options = prompt.options ?? [];
    if (options.length === 0) return null;
    // Prefer non-bird card when discarding/paying, or first option for ambush/hireling
    const preferred =
      (prompt.defaultChoice ? options.find((o) => o.key === prompt.defaultChoice) : undefined) ??
      (prompt.kind === 'discardDownToFive' || prompt.kind === 'outragePayCard'
        ? options.find((o) => ALL_CARDS[o.key]?.suit !== 'bird') ?? options[0]!
        : options[0]!);
    return {
      type: 'answerPrompt',
      faction,
      choice: preferred.key,
    };
  }

  const activeFaction = state.factions[state.activePlayerIndex];
  if (activeFaction !== faction) return null;
  const p = state.players[faction]!;
  // Clockwork bots run themselves (Law of Rootbotics); endPhase only re-drives a stuck bot turn.
  if (p.seatKind === 'bot') return { type: 'endPhase', faction };

  // 1b. Hireling actions (Appendix H; start-of-Birdsong ones must come first) — hirelings agent, see src/game/ai/hirelings.ts
  const hirelingAct = chooseHirelingAction(state, faction);
  if (hirelingAct) return hirelingAct;

  // 1c. "At start of" a phase comes before everything else (1.4.1): Riverfolk services at the start
  // of Birdsong (11.2.6) and start-of-phase crafted cards (Saboteurs, Command Warren, Cobbler, ...).
  if (state.turnPhase === 'birdsong') {
    const buy = chooseRiverfolkServicePurchase(state, faction);
    if (buy && tryCandidate(state, buy)) return buy;
  }
  const startCardAct = choosePersistentCardUse(state, faction, 'start');
  if (startCardAct && tryCandidate(state, startCardAct)) return startCardAct;

  // 2. Always craft any craftable card first if legal in this phase
  for (const cardId of p.hand) {
    if (canCraftCard(state, faction, cardId)) {
      const candidate: Action = { type: 'craftCard', faction, cardId };
      if (tryCandidate(state, candidate)) return candidate;
    }
  }

  // 3. Other crafted persistent cards (Royal Claim, Tax Collector, ...) and dominance cards
  const cardAct = choosePersistentCardUse(state, faction, 'rest');
  if (cardAct && tryCandidate(state, cardAct)) return cardAct;
  const domAct = chooseDominanceAction(state, faction);
  if (domAct && tryCandidate(state, domAct)) return domAct;

  // 3b. Corvid Exposure (13.2.4) by an enemy of the Corvids on its own turn.
  if (faction !== 'corvid') {
    const expose = chooseCorvidExposure(state, faction);
    if (expose && tryCandidate(state, expose)) return expose;
  }

  // 4. Faction-specific phase logic
  switch (faction) {
    case 'marquise':
      return chooseMarquiseAction(state, p);
    case 'eyrie':
      return chooseEyrieAction(state, p);
    case 'alliance':
      return chooseAllianceAction(state, p);
    case 'vagabond':
    case 'vagabond2':
      return chooseVagabondAction(state, p);
    case 'lizard':
      return chooseLizardAction(state, p);
    case 'riverfolk':
      return chooseRiverfolkAction(state, p);
    case 'duchy':
      return chooseDuchyAction(state, p);
    case 'corvid':
      return chooseCorvidAction(state, p);
    case 'hundreds':
      return chooseHundredsAction(state, p);
    case 'keepers':
      return chooseKeepersAction(state, p);
    case 'diaspora':
      return chooseDiasporaAction(state, p);
    case 'council':
      return chooseCouncilAction(state, p);
    case 'knaves':
      return chooseKnavesAction(state, p);
  }
}
