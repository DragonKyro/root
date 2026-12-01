// Woodland Alliance: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  ALLIANCE_SYMPATHY_COST,
  ALLIANCE_SYMPATHY_VP,
} from '../cards';
import {
  addLog,
  addSupporterCard,
  allianceDiscardSupporterPrompt,
  areEnemies,
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  discardCard,
  drawCards,
  getAdjacentClearings,
  getClearingBaseSuit,
  getClearingSuits,
  isGovernorBlocking,
  openBuildingSlots,
  scoreVp,
} from '../rules';
import type {
  Action,
  FactionId,
  GameState,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  checkHandLimitAndEndTurn,
} from '../engine';
import type { FactionModule, MoveAction, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';
import {
  fullRemovalChoosers,
  fullRemovalPrompt,
  recordFullRemovalPick,
  removeAllEnemyPiecesWithVagabondChoice,
} from './vagabond';

/**
 * 8.4.1.I/III: whether a Revolt in `cid` can place the base. Enemy pieces are removed first, so
 * enemy buildings free their slots and enemy blockers (keep, snare) disappear; Scorched Earth is
 * not an enemy piece, and Governing assemblies forbid removing pieces outside battle (17.2.3).
 */
export function allianceRevoltProblem(state: GameState, p: PlayerState, cid: number): string | null {
  const c = state.clearings[cid];
  if (!c || !c.tokens.some((t) => t.owner === 'alliance' && t.type === 'sympathy')) {
    return 'Must choose a sympathetic clearing to Revolt (8.4.1.I).';
  }
  if (c.buildings.some((b) => b.owner === 'alliance')) return 'That clearing already has a base.';
  const baseSuit = getClearingBaseSuit(state, cid);
  if (p.basesBuilt[baseSuit]) return `The ${baseSuit} base is already on the map.`;
  if (c.tokens.some((t) => t.type === 'enclave_militant')) return 'A Militant enclave blocks the Revolt.';
  if (c.tokens.some((t) => t.type === 'scorched_earth')) return 'No pieces can be placed in a Scorched Earth clearing.';
  if (isGovernorBlocking(state, 'alliance', cid)) return 'Enemies of the Council cannot remove pieces at a Governing assembly (17.2.3).';
  const enemyBuildings = c.buildings.filter((b) => areEnemies(state, 'alliance', b.owner)).length;
  if (openBuildingSlots(c, state) + enemyBuildings <= 0) return 'No building slot for the base, even after removing enemy buildings.';
  return null;
}

/** 8.4.2.I: sympathetic clearings adjacent (by path) to `cid`, or any clearing if none are sympathetic. */
export function allianceCanSpreadTo(state: GameState, cid: number): boolean {
  const c = state.clearings[cid];
  if (!c || c.tokens.some((t) => t.type === 'sympathy') || !canPlaceInClearing(state, 'alliance', cid)) return false;
  const sym = Object.values(state.clearings).filter((cl) => cl.tokens.some((t) => t.type === 'sympathy'));
  if (sym.length === 0) return true;
  return sym.some((s) => getAdjacentClearings(state, s.id).includes(cid));
}

/** 8.4.2.IIa Martial Law: another player has 3+ warriors there (incl. hirelings they control). */
export function allianceMartialLaw(state: GameState, cid: number): boolean {
  const c = state.clearings[cid]!;
  return state.factions.some((f) => {
    if (f === 'alliance') return false;
    let n = countFactionWarriorsInClearing(c, f);
    for (const h of state.hirelings) {
      if (h.controller === f) n += c.hirelingWarriors[h.id] ?? 0;
    }
    return n >= 3;
  });
}

export function allianceSpreadCost(state: GameState, p: PlayerState, cid: number): number {
  return (ALLIANCE_SYMPATHY_COST[p.sympathyPlaced] ?? 3) + (allianceMartialLaw(state, cid) ? 1 : 0);
}

/** 8.4.1.III Remove all enemy pieces, place the base and warriors, then train one officer. */
function resolveRevolt(state: GameState, p: PlayerState, cid: number, picks: Partial<Record<FactionId, string[]>>): void {
  const c = state.clearings[cid]!;
  const baseSuit = getClearingBaseSuit(state, cid);
  removeAllEnemyPiecesWithVagabondChoice(state, cid, 'alliance', picks);
  if (openBuildingSlots(c, state) > 0) {
    c.buildings.push({
      id: `alliance_base_${baseSuit}_${cid}`,
      owner: 'alliance',
      type: `base_${baseSuit}`,
    });
    p.basesBuilt[baseSuit] = true;
  }

  const matchingSymCount = Object.values(state.clearings).filter(
    (cl) =>
      cl.tokens.some((t) => t.owner === 'alliance' && t.type === 'sympathy') &&
      getClearingSuits(state, cl.id).includes(baseSuit),
  ).length;
  const wToPlace = Math.min(matchingSymCount, p.warriorsInSupply);
  c.warriors.alliance = (c.warriors.alliance ?? 0) + wToPlace;
  p.warriorsInSupply -= wToPlace;
  if (p.warriorsInSupply > 0) {
    p.officers += 1;
    p.warriorsInSupply -= 1;
  }
  addLog(state, 'alliance', `REVOLT in clearing ${cid}! Placed ${baseSuit} base, ${wToPlace} warrior(s), and +1 officer.`);
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === WOODLAND ALLIANCE ===
    case 'allianceRevolt': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'birdsong') {
        throw new Error('Alliance can only Revolt in Birdsong.');
      }
      if (p.allianceSpreadThisTurn) {
        throw new Error('Revolt comes before Spread Sympathy in Birdsong (8.4).');
      }
      const problem = allianceRevoltProblem(state, p, action.clearingId);
      if (problem) throw new Error(problem);
      const [s1, s2] = Array.isArray(action.supporterIds) ? action.supporterIds : [];
      if (!s1 || !s2 || s1 === s2 || !p.supporters.includes(s1) || !p.supporters.includes(s2)) {
        throw new Error('Must spend 2 different supporters from your Supporters stack (8.4.1.II).');
      }
      if (
        !cardMatchesClearing(state, ALL_CARDS[s1]!.suit, action.clearingId, true) ||
        !cardMatchesClearing(state, ALL_CARDS[s2]!.suit, action.clearingId, true)
      ) {
        throw new Error('Both spent supporters must match the clearing suit.');
      }

      p.supporters = p.supporters.filter((id) => id !== s1 && id !== s2);
      discardCard(state, s1);
      discardCard(state, s2);

      // 9.2.2.I Full Removal: a human Vagabond here first chooses the three items it damages.
      const choosers = fullRemovalChoosers(state, 'alliance', action.clearingId);
      if (choosers.length > 0) {
        state.pendingPrompts.push(
          fullRemovalPrompt(state, choosers[0]!, 'alliance', { clearingId: action.clearingId, queue: choosers, picks: {} }),
        );
        break;
      }
      resolveRevolt(state, p, action.clearingId, {});
      break;
    }

    case 'allianceSpreadSympathy': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'birdsong') {
        throw new Error('Alliance can only Spread Sympathy in Birdsong.');
      }
      if (p.sympathyPlaced >= 10) throw new Error('All 10 sympathy tokens are already on the map.');
      const c = state.clearings[action.clearingId];
      if (!c || c.tokens.some((t) => t.type === 'sympathy') || !canPlaceInClearing(state, 'alliance', action.clearingId)) {
        throw new Error('Clearing is already sympathetic or blocked.');
      }
      if (!allianceCanSpreadTo(state, action.clearingId)) {
        throw new Error('Must spread sympathy to a clearing adjacent to a sympathetic clearing (8.4.2.I).');
      }

      const totalCost = allianceSpreadCost(state, p, action.clearingId);
      const martialLaw = allianceMartialLaw(state, action.clearingId);
      const ids = Array.isArray(action.supporterIds) ? action.supporterIds : [];
      if (ids.length !== totalCost) {
        throw new Error(`Must spend ${totalCost} matching supporter(s)${martialLaw ? ' (includes +1 for Martial Law)' : ''}.`);
      }
      if (new Set(ids).size !== ids.length) throw new Error('Each supporter can be spent only once.');
      for (const sid of ids) {
        if (!p.supporters.includes(sid) || !cardMatchesClearing(state, ALL_CARDS[sid]!.suit, action.clearingId, true)) {
          throw new Error('Invalid supporter cards selected.');
        }
      }
      for (const sid of ids) {
        p.supporters.splice(p.supporters.indexOf(sid), 1);
        discardCard(state, sid);
      }

      p.allianceSpreadThisTurn = true;
      c.tokens.push({
        id: `sym_${action.clearingId}_${state.log.length}`,
        owner: 'alliance',
        type: 'sympathy',
      });
      const vp = ALLIANCE_SYMPATHY_VP[p.sympathyPlaced]!;
      p.sympathyPlaced += 1;
      addLog(state, 'alliance', `Spread Sympathy to clearing ${action.clearingId} (spent ${totalCost} supporters).`);
      if (vp > 0) scoreVp(state, 'alliance', vp, 'Spread Sympathy');
      break;
    }

    case 'allianceMobilize': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'daylight') {
        throw new Error('Can only Mobilize in Daylight.');
      }
      if (!p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      addSupporterCard(state, action.cardId);
      addLog(state, 'alliance', `Mobilized a card into Supporters (${p.supporters.length} supporters).`);
      break;
    }

    case 'allianceTrain': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'daylight') {
        throw new Error('Can only Train in Daylight.');
      }
      if (p.warriorsInSupply <= 0) throw new Error('No warriors in supply to train as an officer.');
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      const matchesBuiltBase = Object.values(state.clearings).some(
        (c) =>
          c.buildings.some((b) => b.owner === 'alliance') &&
          cardMatchesClearing(state, card.suit, c.id, true),
      );
      if (!matchesBuiltBase) {
        throw new Error('Card suit must match the clearing of a built Alliance base (8.5.3).');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      p.officers += 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'alliance', `Trained a new Officer (${p.officers} total officers).`);
      break;
    }

    case 'allianceRecruit': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'evening') {
        throw new Error('Alliance Military Operations happen in Evening.');
      }
      if (p.militaryOpsRemaining <= 0) throw new Error('No Military Operations remaining.');
      if (p.warriorsInSupply <= 0) throw new Error('No warriors in supply.');
      const c = state.clearings[action.clearingId];
      if (!c || !c.buildings.some((b) => b.owner === 'alliance') || !canPlaceInClearing(state, 'alliance', c.id)) {
        throw new Error('Must recruit at an Alliance base.');
      }
      c.warriors.alliance = (c.warriors.alliance ?? 0) + 1;
      p.warriorsInSupply -= 1;
      p.militaryOpsRemaining -= 1;
      addLog(state, 'alliance', `Military Op [Recruit]: Placed 1 warrior at base in clearing ${c.id}.`);
      break;
    }

    case 'allianceOrganize': {
      if (action.faction !== 'alliance' || state.turnPhase !== 'evening') {
        throw new Error('Alliance Military Operations happen in Evening.');
      }
      if (p.militaryOpsRemaining <= 0) throw new Error('No Military Operations remaining.');
      if (p.sympathyPlaced >= 10) throw new Error('All 10 sympathy tokens are on the map.');
      const c = state.clearings[action.clearingId];
      if (
        !c ||
        (c.warriors.alliance ?? 0) <= 0 ||
        c.tokens.some((t) => t.type === 'sympathy') ||
        !canPlaceInClearing(state, 'alliance', c.id)
      ) {
        throw new Error('Must remove an Alliance warrior from an unsympathetic clearing.');
      }
      c.warriors.alliance = (c.warriors.alliance ?? 1) - 1;
      p.warriorsInSupply += 1;
      c.tokens.push({
        id: `sym_org_${c.id}_${state.log.length}`,
        owner: 'alliance',
        type: 'sympathy',
      });
      const vp = ALLIANCE_SYMPATHY_VP[p.sympathyPlaced]!;
      p.sympathyPlaced += 1;
      p.militaryOpsRemaining -= 1;
      addLog(state, 'alliance', `Military Op [Organize]: Replaced warrior with sympathy in clearing ${c.id}.`);
      if (vp > 0) scoreVp(state, 'alliance', vp, 'Organize Sympathy');
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 8.3 Faction Setup: 3 supporters from the deck (factionSetups.ts).
  factionSetupStep(state, p, answer);
}

function birdsong(_state: GameState, p: PlayerState): void {
  // 8.4: Revolt (any number), then Spread Sympathy (any number). Nothing automatic.
  p.allianceSpreadThisTurn = false;
}

function evening(_state: GameState, p: PlayerState): void {
  p.militaryOpsRemaining = p.officers;
}

function endEvening(state: GameState, p: PlayerState): void {
  const basesCount =
    Number(p.basesBuilt.fox) + Number(p.basesBuilt.rabbit) + Number(p.basesBuilt.mouse);
  drawCards(state, 'alliance', 1 + basesCount);
  checkHandLimitAndEndTurn(state, 'alliance');
}

function payForMove(state: GameState, p: PlayerState, _action: MoveAction): 'standard' | 'handled' {
  if (state.turnPhase !== 'evening' || p.militaryOpsRemaining <= 0) {
    throw new Error('Alliance moves using Military Operations in Evening.');
  }
  p.militaryOpsRemaining -= 1;
  return 'standard';
}

function payForBattle(state: GameState, p: PlayerState, _action: BattleAction): void {
  if (state.turnPhase !== 'evening' || p.militaryOpsRemaining <= 0) {
    throw new Error('No Military Operations remaining.');
  }
  p.militaryOpsRemaining -= 1;
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  if (prompt.kind === 'vagabondFullRemovalDamage') {
    // Revolt paused for the Vagabond's Full Removal picks (p is the Vagabond answering).
    const { next, picks, data } = recordFullRemovalPick(state, prompt, choice, 'alliance');
    if (next) {
      state.pendingPrompts.unshift(next);
      return true;
    }
    resolveRevolt(state, state.players.alliance!, Number(data.clearingId), picks);
    return true;
  }
  if (prompt.kind !== 'allianceDiscardSupporters') return false;
  const idx = p.supporters.indexOf(choice);
  if (idx < 0) throw new Error('That card is not a supporter.');
  p.supporters.splice(idx, 1);
  discardCard(state, choice);
  const anyBase = p.basesBuilt.fox || p.basesBuilt.rabbit || p.basesBuilt.mouse;
  if (!anyBase && p.supporters.length > 5) state.pendingPrompts.unshift(allianceDiscardSupporterPrompt(state));
  return true;
}

export const allianceModule: FactionModule = { applyAction, setup, birdsong, evening, endEvening, payForMove, payForBattle, answerPrompt };
