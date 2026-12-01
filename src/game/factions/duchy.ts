// Underground Duchy: faction actions and phase hooks (split out of engine.ts).
//
// The Burrow (12.2.2) is the virtual clearing BURROW_ID (= 0, see rules.ts): it is not stored in
// state.clearings; its warriors are `p.burrowWarriors`. Moves into/out of it (generic Move,
// Marshal, Brigadier, Dig) go through canMoveBetween + moveWarriors, which are Burrow-aware.
import {
  ALL_CARDS,
  DUCHY_MINISTERS,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import {
  BURROW_ID,
  addLog,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  discardCard,
  discardRandomCardFromHand,
  drawCards,
  getClearingRuler,
  getClearingSuits,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  openBuildingSlots,
  removeTokenFromClearing,
  returnSwayedMinister,
  scoreVp,
  warriorsAt,
} from '../rules';
import type {
  Action,
  FactionId,
  GameState,
  MinisterId,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  moveWarriors,
} from '../engine';
import type { FactionModule, MoveAction, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

type DuchyStep = NonNullable<PlayerState['duchyDaylightStep']>;
const STEP_ORDER: Record<DuchyStep, number> = { assembly: 0, parliament: 1, sway: 2 };
type MinisterAction = Extract<Action, { type: 'duchyMinister' }>;

/** 12.5 Daylight steps in order: Assembly -> Parliament -> Sway. Entering a later step locks earlier ones. */
function enterStep(p: PlayerState, step: DuchyStep, what: string): void {
  const cur = p.duchyDaylightStep ?? 'assembly';
  if (STEP_ORDER[cur] > STEP_ORDER[step]) {
    throw new Error(`${what} is not allowed now: the Duchy's Daylight is Assembly, then Parliament, then Sway (12.5).`);
  }
  p.duchyDaylightStep = step;
}

function assertDuchyDaylight(state: GameState, faction: FactionId, what: string): void {
  if (faction !== 'duchy' || state.turnPhase !== 'daylight') throw new Error(`The Duchy ${what} in Daylight (12.5).`);
}

/** Assembly action (12.5.1): up to two per turn. */
function useAssemblyAction(state: GameState, p: PlayerState, what: string): void {
  if (state.turnPhase !== 'daylight') throw new Error(`The Duchy can ${what} only in Daylight (12.5.1).`);
  enterStep(p, 'assembly', `Assembly (${what})`);
  if (p.actionsRemaining <= 0) throw new Error('No Assembly actions remaining (12.5.1: up to two).');
  p.brigadierPending = null;
  p.actionsRemaining -= 1;
}

/**
 * 12.5.3.II Sway: each revealed card needs its own clearing with a Duchy piece matching its
 * suit (birds are wild). Bipartite matching of cards to such clearings.
 */
export function canRevealForSway(state: GameState, cardIds: string[]): boolean {
  const pieceClearings = Object.values(state.clearings)
    .filter((c) => hasFactionPieceInClearing(state, 'duchy', c.id))
    .map((c) => getClearingSuits(state, c.id));
  const suits = cardIds.map((cid) => ALL_CARDS[cid]?.suit);
  if (suits.some((s) => !s)) return false;
  // Non-birds first: they are the constrained ones.
  const order = suits.map((s, i) => ({ s: s!, i })).sort((a, b) => Number(a.s === 'bird') - Number(b.s === 'bird'));
  const used = new Array(pieceClearings.length).fill(false);
  const place = (k: number): boolean => {
    if (k === order.length) return true;
    const s = order[k]!.s;
    for (let j = 0; j < pieceClearings.length; j++) {
      if (used[j]) continue;
      if (s === 'bird' || pieceClearings[j]!.includes(s as never)) {
        used[j] = true;
        if (place(k + 1)) return true;
        used[j] = false;
      }
    }
    return false;
  };
  return place(0);
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === UNDERGROUND DUCHY ===
    case 'duchyBuild': {
      assertDuchyDaylight(state, action.faction, 'builds');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        getClearingRuler(state, c.id) !== 'duchy' ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        openBuildingSlots(c, state) <= 0 ||
        !canPlaceInClearing(state, 'duchy', c.id)
      ) {
        throw new Error('Build: reveal a card matching a clearing you rule with an open building slot (12.5.1.I).');
      }
      if (
        (action.buildingType === 'citadel' && p.citadelsBuilt >= 3) ||
        (action.buildingType === 'market' && p.marketsBuilt >= 3)
      ) {
        throw new Error(`All 3 ${action.buildingType}s are already built.`);
      }
      useAssemblyAction(state, p, 'Build');
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.revealedCards.push(action.cardId);
      c.buildings.push({
        id: `duchy_${action.buildingType}_${c.id}_${state.log.length}`,
        owner: 'duchy',
        type: action.buildingType,
      });
      if (action.buildingType === 'citadel') p.citadelsBuilt += 1;
      else p.marketsBuilt += 1;
      addLog(state, 'duchy', `Assembly [Build]: Revealed ${card.name} to build a ${action.buildingType} in clearing ${c.id}.`);
      break;
    }

    case 'duchyRecruit': {
      assertDuchyDaylight(state, action.faction, 'recruits');
      if (p.warriorsInSupply <= 0) throw new Error('No Duchy warriors in supply.');
      useAssemblyAction(state, p, 'Recruit');
      p.burrowWarriors += 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'duchy', `Assembly [Recruit]: Placed 1 warrior in the Burrow (${p.burrowWarriors} total).`);
      break;
    }

    case 'duchyDig': {
      assertDuchyDaylight(state, action.faction, 'digs');
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        c.tokens.some((t) => t.type === 'tunnel') ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        !canPlaceInClearing(state, 'duchy', c.id)
      ) {
        throw new Error('Dig: spend a card matching a clearing without a tunnel (12.5.1.V).');
      }
      if (p.burrowWarriors <= 0) throw new Error('Dig moves at least one warrior from the Burrow, which is empty (12.5.1.V).');
      const maxMove = Math.min(4, p.burrowWarriors);
      if (!Number.isInteger(action.count) || action.count < 1 || action.count > maxMove) {
        throw new Error(`Dig moves 1 to ${maxMove} warrior(s) from the Burrow (12.5.1.V).`);
      }
      if (action.removeTunnelClearingId !== undefined && p.tunnelsInSupply > 0) {
        throw new Error('You may remove a tunnel only when all three tunnels are on the map (12.2.4).');
      }
      useAssemblyAction(state, p, 'Dig');
      if (p.tunnelsInSupply <= 0) {
        // 12.2.4: all three tunnels are on the map, so one must be removed first.
        const oldCid =
          action.removeTunnelClearingId ??
          Object.values(state.clearings)
            .filter((cl) => cl.tokens.some((t) => t.type === 'tunnel' && t.owner === 'duchy') && !isGovernorBlocking(state, 'duchy', cl.id))
            .sort((a, b) => (a.warriors.duchy ?? 0) - (b.warriors.duchy ?? 0))[0]?.id;
        const oldC = oldCid !== undefined ? state.clearings[oldCid] : undefined;
        const tIdx = oldC ? oldC.tokens.findIndex((t) => t.type === 'tunnel' && t.owner === 'duchy') : -1;
        if (!oldC || tIdx < 0) throw new Error('Choose a clearing with one of your tunnels to remove (12.2.4).');
        if (isGovernorBlocking(state, 'duchy', oldC.id)) {
          throw new Error('A Governing assembly prevents removing that tunnel (17.2.3).');
        }
        removeTokenFromClearing(state, oldC.id, tIdx, null);
        addLog(state, 'duchy', `Assembly [Dig]: Removed the tunnel in clearing ${oldC.id}.`);
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.tokens.push({
        id: `tunnel_${c.id}_${state.log.length}`,
        owner: 'duchy',
        type: 'tunnel',
      });
      p.tunnelsInSupply -= 1;
      addLog(state, 'duchy', `Assembly [Dig]: Spent ${card.name} to place a tunnel in clearing ${c.id}.`);
      moveWarriors(state, 'duchy', BURROW_ID, c.id, action.count, { reason: 'Assembly [Dig]' });
      break;
    }

    case 'duchyMinister': {
      assertDuchyDaylight(state, action.faction, 'acts with ministers');
      enterStep(p, 'parliament', 'Parliament');
      const pending = p.brigadierPending;
      const isSecondBrigadierStep = Boolean(pending && pending.minister === action.ministerId);
      if (!isSecondBrigadierStep) {
        p.brigadierPending = null;
        if (!p.swayedMinisters.includes(action.ministerId) || p.usedMinistersThisTurn.includes(action.ministerId)) {
          throw new Error('That minister is not swayed or has already acted this turn (12.5.2).');
        }
      }
      executeDuchyMinisterAction(state, p, action, isSecondBrigadierStep);
      if (!isSecondBrigadierStep) p.usedMinistersThisTurn.push(action.ministerId);
      break;
    }

    case 'duchySway': {
      assertDuchyDaylight(state, action.faction, 'sways');
      enterStep(p, 'sway', 'Sway');
      p.brigadierPending = null;
      if (p.swayedThisTurn) throw new Error('Can only Sway one minister per turn (12.5.3).');
      if (p.swayedMinisters.includes(action.ministerId)) throw new Error('Minister is already swayed.');
      const minDef = DUCHY_MINISTERS[action.ministerId];
      if (!minDef) throw new Error('Unknown minister.');
      if (p.crownsRemaining[minDef.rank] <= 0) {
        throw new Error(`No ${minDef.rank} crowns remaining (12.5.3.I).`);
      }
      if (action.cardIds.length !== minDef.cardsRequired || new Set(action.cardIds).size !== action.cardIds.length) {
        throw new Error(`${minDef.name} requires revealing ${minDef.cardsRequired} different cards (12.5.3.II).`);
      }
      for (const cid of action.cardIds) {
        if (!p.hand.includes(cid)) throw new Error('Card not in hand.');
      }
      if (!canRevealForSway(state, action.cardIds)) {
        throw new Error(
          'Each revealed card needs its own clearing with a Duchy piece matching its suit (12.5.3.II).',
        );
      }
      for (const cid of action.cardIds) {
        p.hand.splice(p.hand.indexOf(cid), 1);
        p.revealedCards.push(cid);
      }
      p.swayedMinisters.push(action.ministerId);
      p.crownsRemaining[minDef.rank] -= 1;
      p.swayedThisTurn = true;
      addLog(state, 'duchy', `Swayed ${minDef.name} (${minDef.rank})!`);
      scoreVp(state, 'duchy', minDef.crownVp, `Swayed ${minDef.name}`);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 12.3 Faction Setup: surface in a corner (choice via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(state: GameState, p: PlayerState): void {
  // 12.4 Place one warrior, plus one per uncovered warrior icon, in the Burrow
  const recruitCount = Math.min(p.warriorsInSupply, 1 + p.citadelsBuilt);
  p.burrowWarriors += recruitCount;
  p.warriorsInSupply -= recruitCount;
  if (recruitCount > 0) {
    addLog(state, 'duchy', `Birdsong: Recruited ${recruitCount} warrior(s) into the Burrow (${p.burrowWarriors} total).`);
  }
  // Leave a window when something optional remains (e.g. buying Riverfolk services, 11.2.6).
  advancePhaseUnlessOptional(state, 'daylight');
}

function daylight(_state: GameState, p: PlayerState): void {
  p.actionsRemaining = 2;
  p.usedMinistersThisTurn = [];
  p.swayedThisTurn = false;
  p.duchyDaylightStep = 'assembly';
  p.brigadierPending = null;
}

function endDaylight(_state: GameState, p: PlayerState): boolean {
  p.brigadierPending = null;
  return false;
}

function evening(state: GameState, p: PlayerState): void {
  p.brigadierPending = null;
  // 12.6.1 Discard revealed bird cards and return others to hand
  for (const cid of p.revealedCards) {
    if (ALL_CARDS[cid]?.suit === 'bird') discardCard(state, cid);
    else p.hand.push(cid);
  }
  p.revealedCards = [];
}

function endEvening(state: GameState, p: PlayerState): void {
  const bonusDraws = p.marketsBuilt;
  drawCards(state, 'duchy', 1 + bonusDraws);
  checkHandLimitAndEndTurn(state, 'duchy');
}

/** A minister's move (Marshal / Brigadier): a normal move (4.2), Burrow-aware. */
function ministerMove(state: GameState, action: MinisterAction, label: string): void {
  const from = action.clearingId;
  const to = action.toClearingId;
  if (from === undefined || to === undefined || !canMoveBetween(state, 'duchy', from, to, { useFerry: action.useFerry })) {
    throw new Error(`${label}: cannot move between those clearings (check paths, tunnels and rule).`);
  }
  const avail = warriorsAt(state, 'duchy', from);
  const count = action.count ?? avail;
  if (!Number.isInteger(count) || count < 1 || count > avail) {
    throw new Error(`${label}: move 1 to ${avail} warrior(s) from that clearing (4.2).`);
  }
  moveWarriors(state, 'duchy', from, to, count, { useFerry: action.useFerry, reason: `Parliament [${label}]` });
}

/** A minister's battle (Captain / Brigadier). */
function ministerBattle(state: GameState, action: MinisterAction, label: string): void {
  if (action.clearingId === undefined || !action.defender || !canInitiateBattle(state, 'duchy', action.defender, action.clearingId)) {
    throw new Error(`${label}: cannot battle that faction there.`);
  }
  startBattle(state, action.clearingId, 'duchy', action.defender);
}

function executeDuchyMinisterAction(state: GameState, p: PlayerState, action: MinisterAction, isSecondBrigadierStep: boolean): void {
  let effective: MinisterId = action.ministerId;
  if (action.ministerId === 'mayor') {
    if (isSecondBrigadierStep) {
      effective = 'brigadier';
    } else {
      // Mayor: take the action of any swayed noble or squire (not a lord, not itself).
      const copied = action.copiedMinister;
      if (!copied) throw new Error('Mayor: choose a swayed noble or squire whose action to take.');
      if (copied === 'mayor' || !p.swayedMinisters.includes(copied) || DUCHY_MINISTERS[copied]?.rank === 'lord') {
        throw new Error('Mayor can only take the action of another swayed noble or squire.');
      }
      effective = copied;
    }
  }
  const label = action.ministerId === 'mayor' ? `Mayor as ${DUCHY_MINISTERS[effective].name}` : DUCHY_MINISTERS[effective].name;

  switch (effective) {
    case 'foremole': {
      // Reveal any card to place a citadel or market in any clearing (matching or not) you rule.
      const c = action.clearingId !== undefined ? state.clearings[action.clearingId] : undefined;
      const cardId = action.cardIds?.[0] ?? p.hand[0];
      const bType = action.buildingType ?? (p.marketsBuilt < 3 ? 'market' : 'citadel');
      if (
        !c ||
        !cardId ||
        !p.hand.includes(cardId) ||
        getClearingRuler(state, c.id) !== 'duchy' ||
        openBuildingSlots(c, state) <= 0 ||
        !canPlaceInClearing(state, 'duchy', c.id) ||
        (bType === 'citadel' && p.citadelsBuilt >= 3) ||
        (bType === 'market' && p.marketsBuilt >= 3)
      ) {
        throw new Error(`${label}: reveal a card to build in a clearing you rule with an open slot.`);
      }
      p.hand.splice(p.hand.indexOf(cardId), 1);
      p.revealedCards.push(cardId);
      c.buildings.push({
        id: `foremole_${bType}_${c.id}_${state.log.length}`,
        owner: 'duchy',
        type: bType,
      });
      if (bType === 'citadel') p.citadelsBuilt += 1;
      else p.marketsBuilt += 1;
      addLog(state, 'duchy', `Parliament [${label}]: Built a ${bType} in clearing ${c.id}.`);
      break;
    }
    case 'captain':
      ministerBattle(state, action, label);
      break;
    case 'marshal':
      ministerMove(state, action, label);
      break;
    case 'brigadier': {
      // Take up to two moves or initiate up to two battles: one per duchyMinister action; the
      // second (same kind) must be the very next Duchy action, otherwise it is forfeited.
      const kind = action.toClearingId !== undefined ? 'move' : 'battle';
      if (isSecondBrigadierStep && p.brigadierPending?.kind !== kind) {
        throw new Error('Brigadier: take up to two moves OR up to two battles, not one of each.');
      }
      if (kind === 'move') ministerMove(state, action, label);
      else ministerBattle(state, action, label);
      p.brigadierPending = isSecondBrigadierStep ? null : { minister: action.ministerId, kind };
      break;
    }
    case 'banker': {
      // Spend any number of cards (even one) of the same suit to score that many VP (birds are wild).
      const cids = action.cardIds ?? [];
      if (cids.length === 0) throw new Error('Banker: spend at least one card.');
      if (new Set(cids).size !== cids.length || cids.some((id) => !p.hand.includes(id))) {
        throw new Error('Banker: spend different cards from your hand.');
      }
      const suits = new Set(cids.map((id) => ALL_CARDS[id]?.suit).filter((s) => s !== 'bird'));
      if (suits.size > 1) throw new Error('Banker: all spent cards must be of the same suit.');
      for (const id of cids) {
        p.hand.splice(p.hand.indexOf(id), 1);
        discardCard(state, id);
      }
      scoreVp(state, 'duchy', cids.length, `${label} (${cids.length} card${cids.length > 1 ? 's' : ''})`);
      break;
    }
    case 'duchess': {
      if (p.tunnelsInSupply === 0) {
        scoreVp(state, 'duchy', 2, 'Duchess of Mud (all 3 tunnels on map)');
      }
      break;
    }
    case 'baron': {
      if (p.marketsBuilt > 0) {
        scoreVp(state, 'duchy', p.marketsBuilt, `Baron of Dirt (${p.marketsBuilt} markets)`);
      }
      break;
    }
    case 'earl': {
      if (p.citadelsBuilt > 0) {
        scoreVp(state, 'duchy', p.citadelsBuilt, `Earl of Stone (${p.citadelsBuilt} citadels)`);
      }
      break;
    }
    default:
      throw new Error('Unknown minister.');
  }
}

function payForMove(state: GameState, p: PlayerState, _action: MoveAction): 'standard' | 'handled' {
  useAssemblyAction(state, p, 'Move');
  return 'standard';
}

function payForBattle(state: GameState, p: PlayerState, _action: BattleAction): void {
  useAssemblyAction(state, p, 'Battle');
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, _p: PlayerState): boolean {
  if (prompt.kind === 'duchyPriceOfFailure') {
    // 12.2.3: return the chosen highest-rank minister (crown removed permanently), then discard a random card.
    returnSwayedMinister(state, choice as MinisterId);
    discardRandomCardFromHand(state, 'duchy');
    return true;
  }
  return false;
}

export const duchyModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  daylight,
  endDaylight,
  evening,
  endEvening,
  payForMove,
  payForBattle,
  answerPrompt,
};
