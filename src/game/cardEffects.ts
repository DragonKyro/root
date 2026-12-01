// Crafted card effects (Law 4.1.3): persistent cards used as actions (`usePersistentCard`), the
// automatic start-of-Birdsong cards (Better Burrow Bank, Coffin Makers) and their prompts.
//
// Timing windows come from the sets in engine.ts: BIRDSONG/DAYLIGHT/EVENING_TIMED_CARDS (phase),
// START_OF_PHASE_CARDS ("At start of ...": before anything else in the phase, 1.4.1) and
// END_OF_PHASE_CARDS ("At end of ...": after everything else). Battle-time cards (Armorers, Sappers,
// Brutal Tactics, Partisans, Scouting Party) are resolved by combat.ts; always-on cards (Boat Builders,
// Corvid Planners, Soup Kitchens, Tunnels, Master Engravers, Murine Brokers) by rules.ts.
//
// Every parameter of a card use is optional: when omitted the engine picks a sensible legal default
// (the AI relies on this), and `canUsePersistentCardNow` dry-runs the default to decide whether a
// phase window must stay open.
import { ALL_CARDS, FACTIONS } from './cards';
import { canInitiateBattle, startBattle } from './combat';
import {
  BIRDSONG_TIMED_CARDS,
  DAYLIGHT_TIMED_CARDS,
  END_OF_PHASE_CARDS,
  EVENING_TIMED_CARDS,
  START_OF_PHASE_CARDS,
  isPhaseEndLocked,
  isPhaseStartWindow,
  moveWarriors,
} from './engine';
import { factionModuleFor } from './factions';
import { rngInt } from './rng';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  damageVagabondItems,
  discardCard,
  drawCards,
  getAdjacentClearings,
  getClearingRuler,
  getClearingSuits,
  isGovernorBlocking,
  removeAllEnemyPiecesInClearing,
  removeWarriorsFromClearing,
  scoreVp,
  triggerOutrage,
  warriorsAt,
  type RemovalEvent,
} from './rules';
import type { Action, CardDef, FactionId, GameState, PendingPrompt, PlayerState, TurnPhase } from './types';

type UseCardAction = Extract<Action, { type: 'usePersistentCard' }>;

const isVagabond = (f: FactionId) => f === 'vagabond' || f === 'vagabond2';
const short = (f: FactionId) => FACTIONS[f]?.shortName ?? f;

export interface PersistentCardWindow {
  phase: TurnPhase;
  when: 'start' | 'any' | 'end';
}

/** The phase window in which a persistent card effect is used, or null if it is not used as an action. */
export function persistentCardWindow(effectId: string): PersistentCardWindow | null {
  const phase: TurnPhase | null = BIRDSONG_TIMED_CARDS.has(effectId)
    ? 'birdsong'
    : DAYLIGHT_TIMED_CARDS.has(effectId)
      ? 'daylight'
      : EVENING_TIMED_CARDS.has(effectId)
        ? 'evening'
        : null;
  if (!phase) return null;
  const when = START_OF_PHASE_CARDS.has(effectId) ? 'start' : END_OF_PHASE_CARDS.has(effectId) ? 'end' : 'any';
  return { phase, when };
}

/** Short timing label for UI ("start of Daylight", "Birdsong", ...). */
export function persistentCardWindowLabel(effectId: string): string {
  const w = persistentCardWindow(effectId);
  if (!w) return 'automatic';
  const ph = w.phase.charAt(0).toUpperCase() + w.phase.slice(1);
  return w.when === 'start' ? `start of ${ph}` : w.when === 'end' ? `end of ${ph}` : ph;
}

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------

function removeFromPlayArea(p: PlayerState, cardId: string): void {
  const idx = p.playArea.indexOf(cardId);
  if (idx >= 0) p.playArea.splice(idx, 1);
}

function discardFromPlayArea(state: GameState, p: PlayerState, cardId: string): void {
  removeFromPlayArea(p, cardId);
  discardCard(state, cardId);
  if (ALL_CARDS[cardId]?.effectId === 'coffin_makers') state.coffinMakersCount = 0; // warriors on it go home
}

function otherPlayers(state: GameState, f: FactionId): FactionId[] {
  return state.factions.filter((o) => o !== f && state.players[o]);
}

function otherWithMostCards(state: GameState, f: FactionId): FactionId | undefined {
  return otherPlayers(state, f)
    .filter((o) => state.players[o]!.hand.length > 0)
    .sort((a, b) => state.players[b]!.hand.length - state.players[a]!.hand.length)[0];
}

/** Lowest-VP other player still on the score track (good default for "another player scores"). */
function weakestOtherPlayer(state: GameState, f: FactionId): FactionId | undefined {
  const others = otherPlayers(state, f);
  const scoring = others.filter((o) => !state.players[o]!.activatedDominance && !state.players[o]!.coalitionWith);
  const pool = scoring.length > 0 ? scoring : others;
  return [...pool].sort((a, b) => state.players[a]!.vp - state.players[b]!.vp)[0];
}

function requireOtherPlayer(state: GameState, f: FactionId, target: FactionId | undefined, cardName: string): FactionId {
  if (!target || target === f || !state.players[target] || !state.factions.includes(target)) {
    throw new Error(`${cardName}: choose another player (card text).`);
  }
  return target;
}

function vagabondClearing(p: PlayerState): number | null {
  const n = Number(p.vagabondClearingOrForest);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Clearings (ids) with the faction's movable pieces, most warriors first. */
function ownMoveOrigins(state: GameState, f: FactionId): number[] {
  const p = state.players[f]!;
  if (isVagabond(f)) {
    const cid = vagabondClearing(p);
    return cid ? [cid] : [];
  }
  const ids = Object.values(state.clearings)
    .filter((c) => (c.warriors[f] ?? 0) > 0)
    .sort((a, b) => (b.warriors[f] ?? 0) - (a.warriors[f] ?? 0))
    .map((c) => c.id);
  if (f === 'duchy' && warriorsAt(state, 'duchy', 0) > 0) ids.push(0);
  return ids;
}

/** Default "take a move" (4.2): explicit params win; otherwise the first legal move from the largest stack. */
function resolveMoveParams(
  state: GameState,
  f: FactionId,
  a: UseCardAction,
  cardName: string,
): { from: number; to: number; count: number } {
  if (a.clearingId !== undefined && a.toClearingId !== undefined) {
    const count = isVagabond(f) ? 1 : a.count ?? warriorsAt(state, f, a.clearingId);
    return { from: a.clearingId, to: a.toClearingId, count };
  }
  const origins = a.clearingId !== undefined ? [a.clearingId] : ownMoveOrigins(state, f);
  for (const from of origins) {
    const dests = getAdjacentClearings(state, from, f).filter((to) => canMoveBetween(state, f, from, to));
    if (dests.length === 0) continue;
    // Prefer a destination without enemy warriors, then any.
    const to =
      dests.find((d) => d !== 0 && !state.factions.some((o) => areEnemies(state, f, o) && (state.clearings[d]?.warriors[o] ?? 0) > 0)) ??
      dests[0]!;
    const count = isVagabond(f) ? 1 : a.count ?? warriorsAt(state, f, from);
    return { from, to, count };
  }
  throw new Error(`${cardName}: you have no legal move (4.2).`);
}

/** A move granted by a card ("take a move"): rule & paths checked, Ferry/Outrage via moveWarriors. */
function performCardMove(state: GameState, f: FactionId, from: number, to: number, count: number, reason: string): void {
  const p = state.players[f]!;
  if (isVagabond(f)) {
    if (vagabondClearing(p) !== from) throw new Error(`${reason}: your pawn is not in clearing ${from}.`);
    if (!canMoveBetween(state, f, from, to)) throw new Error(`${reason}: cannot move from clearing ${from} to ${to} (4.2).`);
    p.vagabondClearingOrForest = String(to);
    addLog(state, f, `${reason}: moved the ${short(f)} pawn from clearing ${from} to ${to}.`);
    if (state.clearings[to]?.tokens.some((t) => t.type === 'sympathy')) triggerOutrage(state, f, to, 'moved into');
    return;
  }
  const avail = warriorsAt(state, f, from);
  if (!Number.isInteger(count) || count < 1 || count > avail) {
    throw new Error(`${reason}: choose 1-${avail} warriors to move from clearing ${from} (4.2).`);
  }
  if (!canMoveBetween(state, f, from, to)) {
    throw new Error(`${reason}: cannot move from clearing ${from} to ${to} (paths and rule, 4.2.1).`);
  }
  moveWarriors(state, f, from, to, count, { reason });
}

/** Best legal battle for `f` (most own warriors vs. fewest defenders), optionally limited to clearings. */
function bestBattle(state: GameState, f: FactionId, only?: number[]): { clearingId: number; defender: FactionId } | null {
  let best: { clearingId: number; defender: FactionId; score: number } | null = null;
  for (const c of Object.values(state.clearings)) {
    if (only && !only.includes(c.id)) continue;
    for (const d of state.factions) {
      if (d === f || !canInitiateBattle(state, f, d, c.id)) continue;
      const mine = isVagabond(f) ? 1 : countFactionWarriorsInClearing(c, f);
      const theirs = isVagabond(d) ? 1 : countFactionWarriorsInClearing(c, d);
      const targets = c.buildings.filter((b) => b.owner === d).length + c.tokens.filter((t) => t.owner === d).length;
      const score = mine - theirs + targets * 0.5;
      if (!best || score > best.score) best = { clearingId: c.id, defender: d, score };
    }
  }
  return best ? { clearingId: best.clearingId, defender: best.defender } : null;
}

function resolveBattleParams(state: GameState, f: FactionId, a: UseCardAction, cardName: string, only?: number[]) {
  if (a.clearingId !== undefined && a.targetFaction) {
    if (!canInitiateBattle(state, f, a.targetFaction, a.clearingId)) {
      throw new Error(`${cardName}: cannot battle ${short(a.targetFaction)} in clearing ${a.clearingId} (4.3).`);
    }
    return { clearingId: a.clearingId, defender: a.targetFaction };
  }
  const pick = bestBattle(state, f, a.clearingId !== undefined ? [a.clearingId] : only);
  if (!pick) throw new Error(`${cardName}: no legal battle (4.3).`);
  return pick;
}

// ---------------------------------------------------------------------------------------------
// Using a persistent card
// ---------------------------------------------------------------------------------------------

function checkWindow(state: GameState, f: FactionId, card: CardDef, win: PersistentCardWindow): void {
  const ph = win.phase.charAt(0).toUpperCase() + win.phase.slice(1);
  if (state.turnPhase !== win.phase) {
    throw new Error(`${card.name} can only be used ${win.when === 'start' ? 'at start of ' : win.when === 'end' ? 'at end of ' : 'in '}${ph} (card text).`);
  }
  if (win.when === 'start' && !isPhaseStartWindow(state)) {
    throw new Error(`${card.name} must be used at the start of ${ph}, before anything else in the phase (1.4.1).`);
  }
  if (win.when === 'end' && win.phase === 'birdsong') {
    // "At end of Birdsong" happens after everything else (1.4.1): the faction's Birdsong must be complete.
    const mod = factionModuleFor(f);
    if (mod?.endBirdsong) {
      const probe = structuredClone(state);
      try {
        mod.endBirdsong(probe, probe.players[f]!);
      } catch (e) {
        throw new Error(`${card.name} is used at end of Birdsong; finish your Birdsong first: ${(e as Error).message}`);
      }
    }
  }
}

/** Resolve `usePersistentCard` (validates ownership, once-per-turn use and the card's timing window). */
export function usePersistentCardAction(state: GameState, a: UseCardAction): void {
  const f = a.faction;
  const p = state.players[f]!;
  const card = ALL_CARDS[a.cardId];
  if (!card || card.kind !== 'persistent' || !p.playArea.includes(a.cardId)) {
    throw new Error('That crafted card is not in your play area (2.1.4).');
  }
  if (p.usedPersistentThisTurn.includes(a.cardId)) throw new Error(`${card.name} was already used this turn.`);
  const effect = card.effectId ?? '';
  const win = persistentCardWindow(effect);
  if (!win) throw new Error(`${card.name} is not used as an action: its effect applies automatically.`);
  checkWindow(state, f, card, win);

  switch (effect) {
    case 'royal_claim': {
      discardFromPlayArea(state, p, card.id);
      // The Burrow (virtual clearing 0) is a clearing the Duchy always rules (12.2.2).
      const ruled =
        Object.values(state.clearings).filter((c) => getClearingRuler(state, c.id) === f).length +
        (f === 'duchy' && state.players.duchy ? 1 : 0);
      addLog(state, f, `Royal Claim: ${short(f)} discarded Royal Claim (${ruled} ruled clearings).`);
      scoreVp(state, f, ruled, `Royal Claim (${ruled} ruled clearings)`);
      break;
    }

    case 'stand_deliver': {
      const target = requireOtherPlayer(state, f, a.targetFaction ?? otherWithMostCards(state, f), card.name);
      const tp = state.players[target]!;
      if (tp.seatKind === 'bot') {
        // Rootbotics 2.8.1: taking a card from a bot means drawing a card instead
        drawCards(state, f, 1);
        addLog(state, f, `Stand and Deliver!: ${short(target)} is a bot, so ${short(f)} drew a card instead.`);
      } else {
      if (tp.hand.length === 0) throw new Error(`${card.name}: ${short(target)} has no cards in hand.`);
      const [idx, nextRng] = rngInt(state.rngState, tp.hand.length);
      state.rngState = nextRng;
      const [taken] = tp.hand.splice(idx, 1);
      if (taken) p.hand.push(taken);
      addLog(state, f, `Stand and Deliver!: ${short(f)} took a random card from ${short(target)}.`);
      }
      scoreVp(state, target, 1, 'Stand and Deliver!');
      break;
    }

    case 'tax_collector': {
      const cid =
        a.clearingId ??
        Object.values(state.clearings)
          .filter((c) => (c.warriors[f] ?? 0) > 0 && !isGovernorBlocking(state, f, c.id))
          .sort((x, y) => (y.warriors[f] ?? 0) - (x.warriors[f] ?? 0))[0]?.id;
      if (cid === undefined || (state.clearings[cid]?.warriors[f] ?? 0) < 1) {
        throw new Error('Tax Collector: choose a clearing with one of your warriors.');
      }
      if (isGovernorBlocking(state, f, cid)) {
        throw new Error('Tax Collector: pieces cannot be removed at a Governing assembly (17.2.3).');
      }
      removeWarriorsFromClearing(state, cid, f, 1, f);
      drawCards(state, f, 1);
      addLog(state, f, `Tax Collector: removed 1 warrior in clearing ${cid} to draw 1 card.`);
      break;
    }

    case 'command_warren': {
      const b = resolveBattleParams(state, f, a, card.name);
      addLog(state, f, `Command Warren: ${short(f)} battles ${short(b.defender)} in clearing ${b.clearingId}.`);
      p.usedPersistentThisTurn.push(card.id); // mark before the battle (prompts may pause it)
      startBattle(state, b.clearingId, f, b.defender);
      return;
    }

    case 'cobbler': {
      const mv = resolveMoveParams(state, f, a, card.name);
      performCardMove(state, f, mv.from, mv.to, mv.count, 'Cobbler');
      break;
    }

    case 'codebreakers': {
      const target = requireOtherPlayer(state, f, a.targetFaction ?? otherWithMostCards(state, f), card.name);
      p.inspectedHand = { faction: target, cards: [...state.players[target]!.hand], turn: state.turnNumber };
      addLog(state, f, `Codebreakers: ${short(f)} inspected ${short(target)}'s hand.`);
      break;
    }

    case 'saboteurs': {
      const targets = saboteursTargets(state, f);
      const pick =
        a.targetCardId !== undefined
          ? targets.find((t) => t.cardId === a.targetCardId && (!a.targetFaction || t.faction === a.targetFaction))
          : targets.find((t) => !a.targetFaction || t.faction === a.targetFaction);
      if (!pick) throw new Error('Saboteurs: choose a crafted card in an enemy play area.');
      discardFromPlayArea(state, state.players[pick.faction]!, pick.cardId);
      discardFromPlayArea(state, p, card.id);
      addLog(state, f, `Saboteurs: ${short(f)} discarded ${short(pick.faction)}'s ${ALL_CARDS[pick.cardId]?.name ?? pick.cardId}.`);
      break;
    }

    case 'eyrie_emigre': {
      const mv = resolveMoveParams(state, f, a, card.name);
      if (a.targetFaction && (!areEnemies(state, f, a.targetFaction) || countFactionPiecesInClearing(state, mv.to, a.targetFaction) <= 0)) {
        throw new Error(`Eyrie Emigre: ${short(a.targetFaction)} has no pieces to battle in clearing ${mv.to}.`);
      }
      performCardMove(state, f, mv.from, mv.to, mv.count, 'Eyrie Emigre');
      const defender = a.targetFaction ?? bestBattle(state, f, [mv.to])?.defender;
      p.usedPersistentThisTurn.push(card.id);
      if (defender && canInitiateBattle(state, f, defender, mv.to)) {
        addLog(state, f, `Eyrie Emigre: ${short(f)} battles ${short(defender)} in clearing ${mv.to}.`);
        startBattle(state, mv.to, f, defender);
      } else {
        // Printed card: if you cannot battle in the destination, discard this card.
        discardFromPlayArea(state, p, card.id);
        addLog(state, f, 'Eyrie Emigre: no battle possible in the destination clearing — the card is discarded.');
      }
      return;
    }

    case 'charm_offensive': {
      const target = requireOtherPlayer(state, f, a.targetFaction ?? weakestOtherPlayer(state, f), card.name);
      drawCards(state, f, 1);
      addLog(state, f, `Charm Offensive: ${short(f)} drew 1 card; ${short(target)} scores 1 VP.`);
      scoreVp(state, target, 1, 'Charm Offensive');
      break;
    }

    case 'informants': {
      if (p.informantsReplaceDraw) throw new Error('Informants: already replacing this Evening draw.');
      const ambushes = state.discardPile.filter((id) => ALL_CARDS[id]?.kind === 'ambush');
      const pick = a.targetCardId ?? ambushes[0];
      if (!pick || !ambushes.includes(pick)) throw new Error('Informants: choose an ambush card in the discard pile.');
      state.discardPile.splice(state.discardPile.indexOf(pick), 1);
      p.hand.push(pick);
      discardFromPlayArea(state, p, card.id);
      p.informantsReplaceDraw = true;
      addLog(state, f, `Informants: ${short(f)} took ${ALL_CARDS[pick]?.name ?? pick} from the discard pile instead of drawing.`);
      break;
    }

    case 'league_mice': {
      // Decide move vs battle first (explicit toClearingId = move; else battle if possible, else move).
      const wantsMove = a.toClearingId !== undefined || (!a.targetFaction && !bestBattle(state, f, a.clearingId !== undefined ? [a.clearingId] : undefined));
      exhaustCraftedItem(state, f, a.itemId, card.name);
      if (wantsMove) {
        const mv = resolveMoveParams(state, f, a, card.name);
        performCardMove(state, f, mv.from, mv.to, mv.count, 'League of Adventurous Mice');
      } else {
        const b = resolveBattleParams(state, f, a, card.name);
        p.usedPersistentThisTurn.push(card.id);
        addLog(state, f, `League of Adventurous Mice: ${short(f)} battles ${short(b.defender)} in clearing ${b.clearingId}.`);
        startBattle(state, b.clearingId, f, b.defender);
        return;
      }
      break;
    }

    case 'propaganda_bureau': {
      const pick = resolvePropaganda(state, f, a);
      const c = state.clearings[pick.clearingId]!;
      p.hand.splice(p.hand.indexOf(pick.cardId), 1);
      discardCard(state, pick.cardId);
      removeWarriorsFromClearing(state, c.id, pick.target, 1, f);
      c.warriors[f] = (c.warriors[f] ?? 0) + 1;
      p.warriorsInSupply -= 1;
      addLog(state, f, `Propaganda Bureau: replaced a ${short(pick.target)} warrior in clearing ${c.id} with a ${short(f)} warrior.`);
      break;
    }

    case 'false_orders': {
      const pick = resolveFalseOrders(state, f, a);
      const n = warriorsAt(state, pick.target, pick.from);
      const count = Math.ceil(n / 2);
      discardFromPlayArea(state, p, card.id);
      moveWarriors(state, pick.target, pick.from, pick.to, count, { reason: `False Orders (${short(f)})` });
      break;
    }

    case 'swap_meet': {
      const target = requireOtherPlayer(state, f, a.targetFaction ?? otherWithMostCards(state, f), card.name);
      const tp = state.players[target]!;
      if (tp.seatKind === 'bot') {
        // Rootbotics 2.8.1: taking a card from a bot means drawing a card instead
        drawCards(state, f, 1);
        addLog(state, f, `Swap Meet: ${short(target)} is a bot, so ${short(f)} drew a card instead.`);
      } else {
      if (tp.hand.length === 0) throw new Error(`${card.name}: ${short(target)} has no cards in hand.`);
      const [idx, nextRng] = rngInt(state.rngState, tp.hand.length);
      state.rngState = nextRng;
      const [taken] = tp.hand.splice(idx, 1);
      if (taken) p.hand.push(taken);
      addLog(state, f, `Swap Meet: ${short(f)} took a random card from ${short(target)}.`);
      }
      if (a.spendCardId !== undefined) {
        if (!p.hand.includes(a.spendCardId)) throw new Error('Swap Meet: the card to give must be in your hand.');
        giveCard(state, f, target, a.spendCardId);
      } else {
        p.usedPersistentThisTurn.push(card.id);
        state.pendingPrompts.push({
          id: `swap_meet_${f}_${state.log.length}`,
          kind: 'swapMeetGive',
          faction: f,
          targetFaction: target,
          promptText: `Swap Meet: choose a card to give to ${FACTIONS[target].name}.`,
          options: p.hand.map((cid) => ({ key: cid, label: `Give ${ALL_CARDS[cid]?.name ?? cid} (${ALL_CARDS[cid]?.suit})` })),
          defaultChoice: leastValuableCard(p.hand),
          data: { target },
        });
        return;
      }
      break;
    }

    case 'chorus_pond': {
      if (state.pondPile.length === 0) throw new Error('Chorus of the Pond: the Pond is empty.');
      p.hand.push(state.pondPile.pop()!);
      addLog(state, f, `Chorus of the Pond: ${short(f)} drew the top card of the Pond.`);
      break;
    }

    case 'amphibian_militia': {
      if (f === 'diaspora' || !state.players.diaspora) throw new Error('Amphibian Militia forces the Lilypad Diaspora (another player).');
      const pick = resolveMilitia(state, a);
      moveWarriors(state, 'diaspora', pick.from, pick.to, pick.count, { reason: `Amphibian Militia (${short(f)})` });
      break;
    }

    default:
      throw new Error(`${card.name} has no usable effect.`);
  }

  if (p.playArea.includes(card.id) && !p.usedPersistentThisTurn.includes(card.id)) p.usedPersistentThisTurn.push(card.id);
}

/**
 * Would `faction` be able to use `cardId` right now (with default parameters)? Dry-runs the effect
 * on a copy of the state. Used for phase windows (`hasOptionalWindowActions`), the UI and the AI.
 */
export function canUsePersistentCardNow(state: GameState, faction: FactionId, cardId: string): boolean {
  if (state.phase !== 'playing' || state.pendingPrompts.length > 0 || state.activeBattle) return false;
  if (state.factions[state.activePlayerIndex] !== faction) return false;
  const p = state.players[faction];
  const card = ALL_CARDS[cardId];
  if (!p || !card || !p.playArea.includes(cardId) || p.usedPersistentThisTurn.includes(cardId)) return false;
  const win = persistentCardWindow(card.effectId ?? '');
  if (!win || win.phase !== state.turnPhase) return false;
  if (win.when !== 'end' && isPhaseEndLocked(state)) return false;
  try {
    usePersistentCardAction(structuredClone(state), { type: 'usePersistentCard', faction, cardId });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Effect helpers
// ---------------------------------------------------------------------------------------------

/** Enemy crafted (persistent) cards Saboteurs can discard. */
export function saboteursTargets(state: GameState, f: FactionId): { faction: FactionId; cardId: string }[] {
  const out: { faction: FactionId; cardId: string }[] = [];
  for (const o of state.factions) {
    if (o === f || !areEnemies(state, f, o)) continue;
    for (const cid of state.players[o]?.playArea ?? []) {
      if (ALL_CARDS[cid]?.kind === 'persistent') out.push({ faction: o, cardId: cid });
    }
  }
  return out;
}

/** Exhaust one crafted item (League of Adventurous Mice). */
function exhaustCraftedItem(state: GameState, f: FactionId, itemId: string | undefined, cardName: string): void {
  const p = state.players[f]!;
  if (isVagabond(f)) {
    const it = itemId
      ? p.vagabondItems.find((x) => x.id === itemId)
      : p.vagabondItems.find((x) => !x.damaged && !x.exhausted && x.type !== 'boot' && x.type !== 'sword') ??
        p.vagabondItems.find((x) => !x.damaged && !x.exhausted);
    if (!it || it.damaged || it.exhausted) throw new Error(`${cardName}: choose an undamaged, unexhausted item to exhaust.`);
    it.exhausted = true;
    return;
  }
  if (f === 'knaves') {
    const it = itemId ? p.stashItems.find((x) => x.id === itemId) : p.stashItems.find((x) => x.faceUp);
    if (!it || !it.faceUp) throw new Error(`${cardName}: choose a face-up item in your Stash to exhaust.`);
    it.faceUp = false;
    return;
  }
  if (f === 'hundreds') throw new Error(`${cardName}: the Hundreds have a Hoard, not a Crafted Items box (14.2.4).`);
  const used = p.craftedItemsExhausted ?? 0;
  if (p.craftedItems.length - used < 1) throw new Error(`${cardName}: you have no unexhausted crafted item.`);
  p.craftedItemsExhausted = used + 1;
}

function resolvePropaganda(state: GameState, f: FactionId, a: UseCardAction): { clearingId: number; target: FactionId; cardId: string } {
  const p = state.players[f]!;
  if (p.warriorsInSupply < 1) throw new Error('Propaganda Bureau: you have no warriors in your supply.');
  // 17.2.3 Governors: no placing/removing at a Governing assembly (checked before any cost is paid).
  const okClearing = (cid: number, target: FactionId) =>
    areEnemies(state, f, target) &&
    (state.clearings[cid]?.warriors[target] ?? 0) > 0 &&
    canPlaceInClearing(state, f, cid) &&
    !isGovernorBlocking(state, f, cid);
  const matchingCard = (cid: number, prefer?: string) => {
    if (prefer !== undefined) return p.hand.includes(prefer) && cardMatchesClearing(state, ALL_CARDS[prefer]!.suit, cid) ? prefer : undefined;
    const m = p.hand.filter((id) => ALL_CARDS[id] && cardMatchesClearing(state, ALL_CARDS[id]!.suit, cid));
    return m.find((id) => ALL_CARDS[id]!.suit !== 'bird' && ALL_CARDS[id]!.kind !== 'dominance') ?? m[0];
  };
  if (a.clearingId !== undefined) {
    const target =
      a.targetFaction ??
      state.factions
        .filter((o) => okClearing(a.clearingId!, o))
        .sort((x, y) => (state.clearings[a.clearingId!]!.warriors[y] ?? 0) - (state.clearings[a.clearingId!]!.warriors[x] ?? 0))[0];
    if (!target || !okClearing(a.clearingId, target)) {
      throw new Error('Propaganda Bureau: choose an enemy warrior in a clearing where you can place a warrior.');
    }
    const cardId = matchingCard(a.clearingId, a.spendCardId);
    if (!cardId) throw new Error(`Propaganda Bureau: spend a card matching clearing ${a.clearingId}.`);
    return { clearingId: a.clearingId, target, cardId };
  }
  // Default: a clearing where we already have pieces (to take rule), else any.
  const clearings = Object.values(state.clearings).sort(
    (x, y) => Number(countFactionPiecesInClearing(state, y.id, f) > 0) - Number(countFactionPiecesInClearing(state, x.id, f) > 0),
  );
  for (const c of clearings) {
    for (const o of state.factions) {
      if (a.targetFaction && o !== a.targetFaction) continue;
      if (!okClearing(c.id, o)) continue;
      const cardId = matchingCard(c.id, a.spendCardId);
      if (cardId) return { clearingId: c.id, target: o, cardId };
    }
  }
  throw new Error('Propaganda Bureau: no enemy warrior in a clearing matching a card in your hand.');
}

function resolveFalseOrders(state: GameState, f: FactionId, a: UseCardAction): { target: FactionId; from: number; to: number } {
  const legal = (target: FactionId, from: number, to: number) =>
    !isVagabond(target) &&
    areEnemies(state, f, target) &&
    warriorsAt(state, target, from) > 0 &&
    canMoveBetween(state, target, from, to, { ignoreRule: true });
  if (a.targetFaction && a.clearingId !== undefined && a.toClearingId !== undefined) {
    if (!legal(a.targetFaction, a.clearingId, a.toClearingId)) {
      throw new Error('False Orders: the enemy must have warriors in the first clearing and be able to move to the second (ignoring rule).');
    }
    return { target: a.targetFaction, from: a.clearingId, to: a.toClearingId };
  }
  // Default: push the biggest enemy stack out of a clearing where we have pieces, to a clearing without ours.
  let best: { target: FactionId; from: number; to: number; score: number } | null = null;
  for (const c of Object.values(state.clearings)) {
    if (a.clearingId !== undefined && c.id !== a.clearingId) continue;
    for (const o of state.factions) {
      if (a.targetFaction && o !== a.targetFaction) continue;
      const n = warriorsAt(state, o, c.id);
      if (n === 0) continue;
      const dests = getAdjacentClearings(state, c.id, o).filter((to) => to !== 0 && legal(o, c.id, to));
      if (a.toClearingId !== undefined && !dests.includes(a.toClearingId)) continue;
      const to = a.toClearingId ?? dests.find((d) => countFactionPiecesInClearing(state, d, f) === 0) ?? dests[0];
      if (to === undefined) continue;
      const score = n + (countFactionPiecesInClearing(state, c.id, f) > 0 ? 10 : 0);
      if (!best || score > best.score) best = { target: o, from: c.id, to, score };
    }
  }
  if (!best) throw new Error('False Orders: no enemy warriors that can be moved.');
  return best;
}

function resolveMilitia(state: GameState, a: UseCardAction): { from: number; to: number; count: number } {
  const hasEnclave = (cid: number) => state.clearings[cid]?.tokens.some((t) => t.owner === 'diaspora' && t.type.startsWith('enclave')) ?? false;
  const from =
    a.clearingId ??
    Object.values(state.clearings)
      .filter((c) => hasEnclave(c.id) && (c.warriors.diaspora ?? 0) > 0)
      .sort((x, y) => (y.warriors.diaspora ?? 0) - (x.warriors.diaspora ?? 0))[0]?.id;
  if (from === undefined || !hasEnclave(from) || warriorsAt(state, 'diaspora', from) < 1) {
    throw new Error('Amphibian Militia: choose a clearing with an enclave and Diaspora warriors.');
  }
  const dests = getAdjacentClearings(state, from, 'diaspora').filter((to) => canMoveBetween(state, 'diaspora', from, to, { ignoreRule: true }));
  const to = a.toClearingId ?? dests[0];
  if (to === undefined || !dests.includes(to)) throw new Error('Amphibian Militia: the Diaspora warriors cannot move there.');
  const n = warriorsAt(state, 'diaspora', from);
  const count = a.count ?? n;
  if (count < 1 || count > n) throw new Error(`Amphibian Militia: choose 1-${n} warriors.`);
  return { from, to, count };
}

function giveCard(state: GameState, from: FactionId, to: FactionId, cardId: string): void {
  const p = state.players[from]!;
  p.hand.splice(p.hand.indexOf(cardId), 1);
  if (state.players[to]!.seatKind === 'bot') {
    // Rootbotics 2.8.1: a card given to a bot is discarded and the bot scores one VP
    discardCard(state, cardId);
    scoreVp(state, to, 1, 'Poor Manual Dexterity (given a card)');
  } else state.players[to]!.hand.push(cardId);
  addLog(state, from, `Swap Meet: ${short(from)} gave a card to ${short(to)}.`);
}

/** Cheapest card to give away / discard (non-bird, non-ambush, non-dominance first). */
export function leastValuableCard(hand: string[]): string | undefined {
  const rank = (id: string) => {
    const c = ALL_CARDS[id];
    if (!c) return 0;
    if (c.kind === 'dominance') return 5;
    if (c.suit === 'bird') return 4;
    if (c.kind === 'ambush') return 3;
    if (c.kind === 'persistent' || c.kind === 'immediate') return 2;
    return 1;
  };
  return [...hand].sort((a, b) => rank(a) - rank(b))[0];
}

// ---------------------------------------------------------------------------------------------
// Automatic start-of-Birdsong cards and core card prompts
// ---------------------------------------------------------------------------------------------

/**
 * Better Burrow Bank: "At start of Birdsong, you and another player draw a card." The owner chooses
 * the other player (prompt for humans, default for AI). Returns true if paused for the prompt.
 */
export function resolveBetterBurrowBank(state: GameState, faction: FactionId): boolean {
  const p = state.players[faction]!;
  if (!p.playArea.some((id) => ALL_CARDS[id]?.effectId === 'better_burrow_bank')) return false;
  const others = otherPlayers(state, faction);
  if (others.length === 0) {
    drawCards(state, faction, 1);
    return false;
  }
  // Default: a bot (it draws nothing) or the weakest player.
  const def = others.find((o) => state.players[o]!.seatKind === 'bot') ?? weakestOtherPlayer(state, faction) ?? others[0]!;
  if (others.length === 1 || p.seatKind !== 'human') {
    applyBetterBurrowBank(state, faction, others.length === 1 ? others[0]! : def);
    return false;
  }
  state.pendingPrompts.push({
    id: `bbb_${faction}_${state.log.length}`,
    kind: 'betterBurrowBank',
    faction,
    promptText: 'Better Burrow Bank: you draw a card — choose another player to draw a card too.',
    options: others.map((o) => ({ key: o, label: `${FACTIONS[o].name} draws 1` })),
    defaultChoice: def,
  });
  return true;
}

export function applyBetterBurrowBank(state: GameState, owner: FactionId, other: FactionId): void {
  drawCards(state, owner, 1);
  drawCards(state, other, 1);
  addLog(state, owner, `Better Burrow Bank: ${short(owner)} and ${short(other)} each drew 1 card.`);
}

/** Coffin Makers: at start of its owner's Birdsong, 1 VP per 5 warriors removed since, then return them. */
export function resolveCoffinMakers(state: GameState, faction: FactionId): void {
  const p = state.players[faction]!;
  if (!p.playArea.includes('ep_coffin_makers')) return;
  const n = state.coffinMakersCount ?? 0;
  state.coffinMakersCount = 0;
  const vp = Math.floor(n / 5);
  addLog(state, faction, `Coffin Makers: ${n} warrior(s) removed since last turn.`);
  if (vp > 0) scoreVp(state, faction, vp, `Coffin Makers (${n} warriors)`);
}

/**
 * Favor of the Foxes/Rabbits/Mice: remove all enemy pieces in every clearing of the suit. An enemy
 * Vagabond there damages 3 items (9.2.2.I Full Removal) of HIS choice: a human Vagabond is prompted
 * one item at a time (`favorVagabondItems`); AI/bots use the default order.
 */
export function resolveFavor(state: GameState, faction: FactionId, suit: 'fox' | 'rabbit' | 'mouse'): void {
  const clearings = Object.values(state.clearings).filter((c) => getClearingSuits(state, c.id).includes(suit));
  const vbs = state.factions.filter((f) => {
    if (!isVagabond(f) || !areEnemies(state, faction, f)) return false;
    const cid = vagabondClearing(state.players[f]!);
    return cid !== null && clearings.some((c) => c.id === cid) && !isGovernorBlocking(state, faction, cid);
  });
  const event: RemovalEvent = { vagabondDamageByCaller: vbs };
  for (const c of clearings) removeAllEnemyPiecesInClearing(state, c.id, faction, event);
  addLog(state, faction, `FAVOR OF THE ${suit.toUpperCase()}S! Removed all enemy pieces in all ${suit} clearings!`);
  for (const vb of vbs) continueFavorItemDamage(state, vb, 3);
}

function continueFavorItemDamage(state: GameState, vb: FactionId, remaining: number): void {
  const p = state.players[vb]!;
  const undamaged = p.vagabondItems.filter((it) => !it.damaged);
  if (remaining <= 0 || undamaged.length === 0) return;
  if (p.seatKind !== 'human' || undamaged.length <= remaining) {
    damageVagabondItems(state, vb, remaining);
    addLog(state, vb, `${short(vb)} damaged ${Math.min(remaining, undamaged.length)} item(s) (Full Removal, 9.2.2.I).`);
    return;
  }
  const def = [...undamaged].sort((a, b) => Number(b.exhausted) - Number(a.exhausted))[0]!;
  state.pendingPrompts.push({
    id: `favor_items_${vb}_${remaining}_${state.log.length}`,
    kind: 'favorVagabondItems',
    faction: vb,
    promptText: `Full Removal (9.2.2.I): choose an item to damage (${remaining} left).`,
    options: undamaged.map((it) => ({ key: it.id, label: `Damage ${it.type}${it.exhausted ? ' (exhausted)' : ''}` })),
    defaultChoice: def.id,
    data: { remaining },
  });
}

/** Core crafted-card prompts. Returns true if handled. */
export function answerCardPrompt(state: GameState, prompt: PendingPrompt, choice: string): boolean {
  if (prompt.kind === 'swapMeetGive') {
    const target = (prompt.data?.target as FactionId | undefined) ?? prompt.targetFaction;
    if (target && state.players[prompt.faction]!.hand.includes(choice)) giveCard(state, prompt.faction, target, choice);
    return true;
  }
  if (prompt.kind === 'favorVagabondItems') {
    const remaining = Number(prompt.data?.remaining ?? 1);
    damageVagabondItems(state, prompt.faction, 1, [choice]);
    continueFavorItemDamage(state, prompt.faction, remaining - 1);
    return true;
  }
  return false;
}
