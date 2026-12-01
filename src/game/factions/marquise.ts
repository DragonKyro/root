// Marquise de Cat: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  MARQUISE_BUILDING_COST,
  MARQUISE_RECRUITER_VP,
  MARQUISE_SAWMILL_VP,
  MARQUISE_WORKSHOP_VP,
} from '../cards';
import {
  addLog,
  canPlaceInClearing,
  cardMatchesClearing,
  countConnectedWood,
  discardCard,
  drawCards,
  getClearingRuler,
  getConnectedRuledClearings,
  isGovernorBlocking,
  openBuildingSlots,
  scoreVp,
} from '../rules';
import type {
  Action,
  GameState,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  hasOptionalWindowActions,
} from '../engine';
import type { FactionModule, MoveAction, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

/**
 * Any other Daylight action (or spending a bird) ends an open March: a compound action cannot
 * be interrupted (1.4.2). Craft-before-actions (6.5) is enforced by canCraftCard via the phase log.
 */
function startAction(p: PlayerState): void {
  p.marchMovesRemaining = 0;
}

/**
 * 6.5.4.II Pay the wood cost of a building. `woodFrom` lists the clearing to take each wood from
 * (connected to the target through clearings the Marquise rules); default is nearest-first.
 */
function payWood(state: GameState, targetClearingId: number, cost: number, woodFrom?: number[]): void {
  if (cost <= 0) return;
  // 17.2.3 Governors: wood at a Governing assembly cannot be removed by the Marquise.
  const connected = getConnectedRuledClearings(state, 'marquise', targetClearingId).filter(
    (cid) => !isGovernorBlocking(state, 'marquise', cid),
  );
  const woodIn = (cid: number) => state.clearings[cid]!.tokens.filter((t) => t.type === 'wood').length;
  const plan: number[] = [];
  if (woodFrom && woodFrom.length > 0) {
    if (woodFrom.length !== cost) throw new Error(`Choose exactly ${cost} wood to spend (6.5.4.II).`);
    const need = new Map<number, number>();
    for (const cid of woodFrom) {
      if (!connected.includes(cid)) {
        throw new Error(`Clearing ${cid} is not connected to clearing ${targetClearingId} through clearings you rule, or its wood cannot be removed (6.5.4.II).`);
      }
      need.set(cid, (need.get(cid) ?? 0) + 1);
    }
    for (const [cid, n] of need) {
      if (woodIn(cid) < n) throw new Error(`Clearing ${cid} has only ${woodIn(cid)} wood.`);
    }
    plan.push(...woodFrom);
  } else {
    // `connected` is in BFS order from the target clearing: nearest wood first.
    for (const cid of connected) {
      for (let i = 0; i < woodIn(cid) && plan.length < cost; i++) plan.push(cid);
    }
    if (plan.length < cost) throw new Error(`Need ${cost} connected wood (only ${plan.length} connected).`);
  }
  for (const cid of plan) {
    const c = state.clearings[cid]!;
    const idx = c.tokens.findIndex((t) => t.type === 'wood');
    c.tokens.splice(idx, 1);
    state.players.marquise.woodInSupply += 1;
  }
}

/** Recruiter clearings where the Marquise can place, with the number of recruiters in each. */
function recruiterSlots(state: GameState): Map<number, number> {
  const slots = new Map<number, number>();
  for (const c of Object.values(state.clearings)) {
    const recs = c.buildings.filter((b) => b.owner === 'marquise' && b.type === 'recruiter').length;
    if (recs > 0 && canPlaceInClearing(state, 'marquise', c.id)) slots.set(c.id, recs);
  }
  return slots;
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === MARQUISE DE CAT ===
    case 'marquiseBuild': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Marquise can only build in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      if (action.buildingType !== 'sawmill' && action.buildingType !== 'workshop' && action.buildingType !== 'recruiter') {
        throw new Error('Unknown building type.');
      }
      const c = state.clearings[action.clearingId];
      if (!c || getClearingRuler(state, action.clearingId) !== 'marquise') {
        throw new Error('Must rule the clearing to build (6.5.4.I).');
      }
      if (openBuildingSlots(c, state) <= 0 || !canPlaceInClearing(state, 'marquise', action.clearingId)) {
        throw new Error('No open building slot in that clearing.');
      }
      const builtCount =
        action.buildingType === 'sawmill'
          ? p.sawmillsBuilt
          : action.buildingType === 'workshop'
            ? p.workshopsBuilt
            : p.recruitersBuilt;
      if (builtCount >= 6) throw new Error(`All ${action.buildingType}s are already built.`);
      const cost = MARQUISE_BUILDING_COST[builtCount]!;
      const availableWood = countConnectedWood(state, action.clearingId);
      if (availableWood < cost) {
        throw new Error(`Need ${cost} connected wood (only ${availableWood} connected).`);
      }

      payWood(state, action.clearingId, cost, action.woodFrom);
      startAction(p);
      c.buildings.push({
        id: `marq_${action.buildingType}_${action.clearingId}_${state.log.length}`,
        owner: 'marquise',
        type: action.buildingType,
      });
      let vp = 0;
      if (action.buildingType === 'sawmill') {
        vp = MARQUISE_SAWMILL_VP[p.sawmillsBuilt]!;
        p.sawmillsBuilt += 1;
      } else if (action.buildingType === 'workshop') {
        vp = MARQUISE_WORKSHOP_VP[p.workshopsBuilt]!;
        p.workshopsBuilt += 1;
      } else {
        vp = MARQUISE_RECRUITER_VP[p.recruitersBuilt]!;
        p.recruitersBuilt += 1;
      }
      p.actionsRemaining -= 1;
      addLog(state, 'marquise', `Built ${action.buildingType} in clearing ${action.clearingId} (spent ${cost} wood).`);
      scoreVp(state, 'marquise', vp, `Built ${action.buildingType}`);
      break;
    }

    case 'marquiseRecruit': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Marquise can only recruit in Daylight.');
      }
      if (p.recruitedThisTurn) throw new Error('Marquise can only Recruit once per turn.');
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      const slots = recruiterSlots(state);
      const totalSlots = [...slots.values()].reduce((s, n) => s + n, 0);
      const toPlace = Math.min(totalSlots, p.warriorsInSupply);
      // 1.5.4: place as many as possible; when warriors run short, the Marquise chooses where.
      const plan = new Map<number, number>();
      if (action.placeAt && action.placeAt.length > 0) {
        if (action.placeAt.length !== toPlace) throw new Error(`Choose exactly ${toPlace} recruiter placement(s).`);
        for (const cid of action.placeAt) {
          plan.set(cid, (plan.get(cid) ?? 0) + 1);
          if ((plan.get(cid) ?? 0) > (slots.get(cid) ?? 0)) {
            throw new Error(`Clearing ${cid} does not have that many recruiters you can place at.`);
          }
        }
      } else {
        let left = toPlace;
        for (const [cid, n] of slots) {
          const w = Math.min(n, left);
          if (w > 0) plan.set(cid, w);
          left -= w;
        }
      }
      startAction(p);
      for (const [cid, w] of plan) {
        const c = state.clearings[cid]!;
        c.warriors.marquise = (c.warriors.marquise ?? 0) + w;
        p.warriorsInSupply -= w;
      }
      p.recruitedThisTurn = true;
      p.actionsRemaining -= 1;
      addLog(state, 'marquise', `Recruited ${toPlace} warrior(s) across recruiters.`);
      break;
    }

    case 'marquiseOverwork': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Marquise can only Overwork in Daylight.');
      }
      if (p.actionsRemaining <= 0) throw new Error('No actions remaining.');
      if (p.woodInSupply <= 0) throw new Error('No wood tokens left in supply.');
      const c = state.clearings[action.clearingId];
      if (!c || !c.buildings.some((b) => b.owner === 'marquise' && b.type === 'sawmill')) {
        throw new Error('Must choose a clearing with a sawmill.');
      }
      if (!canPlaceInClearing(state, 'marquise', action.clearingId)) {
        throw new Error('Cannot place wood in that clearing.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId) || !cardMatchesClearing(state, card.suit, action.clearingId, true)) {
        throw new Error('Must spend a card matching the sawmill clearing.');
      }
      startAction(p);
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.tokens.push({
        id: `wood_ow_${action.clearingId}_${state.log.length}`,
        owner: 'marquise',
        type: 'wood',
      });
      p.woodInSupply -= 1;
      p.actionsRemaining -= 1;
      addLog(state, 'marquise', `Overworked sawmill in clearing ${action.clearingId} (+1 wood).`);
      break;
    }

    case 'marquiseSpendBird': {
      if (action.faction !== 'marquise' || state.turnPhase !== 'daylight') {
        throw new Error('Can only spend bird cards for extra actions in Daylight.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || card.suit !== 'bird' || !p.hand.includes(action.cardId)) {
        throw new Error('Must spend a Bird card from hand.');
      }
      startAction(p);
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      p.actionsRemaining += 1;
      addLog(state, 'marquise', `Spent ${card.name} (Bird) for +1 Daylight action.`);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 6.3 Faction Setup: keep corner, garrison, starting buildings (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

/** Sawmill clearings that can take wood, with the number of sawmills in each (6.4). */
function sawmillDemand(state: GameState): Record<string, number> {
  const demand: Record<string, number> = {};
  for (const c of Object.values(state.clearings)) {
    const sawmills = c.buildings.filter((b) => b.owner === 'marquise' && b.type === 'sawmill').length;
    if (sawmills > 0 && canPlaceInClearing(state, 'marquise', c.id)) demand[String(c.id)] = sawmills;
  }
  return demand;
}

function placeWood(state: GameState, p: PlayerState, cid: number): void {
  state.clearings[cid]!.tokens.push({
    id: `wood_${cid}_${state.turnNumber}_${state.log.length}_${p.woodInSupply}`,
    owner: 'marquise',
    type: 'wood',
  });
  p.woodInSupply -= 1;
}

/**
 * Place Birdsong wood. With enough wood every sawmill gets one; when the supply runs short
 * the Marquise chooses where it goes (1.5.4, 1.1.3). Returns true if a prompt is pending.
 */
function continueWoodPlacement(state: GameState, p: PlayerState, remaining: Record<string, number>, placed: number): boolean {
  while (p.woodInSupply > 0) {
    const open = Object.keys(remaining).filter((k) => (remaining[k] ?? 0) > 0);
    const total = open.reduce((s, k) => s + (remaining[k] ?? 0), 0);
    if (total === 0) break;
    if (p.woodInSupply < total && open.length > 1 && p.seatKind === 'human') {
      state.pendingPrompts.push({
        id: `marq_wood_${state.log.length}_${p.woodInSupply}`,
        kind: 'marquisePlaceWood',
        faction: 'marquise',
        module: 'marquise',
        promptText: `Only ${p.woodInSupply} wood left for ${total} sawmills: choose a sawmill clearing for the next wood (6.4).`,
        options: open.map((k) => ({ key: k, label: `Clearing #${k}` })),
        data: { remaining, placed },
      } satisfies PendingPrompt);
      return true;
    }
    const k = open[0]!;
    placeWood(state, p, Number(k));
    remaining[k] = (remaining[k] ?? 0) - 1;
    placed += 1;
  }
  if (placed > 0) addLog(state, 'marquise', `Birdsong: Placed ${placed} wood token(s) at sawmills.`);
  return false;
}

function birdsong(state: GameState, p: PlayerState): void {
  // 6.4 Place 1 wood at each sawmill
  if (continueWoodPlacement(state, p, sawmillDemand(state), 0)) return;
  // Window for Riverfolk services / Birdsong cards before Daylight (X6).
  advancePhaseUnlessOptional(state, 'daylight');
}

function daylight(_state: GameState, p: PlayerState): void {
  p.actionsRemaining = 3;
  p.marchMovesRemaining = 0;
  p.recruitedThisTurn = false;
}

/** Draw bonuses are printed on the 3rd and 5th recruiter spaces (faction board). */
export function marquiseDrawBonus(p: PlayerState): number {
  return p.recruitersBuilt >= 5 ? 2 : p.recruitersBuilt >= 3 ? 1 : 0;
}

function evening(state: GameState, p: PlayerState): void {
  // Evening draw happens when the phase ends, after any start-of-Evening window (Cobbler, ...).
  if (state.pendingPrompts.length > 0 || state.activeBattle) return;
  if (hasOptionalWindowActions(state, 'marquise', 'evening')) return;
  endEvening(state, p);
}

function endEvening(state: GameState, p: PlayerState): void {
  // 6.6 Draw one card plus one per uncovered draw bonus, then discard down to five.
  drawCards(state, 'marquise', 1 + marquiseDrawBonus(p));
  checkHandLimitAndEndTurn(state, 'marquise');
}

function payForMove(state: GameState, p: PlayerState, _action: MoveAction): 'standard' | 'handled' {
  if (state.turnPhase !== 'daylight') throw new Error('Marquise moves in Daylight.');
  if (p.marchMovesRemaining > 0) {
    p.marchMovesRemaining -= 1;
  } else if (p.actionsRemaining > 0) {
    p.actionsRemaining -= 1;
    p.marchMovesRemaining = 1; // March grants up to 2 moves (6.5.2)
  } else {
    throw new Error('No actions remaining.');
  }
  return 'standard';
}

function payForBattle(state: GameState, p: PlayerState, _action: BattleAction): void {
  if (state.turnPhase !== 'daylight' || p.actionsRemaining <= 0) throw new Error('No actions remaining.');
  startAction(p);
  p.actionsRemaining -= 1;
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  if (prompt.kind !== 'marquisePlaceWood') return false;
  const remaining = { ...((prompt.data?.remaining as Record<string, number>) ?? {}) };
  const placed = Number(prompt.data?.placed ?? 0);
  if ((remaining[choice] ?? 0) <= 0 || p.woodInSupply <= 0) throw new Error('No sawmill left to supply there.');
  placeWood(state, p, Number(choice));
  remaining[choice] = (remaining[choice] ?? 0) - 1;
  if (continueWoodPlacement(state, p, remaining, placed + 1)) return true;
  if (state.turnPhase === 'birdsong' && state.factions[state.activePlayerIndex] === 'marquise') {
    advancePhaseUnlessOptional(state, 'daylight');
  }
  return true;
}

export const marquiseModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  daylight,
  evening,
  endEvening,
  payForMove,
  payForBattle,
  answerPrompt,
};
