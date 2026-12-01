// Knaves of the Deepwood: faction actions and phase hooks (Law ch. 18, Appendix K).
import {
  ALL_CARDS,
  FACTIONS,
  KNAVE_CAPTAINS,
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
  cardMatchesClearing,
  discardCard,
  drawCards,
  gainItemForFaction,
  getClearingSuits,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  scoreVp,
  triggerOutrage,
} from '../rules';
import type {
  Action,
  BattleContext,
  CardDef,
  ClearingState,
  ClearingSuit,
  FactionId,
  GameState,
  ItemType,
  KnaveCaptainId,
  PendingPrompt,
  PlayerState,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  moveWarriors,
  resolveImmediateCraftEffect,
  resolveItemCraft,
} from '../engine';
import type { FactionModule, MoveAction, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

export type KnavesItemKind = Extract<Action, { type: 'knavesItemAct' }>['kind'];

/** 18.5.1.IV Item actions by item type (torch/club have none). */
export const KNAVES_ITEM_ACTION: Record<ItemType, KnavesItemKind | null> = {
  boot: 'dash',
  sword: 'assault',
  crossbow: 'skirmish',
  bag: 'nab',
  tea: 'revel',
  coins: 'gift',
  hammer: 'serve',
  torch: null,
  club: null,
};

const RANGER_KINDS: KnavesItemKind[] = ['assault', 'skirmish', 'nab'];
const VAGRANT_KINDS: KnavesItemKind[] = ['revel', 'gift', 'serve'];

// ---- Locations: a clearing id as a string ('1'..'12') or a forest id ('F1'..) ----

export function knavesCaptainLocation(state: GameState, cap: KnaveCaptainId): string | null {
  for (const c of Object.values(state.clearings)) if (c.captains.includes(cap)) return String(c.id);
  for (const f of Object.values(state.forests)) if (f.captains.includes(cap)) return f.id;
  return null;
}

function clearingAt(state: GameState, loc: string): ClearingState | undefined {
  return state.forests[loc] ? undefined : state.clearings[Number(loc)];
}

function locName(state: GameState, loc: string): string {
  return state.forests[loc]?.name ?? `clearing ${loc}`;
}

function snareBlocksLeaving(state: GameState, c: ClearingState): boolean {
  return (
    areEnemies(state, 'knaves', 'corvid') &&
    c.tokens.some((t) => t.type === 'plot' && t.plotType === 'snare' && t.faceUp)
  );
}

/**
 * Can the Knaves move a Captain (with Skunks) from `from` to `to` in one move?
 * 18.2.4 Deepwood Runners: moving into or out of a forest ignores rule; clearing-to-clearing
 * moves follow the normal rules (rule, closed paths, snares) unless `ignoreRule` (Dash).
 */
export function canKnavesStep(
  state: GameState,
  from: string,
  to: string,
  opts: { ignoreRule?: boolean; useFerry?: boolean } = {},
): boolean {
  if (from === to) return false;
  const fromF = state.forests[from];
  const toF = state.forests[to];
  const fromC = clearingAt(state, from);
  const toC = clearingAt(state, to);
  if (fromF && toF) return fromF.adjacentForests.includes(to);
  if (fromF) {
    return !!toC && fromF.adjacentClearings.includes(toC.id) && !toC.tokens.some((t) => t.type === 'scorched_earth');
  }
  if (!fromC) return false;
  if (toF) return toF.adjacentClearings.includes(fromC.id) && !snareBlocksLeaving(state, fromC);
  if (!toC) return false;
  return canMoveBetween(state, 'knaves', fromC.id, toC.id, { ignoreRule: opts.ignoreRule, useFerry: opts.useFerry });
}

/** Every location the Captain at `from` could move to in one move. */
export function knavesStepTargets(state: GameState, from: string, opts: { ignoreRule?: boolean } = {}): string[] {
  const all = [...Object.keys(state.clearings), ...Object.keys(state.forests)];
  return all.filter((to) => canKnavesStep(state, from, to, opts));
}

function skunksAt(state: GameState, loc: string): number {
  const f = state.forests[loc];
  if (f) return f.skunks;
  return clearingAt(state, loc)?.warriors.knaves ?? 0;
}

/** Move the Captain and `skunks` Skunks along with it (18.2.5 Follow Me), with Ferry and Outrage. */
function moveCaptain(
  state: GameState,
  cap: KnaveCaptainId,
  from: string,
  to: string,
  skunks: number,
  opts: { useFerry?: boolean; reason?: string } = {},
): void {
  if (!Number.isInteger(skunks) || skunks < 0 || skunks > skunksAt(state, from)) {
    throw new Error(`Only ${skunksAt(state, from)} Skunk(s) can move with the Captain from ${locName(state, from)}.`);
  }
  const fromF = state.forests[from];
  const toF = state.forests[to];
  const fromC = clearingAt(state, from);
  const toC = clearingAt(state, to);
  if (fromF) fromF.captains = fromF.captains.filter((c) => c !== cap);
  if (fromC) fromC.captains = fromC.captains.filter((c) => c !== cap);
  if (toF) toF.captains.push(cap);
  if (toC) toC.captains.push(cap);
  const label = `${opts.reason ? `${opts.reason}: ` : ''}Moved ${KNAVE_CAPTAINS[cap].name}${skunks > 0 ? ` and ${skunks} Skunk(s)` : ''} from ${locName(state, from)} to ${locName(state, to)}.`;
  if (fromC && toC) {
    // Ferry (M.3.5) and Outrage for the Skunks via the shared helper; the Captain itself is a warrior too.
    moveWarriors(state, 'knaves', fromC.id, toC.id, skunks, { useFerry: opts.useFerry, silent: true });
    addLog(state, 'knaves', label);
    if (skunks === 0 && toC.tokens.some((t) => t.type === 'sympathy')) triggerOutrage(state, 'knaves', toC.id, 'moved into');
    return;
  }
  if (fromF) fromF.skunks -= skunks;
  if (fromC) fromC.warriors.knaves = (fromC.warriors.knaves ?? 0) - skunks;
  if (toF) toF.skunks += skunks;
  if (toC) toC.warriors.knaves = (toC.warriors.knaves ?? 0) + skunks;
  addLog(state, 'knaves', label);
  if (toC && toC.tokens.some((t) => t.type === 'sympathy')) triggerOutrage(state, 'knaves', toC.id, 'moved into');
}

/** Place 1 acclaim (18.2.3) in a clearing if possible; Adventurer draws at a ruin (K.7.2). */
function placeAcclaim(state: GameState, p: PlayerState, c: ClearingState): boolean {
  if (p.acclaimInSupply <= 0 || c.tokens.some((t) => t.type === 'acclaim') || !canPlaceInClearing(state, 'knaves', c.id)) {
    return false;
  }
  c.tokens.push({ id: `acclaim_${c.id}_${state.log.length}`, owner: 'knaves', type: 'acclaim' });
  p.acclaimInSupply -= 1;
  addLog(state, 'knaves', `Placed Acclaim in clearing ${c.id}.`);
  if (p.actingCaptain === 'adventurer' && c.ruinItems.length > 0) {
    drawCards(state, 'knaves', 1);
    addLog(state, 'knaves', 'Adventurer: drew 1 card for acclaim at a ruin (K.7.2).');
  }
  return true;
}

function placeSkunks(state: GameState, p: PlayerState, loc: string, n: number): number {
  let placed = 0;
  const f = state.forests[loc];
  const c = clearingAt(state, loc);
  while (placed < n && p.warriorsInSupply > 0) {
    if (f) f.skunks += 1;
    else if (c && canPlaceInClearing(state, 'knaves', c.id)) c.warriors.knaves = (c.warriors.knaves ?? 0) + 1;
    else break;
    p.warriorsInSupply -= 1;
    placed += 1;
  }
  return placed;
}

// ---- Crafting (18.2.8): Filch activates the Acting Captain, Serve activates matching acclaim ----

function craftProblem(state: GameState, p: PlayerState, cardId: string): string | null {
  const card = ALL_CARDS[cardId];
  if (!card || !p.hand.includes(cardId)) return 'Card not in hand.';
  if (card.kind === 'ambush' || card.kind === 'dominance' || card.kind === 'vizier' || card.kind === 'retainer' || card.craftCost.length === 0) {
    return `${card.name} cannot be crafted.`;
  }
  if (card.kind === 'persistent' && p.playArea.some((id) => ALL_CARDS[id]?.name === card.name)) {
    return `You already have ${card.name} (4.1.4).`;
  }
  if (card.kind === 'item' && card.craftItem && (state.itemSupply[card.craftItem] ?? 0) <= 0) {
    return `No ${card.craftItem} left in the item supply (4.1.2).`;
  }
  return null;
}

/** Assign crafting pieces (each with its clearing suits) to a cost; returns the piece indices used. */
function assignPieces(cost: (ClearingSuit | 'any')[], pieces: ClearingSuit[][], used: number[] = []): number[] | null {
  if (used.length === cost.length) return used;
  const req = cost[used.length]!;
  for (let i = 0; i < pieces.length; i++) {
    if (used.includes(i)) continue;
    if (req === 'any' || pieces[i]!.includes(req)) {
      const res = assignPieces(cost, pieces, [...used, i]);
      if (res) return res;
    }
  }
  return null;
}

function resolveCraftedCard(state: GameState, p: PlayerState, card: CardDef, scoreItemVp: boolean, how: string): void {
  p.hand.splice(p.hand.indexOf(card.id), 1);
  if (card.kind === 'item' && card.craftItem) {
    // Shared item-craft scoring: listed VP (none for Filch), Master Engravers, Legendary Forge, Murine Brokers.
    resolveItemCraft(state, 'knaves', card.id, { via: scoreItemVp ? 'serve' : 'filch' });
    discardCard(state, card.id);
  } else if (card.kind === 'immediate') {
    resolveImmediateCraftEffect(state, 'knaves', card.effectId ?? '');
    discardCard(state, card.id);
  } else if (card.kind === 'persistent') {
    p.playArea.push(card.id);
  }
  addLog(state, 'knaves', `${how}: crafted ${card.name}.`);
}

function requireCaptainAction(state: GameState, action: Action, p: PlayerState): KnaveCaptainId {
  if (action.faction !== 'knaves' || state.turnPhase !== 'daylight' || !p.actingCaptain) {
    throw new Error('The Acting Captain acts in Daylight (18.5.1).');
  }
  return p.actingCaptain;
}

function pickDefender(state: GameState, clearingId: number, wanted?: FactionId): FactionId {
  const def =
    wanted ?? state.factions.find((f) => f !== 'knaves' && canInitiateBattle(state, 'knaves', f, clearingId));
  if (!def || !canInitiateBattle(state, 'knaves', def, clearingId)) {
    throw new Error(`Cannot initiate that battle in clearing ${clearingId}.`);
  }
  return def;
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    case 'knavesReady': {
      if (action.faction !== 'knaves' || state.turnPhase !== 'birdsong') {
        throw new Error('Knaves Ready a Captain in Birdsong (18.4).');
      }
      if (p.actingCaptain) throw new Error('A Captain is already Acting this turn.');
      if (!p.chosenCaptains.includes(action.captain) || p.retiredCaptains.includes(action.captain)) {
        throw new Error('That Captain card is not face up (18.4).');
      }
      if (!knavesCaptainLocation(state, action.captain)) {
        // Place it in any forest, remove Prisoners there and in adjacent forests; only 3 actions.
        const forest = action.forestId !== undefined ? state.forests[action.forestId] : Object.values(state.forests)[0];
        if (!forest) throw new Error('Choose a forest for the Captain (18.4).');
        forest.captains.push(action.captain);
        for (const fId of [forest.id, ...forest.adjacentForests]) {
          const f = state.forests[fId];
          if (!f) continue;
          for (const [fKey, count] of Object.entries(f.prisoners)) {
            const ownerP = state.players[fKey as FactionId];
            if (ownerP && count) ownerP.warriorsInSupply += count;
          }
          f.prisoners = {};
        }
        p.actionsRemaining = 3;
        addLog(state, 'knaves', `Ready: Placed ${KNAVE_CAPTAINS[action.captain].name} in ${forest.name} (3 actions).`);
      } else {
        p.actionsRemaining = 4;
        addLog(state, 'knaves', `Ready: ${KNAVE_CAPTAINS[action.captain].name} is Acting Captain (4 actions).`);
      }
      p.actingCaptain = action.captain;
      advancePhaseUnlessOptional(state, 'daylight');
      break;
    }

    // 18.5.1.I Move: take a move with the Acting Captain (Skunks may follow). Also the free move after Nab / Thief's Filch.
    case 'knavesMove': {
      const cap = requireCaptainAction(state, action, p);
      const bonus = p.knavesBonusMove ?? null;
      if (!bonus && p.actionsRemaining <= 0) throw new Error('No Captain actions remaining (18.5.1).');
      const from = knavesCaptainLocation(state, cap);
      if (!from) throw new Error('The Acting Captain is not on the map.');
      if (!canKnavesStep(state, from, action.to, { useFerry: action.useFerry })) {
        throw new Error(`The Captain cannot move from ${locName(state, from)} to ${locName(state, action.to)} (18.2.4: rule is needed between clearings).`);
      }
      moveCaptain(state, cap, from, action.to, action.skunks ?? 0, {
        useFerry: action.useFerry,
        reason: bonus === 'nab' ? 'Nab move' : bonus === 'thief' ? 'Thief move' : undefined,
      });
      if (bonus) p.knavesBonusMove = null;
      else p.actionsRemaining -= 1;
      break;
    }

    // 18.5.1.III Filch: once per turn, take an item from an enemy in the Captain's clearing, or craft with the Captain.
    case 'knavesFilch': {
      const cap = requireCaptainAction(state, action, p);
      p.knavesBonusMove = null;
      if (p.filchedThisTurn) throw new Error('You can Filch only once per turn (18.5.1.III).');
      if (p.actionsRemaining <= 0) throw new Error('No Captain actions remaining (18.5.1).');
      const loc = knavesCaptainLocation(state, cap);
      const capClearing = loc ? clearingAt(state, loc) : undefined;
      if (!capClearing) throw new Error('The Acting Captain must be in a clearing to Filch.');
      if (action.mode === 'steal') {
        const candidates = state.factions.filter(
          (f) =>
            f !== 'knaves' &&
            areEnemies(state, 'knaves', f) &&
            hasFactionPieceInClearing(state, f, capClearing.id) &&
            state.players[f].craftedItems.length > 0,
        );
        const targetF = action.targetFaction ?? candidates[0];
        if (!targetF || !candidates.includes(targetF)) {
          throw new Error("Filch takes an item from the Crafted Items box of an enemy in the Captain's clearing (18.5.1.III).");
        }
        const items = state.players[targetF].craftedItems;
        const idx = action.itemType ? items.indexOf(action.itemType) : 0;
        if (idx < 0) throw new Error(`${FACTIONS[targetF].shortName} has no crafted ${action.itemType}.`);
        const [stolen] = items.splice(idx, 1);
        gainItemForFaction(state, 'knaves', stolen!, 0);
        addLog(state, 'knaves', `Filch! Took ${stolen} from ${FACTIONS[targetF].shortName}.`);
      } else if (action.mode === 'craft') {
        if (!action.cardId) throw new Error('Choose a card to craft.');
        const problem = craftProblem(state, p, action.cardId);
        if (problem) throw new Error(problem);
        const card = ALL_CARDS[action.cardId]!;
        if (isGovernorBlocking(state, 'knaves', capClearing.id)) {
          throw new Error('A Governing assembly prevents activating crafting pieces there (17.2.3).');
        }
        if (!assignPieces(card.craftCost, [getClearingSuits(state, capClearing.id)])) {
          throw new Error("The Acting Captain is a single crafting piece: the card's cost must match its clearing (18.2.8).");
        }
        // Items crafted with Filch score no victory points.
        resolveCraftedCard(state, p, card, false, 'Filch');
      } else {
        throw new Error('Unknown Filch mode.');
      }
      p.filchedThisTurn = true;
      p.actionsRemaining -= 1;
      // K.1.2 Thief: after you Filch, you may move the Thief.
      if (cap === 'thief') p.knavesBonusMove = 'thief';
      break;
    }

    case 'knavesItemAct': {
      executeKnavesItemAction(state, action, p);
      break;
    }

    // 18.6.2 Protect the Weak: once per acclaim, spend a matching card to place 1 Skunk at it.
    case 'knavesProtect': {
      if (action.faction !== 'knaves' || state.turnPhase !== 'evening') {
        throw new Error('Protect the Weak happens in Evening.');
      }
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        !c.tokens.some((t) => t.type === 'acclaim') ||
        p.protectedAcclaimClearingsThisTurn.includes(c.id) ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        p.warriorsInSupply <= 0 ||
        !canPlaceInClearing(state, 'knaves', c.id)
      ) {
        throw new Error('Cannot Protect the Weak in that clearing.');
      }
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      c.warriors.knaves = (c.warriors.knaves ?? 0) + 1;
      p.warriorsInSupply -= 1;
      p.protectedAcclaimClearingsThisTurn.push(c.id);
      addLog(state, 'knaves', `Protect the Weak: Placed 1 Skunk at Acclaim in clearing ${c.id}.`);
      break;
    }

    default:
      return false;
  }
  return true;
}

/** 18.5.1.IV Item Action: flip a face-up item (of the action's type, or per Ranger / Vagrant / Cheat). */
function executeKnavesItemAction(
  state: GameState,
  action: Extract<Action, { type: 'knavesItemAct' }>,
  p: PlayerState,
): void {
  const cap = requireCaptainAction(state, action, p);
  p.knavesBonusMove = null;
  if (p.actionsRemaining <= 0) throw new Error('No Captain actions remaining (18.5.1).');
  const kind = action.kind;
  const item = p.stashItems.find((it) => it.id === action.itemId && it.faceUp);
  if (!item) throw new Error('That Stash item is not face up.');
  let usesSpecial = false;
  if (action.secondItemId !== undefined) {
    // K.10.2 Cheat: as an action, flip two items down to take any item action.
    if (cap !== 'cheat') throw new Error('Only the Cheat flips two items for any item action (K.10.2).');
    const item2 = p.stashItems.find((it) => it.id === action.secondItemId && it.faceUp && it.id !== item.id);
    if (!item2) throw new Error('The second Stash item is not face up.');
    item2.faceUp = false;
  } else if (KNAVES_ITEM_ACTION[item.type] !== kind) {
    // K.3.2 Ranger / K.4.2 Vagrant: once per turn, any item for some actions.
    const special =
      (cap === 'ranger' && RANGER_KINDS.includes(kind)) || (cap === 'vagrant' && VAGRANT_KINDS.includes(kind));
    if (!special || p.captainSpecialUsedThisTurn) {
      throw new Error(`${kind[0]!.toUpperCase()}${kind.slice(1)} needs a face-up ${Object.entries(KNAVES_ITEM_ACTION).find(([, k]) => k === kind)?.[0]} (18.5.1.IV).`);
    }
    usesSpecial = true;
  }
  item.faceUp = false;
  if (usesSpecial) p.captainSpecialUsedThisTurn = true;
  p.actionsRemaining -= 1;

  const here = knavesCaptainLocation(state, cap);
  if (!here) throw new Error('The Acting Captain is not on the map.');
  const curClearing = clearingAt(state, here);
  const skunks = action.skunksCount ?? 0;

  switch (kind) {
    case 'dash': {
      // Move up to twice ignoring rule (Harrier: up to three times, K.8.2); Skunks may come along.
      const hops = [action.toClearingOrForest, action.secondTo, action.thirdTo].filter((h): h is string => !!h);
      const maxHops = cap === 'harrier' ? 3 : 2;
      if (hops.length === 0) throw new Error('Dash: choose where the Captain moves.');
      if (hops.length > maxHops) throw new Error(`Dash moves the Captain up to ${maxHops} times (18.5.1.IV.a).`);
      let from = here;
      for (const to of hops) {
        if (!canKnavesStep(state, from, to, { ignoreRule: true, useFerry: action.useFerry })) {
          throw new Error(`Dash: ${locName(state, to)} is not adjacent to ${locName(state, from)}.`);
        }
        moveCaptain(state, cap, from, to, skunks, { useFerry: action.useFerry, reason: 'Dash' });
        from = to;
      }
      break;
    }
    case 'assault': {
      // K.9.2 Ronin: may move before the battle.
      let battleLoc = here;
      if (action.toClearingOrForest) {
        if (cap !== 'ronin') throw new Error('Only the Ronin moves before an Assault (K.9.2).');
        if (!canKnavesStep(state, here, action.toClearingOrForest, { useFerry: action.useFerry })) {
          throw new Error('Ronin: illegal move before the Assault.');
        }
        moveCaptain(state, cap, here, action.toClearingOrForest, skunks, { useFerry: action.useFerry, reason: 'Ronin' });
        battleLoc = action.toClearingOrForest;
      }
      const bc = clearingAt(state, battleLoc);
      if (!bc) throw new Error("Assault battles in the Acting Captain's clearing (18.5.1.IV.b).");
      startBattle(state, bc.id, 'knaves', pickDefender(state, bc.id, action.defender), { assaultMode: true });
      break;
    }
    case 'skirmish': {
      // Move from a forest, then battle in the destination clearing ignoring the first hit (K.6.2 Scoundrel: or from a clearing, without ignoring).
      const dest = action.toClearingOrForest;
      const destC = dest ? clearingAt(state, dest) : undefined;
      if (!dest || !destC) throw new Error('Skirmish: choose the clearing the Captain moves into.');
      const fromForest = !!state.forests[here];
      if (!fromForest && cap !== 'scoundrel') {
        throw new Error('Skirmish moves the Acting Captain from a forest (18.5.1.IV.c).');
      }
      if (!canKnavesStep(state, here, dest, { useFerry: action.useFerry })) {
        throw new Error(`Skirmish: cannot move from ${locName(state, here)} to clearing ${dest}.`);
      }
      moveCaptain(state, cap, here, dest, skunks, { useFerry: action.useFerry, reason: 'Skirmish' });
      startBattle(state, destC.id, 'knaves', pickDefender(state, destC.id, action.defender), { skirmishMode: fromForest });
      break;
    }
    case 'nab': {
      if (!curClearing) throw new Error("Nab battles in the Acting Captain's clearing (18.5.1.IV.d).");
      startBattle(state, curClearing.id, 'knaves', pickDefender(state, curClearing.id, action.defender), {
        nabMode: true,
        continuation: { module: 'knaves', kind: 'nab', data: { clearingId: curClearing.id } },
      });
      break;
    }
    case 'revel': {
      // Place 1 acclaim and 1 Skunk at the Captain (forest: just the Skunk); acclaim already there: 2 Skunks instead.
      if (!curClearing) {
        placeSkunks(state, p, here, 1);
      } else if (curClearing.tokens.some((t) => t.type === 'acclaim')) {
        placeSkunks(state, p, here, 2);
      } else {
        placeAcclaim(state, p, curClearing);
        placeSkunks(state, p, here, 1);
      }
      addLog(state, 'knaves', `Item Action [Revel] at ${locName(state, here)}.`);
      break;
    }
    case 'gift': {
      // Place 1 acclaim and draw 1 (forest: just draw 1); acclaim already there: draw 2 instead.
      if (!curClearing) {
        drawCards(state, 'knaves', 1);
      } else if (curClearing.tokens.some((t) => t.type === 'acclaim')) {
        drawCards(state, 'knaves', 2);
      } else {
        placeAcclaim(state, p, curClearing);
        drawCards(state, 'knaves', 1);
      }
      addLog(state, 'knaves', `Item Action [Gift] at ${locName(state, here)}.`);
      break;
    }
    case 'serve': {
      if (!curClearing) throw new Error("Serve places acclaim in the Acting Captain's clearing (18.5.1.IV.g).");
      if (!curClearing.tokens.some((t) => t.type === 'acclaim')) {
        placeAcclaim(state, p, curClearing);
        addLog(state, 'knaves', `Item Action [Serve] in clearing ${curClearing.id}.`);
      } else {
        // Craft by activating any number of acclaim matching the Captain's clearing (listed points are scored).
        const capSuits = getClearingSuits(state, curClearing.id);
        const ids = action.craftCardIds ?? [];
        if (new Set(ids).size !== ids.length) throw new Error('Serve: each card can be crafted once.');
        for (const cardId of ids) {
          const problem = craftProblem(state, p, cardId);
          if (problem) throw new Error(problem);
          const card = ALL_CARDS[cardId]!;
          const pieces = Object.values(state.clearings).flatMap((c) =>
            getClearingSuits(state, c.id).some((s) => capSuits.includes(s)) && !isGovernorBlocking(state, 'knaves', c.id)
              ? c.tokens.filter((t) => t.owner === 'knaves' && t.type === 'acclaim' && !t.craftedThisTurn).map((t) => ({ t, suits: getClearingSuits(state, c.id) }))
              : [],
          );
          const used = assignPieces(card.craftCost, pieces.map((x) => x.suits));
          if (!used) throw new Error(`Serve: not enough unused acclaim matching clearing ${curClearing.id} to craft ${card.name} (18.2.8).`);
          for (const i of used) pieces[i]!.t.craftedThisTurn = true;
          resolveCraftedCard(state, p, card, true, 'Serve');
        }
        addLog(state, 'knaves', `Item Action [Serve]: crafted ${ids.length} card(s) with acclaim.`);
      }
      // K.2.2 Tinker: after you Serve, draw 1 card.
      if (cap === 'tinker') drawCards(state, 'knaves', 1);
      break;
    }
  }
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 18.3 Faction Setup: captains, stash, captain/skunk forests (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(_state: GameState, p: PlayerState): void {
  p.actingCaptain = null;
  p.filchedThisTurn = false;
  p.captainSpecialUsedThisTurn = false;
  p.protectedAcclaimClearingsThisTurn = [];
  p.knavesBonusMove = null;
}

function evening(state: GameState, p: PlayerState): void {
  p.knavesBonusMove = null;
  // 18.5.2 Retire Acting Captain
  if (p.actingCaptain) {
    if (!p.retiredCaptains.includes(p.actingCaptain)) {
      p.retiredCaptains.push(p.actingCaptain);
    }
    p.actingCaptain = null;
  }
  // 18.6.1 Mock the Powerful: 1 VP per 2 Prisoners, 1 VP per 2 Acclaim on map
  const totalPrisoners = Object.values(state.forests).reduce(
    (acc, f) => acc + Object.values(f.prisoners).reduce((s, v) => s + (v ?? 0), 0),
    0,
  );
  const totalAcclaim = Object.values(state.clearings).reduce(
    (acc, c) => acc + c.tokens.filter((t) => t.type === 'acclaim').length,
    0,
  );
  const prisonerVp = Math.floor(totalPrisoners / 2);
  const acclaimVp = Math.floor(totalAcclaim / 2);
  if (prisonerVp + acclaimVp > 0) {
    scoreVp(state, 'knaves', prisonerVp + acclaimVp, `Mock the Powerful (${totalPrisoners} Prisoners, ${totalAcclaim} Acclaim)`);
  }
}

function prisonersOf(state: GameState, f: FactionId): number {
  return Object.values(state.forests).reduce((acc, fr) => acc + (fr.prisoners[f] ?? 0), 0);
}

/** 18.6.3 Take It Easy release: ask `enemy` to choose a clearing. Returns false if they have no legal choice. */
function pushReleasePrompt(state: GameState, enemy: FactionId): boolean {
  const options: { key: string; label: string }[] = [];
  let best: { key: string; n: number } | null = null;
  for (const c of Object.values(state.clearings)) {
    if (!canPlaceInClearing(state, enemy, c.id)) continue;
    const n = Object.values(state.forests)
      .filter((f) => f.adjacentClearings.includes(c.id))
      .reduce((acc, f) => acc + (f.prisoners[enemy] ?? 0), 0);
    if (n <= 0) continue;
    options.push({ key: String(c.id), label: `Release ${n} Prisoner(s) into clearing ${c.id}` });
    if (!best || n > best.n) best = { key: String(c.id), n };
  }
  if (options.length === 0) return false;
  options.push({ key: 'decline', label: 'Do not release Prisoners' });
  state.pendingPrompts.push({
    id: `take_it_easy_${enemy}_${state.log.length}`,
    kind: 'takeItEasyRelease',
    faction: enemy,
    module: 'knaves',
    promptText: 'The Knaves Take It Easy (18.6.3): choose a clearing to release your Prisoners from adjacent forests into.',
    options,
    defaultChoice: best?.key,
  });
  return true;
}

function finishKnavesEvening(state: GameState): void {
  // 18.6.4 Draw one card, then discard down to five.
  drawCards(state, 'knaves', 1);
  checkHandLimitAndEndTurn(state, 'knaves');
}

function endEvening(state: GameState, p: PlayerState): void {
  // 18.6.3 Take It Easy if all three Captain cards are face down
  if (p.chosenCaptains.length > 0 && p.chosenCaptains.every((c) => p.retiredCaptains.includes(c))) {
    p.retiredCaptains = [];
    for (const st of p.stashItems) st.faceUp = true;
    addLog(state, 'knaves', 'Take It Easy! All 3 Captains and Stash items flipped face up.');
    // The enemy with the most Prisoners may release theirs; on a tie the Knaves choose the enemy.
    const counts = state.factions
      .filter((f) => f !== 'knaves')
      .map((f) => ({ f, n: prisonersOf(state, f) }))
      .filter((x) => x.n > 0);
    const max = Math.max(0, ...counts.map((x) => x.n));
    const tied = counts.filter((x) => x.n === max).map((x) => x.f);
    if (tied.length > 1) {
      state.pendingPrompts.push({
        id: `take_it_easy_tie_${state.log.length}`,
        kind: 'knavesTakeItEasyTie',
        faction: 'knaves',
        module: 'knaves',
        promptText: `Take It Easy (18.6.3): several enemies have ${max} Prisoners. Choose who may release theirs.`,
        options: tied.map((f) => ({ key: f, label: FACTIONS[f].shortName })),
      });
      return;
    }
    if (tied.length === 1 && pushReleasePrompt(state, tied[0]!)) return;
  }
  finishKnavesEvening(state);
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, _p: PlayerState): boolean {
  const kp = state.players.knaves;
  switch (prompt.kind) {
    case 'knavesRunAway': {
      // 18.2.7 Run Away: the enemy chose the forest.
      const forest = state.forests[choice];
      if (kp && forest && kp.warriorsInSupply > 0) {
        forest.skunks += 1;
        kp.warriorsInSupply -= 1;
        addLog(state, 'knaves', `Run Away: 1 Skunk placed in ${forest.name}.`);
      }
      return true;
    }
    case 'knavesTakeItEasyTie': {
      if (!pushReleasePrompt(state, choice as FactionId)) finishKnavesEvening(state);
      return true;
    }
    case 'takeItEasyRelease': {
      const enemy = prompt.faction;
      const c = choice === 'decline' ? undefined : state.clearings[Number(choice)];
      if (c && canPlaceInClearing(state, enemy, c.id)) {
        let released = 0;
        for (const f of Object.values(state.forests)) {
          if (!f.adjacentClearings.includes(c.id)) continue;
          const n = f.prisoners[enemy] ?? 0;
          if (n > 0) {
            delete f.prisoners[enemy];
            c.warriors[enemy] = (c.warriors[enemy] ?? 0) + n;
            released += n;
          }
        }
        addLog(state, enemy, `Take It Easy: ${FACTIONS[enemy].shortName} released ${released} Prisoner(s) into clearing ${c.id}.`);
      }
      finishKnavesEvening(state);
      return true;
    }
    default:
      return false;
  }
}

function afterBattle(state: GameState, battle: BattleContext): void {
  // 18.5.1.IV.d Nab: if the Acting Captain was not hit, it may move after the battle.
  const p = state.players.knaves;
  if (battle.continuation?.kind === 'nab' && p?.actingCaptain && state.turnPhase === 'daylight') {
    if (state.clearings[battle.clearingId]?.captains.includes(p.actingCaptain)) p.knavesBonusMove = 'nab';
  }
}

/** Generic `move` (clearing to clearing): a Captain move; `moveSkunks` (or count - 1) Skunks follow. */
function payForMove(state: GameState, p: PlayerState, action: MoveAction): 'standard' | 'handled' {
  const cap = requireCaptainAction(state, action, p);
  const bonus = p.knavesBonusMove ?? null;
  if (!bonus && p.actionsRemaining <= 0) throw new Error('No Captain actions remaining (18.5.1).');
  if (!state.clearings[action.fromClearingId]?.captains.includes(cap)) {
    throw new Error('The Acting Captain is not in the origin clearing (18.5.1.I).');
  }
  const skunks = action.moveSkunks ?? Math.max(0, action.count - 1);
  moveCaptain(state, cap, String(action.fromClearingId), String(action.toClearingId), skunks, { useFerry: action.useFerry });
  if (bonus) p.knavesBonusMove = null;
  else p.actionsRemaining -= 1;
  return 'handled';
}

/** Generic `battle`: 18.5.1.II only in the Acting Captain's clearing, one Captain action. */
function payForBattle(state: GameState, p: PlayerState, action: BattleAction): void {
  const cap = requireCaptainAction(state, action, p);
  p.knavesBonusMove = null;
  if (p.actionsRemaining <= 0) throw new Error('No Captain actions remaining (18.5.1).');
  if (!state.clearings[action.clearingId]?.captains.includes(cap)) {
    throw new Error("The Knaves battle only in the Acting Captain's clearing (18.5.1.II).");
  }
  p.actionsRemaining -= 1;
}

function endBirdsong(_state: GameState, p: PlayerState): void {
  if (!p.actingCaptain) throw new Error('Knaves must Ready a Captain in Birdsong (18.4).');
}

export const knavesModule: FactionModule = {
  applyAction,
  setup,
  birdsong,
  evening,
  endEvening,
  payForMove,
  payForBattle,
  endBirdsong,
  afterBattle,
  answerPrompt,
};
