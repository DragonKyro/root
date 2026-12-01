// Landmarks (Law Appendix L, A.5; Homeland suited landmarks; the Tower and Ferry of the
// Underworld maps). Placement during setup, the `useLandmark` action and landmark prompts.
// Passive effects live where they apply: Lost City / suited landmark suits (getClearingSuits),
// Elder Treetop slot (openBuildingSlots), Legendary Forge VP (gainItemForFaction), the Tower
// (finishPlayerTurn), Ferry & Foxburrow movement (canMoveBetween / takeFerry), Mousehold
// (removeWarriorsFromClearing → mouseholdAfterRemoval).
import { ALL_CARDS, FACTIONS, LANDMARK_DEFS } from './cards';
import { canInitiateBattle, startBattle } from './combat';
import {
  addLog,
  canPlaceInClearing,
  cardMatchesSuit,
  discardCard,
  getAdjacentClearings,
  getClearingSuits,
  hasFactionPieceInClearing,
} from './rules';
import type { Action, FactionId, GameState, LandmarkId, PendingPrompt, PlayerState } from './types';

const SUITED: Partial<Record<LandmarkId, 'fox' | 'rabbit' | 'mouse'>> = { foxburrow: 'fox', rabbittown: 'rabbit', mousehold: 'mouse' };

function landmarkClearing(state: GameState, lm: LandmarkId): number | null {
  const c = Object.values(state.clearings).find((cl) => cl.landmarks.includes(lm));
  return c ? c.id : null;
}

/**
 * A.5.3 placement options for a dealt landmark. The landmark cards' own setup text is not part of
 * the rules documents, so the engine uses the general rule: any clearing without a landmark
 * (the Ferry: a clearing on the river — on the Lake, a coastal clearing). Defaults keep the
 * printed Tower/Ferry spot, put suited landmarks in a matching clearing, and others centrally.
 */
export function landmarkSetupChoices(state: GameState, lm: LandmarkId): { options: number[]; defaultChoice: number | null } {
  const current = landmarkClearing(state, lm);
  const clearings = Object.values(state.clearings).filter((c) => c.id >= 1);
  let options = clearings.filter((c) => c.landmarks.length === 0 || c.id === current).map((c) => c.id);
  if (lm === 'ferry') {
    options = options.filter((id) => (state.mapId === 'lake' ? state.clearings[id]!.isCoastal : state.clearings[id]!.isRiver));
  }
  const central = [...options].sort((a, b) => {
    const ca = state.clearings[a]!;
    const cb = state.clearings[b]!;
    return (
      Number(ca.isCorner) - Number(cb.isCorner) ||
      getAdjacentClearings(state, b).length - getAdjacentClearings(state, a).length ||
      ca.priority - cb.priority
    );
  });
  let def: number | null = current ?? null;
  const suit = SUITED[lm];
  if (def === null && suit) def = central.find((id) => getClearingSuits(state, id).includes(suit)) ?? null;
  if (def === null) def = central[0] ?? null;
  return { options, defaultChoice: def };
}

/** Put a landmark in a clearing (moving it if it is already on the map) and run its setup. */
export function placeLandmark(state: GameState, lm: LandmarkId, clearingId: number, byFaction: FactionId): void {
  const c = state.clearings[clearingId];
  if (!c) throw new Error(`Clearing ${clearingId} does not exist.`);
  for (const other of Object.values(state.clearings)) other.landmarks = other.landmarks.filter((x) => x !== lm);
  c.landmarks.push(lm);
  switch (lm) {
    case 'tower':
      state.passClearingId = clearingId;
      break;
    case 'ferry':
      state.ferryClearingId = clearingId;
      break;
    case 'lostCity':
      state.lostCityClearingId = clearingId;
      break;
    case 'legendaryForge':
      state.legendaryForgeClearingId = clearingId;
      break;
    case 'elderTreetop':
      state.elderTreetopClearingId = clearingId;
      break;
    case 'blackMarket':
      state.blackMarketClearingId = clearingId;
      // The Black Market holds three face-down cards from the shared deck.
      if (state.blackMarketCards.length === 0) state.blackMarketCards = state.deck.splice(0, 3);
      break;
    default:
      break;
  }
  addLog(state, byFaction, `${FACTIONS[byFaction].shortName} set up ${LANDMARK_DEFS[lm].name} in clearing ${clearingId}.`);
}

function turnKey(state: GameState): string {
  return `${state.turnNumber}:${state.activePlayerIndex}`;
}

/** Why `faction` cannot use `lm` right now (null = it can). Used by the action handler and the UI. */
export function landmarkUseProblem(state: GameState, faction: FactionId, lm: LandmarkId): string | null {
  const p = state.players[faction];
  if (!p) return 'Unknown faction.';
  const cid = landmarkClearing(state, lm);
  if (cid === null) return `${LANDMARK_DEFS[lm]?.name ?? lm} is not on the map.`;
  if (lm !== 'blackMarket' && lm !== 'rabbittown') {
    return lm === 'ferry' || lm === 'foxburrow'
      ? `${LANDMARK_DEFS[lm].name} is used while moving (take a move with it).`
      : `${LANDMARK_DEFS[lm].name} has no action; its effect is automatic.`;
  }
  if (state.phase !== 'playing' || state.factions[state.activePlayerIndex] !== faction) return 'Only on your turn.';
  if (state.turnPhase !== 'daylight') return `${LANDMARK_DEFS[lm].name} is used in Daylight.`;
  if (state.landmarkUses?.[lm] === turnKey(state)) return `${LANDMARK_DEFS[lm].name} was already used this turn.`;
  if (p.seatKind === 'bot') return 'Bots do not hold cards (RB 2.8.1).';
  if (lm === 'blackMarket') {
    if (!hasFactionPieceInClearing(state, faction, cid)) return `You need a piece in clearing ${cid} (the Black Market).`;
    if (state.blackMarketCards.length === 0) return 'The Black Market is empty.';
    if (p.hand.length === 0) return 'You have no card to swap.';
  }
  if (lm === 'rabbittown' && !p.hand.some((id) => ALL_CARDS[id] && cardMatchesSuit(ALL_CARDS[id]!.suit, 'rabbit'))) {
    return 'Rabbittown needs a rabbit card to spend.';
  }
  return null;
}

/** Phase window (engine hasOptionalWindowActions): a landmark action is available to `faction` now. */
export function landmarkHasOptionalWindow(state: GameState, faction: FactionId): boolean {
  if (state.blackMarketClearingId === null && !Object.values(state.clearings).some((c) => c.landmarks.includes('rabbittown'))) return false;
  return landmarkUseProblem(state, faction, 'blackMarket') === null || landmarkUseProblem(state, faction, 'rabbittown') === null;
}

/** Number of warriors Rabbittown would place for `faction`: one per other rabbit clearing with its pieces. */
export function rabbittownWarriors(state: GameState, faction: FactionId): number {
  const rt = landmarkClearing(state, 'rabbittown');
  if (rt === null) return 0;
  return Object.values(state.clearings).filter(
    (c) => c.id !== rt && c.id >= 1 && getClearingSuits(state, c.id).includes('rabbit') && hasFactionPieceInClearing(state, faction, c.id),
  ).length;
}

/** engine applyAction case 'useLandmark'. */
export function applyUseLandmark(state: GameState, action: Extract<Action, { type: 'useLandmark' }>, p: PlayerState): void {
  const problem = landmarkUseProblem(state, action.faction, action.landmark);
  if (problem) throw new Error(problem);
  const cid = landmarkClearing(state, action.landmark)!;
  if (action.landmark === 'blackMarket') {
    // Once per turn in Daylight: swap a card from your hand with one of the face-down Black Market cards.
    const idx = action.swapIndex ?? 0;
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.blackMarketCards.length) throw new Error('Choose one of the Black Market cards.');
    const give = action.cardId ?? '';
    const h = p.hand.indexOf(give);
    if (h < 0) throw new Error('Swap a card from your hand.');
    const take = state.blackMarketCards[idx]!;
    p.hand.splice(h, 1, take);
    state.blackMarketCards[idx] = give;
    state.landmarkUses = { ...state.landmarkUses, blackMarket: turnKey(state) };
    addLog(state, action.faction, `${FACTIONS[action.faction].shortName} swapped a card at the Black Market.`);
    return;
  }
  // Rabbittown: spend a rabbit card, place 1 warrior per other rabbit clearing with your pieces, then battle there.
  const card = action.cardId ?? p.hand.find((id) => ALL_CARDS[id]?.suit === 'rabbit') ?? p.hand.find((id) => ALL_CARDS[id]?.suit === 'bird');
  if (!card || !p.hand.includes(card) || !cardMatchesSuit(ALL_CARDS[card]!.suit, 'rabbit')) throw new Error('Spend a rabbit card (birds are wild) for Rabbittown.');
  // (applyAction works on a copy: an illegal battle below throws and undoes the whole action.)
  p.hand.splice(p.hand.indexOf(card), 1);
  discardCard(state, card);
  state.landmarkUses = { ...state.landmarkUses, rabbittown: turnKey(state) };
  const want = rabbittownWarriors(state, action.faction);
  const placed = canPlaceInClearing(state, action.faction, cid) ? Math.max(0, Math.min(want, p.warriorsInSupply)) : 0;
  if (placed > 0) {
    const c = state.clearings[cid]!;
    c.warriors[action.faction] = (c.warriors[action.faction] ?? 0) + placed;
    p.warriorsInSupply -= placed;
  }
  addLog(state, action.faction, `Rabbittown: ${FACTIONS[action.faction].shortName} spent ${ALL_CARDS[card]!.name} and placed ${placed} warrior(s) in clearing ${cid}.`);
  if (action.defender) {
    if (!canInitiateBattle(state, action.faction, action.defender, cid)) {
      throw new Error(`You cannot battle ${FACTIONS[action.defender]?.shortName ?? action.defender} in Rabbittown.`);
    }
    startBattle(state, cid, action.faction, action.defender);
  }
}

/** handlePromptAnswer route for landmark prompts ('landmarkMousehold'). */
export function answerLandmarkPrompt(state: GameState, prompt: PendingPrompt, choice: string): void {
  if (prompt.kind !== 'landmarkMousehold') throw new Error(`No handler for prompt "${prompt.kind}".`);
  if (choice !== 'place') return;
  const faction = prompt.faction;
  const p = state.players[faction]!;
  const mh = landmarkClearing(state, 'mousehold');
  if (mh === null || !canPlaceInClearing(state, faction, mh)) return;
  const n = Math.max(0, Math.min(prompt.count ?? 0, p.warriorsInSupply));
  if (n === 0) return;
  const c = state.clearings[mh]!;
  c.warriors[faction] = (c.warriors[faction] ?? 0) + n;
  p.warriorsInSupply -= n;
  addLog(state, faction, `Mousehold: ${n} ${FACTIONS[faction].shortName} warrior(s) placed at Mousehold.`);
}
