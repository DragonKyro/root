// Lilypad Diaspora: faction actions and phase hooks (Law ch. 16).
import {
  ALL_CARDS,
  FACTIONS,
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
  cardMatchesSuit,
  discardCard,
  discardRandomCardFromHand,
  drawCards,
  getClearingRuler,
  getClearingSuits,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  scoreVp,
} from '../rules';
import type {
  Action,
  BattleContext,
  ClearingState,
  FactionId,
  GameState,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  moveWarriors,
} from '../engine';
import type { FactionModule } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

const hasEnclave = (c: ClearingState): boolean =>
  c.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant');

const hasMilitant = (c: ClearingState): boolean => c.tokens.some((t) => t.type === 'enclave_militant');

/** Place 1 warrior at each Militant enclave (Rally 16.4.2.I / Provoke 16.5.2), as far as supply allows. */
function placeAtEachMilitant(state: GameState, p: PlayerState): number {
  let placed = 0;
  for (const c of Object.values(state.clearings)) {
    if (hasMilitant(c) && p.warriorsInSupply > 0 && canPlaceInClearing(state, 'diaspora', c.id)) {
      c.warriors.diaspora = (c.warriors.diaspora ?? 0) + 1;
      p.warriorsInSupply -= 1;
      placed += 1;
    }
  }
  return placed;
}

function requireDiasporaPhase(state: GameState, action: Action, phase: GameState['turnPhase'], what: string): void {
  if (action.faction !== 'diaspora' || state.turnPhase !== phase) {
    throw new Error(`Diaspora ${what} in ${phase[0]!.toUpperCase()}${phase.slice(1)}.`);
  }
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    case 'diasporaRallyOrReconcile': {
      requireDiasporaPhase(state, action, 'birdsong', 'Rallies or Reconciles');
      if (p.ralliedOrReconciledThisTurn) throw new Error('Already Rallied or Reconciled this turn (16.4.2).');
      if (action.mode === 'rally') {
        const placed = placeAtEachMilitant(state, p);
        addLog(state, 'diaspora', `Rally: Placed ${placed} warrior(s) across Militant enclaves.`);
      } else {
        // 16.4.2.II Flip any number of Militant enclaves to Peaceful; each ruler draws 1 card (Pond allowed).
        const targetIds =
          action.clearingIds ??
          Object.values(state.clearings)
            .filter((c) => hasMilitant(c) && !isGovernorBlocking(state, 'diaspora', c.id))
            .map((c) => c.id);
        if (new Set(targetIds).size !== targetIds.length) throw new Error('Reconcile: each enclave can be flipped once.');
        for (const cid of targetIds) {
          const c = state.clearings[cid];
          if (!c || !hasMilitant(c)) throw new Error(`Reconcile: clearing ${cid} has no Militant enclave (16.4.2.II).`);
          if (isGovernorBlocking(state, 'diaspora', cid)) {
            throw new Error(`Reconcile: a Governing assembly prevents flipping in clearing ${cid} (17.2.3).`);
          }
        }
        for (const cid of targetIds) {
          const enc = state.clearings[cid]!.tokens.find((t) => t.type === 'enclave_militant')!;
          enc.type = 'enclave_peaceful';
          const ruler = getClearingRuler(state, cid);
          if (ruler) drawCards(state, ruler, 1);
        }
        addLog(state, 'diaspora', `Reconcile: Flipped ${targetIds.length} Militant enclave(s) to Peaceful.`);
      }
      p.ralliedOrReconciledThisTurn = true;
      advancePhaseUnlessOptional(state, 'daylight');
      break;
    }

    case 'diasporaSettle': {
      requireDiasporaPhase(state, action, 'daylight', 'Settles');
      if (p.actionsRemaining <= 0) throw new Error('No Daylight actions remaining (16.5).');
      const destC = state.clearings[action.clearingId];
      if (!destC) throw new Error('Invalid clearing.');
      // 16.5.1 Move into it from any number of adjacent clearings, once each.
      const seen = new Set<number>();
      for (const m of action.fromClearings) {
        if (seen.has(m.fromId)) throw new Error('Settle: move in from each adjacent clearing at most once (16.5.1).');
        seen.add(m.fromId);
        const fromC = state.clearings[m.fromId];
        if (!fromC || !Number.isInteger(m.count) || m.count <= 0 || m.count > (fromC.warriors.diaspora ?? 0)) {
          throw new Error(`Settle: invalid number of warriors to move from clearing ${m.fromId}.`);
        }
        if (!canMoveBetween(state, 'diaspora', m.fromId, destC.id, { useFerry: m.useFerry })) {
          throw new Error(`Settle: cannot move from clearing ${m.fromId} to ${destC.id} (check paths, rivers and rule).`);
        }
        moveWarriors(state, 'diaspora', m.fromId, destC.id, m.count, { useFerry: m.useFerry, reason: 'Settle' });
      }
      p.actionsRemaining -= 1;
      // Then, either battle there, or place a Peaceful enclave if it has none and you rule it.
      if (action.followUp === 'enclave') {
        if (
          getClearingRuler(state, destC.id) !== 'diaspora' ||
          hasEnclave(destC) ||
          p.enclavesInSupply <= 0 ||
          !canPlaceInClearing(state, 'diaspora', destC.id)
        ) {
          throw new Error('Settle: you may place a Peaceful enclave only in a clearing you rule that has no enclave (16.5.1).');
        }
        destC.tokens.push({
          id: `enclave_${destC.id}_${state.log.length}`,
          owner: 'diaspora',
          type: 'enclave_peaceful',
        });
        p.enclavesInSupply -= 1;
        addLog(state, 'diaspora', `Settle: Placed Peaceful enclave in clearing ${destC.id}.`);
      } else if (action.followUp === 'battle') {
        if (!action.defender || !canInitiateBattle(state, 'diaspora', action.defender, destC.id)) {
          throw new Error('Settle: cannot battle that faction in that clearing.');
        }
        startBattle(state, destC.id, 'diaspora', action.defender);
      } else {
        addLog(state, 'diaspora', `Settle in clearing ${destC.id}.`);
      }
      break;
    }

    case 'diasporaProvoke': {
      requireDiasporaPhase(state, action, 'daylight', 'Provokes');
      if (p.actionsRemaining <= 0) throw new Error('No Daylight actions remaining (16.5).');
      const c = state.clearings[action.clearingId];
      if (!c) throw new Error('Invalid clearing.');
      const peaceful = c.tokens.find((t) => t.type === 'enclave_peaceful');
      if (peaceful) {
        if (isGovernorBlocking(state, 'diaspora', c.id)) {
          throw new Error('Provoke: a Governing assembly prevents flipping pieces there (17.2.3).');
        }
        peaceful.type = 'enclave_militant';
      } else if (
        !hasEnclave(c) &&
        (c.isRiver || (c.warriors.diaspora ?? 0) > 0) &&
        p.enclavesInSupply > 0 &&
        canPlaceInClearing(state, 'diaspora', c.id)
      ) {
        c.tokens.push({
          id: `enclave_${c.id}_${state.log.length}`,
          owner: 'diaspora',
          type: 'enclave_militant',
        });
        p.enclavesInSupply -= 1;
      } else {
        throw new Error('Provoke: flip a Peaceful enclave, or place a Militant enclave on the river or at a Diaspora warrior (16.5.2).');
      }
      const placed = placeAtEachMilitant(state, p);
      discardRandomCardFromHand(state, 'diaspora');
      p.actionsRemaining -= 1;
      addLog(state, 'diaspora', `Provoke in clearing ${c.id}! Placed ${placed} warrior(s) at Militant enclaves.`);
      break;
    }

    case 'diasporaIntegrate': {
      requireDiasporaPhase(state, action, 'evening', 'Integrates');
      if (p.integratedThisTurn) throw new Error('Can only Integrate once per turn (16.6.2).');
      if (!(['fox', 'rabbit', 'mouse'] as string[]).includes(action.suit)) {
        throw new Error('Integrate cannot score the frog suit (16.6.2).');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId) || !cardMatchesSuit(card.suit, action.suit, true)) {
        throw new Error('Card does not match chosen non-frog suit.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      p.integratedThisTurn = true;
      const peacefulMatching = Object.values(state.clearings).filter(
        (c) =>
          c.tokens.some((t) => t.type === 'enclave_peaceful') &&
          getClearingSuits(state, c.id).includes(action.suit),
      ).length;
      if (peacefulMatching > 0) {
        scoreVp(state, 'diaspora', peacefulMatching, `Integrate (${peacefulMatching} ${action.suit} Peaceful enclaves)`);
      }
      break;
    }

    // 16.2.6 Negotiations: taken by an ENEMY of the Diaspora on their own turn (`p` is that enemy).
    case 'diasporaNegotiate': {
      const enemy = action.faction;
      if (!state.players.diaspora || enemy === 'diaspora' || !areEnemies(state, enemy, 'diaspora')) {
        throw new Error('Only an enemy of the Lilypad Diaspora can Negotiate (16.2.6).');
      }
      if (state.activeBattle) throw new Error('Cannot Negotiate during a battle.');
      if (p.negotiatedThisTurn) throw new Error('You can Negotiate only once during your turn (16.2.6).');
      const c = state.clearings[action.clearingId];
      const enc = c?.tokens.find((t) => t.type === 'enclave_militant');
      if (!c || !enc) throw new Error('Negotiations flip a Militant enclave (16.2.6).');
      if (!hasFactionPieceInClearing(state, enemy, c.id)) {
        throw new Error('You need faction pieces in the clearing with the Militant enclave (16.2.6).');
      }
      if (isGovernorBlocking(state, enemy, c.id)) {
        throw new Error('A Governing assembly prevents flipping pieces there (17.2.3).');
      }
      const ruler = getClearingRuler(state, c.id);
      if (ruler && ruler !== enemy) {
        if (!action.cardId || !p.hand.includes(action.cardId)) {
          throw new Error(`You must give ${FACTIONS[ruler].shortName} (the ruler) a card to Negotiate there (16.2.6).`);
        }
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        const rp = state.players[ruler];
        // Bots have no hand (Rootbotics Poor Manual Dexterity): the card is discarded.
        if (rp && rp.seatKind !== 'bot') rp.hand.push(action.cardId);
        else discardCard(state, action.cardId);
        addLog(state, enemy, `Negotiations: gave a card to ${FACTIONS[ruler].shortName}.`);
      }
      enc.type = 'enclave_peaceful';
      p.negotiatedThisTurn = true;
      addLog(state, enemy, `Negotiations: ${FACTIONS[enemy].shortName} flipped the Militant enclave in clearing ${c.id} to Peaceful.`);
      break;
    }

    // 16.2.3.I The Pond: any player's standing choice to take the first card of each draw from the Pond.
    case 'diasporaSetPondDraw': {
      if (!state.players.diaspora) throw new Error('The Pond is only in play with the Lilypad Diaspora.');
      p.drawFromPond = action.enabled;
      addLog(state, action.faction, `${FACTIONS[action.faction].shortName} will ${action.enabled ? '' : 'not '}draw the first card from the Pond.`);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 16.3 Faction Setup: starting river clearing, Frog cards into the deck (choice via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(_state: GameState, p: PlayerState): void {
  p.ralliedOrReconciledThisTurn = false;
  p.integratedThisTurn = false;
}

function daylight(_state: GameState, p: PlayerState): void {
  p.actionsRemaining = 3;
}

/**
 * 16.6.1 Retaliate: battle at each Militant enclave, one after another. Each battle carries a
 * continuation with the remaining clearings, so an Ambush prompt pausing one battle does not
 * skip the rest; the Diaspora chooses the defender when several enemies can be battled.
 */
function continueRetaliate(state: GameState, queue: number[]): void {
  while (queue.length > 0) {
    if (state.phase === 'gameOver') return;
    const cid = queue.shift()!;
    const c = state.clearings[cid];
    if (!c || !hasMilitant(c)) continue;
    const defenders = state.factions.filter((f) => f !== 'diaspora' && canInitiateBattle(state, 'diaspora', f, cid));
    if (defenders.length === 0) continue;
    if (defenders.length === 1) {
      startBattle(state, cid, 'diaspora', defenders[0]!, {
        continuation: { module: 'diaspora', kind: 'retaliate', data: { queue } },
      });
      return;
    }
    state.pendingPrompts.push({
      id: `retaliate_${cid}_${state.log.length}`,
      kind: 'diasporaRetaliateDefender',
      faction: 'diaspora',
      module: 'diaspora',
      clearingId: cid,
      promptText: `Retaliate (16.6.1): choose the defender to battle at the Militant enclave in clearing ${cid}.`,
      options: defenders.map((f) => ({ key: f, label: `Battle ${FACTIONS[f].shortName}` })),
      data: { clearingId: cid, queue },
    });
    return;
  }
}

function evening(state: GameState, _p: PlayerState): void {
  const queue = Object.values(state.clearings)
    .filter((c) => hasMilitant(c))
    .map((c) => c.id);
  continueRetaliate(state, queue);
}

function afterBattle(state: GameState, battle: BattleContext): void {
  if (battle.continuation?.kind === 'retaliate') {
    const queue = ((battle.continuation.data?.queue as number[] | undefined) ?? []).slice();
    continueRetaliate(state, queue);
  }
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, _p: PlayerState): boolean {
  if (prompt.kind !== 'diasporaRetaliateDefender') return false;
  const cid = Number(prompt.data?.clearingId ?? prompt.clearingId);
  const queue = ((prompt.data?.queue as number[] | undefined) ?? []).slice();
  const defender = choice as FactionId;
  if (canInitiateBattle(state, 'diaspora', defender, cid)) {
    startBattle(state, cid, 'diaspora', defender, {
      continuation: { module: 'diaspora', kind: 'retaliate', data: { queue } },
    });
  } else {
    continueRetaliate(state, queue);
  }
  return true;
}

function endEvening(state: GameState, _p: PlayerState): void {
  // 16.6.3 Draw one card, +1 with 2-3 Peaceful enclaves, +2 with 4-7, +3 with 8 or more.
  const peacefulCount = Object.values(state.clearings).filter((c) =>
    c.tokens.some((t) => t.type === 'enclave_peaceful'),
  ).length;
  const bonusDraws = peacefulCount >= 8 ? 3 : peacefulCount >= 4 ? 2 : peacefulCount >= 2 ? 1 : 0;
  drawCards(state, 'diaspora', 1 + bonusDraws);
  checkHandLimitAndEndTurn(state, 'diaspora');
}

function endBirdsong(_state: GameState, p: PlayerState): void {
  if (!p.ralliedOrReconciledThisTurn) {
    throw new Error('Lilypad Diaspora must either Rally or Reconcile in Birdsong (16.4.2).');
  }
}

export const diasporaModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  daylight,
  evening,
  endEvening,
  endBirdsong,
  afterBattle,
  answerPrompt,
};
