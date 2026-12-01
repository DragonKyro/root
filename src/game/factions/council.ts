// Twilight Council: faction actions and phase hooks (Law ch. 17).
import {
  ALL_CARDS,
  COUNCIL_INSPIRE_DRAW_ICONS,
  COUNCIL_OVERSEE_VP,
  FACTIONS,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import { rngInt } from '../rng';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  discardCard,
  drawCards,
  getClearingRuler,
  removeTokenFromClearing,
  scoreVp,
} from '../rules';
import type {
  Action,
  ClearingState,
  GameState,
  PendingPrompt,
  PlayerState,
  TokenInstance,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  moveWarriors,
} from '../engine';
import type { FactionModule } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

const isAssembly = (t: TokenInstance): boolean => t.type === 'assembly_closed' || t.type === 'assembly_governing';
const assemblyIn = (c: ClearingState | undefined): TokenInstance | undefined => c?.tokens.find(isAssembly);

/** 17.6.1 Convene ends when the Council moves on: any card not yet returned goes back to hand. */
function finishConvene(p: PlayerState): void {
  if (p.revealedCards.length > 0) {
    p.hand.push(...p.revealedCards);
    p.revealedCards = [];
  }
}

/** 17.6.2 Inspire: if no assembly crafted this turn, draw one card per draw icon showing on the Assemblies track. */
function finishInspire(state: GameState, p: PlayerState): void {
  if (p.inspiredThisTurn) return;
  p.inspiredThisTurn = true;
  const crafted = Object.values(state.clearings).some((c) =>
    c.tokens.some((t) => t.owner === 'council' && isAssembly(t) && t.craftedThisTurn),
  );
  if (crafted) return;
  const placed = Math.max(0, Math.min(6, 6 - p.assembliesInSupply));
  const draws = COUNCIL_INSPIRE_DRAW_ICONS[placed] ?? 0;
  if (draws > 0) {
    drawCards(state, 'council', draws);
    addLog(state, 'council', `Inspire: crafted nothing, drew ${draws} card(s) from the Assemblies track.`);
  }
}

/** 17.6.3 Adjourn (flip part): flip assemblies the Council rules to Governing. */
function flipRuledAssemblies(state: GameState): void {
  for (const c of Object.values(state.clearings)) {
    if (getClearingRuler(state, c.id) === 'council') {
      for (const t of c.tokens) {
        if (t.type === 'assembly_closed') t.type = 'assembly_governing';
      }
    }
  }
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // 17.4 Birdsong: reveal a card to Move / Recruit / Battle / Assemble in a matching clearing.
    case 'councilBirdsongAct': {
      if (action.faction !== 'council' || state.turnPhase !== 'birdsong') {
        throw new Error('Twilight Council reveals cards to act in Birdsong (17.4).');
      }
      const card = ALL_CARDS[action.cardId];
      const c = state.clearings[action.clearingId];
      if (!card || !p.hand.includes(action.cardId) || !c || !cardMatchesClearing(state, card.suit, c.id, true)) {
        throw new Error('Must reveal a card from hand matching the target clearing (17.4).');
      }
      const revealCard = () => {
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        p.revealedCards.push(action.cardId);
      };
      const spendCard = () => {
        p.hand.splice(p.hand.indexOf(action.cardId), 1);
        discardCard(state, action.cardId);
      };

      if (action.kind === 'move') {
        // 17.4.1 Take a move from the matching clearing.
        const toId = action.toClearingId;
        const count = action.count ?? 1;
        if (toId === undefined || !state.clearings[toId]) throw new Error('Council Move: choose a destination clearing.');
        if (!Number.isInteger(count) || count <= 0 || count > (c.warriors.council ?? 0)) {
          throw new Error('Council Move: invalid number of warriors.');
        }
        if (!canMoveBetween(state, 'council', c.id, toId, { useFerry: action.useFerry })) {
          throw new Error(`Council Move: cannot move from clearing ${c.id} to ${toId} (check paths and rule).`);
        }
        revealCard();
        moveWarriors(state, 'council', c.id, toId, count, { useFerry: action.useFerry, reason: 'Birdsong [Move]' });
      } else if (action.kind === 'recruit') {
        // 17.4.2 Place 1 warrior in the matching clearing.
        if (p.warriorsInSupply <= 0 || !canPlaceInClearing(state, 'council', c.id)) {
          throw new Error('Cannot recruit in that clearing.');
        }
        revealCard();
        c.warriors.council = (c.warriors.council ?? 0) + 1;
        p.warriorsInSupply -= 1;
        addLog(state, 'council', `Birdsong [Recruit]: Placed 1 warrior in clearing ${c.id}.`);
      } else if (action.kind === 'battle') {
        // 17.4.3 Initiate a battle; if an assembly is there, discard the revealed card.
        const def = action.defender;
        if (!def || !canInitiateBattle(state, 'council', def, c.id)) {
          throw new Error('Cannot initiate battle there.');
        }
        if (assemblyIn(c)) spendCard();
        else revealCard();
        addLog(state, 'council', `Birdsong [Battle] in clearing ${c.id} against ${FACTIONS[def].shortName}.`);
        startBattle(state, c.id, 'council', def);
      } else if (action.kind === 'assemble') {
        // 17.4.4 Place a Closed assembly and any number of Loyalists; discard the card if you don't rule there.
        if (assemblyIn(c) || p.assembliesInSupply <= 0 || !canPlaceInClearing(state, 'council', c.id)) {
          throw new Error('Cannot place an Assembly in that clearing (17.4.4).');
        }
        const deployLoyalists = action.loyalistsCount ?? p.loyalists;
        if (!Number.isInteger(deployLoyalists) || deployLoyalists < 0 || deployLoyalists > p.loyalists) {
          throw new Error(`Assemble: you can place 0-${p.loyalists} Loyalists.`);
        }
        c.tokens.push({
          id: `assembly_${c.id}_${state.log.length}`,
          owner: 'council',
          type: 'assembly_closed',
        });
        p.assembliesInSupply -= 1;
        if (deployLoyalists > 0) {
          p.loyalists -= deployLoyalists;
          c.warriors.council = (c.warriors.council ?? 0) + deployLoyalists;
        }
        if (getClearingRuler(state, c.id) !== 'council') spendCard();
        else revealCard();
        addLog(state, 'council', `Assemble: Placed Closed Assembly${deployLoyalists > 0 ? ` and ${deployLoyalists} Loyalist(s)` : ''} in clearing ${c.id}.`);
      } else {
        throw new Error('Unknown Council Birdsong action.');
      }
      break;
    }

    // 17.6.1 Convene Woodfolk: return revealed cards one by one, each may Banish / Agitate / Empower.
    case 'councilConvene': {
      if (action.faction !== 'council' || state.turnPhase !== 'evening') {
        throw new Error('Convene Woodfolk happens in Evening.');
      }
      if (p.inspiredThisTurn || p.adjournedThisTurn) {
        throw new Error('Convene Woodfolk is the first Evening step; you already moved on (17.6).');
      }
      const rIdx = p.revealedCards.indexOf(action.cardId);
      if (rIdx < 0) throw new Error('Card not in revealed cards.');
      const card = ALL_CARDS[action.cardId]!;

      if (action.kind === 'skip') {
        p.revealedCards.splice(rIdx, 1);
        p.hand.push(card.id);
        break;
      }

      const c = action.clearingId !== undefined ? state.clearings[action.clearingId] : undefined;
      const assembly = assemblyIn(c);
      if (!c || !assembly) throw new Error('Must choose a clearing with an Assembly.');

      if (action.kind === 'banish') {
        if (card.suit === 'bird' || !cardMatchesClearing(state, card.suit, c.id, false)) {
          throw new Error('Banish requires returning a non-bird card matching the assembly (17.6.1.I).');
        }
        const def =
          action.defender ??
          state.factions.find((f) => f !== 'council' && canInitiateBattle(state, 'council', f, c.id));
        if (!def || !canInitiateBattle(state, 'council', def, c.id)) {
          throw new Error('No enemy can be banished there (you need warriors and an enemy at the assembly).');
        }
        // The Council chooses a single destination; banished warriors move there ignoring rule.
        const legalDest = (to: number) => canMoveBetween(state, def, c.id, to, { ignoreRule: true });
        const dest =
          action.banishDestinationId ??
          Object.values(state.clearings).map((x) => x.id).find(legalDest);
        if (dest === undefined || !legalDest(dest)) {
          throw new Error('Banish: choose an adjacent destination the defender could move to (17.6.1.I).');
        }
        p.revealedCards.splice(rIdx, 1);
        p.hand.push(card.id);
        addLog(state, 'council', `Banish in clearing ${c.id}: ${FACTIONS[def].shortName} warriors hit will move to clearing ${dest}.`);
        startBattle(state, c.id, 'council', def, { banishMode: true, banishDestinationId: dest });
      } else if (action.kind === 'agitate') {
        if (card.suit === 'bird' || !cardMatchesClearing(state, card.suit, c.id, false)) {
          throw new Error('Agitate requires returning and spending a non-bird card matching the assembly (17.6.1.II).');
        }
        p.revealedCards.splice(rIdx, 1);
        discardCard(state, card.id);
        const gained = p.loyalists < 4 && p.warriorsInSupply > 0;
        if (gained) {
          p.loyalists += 1;
          p.warriorsInSupply -= 1;
        }
        assembly.type = 'assembly_governing';
        addLog(state, 'council', `Agitate! Assembly in clearing ${c.id} is Governing${gained ? ' (+1 Loyalist)' : ''}.`);
      } else if (action.kind === 'empower') {
        if (card.suit !== 'bird') {
          throw new Error('Empower requires returning a Bird card (17.6.1.III).');
        }
        p.revealedCards.splice(rIdx, 1);
        p.hand.push(card.id);
        const [roll, nextRng] = rngInt(state.rngState, 4);
        state.rngState = nextRng;
        const removed = Math.min(c.warriors.council ?? 0, roll);
        c.warriors.council = (c.warriors.council ?? 0) - removed;
        p.warriorsInSupply += removed;
        const rules = getClearingRuler(state, c.id) === 'council';
        const choice =
          action.empowerChoice ?? (removed > 0 && p.loyalists < 4 ? 'loyalists' : rules ? 'vp' : 'loyalists');
        if (choice === 'vp' && rules) {
          scoreVp(state, 'council', 1, `Empower (rolled ${roll}) at the assembly in clearing ${c.id}`);
        } else {
          const toLoyalists = Math.min(4 - p.loyalists, removed);
          p.loyalists += toLoyalists;
          p.warriorsInSupply -= toLoyalists;
          addLog(
            state,
            'council',
            `Empower (rolled ${roll}): removed ${removed} warrior(s), ${toLoyalists} became Loyalists${choice === 'vp' ? ' (no longer ruling, so no point)' : ''}.`,
          );
        }
      } else {
        throw new Error('Unknown Convene action.');
      }
      break;
    }

    // 17.6.2 Inspire: end the crafting step (draw from the Assemblies track if nothing was crafted).
    case 'councilInspireDraw': {
      if (action.faction !== 'council' || state.turnPhase !== 'evening') {
        throw new Error('Inspire happens in Evening (17.6.2).');
      }
      if (p.inspiredThisTurn || p.adjournedThisTurn) throw new Error('Inspire is already resolved this turn.');
      finishConvene(p);
      finishInspire(state, p);
      break;
    }

    // 17.6.3 Adjourn: remove any assemblies, then flip ruled assemblies to Governing.
    case 'councilAdjourn': {
      if (action.faction !== 'council' || state.turnPhase !== 'evening') {
        throw new Error('Adjourn happens in Evening.');
      }
      if (p.adjournedThisTurn) throw new Error('Already Adjourned this turn (17.6.3).');
      const removeIds = action.removeClearingIds ?? [];
      if (new Set(removeIds).size !== removeIds.length) throw new Error('Adjourn: each assembly can be removed once.');
      for (const remId of removeIds) {
        if (!assemblyIn(state.clearings[remId])) throw new Error(`Adjourn: no assembly in clearing ${remId}.`);
      }
      finishConvene(p);
      finishInspire(state, p);
      for (const remId of removeIds) {
        const c = state.clearings[remId]!;
        const idx = c.tokens.findIndex((t) => t.owner === 'council' && isAssembly(t));
        if (idx >= 0) removeTokenFromClearing(state, remId, idx, null);
      }
      flipRuledAssemblies(state);
      p.adjournedThisTurn = true;
      addLog(state, 'council', `Adjourn: ${removeIds.length > 0 ? `removed ${removeIds.length} assembly(ies); ` : ''}flipped Council-ruled assemblies to Governing.`);
      break;
    }

    // 17.2.4 Entreating: taken by an ENEMY of the Council on their own turn (`p` is that enemy).
    case 'councilEntreat': {
      const enemy = action.faction;
      const cp = state.players.council;
      if (!cp || enemy === 'council' || !areEnemies(state, enemy, 'council')) {
        throw new Error('Only an enemy of the Twilight Council can Entreat (17.2.4).');
      }
      if (state.activeBattle) throw new Error('Cannot Entreat during a battle.');
      const c = state.clearings[action.clearingId];
      const assembly = c?.tokens.find((t) => t.type === 'assembly_governing');
      if (!c || !assembly) throw new Error('Entreat forces the Council to flip a Governing assembly to Closed (17.2.4).');
      assembly.type = 'assembly_closed';
      addLog(state, enemy, `Entreat: ${FACTIONS[enemy].shortName} forced the Council to close the assembly in clearing ${c.id}.`);
      // The Council may either place any number of Loyalists at that assembly or gain 1 Loyalist.
      const options: { key: string; label: string }[] = [];
      if (cp.loyalists < 4 && cp.warriorsInSupply > 0) options.push({ key: 'gain', label: 'Gain 1 Loyalist' });
      if (cp.loyalists > 0 && canPlaceInClearing(state, 'council', c.id)) {
        for (let n = cp.loyalists; n >= 1; n--) {
          options.push({ key: `place_${n}`, label: `Place ${n} Loyalist(s) at clearing ${c.id}` });
        }
      }
      if (options.length > 0) {
        options.push({ key: 'none', label: 'Do nothing' });
        state.pendingPrompts.push({
          id: `entreat_${c.id}_${state.log.length}`,
          kind: 'councilEntreatChoice',
          faction: 'council',
          module: 'council',
          clearingId: c.id,
          promptText: `${FACTIONS[enemy].shortName} entreated you: the assembly in clearing ${c.id} is now Closed. Place Loyalists there or gain 1 Loyalist?`,
          options,
          defaultChoice: options[0]!.key,
          data: { clearingId: c.id },
        });
      }
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 17.3 Faction Setup: corner and second clearing (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(_state: GameState, p: PlayerState): void {
  p.revealedCards = [];
  p.inspiredThisTurn = false;
  p.adjournedThisTurn = false;
}

function daylight(state: GameState, _p: PlayerState): void {
  // 17.5.1 Sleep: Flip assemblies ruled by enemies to Closed
  for (const c of Object.values(state.clearings)) {
    const ruler = getClearingRuler(state, c.id);
    if (ruler && ruler !== 'council' && areEnemies(state, 'council', ruler)) {
      for (const t of c.tokens) {
        if (t.type === 'assembly_governing') {
          t.type = 'assembly_closed';
        }
      }
    }
  }
  // Daylight still exists as a window (dominance, Daylight-timed cards, Negotiations...).
  advancePhaseUnlessOptional(state, 'evening');
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  if (prompt.kind !== 'councilEntreatChoice') return false;
  const c = state.clearings[Number(prompt.data?.clearingId ?? prompt.clearingId)];
  if (choice === 'gain') {
    if (p.loyalists < 4 && p.warriorsInSupply > 0) {
      p.loyalists += 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'council', 'Entreated: gained 1 Loyalist.');
    }
  } else if (choice.startsWith('place_') && c) {
    const n = Math.min(Number(choice.slice('place_'.length)), p.loyalists);
    if (n > 0 && canPlaceInClearing(state, 'council', c.id)) {
      p.loyalists -= n;
      c.warriors.council = (c.warriors.council ?? 0) + n;
      addLog(state, 'council', `Entreated: placed ${n} Loyalist(s) at the assembly in clearing ${c.id}.`);
    }
  }
  return true;
}

function endEvening(state: GameState, p: PlayerState): void {
  // Steps not taken explicitly resolve now, in order: Convene ends, Inspire, Adjourn (flip), Oversee, Draw.
  finishConvene(p);
  finishInspire(state, p);
  if (!p.adjournedThisTurn) {
    flipRuledAssemblies(state);
    p.adjournedThisTurn = true;
  }
  // 17.6.4 Oversee: Governing assemblies in clearings with enemy buildings or tokens
  let overseen = 0;
  for (const c of Object.values(state.clearings)) {
    if (c.tokens.some((t) => t.type === 'assembly_governing')) {
      const hasEnemyBldOrTok =
        c.buildings.some((b) => b.owner !== 'council') ||
        c.tokens.some((t) => t.owner !== 'council');
      if (hasEnemyBldOrTok) overseen += 1;
    }
  }
  const ovVp = COUNCIL_OVERSEE_VP[Math.min(6, overseen)] ?? 0;
  if (ovVp > 0) scoreVp(state, 'council', ovVp, `Oversee (${overseen} Governing assemblies)`);
  // 17.6.5 Draw one card, then discard down to five.
  drawCards(state, 'council', 1);
  checkHandLimitAndEndTurn(state, 'council');
}

export const councilModule: FactionModule = { applyAction, setup, birdsong, daylight, endEvening, answerPrompt };
