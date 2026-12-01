// Corvid Conspiracy: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  FACTIONS,
} from '../cards';
import { rngInt } from '../rng';
import {
  addLog,
  areEnemies,
  canPlaceInClearing,
  cardMatchesClearing,
  damageVagabondItems,
  discardCard,
  drawCards,
  getClearingSuits,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  removeAllEnemyPiecesInClearing,
  removeTokenFromClearing,
  scoreVp,
} from '../rules';
import type {
  Action,
  ClearingSuit,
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

type CorvidStep = NonNullable<PlayerState['corvidBirdsongStep']>;
const STEP_ORDER: Record<CorvidStep, number> = { craft: 0, flip: 1, recruit: 2 };

/** 13.4 Birdsong steps in order: Craft -> Flip Plots -> Recruit. Later steps lock earlier ones. */
function enterBirdsongStep(p: PlayerState, step: CorvidStep, what: string): void {
  const cur = p.corvidBirdsongStep ?? 'craft';
  if (STEP_ORDER[cur] > STEP_ORDER[step]) {
    throw new Error(`${what} is not allowed now: Corvid Birdsong is Craft, then Flip Plots, then Recruit (13.4).`);
  }
  p.corvidBirdsongStep = step;
}

/** Crafting (13.4.1) is only possible before the Flip step. For canCraftCard (crafting owner). */
export function corvidCanCraftNow(state: GameState, p: PlayerState): boolean {
  return state.turnPhase === 'birdsong' && (p.corvidBirdsongStep ?? 'craft') === 'craft';
}

/** Daylight actions (13.5), also available once in Evening via Exert (13.6.1). */
function useCorvidAction(state: GameState, p: PlayerState, what: string): void {
  const exerting = state.turnPhase === 'evening' && p.exertedThisTurn;
  if (state.turnPhase !== 'daylight' && !exerting) {
    throw new Error(`Corvids ${what} in Daylight (or once in Evening by Exerting) (13.5, 13.6.1).`);
  }
  if (p.actionsRemaining <= 0) throw new Error(exerting ? 'Exert allows only one action (13.6.1).' : 'No Daylight actions remaining (13.5).');
  p.actionsRemaining -= 1;
}

/** Why `faction` cannot use Exposure (13.2.4) in `clearingId` right now (null = allowed). */
export function corvidExposureBlocker(state: GameState, faction: FactionId, clearingId: number, cardId?: string): string | null {
  if (!state.players.corvid) return 'The Corvid Conspiracy is not in play.';
  if (faction === 'corvid' || !areEnemies(state, faction, 'corvid')) return 'Only an enemy of the Corvids can use Exposure (13.2.4).';
  if (state.factions[state.activePlayerIndex] !== faction) return 'Exposure is used on your own turn (13.2.4).';
  // 1.4.3: not once the last step of the turn has begun. The engine runs most factions' last step
  // atomically when Evening ends; the Riverfolk Evening window is already their last step (Set Costs).
  if (faction === 'riverfolk' && state.turnPhase === 'evening') return 'Exposure cannot be used during the last step of your turn (1.4.3).';
  const c = state.clearings[clearingId];
  if (!c || !c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp)) {
    return 'There is no facedown plot token in that clearing.';
  }
  if (!hasFactionPieceInClearing(state, faction, clearingId)) return 'You need faction pieces in that clearing (13.2.4).';
  if (isGovernorBlocking(state, faction, clearingId)) return 'Governing Assembly: you cannot remove pieces there (17.2.3).';
  if (cardId !== undefined) {
    const card = ALL_CARDS[cardId];
    const p = state.players[faction];
    if (!card || !p?.hand.includes(cardId)) return 'That card is not in your hand.';
    if (!cardMatchesClearing(state, card.suit, clearingId, true)) return 'Show a card matching the clearing (13.2.4).';
  }
  return null;
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === CORVID CONSPIRACY ===
    case 'corvidFlipPlot': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'birdsong') {
        throw new Error('Corvids flip plots in Birdsong.');
      }
      enterBirdsongStep(p, 'flip', 'Flipping plots');
      const c = state.clearings[action.clearingId];
      const plot = c?.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp);
      if (!c || !plot || (c.warriors.corvid ?? 0) <= 0) {
        throw new Error('Must have a Corvid warrior and a face-down plot token in the clearing (13.4.2).');
      }
      if (isGovernorBlocking(state, 'corvid', c.id)) {
        throw new Error('Governing Assembly prevents flipping tokens here.');
      }
      plot.faceUp = true;
      const totalFaceUpPlots = Object.values(state.clearings).reduce(
        (acc, cl) => acc + cl.tokens.filter((t) => t.owner === 'corvid' && t.type === 'plot' && t.faceUp).length,
        0,
      );
      addLog(state, 'corvid', `Flipped ${plot.plotType?.toUpperCase()} plot in clearing ${c.id}!`);
      scoreVp(state, 'corvid', totalFaceUpPlots, `Flipped ${plot.plotType} plot`);

      if (plot.plotType === 'bomb') {
        // 13.7.1 Bomb: remove all enemy pieces in its clearing, then remove the bomb token.
        // Full Removal (9.2.2.I): a human Vagabond there chooses the 3 items to damage.
        const choosers = (['vagabond', 'vagabond2'] as const).filter((v) => {
          const vb = state.players[v];
          return (
            vb?.seatKind === 'human' &&
            vb.vagabondClearingOrForest === String(c.id) &&
            areEnemies(state, 'corvid', v) &&
            !isGovernorBlocking(state, 'corvid', c.id) &&
            vb.vagabondItems.filter((it) => !it.damaged).length > 3
          );
        });
        // Rootbotics 11.8.1: against bots the bomb removes only two pieces of each bot (bomb: true).
        removeAllEnemyPiecesInClearing(state, c.id, 'corvid', { vagabondDamageByCaller: [...choosers], bomb: true });
        for (const v of choosers) promptBombDamage(state, v, 3, c.id);
        const pIdx = c.tokens.indexOf(plot);
        if (pIdx >= 0) removeTokenFromClearing(state, c.id, pIdx, null);
      } else if (plot.plotType === 'extortion') {
        // 13.7.3 Extortion: take a random card from each enemy player with faction pieces in its clearing
        for (const enemy of state.factions) {
          if (enemy !== 'corvid' && areEnemies(state, 'corvid', enemy) && hasFactionPieceInClearing(state, enemy, c.id)) {
            const ep = state.players[enemy]!;
            if (ep.seatKind === 'bot') {
              drawCards(state, 'corvid', 1);
            } else if (ep.hand.length > 0) {
              const [rIdx, nextRng] = rngInt(state.rngState, ep.hand.length);
              state.rngState = nextRng;
              const [stolen] = ep.hand.splice(rIdx, 1);
              if (stolen) p.hand.push(stolen);
            }
          }
        }
      }
      break;
    }

    case 'corvidRecruit': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'birdsong') {
        throw new Error('Corvids recruit in Birdsong.');
      }
      enterBirdsongStep(p, 'recruit', 'Recruit');
      if (p.corvidRecruitedThisTurn) throw new Error('Corvids can only Recruit once per turn.');
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      if (action.chosenSuit && !['fox', 'rabbit', 'mouse'].includes(action.chosenSuit)) throw new Error('Choose fox, rabbit or mouse.');
      const targetSuit: ClearingSuit =
        card.suit === 'bird' ? action.chosenSuit ?? 'fox' : card.suit;
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      let placed = 0;
      for (const c of Object.values(state.clearings)) {
        if (
          getClearingSuits(state, c.id).includes(targetSuit) &&
          canPlaceInClearing(state, 'corvid', c.id) &&
          p.warriorsInSupply > 0
        ) {
          c.warriors.corvid = (c.warriors.corvid ?? 0) + 1;
          p.warriorsInSupply -= 1;
          placed += 1;
        }
      }
      p.corvidRecruitedThisTurn = true;
      addLog(state, 'corvid', `Recruited ${placed} warrior(s) in ${targetSuit} clearings.`);
      break;
    }

    case 'corvidPlot': {
      if (action.faction !== 'corvid') throw new Error('Only the Corvids place plots.');
      const c = state.clearings[action.clearingId];
      const wCost = 1 + p.plotsPlacedThisTurn;
      if (
        !c ||
        c.tokens.some((t) => t.type === 'plot') ||
        (c.warriors.corvid ?? 0) < wCost ||
        !p.plotsInSupply.includes(action.plotType) ||
        !canPlaceInClearing(state, 'corvid', c.id)
      ) {
        throw new Error(`Need ${wCost} Corvid warrior(s), the chosen plot in supply and a clearing without a plot (13.5.2).`);
      }
      useCorvidAction(state, p, 'place plots');
      c.warriors.corvid = (c.warriors.corvid ?? 0) - wCost;
      p.warriorsInSupply += wCost;
      p.plotsInSupply.splice(p.plotsInSupply.indexOf(action.plotType), 1);
      c.tokens.push({
        id: `plot_${c.id}_${state.log.length}`,
        owner: 'corvid',
        type: 'plot',
        plotType: action.plotType,
        faceUp: false,
      });
      p.plotsPlacedThisTurn += 1;
      addLog(state, 'corvid', `Placed a face-down plot token in clearing ${c.id} (removed ${wCost} warrior${wCost > 1 ? 's' : ''}).`);
      break;
    }

    case 'corvidTrick': {
      if (action.faction !== 'corvid') throw new Error('Only the Corvids use Trick.');
      const cA = state.clearings[action.clearingA];
      const cB = state.clearings[action.clearingB];
      const pA = cA?.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot');
      const pB = cB?.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot');
      if (!pA || !pB || action.clearingA === action.clearingB || Boolean(pA.faceUp) !== Boolean(pB.faceUp)) {
        throw new Error('Must swap two face-up or two face-down plot tokens (13.5.4).');
      }
      if (isGovernorBlocking(state, 'corvid', action.clearingA) || isGovernorBlocking(state, 'corvid', action.clearingB)) {
        throw new Error('A Governing assembly prevents moving plot tokens there (17.2.3).');
      }
      useCorvidAction(state, p, 'use Trick');
      const tmpType = pA.plotType;
      pA.plotType = pB.plotType;
      pB.plotType = tmpType;
      addLog(state, 'corvid', `Trick! Swapped plot tokens between clearings ${action.clearingA} and ${action.clearingB}.`);
      break;
    }

    case 'corvidExert': {
      if (action.faction !== 'corvid' || state.turnPhase !== 'evening') {
        throw new Error('Corvids Exert in Evening (13.6.1).');
      }
      if (p.exertedThisTurn) throw new Error('Already Exerted this turn.');
      // 13.6.1 Take one Daylight action now; you will not draw cards this Evening.
      p.exertedThisTurn = true;
      p.actionsRemaining = 1;
      addLog(state, 'corvid', 'Exert! Taking 1 Daylight action instead of drawing cards in Evening.');
      break;
    }

    case 'corvidExposure': {
      const blocker = corvidExposureBlocker(state, action.faction, action.clearingId, action.cardId);
      if (blocker) throw new Error(blocker);
      const c = state.clearings[action.clearingId]!;
      const plotIdx = c.tokens.findIndex((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp);
      const card = ALL_CARDS[action.cardId]!;
      const plot = c.tokens[plotIdx]!;
      if (plot.plotType === action.guessedPlot) {
        removeTokenFromClearing(state, c.id, plotIdx, action.faction, { byExposure: true });
        addLog(state, action.faction, `Exposure SUCCESS! ${FACTIONS[action.faction].shortName} guessed ${action.guessedPlot} in clearing ${c.id} (+1 VP)!`);
      } else {
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        if (state.players.corvid.seatKind === 'bot') {
          // Rootbotics 2.8.1: a card given to a bot is discarded and the bot scores one VP
          discardCard(state, action.cardId);
          scoreVp(state, 'corvid', 1, 'Poor Manual Dexterity (failed Exposure)');
        } else state.players.corvid.hand.push(action.cardId);
        addLog(state, action.faction, `Exposure FAILED in clearing ${c.id} (was not ${action.guessedPlot}); gave ${card.name} to Corvids.`);
      }
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 13.3 Faction Setup: Scatter (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(_state: GameState, p: PlayerState): void {
  p.corvidRecruitedThisTurn = false;
  p.exertedThisTurn = false;
  p.corvidBirdsongStep = 'craft';
}

function daylight(_state: GameState, p: PlayerState): void {
  p.actionsRemaining = 3;
  p.plotsPlacedThisTurn = 0;
}

function evening(_state: GameState, p: PlayerState): void {
  // Unused Daylight actions do not carry into Evening; Exert grants exactly one (13.6.1).
  p.actionsRemaining = 0;
}

function endEvening(state: GameState, p: PlayerState): void {
  // 13.6.2 Draw (skipped if the Corvids Exerted, 13.6.1), then discard down to five.
  if (!p.exertedThisTurn) {
    const faceUpExtortions = Object.values(state.clearings).reduce(
      (acc, c) =>
        acc +
        c.tokens.filter((t) => t.owner === 'corvid' && t.type === 'plot' && t.plotType === 'extortion' && t.faceUp)
          .length,
      0,
    );
    drawCards(state, 'corvid', 1 + faceUpExtortions);
  }
  checkHandLimitAndEndTurn(state, 'corvid');
}

function payForMove(state: GameState, p: PlayerState, _action: MoveAction): 'standard' | 'handled' {
  useCorvidAction(state, p, 'move');
  return 'standard';
}

function payForBattle(state: GameState, p: PlayerState, _action: BattleAction): void {
  useCorvidAction(state, p, 'battle');
}

/** Full Removal by a Bomb (9.2.2.I): the Vagabond damages `remaining` items of their choice, one prompt per item. */
function promptBombDamage(state: GameState, vbFaction: FactionId, remaining: number, clearingId: number): void {
  const vb = state.players[vbFaction];
  if (!vb || remaining <= 0) return;
  const undamaged = vb.vagabondItems.filter((it) => !it.damaged);
  if (undamaged.length <= remaining) {
    damageVagabondItems(state, vbFaction, remaining);
    addLog(state, vbFaction, `${FACTIONS[vbFaction].shortName} damaged ${undamaged.length} item(s) from the Bomb in clearing ${clearingId}.`);
    return;
  }
  state.pendingPrompts.push({
    id: `corvid_bomb_${vbFaction}_${state.log.length}_${remaining}`,
    kind: 'corvidBombVagabondDamage',
    faction: vbFaction,
    module: 'corvid',
    clearingId,
    promptText: `Corvid Bomb in clearing ${clearingId}: choose an item to damage (${remaining} left, Full Removal 9.2.2.I).`,
    options: undamaged.map((it) => ({ key: it.id, label: `Damage ${it.type}${it.exhausted ? ' (exhausted)' : ''}` })),
    // AI default: an exhausted item first (same as the automatic choice).
    defaultChoice: (undamaged.find((it) => it.exhausted) ?? undamaged[0])!.id,
    data: { remaining },
  });
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, _p: PlayerState): boolean {
  if (prompt.kind !== 'corvidBombVagabondDamage') return false;
  damageVagabondItems(state, prompt.faction, 1, [choice]);
  const remaining = Number(prompt.data?.remaining ?? 1) - 1;
  if (remaining > 0) promptBombDamage(state, prompt.faction, remaining, prompt.clearingId ?? 0);
  else addLog(state, prompt.faction, `${FACTIONS[prompt.faction].shortName} damaged 3 items from the Bomb in clearing ${prompt.clearingId}.`);
  return true;
}

export const corvidModule: FactionModule = { applyAction, setup, birdsong, daylight, evening, endEvening, payForMove, payForBattle, answerPrompt };
