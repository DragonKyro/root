// Keepers in Iron: faction actions and phase hooks (split out of engine.ts).
import {
  ALL_CARDS,
} from '../cards';
import {
  canInitiateBattle,
  startBattle,
} from '../combat';
import {
  addLog,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  discardCard,
  drawCards,
  getClearingRuler,
  getClearingSuits,
  isGovernorBlocking,
  openBuildingSlots,
  removeBuildingFromClearing,
  scoreVp,
} from '../rules';
import type {
  Action,
  BattleContext,
  BuildingInstance,
  ClearingState,
  FactionId,
  GameState,
  PendingPrompt,
  PlayerState,
  RelicToken,
  RelicType,
  RetinueColumn,
} from '../types';
import {
  checkHandLimitAndEndTurn,
  moveWarriors,
} from '../engine';
import type { FactionModule } from './types';
import { factionSetupStep, type SetupAnswer } from '../factionSetups';

const COLUMN_ORDER: RetinueColumn[] = ['move', 'battleDelve', 'moveRecover'];
const BIRDSONG_STEPS = ['encamp', 'decamp', 'recruit'] as const;
type KeepersBirdsongStep = (typeof BIRDSONG_STEPS)[number];

/** 15.4: Encamp, then Decamp, then Recruit. Later steps lock earlier ones. */
function enterBirdsongStep(p: PlayerState, step: KeepersBirdsongStep): void {
  const cur = p.keepersBirdsongStep ? BIRDSONG_STEPS.indexOf(p.keepersBirdsongStep) : 0;
  if (BIRDSONG_STEPS.indexOf(step) < cur) {
    throw new Error(`Keepers Birdsong is Encamp, then Decamp, then Recruit (15.4): cannot ${step} after ${p.keepersBirdsongStep}.`);
  }
  p.keepersBirdsongStep = step;
}

function isWaystation(b: BuildingInstance): boolean {
  return b.owner === 'keepers' && b.type.startsWith('waystation_');
}

export function waystationTypesIn(c: ClearingState): RelicType[] {
  return c.buildings.filter(isWaystation).map((b) => b.type.replace('waystation_', '') as RelicType);
}

function relicLabel(r: RelicToken): string {
  return r.faceUp ? `${r.type} (${r.value})` : `face-down ${r.type}`;
}

/** Clearings the Keepers rule whose suit matches `clearingId` (15.5.2.III.c). */
export function keepersMatchingRuledCount(state: GameState, clearingId: number): number {
  const suits = getClearingSuits(state, clearingId);
  return Object.values(state.clearings).filter(
    (cl) => getClearingRuler(state, cl.id) === 'keepers' && getClearingSuits(state, cl.id).some((s) => suits.includes(s)),
  ).length;
}

/** Clearings the Keepers rule adjacent to a forest (15.5.2.II.b). */
export function keepersRuledAroundForest(state: GameState, forestId: string): number {
  const f = state.forests[forestId];
  return f ? f.adjacentClearings.filter((cid) => getClearingRuler(state, cid) === 'keepers').length : 0;
}

/** Every relic the Keepers could delve into `clearingId` (relics in adjacent forests). */
export function delveOptions(state: GameState, clearingId: number): { forestId: string; relicId: string }[] {
  const out: { forestId: string; relicId: string }[] = [];
  for (const f of Object.values(state.forests)) {
    if (!f.adjacentClearings.includes(clearingId)) continue;
    for (const r of f.relics) out.push({ forestId: f.id, relicId: r.id });
  }
  return out;
}

/** AI / default delve pick: a known-safe relic first, else the forest the Keepers rule most around. */
function bestDelveOption(state: GameState, options: { forestId: string; relicId: string }[]) {
  let best = options[0]!;
  let bestScore = -Infinity;
  for (const o of options) {
    const r = state.forests[o.forestId]!.relics.find((x) => x.id === o.relicId)!;
    const ruled = keepersRuledAroundForest(state, o.forestId);
    const score = r.faceUp ? (r.value <= ruled ? 10 + r.value : r.value - 5) : ruled >= 3 ? 9 : ruled;
    if (score > bestScore) {
      best = o;
      bestScore = score;
    }
  }
  return best;
}

function discardRetinueCard(state: GameState, p: PlayerState, column: RetinueColumn, cardId: string, why: string): void {
  const idx = p.retinue[column].indexOf(cardId);
  if (idx >= 0) p.retinue[column].splice(idx, 1);
  // Faithful Retainers are removed permanently (discardCard handles kind 'retainer').
  discardCard(state, cardId);
  addLog(state, 'keepers', `${why}: discarded Retinue card ${ALL_CARDS[cardId]?.name ?? cardId}.`);
}

function performDelve(state: GameState, p: PlayerState, cardId: string, clearingId: number, forestId: string, relicId: string): void {
  const c = state.clearings[clearingId]!;
  const forest = state.forests[forestId];
  const rIdx = forest ? forest.relics.findIndex((r) => r.id === relicId) : -1;
  if (!forest || rIdx < 0 || !forest.adjacentClearings.includes(clearingId)) {
    throw new Error('That relic is not in a forest adjacent to the clearing (15.5.2.II.a).');
  }
  // 15.5.2.II.a Flip and move the relic into the clearing
  const [relic] = forest.relics.splice(rIdx, 1);
  relic!.faceUp = true;
  c.tokens.push({ id: `relic_tok_${relic!.id}`, owner: 'keepers', type: 'relic', relic: relic! });
  addLog(state, 'keepers', `Delved a ${relic!.type} relic (value ${relic!.value}) from ${forest.name} into clearing ${c.id}.`);
  // 15.5.2.II.b Check for discard
  const ruled = keepersRuledAroundForest(state, forestId);
  if (ruled < relic!.value) {
    discardRetinueCard(state, p, 'battleDelve', cardId, `Ruled ${ruled} < ${relic!.value} clearings around ${forest.name}`);
  }
}

type DelveData = { cardId: string; clearingId: number; forestId?: string; relicId?: string; delve?: boolean };

/** 15.5.2.II "Then, if you rule the clearing and it has a Keeper warrior, you may delve" (after any battle). */
function resolveDelve(state: GameState, data: DelveData): void {
  const p = state.players.keepers;
  const c = state.clearings[data.clearingId];
  if (!p || !c || state.phase === 'gameOver') return;
  if (data.delve === false) return;
  if (getClearingRuler(state, c.id) !== 'keepers' || (c.warriors.keepers ?? 0) <= 0) {
    addLog(state, 'keepers', `Cannot delve in clearing ${c.id} (need rule and a Keeper warrior).`);
    return;
  }
  if (!canPlaceInClearing(state, 'keepers', c.id)) return;
  let options = delveOptions(state, c.id);
  if (data.forestId) options = options.filter((o) => o.forestId === data.forestId);
  if (data.relicId) options = options.filter((o) => o.relicId === data.relicId);
  if (options.length === 0) return;
  if (options.length > 1 && p.seatKind === 'human') {
    const def = bestDelveOption(state, options);
    state.pendingPrompts.push({
      id: `keepers_delve_${c.id}_${state.log.length}`,
      kind: 'keepersDelve',
      faction: 'keepers',
      module: 'keepers',
      clearingId: c.id,
      promptText: `Delve into clearing ${c.id}: choose a relic from an adjacent forest (15.5.2.II).`,
      options: [
        ...options.map((o) => {
          const f = state.forests[o.forestId]!;
          const r = f.relics.find((x) => x.id === o.relicId)!;
          return { key: `${o.forestId}|${o.relicId}`, label: `Delve ${relicLabel(r)} from ${f.name}` };
        }),
        { key: 'skip', label: 'Do not delve' },
      ],
      defaultChoice: `${def.forestId}|${def.relicId}`,
      data: { cardId: data.cardId, clearingId: c.id },
    });
    return;
  }
  const pick = options.length === 1 ? options[0]! : bestDelveOption(state, options);
  performDelve(state, p, data.cardId, c.id, pick.forestId, pick.relicId);
}

/** Default Recover order: every relic that keeps the card, then the most valuable one that discards it. */
function defaultRecoverOrder(relics: RelicToken[], ruled: number): string[] {
  const safe = relics.filter((r) => r.value <= ruled).sort((a, b) => a.value - b.value);
  const risky = relics.filter((r) => r.value > ruled).sort((a, b) => b.value - a.value);
  return [...safe, ...risky.slice(0, 1)].map((r) => r.id);
}

function findRelicTokenIndex(c: ClearingState, id: string): number {
  return c.tokens.findIndex((t) => t.type === 'relic' && t.relic && (t.relic.id === id || t.id === id));
}

function retinueMove(state: GameState, action: Extract<Action, { type: 'keepersRetinueAct' }>, c: ClearingState): void {
  const toId = action.toClearingId;
  if (toId === undefined || !state.clearings[toId]) throw new Error('Choose a destination clearing for the Retinue move.');
  const avail = c.warriors.keepers ?? 0;
  const count = action.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > avail) {
    throw new Error(`Retinue move: choose 1-${avail} Keeper warrior(s) in clearing ${c.id}.`);
  }
  if (!canMoveBetween(state, 'keepers', c.id, toId, { useFerry: action.useFerry })) {
    throw new Error(`Cannot move from clearing ${c.id} to ${toId} (check paths and rule).`);
  }
  // 15.2.4 Devout Knights: may move one relic with each Keeper warrior moved (player's choice)
  const relicIds = action.relicIds ?? [];
  if (new Set(relicIds).size !== relicIds.length || relicIds.length > count) {
    throw new Error('Devout Knights: move at most one relic per moving Keeper warrior (15.2.4).');
  }
  for (const id of relicIds) {
    if (findRelicTokenIndex(c, id) < 0) throw new Error(`Relic ${id} is not in clearing ${c.id}.`);
  }
  moveWarriors(state, 'keepers', c.id, toId, count, { useFerry: action.useFerry, reason: 'Retinue Move' });
  const dest = state.clearings[toId]!;
  for (const id of relicIds) {
    const [tok] = c.tokens.splice(findRelicTokenIndex(c, id), 1);
    if (tok) dest.tokens.push(tok);
  }
  if (relicIds.length > 0) addLog(state, 'keepers', `Devout Knights: carried ${relicIds.length} relic(s) to clearing ${toId}.`);
}

function battleThenDelve(state: GameState, action: Extract<Action, { type: 'keepersRetinueAct' }>, c: ClearingState): void {
  // 15.5.2.II You must initiate a battle if there are enemy pieces you can battle
  const battleable = state.factions.filter((f) => f !== 'keepers' && canInitiateBattle(state, 'keepers', f, c.id));
  let defender: FactionId | undefined;
  if (action.defender) {
    if (!battleable.includes(action.defender)) throw new Error('Cannot battle that faction in that clearing.');
    defender = action.defender;
  } else {
    defender = battleable[0];
  }
  if (action.relicId || action.forestId) {
    const ok = delveOptions(state, c.id).some(
      (o) => (!action.forestId || o.forestId === action.forestId) && (!action.relicId || o.relicId === action.relicId),
    );
    if (!ok) throw new Error('Delve: choose a relic in a forest adjacent to the clearing (15.5.2.II.a).');
  }
  const data: DelveData = {
    cardId: action.cardId,
    clearingId: c.id,
    ...(action.forestId ? { forestId: action.forestId } : {}),
    ...(action.relicId ? { relicId: action.relicId } : {}),
    ...(action.delve === false ? { delve: false } : {}),
  };
  if (defender) {
    // Delve only after the battle has fully resolved (finishBattle -> afterBattle).
    startBattle(state, c.id, 'keepers', defender, { continuation: { module: 'keepers', kind: 'delve', data } });
  } else {
    resolveDelve(state, data);
  }
}

function recover(state: GameState, p: PlayerState, action: Extract<Action, { type: 'keepersRetinueAct' }>, c: ClearingState): void {
  if (isGovernorBlocking(state, 'keepers', c.id)) throw new Error('Governors: cannot take relics at a Governing assembly (17.2.3).');
  const wsTypes = waystationTypesIn(c);
  const eligible = c.tokens
    .filter((t) => t.type === 'relic' && t.relic && wsTypes.includes(t.relic.type))
    .map((t) => t.relic!);
  if (eligible.length === 0) throw new Error('No relic matching a Waystation in that clearing to Recover (15.5.2.III).');
  const ruled = keepersMatchingRuledCount(state, c.id);
  let order: string[];
  if (action.relicIds) {
    order = action.relicIds;
    if (order.length === 0 || new Set(order).size !== order.length) throw new Error('Recover: choose relics to take.');
    order.forEach((id, i) => {
      const r = eligible.find((x) => x.id === id);
      if (!r) throw new Error(`Relic ${id} cannot be recovered here (needs a waystation of its type).`);
      if (i < order.length - 1 && r.value > ruled) {
        throw new Error(`Recover ends after taking a relic worth more than the ${ruled} matching clearings you rule (15.5.2.III.c).`);
      }
    });
  } else {
    order = defaultRecoverOrder(eligible, ruled);
  }
  for (const id of order) {
    const [tok] = c.tokens.splice(findRelicTokenIndex(c, id), 1);
    const relic = tok!.relic!;
    // 15.5.2.III.a-b Take the relic and score its value (+2 if it fills a Relics column)
    p.recoveredRelics[relic.type].push(relic);
    const minCols = Math.min(p.recoveredRelics.figure.length, p.recoveredRelics.tablet.length, p.recoveredRelics.jewelry.length);
    const setBonus = p.recoveredRelics[relic.type].length === minCols ? 2 : 0;
    scoreVp(state, 'keepers', relic.value + setBonus, `Recovered ${relic.type} relic (value ${relic.value}${setBonus ? ' +2 column bonus' : ''})`);
    if (state.phase === 'gameOver') return;
    // 15.5.2.III.c Check for discard
    if (ruled < relic.value) {
      discardRetinueCard(state, p, 'moveRecover', action.cardId, `Ruled ${ruled} < ${relic.value} matching clearings`);
      return;
    }
  }
}

function applyAction(state: GameState, action: Action, p: PlayerState): boolean {
  switch (action.type) {
    // === KEEPERS IN IRON ===
    case 'keepersEncamp': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'birdsong') {
        throw new Error('Keepers Encamp in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      if (!c) throw new Error('Unknown clearing.');
      if (p.encampedClearingsThisTurn.includes(c.id)) throw new Error('Already Encamped in that clearing this turn (15.4.1).');
      // 15.4.1 The waystation may be placed on either side: pick the one that shows relicType (and backType if given)
      const wsIdx = p.waystationsInSupply.findIndex((ws) => {
        const other = ws.front === action.relicType ? ws.back : ws.back === action.relicType ? ws.front : null;
        return other !== null && (!action.backType || other === action.backType);
      });
      if (wsIdx < 0) throw new Error('No waystation in your supply can show that relic type.');
      if (openBuildingSlots(c, state) <= 0 || !canPlaceInClearing(state, 'keepers', c.id)) {
        throw new Error('No open building slot in that clearing.');
      }
      const noneOnMap = !Object.values(state.clearings).some(
        (cl) => (cl.warriors.keepers ?? 0) > 0 || cl.buildings.some(isWaystation),
      );
      if (noneOnMap) {
        if (!c.isEdge) throw new Error('With no pieces on the map, must Encamp in an edge clearing (15.4.1).');
      } else if ((c.warriors.keepers ?? 0) <= 0) {
        throw new Error('Must replace a Keeper warrior to Encamp (15.4.1).');
      }
      enterBirdsongStep(p, 'encamp');
      if (noneOnMap) {
        if (p.warriorsInSupply > 0) {
          c.warriors.keepers = (c.warriors.keepers ?? 0) + 1;
          p.warriorsInSupply -= 1;
        }
      } else {
        c.warriors.keepers = (c.warriors.keepers ?? 0) - 1;
        p.warriorsInSupply += 1;
      }
      const [ws] = p.waystationsInSupply.splice(wsIdx, 1);
      const otherSide = ws!.front === action.relicType ? ws!.back : ws!.front;
      c.buildings.push({
        id: `ws_${c.id}_${state.log.length}`,
        owner: 'keepers',
        type: `waystation_${action.relicType}`,
        waystationBack: otherSide,
      });
      p.encampedClearingsThisTurn.push(c.id);
      addLog(state, 'keepers', `Encamped a ${action.relicType} Waystation (back: ${otherSide}) in clearing ${c.id}.`);
      break;
    }

    case 'keepersDecamp': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'birdsong') {
        throw new Error('Keepers Decamp in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      const wsIdx = c
        ? c.buildings.findIndex((b) => isWaystation(b) && (!action.relicType || b.type === `waystation_${action.relicType}`))
        : -1;
      if (!c || wsIdx < 0) throw new Error('No such Waystation to Decamp in that clearing.');
      if (p.decampedClearingsThisTurn.includes(c.id)) throw new Error('Already Decamped in that clearing this turn (15.4.2).');
      if (!canPlaceInClearing(state, 'keepers', c.id)) throw new Error('Cannot replace pieces in that clearing.');
      enterBirdsongStep(p, 'decamp');
      removeBuildingFromClearing(state, c.id, wsIdx, null);
      if (p.warriorsInSupply > 0) {
        c.warriors.keepers = (c.warriors.keepers ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }
      p.decampedClearingsThisTurn.push(c.id);
      addLog(state, 'keepers', `Decamped Waystation in clearing ${c.id} (+1 warrior).`);
      break;
    }

    case 'keepersRecruit': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'birdsong') {
        throw new Error('Keepers Recruit in Birdsong.');
      }
      const c = state.clearings[action.clearingId];
      const card = ALL_CARDS[action.cardId];
      if (
        !c ||
        !card ||
        !p.hand.includes(action.cardId) ||
        !c.buildings.some(isWaystation) ||
        !cardMatchesClearing(state, card.suit, c.id, true) ||
        p.warriorsInSupply <= 0 ||
        !canPlaceInClearing(state, 'keepers', c.id)
      ) {
        throw new Error('Must spend a card matching a clearing with a Waystation.');
      }
      enterBirdsongStep(p, 'recruit');
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      discardCard(state, action.cardId);
      const w = Math.min(2, p.warriorsInSupply);
      c.warriors.keepers = (c.warriors.keepers ?? 0) + w;
      p.warriorsInSupply -= w;
      addLog(state, 'keepers', `Recruited ${w} warrior(s) at Waystation in clearing ${c.id}.`);
      break;
    }

    case 'keepersRetinueAct': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'daylight') {
        throw new Error('Keepers act with Retinue in Daylight.');
      }
      const colIdx = COLUMN_ORDER.indexOf(action.column);
      if (
        colIdx < 0 ||
        !p.retinue[action.column].includes(action.cardId) ||
        p.retinueUsedThisTurn[action.column].includes(action.cardId)
      ) {
        throw new Error('Retinue card not available.');
      }
      // 15.5.2 Columns are resolved left to right
      const furthest = Math.max(-1, ...COLUMN_ORDER.map((col, i) => (p.retinueUsedThisTurn[col].length > 0 ? i : -1)));
      if (colIdx < furthest) {
        throw new Error('Act with Retinue from left to right: that column is already finished this turn (15.5.2).');
      }
      const card = ALL_CARDS[action.cardId]!;
      const c = state.clearings[action.clearingId];
      if (!c || !cardMatchesClearing(state, card.suit, c.id, true)) {
        throw new Error('Clearing does not match Retinue card suit.');
      }
      p.retinueUsedThisTurn[action.column].push(action.cardId);

      if (action.column === 'move' || (action.column === 'moveRecover' && action.toClearingId !== undefined)) {
        retinueMove(state, action, c);
      } else if (action.column === 'battleDelve') {
        battleThenDelve(state, action, c);
      } else {
        recover(state, p, action, c);
      }
      break;
    }

    case 'keepersAddRetinue': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'evening') {
        throw new Error('Keepers Gather Retinue in Evening.');
      }
      if (p.keepersGatherMode === 'shift') {
        throw new Error('Gather Retinue: add cards OR shift one card, not both (15.6.2).');
      }
      if (!COLUMN_ORDER.includes(action.column)) throw new Error('Unknown Retinue column.');
      const totalRetinue = p.retinue.move.length + p.retinue.battleDelve.length + p.retinue.moveRecover.length;
      if (totalRetinue >= 10) throw new Error('Retinue cannot hold more than 10 cards (15.6.2).');
      if (!p.hand.includes(action.cardId)) throw new Error('Card not in hand.');
      p.hand.splice(p.hand.indexOf(action.cardId), 1);
      p.retinue[action.column].push(action.cardId);
      p.keepersGatherMode = 'add';
      addLog(state, 'keepers', `Added ${ALL_CARDS[action.cardId]?.name} to Retinue [${action.column}].`);
      break;
    }

    case 'keepersShiftRetinue': {
      if (action.faction !== 'keepers' || state.turnPhase !== 'evening') {
        throw new Error('Keepers shift Retinue in Evening.');
      }
      if (p.keepersGatherMode) {
        throw new Error('Gather Retinue: add cards OR shift exactly one card (15.6.2).');
      }
      if (!COLUMN_ORDER.includes(action.fromColumn) || !COLUMN_ORDER.includes(action.toColumn)) {
        throw new Error('Unknown Retinue column.');
      }
      const idx = p.retinue[action.fromColumn].indexOf(action.cardId);
      if (idx < 0 || action.fromColumn === action.toColumn) throw new Error('Invalid Retinue shift.');
      p.retinue[action.fromColumn].splice(idx, 1);
      p.retinue[action.toColumn].push(action.cardId);
      p.keepersGatherMode = 'shift';
      addLog(state, 'keepers', `Shifted ${ALL_CARDS[action.cardId]?.name} from ${action.fromColumn} to ${action.toColumn}.`);
      break;
    }

    default:
      return false;
  }
  return true;
}

function setup(state: GameState, p: PlayerState, answer?: SetupAnswer): void {
  // 15.3 Faction Setup: relics, corner, edge clearing (choices via setup prompts).
  factionSetupStep(state, p, answer);
}

function birdsong(_state: GameState, p: PlayerState): void {
  p.encampedClearingsThisTurn = [];
  p.decampedClearingsThisTurn = [];
  p.retinueUsedThisTurn = { move: [], battleDelve: [], moveRecover: [] };
  p.keepersBirdsongStep = undefined;
  p.keepersGatherMode = undefined;
}

function evening(state: GameState, p: PlayerState): void {
  // 15.6.1 Live Off the Land: remove 1 warrior from each clearing with >= 4 Keeper warriors
  for (const c of Object.values(state.clearings)) {
    if ((c.warriors.keepers ?? 0) >= 4) {
      c.warriors.keepers = (c.warriors.keepers ?? 4) - 1;
      p.warriorsInSupply += 1;
      addLog(state, 'keepers', `Live Off the Land: Removed 1 Keeper warrior in clearing ${c.id}.`);
    }
  }
}

function endEvening(state: GameState, p: PlayerState): void {
  const wsOnMap = 3 - p.waystationsInSupply.length;
  drawCards(state, 'keepers', 1 + wsOnMap);
  checkHandLimitAndEndTurn(state, 'keepers');
}

function afterBattle(state: GameState, battle: BattleContext): void {
  if (battle.continuation?.kind === 'delve') {
    resolveDelve(state, battle.continuation.data as DelveData);
  }
}

function answerPrompt(state: GameState, prompt: PendingPrompt, choice: string, _p: PlayerState): boolean {
  if (prompt.kind === 'keepersDelve') {
    const data = prompt.data as { cardId: string; clearingId: number };
    if (choice === 'skip') {
      addLog(state, 'keepers', `Chose not to delve in clearing ${data.clearingId}.`);
      return true;
    }
    const [forestId, relicId] = choice.split('|');
    performDelve(state, state.players.keepers, data.cardId, data.clearingId, forestId!, relicId!);
    return true;
  }
  if (prompt.kind === 'keepersPrizedTrophies') {
    // 15.2.5 Prized Trophies: the remover places the relic face up in any forest
    const relic = (prompt.data as { relic: RelicToken }).relic;
    const forest = state.forests[choice];
    if (!forest) return false;
    relic.faceUp = true;
    forest.relics.push(relic);
    addLog(state, prompt.faction, `Prized Trophies: placed the ${relic.type} relic (${relic.value}) in ${forest.name}.`);
    return true;
  }
  return false;
}

export const keepersModule: FactionModule = { applyAction, setup, birdsong, evening, endEvening, afterBattle, answerPrompt };
