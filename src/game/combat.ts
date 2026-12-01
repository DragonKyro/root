// Battle (Law 4.3) as a resumable step machine.
//
// startBattle() builds a BattleContext in state.activeBattle and runs the steps in order:
//   ambush -> foilAmbush -> ambushHits -> beforeRoll -> roll -> afterRoll -> count -> dealHits -> loot -> end
// Whenever a human player must decide something (ambush, optional battle effects, which of
// their pieces/items take hits...), the battle stores `battle.awaiting`, pushes a prompt and
// pauses. The prompt answer resumes it through resolveBattleChoice(). AI seats answer inline
// with the same default the prompt offers; Clockwork bots use their Rootbotics rules
// (random building choice, RB 1.2.1). Every battle ends through finishBattle() exactly once,
// which runs the compound-action continuation (FactionModule.afterBattle).
import { factionModuleFor } from './factions';
import { isProtectedFromBattle, rabbitScoutsDefenderBonus } from './hirelingPieces';
import { offerFelinePhysicians } from './hirelings';
import { ALL_CARDS, FACTIONS } from './cards';
import { moveWarriors } from './engine';
import { rngInt, rollBattleDice } from './rng';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  countVagabondUndamagedSwords,
  damageVagabondItems,
  discardCard,
  drawCards,
  gainItemForFaction,
  getAdjacentClearings,
  getClearingRuler,
  getClearingSuits,
  removeBuildingFromClearing,
  removeTokenFromClearing,
  removeWarriorsFromClearing,
  scoreSimultaneously,
  scoreVp,
  triggerFearsComeToPass,
} from './rules';
import type {
  BattleChoiceKind,
  BattleContext,
  BattleHitAssignment,
  BuildingInstance,
  ClearingState,
  ClearingSuit,
  FactionId,
  GameState,
  ItemType,
  PlayerState,
  PromptKind,
  TokenInstance,
} from './types';

/**
 * Prompt kind used for mid-battle decisions other than the two ambush prompts.
 * engine.ts handlePromptAnswer routes 'defenderAmbush' / 'attackerFoilAmbush' to
 * resolveDefenderAmbushChoice / resolveAttackerFoilChoice, which both resolve whatever
 * `battle.awaiting` holds — so any battle prompt works through that route.
 * TODO(engine): route 'battleChoice' to resolveBattleChoice, then switch this to 'battleChoice'.
 */
const BATTLE_PROMPT_KIND: PromptKind = 'battleChoice';

const isVagabond = (f: FactionId): boolean => f === 'vagabond' || f === 'vagabond2';

type Option = { key: string; label: string };

export interface StartBattleOptions {
  /** 14.2.5 Looters: the Hundreds declare they loot the defender (needs a crafted item; not the Vagabond). */
  loot?: boolean;
  banishMode?: boolean;
  assaultMode?: boolean;
  skirmishMode?: boolean;
  nabMode?: boolean;
  /** 9.2.9.IIc: the attacking Vagabond treats this Allied faction's warriors as his own. */
  alliedFaction?: FactionId;
  /** Extra hits the attacker deals (e.g. Electric Eyrie's largest Decree column). */
  attackerExtraHits?: number;
  /** Council Banish destination chosen by the Council (17.6.1.I). Default: first legal adjacent clearing. */
  banishDestinationId?: number;
  /** Compound-action continuation, run by finishBattle via the module's afterBattle hook. */
  continuation?: BattleContext['continuation'];
  /** V.4.2 Instigate: the Vagrant scores removed buildings/tokens as if he removed them. */
  instigator?: FactionId;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clearingOf(state: GameState, battle: BattleContext): ClearingState {
  return state.clearings[battle.clearingId]!;
}

function short(f: FactionId): string {
  return FACTIONS[f]?.shortName ?? f;
}

function opponentOf(battle: BattleContext, side: FactionId): FactionId {
  return side === battle.attacker ? battle.defender : battle.attacker;
}

/** Crafted persistent card with `effectId` in `p`'s play area (any deck). */
function craftedCard(p: PlayerState, effectId: string): string | undefined {
  return p.playArea.find((id) => (ALL_CARDS[id]?.effectId ?? id) === effectId);
}

function matchingAmbushCards(state: GameState, hand: string[], clearingId: number): string[] {
  const suits = getClearingSuits(state, clearingId);
  return hand.filter((cid) => {
    const def = ALL_CARDS[cid];
    return def && def.kind === 'ambush' && (def.suit === 'bird' || suits.includes(def.suit as ClearingSuit));
  });
}

/** 11.2.7.III Mercenaries: Riverfolk warriors the buyer treats as their own in this battle. */
function mercenaryWarriors(state: GameState, side: FactionId, opponent: FactionId, c: ClearingState): number {
  const p = state.players[side];
  if (!p || side === 'riverfolk' || opponent === 'riverfolk' || isVagabond(side)) return 0;
  if (state.factions[state.activePlayerIndex] !== side || !p.hasMercenariesThisTurn) return 0;
  if (state.turnPhase !== 'daylight' && state.turnPhase !== 'evening') return 0;
  return c.warriors.riverfolk ?? 0;
}

/** 17.2.5 Peacekeepers: Council warriors defend at an assembly when one enemy battles another. */
function peacekeepersApply(state: GameState, battle: BattleContext): boolean {
  const c = clearingOf(state, battle);
  return (
    !!state.players.council &&
    battle.attacker !== 'council' &&
    battle.defender !== 'council' &&
    !isVagabond(battle.defender) &&
    battle.alliedFactionWithVagabond !== 'council' &&
    areEnemies(state, 'council', battle.attacker) &&
    areEnemies(state, 'council', battle.defender) &&
    c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing') &&
    (c.warriors.council ?? 0) > 0
  );
}

/** 16.2.2.Ia Enclave Defense: the Frog Dominance holder defends the Diaspora at an enclave (unless attacking). */
function enclaveDefender(state: GameState, battle: BattleContext): FactionId | null {
  if (battle.defender !== 'diaspora') return null;
  const c = clearingOf(state, battle);
  if (!c.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant')) return null;
  const holder = state.factions.find(
    (f) => f !== 'diaspora' && f !== battle.attacker && !isVagabond(f) && state.players[f]?.activatedDominance === 'frog',
  );
  return holder && (c.warriors[holder] ?? 0) > 0 ? holder : null;
}

/** Factions whose warriors defend alongside the defender (taking hits after the defender's warriors). */
function extraDefenders(state: GameState, battle: BattleContext): FactionId[] {
  const out: FactionId[] = [];
  if (peacekeepersApply(state, battle)) out.push('council');
  const holder = enclaveDefender(state, battle);
  if (holder && !out.includes(holder)) out.push(holder);
  return out;
}

/** Warriors fighting for `side` (own incl. warlord/captains, mercenaries, extra defenders). Not for the Vagabond. */
function sideWarriors(state: GameState, battle: BattleContext, side: FactionId): number {
  const c = clearingOf(state, battle);
  let n = countFactionWarriorsInClearing(c, side) + mercenaryWarriors(state, side, opponentOf(battle, side), c);
  if (side === battle.defender) {
    for (const f of extraDefenders(state, battle)) n += c.warriors[f] ?? 0;
  }
  return n;
}

/** The Arbiter Vagabond (V.5.2) that may be enlisted by the defender. */
function enlistableArbiter(state: GameState, battle: BattleContext): FactionId | null {
  for (const f of ['vagabond', 'vagabond2'] as FactionId[]) {
    const vb = state.players[f];
    if (
      vb &&
      vb.vagabondCharacter === 'arbiter' &&
      f !== battle.attacker &&
      f !== battle.defender &&
      vb.vagabondClearingOrForest === String(battle.clearingId)
    ) {
      return f;
    }
  }
  return null;
}

/** 4.3.3.I Maximum rolled hits. */
function maxRolledHits(state: GameState, battle: BattleContext, side: FactionId): number {
  const c = clearingOf(state, battle);
  let max: number;
  if (isVagabond(side)) {
    max = countVagabondUndamagedSwords(state.players[side]!);
    if (side === battle.attacker && battle.alliedFactionWithVagabond) {
      max += countFactionWarriorsInClearing(c, battle.alliedFactionWithVagabond);
    }
  } else {
    max = sideWarriors(state, battle, side);
  }
  if (side === battle.defender && battle.arbiterEnlisted && battle.arbiterFaction) {
    max += arbiterHitBonus(state, battle.arbiterFaction);
  }
  return max;
}

/** V.5.2 / RB 7.7.6: a human Arbiter adds his undamaged swords; the Arbiter Vagabot his Battle Track items. */
function arbiterHitBonus(state: GameState, arb: FactionId): number {
  const vb = state.players[arb]!;
  if (vb.seatKind === 'bot') {
    const undamaged = new Set(vb.vagabondItems.filter((it) => !it.damaged).map((it) => it.id));
    return (vb.bot?.trackItemIds ?? []).filter((id) => undamaged.has(id)).length;
  }
  return countVagabondUndamagedSwords(vb);
}

/** 4.3.5.II Defenseless (9.2.4 for the Vagabond). */
function isDefenseless(state: GameState, battle: BattleContext): boolean {
  if (isVagabond(battle.defender)) return countVagabondUndamagedSwords(state.players[battle.defender]!) === 0;
  return sideWarriors(state, battle, battle.defender) === 0;
}

/**
 * Sources of "ignore the first hit you take": Skirmish (18.5.1.IV.c), Stubborn (14.7.7), Devout Knights
 * (15.2.4), Stoic Protector / Badger Bodyguards. They don't combine: at most one hit per side per battle.
 */
function hasFirstHitIgnore(state: GameState, battle: BattleContext, side: FactionId): boolean {
  const used = side === battle.attacker ? battle.attackerFirstHitIgnored : battle.defenderFirstHitIgnored;
  if (used) return false;
  const c = clearingOf(state, battle);
  const p = state.players[side];
  if (!p) return false;
  if (side === battle.attacker && battle.attackerIgnoreHits > 0) return true;
  if (side === battle.defender && battle.defenderIgnoreHits > 0) return true;
  if (side === 'hundreds' && p.mood === 'stubborn' && c.warlord) return true;
  if (side === 'keepers' && (c.warriors.keepers ?? 0) > 0 && c.tokens.some((t) => t.type === 'relic')) return true;
  return state.hirelings.some(
    (h) =>
      h.controller === side &&
      h.demoted &&
      ((h.id === 'furiousProtector' && side === battle.defender) ||
        (h.id === 'vaultKeepers' && c.buildings.some((b) => b.owner === side))),
  );
}

function applyFirstHitIgnore(state: GameState, battle: BattleContext, side: FactionId, hits: number): number {
  if (hits <= 0 || !hasFirstHitIgnore(state, battle, side)) return hits;
  if (side === battle.attacker) battle.attackerFirstHitIgnored = true;
  else battle.defenderFirstHitIgnored = true;
  addLog(state, side, `${short(side)} ignored the first hit taken in this battle.`);
  return hits - 1;
}

function prettyType(type: string): string {
  return type.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function pieceLabel(piece: { kind: 'b'; b: BuildingInstance } | { kind: 't'; t: TokenInstance }): string {
  if (piece.kind === 'b') {
    const b = piece.b;
    if (b.type.startsWith('waystation_')) return `Waystation (${b.type.replace('waystation_', '')}${b.waystationBack ? `/${b.waystationBack}` : ''})`;
    return prettyType(b.type);
  }
  const t = piece.t;
  if (t.type === 'plot') return `${prettyType(t.plotType ?? 'plot')} plot (${t.faceUp ? 'face up' : 'face down'})`;
  if (t.type === 'relic' && t.relic) return `${prettyType(t.relic.type)} relic (${t.relic.value})`;
  return `${prettyType(t.type)} token`;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

interface AskSpec {
  kind: BattleChoiceKind;
  faction: FactionId;
  text: string;
  options: Option[];
  defaultChoice: string;
  promptKind?: PromptKind;
}

/**
 * Returns the decision now (single option, AI seat, bot seat, or a battle that can't pause), or
 * null after pausing the battle with a prompt for a human player.
 */
function ask(state: GameState, battle: BattleContext, spec: AskSpec): string | null {
  if (spec.options.length === 1) return spec.options[0]!.key;
  const p = state.players[spec.faction];
  if (!p || p.seatKind !== 'human' || !battle.canPause) return spec.defaultChoice;
  battle.awaiting = { kind: spec.kind, faction: spec.faction, options: spec.options.map((o) => o.key) };
  state.pendingPrompts.push({
    id: `battle_${spec.kind}_${battle.clearingId}_${state.log.length}_${state.pendingPrompts.length}`,
    kind: spec.promptKind ?? BATTLE_PROMPT_KIND,
    faction: spec.faction,
    clearingId: battle.clearingId,
    targetFaction: spec.faction === battle.attacker ? battle.defender : battle.attacker,
    promptText: spec.text,
    options: spec.options,
    defaultChoice: spec.defaultChoice,
  });
  return null;
}

/** Resume a paused battle with the answer to its pending decision (any battle prompt). */
export function resolveBattleChoice(state: GameState, choice: string): void {
  const battle = state.activeBattle;
  const aw = battle?.awaiting;
  if (!battle || !aw) throw new Error('No battle decision is pending.');
  if (!aw.options.includes(choice)) throw new Error(`"${choice}" is not a valid choice in this battle.`);
  battle.awaiting = undefined;
  applyChoice(state, battle, aw.kind, aw.faction, choice);
  runBattle(state);
}

/** Engine entry point for 'defenderAmbush' prompts (and every other battle prompt, see BATTLE_PROMPT_KIND). */
export function resolveDefenderAmbushChoice(state: GameState, choice: string): void {
  resolveBattleChoice(state, choice);
}

/** Engine entry point for 'attackerFoilAmbush' prompts. */
export function resolveAttackerFoilChoice(state: GameState, choice: string): void {
  resolveBattleChoice(state, choice);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function canInitiateBattle(
  state: GameState,
  attacker: FactionId,
  defender: FactionId,
  clearingId: number,
): boolean {
  if (!areEnemies(state, attacker, defender)) return false;
  const c = state.clearings[clearingId];
  if (!c) return false;
  // Furious Protector hireling (Appendix H): its controller cannot be battled there.
  if (isProtectedFromBattle(state, defender, clearingId, attacker)) return false;

  // Attacker must have warriors (incl. Mercenaries, 11.2.7.III) or the pawn in the clearing
  let attackerHasCombatant: boolean;
  if (isVagabond(attacker)) {
    attackerHasCombatant =
      state.players[attacker]?.vagabondClearingOrForest === String(clearingId) &&
      countVagabondUndamagedSwords(state.players[attacker]!) > 0;
  } else {
    attackerHasCombatant =
      countFactionWarriorsInClearing(c, attacker) + mercenaryWarriors(state, attacker, defender, c) > 0;
  }
  if (!attackerHasCombatant) return false;

  // Defender must have any faction pieces in clearing
  return countFactionPiecesInClearing(state, clearingId, defender) > 0;
}

/**
 * Initiates a battle in `clearingId` between `attacker` and `defender` following Law 4.3.
 * Validates the declared options (throws on illegal input), then resolves the battle steps,
 * pausing for human decisions. The battle may therefore still be running when this returns
 * (`state.activeBattle` set): pass `continuation` to resume a compound action afterwards.
 */
export function startBattle(
  state: GameState,
  clearingId: number,
  attacker: FactionId,
  defender: FactionId,
  options: StartBattleOptions = {},
): void {
  const c = state.clearings[clearingId];
  const attPlayer = state.players[attacker];
  const defPlayer = state.players[defender];
  if (!c || !attPlayer || !defPlayer) throw new Error('Invalid battle: unknown clearing or faction (4.3).');
  if (state.activeBattle) throw new Error('Another battle is still being resolved (4.3).');

  // 9.2.9.IIc Attacking with Ally
  const ally = options.alliedFaction;
  if (ally) {
    if (!isVagabond(attacker)) throw new Error('Only the Vagabond can battle with Allied warriors (9.2.9.IIc).');
    if (isVagabond(ally) || attPlayer.relationships[ally] !== 3) {
      throw new Error(`${short(ally)} is not Allied with the Vagabond (9.2.9.IIc).`);
    }
    if (ally === defender) throw new Error('Cannot treat Allied warriors as your own when attacking that faction (9.2.9.IIc).');
    if ((c.warriors[ally] ?? 0) <= 0) throw new Error(`No ${short(ally)} warriors in clearing ${clearingId} (9.2.9.IIc).`);
  }

  // 14.2.5 Looters declaration
  if (options.loot) {
    if (attacker !== 'hundreds') throw new Error('Only the Lord of the Hundreds can declare Looters (14.2.5).');
    if (isVagabond(defender)) throw new Error('The Hundreds cannot loot the Vagabond (14.2.5).');
    if (defPlayer.craftedItems.length === 0) throw new Error('The defender has no crafted item to loot (14.2.5).');
  }

  // 17.6.1.I Banish destination
  if (options.banishMode && options.banishDestinationId !== undefined) {
    if (!canMoveBetween(state, defender, clearingId, options.banishDestinationId, { ignoreRule: true })) {
      throw new Error(`Banished warriors cannot move from clearing ${clearingId} to ${options.banishDestinationId} (17.6.1.I).`);
    }
  }

  const extra = options.attackerExtraHits ?? 0;
  if (!Number.isInteger(extra) || extra < 0) throw new Error('attackerExtraHits must be a non-negative integer.');

  // Knaves Gladiator Captain (K.11.2): When you Assault, draw 1 card at the start of battle
  if (attacker === 'knaves' && options.assaultMode && attPlayer.actingCaptain === 'gladiator') {
    drawCards(state, 'knaves', 1);
    addLog(state, 'knaves', 'Gladiator Captain: drew 1 card at start of Assault battle.');
  }

  const battle: BattleContext = {
    clearingId,
    attacker,
    defender,
    step: 'ambush',
    attackerExtraHits: extra,
    defenderExtraHits: 0,
    attackerIgnoreHits: options.skirmishMode ? 1 : 0,
    defenderIgnoreHits: 0,
    // Clockwork bot turns run synchronously and cannot wait for a human answer.
    // Bot turns are resumable step queues, so battles may pause for a human's decision during them.
    canPause: true,
    removedByAttacker: 0,
    removedByDefender: 0,
    alliedHitsTaken: 0,
    vagabondItemsDamagedInBattle: 0,
    prisonersTaken: 0,
    peacefulEnclaveDefending: defender === 'diaspora' && c.tokens.some((t) => t.type === 'enclave_peaceful'),
  };
  if (options.loot) battle.lootingDeclared = true;
  if (options.banishMode) battle.banishMode = true;
  if (options.assaultMode) battle.assaultMode = true;
  if (options.skirmishMode) battle.skirmishMode = true;
  if (options.nabMode) battle.nabMode = true;
  if (ally) battle.alliedFactionWithVagabond = ally;
  if (options.banishDestinationId !== undefined) battle.banishDestinationId = options.banishDestinationId;
  if (options.continuation) battle.continuation = options.continuation;
  if (options.instigator) battle.instigator = options.instigator;
  state.activeBattle = battle;

  if (ally) addLog(state, attacker, `${short(attacker)} battles alongside Allied ${short(ally)} warriors.`);
  if (options.loot) addLog(state, 'hundreds', `Looters! The Hundreds declare they will loot ${short(defender)}.`);

  runBattle(state);
}

/** Ends the active battle exactly once and runs its compound-action continuation. */
export function finishBattle(state: GameState): void {
  const battle = state.activeBattle;
  if (!battle) return;
  battle.step = 'done';
  battle.awaiting = undefined;
  state.activeBattle = null;
  if (battle.continuation && state.phase !== 'gameOver') {
    factionModuleFor(battle.continuation.module)?.afterBattle?.(state, battle);
  }
}

// ---------------------------------------------------------------------------
// Step machine
// ---------------------------------------------------------------------------

function runBattle(state: GameState): void {
  const battle = state.activeBattle;
  if (!battle) return;
  for (let guard = 0; guard < 1000; guard++) {
    // Stop when paused, finished, or when a continuation started a new battle.
    if (state.activeBattle !== battle || battle.awaiting) return;
    if (state.phase === 'gameOver') {
      finishBattle(state);
      return;
    }
    switch (battle.step) {
      case 'ambush':
        stepAmbush(state, battle);
        break;
      case 'foilAmbush':
        stepFoilAmbush(state, battle);
        break;
      case 'ambushHits':
        stepAmbushHits(state, battle);
        break;
      case 'beforeRoll':
        stepEffects(state, battle, 'roll');
        break;
      case 'roll':
        stepRoll(state, battle);
        break;
      case 'afterRoll':
        stepEffects(state, battle, 'count');
        break;
      case 'count':
        stepCount(state, battle);
        break;
      case 'dealHits':
        if (processHitQueue(state, battle) === 'done') battle.step = 'loot';
        break;
      case 'loot':
        stepLoot(state, battle);
        break;
      case 'end':
        stepEnd(state, battle);
        return;
      default:
        finishBattle(state);
        return;
    }
  }
  throw new Error('Battle resolution did not terminate.');
}

// Step 1: Defender May Ambush (4.3.1)
function stepAmbush(state: GameState, battle: BattleContext): void {
  const att = state.players[battle.attacker]!;
  const def = state.players[battle.defender]!;
  // Scouting Party; Clockwork bots Hate Surprises; bots hold no hands.
  const immune = att.seatKind === 'bot' || !!craftedCard(att, 'scouting_party');
  const cards = immune || def.seatKind === 'bot' ? [] : matchingAmbushCards(state, def.hand, battle.clearingId);
  if (cards.length === 0) {
    battle.step = 'beforeRoll';
    return;
  }
  const choice = ask(state, battle, {
    kind: 'ambush',
    faction: battle.defender,
    promptKind: 'defenderAmbush',
    text: `${short(battle.attacker)} is battling you in clearing ${battle.clearingId}! Play an Ambush card to deal 2 immediate hits?`,
    options: [
      ...cards.map((cid) => ({ key: cid, label: `Play ${ALL_CARDS[cid]!.name}` })),
      { key: 'decline', label: 'Do not ambush' },
    ],
    defaultChoice: cards[0]!,
  });
  if (choice !== null) applyChoice(state, battle, 'ambush', battle.defender, choice);
}

// 4.3.1.I Foil Ambush
function stepFoilAmbush(state: GameState, battle: BattleContext): void {
  const att = state.players[battle.attacker]!;
  const cards = att.seatKind === 'bot' ? [] : matchingAmbushCards(state, att.hand, battle.clearingId);
  if (cards.length === 0) {
    applyChoice(state, battle, 'foil', battle.attacker, 'decline');
    return;
  }
  const choice = ask(state, battle, {
    kind: 'foil',
    faction: battle.attacker,
    promptKind: 'attackerFoilAmbush',
    text: `${short(battle.defender)} played an Ambush! Play your own Ambush card to foil it?`,
    options: [
      ...cards.map((cid) => ({ key: cid, label: `Foil with ${ALL_CARDS[cid]!.name}` })),
      { key: 'decline', label: 'Take the Ambush hits' },
    ],
    defaultChoice: cards[0]!,
  });
  if (choice !== null) applyChoice(state, battle, 'foil', battle.attacker, choice);
}

// 4.3.1.II Resolve Ambush: the hits were queued; deal them, discard the card, maybe end the battle.
function stepAmbushHits(state: GameState, battle: BattleContext): void {
  if (processHitQueue(state, battle) === 'paused') return;
  if (battle.defenderAmbushed) {
    discardCard(state, battle.defenderAmbushed);
    battle.defenderAmbushed = undefined;
  }
  // The Vagabond's pawn is never removed, so a Vagabond attacker always remains.
  if (!isVagabond(battle.attacker) && sideWarriors(state, battle, battle.attacker) === 0) {
    addLog(state, battle.defender, `Ambush wiped out all attacking forces in clearing ${battle.clearingId}! Battle ended immediately.`);
    battle.step = 'end';
    return;
  }
  battle.step = 'beforeRoll';
}

// Steps 2 and 4: optional "before rolling" / after-roll battle effects (attacker's first).
function stepEffects(state: GameState, battle: BattleContext, next: BattleContext['step']): void {
  if (!battle.effectQueue) {
    battle.effectQueue = battle.step === 'beforeRoll' ? beforeRollEffects(state, battle) : afterRollEffects(state, battle);
  }
  while (battle.effectQueue.length > 0) {
    const [effect, faction] = battle.effectQueue[0]!.split(':') as [BattleChoiceKind, FactionId];
    const r = offerEffect(state, battle, effect, faction);
    if (r === 'paused') return;
    if (r === 'skip') battle.effectQueue.shift();
  }
  battle.effectQueue = undefined;
  battle.step = next;
}

function beforeRollEffects(state: GameState, battle: BattleContext): string[] {
  const out: string[] = [];
  const c = clearingOf(state, battle);
  for (const side of [battle.attacker, battle.defender]) {
    const p = state.players[side]!;
    // 14.7.1 Bitter
    if (side === 'hundreds' && p.seatKind !== 'bot' && p.mood === 'bitter' && c.warlord) out.push('bitter:hundreds');
  }
  // V.5.2 Protector: the defender may enlist the Arbiter
  if (enlistableArbiter(state, battle)) out.push(`arbiterEnlist:${battle.defender}`);
  return out;
}

function afterRollEffects(state: GameState, battle: BattleContext): string[] {
  const out: string[] = [];
  const a = battle.attacker;
  const d = battle.defender;
  const ap = state.players[a]!;
  const dp = state.players[d]!;
  if (craftedCard(ap, 'brutal_tactics')) out.push(`brutalTactics:${a}`);
  if (craftedCard(ap, 'armorers')) out.push(`armorers:${a}`);
  if (partisansCard(state, battle, a)) out.push(`partisans:${a}`);
  if (a === 'knaves' && battle.assaultMode && ap.actingCaptain === 'arbiter') out.push(`knavesArbiter:${a}`);
  if (a === 'knaves' && battle.nabMode && ap.actingCaptain === 'jailor') out.push(`knavesJailor:${a}`);
  if (craftedCard(dp, 'sappers')) out.push(`sappers:${d}`);
  if (craftedCard(dp, 'armorers')) out.push(`armorers:${d}`);
  if (partisansCard(state, battle, d)) out.push(`partisans:${d}`);
  // V.9.2 Swift Strike: a Ronin in this battle may exhaust swords for extra hits (after rolling).
  for (const side of [a, d]) {
    if (isVagabond(side) && state.players[side]!.vagabondCharacter === 'ronin' && state.players[side]!.seatKind !== 'bot') {
      out.push(`swiftStrike:${side}`);
    }
  }
  return out;
}

/** Exiles & Partisans: Fox/Rabbit/Mouse Partisans usable in a matching clearing. */
function partisansCard(state: GameState, battle: BattleContext, side: FactionId): { id: string; suit: 'fox' | 'rabbit' | 'mouse' } | null {
  const p = state.players[side]!;
  const suits = getClearingSuits(state, battle.clearingId);
  for (const suit of ['fox', 'rabbit', 'mouse'] as const) {
    const id = craftedCard(p, `${suit}_partisans`);
    if (id && suits.includes(suit)) return { id, suit };
  }
  return null;
}

/** Offer one optional effect. 'skip' = not usable now; 'handled' = applied/declined (queue adjusted). */
function offerEffect(state: GameState, battle: BattleContext, effect: BattleChoiceKind, faction: FactionId): 'skip' | 'paused' | 'handled' {
  const c = clearingOf(state, battle);
  const p = state.players[faction]!;
  const yesNo = (useLabel: string, declineLabel = 'Decline'): Option[] => [
    { key: 'use', label: useLabel },
    { key: 'decline', label: declineLabel },
  ];
  let spec: AskSpec | null = null;

  switch (effect) {
    case 'bitter': {
      if (p.warriorsInSupply <= 0 || !canPlaceInClearing(state, 'hundreds', c.id)) return 'skip';
      const sources = [c.id, ...getAdjacentClearings(state, c.id).sort((x, y) => x - y)].filter((cid) =>
        state.clearings[cid]?.tokens.some((t) => t.type === 'mob' && t.owner === 'hundreds'),
      );
      if (sources.length === 0) return 'skip';
      const wantMore = countFactionWarriorsInClearing(c, 'hundreds') < 3;
      spec = {
        kind: 'bitter',
        faction,
        text: `Bitter: remove a mob from clearing ${c.id} or an adjacent clearing to place 1 warrior in your warlord's clearing (${p.warriorsInSupply} in supply)?`,
        options: [
          ...sources.map((cid) => ({ key: `mob:${cid}`, label: `Remove mob in clearing ${cid}` })),
          { key: 'done', label: 'Done (remove no more mobs)' },
        ],
        defaultChoice: wantMore ? `mob:${sources[0]}` : 'done',
      };
      break;
    }
    case 'arbiterEnlist': {
      const arb = enlistableArbiter(state, battle);
      if (!arb) return 'skip';
      const swords = arbiterHitBonus(state, arb);
      const defMax = maxRolledHits(state, battle, battle.defender);
      const helps =
        p.seatKind === 'bot'
          ? // RB 7.7.6: defending bots enlist only if all three conditions hold.
            defMax < 3 && defMax < countFactionPiecesInClearing(state, c.id, battle.attacker) && p.vp > (state.players[arb]!.vp ?? 0)
          : swords > 0 && defMax < 3 && (state.players[arb]!.vp ?? 0) < 28;
      spec = {
        kind: 'arbiterEnlist',
        faction,
        text: `Enlist the Arbiter (${short(arb)}) in clearing ${c.id}? He scores 1 VP and adds his ${swords} undamaged sword(s) to your maximum rolled hits.`,
        options: [
          { key: 'enlist', label: `Enlist the Arbiter (+${swords} max hits, Arbiter +1 VP)` },
          { key: 'decline', label: 'Do not enlist' },
        ],
        defaultChoice: helps ? 'enlist' : 'decline',
      };
      break;
    }
    case 'brutalTactics':
      spec = {
        kind: effect,
        faction,
        text: `Brutal Tactics: deal an extra hit? (${short(battle.defender)} scores 1 VP.)`,
        options: yesNo('Deal an extra hit (defender +1 VP)'),
        defaultChoice: battle.banishMode ? 'decline' : 'use',
      };
      break;
    case 'sappers':
      spec = {
        kind: effect,
        faction,
        text: 'Sappers: discard it to deal an extra hit?',
        options: yesNo('Discard Sappers for an extra hit'),
        defaultChoice: 'use',
      };
      break;
    case 'armorers': {
      const taking = faction === battle.attacker ? battle.defenderRolledHits ?? 0 : battle.attackerRolledHits ?? 0;
      if (taking <= 0) return 'skip';
      spec = {
        kind: effect,
        faction,
        text: `Armorers: discard it to ignore the ${taking} rolled hit(s) you would take?`,
        options: yesNo(`Discard Armorers (ignore ${taking} rolled hit(s))`),
        defaultChoice: taking >= 2 ? 'use' : 'decline',
      };
      break;
    }
    case 'partisans': {
      const part = partisansCard(state, battle, faction);
      if (!part) return 'skip';
      const lost = p.hand.filter((cid) => ALL_CARDS[cid]?.suit !== part.suit).length;
      spec = {
        kind: effect,
        faction,
        text: `${ALL_CARDS[part.id]?.name ?? 'Partisans'}: deal an extra hit, then discard every card in your hand that is not ${part.suit} (${lost} card(s))?`,
        options: yesNo(`Deal an extra hit (discard ${lost} card(s))`),
        defaultChoice: lost === 0 ? 'use' : 'decline',
      };
      break;
    }
    case 'knavesArbiter':
      spec = {
        kind: effect,
        faction,
        text: 'Arbiter Captain: take 1 extra hit to deal 1 extra hit?',
        options: yesNo('Take 1 extra hit to deal 1 extra hit'),
        defaultChoice: 'use',
      };
      break;
    case 'swiftStrike': {
      const sword = p.vagabondItems.find((it) => it.type === 'sword' && !it.exhausted && !it.damaged);
      if (!sword) return 'skip';
      const used = battle.swiftStrikesUsed?.[faction] ?? 0;
      spec = {
        kind: effect,
        faction,
        text: `Swift Strike (V.9.2): exhaust a sword to deal an extra hit?${used > 0 ? ` (${used} used this battle)` : ''}`,
        options: yesNo('Exhaust a sword: +1 hit', used > 0 ? 'Done' : 'Decline'),
        defaultChoice: used === 0 ? 'use' : 'decline',
      };
      break;
    }
    case 'knavesJailor':
      if ((battle.defenderRolledHits ?? 0) <= 0) return 'skip';
      spec = {
        kind: effect,
        faction,
        text: 'Jailor Captain: deal 1 less hit to ignore 1 rolled hit you take?',
        options: yesNo('Deal 1 less hit, ignore 1 rolled hit'),
        defaultChoice: 'use',
      };
      break;
    default:
      return 'skip';
  }

  const choice = ask(state, battle, spec);
  if (choice === null) return 'paused';
  applyChoice(state, battle, effect, faction, choice);
  return 'handled';
}

// Step 3: Roll Dice (4.3.3), plus automatic battle effects.
function stepRoll(state: GameState, battle: BattleContext): void {
  const c = clearingOf(state, battle);
  const attPlayer = state.players[battle.attacker]!;
  const defPlayer = state.players[battle.defender]!;

  const { high, low, rngState } = rollBattleDice(state.rngState);
  state.rngState = rngState;
  battle.rolledHigh = high;
  battle.rolledLow = low;

  // 8.2.2 Guerrilla War: as defender the (human) Alliance deals the higher roll.
  const defenderGetsHigherRoll = battle.defender === 'alliance' && defPlayer.seatKind !== 'bot';
  const rawAttackerRoll = defenderGetsHigherRoll ? low : high;
  const rawDefenderRoll = defenderGetsHigherRoll ? high : low;

  // 14.2.5 Looters deal no rolled hits; 17.6.1.I Banish ignores rolled hits taken.
  battle.attackerRolledHits = battle.lootingDeclared ? 0 : Math.min(rawAttackerRoll, maxRolledHits(state, battle, battle.attacker));
  battle.defenderRolledHits = battle.banishMode ? 0 : Math.min(rawDefenderRoll, maxRolledHits(state, battle, battle.defender));

  // Automatic extra hits (4.3.5.I)
  // 7.8.3 Commander (the Electric Eyrie bot has no leaders)
  if (battle.attacker === 'eyrie' && attPlayer.seatKind !== 'bot' && attPlayer.eyrieLeader === 'commander') {
    battle.attackerExtraHits += 1;
  }
  // 14.7.8 Wrathful
  if (battle.attacker === 'hundreds' && attPlayer.mood === 'wrathful' && c.warlord) battle.attackerExtraHits += 1;
  // RB 7.2.4 Vagabot 12th item
  if (isVagabond(battle.attacker) && attPlayer.seatKind === 'bot' && attPlayer.vagabondItems.filter((it) => !it.damaged).length >= 12) {
    battle.attackerExtraHits += 1;
  }
  // RB 10.7.1 Drillbit Duchy Captain
  if (
    battle.attacker === 'duchy' &&
    attPlayer.seatKind === 'bot' &&
    attPlayer.swayedMinisters.includes('captain') &&
    c.tokens.some((t) => t.type === 'tunnel')
  ) {
    battle.attackerExtraHits += 1;
  }
  // 13.2.5 Embedded Agents
  if (battle.defender === 'corvid' && c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp)) {
    battle.defenderExtraHits += 1;
  }
  // Rabbit Scouts hireling: the defender deals an extra hit on a doubles roll.
  battle.defenderExtraHits += rabbitScoutsDefenderBonus(state, battle.defender, high, low);
  // RB 6.2.2 Automated Ambush
  if (battle.defender === 'alliance' && defPlayer.seatKind === 'bot' && (c.warriors.alliance ?? 0) > 0) {
    battle.defenderExtraHits += 1;
  }

  addLog(
    state,
    battle.attacker,
    `Battle in clearing ${battle.clearingId} (${short(battle.attacker)} vs ${short(battle.defender)}): rolled ${high}-${low} → rolled hits ${battle.attackerRolledHits} / ${battle.defenderRolledHits}.`,
  );
  battle.step = 'afterRoll';
}

// Step 5: Count Hits (4.3.5)
function stepCount(state: GameState, battle: BattleContext): void {
  const defenseless = isDefenseless(state, battle);
  let toDefender = Math.max(
    0,
    (battle.attackerRolledHits ?? 0) + battle.attackerExtraHits + (defenseless ? 1 : 0) - (battle.attackerHitReduction ?? 0),
  );
  let toAttacker = (battle.defenderRolledHits ?? 0) + battle.defenderExtraHits;
  toDefender = applyFirstHitIgnore(state, battle, battle.defender, toDefender);
  toAttacker = applyFirstHitIgnore(state, battle, battle.attacker, toAttacker);

  addLog(
    state,
    battle.attacker,
    `Battle in clearing ${battle.clearingId}: ${short(battle.attacker)} deals ${toDefender} hit(s)${defenseless ? ' (defenseless)' : ''}, ${short(battle.defender)} deals ${toAttacker} hit(s).`,
  );

  // Step 6: Deal Hits (4.3.6) — simultaneous; the defender's losses are resolved first.
  battle.hitQueue = [];
  if (toDefender > 0) battle.hitQueue.push({ target: battle.defender, dealer: battle.attacker, hits: toDefender, defenderSide: true });
  if (toAttacker > 0) battle.hitQueue.push({ target: battle.attacker, dealer: battle.defender, hits: toAttacker, defenderSide: false });
  battle.step = 'dealHits';
}

// 14.2.5 Looters: at the end of battle, if the Hundreds rule the clearing, they take one item.
function stepLoot(state: GameState, battle: BattleContext): void {
  const def = state.players[battle.defender]!;
  if (
    !battle.lootingDeclared ||
    battle.attacker !== 'hundreds' ||
    def.craftedItems.length === 0 ||
    getClearingRuler(state, battle.clearingId) !== 'hundreds'
  ) {
    battle.step = 'end';
    return;
  }
  const types = [...new Set(def.craftedItems)];
  const choice = ask(state, battle, {
    kind: 'loot',
    faction: 'hundreds',
    text: `Looters: take one item from ${short(battle.defender)}'s Crafted Items box.`,
    options: types.map((t) => ({ key: `loot:${t}`, label: `Take ${t}` })),
    defaultChoice: `loot:${types[0]}`,
  });
  if (choice !== null) applyChoice(state, battle, 'loot', 'hundreds', choice);
}

function stepEnd(state: GameState, battle: BattleContext): void {
  const c = clearingOf(state, battle);
  const attPlayer = state.players[battle.attacker]!;

  // 7.8.4 Despot: +1 VP when the Eyrie removed at least one enemy building or token in this battle.
  const eyrie = state.players.eyrie;
  if (eyrie && eyrie.seatKind !== 'bot' && eyrie.eyrieLeader === 'despot') {
    const removed =
      battle.attacker === 'eyrie' ? battle.removedByAttacker ?? 0 : battle.defender === 'eyrie' ? battle.removedByDefender ?? 0 : 0;
    if (removed > 0) scoreVp(state, 'eyrie', 1, 'Despot Leader bonus');
  }

  // 18.2.6 Have at Thee: place acclaim if the Acting Captain is in the clearing of battle.
  if (
    battle.attacker === 'knaves' &&
    attPlayer.actingCaptain &&
    c.captains.includes(attPlayer.actingCaptain) &&
    attPlayer.acclaimInSupply > 0 &&
    !c.tokens.some((t) => t.type === 'acclaim')
  ) {
    c.tokens.push({ id: `acclaim_${c.id}_${state.log.length}`, owner: 'knaves', type: 'acclaim' });
    attPlayer.acclaimInSupply -= 1;
    addLog(state, 'knaves', `Have at Thee! Knaves placed Acclaim in clearing ${c.id}.`);
    // K.7.2 Adventurer Captain: After you place acclaim at a ruin, draw 1 card
    if (attPlayer.actingCaptain === 'adventurer' && c.ruinItems.length > 0) drawCards(state, 'knaves', 1);
  }

  // 9.2.9.IId: more hits taken with Allied warriors than with items -> that faction becomes Hostile.
  const ally = battle.alliedFactionWithVagabond;
  if (ally && (battle.alliedHitsTaken ?? 0) > (battle.vagabondItemsDamagedInBattle ?? 0)) {
    attPlayer.relationships[ally] = 'hostile';
    addLog(state, battle.attacker, `${short(battle.attacker)} sacrificed too many Allied warriors: ${FACTIONS[ally].name} is now HOSTILE!`);
  }

  // 16.2.5 Fears Come to Pass: after an enemy attacked a defending Peaceful enclave (even if it was destroyed).
  if (battle.peacefulEnclaveDefending) triggerFearsComeToPass(state, battle.attacker);

  finishBattle(state);
}

// ---------------------------------------------------------------------------
// Dealing hits (4.3.6)
// ---------------------------------------------------------------------------

function processHitQueue(state: GameState, battle: BattleContext): 'paused' | 'done' {
  // 3.1.1: hits are dealt simultaneously, so victory is checked once both sides' scoring is done.
  let result: 'paused' | 'done' = 'done';
  scoreSimultaneously(state, () => {
    result = processHitQueueInner(state, battle);
  });
  return result;
}

function processHitQueueInner(state: GameState, battle: BattleContext): 'paused' | 'done' {
  const queue = battle.hitQueue ?? [];
  while (queue.length > 0) {
    const a = queue[0]!;
    if (a.hits > 0 && processAssignment(state, battle, a) === 'paused') return 'paused';
    queue.shift();
    if (state.phase === 'gameOver') break;
  }
  battle.hitQueue = undefined;
  return 'done';
}

function processAssignment(state: GameState, battle: BattleContext, a: BattleHitAssignment): 'paused' | 'done' {
  if (battle.banishMode && a.defenderSide) {
    resolveBanishHits(state, battle, a);
    return 'done';
  }
  if (isVagabond(a.target)) return vagabondTakesHits(state, battle, a);

  for (let guard = 0; a.hits > 0 && guard < 200; guard++) {
    const phase = a.phase ?? 'warriors';
    if (phase === 'warriors') {
      takeOwnWarriorHits(state, battle, a);
      a.phase = 'extra';
    } else if (phase === 'extra') {
      if (takeExtraDefenderHits(state, battle, a) === 'paused') return 'paused';
      a.phase = 'pieces';
    } else {
      const r = takePieceHit(state, battle, a);
      if (r === 'paused') return 'paused';
      if (r === 'none') a.hits = 0; // nothing left to hit
    }
  }
  return 'done';
}

/** Own warriors (and Mercenaries), with Knaves prisoners (18.2.6) and Nab (18.5.1.IV.d). */
function takeOwnWarriorHits(state: GameState, battle: BattleContext, a: BattleHitAssignment): void {
  const c = clearingOf(state, battle);
  const t = a.target;

  // 18.2.6 Have at Thee / 18.5.1.IV.b Assault: defending warriors hit become Prisoners in adjacent forests with none.
  if (a.dealer === 'knaves' && a.defenderSide && c.captains.length > 0 && (c.warriors[t] ?? 0) > 0) {
    const maxTake = battle.assaultMode ? a.hits : Math.max(0, 1 - (battle.prisonersTaken ?? 0));
    const emptyForests = Object.values(state.forests).filter(
      (f) => f.adjacentClearings.includes(c.id) && Object.values(f.prisoners).reduce((acc, v) => acc + (v ?? 0), 0) === 0,
    );
    const n = Math.min(maxTake, c.warriors[t] ?? 0, emptyForests.length);
    for (let i = 0; i < n; i++) {
      const forest = emptyForests[i]!;
      c.warriors[t] = (c.warriors[t] ?? 0) - 1;
      forest.prisoners[t] = (forest.prisoners[t] ?? 0) + 1;
    }
    if (n > 0) {
      a.hits -= n;
      battle.prisonersTaken = (battle.prisonersTaken ?? 0) + n;
      addLog(state, 'knaves', `Knaves captured ${n} ${short(t)} warrior(s) as Prisoner(s)!`);
    }
  }
  if (a.hits <= 0) return;

  const own = countFactionWarriorsInClearing(c, t);
  const mercs = mercenaryWarriors(state, t, a.dealer, c);
  let ownTake = 0;
  let mercTake = 0;
  if (mercs > 0) {
    // 11.2.7.IIIa: odd hits remove owned warriors (if any), even hits Riverfolk warriors (if any).
    for (let i = 0; i < a.hits; i++) {
      const odd = ((a.taken ?? 0) + i) % 2 === 0;
      const ownLeft = own - ownTake > 0;
      const mercLeft = mercs - mercTake > 0;
      if (!ownLeft && !mercLeft) break;
      if ((odd && ownLeft) || !mercLeft) ownTake += 1;
      else mercTake += 1;
    }
  } else {
    ownTake = Math.min(own, a.hits);
  }

  if (ownTake > 0) {
    const removed = removeOwnWarriors(state, battle, a, ownTake);
    a.hits -= removed;
    a.taken = (a.taken ?? 0) + removed;
    // Feline Physicians hireling: may return removed warriors (offered to the side that lost them).
    if (removed > 0) offerFelinePhysicians(state, t, c.id, removed);
  }
  if (mercTake > 0) {
    // 11.2.7.IIIb: removing Mercenaries never makes the Riverfolk Hostile; they return to the Riverfolk supply.
    c.warriors.riverfolk = (c.warriors.riverfolk ?? 0) - mercTake;
    state.players.riverfolk!.warriorsInSupply += mercTake;
    a.hits -= mercTake;
    a.taken = (a.taken ?? 0) + mercTake;
    addLog(state, t, `${mercTake} Riverfolk Mercenary warrior(s) fighting for ${short(t)} were removed.`);
  }
}

function removeOwnWarriors(state: GameState, battle: BattleContext, a: BattleHitAssignment, n: number): number {
  const c = clearingOf(state, battle);
  const opts = { isDefendingInBattle: a.defenderSide, inBattle: true };
  if (a.target !== 'knaves' || !battle.nabMode) {
    return removeWarriorsFromClearing(state, c.id, a.target, n, a.dealer, opts);
  }
  // 18.5.1.IV.d Nab: a hit Acting Captain moves to an adjacent forest instead of being removed.
  const knaves = state.players.knaves!;
  let removed = 0;
  const skunkHits = Math.min(c.warriors.knaves ?? 0, n);
  if (skunkHits > 0) removed += removeWarriorsFromClearing(state, c.id, 'knaves', skunkHits, a.dealer, opts);
  let rest = n - skunkHits;
  const acting = knaves.actingCaptain;
  if (rest > 0 && acting && c.captains.includes(acting)) {
    const forest = Object.values(state.forests).find((f) => f.adjacentClearings.includes(c.id));
    if (forest) {
      c.captains = c.captains.filter((cap) => cap !== acting);
      forest.captains.push(acting);
      rest -= 1;
      removed += 1;
      addLog(state, 'knaves', `Nab! Acting Captain escaped into ${forest.name}.`);
    }
  }
  if (rest > 0) removed += removeWarriorsFromClearing(state, c.id, 'knaves', rest, a.dealer, opts);
  return removed;
}

/** 17.2.5 Peacekeepers / 16.2.2.Ia Enclave Defense warriors take hits after the defender's own warriors. */
function takeExtraDefenderHits(state: GameState, battle: BattleContext, a: BattleHitAssignment): 'paused' | 'done' {
  if (!a.defenderSide || a.target !== battle.defender) return 'done';
  const c = clearingOf(state, battle);
  const pools = extraDefenders(state, battle).filter((f) => (c.warriors[f] ?? 0) > 0);
  if (pools.length === 0) return 'done';
  if (pools.length === 1) {
    a.hits -= removeExtraDefenders(state, battle, a, pools[0]!, a.hits);
    return 'done';
  }
  // 16.2.2.Ib: the Diaspora chooses the combination of Council and Enclave Defense warriors.
  const [first, second] = pools as [FactionId, FactionId];
  const n1 = c.warriors[first] ?? 0;
  const n2 = c.warriors[second] ?? 0;
  const lo = Math.max(0, a.hits - n2);
  const hi = Math.min(a.hits, n1);
  const options: Option[] = [];
  for (let k = hi; k >= lo; k--) {
    options.push({ key: `split:${k}`, label: `${k} hit(s) on ${short(first)}, ${Math.min(a.hits - k, n2)} on ${short(second)}` });
  }
  const choice = ask(state, battle, {
    kind: 'extraSplit',
    faction: battle.defender,
    text: `Choose how ${a.hits} hit(s) are split between ${short(first)} and ${short(second)} warriors defending with you (16.2.2.Ib).`,
    options,
    defaultChoice: options[0]!.key,
  });
  if (choice === null) return 'paused';
  applyChoice(state, battle, 'extraSplit', battle.defender, choice);
  return 'done';
}

function removeExtraDefenders(state: GameState, battle: BattleContext, a: BattleHitAssignment, f: FactionId, n: number): number {
  if (n <= 0) return 0;
  return removeWarriorsFromClearing(state, battle.clearingId, f, n, a.dealer, { isDefendingInBattle: true, inBattle: true });
}

type Piece = { kind: 'b'; b: BuildingInstance } | { kind: 't'; t: TokenInstance };

function piecesOf(c: ClearingState, faction: FactionId): Piece[] {
  return [
    ...c.tokens.filter((t) => t.owner === faction && t.type !== 'scorched_earth').map((t) => ({ kind: 't' as const, t })),
    ...c.buildings.filter((b) => b.owner === faction).map((b) => ({ kind: 'b' as const, b })),
  ];
}

function pieceKey(p: Piece): string {
  return p.kind === 'b' ? `b:${p.b.id}` : `t:${p.t.id}`;
}

function pieceGroup(p: Piece): string {
  if (p.kind === 'b') return `b|${p.b.type}|${p.b.waystationBack ?? ''}`;
  const t = p.t;
  return `t|${t.type}|${t.plotType ?? ''}|${t.faceUp ? 1 : 0}|${t.relic ? `${t.relic.type}${t.relic.value}` : ''}`;
}

/** One hit on a building or token (all warriors are gone). 'none' = nothing left to remove. */
function takePieceHit(state: GameState, battle: BattleContext, a: BattleHitAssignment): 'paused' | 'removed' | 'none' {
  const c = clearingOf(state, battle);
  const pieces = piecesOf(c, a.target);
  if (pieces.length === 0) return 'none';

  // One representative per distinct kind of piece.
  const groups: Piece[] = [];
  const seen = new Set<string>();
  for (const p of pieces) {
    const g = pieceGroup(p);
    if (!seen.has(g)) {
      seen.add(g);
      groups.push(p);
    }
  }

  const owner = state.players[a.target]!;
  let choice: string | null;
  if (owner.seatKind === 'bot') {
    // RB 1.2.1: all tokens before buildings; random among the types it could remove.
    const tokens = groups.filter((p) => p.kind === 't');
    const pool = tokens.length > 0 ? tokens : groups;
    const [idx, next] = rngInt(state.rngState, pool.length);
    state.rngState = next;
    choice = pieceKey(pool[idx]!);
  } else if (groups.length === 1 || a.hits >= pieces.length) {
    // No real choice: one kind of piece left, or every piece will be removed anyway.
    choice = pieceKey(defaultPiece(groups));
  } else {
    choice = ask(state, battle, {
      kind: 'removePiece',
      faction: a.target,
      text: `${short(a.dealer)} hits your pieces in clearing ${c.id}: choose a building or token to remove (${a.hits} hit(s) left).`,
      options: groups.map((p) => ({ key: pieceKey(p), label: `Remove ${pieceLabel(p)}` })),
      defaultChoice: pieceKey(defaultPiece(groups)),
    });
  }
  if (choice === null) return 'paused';
  applyChoice(state, battle, 'removePiece', a.target, choice);
  return 'removed';
}

/** AI default: tokens other than the keep, then buildings, then the keep. */
function defaultPiece(groups: Piece[]): Piece {
  return (
    groups.find((p) => p.kind === 't' && p.t.type !== 'keep') ??
    groups.find((p) => p.kind === 'b') ??
    groups[0]!
  );
}

function removePieceByKey(state: GameState, battle: BattleContext, a: BattleHitAssignment, key: string): void {
  const c = clearingOf(state, battle);
  const id = key.slice(2);
  let owner: FactionId | null = null;
  if (key.startsWith('b:')) {
    const idx = c.buildings.findIndex((b) => b.id === id && b.owner === a.target);
    if (idx < 0) throw new Error('That building is not in the clearing of battle.');
    owner = c.buildings[idx]!.owner;
    removeBuildingFromClearing(state, c.id, idx, battle.instigator ?? a.dealer, true);
  } else {
    const idx = c.tokens.findIndex((t) => t.id === id && t.owner === a.target);
    if (idx < 0) throw new Error('That token is not in the clearing of battle.');
    owner = c.tokens[idx]!.owner;
    removeTokenFromClearing(state, c.id, idx, battle.instigator ?? a.dealer, { inBattle: true });
  }
  if (owner && areEnemies(state, a.dealer, owner)) {
    if (a.dealer === battle.attacker) battle.removedByAttacker = (battle.removedByAttacker ?? 0) + 1;
    else battle.removedByDefender = (battle.removedByDefender ?? 0) + 1;
  }
}

/** 9.2.7 / 9.2.9.IId: the Vagabond damages items, or removes Allied warriors he battles with. */
function vagabondTakesHits(state: GameState, battle: BattleContext, a: BattleHitAssignment): 'paused' | 'done' {
  const vb = state.players[a.target]!;
  const c = clearingOf(state, battle);

  if ((a.phase ?? 'warriors') === 'warriors') {
    const ally = battle.alliedFactionWithVagabond;
    const allyW = ally && a.target === battle.attacker ? c.warriors[ally] ?? 0 : 0;
    if (ally && allyW > 0) {
      const undamaged = vb.vagabondItems.filter((it) => !it.damaged).length;
      const hi = Math.min(allyW, a.hits);
      // Default: save as many items as possible without the ally turning Hostile.
      let best = 0;
      for (let k = hi; k >= 0; k--) {
        const items = Math.min(a.hits - k, undamaged);
        if ((battle.alliedHitsTaken ?? 0) + k <= (battle.vagabondItemsDamagedInBattle ?? 0) + items) {
          best = k;
          break;
        }
      }
      const options: Option[] = [];
      for (let k = 0; k <= hi; k++) {
        options.push({ key: `ally:${k}`, label: `${k} hit(s) on ${short(ally)} warriors, ${a.hits - k} on items` });
      }
      const choice = ask(state, battle, {
        kind: 'allySplit',
        faction: a.target,
        text: `You take ${a.hits} hit(s). How many are taken by Allied ${short(ally)} warriors? (If more hits are taken by Allied warriors than by items this battle, they become Hostile.)`,
        options,
        defaultChoice: `ally:${best}`,
      });
      if (choice === null) return 'paused';
      applyChoice(state, battle, 'allySplit', a.target, choice);
    }
    a.phase = 'items';
  }

  while (a.hits > 0) {
    const undamaged = vb.vagabondItems.filter((it) => !it.damaged);
    if (undamaged.length === 0) {
      addLog(state, a.target, `${short(a.target)} has no undamaged items left and ignores ${a.hits} hit(s).`);
      a.hits = 0;
      break;
    }
    const groups: typeof undamaged = [];
    const seen = new Set<string>();
    for (const it of undamaged) {
      const g = `${it.type}|${it.exhausted ? 1 : 0}`;
      if (!seen.has(g)) {
        seen.add(g);
        groups.push(it);
      }
    }
    // Default: exhausted items before unexhausted ones (also the Vagabot rule, RB 7.2.5).
    const def = groups.find((it) => it.exhausted) ?? groups[0]!;
    let choice: string | null;
    if (vb.seatKind === 'bot' || groups.length === 1 || a.hits >= undamaged.length) {
      choice = `item:${def.id}`;
    } else {
      choice = ask(state, battle, {
        kind: 'damageItem',
        faction: a.target,
        text: `${short(a.dealer)} hits you in clearing ${c.id}: choose an item to damage (${a.hits} hit(s) left).`,
        options: groups.map((it) => ({ key: `item:${it.id}`, label: `Damage ${it.type}${it.exhausted ? ' (exhausted)' : ''}` })),
        defaultChoice: `item:${def.id}`,
      });
    }
    if (choice === null) return 'paused';
    applyChoice(state, battle, 'damageItem', a.target, choice);
  }
  return 'done';
}

/** 17.6.1.I Banish: defending warriors hit move to the Council's single destination; other hits are lost. */
function resolveBanishHits(state: GameState, battle: BattleContext, a: BattleHitAssignment): void {
  const c = clearingOf(state, battle);
  const def = a.target;
  let hits = a.hits;
  a.hits = 0;
  if (isVagabond(def)) {
    addLog(state, 'council', 'Banish: the Vagabond is not a warrior and cannot be banished.');
    return;
  }
  const dest =
    battle.banishDestinationId ??
    getAdjacentClearings(state, c.id, def)
      .sort((x, y) => x - y)
      .find((id) => canMoveBetween(state, def, c.id, id, { ignoreRule: true }));
  if (dest === undefined) {
    addLog(state, 'council', `Banish: no clearing to banish ${short(def)} warriors to.`);
    return;
  }
  // Regular warriors (the warlord cannot be banished, 17.6.1.Ia), then Knaves captains, then Enclave Defense.
  const regular = Math.min(c.warriors[def] ?? 0, hits);
  if (regular > 0) {
    moveWarriors(state, def, c.id, dest, regular, { reason: 'Banish' });
    hits -= regular;
  }
  if (def === 'knaves') {
    const destC = state.clearings[dest]!;
    while (hits > 0 && c.captains.length > 0) {
      destC.captains.push(c.captains.pop()!);
      hits -= 1;
      addLog(state, 'council', `Banish: a Knaves Captain was forced to clearing ${dest}.`);
    }
  }
  const holder = enclaveDefender(state, battle);
  if (holder && hits > 0) {
    const n = Math.min(c.warriors[holder] ?? 0, hits);
    if (n > 0) moveWarriors(state, holder, c.id, dest, n, { reason: 'Banish' });
  }
}

// ---------------------------------------------------------------------------
// Applying decisions
// ---------------------------------------------------------------------------

function applyChoice(state: GameState, battle: BattleContext, kind: BattleChoiceKind, faction: FactionId, choice: string): void {
  const c = clearingOf(state, battle);
  const p = state.players[faction]!;
  const shiftEffect = () => battle.effectQueue?.shift();

  switch (kind) {
    case 'swiftStrike': {
      if (choice !== 'use') {
        shiftEffect();
        return;
      }
      const sword = p.vagabondItems.find((it) => it.type === 'sword' && !it.exhausted && !it.damaged);
      if (!sword) throw new Error('Swift Strike needs an unexhausted, undamaged sword (V.9.2).');
      sword.exhausted = true;
      if (faction === battle.attacker) battle.attackerExtraHits += 1;
      else battle.defenderExtraHits += 1;
      battle.swiftStrikesUsed = { ...(battle.swiftStrikesUsed ?? {}), [faction]: (battle.swiftStrikesUsed?.[faction] ?? 0) + 1 };
      addLog(state, faction, `Swift Strike: ${short(faction)} exhausted a sword for an extra hit.`);
      return; // re-offered until declined or no sword is left
    }
    case 'ambush': {
      if (choice === 'decline') {
        battle.step = 'beforeRoll';
        return;
      }
      const idx = p.hand.indexOf(choice);
      if (idx < 0) throw new Error('That Ambush card is not in your hand (4.3.1).');
      p.hand.splice(idx, 1);
      battle.defenderAmbushed = choice;
      battle.step = 'foilAmbush';
      addLog(state, faction, `${short(faction)} played ${ALL_CARDS[choice]?.name ?? 'Ambush!'} in clearing ${battle.clearingId}!`);
      return;
    }
    case 'foil': {
      if (choice !== 'decline') {
        const idx = p.hand.indexOf(choice);
        if (idx < 0) throw new Error('That Ambush card is not in your hand (4.3.1.I).');
        p.hand.splice(idx, 1);
        discardCard(state, choice);
        if (battle.defenderAmbushed) discardCard(state, battle.defenderAmbushed);
        battle.defenderAmbushed = undefined;
        addLog(state, faction, `${short(faction)} foiled the Ambush with ${ALL_CARDS[choice]?.name ?? 'Ambush!'}!`);
        battle.step = 'beforeRoll';
        return;
      }
      // 4.3.1.II: the defender deals two hits immediately.
      const hits = applyFirstHitIgnore(state, battle, battle.attacker, 2);
      battle.hitQueue = hits > 0 ? [{ target: battle.attacker, dealer: battle.defender, hits, defenderSide: false, ambush: true }] : [];
      battle.step = 'ambushHits';
      return;
    }
    case 'bitter': {
      if (choice === 'done') {
        shiftEffect();
        return;
      }
      const cid = Number(choice.slice(4));
      const src = state.clearings[cid];
      const idx = src ? src.tokens.findIndex((t) => t.type === 'mob' && t.owner === 'hundreds') : -1;
      if (!src || idx < 0) throw new Error('No mob to remove there (14.7.1).');
      removeTokenFromClearing(state, cid, idx, 'hundreds', { inBattle: true });
      c.warriors.hundreds = (c.warriors.hundreds ?? 0) + 1;
      p.warriorsInSupply -= 1;
      addLog(state, 'hundreds', `Bitter: removed the mob in clearing ${cid} to place 1 warrior in clearing ${c.id}.`);
      return; // offered again until 'done'
    }
    case 'arbiterEnlist': {
      shiftEffect();
      if (choice !== 'enlist') return;
      const arb = enlistableArbiter(state, battle);
      if (!arb) return;
      battle.arbiterEnlisted = true;
      battle.arbiterFaction = arb;
      scoreVp(state, arb, 1, 'Protector (enlisted by defender)');
      addLog(state, faction, `${short(faction)} enlisted the Arbiter (${short(arb)}) to defend clearing ${c.id}.`);
      return;
    }
    case 'brutalTactics':
      shiftEffect();
      if (choice === 'use') {
        battle.attackerExtraHits += 1;
        scoreVp(state, battle.defender, 1, 'Brutal Tactics');
        addLog(state, faction, `${short(faction)} used Brutal Tactics for an extra hit.`);
      }
      return;
    case 'sappers': {
      shiftEffect();
      if (choice !== 'use') return;
      const card = craftedCard(p, 'sappers');
      if (!card) return;
      p.playArea.splice(p.playArea.indexOf(card), 1);
      discardCard(state, card);
      battle.defenderExtraHits += 1;
      addLog(state, faction, `${short(faction)} discarded Sappers for an extra hit!`);
      return;
    }
    case 'armorers': {
      shiftEffect();
      if (choice !== 'use') return;
      const card = craftedCard(p, 'armorers');
      if (!card) return;
      p.playArea.splice(p.playArea.indexOf(card), 1);
      discardCard(state, card);
      if (faction === battle.attacker) battle.defenderRolledHits = 0;
      else battle.attackerRolledHits = 0;
      addLog(state, faction, `${short(faction)} discarded Armorers to ignore all rolled hits taken!`);
      return;
    }
    case 'partisans': {
      shiftEffect();
      if (choice !== 'use') return;
      const part = partisansCard(state, battle, faction);
      if (!part) return;
      if (faction === battle.attacker) battle.attackerExtraHits += 1;
      else battle.defenderExtraHits += 1;
      // Forced discard: bird cards count as the prompted (non-matching) suits (2.1.1.I).
      const discards = p.hand.filter((cid) => ALL_CARDS[cid]?.suit !== part.suit);
      p.hand = p.hand.filter((cid) => ALL_CARDS[cid]?.suit === part.suit);
      for (const cid of discards) discardCard(state, cid);
      addLog(state, faction, `${short(faction)} used ${ALL_CARDS[part.id]?.name ?? 'Partisans'} for an extra hit and discarded ${discards.length} card(s).`);
      return;
    }
    case 'knavesArbiter':
      shiftEffect();
      if (choice === 'use') {
        battle.attackerExtraHits += 1;
        battle.defenderExtraHits += 1;
        addLog(state, 'knaves', 'Arbiter Captain: took 1 extra hit to deal 1 extra hit.');
      }
      return;
    case 'knavesJailor':
      shiftEffect();
      if (choice === 'use') {
        battle.attackerHitReduction = (battle.attackerHitReduction ?? 0) + 1;
        battle.defenderRolledHits = Math.max(0, (battle.defenderRolledHits ?? 0) - 1);
        addLog(state, 'knaves', 'Jailor Captain: dealt 1 less hit to ignore 1 rolled hit.');
      }
      return;
    case 'extraSplit': {
      const a = battle.hitQueue?.[0];
      if (!a) return;
      const pools = extraDefenders(state, battle).filter((f) => (c.warriors[f] ?? 0) > 0);
      const k = Number(choice.slice(6));
      const [first, second] = pools as [FactionId, FactionId | undefined];
      const removedFirst = removeExtraDefenders(state, battle, a, first, k);
      const removedSecond = second ? removeExtraDefenders(state, battle, a, second, a.hits - k) : 0;
      a.hits -= removedFirst + removedSecond;
      a.phase = 'pieces';
      return;
    }
    case 'removePiece': {
      const a = battle.hitQueue?.[0];
      if (!a) return;
      removePieceByKey(state, battle, a, choice);
      a.hits -= 1;
      return;
    }
    case 'allySplit': {
      const a = battle.hitQueue?.[0];
      const ally = battle.alliedFactionWithVagabond;
      if (!a || !ally) return;
      const k = Number(choice.slice(5));
      if (k > 0) {
        const removed = removeWarriorsFromClearing(state, c.id, ally, k, a.dealer, { inBattle: true });
        battle.alliedHitsTaken = (battle.alliedHitsTaken ?? 0) + removed;
        a.hits -= removed;
        addLog(state, a.target, `${short(a.target)} took ${removed} hit(s) with Allied ${short(ally)} warriors.`);
      }
      a.phase = 'items';
      return;
    }
    case 'damageItem': {
      const a = battle.hitQueue?.[0];
      if (!a) return;
      const n = damageVagabondItems(state, a.target, 1, [choice.slice(5)]);
      battle.vagabondItemsDamagedInBattle = (battle.vagabondItemsDamagedInBattle ?? 0) + n;
      a.hits -= 1;
      return;
    }
    case 'loot': {
      const item = choice.slice(5);
      const def = state.players[battle.defender]!;
      const idx = def.craftedItems.indexOf(item as never);
      if (idx < 0) throw new Error('That item is not in the defender\'s Crafted Items box (14.2.5).');
      def.craftedItems.splice(idx, 1);
      // 14.2.4 Hoard rules (duplicates, overflow choice) live in gainItemForFaction.
      gainItemForFaction(state, 'hundreds', item as ItemType, 0);
      addLog(state, 'hundreds', `Looters! Hundreds took ${item} from ${short(battle.defender)}.`);
      battle.step = 'end';
      return;
    }
    default:
      return;
  }
}
