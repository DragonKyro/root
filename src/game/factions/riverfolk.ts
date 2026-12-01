// Riverfolk Company: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  FACTIONS,
} from '../cards';
import {
  addLog,
  canPlaceInClearing,
  continueTradeDisruption,
  defaultFundOwner,
  discardCard,
  drawCards,
  getClearingBaseSuit,
  getClearingRuler,
  hasFactionPieceInClearing,
  removeRiverfolkFund,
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
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  isPhaseStartWindow,
} from '../engine';
import type { FactionModule, MoveAction, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

export type RiverfolkService = 'handCard' | 'riverboats' | 'mercenaries';

const isVagabond = (f: FactionId) => f === 'vagabond' || f === 'vagabond2';

/**
 * 11.2.6 The services window: at the start of the buyer's own Birdsong, before they take any
 * other Birdsong action (engine `isPhaseStartWindow`: only start-of-phase effects so far).
 */
export function riverfolkServicesWindowOpen(state: GameState, buyer: FactionId): boolean {
  return (
    Boolean(state.players.riverfolk) &&
    Boolean(state.players[buyer]) &&
    buyer !== 'riverfolk' &&
    state.phase === 'playing' &&
    state.turnPhase === 'birdsong' &&
    state.factions[state.activePlayerIndex] === buyer &&
    isPhaseStartWindow(state)
  );
}

/** 11.2.6.II One service plus one per clearing with a trade post and the buyer's faction pieces. */
export function riverfolkServiceLimit(state: GameState, buyer: FactionId): number {
  const withBuyer = Object.values(state.clearings).filter(
    (c) =>
      c.tokens.some((t) => t.owner === 'riverfolk' && t.type.startsWith('tradepost_')) &&
      hasFactionPieceInClearing(state, buyer, c.id),
  ).length;
  return 1 + withBuyer;
}

/** Why `buyer` cannot buy `service` right now (null = can buy, ignoring the hand-card choice). */
export function riverfolkServiceBlocker(state: GameState, buyer: FactionId, service: RiverfolkService): string | null {
  const rf = state.players.riverfolk;
  const p = state.players[buyer];
  if (!rf || !p) return 'The Riverfolk Company is not in play.';
  if (buyer === 'riverfolk') return 'The Riverfolk cannot buy their own services.';
  if (!riverfolkServicesWindowOpen(state, buyer)) {
    return 'Services are bought only at the start of your Birdsong, before any other Birdsong action (11.2.6).';
  }
  if (p.servicesBoughtThisTurn >= riverfolkServiceLimit(state, buyer)) {
    return 'Service limit reached: one plus one per clearing with a trade post and your pieces (11.2.6.II).';
  }
  const cost = rf.serviceCosts[service];
  if (isVagabond(buyer)) {
    if (service === 'mercenaries') return 'The Vagabond cannot buy Riverfolk Mercenaries (11.2.7.IIIb).';
    const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted).length;
    if (ready < cost) return `Need ${cost} unexhausted, undamaged items to pay (11.2.6.III).`;
    if (rf.warriorsInSupply < cost) return 'The Riverfolk have no warriors left to place in Payments (11.2.6.III).';
  } else if (p.warriorsInSupply < cost) {
    return `Need ${cost} warriors in your supply to pay (11.2.6.I).`;
  }
  if (service === 'handCard' && rf.hand.length === 0) return 'The Riverfolk have no cards in hand.';
  if (service === 'riverboats' && p.hasRiverboatsThisTurn) return 'Riverboats already bought this turn.';
  if (service === 'mercenaries' && p.hasMercenariesThisTurn) return 'Mercenaries already bought this turn.';
  return null;
}

/** True if `buyer` could buy at least one Riverfolk service right now (used for the Birdsong window). */
export function canBuyAnyRiverfolkService(state: GameState, buyer: FactionId): boolean {
  return (['handCard', 'riverboats', 'mercenaries'] as const).some((s) => riverfolkServiceBlocker(state, buyer, s) === null);
}

/** Take one fund (default: the one that keeps the most same-owner pairs). */
function takeFund(p: PlayerState, fundOwner: FactionId | undefined, what: string): FactionId {
  const owner = fundOwner ?? defaultFundOwner(p.funds);
  if (!owner || !p.funds.includes(owner)) {
    throw new Error(
      fundOwner ? `No ${FACTIONS[fundOwner].shortName} warrior in your Funds box to ${what}.` : `Need 1 fund to ${what} (11.2.4).`,
    );
  }
  p.funds.splice(p.funds.indexOf(owner), 1);
  return owner;
}

/** Commit a fund (moves it to the Committed box). */
function commitFund(p: PlayerState, fundOwner: FactionId | undefined, what: string): void {
  p.committed.push(takeFund(p, fundOwner, what));
}

/** Spend a fund (returns the warrior to its owner's supply). */
function spendFund(state: GameState, p: PlayerState, fundOwner: FactionId | undefined, what: string): void {
  const owner = takeFund(p, fundOwner, what);
  state.players[owner].warriorsInSupply += 1;
}

function assertRiverfolkDaylight(state: GameState, faction: FactionId, what: string): void {
  if (faction !== 'riverfolk' || state.turnPhase !== 'daylight') throw new Error(`The Riverfolk ${what} in Daylight (11.5).`);
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === RIVERFOLK COMPANY ===
    case 'riverfolkBuyService': {
      const rf = state.players.riverfolk;
      const blocker = riverfolkServiceBlocker(state, action.faction, action.service);
      if (blocker || !rf) throw new Error(blocker ?? 'The Riverfolk Company is not in play.');
      const cost = rf.serviceCosts[action.service];
      if (action.service === 'handCard' && (!action.cardId || !rf.hand.includes(action.cardId))) {
        throw new Error('Choose a card from the Riverfolk hand (11.2.7.I).');
      }
      if (isVagabond(action.faction)) {
        // 11.2.6.III The Vagabond exhausts items; the Riverfolk place their own warriors in Payments.
        const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
        let chosen = ready.slice(0, cost);
        if (action.itemIds) {
          const ids = [...new Set(action.itemIds)];
          if (ids.length !== cost || ids.length !== action.itemIds.length) {
            throw new Error(`Choose exactly ${cost} different items to exhaust.`);
          }
          chosen = ids.map((id) => {
            const it = ready.find((x) => x.id === id);
            if (!it) throw new Error('Items used to pay must be unexhausted and undamaged.');
            return it;
          });
        }
        for (const it of chosen) {
          it.exhausted = true;
          rf.payments.push('riverfolk');
          rf.warriorsInSupply -= 1;
        }
      } else {
        for (let i = 0; i < cost; i++) {
          rf.payments.push(action.faction);
          p.warriorsInSupply -= 1;
        }
      }

      if (action.service === 'handCard') {
        rf.hand.splice(rf.hand.indexOf(action.cardId!), 1);
        p.hand.push(action.cardId!);
      } else if (action.service === 'riverboats') {
        p.hasRiverboatsThisTurn = true;
      } else {
        p.hasMercenariesThisTurn = true;
      }
      p.servicesBoughtThisTurn += 1;
      const what = action.service === 'handCard' ? `Hand Card (${ALL_CARDS[action.cardId!]?.name ?? action.cardId})` : action.service;
      addLog(state, action.faction, `Bought Riverfolk service [${what}] for ${cost}.`);
      break;
    }

    case 'riverfolkDraw': {
      assertRiverfolkDaylight(state, action.faction, 'draw');
      commitFund(p, action.fundOwner, 'commit');
      drawCards(state, 'riverfolk', 1);
      addLog(state, 'riverfolk', 'Committed 1 fund to draw 1 card.');
      break;
    }

    case 'riverfolkRecruit': {
      assertRiverfolkDaylight(state, action.faction, 'recruit');
      if (p.warriorsInSupply <= 0) throw new Error('No Riverfolk warriors in supply.');
      const c = state.clearings[action.clearingId];
      if (!c || !c.isRiver || !canPlaceInClearing(state, 'riverfolk', c.id)) {
        throw new Error('Recruit places a warrior in a clearing with a river (11.5.5).');
      }
      spendFund(state, p, action.fundOwner, 'spend');
      c.warriors.riverfolk = (c.warriors.riverfolk ?? 0) + 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'riverfolk', `Spent 1 fund to recruit 1 warrior in river clearing ${c.id}.`);
      break;
    }

    case 'riverfolkTradePost': {
      assertRiverfolkDaylight(state, action.faction, 'establish trade posts');
      const c = state.clearings[action.clearingId];
      if (!c || c.tokens.some((t) => t.type.startsWith('tradepost_')) || !canPlaceInClearing(state, 'riverfolk', c.id)) {
        throw new Error('Clearing already has a trade post or is blocked.');
      }
      const ruler = getClearingRuler(state, c.id);
      if (!ruler) throw new Error('Clearing must be ruled by a player to establish a Trade Post (11.5.6.I).');
      const rulerFundsCount = p.funds.filter((f) => f === ruler).length;
      if (rulerFundsCount < 2) {
        throw new Error(`Must spend 2 funds belonging to the clearing's ruler (${FACTIONS[ruler].shortName}) (11.5.6.II).`);
      }
      const suit = getClearingBaseSuit(state, c.id);
      const slotIdx = p.tradePostsBuilt[suit].findIndex((built, i) => !built && !p.tradePostsDestroyed[suit][i]);
      if (slotIdx < 0) throw new Error(`No ${suit} trade posts left on track.`);

      // Spend 2 funds of ruler
      spendFund(state, p, ruler, 'spend');
      spendFund(state, p, ruler, 'spend');

      p.tradePostsBuilt[suit][slotIdx] = true;
      c.tokens.push({
        id: `tp_${suit}_${c.id}_${state.log.length}`,
        owner: 'riverfolk',
        type: `tradepost_${suit}`,
      });
      if (p.warriorsInSupply > 0) {
        c.warriors.riverfolk = (c.warriors.riverfolk ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }
      addLog(state, 'riverfolk', `Established ${suit} Trade Post with garrison in clearing ${c.id}!`);
      scoreVp(state, 'riverfolk', 2, `Trade Post in clearing ${c.id}`);
      break;
    }

    case 'riverfolkSetPrices': {
      // 11.6.2 Set Costs: the last step of the Riverfolk Evening (after discarding down to five).
      if (action.faction !== 'riverfolk' || state.turnPhase !== 'evening') {
        throw new Error('The Riverfolk set costs in Evening (11.6.2).');
      }
      const costs = [action.handCard, action.riverboats, action.mercenaries];
      if (costs.some((v) => !Number.isInteger(v) || v < 1 || v > 4)) throw new Error('Service costs are 1 to 4.');
      p.serviceCosts = {
        handCard: action.handCard,
        riverboats: action.riverboats,
        mercenaries: action.mercenaries,
      };
      addLog(
        state,
        'riverfolk',
        `Set Service Costs: Hand Card=${action.handCard}, Riverboats=${action.riverboats}, Mercenaries=${action.mercenaries}.`,
      );
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 11.3 Faction Setup: river warriors, Payments, starting prices (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(state: GameState, p: PlayerState): void {
  // 11.4.1 Protectionism
  if (p.payments.length === 0 && p.warriorsInSupply > 0) {
    const addCount = Math.min(2, p.warriorsInSupply);
    for (let i = 0; i < addCount; i++) {
      p.payments.push('riverfolk');
      p.warriorsInSupply -= 1;
    }
    addLog(state, 'riverfolk', `Protectionism: Placed ${addCount} warrior(s) in Payments.`);
  }
  // 11.4.2 Score Dividends
  const anyTradePostOnMap = Object.values(state.clearings).some((c) =>
    c.tokens.some((t) => t.owner === 'riverfolk' && t.type.startsWith('tradepost_')),
  );
  if (anyTradePostOnMap && p.funds.length >= 2) {
    const divVp = Math.floor(p.funds.length / 2);
    scoreVp(state, 'riverfolk', divVp, 'Dividends');
  }
  // 11.4.3 Gather Funds
  p.funds.push(...p.payments, ...p.committed);
  p.payments = [];
  p.committed = [];
  advancePhaseUnlessOptional(state, 'daylight');
}

/** 11.6.1 Discard Cards: down to five (the player chooses), before Set Costs. */
function discardDownToFiveStep(state: GameState, p: PlayerState): void {
  if (p.hand.length <= 5) return;
  if (p.seatKind !== 'human') {
    while (p.hand.length > 5) {
      const nonBird = p.hand.findIndex((cid) => ALL_CARDS[cid]?.suit !== 'bird');
      const [cid] = p.hand.splice(nonBird >= 0 ? nonBird : 0, 1);
      if (cid) discardCard(state, cid);
    }
    return;
  }
  state.pendingPrompts.push({
    id: `rf_discard_${state.log.length}_${p.hand.length}`,
    kind: 'discardDownToFive',
    faction: 'riverfolk',
    module: 'riverfolk',
    promptText: `Evening: you have ${p.hand.length} cards (hand limit is 5). Choose a card to discard (11.6.1).`,
    options: p.hand.map((cid) => ({ key: cid, label: `Discard ${ALL_CARDS[cid]?.name ?? cid} (${ALL_CARDS[cid]?.suit})` })),
  });
}

function evening(state: GameState, p: PlayerState): void {
  // 11.6.1 Discard first; the player then stays in Evening for 11.6.2 Set Costs (riverfolkSetPrices) and ends it.
  discardDownToFiveStep(state, p);
}

function endEvening(state: GameState, _p: PlayerState): void {
  checkHandLimitAndEndTurn(state, 'riverfolk');
}

function payForMove(state: GameState, p: PlayerState, action: MoveAction): 'standard' | 'handled' {
  if (state.turnPhase !== 'daylight') throw new Error('The Riverfolk move in Daylight (11.5.1).');
  commitFund(p, action.fundOwner, 'commit for a move');
  return 'standard';
}

function payForBattle(state: GameState, p: PlayerState, action: BattleAction): void {
  if (state.turnPhase !== 'daylight') throw new Error('The Riverfolk battle in Daylight (11.5.2).');
  commitFund(p, action.fundOwner, 'commit for a battle');
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  if (prompt.kind === 'riverfolkTradeDisruption') {
    const fundOwner = choice as FactionId;
    if (!removeRiverfolkFund(state, fundOwner)) throw new Error('That fund is not in the Funds box.');
    addLog(state, 'riverfolk', `Trade Disruption: removed a ${FACTIONS[fundOwner].shortName} fund.`);
    continueTradeDisruption(state, Number(prompt.data?.remaining ?? 1) - 1, Number(prompt.data?.queued ?? 0));
    return true;
  }
  if (prompt.kind === 'discardDownToFive') {
    p.hand.splice(p.hand.indexOf(choice), 1);
    discardCard(state, choice);
    discardDownToFiveStep(state, p);
    return true;
  }
  return false;
}

export const riverfolkModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  evening,
  endEvening,
  payForMove,
  payForBattle,
  answerPrompt,
};
