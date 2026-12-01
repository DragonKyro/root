// Vagabond (both seats): faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
  ALL_QUESTS,
  FACTIONS,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import { rngInt, shuffleWithRng } from '../rng';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  countVagabondTrackItems,
  damageVagabondItems,
  discardCard,
  drawCards,
  getAdjacentClearings,
  hasFactionPieceInClearing,
  isGovernorBlocking,
  removeAllEnemyPiecesInClearing,
  removeBuildingFromClearing,
  removeTokenFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
  isFerryMove,
} from '../rules';
import type {
  Action,
  FactionId,
  GameState,
  ItemType,
  PendingPrompt,
  PlayerState,
  VagabondItem,
} from '../types';
import {
  advancePhaseUnlessOptional,
  checkHandLimitAndEndTurn,
  hasOptionalWindowActions,
  moveWarriors,
  startTurnPhase,
} from '../engine';
import type { FactionModule, BattleAction } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

const isVagabond = (f: FactionId) => f === 'vagabond' || f === 'vagabond2';

/** Item value order used for defaults (refresh first / discard last). */
export const VB_ITEM_PREFERENCE: ItemType[] = ['boot', 'sword', 'torch', 'hammer', 'crossbow', 'tea', 'coins', 'bag', 'club'];
const itemRank = (t: ItemType) => {
  const i = VB_ITEM_PREFERENCE.indexOf(t);
  return i < 0 ? VB_ITEM_PREFERENCE.length : i;
};

function vbClearingId(p: PlayerState): number | null {
  const loc = p.vagabondClearingOrForest;
  if (loc.startsWith('F')) return null;
  const n = Number(loc);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function requireDaylight(state: GameState, action: { faction: FactionId }, what: string): void {
  if (!isVagabond(action.faction) || state.turnPhase !== 'daylight') {
    throw new Error(`Vagabond can only ${what} in Daylight (9.5).`);
  }
}

function requireClearing(state: GameState, p: PlayerState): number {
  const cid = vbClearingId(p);
  if (cid === null || !state.clearings[cid]) throw new Error('You must be in a clearing (not a forest) to do that.');
  return cid;
}

const isReady = (it: VagabondItem) => !it.damaged && !it.exhausted;

/** 9.2.5.I: the face-up undamaged tea/coins/bag that sit on the tracks (max 3 per track). */
export function vagabondTrackItemIds(p: PlayerState): Set<string> {
  const ids = new Set<string>();
  for (const type of ['tea', 'coins', 'bag'] as const) {
    p.vagabondItems.filter((it) => it.type === type && isReady(it)).slice(0, 3).forEach((it) => ids.add(it.id));
  }
  return ids;
}

/** 9.6.4: items in the Satchel and Damaged box, and the item limit. */
export function vagabondItemLoad(p: PlayerState): { count: number; limit: number } {
  return {
    count: p.vagabondItems.length - vagabondTrackItemIds(p).size,
    limit: 6 + 2 * countVagabondTrackItems(p, 'bag'),
  };
}

// ---- Paying item costs (incl. Jailor Coerce, V.12.2) ----

interface ItemPayment {
  items: VagabondItem[];
  coerceCardId?: string;
}

function validateCoerce(state: GameState, p: PlayerState, cardId: string): void {
  if (p.vagabondCharacter !== 'jailor') throw new Error('Only the Jailor can Coerce (V.12.2).');
  if (p.specialUsedThisTurn) throw new Error('Coerce can be used once per turn (V.12.2).');
  const cid = requireClearing(state, p);
  const card = ALL_CARDS[cardId];
  if (!card || !p.hand.includes(cardId) || !cardMatchesClearing(state, card.suit, cid, true)) {
    throw new Error("Coerce needs a card from your hand matching the Jailor's clearing (V.12.2).");
  }
}

/**
 * Pick the face-up undamaged items to exhaust for `reqs` (an item type or 'any'). `chosen[i]` is an
 * explicit item id for requirement i ('' / undefined = engine picks). A Jailor `coerceCardId`
 * stands in for one requirement: the first one items cannot cover, else the last auto-picked one.
 */
function collectPayment(
  state: GameState,
  p: PlayerState,
  reqs: (ItemType | 'any')[],
  chosen: (string | undefined)[] = [],
  coerceCardId?: string,
): ItemPayment {
  if (coerceCardId) validateCoerce(state, p, coerceCardId);
  const picked: (VagabondItem | null)[] = reqs.map(() => null);
  const used = new Set<string>();
  reqs.forEach((req, i) => {
    const id = chosen[i];
    if (!id) return;
    const it = p.vagabondItems.find((x) => x.id === id);
    if (!it || !isReady(it) || used.has(it.id)) throw new Error('You can only exhaust your own face-up, undamaged items.');
    if (req !== 'any' && it.type !== req) throw new Error(`That item is not a ${req}.`);
    picked[i] = it;
    used.add(it.id);
  });
  const missing: number[] = [];
  const auto: number[] = [];
  reqs.forEach((req, i) => {
    if (picked[i]) return;
    const it = p.vagabondItems.find((x) => isReady(x) && !used.has(x.id) && (req === 'any' || x.type === req));
    if (it) {
      picked[i] = it;
      used.add(it.id);
      auto.push(i);
    } else {
      missing.push(i);
    }
  });
  if (coerceCardId) {
    if (missing.length > 1) throw new Error('Coerce replaces only one item.');
    if (missing.length === 0) {
      const replace = auto.pop();
      if (replace === undefined) throw new Error('Coerce would not replace any item.');
      picked[replace] = null;
    }
  } else if (missing.length > 0) {
    const req = reqs[missing[0]!]!;
    throw new Error(`Need an unexhausted, undamaged ${req === 'any' ? 'item' : req}.`);
  }
  return { items: picked.filter((x): x is VagabondItem => x !== null), coerceCardId };
}

function commitPayment(state: GameState, p: PlayerState, pay: ItemPayment): void {
  for (const it of pay.items) it.exhausted = true;
  if (pay.coerceCardId) {
    p.hand.splice(p.hand.indexOf(pay.coerceCardId), 1);
    discardCard(state, pay.coerceCardId);
    p.specialUsedThisTurn = true;
    addLog(state, p.faction, `Coerce: spent ${ALL_CARDS[pay.coerceCardId]?.name ?? 'a card'} in place of an item.`);
  }
}

/** V.12.2: after the action Coerce paid for, the Jailor loses 1 VP. */
function settleCoerce(state: GameState, p: PlayerState, pay: ItemPayment): void {
  if (pay.coerceCardId) scoreVp(state, p.faction, -1, 'Coerce');
}

/** Whether `toId` (clearing id string or forest id) is a legal Slip destination (9.4.2). */
export function vagabondCanSlipTo(state: GameState, p: PlayerState, toId: string): boolean {
  const from = p.vagabondClearingOrForest;
  if (toId === from) return false;
  const fromForest = from.startsWith('F') ? state.forests[from] : undefined;
  if (toId.startsWith('F')) {
    const forest = state.forests[toId];
    if (!forest) return false;
    return fromForest ? fromForest.adjacentForests.includes(toId) : forest.adjacentClearings.includes(Number(from));
  }
  const toC = state.clearings[Number(toId)];
  if (!toC || String(toC.id) !== toId) return false;
  if (toC.tokens.some((t) => t.type === 'scorched_earth')) return false;
  if (fromForest) return fromForest.adjacentClearings.includes(toC.id);
  return getAdjacentClearings(state, Number(from), p.faction).includes(toC.id);
}

/** Boots needed to move into `toId` (9.2.9.IIIb: +1 with Hostile warriors there). */
export function vagabondBootsNeeded(state: GameState, p: PlayerState, toId: number): number {
  const toC = state.clearings[toId]!;
  const hostile = state.factions.some(
    (f) => p.relationships[f] === 'hostile' && countFactionWarriorsInClearing(toC, f) > 0,
  );
  return hostile ? 2 : 1;
}

// ---- Full Removal (9.2.2.I): the Vagabond chooses the three items it damages ----

const fullRemovalKey = (it: VagabondItem) => `${it.type}:${it.exhausted ? 'exhausted' : 'ready'}`;

/** Undamaged items of `vb` not yet picked, and whether picking among them is a real choice. */
function fullRemovalCandidates(p: PlayerState, picked: string[]): { left: VagabondItem[]; choice: boolean } {
  const left = p.vagabondItems.filter((it) => !it.damaged && !picked.includes(it.id));
  const need = 3 - picked.length;
  const choice = need > 0 && left.length > need && new Set(left.map(fullRemovalKey)).size > 1;
  return { left, choice };
}

/** Human Vagabonds in `cid` that an effect of `actor` removing all enemy pieces would hit, and who have a choice. */
export function fullRemovalChoosers(state: GameState, actor: FactionId, cid: number): FactionId[] {
  if (isGovernorBlocking(state, actor, cid)) return [];
  return (['vagabond', 'vagabond2'] as const).filter((f) => {
    const vb = state.players[f];
    return (
      vb &&
      state.factions.includes(f) &&
      vb.seatKind === 'human' &&
      areEnemies(state, actor, f) &&
      vb.vagabondClearingOrForest === String(cid) &&
      fullRemovalCandidates(vb, []).choice
    );
  });
}

/** Prompt `vb` for its next Full Removal item; `module` resumes the effect in its answerPrompt. */
export function fullRemovalPrompt(state: GameState, vb: FactionId, module: FactionId, data: Record<string, unknown>): PendingPrompt {
  const p = state.players[vb]!;
  const picks = (data.picks as Partial<Record<FactionId, string[]>>)[vb] ?? [];
  const { left } = fullRemovalCandidates(p, picks);
  return {
    id: `full_removal_${vb}_${state.log.length}_${picks.length}`,
    kind: 'vagabondFullRemovalDamage',
    faction: vb,
    module,
    promptText: `All enemy pieces are removed from your clearing: choose an item to damage (${3 - picks.length} left, 9.2.2.I).`,
    options: [...new Set(left.map(fullRemovalKey))].map((k) => ({ key: k, label: `Damage ${k.replace(':', ' (')})` })),
    defaultChoice: left.find((it) => it.exhausted) ? fullRemovalKey(left.find((it) => it.exhausted)!) : undefined,
    data,
  };
}

/**
 * Record one Full Removal pick from a prompt answer. Returns the next prompt to ask (same or next
 * Vagabond in `data.queue`; null when every chooser is done), the picks so far and the prompt data.
 */
export function recordFullRemovalPick(
  state: GameState,
  prompt: PendingPrompt,
  choice: string,
  module: FactionId,
): { next: PendingPrompt | null; picks: Partial<Record<FactionId, string[]>>; data: Record<string, unknown> } {
  const data = { ...(prompt.data ?? {}) } as Record<string, unknown>;
  const picks = { ...((data.picks as Partial<Record<FactionId, string[]>>) ?? {}) };
  const vb = prompt.faction;
  const mine = [...(picks[vb] ?? [])];
  const it = fullRemovalCandidates(state.players[vb]!, mine).left.find((x) => fullRemovalKey(x) === choice);
  if (!it) throw new Error('No such undamaged item.');
  mine.push(it.id);
  picks[vb] = mine;
  data.picks = picks;
  if (fullRemovalCandidates(state.players[vb]!, mine).choice) {
    return { next: fullRemovalPrompt(state, vb, module, data), picks, data };
  }
  const queue = ((data.queue as FactionId[]) ?? []).filter((f) => f !== vb);
  data.queue = queue;
  return { next: queue.length > 0 ? fullRemovalPrompt(state, queue[0]!, module, data) : null, picks, data };
}

/** removeAllEnemyPiecesInClearing, but Vagabonds with recorded picks damage the items they chose. */
export function removeAllEnemyPiecesWithVagabondChoice(
  state: GameState,
  cid: number,
  actor: FactionId,
  picks: Partial<Record<FactionId, string[]>>,
): void {
  const blocked = isGovernorBlocking(state, actor, cid);
  const chosen = (['vagabond', 'vagabond2'] as const).filter(
    (f) => !blocked && picks[f] && state.players[f]?.vagabondClearingOrForest === String(cid) && areEnemies(state, actor, f),
  );
  for (const f of chosen) state.players[f]!.vagabondClearingOrForest = '';
  try {
    removeAllEnemyPiecesInClearing(state, cid, actor);
  } finally {
    for (const f of chosen) state.players[f]!.vagabondClearingOrForest = String(cid);
  }
  for (const f of chosen) {
    damageVagabondItems(state, f, 3, picks[f]);
    addLog(state, f, `${FACTIONS[f].shortName} damaged 3 items from full clearing removal in clearing ${cid}.`);
  }
}

/** Items the Vagabond may take from a ruin here (9.7.3: not an "R" item type he already has). */
export function vagabondExplorableItems(p: PlayerState, ruinItems: ItemType[]): ItemType[] {
  return ruinItems.filter((t) => !p.vagabondItems.some((it) => it.origin === 'R' && it.type === t));
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === VAGABOND ===
    case 'vagabondSlip': {
      if (!isVagabond(action.faction) || state.turnPhase !== 'birdsong') {
        throw new Error('Vagabond can only Slip in Birdsong.');
      }
      if (p.slippedThisTurn) throw new Error('Already slipped this turn.');
      if (typeof action.toId !== 'string' || !vagabondCanSlipTo(state, p, action.toId)) {
        throw new Error('Slip moves only into an adjacent clearing or forest (9.4.2).');
      }
      p.vagabondClearingOrForest = action.toId;
      p.slippedThisTurn = true;
      addLog(state, action.faction, `Slipped to ${action.toId.startsWith('F') ? `forest ${action.toId}` : `clearing ${action.toId}`}.`);
      advancePhaseUnlessOptional(state, 'daylight');
      break;
    }

    case 'vagabondMove': {
      requireDaylight(state, action, 'Move');
      const toC = state.clearings[action.toClearingId];
      if (!toC || toC.tokens.some((t) => t.type === 'scorched_earth')) {
        throw new Error('Invalid destination clearing.');
      }
      const fromLoc = p.vagabondClearingOrForest;
      const fromId = vbClearingId(p);
      if (fromId === null) {
        const f = state.forests[fromLoc];
        if (!f || !f.adjacentClearings.includes(action.toClearingId)) {
          throw new Error('Clearing is not adjacent to current forest (9.2.10).');
        }
      } else if (!canMoveBetween(state, action.faction, fromId, action.toClearingId, { ignoreRule: true, useFerry: action.useFerry })) {
        throw new Error('Cannot move to that clearing.');
      }

      // Moving with Allied warriors (9.2.9.IIb): one Allied faction, from the origin clearing.
      const ally = action.alliedFaction;
      const allyCount = ally ? action.alliedCount ?? 0 : 0;
      if (ally) {
        if (fromId === null) throw new Error('No warriors can move with you out of a forest.');
        if (p.relationships[ally] !== 3) throw new Error(`${FACTIONS[ally]?.name ?? ally} are not Allied with you (9.2.9.II).`);
        if (!Number.isInteger(allyCount) || allyCount < 1 || allyCount > (state.clearings[fromId]!.warriors[ally] ?? 0)) {
          throw new Error('Choose how many Allied warriors from your clearing move with you.');
        }
      }

      const bootsNeeded = vagabondBootsNeeded(state, p, action.toClearingId);
      const pay = collectPayment(state, p, Array(bootsNeeded).fill('boot'), [], action.coerceCardId);
      commitPayment(state, p, pay);

      const ferry = Boolean(
        // M.3.5 (and the Ferry landmark on river maps): along a lake/river link from the Ferry clearing.
        action.useFerry && fromId !== null && isFerryMove(state, fromId, toC.id),
      );
      if (ally && fromId !== null) {
        // 1.5.5 Use of Force: the ally moves as if it chose to (Outrage applies to the ally).
        moveWarriors(state, ally, fromId, toC.id, allyCount, { reason: `Moved with ${FACTIONS[action.faction].shortName}` });
      }
      p.vagabondClearingOrForest = String(action.toClearingId);
      addLog(state, action.faction, `Moved to clearing ${action.toClearingId} (exhausted ${bootsNeeded} Boot${bootsNeeded > 1 ? 's' : ''}).`);
      if (ferry && fromId !== null) {
        // M.3.5 The Ferry moves with the pieces; each moving player draws a card.
        const fromC = state.clearings[fromId]!;
        fromC.landmarks = fromC.landmarks.filter((l) => l !== 'ferry');
        toC.landmarks.push('ferry');
        state.ferryClearingId = toC.id;
        state.usedFerryThisTurn = true;
        drawCards(state, action.faction, 1);
        if (ally && allyCount > 0) drawCards(state, ally, 1);
        addLog(state, action.faction, `Took The Ferry to clearing ${toC.id} (+1 card).`);
      }
      settleCoerce(state, p, pay);
      break;
    }

    case 'vagabondExplore': {
      requireDaylight(state, action, 'Explore');
      const cid = requireClearing(state, p);
      const c = state.clearings[cid]!;
      if (c.ruinItems.length === 0) throw new Error('No ruin in your current clearing.');
      if (isGovernorBlocking(state, action.faction, cid)) throw new Error('Enemies of the Council cannot take items at a Governing assembly (17.2.3).');
      const allowed = vagabondExplorableItems(p, c.ruinItems);
      let take: ItemType | null = allowed[0] ?? null;
      if (action.itemType !== undefined) {
        if (!c.ruinItems.includes(action.itemType)) throw new Error('That item is not under this ruin.');
        if (!allowed.includes(action.itemType)) {
          throw new Error('You cannot take an "R" item of a type you already have (9.7.3).');
        }
        take = action.itemType;
      }
      const pay = collectPayment(state, p, ['torch'], [], action.coerceCardId);
      commitPayment(state, p, pay);
      if (take) {
        c.ruinItems.splice(c.ruinItems.indexOf(take), 1);
        p.vagabondItems.push({
          id: `${action.faction}_ruin_${take}_${state.log.length}`,
          type: take,
          exhausted: false,
          damaged: false,
          origin: 'R',
        });
        addLog(state, action.faction, `Explored ruin in clearing ${cid} and found ${take}!`);
        scoreVp(state, action.faction, 1, `Explored ruin (${take})`);
      } else {
        addLog(state, action.faction, `Explored ruin in clearing ${cid} but could take no item (9.7.3).`);
      }
      settleCoerce(state, p, pay);
      break;
    }

    case 'vagabondAid': {
      requireDaylight(state, action, 'Aid');
      const cid = requireClearing(state, p);
      const target = action.targetFaction;
      const targetPlayer = state.players[target];
      if (!targetPlayer || target === action.faction || !state.factions.includes(target)) {
        throw new Error('Choose another player to Aid.');
      }
      if (!hasFactionPieceInClearing(state, target, cid)) {
        throw new Error('Target faction has no pieces in your clearing.');
      }
      const card = ALL_CARDS[action.cardId];
      if (!card || !p.hand.includes(action.cardId) || !cardMatchesClearing(state, card.suit, cid, true)) {
        throw new Error('Must give a card matching your clearing.');
      }
      if (action.coerceCardId === action.cardId) throw new Error('The Coerce card cannot also be the Aid card.');
      let taken: (typeof targetPlayer.craftedItems)[number] | null = null;
      if (!action.declineItem && targetPlayer.craftedItems.length > 0) {
        if (action.takeItem !== undefined) {
          if (!targetPlayer.craftedItems.includes(action.takeItem)) {
            throw new Error(`${FACTIONS[target].shortName} have no ${action.takeItem} in their Crafted Items box.`);
          }
          taken = action.takeItem;
        } else {
          taken = targetPlayer.craftedItems[0]!;
        }
      }
      const pay = collectPayment(state, p, ['any'], [action.exhaustItemId], action.coerceCardId);
      commitPayment(state, p, pay);

      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      if (targetPlayer.seatKind === 'bot') {
        discardCard(state, action.cardId);
        scoreVp(state, target, 1, 'Poor Manual Dexterity (Aided)');
      } else {
        targetPlayer.hand.push(action.cardId);
      }

      // 9.5.4 "you may take one item, if any, from their Crafted Items box"
      if (taken) {
        targetPlayer.craftedItems.splice(targetPlayer.craftedItems.indexOf(taken), 1);
        p.vagabondItems.push({
          id: `${action.faction}_aided_${taken}_${state.log.length}`,
          type: taken,
          exhausted: false,
          damaged: false,
          origin: 'crafted',
        });
      }

      // Relationship improvement (9.2.9.I & IIa)
      const rel = p.relationships[target];
      if (rel !== 'hostile' && rel !== undefined) {
        const aidsCount = (p.aidsThisTurn[target] ?? 0) + 1;
        p.aidsThisTurn[target] = aidsCount;
        if (rel === 3) {
          // 9.2.9.IIa Aiding Ally scores 2 VP each time
          scoreVp(state, action.faction, 2, `Aided Ally ${FACTIONS[target].shortName}`);
        } else {
          const neededForNext = rel + 1; // 0->1 needs 1, 1->2 needs 2, 2->3 needs 3
          if (aidsCount >= neededForNext) {
            p.aidsThisTurn[target] = 0;
            const nextLevel = (rel + 1) as 1 | 2 | 3;
            p.relationships[target] = nextLevel;
            const vp = nextLevel === 1 ? 1 : 2;
            scoreVp(state, action.faction, vp, `Improved relationship with ${FACTIONS[target].shortName}`);
          }
        }
      }
      addLog(state, action.faction, `Aided ${FACTIONS[target].shortName} in clearing ${cid}${taken ? ` and took ${taken}` : ''}.`);
      settleCoerce(state, p, pay);
      break;
    }

    case 'vagabondQuest': {
      requireDaylight(state, action, 'Quest');
      const cid = requireClearing(state, p);
      const qIdx = state.activeQuests.indexOf(action.questId);
      const quest = ALL_QUESTS[action.questId];
      if (qIdx < 0 || !quest || !cardMatchesClearing(state, quest.suit, cid, false)) {
        throw new Error('Quest does not match your current clearing.');
      }
      if (action.reward !== 'vp' && action.reward !== 'cards') throw new Error('Choose to score or draw (9.5.5).');
      const ids = (Array.isArray(action.itemIds) ? action.itemIds : []).filter((id) => Boolean(id));
      const items = ids.map((id) => p.vagabondItems.find((it) => it.id === id));
      if (items.some((it) => !it || !isReady(it)) || new Set(ids).size !== ids.length) {
        throw new Error('Must exhaust your own face-up, undamaged items.');
      }
      const [r0, r1] = quest.items;
      const [it1, it2] = items as VagabondItem[];
      let mode: 'exact' | 'con' | 'improvise' | 'coerce';
      let improvised: VagabondItem | null = null;
      if (action.coerceCardId) {
        if (items.length !== 1 || (it1!.type !== r0 && it1!.type !== r1)) {
          throw new Error('With Coerce, exhaust one listed item; the card replaces the other.');
        }
        validateCoerce(state, p, action.coerceCardId);
        mode = 'coerce';
      } else {
        if (items.length !== 2) throw new Error('Must exhaust two items for a Quest.');
        const exact = (it1!.type === r0 && it2!.type === r1) || (it1!.type === r1 && it2!.type === r0);
        if (exact) {
          mode = 'exact';
        } else if (p.vagabondCharacter === 'cheat' && !p.specialUsedThisTurn) {
          mode = 'con'; // V.10.2 Con: any two items
        } else if (p.vagabondCharacter === 'adventurer' && !p.specialUsedThisTurn) {
          // V.7.2 Improvise: one item may stand in for one listed item (and is damaged).
          if (it1!.type === r0 || it1!.type === r1) {
            improvised = it2!;
          } else if (it2!.type === r0 || it2!.type === r1) {
            improvised = it1!;
          } else {
            throw new Error('Improvise replaces only one listed item (V.7.2).');
          }
          mode = 'improvise';
        } else {
          throw new Error(`Quest requires ${r0} and ${r1}.`);
        }
      }

      commitPayment(state, p, { items: items as VagabondItem[], coerceCardId: action.coerceCardId });
      if (mode === 'improvise' && improvised) {
        improvised.damaged = true;
        p.specialUsedThisTurn = true;
        addLog(state, action.faction, `Improvise: treated ${improvised.type} as a quest item and damaged it.`);
      }
      if (mode === 'con') p.specialUsedThisTurn = true;

      state.activeQuests.splice(qIdx, 1);
      p.completedQuests.push(quest.id);
      if (action.reward === 'cards') {
        drawCards(state, action.faction, 2);
        addLog(state, action.faction, `Completed Quest "${quest.name}" and drew 2 cards.`);
      } else {
        const matchingCompleted = p.completedQuests.filter((qid) => ALL_QUESTS[qid]?.suit === quest.suit).length;
        scoreVp(state, action.faction, matchingCompleted, `Quest "${quest.name}"`);
      }

      const nextQ = state.questDeck.shift();
      if (nextQ) state.activeQuests.push(nextQ);
      if (mode === 'con') {
        // V.10.2: shuffle the completed quest back into the quest deck.
        p.completedQuests.splice(p.completedQuests.lastIndexOf(quest.id), 1);
        const [shuffled, rng] = shuffleWithRng([...state.questDeck, quest.id], state.rngState);
        state.questDeck = shuffled;
        state.rngState = rng;
        addLog(state, action.faction, `Con: shuffled "${quest.name}" back into the quest deck.`);
      }
      settleCoerce(state, p, { items: [], coerceCardId: action.coerceCardId });
      break;
    }

    case 'vagabondStrike': {
      requireDaylight(state, action, 'Strike');
      const cid = requireClearing(state, p);
      const c = state.clearings[cid]!;
      const target = action.targetFaction;
      if (!state.factions.includes(target) || !areEnemies(state, action.faction, target)) {
        throw new Error('Strike removes an enemy piece (9.5.6).');
      }
      if (isGovernorBlocking(state, action.faction, cid)) throw new Error('Enemies of the Council cannot remove pieces at a Governing assembly (17.2.3).');
      const hasWarriors = countFactionWarriorsInClearing(c, target) > 0;
      if (action.pieceKind === 'warrior') {
        if ((c.warriors[target] ?? 0) <= 0) throw new Error(`No ${FACTIONS[target].shortName} warriors in your clearing.`);
      } else if (action.pieceKind === 'building' || action.pieceKind === 'token') {
        if (hasWarriors) throw new Error('That enemy has warriors here: Strike must remove a warrior (9.5.6).');
      } else {
        throw new Error('Choose a warrior, building or token to Strike.');
      }
      let bIdx = -1;
      let tIdx = -1;
      if (action.pieceKind === 'building') {
        bIdx = c.buildings.findIndex((b) => b.owner === target && (!action.pieceId || b.id === action.pieceId));
        if (bIdx < 0) throw new Error('No such enemy building in your clearing.');
      } else if (action.pieceKind === 'token') {
        tIdx = c.tokens.findIndex(
          (t) => t.owner === target && t.type !== 'scorched_earth' && (!action.pieceId || t.id === action.pieceId),
        );
        if (tIdx < 0) throw new Error('No such enemy token in your clearing.');
      }
      const pay = collectPayment(state, p, ['crossbow'], [], action.coerceCardId);
      commitPayment(state, p, pay);
      if (action.pieceKind === 'warrior') {
        removeWarriorsFromClearing(state, cid, target, 1, action.faction, { inBattle: false });
      } else if (bIdx >= 0) {
        removeBuildingFromClearing(state, cid, bIdx, action.faction, false);
      } else {
        removeTokenFromClearing(state, cid, tIdx, action.faction, { inBattle: false });
      }
      addLog(state, action.faction, `Strike! Removed a ${FACTIONS[target].shortName} ${action.pieceKind} in clearing ${cid}.`);
      settleCoerce(state, p, pay);
      break;
    }

    case 'vagabondRepair': {
      requireDaylight(state, action, 'Repair');
      const damaged = p.vagabondItems.find((it) => it.id === action.damagedItemId && it.damaged);
      if (!damaged) throw new Error('Choose one of your damaged items to repair.');
      const pay = collectPayment(state, p, ['hammer'], [action.hammerItemId], action.coerceCardId);
      commitPayment(state, p, pay);
      damaged.damaged = false; // 9.5.7: keeps its current side
      addLog(state, action.faction, `Repaired ${damaged.type}.`);
      settleCoerce(state, p, pay);
      break;
    }

    case 'vagabondSpecial': {
      requireDaylight(state, action, 'take its Special Action');
      executeVagabondSpecialAction(state, action);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 9.3 Faction Setup: character, starting items, pawn forest (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function executeVagabondSpecialAction(
  state: GameState,
  action: Extract<Action, { type: 'vagabondSpecial' }>,
): void {
  const p = state.players[action.faction]!;
  const charId = p.vagabondCharacter ?? 'thief';
  const cid = vbClearingId(p);
  const c = cid !== null ? state.clearings[cid] : undefined;

  switch (charId) {
    case 'gladiator': {
      // V.11.2 Duel: exhaust and damage any item, remove 1 enemy warrior here, draw 1 card. Do not go Hostile.
      if (!c) throw new Error('Must be in a clearing to Duel.');
      if (isGovernorBlocking(state, action.faction, c.id)) throw new Error('Enemies of the Council cannot remove pieces at a Governing assembly (17.2.3).');
      const targetF =
        action.targetFaction ??
        state.factions.find((f) => f !== action.faction && areEnemies(state, action.faction, f) && (c.warriors[f] ?? 0) > 0);
      if (!targetF || targetF === action.faction || !areEnemies(state, action.faction, targetF) || (c.warriors[targetF] ?? 0) <= 0) {
        throw new Error('Duel removes an enemy warrior in your clearing (V.11.2).');
      }
      const pay = collectPayment(state, p, ['any'], [action.itemId]);
      commitPayment(state, p, pay);
      const item = pay.items[0]!;
      item.damaged = true;
      // No remover: the Gladiator does not go Hostile (removal effects such as Field Hospitals still apply).
      removeWarriorsFromClearing(state, c.id, targetF, 1, null, { inBattle: false });
      drawCards(state, action.faction, 1);
      addLog(state, action.faction, `Gladiator Duel! Damaged ${item.type} to remove 1 ${FACTIONS[targetF].shortName} warrior and draw 1 card.`);
      return;
    }
    case 'thief': {
      // V.1.2 Steal: take a random card from a player with faction pieces in your clearing.
      if (!c) throw new Error('Must be in a clearing to Steal.');
      const eligible = (f: FactionId) =>
        f !== action.faction &&
        state.factions.includes(f) &&
        hasFactionPieceInClearing(state, f, c.id) &&
        ((state.players[f]?.hand.length ?? 0) > 0 || state.players[f]?.seatKind === 'bot');
      const target = action.targetFaction ?? state.factions.find(eligible);
      if (!target || !eligible(target)) throw new Error('Steal from a player with pieces and cards in your clearing (V.1.2).');
      const pay = collectPayment(state, p, ['torch'], [action.itemId]);
      commitPayment(state, p, pay);
      if (state.players[target].seatKind === 'bot') {
        // Rootbotics 2.8.1: taking a card from a bot means drawing a card instead
        drawCards(state, action.faction, 1);
        addLog(state, action.faction, `Thief Steal: ${FACTIONS[target].shortName} is a bot, so drew a card instead (RB 2.8.1).`);
        return;
      }
      const [idx, nextRng] = rngInt(state.rngState, state.players[target].hand.length);
      state.rngState = nextRng;
      const [stolen] = state.players[target].hand.splice(idx, 1);
      if (stolen) p.hand.push(stolen);
      addLog(state, action.faction, `Thief Steal: Took a random card from ${FACTIONS[target].shortName}.`);
      return;
    }
    case 'tinker': {
      // V.2.2 Day Labor: take a card from the discard pile matching your clearing (birds always match).
      if (!c) throw new Error('Must be in a clearing.');
      const matches = (id: string) => Boolean(ALL_CARDS[id]) && cardMatchesClearing(state, ALL_CARDS[id]!.suit, c.id, true);
      const cardId = action.cardId ?? state.discardPile.find(matches);
      if (!cardId || !state.discardPile.includes(cardId) || !matches(cardId)) {
        throw new Error('Choose a card in the discard pile matching your clearing (V.2.2).');
      }
      const pay = collectPayment(state, p, ['torch'], [action.itemId]);
      commitPayment(state, p, pay);
      state.discardPile.splice(state.discardPile.lastIndexOf(cardId), 1);
      p.hand.push(cardId);
      addLog(state, action.faction, `Tinker Day Labor: Took ${ALL_CARDS[cardId]?.name} from discard pile.`);
      return;
    }
    case 'ranger': {
      // V.3.2 Hideout: repair three items, then immediately end Daylight.
      const damaged = p.vagabondItems.filter((it) => it.damaged);
      let toRepair: VagabondItem[];
      if (action.itemIds && action.itemIds.length > 0) {
        if (action.itemIds.length > 3 || new Set(action.itemIds).size !== action.itemIds.length) {
          throw new Error('Hideout repairs up to three different items.');
        }
        toRepair = action.itemIds.map((id) => {
          const it = damaged.find((x) => x.id === id);
          if (!it) throw new Error('Hideout can only repair your damaged items.');
          return it;
        });
      } else {
        toRepair = [...damaged].sort((a, b) => itemRank(a.type) - itemRank(b.type)).slice(0, 3);
      }
      const pay = collectPayment(state, p, ['torch'], [action.itemId]);
      commitPayment(state, p, pay);
      for (const it of toRepair) it.damaged = false;
      addLog(state, action.faction, `Ranger Hideout: Repaired ${toRepair.length} item(s) and ended Daylight.`);
      startTurnPhase(state, 'evening');
      return;
    }
    case 'vagrant': {
      // V.4.2 Instigate: force a player (even you) to battle a player in your clearing.
      if (!c) throw new Error('Must be in a clearing.');
      const f1 = action.targetFaction ?? action.faction;
      const f2 =
        action.secondFaction ??
        state.factions.find((f) => f !== f1 && canInitiateBattle(state, f1, f, c.id));
      if (!state.factions.includes(f1) || !f2 || !state.factions.includes(f2) || !canInitiateBattle(state, f1, f2, c.id)) {
        throw new Error('Cannot Instigate that battle in this clearing (V.4.2).');
      }
      const pay = collectPayment(state, p, ['torch'], [action.itemId]);
      commitPayment(state, p, pay);
      addLog(state, action.faction, `Instigate: ${FACTIONS[f1].shortName} must battle ${FACTIONS[f2].shortName} in clearing ${c.id}.`);
      startBattle(state, c.id, f1, f2, { instigator: action.faction });
      return;
    }
    case 'scoundrel': {
      // V.6.2 Scorched Earth: exhaust a torch and place it here; remove all enemy pieces.
      if (!c) throw new Error('Must be in a clearing.');
      if (c.tokens.some((t) => t.type === 'scorched_earth')) throw new Error('This clearing is already scorched.');
      if (isGovernorBlocking(state, action.faction, c.id)) throw new Error('Enemies of the Council cannot place or remove pieces at a Governing assembly (17.2.3).');
      const pay = collectPayment(state, p, ['torch'], [action.itemId]);
      const torch = pay.items[0]!;
      p.vagabondItems.splice(p.vagabondItems.indexOf(torch), 1);
      removeAllEnemyPiecesInClearing(state, c.id, action.faction);
      c.tokens.push({
        id: `scorched_${c.id}`,
        owner: action.faction,
        type: 'scorched_earth',
      });
      addLog(state, action.faction, `SCORCHED EARTH in clearing ${c.id}! Removed all enemy pieces and placed Torch.`);
      return;
    }
    case 'harrier': {
      // V.8.2 Glide: move only the pawn to any clearing, ignoring paths and Hostile boots.
      const destId = action.clearingId;
      const dest = destId !== undefined ? state.clearings[destId] : undefined;
      if (!dest || dest.id === cid || dest.tokens.some((t) => t.type === 'scorched_earth')) {
        throw new Error('Choose a Glide destination clearing (V.8.2).');
      }
      const pay = collectPayment(state, p, ['torch'], [action.itemId]);
      commitPayment(state, p, pay);
      p.vagabondClearingOrForest = String(dest.id);
      addLog(state, action.faction, `Harrier Glide: Flew directly to clearing ${dest.id}!`);
      return;
    }
    case 'ronin':
      throw new Error('Swift Strike is used in battle after rolling (V.9.2), not as a Daylight action.');
    case 'arbiter':
      throw new Error('Protector is used when a defender enlists the Arbiter in battle (V.5.2).');
    case 'adventurer':
      throw new Error('Improvise is part of the Quest action (V.7.2): quest with one substitute item.');
    case 'cheat':
      throw new Error('Con is part of the Quest action (V.10.2): quest with any two items.');
    case 'jailor':
      throw new Error("Coerce is used inside other actions (V.12.2): spend a card matching the Jailor's clearing as an item.");
    default:
      throw new Error('This character has no Special Action.');
  }
}

// ---- Birdsong: Refresh (9.4.1) ----

const refreshKey = (it: VagabondItem) => `${it.type}${it.damaged ? ':damaged' : ''}`;

function exhaustedByPreference(p: PlayerState): VagabondItem[] {
  return p.vagabondItems
    .filter((it) => it.exhausted)
    .sort((a, b) => Number(a.damaged) - Number(b.damaged) || itemRank(a.type) - itemRank(b.type));
}

/** Refresh up to `budget` exhausted items; prompts a human when the choice matters. True = prompt pending. */
function continueRefresh(state: GameState, p: PlayerState, budget: number, refreshed: number): boolean {
  while (budget > 0) {
    const exhausted = exhaustedByPreference(p);
    if (exhausted.length === 0) break;
    const kinds = [...new Set(exhausted.map(refreshKey))];
    if (exhausted.length > budget && kinds.length > 1 && p.seatKind === 'human') {
      state.pendingPrompts.push({
        id: `vb_refresh_${p.faction}_${state.log.length}_${budget}`,
        kind: 'vagabondRefresh',
        faction: p.faction,
        module: p.faction,
        promptText: `Refresh: choose an exhausted item to flip face up (${budget} left, 9.4.1).`,
        options: kinds.map((k) => ({ key: k, label: k.endsWith(':damaged') ? `${k.split(':')[0]} (damaged)` : k })),
        data: { budget, refreshed },
      } satisfies PendingPrompt);
      return true;
    }
    exhausted[0]!.exhausted = false;
    budget -= 1;
    refreshed += 1;
  }
  if (refreshed > 0) addLog(state, p.faction, `Birdsong Refresh: Flipped ${refreshed} item(s) face up.`);
  return false;
}

function birdsong(state: GameState, p: PlayerState): void {
  p.slippedThisTurn = false;
  p.specialUsedThisTurn = false;
  p.aidsThisTurn = {};
  // 9.4.1 Refresh: 2 per face-up tea on the track (counted before this step) + 3 more
  const budget = 3 + 2 * countVagabondTrackItems(p, 'tea');
  continueRefresh(state, p, budget, 0);
  // 9.4.2 Slip is optional: Birdsong stays open for it (and for Riverfolk services).
}

// ---- Evening (9.6) ----

function evening(state: GameState, p: PlayerState): void {
  // 9.6.1 Rest: in a forest, move all damaged items to the Satchel and flip them face up.
  if (p.vagabondClearingOrForest.startsWith('F')) {
    const damaged = p.vagabondItems.filter((it) => it.damaged);
    for (const it of damaged) {
      it.damaged = false;
      it.exhausted = false;
    }
    if (damaged.length > 0) addLog(state, p.faction, `Evening Forest Rest: Repaired ${damaged.length} item(s).`);
  }
  if (state.pendingPrompts.length > 0 || state.activeBattle) return;
  if (hasOptionalWindowActions(state, p.faction, 'evening')) return;
  endEvening(state, p);
}

const discardKey = (it: VagabondItem) => `${it.type}:${it.damaged ? 'damaged' : it.exhausted ? 'exhausted' : 'ready'}`;

/** 9.6.4 Remove items down to the item limit (player's choice). True = prompt pending. */
function continueItemLimit(state: GameState, p: PlayerState): boolean {
  for (;;) {
    const { count, limit } = vagabondItemLoad(p);
    if (count <= limit) return false;
    const track = vagabondTrackItemIds(p);
    const removable = p.vagabondItems
      .filter((it) => !track.has(it.id))
      .sort((a, b) => Number(b.damaged) - Number(a.damaged) || itemRank(b.type) - itemRank(a.type));
    const kinds = [...new Set(removable.map(discardKey))];
    if (p.seatKind === 'human' && kinds.length > 1) {
      state.pendingPrompts.push({
        id: `vb_items_${p.faction}_${state.log.length}_${count}`,
        kind: 'vagabondDiscardItems',
        faction: p.faction,
        module: p.faction,
        promptText: `Item limit ${limit}: you have ${count} items in your Satchel and Damaged box. Choose one to remove from the game (9.6.4).`,
        options: kinds.map((k) => ({ key: k, label: `Remove ${k.replace(':', ' (')})` })),
      } satisfies PendingPrompt);
      return true;
    }
    const it = removable[0]!;
    p.vagabondItems.splice(p.vagabondItems.indexOf(it), 1);
    addLog(state, p.faction, `Item limit: removed ${it.type} from the game.`);
  }
}

function endEvening(state: GameState, p: PlayerState): void {
  // 9.6.2 Draw one card plus one per face-up coins on the track.
  drawCards(state, p.faction, 1 + countVagabondTrackItems(p, 'coins'));
  // 9.6.4 Item capacity (independent of 9.6.3 hand limit, which then ends the turn).
  if (continueItemLimit(state, p)) return;
  checkHandLimitAndEndTurn(state, p.faction);
}

function payForBattle(state: GameState, p: PlayerState, action: BattleAction): void {
  if (state.turnPhase !== 'daylight') throw new Error('Vagabond battles in Daylight.');
  const ally = action.alliedFaction;
  if (ally) {
    // 9.2.9.IIc: one Allied faction's warriors in the battle clearing, never against that faction.
    if (p.relationships[ally] !== 3) throw new Error(`${FACTIONS[ally]?.name ?? ally} are not Allied with you (9.2.9.II).`);
    if (ally === action.defender) throw new Error('You cannot attack with Allied warriors against that same faction (9.2.9.IIc).');
    if ((state.clearings[action.clearingId]?.warriors[ally] ?? 0) <= 0) throw new Error('No Allied warriors in the battle clearing.');
  }
  const pay = collectPayment(state, p, ['sword']);
  commitPayment(state, p, pay);
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, p: PlayerState): boolean {
  if (prompt.kind === 'vagabondRefresh') {
    const it = exhaustedByPreference(p).find((x) => refreshKey(x) === choice);
    if (!it) throw new Error('No such exhausted item.');
    it.exhausted = false;
    const budget = Number(prompt.data?.budget ?? 1) - 1;
    continueRefresh(state, p, budget, Number(prompt.data?.refreshed ?? 0) + 1);
    return true;
  }
  if (prompt.kind === 'vagabondDiscardItems') {
    const track = vagabondTrackItemIds(p);
    const it = p.vagabondItems.find((x) => !track.has(x.id) && discardKey(x) === choice);
    if (!it) throw new Error('No such item in your Satchel or Damaged box.');
    p.vagabondItems.splice(p.vagabondItems.indexOf(it), 1);
    addLog(state, p.faction, `Item limit: removed ${it.type} from the game.`);
    if (continueItemLimit(state, p)) return true;
    checkHandLimitAndEndTurn(state, p.faction);
    return true;
  }
  return false;
}

export const vagabondModule: FactionModule = { applyAction, setup, birdsong, evening, endEvening, payForBattle, answerPrompt };
