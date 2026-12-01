// Hirelings (Law Appendix H, setup A.6). Owner: hirelings agent.
//
// Data model: hireling warriors on the map live in ClearingState.hirelingWarriors; everything
// else (supply counts, pawn, Vault buildings, Foothold tokens, Bandits on paths) lives on the
// ActiveHireling. Pure piece/status helpers are in hirelingPieces.ts (safe to import from rules.ts).
//
// Hireling battles: combat.ts is faction-vs-faction, so battles where a hireling attacks or
// defends are resolved here (startHirelingBattle) with the same dice, Defenseless, ambush and
// hit-order rules (4.3). A hireling never uses its controller's abilities, persistent cards or
// ambush cards (H.3.5) and its controller never scores for pieces it removes (H.3.6), so hits
// dealt by a hireling remove faction pieces with remover = null; Outrage still triggers for the
// controller (H.3.7). Players score as normal for hireling buildings/tokens they remove.
import { ALL_CARDS, FACTIONS, HIRELING_DEFS, type HirelingTiming } from './cards';
import { canInitiateBattle, startBattle } from './combat';
import { completePlayerTurn, isPhaseStartWindow, moveWarriors } from './engine';
import { factionModuleFor } from './factions';
import {
  areHirelingsEnemies,
  controlsHireling,
  findHireling,
  hirelingBattleStrength,
  hirelingBuildingCountIn,
  hirelingBuildingsIn,
  hirelingHasPiecesIn,
  hirelingTokensIn,
  hirelingWarriorsIn,
  isBanditPath,
  isHirelingEnemyOf,
  isProtectedFromBattle,
  popularBandMoveLimit,
  rabbitScoutsDefenderBonus,
} from './hirelingPieces';
import { rngInt, rollBattleDice, rollControlDie } from './rng';
import {
  addLog,
  areClearingsConnectedByPath,
  areClearingsConnectedByRiver,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  countVagabondUndamagedSwords,
  damageVagabondItems,
  discardCard,
  drawCards,
  getClearingRuler,
  getClearingSuits,
  isGovernorBlocking,
  removeBuildingFromClearing,
  removeTokenFromClearing,
  removeWarriorsFromClearing,
  scoreVp,
  triggerOutrage,
} from './rules';
import type { Action, ActiveHireling, BaseSuit, FactionId, GameState, HirelingId, PendingPrompt, TurnPhase } from './types';

type UseHirelingAction = Extract<Action, { type: 'useHireling' }>;
type BattleHirelingAction = Extract<Action, { type: 'battleHireling' }>;

/** One side of a battle that involves a hireling. */
export type HirelingBattleSide = { faction: FactionId; hireling?: undefined } | { hireling: HirelingId; faction?: undefined };

const UPRISING_DIE: BaseSuit[] = ['fox', 'rabbit', 'mouse'];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function hirelingTiming(h: ActiveHireling): HirelingTiming {
  const d = HIRELING_DEFS[h.id];
  return h.demoted ? d.demotedTiming : d.promotedTiming;
}

function mustFind(state: GameState, id: HirelingId): ActiveHireling {
  const h = findHireling(state, id);
  if (!h) throw new Error('That hireling is not in this game.');
  return h;
}

function isBot(state: GameState, f: FactionId): boolean {
  return state.players[f]?.seatKind === 'bot';
}

function short(f: FactionId): string {
  return FACTIONS[f]?.shortName ?? f;
}

function pickRandom<T>(state: GameState, items: T[]): T | undefined {
  if (items.length === 0) return undefined;
  const [i, next] = rngInt(state.rngState, items.length);
  state.rngState = next;
  return items[i];
}

/** Unexhausted crafted items (reuses the core per-turn exhaustion counter). */
export function availableCraftedItems(state: GameState, f: FactionId): number {
  const p = state.players[f];
  if (!p) return 0;
  return Math.max(0, p.craftedItems.length - (p.craftedItemsExhausted ?? 0));
}

function exhaustCraftedItems(state: GameState, f: FactionId, n: number): void {
  const p = state.players[f]!;
  if (availableCraftedItems(state, f) < n) throw new Error(`Exhaust ${n} unexhausted crafted item(s) (H.2).`);
  p.craftedItemsExhausted = (p.craftedItemsExhausted ?? 0) + n;
}

/** Fresh hireling for the supply: the promoted side owns its pieces, the demoted side none. */
export function createActiveHireling(id: HirelingId, demoted: boolean): ActiveHireling {
  const d = HIRELING_DEFS[id];
  const pieces = demoted ? {} : d.pieces;
  return {
    id,
    name: demoted ? d.demotedName : d.promotedName,
    associatedFaction: d.associatedFaction,
    demoted,
    controller: null,
    controlMarkers: 0,
    warriorsInSupply: pieces.warriors ?? 0,
    pawnClearingId: null,
    buildings: [],
    buildingsInSupply: pieces.buildings ?? 0,
    tokens: [],
    tokensInSupply: pieces.tokens ?? 0,
    pathPieces: [],
  };
}

// ---------------------------------------------------------------------------
// Hireling pieces: place / remove / move
// ---------------------------------------------------------------------------

function placeHirelingWarriors(state: GameState, h: ActiveHireling, clearingId: number, count: number): number {
  const c = state.clearings[clearingId];
  const n = Math.min(count, h.warriorsInSupply ?? 0);
  if (!c || n <= 0) return 0;
  c.hirelingWarriors[h.id] = (c.hirelingWarriors[h.id] ?? 0) + n;
  h.warriorsInSupply = (h.warriorsInSupply ?? 0) - n;
  return n;
}

function removeHirelingWarriors(state: GameState, h: ActiveHireling, clearingId: number, count: number): number {
  const c = state.clearings[clearingId];
  const n = Math.min(count, hirelingWarriorsIn(state, h.id, clearingId));
  if (!c || n <= 0) return 0;
  c.hirelingWarriors[h.id] = (c.hirelingWarriors[h.id] ?? 0) - n;
  if (!c.hirelingWarriors[h.id]) delete c.hirelingWarriors[h.id];
  h.warriorsInSupply = (h.warriorsInSupply ?? 0) + n;
  return n;
}

function removeHirelingBuilding(h: ActiveHireling, clearingId: number): boolean {
  const i = (h.buildings ?? []).indexOf(clearingId);
  if (i < 0) return false;
  h.buildings!.splice(i, 1);
  h.buildingsInSupply = (h.buildingsInSupply ?? 0) + 1;
  return true;
}

function removeHirelingToken(h: ActiveHireling, clearingId: number): boolean {
  const i = (h.tokens ?? []).indexOf(clearingId);
  if (i < 0) return false;
  h.tokens!.splice(i, 1);
  h.tokensInSupply = (h.tokensInSupply ?? 0) + 1;
  return true;
}

/** Open building slots including hireling buildings (Vaults fill slots too). */
function openSlotsWithHirelings(state: GameState, clearingId: number): number {
  const c = state.clearings[clearingId]!;
  const extra = c.landmarks.includes('elderTreetop') || state.elderTreetopClearingId === c.id ? 1 : 0;
  const ruin = c.ruinItems.length > 0 ? 1 : 0;
  const scorched = c.tokens.some((t) => t.type === 'scorched_earth') ? c.slots + extra : 0;
  return Math.max(0, c.slots + extra - c.buildings.length - ruin - scorched - hirelingBuildingCountIn(state, clearingId));
}

/** Can the controller move this hireling's pieces from -> to? Paths only; no controller abilities (H.3.5). */
function assertHirelingCanMove(state: GameState, h: ActiveHireling, from: number, to: number, opts: { ignoreRule?: boolean; byRiver?: boolean } = {}): void {
  const controller = h.controller!;
  const fromC = state.clearings[from];
  const toC = state.clearings[to];
  if (!fromC || !toC || from === to) throw new Error('Choose two different clearings.');
  const linked = opts.byRiver ? areClearingsConnectedByRiver(state, from, to) : areClearingsConnectedByPath(state, from, to);
  if (!linked) throw new Error(`${h.name} must move to an adjacent clearing along a ${opts.byRiver ? 'river' : 'path'} (4.2, H.3.5).`);
  if (toC.tokens.some((t) => t.type === 'scorched_earth')) throw new Error('Cannot move into a clearing with Scorched Earth.');
  if (controller !== 'corvid' && fromC.tokens.some((t) => t.type === 'plot' && t.plotType === 'snare' && t.faceUp)) {
    throw new Error('A face-up snare stops enemy pieces moving out (13.7.2).');
  }
  if (opts.ignoreRule) return;
  // H.3.1: the controller treats hireling pieces as their own for rule, so ordinary move rule applies (4.2).
  if (getClearingRuler(state, from) !== controller && getClearingRuler(state, to) !== controller) {
    throw new Error('You must rule the origin or destination to move hireling warriors (4.2, H.3.1).');
  }
}

/** Move hireling warriors; Outrage (H.3.7), Highway Bandits and Popular Band apply. Returns warriors that arrived. */
function moveHirelingWarriors(state: GameState, h: ActiveHireling, from: number, to: number, count: number): number {
  const fromC = state.clearings[from]!;
  const toC = state.clearings[to]!;
  const avail = hirelingWarriorsIn(state, h.id, from);
  const band = state.hirelings.find((x) => x.id === 'popularBand' && !x.demoted);
  const limit = band && band.id !== h.id && areHirelingsEnemies(state, band, h) && hirelingWarriorsIn(state, 'popularBand', from) > 0 ? avail - 1 : avail;
  if (count <= 0 || count > avail) throw new Error(`Not enough ${h.name} warriors in clearing ${from}.`);
  if (count > limit) throw new Error('Popular Band: enemies moving out of its clearing must move 1 fewer warrior.');
  fromC.hirelingWarriors[h.id] = avail - count;
  if (!fromC.hirelingWarriors[h.id]) delete fromC.hirelingWarriors[h.id];
  toC.hirelingWarriors[h.id] = (toC.hirelingWarriors[h.id] ?? 0) + count;
  addLog(state, h.controller ?? state.factions[0]!, `${h.name} moved ${count} warrior(s) from clearing ${from} to ${to}.`);
  let arrived = count;
  if (h.id !== 'highwayBandits' && isBanditPath(state, null, from, to, h)) {
    removeHirelingWarriors(state, h, to, 1);
    arrived -= 1;
    addLog(state, h.controller ?? state.factions[0]!, `Highway Bandits: ${h.name} lost 1 warrior crossing their path.`);
  }
  if (arrived > 0 && h.controller && h.controller !== 'alliance' && toC.tokens.some((t) => t.type === 'sympathy')) {
    triggerOutrage(state, h.controller, to, 'moved into');
  }
  return arrived;
}

function moveHirelingPawn(state: GameState, h: ActiveHireling, to: number): void {
  const from = h.pawnClearingId;
  h.pawnClearingId = to;
  addLog(state, h.controller ?? state.factions[0]!, `${h.name} moved${from != null ? ` from clearing ${from}` : ''} to clearing ${to}.`);
}

/** Faction move granted by a hireling card (Bandit Gangs, Rat Smugglers): the faction's own move rules apply. */
function factionMoveByHireling(state: GameState, f: FactionId, from: number, to: number, count: number | undefined): void {
  if (f === 'vagabond' || f === 'vagabond2') throw new Error('The Vagabond has no warriors to move with this hireling.');
  const avail = state.clearings[from]?.warriors[f] ?? 0;
  const n = count ?? avail;
  if (n <= 0 || n > avail) throw new Error(`Not enough of your warriors in clearing ${from}.`);
  if (n > popularBandMoveLimit(state, f, from, avail)) throw new Error('Popular Band: move 1 fewer warrior out of its clearing.');
  if (!canMoveBetween(state, f, from, to)) throw new Error(`Cannot move from clearing ${from} to ${to} (check paths and Rule).`);
  moveWarriors(state, f, from, to, n);
}

// ---------------------------------------------------------------------------
// Setup (A.6.3)
// ---------------------------------------------------------------------------

/**
 * A.6.3: starting with the last player in turn order and going counterclockwise, each player
 * sets up one dealt hireling per its card (wrapping around when there are fewer players than
 * hirelings). Placement choices are made automatically (random where the card leaves a choice).
 */
export function setupHirelings(state: GameState): void {
  const n = state.factions.length;
  if (n === 0) return;
  state.hirelings.forEach((h, i) => {
    const setter = state.factions[(((n - 1 - i) % n) + n) % n]!;
    setupOneHireling(state, h, setter);
  });
}

function setupOneHireling(state: GameState, h: ActiveHireling, setter: FactionId): void {
  if (h.demoted) return;
  const all = Object.values(state.clearings).filter((c) => c.id !== 0);
  const corners = all.filter((c) => c.isCorner);
  let placed = '';
  switch (h.id) {
    case 'forestPatrol':
      for (const c of corners) placeHirelingWarriors(state, h, c.id, 1);
      placed = `1 warrior in each corner (${corners.map((c) => c.id).join(', ')})`;
      break;
    case 'lastDynasty': {
      const c = pickRandom(state, corners) ?? all[0]!;
      placeHirelingWarriors(state, h, c.id, 2);
      placed = `2 warriors in clearing ${c.id}`;
      break;
    }
    case 'flameBearers': {
      const edge = all.filter((c) => c.isEdge && !c.isCorner);
      const c = pickRandom(state, edge.length ? edge : all)!;
      placeHirelingWarriors(state, h, c.id, 2);
      placed = `2 warriors in clearing ${c.id}`;
      break;
    }
    case 'theExile':
    case 'riverfolkFlotilla':
    case 'furiousProtector': {
      const pool =
        h.id === 'theExile' ? all.filter((c) => c.hasRuinSlot) : h.id === 'riverfolkFlotilla' ? all.filter((c) => c.isRiver) : all;
      const c = pickRandom(state, pool.length ? pool : all)!;
      h.pawnClearingId = c.id;
      placed = `the pawn in clearing ${c.id}`;
      break;
    }
    default:
      return;
  }
  addLog(state, setter, `${short(setter)} set up hireling ${h.name}: ${placed}.`);
}

// ---------------------------------------------------------------------------
// Gaining and losing hirelings (H.1)
// ---------------------------------------------------------------------------

// H.1.1 marker claiming happens in rules.scoreVp (score marker entering 4 / 8 / 12).

/** H.1.2: count only gold pips if you have (or share) the most VP among players still scoring; all pips otherwise. */
export function rollForControl(state: GameState, h: ActiveHireling): void {
  const f = h.controller;
  if (!f) return;
  const scoring = state.factions.filter((x) => !state.players[x]?.activatedDominance && !state.players[x]?.coalitionWith);
  const maxVp = Math.max(0, ...scoring.map((x) => state.players[x]!.vp));
  const goldOnly = scoring.includes(f) && state.players[f]!.vp >= maxVp;
  const roll = rollControlDie(state.rngState);
  state.rngState = roll.rngState;
  h.controlMarkers = goldOnly ? roll.goldPips : roll.totalPips;
  addLog(
    state,
    f,
    `${short(f)} rolled for control of ${h.name}: ${roll.goldPips} gold / ${roll.totalPips} total pips → ${h.controlMarkers} control marker(s)${goldOnly ? ' (most VP: gold only)' : ''}.`,
  );
}

function takeControl(state: GameState, h: ActiveHireling, faction: FactionId, how: string): void {
  h.controller = faction;
  h.gainedThisTurn = true;
  h.stepsRemaining = 0;
  addLog(state, faction, `${short(faction)} gained ${h.name} ${how}.`);
  rollForControl(state, h);
  runWhenHired(state, h);
}

function giveHireling(state: GameState, h: ActiveHireling, to: FactionId): void {
  const from = h.controller;
  if (!state.players[to] || to === from) throw new Error('Give the hireling to another player (H.1.3).');
  takeControl(state, h, to, from ? `from ${short(from)}` : 'from the supply');
}

/** AI / bot preference when choosing a hireling from the supply: promoted (pieces) first. */
function supplyPreference(state: GameState): ActiveHireling[] {
  return state.hirelings
    .filter((h) => h.controller === null)
    .sort((a, b) => Number(a.demoted) - Number(b.demoted));
}

/** AI / bot choice of who receives an expired hireling: the other player with the fewest VP. */
function giveTargetPreference(state: GameState, from: FactionId): FactionId[] {
  return state.factions.filter((f) => f !== from).sort((a, b) => state.players[a]!.vp - state.players[b]!.vp);
}

/**
 * End-of-turn hireling steps for `faction` (H.1.1 gain from supply, H.1.3 control-marker removal and
 * hand-over). Returns true when finished, false when paused on a prompt (handlePromptAnswer resumes).
 */
export function runHirelingEndOfTurn(state: GameState, faction: FactionId): boolean {
  if (state.hirelings.length === 0) return true;
  if (!state.hirelingEndOfTurn || state.hirelingEndOfTurn.faction !== faction) {
    state.hirelingEndOfTurn = { faction, stage: 'gain' };
  }
  const eot = state.hirelingEndOfTurn;
  for (let guard = 0; guard < 50; guard++) {
    if (state.phase === 'gameOver') {
      delete state.hirelingEndOfTurn;
      return false;
    }
    if (hirelingPromptPending(state)) return false;

    if (eot.stage === 'gain') {
      const pending = state.hirelingGainsPending?.[faction] ?? 0;
      if (pending > 0) {
        state.hirelingGainsPending![faction] = pending - 1;
        const supply = supplyPreference(state);
        if (supply.length === 0) continue;
        if (supply.length === 1 || isBot(state, faction)) {
          takeControl(state, supply[0]!, faction, 'from the supply (H.1.1)');
          continue;
        }
        state.pendingPrompts.push({
          id: `hireling_gain_${faction}_${state.log.length}`,
          kind: 'chooseHirelingFromSupply',
          faction,
          promptText: 'End of turn (H.1.1): take a hireling card from the supply.',
          options: supply.map((h) => ({ key: h.id, label: `${h.name} (${h.demoted ? 'Demoted' : 'Promoted'}): ${h.demoted ? HIRELING_DEFS[h.id].demotedText : HIRELING_DEFS[h.id].promotedText}` })),
          defaultChoice: supply[0]!.id,
        });
        return false;
      }
      // H.1.3: remove one control marker from each hireling gained on previous turns.
      for (const h of state.hirelings) {
        if (h.controller === faction && !h.gainedThisTurn && h.controlMarkers > 0) {
          h.controlMarkers -= 1;
          addLog(state, faction, `${h.name} lost a control marker (${h.controlMarkers} left).`);
        }
      }
      eot.stage = 'give';
      continue;
    }

    // stage 'give': hand over each controlled hireling with no control markers (H.1.3).
    const expired = state.hirelings.find((h) => h.controller === faction && h.controlMarkers <= 0);
    if (expired) {
      const targets = giveTargetPreference(state, faction);
      if (targets.length === 0) {
        expired.controller = null;
        continue;
      }
      if (targets.length === 1 || isBot(state, faction)) {
        giveHireling(state, expired, targets[0]!);
        continue;
      }
      state.pendingPrompts.push({
        id: `hireling_give_${faction}_${state.log.length}`,
        kind: 'giveExpiredHireling',
        faction,
        promptText: `${expired.name} has no control markers left: give it to another player (H.1.3). They roll for control.`,
        options: targets.map((f) => ({ key: f, label: `Give to ${FACTIONS[f].name} (${state.players[f]!.vp} VP)` })),
        defaultChoice: targets[0]!,
        data: { hirelingId: expired.id },
      });
      return false;
    }
    for (const h of state.hirelings) h.gainedThisTurn = false;
    delete state.hirelingEndOfTurn;
    return true;
  }
  throw new Error('Hireling end-of-turn processing did not terminate.');
}

const HIRELING_PROMPTS = new Set<string>(['chooseHirelingFromSupply', 'giveExpiredHireling', 'hirelingChoice', 'hirelingAmbush']);

/** End-of-turn steps wait only for hireling prompts (other queued prompts do not block them). */
function hirelingPromptPending(state: GameState): boolean {
  return state.pendingPrompts.some((p) => HIRELING_PROMPTS.has(p.kind));
}

function resumeHirelingEndOfTurn(state: GameState): void {
  const eot = state.hirelingEndOfTurn;
  if (!eot || hirelingPromptPending(state) || state.phase === 'gameOver') return;
  if (runHirelingEndOfTurn(state, eot.faction)) completePlayerTurn(state);
}

// ---------------------------------------------------------------------------
// When-hired actions (H.2.1) and Spring Uprising
// ---------------------------------------------------------------------------

function runWhenHired(state: GameState, h: ActiveHireling): void {
  if (h.id === 'springUprising' && !h.demoted) {
    const onMap = Object.values(state.clearings).some((c) => (c.hirelingWarriors.springUprising ?? 0) > 0);
    if (!onMap && (h.warriorsInSupply ?? 0) > 0) uprisingRoll(state, h, false);
  }
}

/** Roll the uprising die and place an Uprising warrior in a matching clearing (controller chooses). */
function uprisingRoll(state: GameState, h: ActiveHireling, thenRemove: boolean): void {
  const f = h.controller!;
  const [i, next] = rngInt(state.rngState, UPRISING_DIE.length);
  state.rngState = next;
  const suit = UPRISING_DIE[i]!;
  const options = Object.values(state.clearings)
    .filter((c) => c.id !== 0 && getClearingSuits(state, c.id).includes(suit) && canPlaceInClearing(state, f, c.id))
    .map((c) => c.id);
  addLog(state, f, `${h.name}: rolled ${suit} on the uprising die.`);
  if (options.length === 0) {
    addLog(state, f, `${h.name}: no ${suit} clearing can take an Uprising warrior.`);
    return;
  }
  // Prefer clearings with the most removable enemy pieces.
  const ranked = [...options].sort((a, b) => enemyPieceOptions(state, h, b, true).length - enemyPieceOptions(state, h, a, true).length);
  if (options.length === 1 || isBot(state, f)) {
    uprisingPlace(state, h, ranked[0]!, thenRemove);
    return;
  }
  state.pendingPrompts.push({
    id: `uprising_place_${state.log.length}`,
    kind: 'hirelingChoice',
    faction: f,
    promptText: `${h.name}: place an Uprising warrior in a ${suit} clearing.`,
    options: ranked.map((cid) => ({ key: String(cid), label: `Clearing ${cid}` })),
    defaultChoice: String(ranked[0]),
    data: { step: 'uprisingPlace', hirelingId: h.id, thenRemove },
  });
}

function uprisingPlace(state: GameState, h: ActiveHireling, cid: number, thenRemove: boolean): void {
  if (placeHirelingWarriors(state, h, cid, 1) > 0) {
    addLog(state, h.controller!, `${h.name} placed an Uprising warrior in clearing ${cid}.`);
  }
  if (thenRemove) offerRemoval(state, h, cid, 'any', 'uprisingRemove');
}

// ---------------------------------------------------------------------------
// Removing enemy pieces with a hireling (no VP: H.3.6; Outrage still: H.3.7)
// ---------------------------------------------------------------------------

/** Option keys: w:<faction> | b:<faction>:<buildingId> | t:<faction>:<tokenId> | hw:/hb:/ht:<hirelingId>. */
function enemyPieceOptions(state: GameState, h: ActiveHireling, cid: number, includeWarriors: boolean, includeBT = true): { key: string; label: string }[] {
  const c = state.clearings[cid];
  const f = h.controller;
  if (!c || !f) return [];
  if (isGovernorBlocking(state, f, cid)) return [];
  const out: { key: string; label: string }[] = [];
  for (const e of state.factions) {
    if (!isHirelingEnemyOf(state, h, e)) continue;
    if (includeBT) {
      for (const b of c.buildings) if (b.owner === e) out.push({ key: `b:${e}:${b.id}`, label: `${short(e)} ${b.type}` });
      for (const t of c.tokens) if (t.owner === e) out.push({ key: `t:${e}:${t.id}`, label: `${short(e)} ${t.type}` });
    }
    if (includeWarriors && (c.warriors[e] ?? 0) > 0) out.push({ key: `w:${e}`, label: `${short(e)} warrior` });
  }
  for (const o of state.hirelings) {
    if (o.id === h.id || !areHirelingsEnemies(state, h, o)) continue;
    if (includeBT && hirelingBuildingsIn(o, cid) > 0) out.push({ key: `hb:${o.id}`, label: `${o.name} ${HIRELING_DEFS[o.id].pieces.buildingName ?? 'building'}` });
    if (includeBT && hirelingTokensIn(o, cid) > 0) out.push({ key: `ht:${o.id}`, label: `${o.name} ${HIRELING_DEFS[o.id].pieces.tokenName ?? 'token'}` });
    if (includeWarriors && hirelingWarriorsIn(state, o.id, cid) > 0) out.push({ key: `hw:${o.id}`, label: `${o.name} warrior` });
  }
  return out;
}

function removeByHireling(state: GameState, h: ActiveHireling, cid: number, key: string): void {
  const c = state.clearings[cid]!;
  const [kind, a, b] = key.split(':');
  const actor = h.controller ?? state.factions[0]!;
  if (kind === 'w') {
    removeWarriorsFromClearing(state, cid, a as FactionId, 1, null);
  } else if (kind === 'b') {
    removeBuildingFromClearing(state, cid, c.buildings.findIndex((x) => x.id === b), null, false);
  } else if (kind === 't') {
    const idx = c.tokens.findIndex((x) => x.id === b);
    const type = c.tokens[idx]?.type;
    removeTokenFromClearing(state, cid, idx, null);
    if (type === 'sympathy' && h.controller && h.controller !== 'alliance') triggerOutrage(state, h.controller, cid, 'removed sympathy in');
  } else {
    const o = mustFind(state, a as HirelingId);
    if (kind === 'hw') removeHirelingWarriors(state, o, cid, 1);
    else if (kind === 'hb') removeHirelingBuilding(o, cid);
    else if (kind === 'ht') removeHirelingToken(o, cid);
  }
  addLog(state, actor, `${h.name} removed ${key.startsWith('h') ? 'a hireling piece' : `a ${short(a as FactionId)} piece`} in clearing ${cid} (no VP, H.3.6).`);
}

/** Remove 1 enemy piece in `cid` (controller chooses; prompt when there is a real choice). */
function offerRemoval(state: GameState, h: ActiveHireling, cid: number, kinds: 'any' | 'buildingOrToken' | 'warrior', step: string, preferredKey?: string): void {
  const opts = enemyPieceOptions(state, h, cid, kinds !== 'buildingOrToken', kinds !== 'warrior');
  if (opts.length === 0) return;
  if (preferredKey) {
    if (!opts.some((o) => o.key === preferredKey)) throw new Error('That enemy piece cannot be removed there.');
    removeByHireling(state, h, cid, preferredKey);
    return;
  }
  if (opts.length === 1 || isBot(state, h.controller!)) {
    removeByHireling(state, h, cid, opts[0]!.key);
    return;
  }
  state.pendingPrompts.push({
    id: `hireling_remove_${state.log.length}`,
    kind: 'hirelingChoice',
    faction: h.controller!,
    clearingId: cid,
    promptText: `${h.name}: remove 1 enemy piece in clearing ${cid}.`,
    options: opts,
    defaultChoice: opts[0]!.key,
    data: { step, hirelingId: h.id, clearingId: cid },
  });
}

/** Key for an explicit removal target given in a useHireling action (targetFaction/targetHireling + pieceKind). */
function removalKeyFromAction(state: GameState, h: ActiveHireling, cid: number, action: UseHirelingAction, kinds: 'any' | 'buildingOrToken' | 'warrior'): string | undefined {
  if (!action.targetFaction && !action.targetHireling) return undefined;
  const opts = enemyPieceOptions(state, h, cid, kinds !== 'buildingOrToken', kinds !== 'warrior');
  const pk = action.pieceKind ?? (kinds === 'warrior' ? 'warrior' : undefined);
  const kindsWanted = pk === 'warrior' ? ['w'] : pk === 'building' ? ['b'] : pk === 'token' ? ['t'] : ['b', 't'];
  const owner = action.targetHireling ?? action.targetFaction;
  const hit = opts.find((o) => {
    const [k, who] = o.key.split(':');
    const base = action.targetHireling ? k!.slice(1) : k!;
    return who === owner && Boolean(action.targetHireling) === k!.startsWith('h') && kindsWanted.includes(base);
  });
  if (!hit) throw new Error('No such enemy piece there for this hireling to remove.');
  return hit.key;
}

/**
 * Remove every enemy hireling piece (warriors, buildings, tokens; never pawns) in a clearing for
 * "remove all enemy pieces" effects (Favor cards, Revolt, Bomb, Scorched Earth...). The actor
 * scores 1 VP per hireling building/token (H.3.6). Called by rules.removeAllEnemyPiecesInClearing.
 */
export function removeEnemyHirelingPiecesInClearing(state: GameState, clearingId: number, actorFaction: FactionId): void {
  for (const h of state.hirelings) {
    if (!isHirelingEnemyOf(state, h, actorFaction)) continue;
    let bt = 0;
    removeHirelingWarriors(state, h, clearingId, hirelingWarriorsIn(state, h.id, clearingId));
    while (removeHirelingBuilding(h, clearingId)) bt += 1;
    while (removeHirelingToken(h, clearingId)) bt += 1;
    if (bt > 0) scoreVp(state, actorFaction, bt, `removed ${h.name} piece(s)`);
  }
}

// ---------------------------------------------------------------------------
// Battles involving hirelings (4.3 applied to hireling sides)
// ---------------------------------------------------------------------------

function sideLabel(state: GameState, s: HirelingBattleSide): string {
  return s.hireling ? mustFind(state, s.hireling).name : FACTIONS[s.faction!].shortName;
}

function sideStrength(state: GameState, s: HirelingBattleSide, cid: number): number {
  if (s.hireling) return hirelingBattleStrength(state, mustFind(state, s.hireling), cid);
  const f = s.faction!;
  if (f === 'vagabond' || f === 'vagabond2') {
    const vb = state.players[f]!;
    return vb.vagabondClearingOrForest === String(cid) ? countVagabondUndamagedSwords(vb) : 0;
  }
  return countFactionWarriorsInClearing(state.clearings[cid]!, f);
}

function sideHasPieces(state: GameState, s: HirelingBattleSide, cid: number): boolean {
  if (s.hireling) return hirelingHasPiecesIn(state, mustFind(state, s.hireling), cid);
  return countFactionPiecesInClearing(state, cid, s.faction!) > 0;
}

/** Faction "ignore the first hit" abilities that also apply against hirelings. */
function factionIgnoresFirstHit(state: GameState, f: FactionId, cid: number, defending: boolean): boolean {
  const c = state.clearings[cid]!;
  const p = state.players[f]!;
  if (defending && controlsHireling(state, f, 'furiousProtector', 'demoted')) return true; // Stoic Protector
  if (controlsHireling(state, f, 'vaultKeepers', 'demoted') && c.buildings.some((b) => b.owner === f)) return true; // Badger Bodyguards
  if (f === 'keepers' && (c.warriors.keepers ?? 0) > 0 && c.tokens.some((t) => t.type === 'relic')) return true; // 15.2.4
  if (f === 'hundreds' && p.mood === 'stubborn' && c.warlord) return true; // 14.7.7
  return false;
}

/** Validate a hireling attacking `target` in `cid` (H.3.2, Furious Protector). */
function hirelingTargetSide(state: GameState, h: ActiveHireling, cid: number, action: { targetFaction?: FactionId; targetHireling?: HirelingId }): HirelingBattleSide {
  if (hirelingBattleStrength(state, h, cid) <= 0) throw new Error(`${h.name} needs warriors in clearing ${cid} to battle (4.3).`);
  if (action.targetHireling) {
    const o = mustFind(state, action.targetHireling);
    if (!areHirelingsEnemies(state, h, o)) throw new Error(`${o.name} is not an enemy of ${h.name} (H.3.2).`);
    if (!hirelingHasPiecesIn(state, o, cid)) throw new Error(`${o.name} has no pieces in clearing ${cid}.`);
    return { hireling: o.id };
  }
  const t = action.targetFaction!;
  if (!state.players[t] || !isHirelingEnemyOf(state, h, t)) throw new Error(`${h.name} can only battle enemies of its controller (H.3.2).`);
  if (!sideHasPieces(state, { faction: t }, cid)) throw new Error(`${short(t)} has no pieces in clearing ${cid}.`);
  if (isProtectedFromBattle(state, t, cid, null, h)) throw new Error("The Furious Protector prevents battling that player's pieces here.");
  return { faction: t };
}

/** Begin a battle where at least one side is a hireling. May pause for the defender's ambush prompt. */
export function startHirelingBattle(state: GameState, clearingId: number, attacker: HirelingBattleSide, defender: HirelingBattleSide): void {
  addLog(state, attacker.faction ?? mustFind(state, attacker.hireling!).controller ?? state.factions[0]!, `${sideLabel(state, attacker)} battles ${sideLabel(state, defender)} in clearing ${clearingId}.`);
  // 4.3.1 Ambush: only a player defending against a hireling may ambush (a hireling's controller cannot: H.3.5).
  if (attacker.hireling && defender.faction) {
    const defP = state.players[defender.faction]!;
    const ambushes =
      defP.seatKind === 'bot'
        ? []
        : defP.hand.filter((cid) => {
            const d = ALL_CARDS[cid];
            return d?.kind === 'ambush' && (d.suit === 'bird' || getClearingSuits(state, clearingId).includes(d.suit as BaseSuit));
          });
    if (ambushes.length > 0 && defP.seatKind === 'human') {
      state.pendingPrompts.push({
        id: `hireling_ambush_${clearingId}_${state.log.length}`,
        kind: 'hirelingAmbush',
        faction: defender.faction,
        clearingId,
        promptText: `${sideLabel(state, attacker)} is battling you in clearing ${clearingId}! Play an ambush card to deal 2 hits first?`,
        options: [...ambushes.map((cid) => ({ key: cid, label: `Play ${ALL_CARDS[cid]!.name}` })), { key: 'decline', label: 'Do not ambush' }],
        data: { clearingId, attackerHireling: attacker.hireling, defenderFaction: defender.faction },
      });
      return;
    }
    if (ambushes.length > 0) {
      if (!applyHirelingAmbush(state, clearingId, attacker.hireling, defender.faction, ambushes[0]!)) return;
    }
  }
  rollHirelingBattle(state, clearingId, attacker, defender);
}

/** Returns false if the ambush removed all attacking warriors (battle ends: 4.3.1.II). */
function applyHirelingAmbush(state: GameState, cid: number, attackerId: HirelingId, defender: FactionId, cardId: string): boolean {
  const p = state.players[defender]!;
  const idx = p.hand.indexOf(cardId);
  if (idx < 0) throw new Error('Ambush card not in hand.');
  p.hand.splice(idx, 1);
  discardCard(state, cardId);
  const h = mustFind(state, attackerId);
  const removed = removeHirelingWarriors(state, h, cid, 2);
  addLog(state, defender, `${short(defender)} ambushed ${h.name} with ${ALL_CARDS[cardId]?.name ?? cardId}: removed ${removed} warrior(s).`);
  if (hirelingBattleStrength(state, h, cid) <= 0) {
    addLog(state, defender, `${h.name} has no attacking warriors left; the battle ends.`);
    return false;
  }
  return true;
}

function rollHirelingBattle(state: GameState, cid: number, attacker: HirelingBattleSide, defender: HirelingBattleSide): void {
  const c = state.clearings[cid]!;
  const { high, low, rngState } = rollBattleDice(state.rngState);
  state.rngState = rngState;
  // 8.2.2 Guerrilla War
  const guerrilla = defender.faction === 'alliance' && state.players.alliance?.seatKind !== 'bot';
  const attRoll = guerrilla ? low : high;
  const defRoll = guerrilla ? high : low;
  const attCap = sideStrength(state, attacker, cid);
  const defCap = sideStrength(state, defender, cid);
  let toDef = Math.min(attRoll, attCap);
  let toAtt = Math.min(defRoll, defCap);
  if (defCap === 0) toDef += 1; // 4.3.5.II Defenseless
  // Battling factions keep their own abilities (only hirelings lose their controller's: H.3.5).
  if (attacker.faction === 'eyrie' && state.players.eyrie?.eyrieLeader === 'commander') toDef += 1;
  if (defender.faction === 'corvid' && c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp)) toAtt += 1;
  if (defender.faction) toAtt += rabbitScoutsDefenderBonus(state, defender.faction, high, low);
  if (defender.faction && factionIgnoresFirstHit(state, defender.faction, cid, true)) toDef = Math.max(0, toDef - 1);
  if (attacker.faction && factionIgnoresFirstHit(state, attacker.faction, cid, false)) toAtt = Math.max(0, toAtt - 1);
  addLog(
    state,
    attacker.faction ?? mustFind(state, attacker.hireling!).controller ?? state.factions[0]!,
    `Battle in clearing ${cid} (${sideLabel(state, attacker)} vs ${sideLabel(state, defender)}): rolled ${high}-${low} → attacker deals ${toDef} hit(s), defender deals ${toAtt} hit(s).`,
  );
  dealHits(state, cid, defender, toDef, attacker, true);
  dealHits(state, cid, attacker, toAtt, defender, false);
}

/** 4.3.6 hits to one side: warriors first, then tokens, then buildings (keep last). */
function dealHits(state: GameState, cid: number, target: HirelingBattleSide, hits: number, dealer: HirelingBattleSide, isDefender: boolean): void {
  if (hits <= 0) return;
  const c = state.clearings[cid]!;
  let remaining = hits;
  if (target.hireling) {
    const h = mustFind(state, target.hireling);
    remaining -= removeHirelingWarriors(state, h, cid, remaining);
    let bt = 0;
    while (remaining > 0 && removeHirelingToken(h, cid)) {
      remaining -= 1;
      bt += 1;
    }
    while (remaining > 0 && removeHirelingBuilding(h, cid)) {
      remaining -= 1;
      bt += 1;
    }
    // H.3.6: players (not hirelings) score for hireling buildings and tokens they remove.
    if (bt > 0 && dealer.faction) scoreVp(state, dealer.faction, bt, `removed ${h.name} piece(s)`);
    return;
  }
  const f = target.faction!;
  if (f === 'vagabond' || f === 'vagabond2') {
    damageVagabondItems(state, f, remaining);
    return;
  }
  const remover = dealer.faction ?? null; // H.3.6: a hireling's controller scores nothing
  const outrageActor = dealer.hireling ? mustFind(state, dealer.hireling).controller : null;
  const removed = removeWarriorsFromClearing(state, cid, f, remaining, remover, { inBattle: true, isDefendingInBattle: isDefender });
  remaining -= removed;
  if (removed > 0) offerFelinePhysicians(state, f, cid, removed);
  while (remaining > 0) {
    const tokIdx = c.tokens.findIndex((t) => t.owner === f && t.type !== 'keep');
    if (tokIdx >= 0) {
      const type = c.tokens[tokIdx]!.type;
      removeTokenFromClearing(state, cid, tokIdx, remover, { inBattle: true });
      if (type === 'sympathy' && outrageActor && outrageActor !== 'alliance') triggerOutrage(state, outrageActor, cid, 'removed sympathy in');
      remaining -= 1;
      continue;
    }
    const bIdx = c.buildings.findIndex((b) => b.owner === f);
    if (bIdx >= 0) {
      removeBuildingFromClearing(state, cid, bIdx, remover, true);
      remaining -= 1;
      continue;
    }
    const keepIdx = c.tokens.findIndex((t) => t.owner === f && t.type === 'keep');
    if (keepIdx >= 0) {
      removeTokenFromClearing(state, cid, keepIdx, remover, { inBattle: true });
      remaining -= 1;
      continue;
    }
    break;
  }
}

/** `battleHireling` action: a player battles an enemy hireling's pieces with their own faction. */
export function applyBattleHireling(state: GameState, action: BattleHirelingAction): void {
  const f = action.faction;
  const p = state.players[f]!;
  const h = mustFind(state, action.hirelingId);
  const cid = action.clearingId;
  if (state.activeBattle) throw new Error('Finish the current battle first.');
  if (!state.clearings[cid]) throw new Error('Invalid clearing.');
  if (!isHirelingEnemyOf(state, h, f)) throw new Error(`${h.name} is not your enemy (H.3.2).`);
  if (!hirelingHasPiecesIn(state, h, cid)) throw new Error(`${h.name} has no pieces in clearing ${cid}.`);
  if (sideStrength(state, { faction: f }, cid) <= 0) throw new Error('You need warriors (or an undamaged sword) in that clearing to battle (4.3).');
  const mod = factionModuleFor(f);
  if (!mod?.payForBattle) throw new Error(`${FACTIONS[f].name} cannot take a generic Battle; use the faction's own battle actions.`);
  mod.payForBattle(state, p, { type: 'battle', faction: f, clearingId: cid, defender: h.controller ?? f });
  startHirelingBattle(state, cid, { faction: f }, { hireling: h.id });
}

// ---------------------------------------------------------------------------
// Controller abilities that other areas call
// ---------------------------------------------------------------------------

// Mole Artisans (demoted Sunward Expedition) is applied in rules.triggerItemCraftedEffects.

/**
 * Feline Physicians (demoted Forest Patrol): after `count` of the controller's warriors are
 * removed in battle in `clearingId`, they may spend a matching card to place them in a clearing they rule.
 */
export function offerFelinePhysicians(state: GameState, faction: FactionId, clearingId: number, count: number): void {
  if (count <= 0 || !controlsHireling(state, faction, 'forestPatrol', 'demoted')) return;
  const p = state.players[faction]!;
  if (p.seatKind === 'bot') return;
  const cards = p.hand.filter((cid) => cardMatchesClearing(state, ALL_CARDS[cid]?.suit ?? 'fox', clearingId, true));
  const ruled = Object.values(state.clearings).filter((c) => getClearingRuler(state, c.id) === faction && canPlaceInClearing(state, faction, c.id));
  if (cards.length === 0 || ruled.length === 0) return;
  const sorted = [...cards].sort((a, b) => Number(ALL_CARDS[a]?.suit === 'bird') - Number(ALL_CARDS[b]?.suit === 'bird'));
  state.pendingPrompts.push({
    id: `physicians_${clearingId}_${state.log.length}`,
    kind: 'hirelingChoice',
    faction,
    clearingId,
    count,
    promptText: `Feline Physicians: spend a card matching clearing ${clearingId} to place ${count} removed warrior(s) in a clearing you rule?`,
    options: [...sorted.map((cid) => ({ key: cid, label: `Spend ${ALL_CARDS[cid]!.name}` })), { key: 'decline', label: 'Decline' }],
    defaultChoice: count >= 2 && ALL_CARDS[sorted[0]!]?.suit !== 'bird' ? sorted[0] : 'decline',
    data: { step: 'physiciansCard', clearingId, count },
  });
}

/** Highway Bandits toll: call after `faction` moved `moved` warriors from -> to. Returns warriors lost. */
export function applyBanditToll(state: GameState, faction: FactionId, from: number, to: number, moved: number): number {
  if (moved <= 0 || !isBanditPath(state, faction, from, to)) return 0;
  const lost = removeWarriorsFromClearing(state, to, faction, 1, null);
  if (lost > 0) addLog(state, faction, `Highway Bandits: ${short(faction)} lost 1 warrior crossing the path ${from}-${to}.`);
  return lost;
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

/** Handles chooseHirelingFromSupply, giveExpiredHireling, hirelingChoice and hirelingAmbush (called by engine.handlePromptAnswer). */
export function answerHirelingPrompt(state: GameState, prompt: PendingPrompt, choice: string): void {
  const data = prompt.data ?? {};
  switch (prompt.kind) {
    case 'chooseHirelingFromSupply': {
      const h = state.hirelings.find((x) => x.id === choice && x.controller === null);
      if (!h) throw new Error('That hireling is not in the supply.');
      takeControl(state, h, prompt.faction, 'from the supply (H.1.1)');
      break;
    }
    case 'giveExpiredHireling': {
      const h = mustFind(state, data.hirelingId as HirelingId);
      giveHireling(state, h, choice as FactionId);
      break;
    }
    case 'hirelingAmbush': {
      const cid = data.clearingId as number;
      const attacker = data.attackerHireling as HirelingId;
      const defender = data.defenderFaction as FactionId;
      if (choice === 'decline' || applyHirelingAmbush(state, cid, attacker, defender, choice)) {
        rollHirelingBattle(state, cid, { hireling: attacker }, { faction: defender });
      }
      break;
    }
    case 'hirelingChoice': {
      const step = data.step as string;
      if (step === 'uprisingPlace') {
        uprisingPlace(state, mustFind(state, data.hirelingId as HirelingId), Number(choice), Boolean(data.thenRemove));
      } else if (step === 'uprisingRemove' || step === 'bearersRemove') {
        removeByHireling(state, mustFind(state, data.hirelingId as HirelingId), data.clearingId as number, choice);
      } else if (step === 'physiciansCard') {
        if (choice !== 'decline') {
          const f = prompt.faction;
          const p = state.players[f]!;
          const ruled = Object.values(state.clearings)
            .filter((c) => getClearingRuler(state, c.id) === f && canPlaceInClearing(state, f, c.id))
            .sort((a, b) => (b.warriors[f] ?? 0) - (a.warriors[f] ?? 0));
          p.hand.splice(p.hand.indexOf(choice), 1);
          discardCard(state, choice);
          const n = Math.min(prompt.count ?? 1, p.warriorsInSupply);
          if (ruled.length === 1) {
            physiciansPlace(state, f, ruled[0]!.id, n);
          } else if (ruled.length > 1 && n > 0) {
            state.pendingPrompts.unshift({
              id: `physicians_place_${state.log.length}`,
              kind: 'hirelingChoice',
              faction: f,
              promptText: `Feline Physicians: place ${n} warrior(s) in a clearing you rule.`,
              options: ruled.map((c) => ({ key: String(c.id), label: `Clearing ${c.id}` })),
              defaultChoice: String(ruled[0]!.id),
              data: { step: 'physiciansPlace', count: n },
            });
          }
        }
      } else if (step === 'physiciansPlace') {
        physiciansPlace(state, prompt.faction, Number(choice), data.count as number);
      } else {
        throw new Error(`Unknown hireling prompt step "${step}".`);
      }
      break;
    }
    default:
      throw new Error(`Not a hireling prompt: ${prompt.kind}`);
  }
  resumeHirelingEndOfTurn(state);
}

function physiciansPlace(state: GameState, f: FactionId, cid: number, count: number): void {
  const p = state.players[f]!;
  const n = Math.min(count, p.warriorsInSupply);
  if (n <= 0) return;
  const c = state.clearings[cid]!;
  c.warriors[f] = (c.warriors[f] ?? 0) + n;
  p.warriorsInSupply -= n;
  addLog(state, f, `Feline Physicians: placed ${n} warrior(s) in clearing ${cid}.`);
}

// ---------------------------------------------------------------------------
// Hireling actions (H.2.3 start of Birdsong, H.2.4 once per Daylight)
// ---------------------------------------------------------------------------

/**
 * H.2.3 "At the start of Birdsong" (1.4.1): nothing else may have been done this Birdsong except
 * other start-of-phase effects (including other hirelings' start-of-Birdsong actions).
 */
function atStartOfBirdsong(state: GameState): boolean {
  if (state.turnPhase !== 'birdsong') return false;
  const others = (state.phaseActions ?? []).filter((e) => e !== 'useHireling');
  return isPhaseStartWindow({ ...state, phaseActions: others });
}

/** Can the controller take this hireling's action right now? (UI / AI / phase windows) */
export function hirelingActionReady(state: GameState, h: ActiveHireling): boolean {
  if (!h.controller || state.factions[state.activePlayerIndex] !== h.controller) return false;
  const timing = hirelingTiming(h);
  if (timing === 'birdsong') return atStartOfBirdsong(state) && !h.usedBirdsongThisTurn;
  if (timing === 'daylight') {
    if (state.turnPhase !== 'daylight') return false;
    return !h.usedDaylightThisTurn || (h.id === 'theExile' && !h.demoted && (h.stepsRemaining ?? 0) > 0);
  }
  return false;
}

/** For core phase windows (hasOptionalWindowActions): an unused hireling action in this phase. */
export function hirelingHasOptionalWindow(state: GameState, faction: FactionId, phase: TurnPhase): boolean {
  if (state.turnPhase !== phase) return false;
  return state.hirelings.some((h) => h.controller === faction && hirelingActionReady(state, h));
}

/** `useHireling` action dispatcher (engine.applyAction). */
export function applyUseHireling(state: GameState, action: UseHirelingAction): void {
  const h = mustFind(state, action.hirelingId);
  const f = action.faction;
  if (h.controller !== f) throw new Error(`You do not control ${h.name} (H.2).`);
  if (state.activeBattle) throw new Error('Finish the current battle first.');
  const timing = hirelingTiming(h);
  if (timing === 'ability') throw new Error(`${h.name} has an ability, not an action (H.2.2).`);
  if (timing === 'birdsong') {
    if (!atStartOfBirdsong(state)) throw new Error(`${h.name} acts at the start of Birdsong, before other Birdsong actions (H.2.3, 1.4.1).`);
    if (h.usedBirdsongThisTurn) throw new Error(`${h.name} already acted this Birdsong (H.2.3).`);
    h.usedBirdsongThisTurn = true;
  } else {
    if (state.turnPhase !== 'daylight') throw new Error(`${h.name} acts once in Daylight (H.2.4).`);
    if (!hirelingActionReady(state, h)) throw new Error(`${h.name} already acted this Daylight (H.2.4).`);
  }
  const key = `${h.id}:${h.demoted ? 'D' : 'P'}`;
  const handler = HANDLERS[key];
  if (!handler) throw new Error(`${h.name} has no action.`);
  handler(state, h, action, f);
  if (timing === 'daylight') h.usedDaylightThisTurn = true;
}

type Handler = (state: GameState, h: ActiveHireling, a: UseHirelingAction, f: FactionId) => void;

function need<T>(v: T | undefined, msg: string): T {
  if (v === undefined || v === null) throw new Error(msg);
  return v;
}

/** Optional move of hireling warriors then optional battle; returns nothing. Used by Patrol/Dynasty. */
function moveThenBattle(state: GameState, h: ActiveHireling, a: UseHirelingAction, from: number, requireSomething: boolean): void {
  let at = from;
  let did = false;
  if (a.toClearingId !== undefined) {
    assertHirelingCanMove(state, h, from, a.toClearingId);
    moveHirelingWarriors(state, h, from, a.toClearingId, a.count ?? hirelingWarriorsIn(state, h.id, from));
    at = a.toClearingId;
    did = true;
  }
  if (a.targetFaction || a.targetHireling) {
    const target = hirelingTargetSide(state, h, at, a);
    startHirelingBattle(state, at, { hireling: h.id }, target);
    did = true;
  }
  if (requireSomething && !did) throw new Error(`${h.name}: choose a destination to move to and/or an enemy to battle.`);
}

function factionBattleByHireling(state: GameState, f: FactionId, cid: number, a: UseHirelingAction): void {
  if (a.targetHireling) {
    const o = mustFind(state, a.targetHireling);
    if (!isHirelingEnemyOf(state, o, f)) throw new Error(`${o.name} is not your enemy (H.3.2).`);
    if (!hirelingHasPiecesIn(state, o, cid)) throw new Error(`${o.name} has no pieces in clearing ${cid}.`);
    if (sideStrength(state, { faction: f }, cid) <= 0) throw new Error('You need warriors there to battle (4.3).');
    startHirelingBattle(state, cid, { faction: f }, { hireling: o.id });
    return;
  }
  const t = need(a.targetFaction, 'Choose a player to battle.');
  if (!canInitiateBattle(state, f, t, cid)) throw new Error('Cannot battle that player there (4.3).');
  if (isProtectedFromBattle(state, t, cid, f)) throw new Error("The Furious Protector prevents battling that player's pieces here.");
  startBattle(state, cid, f, t);
}

const HANDLERS: Record<string, Handler> = {
  // Forest Patrol: move Patrol warriors, then battle with them.
  'forestPatrol:P': (state, h, a) => {
    moveThenBattle(state, h, a, need(a.clearingId, 'Choose the clearing with Patrol warriors.'), true);
  },

  // Last Dynasty: place up to 2 at them, then move and battle.
  'lastDynasty:P': (state, h, a, f) => {
    const cid = need(a.clearingId, 'Choose where to place Dynasty warriors.');
    const onMap = Object.values(state.clearings).some((c) => (c.hirelingWarriors.lastDynasty ?? 0) > 0);
    if (onMap && hirelingWarriorsIn(state, h.id, cid) === 0) throw new Error('Place Dynasty warriors in a clearing with Dynasty warriors.');
    if ((h.warriorsInSupply ?? 0) > 0) {
      if (!canPlaceInClearing(state, f, cid)) throw new Error(`Cannot place pieces in clearing ${cid}.`);
      const n = placeHirelingWarriors(state, h, cid, 2);
      addLog(state, f, `${h.name} placed ${n} warrior(s) in clearing ${cid}.`);
    } else if (!onMap) {
      throw new Error('No Dynasty warriors to place or use.');
    }
    moveThenBattle(state, h, a, cid, false);
  },

  // Spring Uprising (start of Birdsong): roll, place a matching Uprising warrior, remove 1 enemy piece there.
  'springUprising:P': (state, h) => {
    if ((h.warriorsInSupply ?? 0) <= 0) throw new Error('No Uprising warriors left in the supply.');
    uprisingRoll(state, h, true);
  },

  // The Exile: exhaust crafted items; per item move the Exile or remove an enemy warrior in its clearing.
  'theExile:P': (state, h, a, f) => {
    if (!h.usedDaylightThisTurn) {
      const n = a.count ?? availableCraftedItems(state, f);
      if (n <= 0) throw new Error('Exhaust at least 1 crafted item to use the Exile.');
      exhaustCraftedItems(state, f, n);
      h.stepsRemaining = n;
      addLog(state, f, `${short(f)} exhausted ${n} crafted item(s) for the Exile.`);
    }
    const at = need(h.pawnClearingId ?? undefined, 'The Exile is not on the map.');
    if (a.toClearingId !== undefined) {
      assertHirelingCanMove(state, h, at, a.toClearingId, { ignoreRule: true });
      moveHirelingPawn(state, h, a.toClearingId);
    } else {
      const key = removalKeyFromAction(state, h, at, a, 'warrior');
      if (!key) throw new Error('The Exile: choose a clearing to move to or an enemy warrior to remove.');
      removeByHireling(state, h, at, key);
    }
    h.stepsRemaining = Math.max(0, (h.stepsRemaining ?? 1) - 1);
  },

  // The Brigand: exhaust 1 crafted item to draw 1 card.
  'theExile:D': (state, h, _a, f) => {
    exhaustCraftedItems(state, f, 1);
    drawCards(state, f, 1);
    addLog(state, f, `${h.name}: exhausted 1 crafted item to draw 1 card.`);
  },

  // Riverfolk Flotilla (start of Birdsong): move along a river, then battle.
  'riverfolkFlotilla:P': (state, h, a) => {
    const at = need(h.pawnClearingId ?? undefined, 'The Flotilla is not on the map.');
    let battleAt = at;
    if (a.toClearingId !== undefined) {
      assertHirelingCanMove(state, h, at, a.toClearingId, { ignoreRule: true, byRiver: true });
      moveHirelingPawn(state, h, a.toClearingId);
      battleAt = a.toClearingId;
    }
    if (a.targetFaction || a.targetHireling) {
      startHirelingBattle(state, battleAt, { hireling: h.id }, hirelingTargetSide(state, h, battleAt, a));
    } else if (a.toClearingId === undefined) {
      throw new Error('The Flotilla: choose a river clearing to move to and/or an enemy to battle.');
    }
  },

  // Warm Sun Prophets: place a Prophet, then force an enemy there to battle another player.
  'warmSunProphets:P': (state, h, a, f) => {
    const cid = need(a.clearingId, 'Choose a clearing for the Prophet.');
    if ((h.warriorsInSupply ?? 0) > 0) {
      if (!canPlaceInClearing(state, f, cid)) throw new Error(`Cannot place pieces in clearing ${cid}.`);
      placeHirelingWarriors(state, h, cid, 1);
      addLog(state, f, `${h.name} placed a Prophet in clearing ${cid}.`);
    } else if (hirelingWarriorsIn(state, h.id, cid) === 0) {
      throw new Error('No Prophets left to place; choose a clearing with a Prophet.');
    }
    if (!a.targetFaction) return;
    const att = a.targetFaction;
    if (!isHirelingEnemyOf(state, h, att)) throw new Error('Force an enemy player to battle (H.3.2).');
    if (a.targetHireling) {
      const o = mustFind(state, a.targetHireling);
      if (!isHirelingEnemyOf(state, o, att) || !hirelingHasPiecesIn(state, o, cid)) throw new Error('That player cannot battle that hireling there.');
      if (sideStrength(state, { faction: att }, cid) <= 0) throw new Error('The forced player needs warriors there.');
      startHirelingBattle(state, cid, { faction: att }, { hireling: o.id });
      return;
    }
    const def = need(a.defender, 'Choose who the forced player battles.');
    if (def === att || !canInitiateBattle(state, att, def, cid)) throw new Error('That forced battle is not possible (4.3).');
    if (isProtectedFromBattle(state, def, cid, att)) throw new Error("The Furious Protector prevents battling that player's pieces here.");
    addLog(state, f, `${h.name} force ${short(att)} to battle ${short(def)} in clearing ${cid}.`);
    startBattle(state, cid, att, def); // the forced player battles and scores as normal (H.3.6)
  },

  // Lizard Envoys: reveal a card to place 1 of your warriors in a matching clearing.
  'warmSunProphets:D': (state, h, a, f) => {
    const p = state.players[f]!;
    const card = need(a.cardId, 'Reveal a card from your hand.');
    if (!p.hand.includes(card)) throw new Error('That card is not in your hand.');
    const cid = need(a.clearingId, 'Choose a matching clearing.');
    if (!cardMatchesClearing(state, ALL_CARDS[card]!.suit, cid, true)) throw new Error('The clearing must match the revealed card.');
    if (f === 'vagabond' || f === 'vagabond2' || p.warriorsInSupply <= 0) throw new Error('You have no warriors in your supply.');
    if (!canPlaceInClearing(state, f, cid)) throw new Error(`Cannot place pieces in clearing ${cid}.`);
    const c = state.clearings[cid]!;
    c.warriors[f] = (c.warriors[f] ?? 0) + 1;
    p.warriorsInSupply -= 1;
    addLog(state, f, `${h.name}: revealed ${ALL_CARDS[card]!.name} to place 1 warrior in clearing ${cid}.`);
  },

  // Highway Bandits: place a Bandit on a path.
  'highwayBandits:P': (state, h, a, f) => {
    const x = need(a.clearingId, 'Choose the first clearing of the path.');
    const y = need(a.toClearingId, 'Choose the second clearing of the path.');
    if (!areClearingsConnectedByPath(state, x, y)) throw new Error('Bandits go on a path between two linked clearings (not a river or closed path).');
    if ((h.pathPieces ?? []).some(([p, q]) => (p === x && q === y) || (p === y && q === x))) throw new Error('That path already has a Bandit.');
    if ((h.warriorsInSupply ?? 0) <= 0) throw new Error('No Bandits left in the supply.');
    h.pathPieces = [...(h.pathPieces ?? []), [x, y]];
    h.warriorsInSupply = (h.warriorsInSupply ?? 0) - 1;
    addLog(state, f, `${h.name} placed a Bandit on the path ${x}-${y}.`);
  },

  // Bandit Gangs: move from a map-edge clearing, then battle in a map-edge clearing.
  'highwayBandits:D': (state, h, a, f) => {
    const from = need(a.clearingId, 'Choose a clearing on the map edge.');
    let at = from;
    let did = false;
    if (a.toClearingId !== undefined) {
      if (!state.clearings[from]?.isEdge) throw new Error(`${h.name}: move from a clearing on the map edge.`);
      factionMoveByHireling(state, f, from, a.toClearingId, a.count);
      at = a.toClearingId;
      did = true;
    }
    if (a.targetFaction || a.targetHireling) {
      if (!state.clearings[at]?.isEdge) throw new Error(`${h.name}: battle in a clearing on the map edge.`);
      factionBattleByHireling(state, f, at, a);
      did = true;
    }
    if (!did) throw new Error(`${h.name}: choose a move and/or a battle.`);
  },

  // Sunward Expedition: place up to 2 warriors and a Foothold.
  'sunwardExpedition:P': (state, h, a, f) => {
    const cid = need(a.clearingId, 'Choose a clearing for the Expedition.');
    const present = Object.values(state.clearings).filter((c) => hirelingWarriorsIn(state, h.id, c.id) > 0 || hirelingTokensIn(h, c.id) > 0);
    if (present.length > 0) {
      const ok = present.some((c) => c.id === cid || areClearingsConnectedByPath(state, c.id, cid));
      if (!ok) throw new Error('Place the Expedition in or adjacent to a clearing with an Expedition piece.');
    }
    if (!canPlaceInClearing(state, f, cid)) throw new Error(`Cannot place pieces in clearing ${cid}.`);
    const n = placeHirelingWarriors(state, h, cid, 2);
    let foothold = false;
    if (hirelingTokensIn(h, cid) === 0 && (h.tokensInSupply ?? 0) > 0) {
      h.tokens = [...(h.tokens ?? []), cid];
      h.tokensInSupply = (h.tokensInSupply ?? 0) - 1;
      foothold = true;
    }
    if (n === 0 && !foothold) throw new Error('No Expedition pieces could be placed there.');
    addLog(state, f, `${h.name} placed ${n} warrior(s)${foothold ? ' and a Foothold' : ''} in clearing ${cid}.`);
  },

  // Corvid Spies: place 1 Spy anywhere, then move 1 Spy (Nimble).
  'corvidSpies:P': (state, h, a, f) => {
    let did = false;
    if (a.clearingId !== undefined && (h.warriorsInSupply ?? 0) > 0) {
      if (!canPlaceInClearing(state, f, a.clearingId)) throw new Error(`Cannot place pieces in clearing ${a.clearingId}.`);
      placeHirelingWarriors(state, h, a.clearingId, 1);
      addLog(state, f, `${h.name} placed a Spy in clearing ${a.clearingId}.`);
      did = true;
    }
    if (a.fromClearingId !== undefined && a.toClearingId !== undefined) {
      assertHirelingCanMove(state, h, a.fromClearingId, a.toClearingId, { ignoreRule: true });
      moveHirelingWarriors(state, h, a.fromClearingId, a.toClearingId, 1);
      did = true;
    }
    if (!did) throw new Error(`${h.name}: choose a clearing to place a Spy (and optionally a Spy to move).`);
  },

  // Furious Protector (start of Birdsong): move the Protector to any clearing.
  'furiousProtector:P': (state, h, a) => {
    const to = need(a.toClearingId, 'Choose a clearing for the Protector.');
    const toC = state.clearings[to];
    if (!toC || to === 0 || to === h.pawnClearingId) throw new Error('Choose another clearing for the Protector.');
    if (toC.tokens.some((t) => t.type === 'scorched_earth')) throw new Error('Cannot move into a clearing with Scorched Earth.');
    moveHirelingPawn(state, h, to);
  },

  // Flame Bearers: move Bearers, then remove 1 enemy building or token there.
  'flameBearers:P': (state, h, a) => {
    const from = need(a.clearingId, 'Choose the clearing with Bearer warriors.');
    let at = from;
    if (a.toClearingId !== undefined) {
      assertHirelingCanMove(state, h, from, a.toClearingId);
      // Bearers lost to a Highway Bandit toll can leave none to burn with.
      if (moveHirelingWarriors(state, h, from, a.toClearingId, a.count ?? hirelingWarriorsIn(state, h.id, from)) <= 0) return;
      at = a.toClearingId;
    } else if (hirelingWarriorsIn(state, h.id, from) <= 0) {
      throw new Error('No Bearer warriors in that clearing.');
    }
    const canBurn = enemyPieceOptions(state, h, at, false).length > 0;
    if (!canBurn && a.toClearingId === undefined) throw new Error(`${h.name}: no enemy building or token to remove in clearing ${at}.`);
    if (canBurn) offerRemoval(state, h, at, 'buildingOrToken', 'bearersRemove', removalKeyFromAction(state, h, at, a, 'buildingOrToken'));
  },

  // Rat Smugglers: exhaust 1 crafted item to take a move or a battle.
  'flameBearers:D': (state, h, a, f) => {
    exhaustCraftedItems(state, f, 1);
    const cid = need(a.clearingId, 'Choose a clearing.');
    const mode = a.mode ?? (a.toClearingId !== undefined ? 'move' : 'battle');
    if (mode === 'move') factionMoveByHireling(state, f, cid, need(a.toClearingId, 'Choose a destination.'), a.count);
    else factionBattleByHireling(state, f, cid, a);
    addLog(state, f, `${h.name}: exhausted 1 crafted item to take a ${mode}.`);
  },

  // Vault Keepers: place a Vault and a Keeper warrior in a clearing you rule.
  'vaultKeepers:P': (state, h, a, f) => {
    const cid = need(a.clearingId, 'Choose a clearing you rule.');
    if (getClearingRuler(state, cid) !== f) throw new Error('Vault Keepers place in a clearing you rule.');
    if (!canPlaceInClearing(state, f, cid)) throw new Error(`Cannot place pieces in clearing ${cid}.`);
    let vault = false;
    if ((h.buildingsInSupply ?? 0) > 0 && openSlotsWithHirelings(state, cid) > 0) {
      h.buildings = [...(h.buildings ?? []), cid];
      h.buildingsInSupply = (h.buildingsInSupply ?? 0) - 1;
      vault = true;
    }
    const n = placeHirelingWarriors(state, h, cid, 1);
    if (!vault && n === 0) throw new Error('No open building slot / Keeper pieces to place there.');
    addLog(state, f, `${h.name} placed ${vault ? 'a Vault' : 'no Vault'} and ${n} Keeper warrior(s) in clearing ${cid}.`);
  },

  // Popular Band: place a Band warrior.
  'popularBand:P': (state, h, a, f) => {
    const cid = need(a.clearingId, 'Choose a clearing for the Band.');
    if ((h.warriorsInSupply ?? 0) <= 0) throw new Error('No Band warriors left in the supply.');
    if (!canPlaceInClearing(state, f, cid)) throw new Error(`Cannot place pieces in clearing ${cid}.`);
    placeHirelingWarriors(state, h, cid, 1);
    addLog(state, f, `${h.name} placed a Band warrior in clearing ${cid}.`);
  },

  // Street Band: give a card to another player, then draw 1.
  'popularBand:D': (state, h, a, f) => {
    const p = state.players[f]!;
    const card = need(a.cardId, 'Choose a card to give.');
    const to = need(a.targetFaction, 'Choose a player to receive the card.');
    if (!p.hand.includes(card)) throw new Error('That card is not in your hand.');
    if (to === f || !state.players[to] || state.players[to]!.seatKind === 'bot') throw new Error('Give the card to another (non-bot) player.');
    p.hand.splice(p.hand.indexOf(card), 1);
    state.players[to]!.hand.push(card);
    drawCards(state, f, 1);
    addLog(state, f, `${h.name}: gave a card to ${short(to)} and drew 1 card.`);
  },
};

/** One-line summary of where a hireling's pieces are (UI). */
export function describeHirelingPieces(state: GameState, h: ActiveHireling): string {
  const parts: string[] = [];
  const w = Object.values(state.clearings)
    .filter((c) => (c.hirelingWarriors[h.id] ?? 0) > 0)
    .map((c) => `${c.hirelingWarriors[h.id]}@${c.id}`);
  if (w.length) parts.push(`warriors ${w.join(' ')}`);
  if (h.pawnClearingId != null) parts.push(`pawn @${h.pawnClearingId}`);
  if (h.buildings?.length) parts.push(`${HIRELING_DEFS[h.id].pieces.buildingName ?? 'buildings'} @${h.buildings.join(',')}`);
  if (h.tokens?.length) parts.push(`${HIRELING_DEFS[h.id].pieces.tokenName ?? 'tokens'} @${h.tokens.join(',')}`);
  if (h.pathPieces?.length) parts.push(`paths ${h.pathPieces.map(([x, y]) => `${x}-${y}`).join(' ')}`);
  if ((h.warriorsInSupply ?? 0) > 0) parts.push(`${h.warriorsInSupply} in supply`);
  return parts.join(' · ');
}
