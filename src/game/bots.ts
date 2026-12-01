// Law of Rootbotics (Clockwork Expansion 1 & 2) automated bot turn executor.
import {
  ALL_CARDS,
  ALLIANCE_SYMPATHY_VP,
  EYRIE_ROOST_VP,
  FACTIONS,
  LIZARD_GARDEN_SCORE_VP,
  MARQUISE_RECRUITER_VP,
  MARQUISE_SAWMILL_VP,
  MARQUISE_WORKSHOP_VP,
} from './cards';
import { canInitiateBattle, startBattle } from './combat';
import { rngInt } from './rng';
import {
  addLog,
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  countFactionPiecesInClearing,
  countFactionWarriorsInClearing,
  discardCard,
  gainItemForFaction,
  getAdjacentClearings,
  getClearingBaseSuit,
  getClearingRuler,
  openBuildingSlots,
  removeAllEnemyPiecesInClearing,
  removeTokenFromClearing,
  scoreVp,
  triggerEyrieTurmoil,
  triggerOutrage,
} from './rules';
import type { BaseSuit, CardDef, DecreeColumn, FactionId, GameState } from './types';

function drawBotOrderCard(state: GameState): CardDef | null {
  if (state.deck.length === 0) {
    state.deck = [...state.discardPile, ...state.pondPile];
    state.discardPile = [];
    state.pondPile = [];
  }
  const cid = state.deck.shift();
  return cid ? ALL_CARDS[cid] ?? null : null;
}

function botCraftOrderIfAvailable(state: GameState, faction: FactionId, card: CardDef): void {
  // Law of Rootbotics 1.1: Bots craft items without activating crafting pieces, scoring 1 VP.
  if (card.craftItem && state.itemSupply[card.craftItem] > 0) {
    state.itemSupply[card.craftItem] -= 1;
    gainItemForFaction(state, faction, card.craftItem, 1);
    addLog(state, faction, `${FACTIONS[faction].shortName} (Bot) crafted ${card.craftItem} from order card ${card.name} (+1 VP).`);
  }
}

function clearingsByPriority(state: GameState, ascending = true): number[] {
  const list = Object.values(state.clearings).map((c) => c.id);
  list.sort((a, b) => {
    // Law of Rootbotics 12.2.2: The Pass wins all priority tiebreakers
    if (state.passClearingId === a) return -1;
    if (state.passClearingId === b) return 1;
    const pa = state.clearings[a]!.priority;
    const pb = state.clearings[b]!.priority;
    return ascending ? pa - pb : pb - pa;
  });
  return list;
}

function countEnemyPiecesInClearing(state: GameState, clearingId: number, botFaction: FactionId): number {
  let total = 0;
  for (const f of state.factions) {
    if (f !== botFaction && areEnemies(state, botFaction, f)) {
      total += countFactionPiecesInClearing(state, clearingId, f);
    }
  }
  return total;
}

function pickBotDefenderInClearing(state: GameState, clearingId: number, botFaction: FactionId): FactionId | null {
  const candidates = state.factions.filter(
    (f) => f !== botFaction && areEnemies(state, botFaction, f) && canInitiateBattle(state, botFaction, f, clearingId),
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const pa = countFactionPiecesInClearing(state, clearingId, a);
    const pb = countFactionPiecesInClearing(state, clearingId, b);
    if (pb !== pa) return pb - pa;
    const vpa = state.players[a]?.vp ?? 0;
    const vpb = state.players[b]?.vp ?? 0;
    return vpb - vpa;
  });
  return candidates[0]!;
}

/**
 * Execute a full automated Clockwork Bot turn for `faction` when its seatKind === 'bot'.
 */
export function runClockworkBotPhase(state: GameState, faction: FactionId): void {
  const p = state.players[faction];
  if (!p) return;

  switch (faction) {
    case 'marquise':
      runMechanicalMarquise2(state);
      break;
    case 'eyrie':
      runElectricEyrie(state);
      break;
    case 'alliance':
      runAutomatedAlliance(state);
      break;
    case 'vagabond':
    case 'vagabond2':
      runVagabot(state, faction);
      break;
    case 'lizard':
      runLogicalLizards(state);
      break;
    case 'riverfolk':
      runRiverfolkRobots(state);
      break;
    case 'duchy':
      runDrillbitDuchy(state);
      break;
    case 'corvid':
      runCogwheelCorvids(state);
      break;
    default:
      break;
  }
}

function runMechanicalMarquise2(state: GameState): void {
  const p = state.players.marquise;
  const order = drawBotOrderCard(state);
  if (!order) return;

  addLog(state, 'marquise', `Mechanical Marquise 2.0 revealed order card: ${order.name} (${order.suit}).`);
  botCraftOrderIfAvailable(state, 'marquise', order);

  const isEscalated = order.suit === 'bird';
  const orderedClearings = clearingsByPriority(state, true).filter((cid) =>
    isEscalated ? true : cardMatchesClearing(state, order.suit, cid, true),
  );

  // 4.5.1 / 4.7.1 Battle in each ordered clearing
  for (const cid of orderedClearings) {
    const def = pickBotDefenderInClearing(state, cid, 'marquise');
    if (def && !state.activeBattle) {
      startBattle(state, cid, 'marquise', def);
    }
  }

  // 4.5.2 / 4.7.2 Recruit 4 warriors
  const ruledOrdered = orderedClearings.filter(
    (cid) => getClearingRuler(state, cid) === 'marquise' && canPlaceInClearing(state, 'marquise', cid),
  );
  if (ruledOrdered.length > 0) {
    for (let i = 0; i < 4 && p.warriorsInSupply > 0; i++) {
      const targetCid = ruledOrdered[i % ruledOrdered.length]!;
      const c = state.clearings[targetCid]!;
      c.warriors.marquise = (c.warriors.marquise ?? 0) + 1;
      p.warriorsInSupply -= 1;
    }
  }

  // 4.5.3 / 4.7.3 Build in clearing you rule with most Marquise warriors
  const buildable = clearingsByPriority(state, true)
    .filter((cid) => getClearingRuler(state, cid) === 'marquise' && openBuildingSlots(state.clearings[cid]!, state) > 0 && canPlaceInClearing(state, 'marquise', cid))
    .sort((a, b) => (state.clearings[b]!.warriors.marquise ?? 0) - (state.clearings[a]!.warriors.marquise ?? 0));

  if (buildable.length > 0) {
    const targetCid = buildable[0]!;
    const bType =
      order.suit === 'fox'
        ? 'sawmill'
        : order.suit === 'rabbit'
          ? 'workshop'
          : order.suit === 'mouse'
            ? 'recruiter'
            : p.sawmillsBuilt < 6
              ? 'sawmill'
              : p.recruitersBuilt < 6
                ? 'recruiter'
                : 'workshop';

    const canBuildType =
      (bType === 'sawmill' && p.sawmillsBuilt < 6) ||
      (bType === 'workshop' && p.workshopsBuilt < 6) ||
      (bType === 'recruiter' && p.recruitersBuilt < 6);

    if (canBuildType) {
      state.clearings[targetCid]!.buildings.push({
        id: `mm_bld_${targetCid}_${state.log.length}`,
        owner: 'marquise',
        type: bType,
      });
      if (bType === 'sawmill') p.sawmillsBuilt += 1;
      else if (bType === 'workshop') p.workshopsBuilt += 1;
      else p.recruitersBuilt += 1;
      addLog(state, 'marquise', `Mechanical Marquise 2.0 built a ${bType} in clearing ${targetCid}.`);
    }
  }

  // 4.5.4 Move all but 3 warriors from each ordered clearing
  for (const cid of orderedClearings) {
    const c = state.clearings[cid]!;
    const w = c.warriors.marquise ?? 0;
    if (w > 3) {
      const adj = getAdjacentClearings(state, cid, 'marquise')
        .filter((toId) => canMoveBetween(state, 'marquise', cid, toId))
        .sort((a, b) => countEnemyPiecesInClearing(state, b, 'marquise') - countEnemyPiecesInClearing(state, a, 'marquise'));
      if (adj.length > 0) {
        const destId = adj[0]!;
        const moveCount = w - 3;
        c.warriors.marquise = 3;
        state.clearings[destId]!.warriors.marquise = (state.clearings[destId]!.warriors.marquise ?? 0) + moveCount;
        if (state.clearings[destId]!.tokens.some((t) => t.type === 'sympathy')) {
          triggerOutrage(state, 'marquise', destId, 'moved into');
        }
      }
    }
  }

  // 4.6.1 Evening Score
  const sawVp = MARQUISE_SAWMILL_VP[Math.min(5, Math.max(0, p.sawmillsBuilt - 1))] ?? 1;
  const wrkVp = MARQUISE_WORKSHOP_VP[Math.min(5, Math.max(0, p.workshopsBuilt - 1))] ?? 1;
  const recVp = MARQUISE_RECRUITER_VP[Math.min(5, Math.max(0, p.recruitersBuilt - 1))] ?? 1;
  const eveningVp =
    order.suit === 'fox'
      ? sawVp
      : order.suit === 'rabbit'
        ? wrkVp
        : order.suit === 'mouse'
          ? recVp
          : Math.max(sawVp, wrkVp, recVp);
  scoreVp(state, 'marquise', Math.max(1, eveningVp), 'Mechanical Marquise Evening');
  discardCard(state, order.id);
}

function runElectricEyrie(state: GameState): void {
  const p = state.players.eyrie;
  const order = drawBotOrderCard(state);
  if (!order) return;

  addLog(state, 'eyrie', `Electric Eyrie revealed order card: ${order.name} (${order.suit}).`);
  botCraftOrderIfAvailable(state, 'eyrie', order);

  const colMap: Record<string, DecreeColumn> = {
    fox: 'recruit',
    mouse: 'move',
    rabbit: 'battle',
    bird: 'build',
    frog: 'build',
  };
  const targetCol = colMap[order.suit] ?? 'build';
  p.decree[targetCol].push(order.id);

  // 5.4.4 A New Roost if 0 roosts on map
  if (p.roostsBuilt === 0) {
    const targetCid = clearingsByPriority(state, true).find(
      (cid) => openBuildingSlots(state.clearings[cid]!, state) > 0 && canPlaceInClearing(state, 'eyrie', cid),
    );
    if (targetCid) {
      const c = state.clearings[targetCid]!;
      c.buildings.push({ id: `ee_roost_${targetCid}_${state.log.length}`, owner: 'eyrie', type: 'roost' });
      p.roostsBuilt += 1;
      const wToPlace = Math.min(4, p.warriorsInSupply);
      c.warriors.eyrie = (c.warriors.eyrie ?? 0) + wToPlace;
      p.warriorsInSupply -= wToPlace;
    }
  }

  // 5.5.1 Resolve Decree (Recruit, Move, Battle)
  const suitCols: { col: DecreeColumn; suit: 'fox' | 'mouse' | 'rabbit' | 'bird' }[] = [
    { col: 'recruit', suit: 'fox' },
    { col: 'move', suit: 'mouse' },
    { col: 'battle', suit: 'rabbit' },
    { col: 'build', suit: 'bird' },
  ];

  // Recruit
  for (const { col, suit } of suitCols) {
    const count = p.decree[col].length;
    if (count === 0) continue;
    const roostClearings = clearingsByPriority(state, false).filter(
      (cid) =>
        state.clearings[cid]!.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') &&
        cardMatchesClearing(state, suit, cid, true) &&
        canPlaceInClearing(state, 'eyrie', cid),
    );
    if (roostClearings.length > 0) {
      roostClearings.sort((a, b) => countEnemyPiecesInClearing(state, b, 'eyrie') - countEnemyPiecesInClearing(state, a, 'eyrie'));
      const cid = roostClearings[0]!;
      const placed = Math.min(count, p.warriorsInSupply);
      state.clearings[cid]!.warriors.eyrie = (state.clearings[cid]!.warriors.eyrie ?? 0) + placed;
      p.warriorsInSupply -= placed;
    }
  }

  // Move
  for (const { col, suit } of suitCols) {
    const count = p.decree[col].length;
    if (count === 0) continue;
    const originCandidates = clearingsByPriority(state, true)
      .filter(
        (cid) =>
          getClearingRuler(state, cid) === 'eyrie' &&
          cardMatchesClearing(state, suit, cid, true) &&
          (state.clearings[cid]!.warriors.eyrie ?? 0) > count,
      )
      .sort((a, b) => (state.clearings[b]!.warriors.eyrie ?? 0) - (state.clearings[a]!.warriors.eyrie ?? 0));
    if (originCandidates.length > 0) {
      const fromId = originCandidates[0]!;
      const adj = getAdjacentClearings(state, fromId, 'eyrie').filter((toId) => canMoveBetween(state, 'eyrie', fromId, toId));
      const noRoostAdj = adj.filter((toId) => !state.clearings[toId]!.buildings.some((b) => b.type === 'roost'));
      const destId = (noRoostAdj.length > 0 ? noRoostAdj : adj)[0];
      if (destId) {
        const w = state.clearings[fromId]!.warriors.eyrie ?? 0;
        const moveAmt = Math.max(1, w - count);
        state.clearings[fromId]!.warriors.eyrie = w - moveAmt;
        state.clearings[destId]!.warriors.eyrie = (state.clearings[destId]!.warriors.eyrie ?? 0) + moveAmt;
      }
    }
  }

  // Battle
  for (const { col, suit } of suitCols) {
    const count = p.decree[col].length;
    if (count === 0) continue;
    const battleClearings = clearingsByPriority(state, false).filter(
      (cid) => cardMatchesClearing(state, suit, cid, true) && pickBotDefenderInClearing(state, cid, 'eyrie') !== null,
    );
    if (battleClearings.length > 0) {
      const cid = battleClearings[0]!;
      const def = pickBotDefenderInClearing(state, cid, 'eyrie');
      if (def) startBattle(state, cid, 'eyrie', def);
    }
  }

  // 5.5.2 Build a roost in a clearing you rule with no roost, or fall into Turmoil
  const buildTarget = clearingsByPriority(state, true).find(
    (cid) =>
      getClearingRuler(state, cid) === 'eyrie' &&
      !state.clearings[cid]!.buildings.some((b) => b.type === 'roost') &&
      openBuildingSlots(state.clearings[cid]!, state) > 0 &&
      canPlaceInClearing(state, 'eyrie', cid) &&
      p.roostsBuilt < 7,
  );
  if (buildTarget) {
    state.clearings[buildTarget]!.buildings.push({
      id: `ee_roost_${buildTarget}_${state.log.length}`,
      owner: 'eyrie',
      type: 'roost',
    });
    p.roostsBuilt += 1;
    addLog(state, 'eyrie', `Electric Eyrie built a roost in clearing ${buildTarget}.`);
  } else {
    triggerEyrieTurmoil(state);
  }

  // 5.6 Evening Score
  const vp = EYRIE_ROOST_VP[Math.min(7, p.roostsBuilt)] ?? 0;
  if (vp > 0) scoreVp(state, 'eyrie', vp, 'Electric Eyrie Roosts');
}

function runAutomatedAlliance(state: GameState): void {
  const p = state.players.alliance;
  const order = drawBotOrderCard(state);
  if (!order) return;

  addLog(state, 'alliance', `Automated Alliance revealed order card: ${order.name} (${order.suit}).`);
  botCraftOrderIfAvailable(state, 'alliance', order);

  let revolted = false;
  if (order.suit === 'fox' || order.suit === 'rabbit' || order.suit === 'mouse') {
    if (!p.basesBuilt[order.suit]) {
      const symClearings = clearingsByPriority(state, true)
        .filter(
          (cid) =>
            state.clearings[cid]!.tokens.some((t) => t.type === 'sympathy') &&
            cardMatchesClearing(state, order.suit, cid, false) &&
            openBuildingSlots(state.clearings[cid]!, state) > 0,
        )
        .sort((a, b) => countEnemyPiecesInClearing(state, b, 'alliance') - countEnemyPiecesInClearing(state, a, 'alliance'));
      if (symClearings.length > 0) {
        const cid = symClearings[0]!;
        removeAllEnemyPiecesInClearing(state, cid, 'alliance');
        state.clearings[cid]!.buildings.push({
          id: `aa_base_${cid}_${state.log.length}`,
          owner: 'alliance',
          type: `base_${order.suit}`,
        });
        p.basesBuilt[order.suit] = true;
        revolted = true;
        addLog(state, 'alliance', `Automated Alliance REVOLTED in clearing ${cid}!`);
      }
    }
  }

  const spreadOnce = () => {
    if (p.sympathyPlaced >= 10) {
      scoreVp(state, 'alliance', 5, 'Automated Alliance Full Sympathy');
      return;
    }
    const symClearings = Object.values(state.clearings)
      .filter((c) => c.tokens.some((t) => t.type === 'sympathy'))
      .map((c) => c.id);

    const unsym = clearingsByPriority(state, true).filter(
      (cid) =>
        !state.clearings[cid]!.tokens.some((t) => t.type === 'sympathy') &&
        canPlaceInClearing(state, 'alliance', cid),
    );
    const adjOrdered = unsym.filter(
      (cid) =>
        (symClearings.length === 0 || symClearings.some((s) => getAdjacentClearings(state, s).includes(cid))) &&
        cardMatchesClearing(state, order.suit, cid, true),
    );
    const pool = adjOrdered.length > 0 ? adjOrdered : unsym;
    if (pool.length === 0) return;
    pool.sort((a, b) => countEnemyPiecesInClearing(state, a, 'alliance') - countEnemyPiecesInClearing(state, b, 'alliance'));
    const targetCid = pool[0]!;
    state.clearings[targetCid]!.tokens.push({
      id: `aa_sym_${targetCid}_${state.log.length}`,
      owner: 'alliance',
      type: 'sympathy',
    });
    const baseVp = ALLIANCE_SYMPATHY_VP[p.sympathyPlaced] ?? 1;
    p.sympathyPlaced += 1;
    const hasMartialLaw = state.factions.some(
      (f) => f !== 'alliance' && countFactionWarriorsInClearing(state.clearings[targetCid]!, f) >= 3,
    );
    const awarded = Math.max(0, baseVp - (hasMartialLaw ? 1 : 0));
    if (awarded > 0) scoreVp(state, 'alliance', awarded, 'Spread Sympathy');
  };

  if (!revolted) {
    const times = p.sympathyPlaced <= 4 ? 2 : 1;
    for (let i = 0; i < times; i++) spreadOnce();
  }

  // Daylight: Spread Sympathy once + Surprise Revolt on Bird
  spreadOnce();
  if (order.suit === 'bird') {
    const symClearings = clearingsByPriority(state, true).filter((cid) => {
      const suit = getClearingBaseSuit(state, cid);
      return (
        state.clearings[cid]!.tokens.some((t) => t.type === 'sympathy') &&
        !p.basesBuilt[suit] &&
        openBuildingSlots(state.clearings[cid]!, state) > 0
      );
    });
    if (symClearings.length > 0) {
      const cid = symClearings[0]!;
      const suit = getClearingBaseSuit(state, cid);
      removeAllEnemyPiecesInClearing(state, cid, 'alliance');
      state.clearings[cid]!.buildings.push({
        id: `aa_base_${cid}_${state.log.length}`,
        owner: 'alliance',
        type: `base_${suit}`,
      });
      p.basesBuilt[suit] = true;
      addLog(state, 'alliance', `Automated Alliance SURPRISE REVOLT in clearing ${cid}!`);
    }
  }

  // Evening: Organize & Recruit at bases
  for (const c of Object.values(state.clearings)) {
    const hasBase = c.buildings.some((b) => b.owner === 'alliance');
    if (hasBase) {
      if ((c.warriors.alliance ?? 0) >= 3) {
        p.warriorsInSupply += c.warriors.alliance ?? 0;
        c.warriors.alliance = 0;
        spreadOnce();
      }
      if (p.warriorsInSupply > 0) {
        c.warriors.alliance = (c.warriors.alliance ?? 0) + 1;
        p.warriorsInSupply -= 1;
      }
    }
  }

  discardCard(state, order.id);
}

function runVagabot(state: GameState, faction: FactionId): void {
  const p = state.players[faction];
  const order = drawBotOrderCard(state);
  if (!order) return;

  addLog(state, faction, `${FACTIONS[faction].shortName} (Bot) revealed order card: ${order.name}.`);
  botCraftOrderIfAvailable(state, faction, order);

  const undamaged = p.vagabondItems.filter((it) => !it.damaged);
  if (undamaged.length <= 2) {
    // 7.4.3 Slip to forest and rest
    const firstForest = Object.keys(state.forests)[0] ?? 'F1';
    p.vagabondClearingOrForest = firstForest;
    for (const it of p.vagabondItems) {
      it.damaged = false;
      it.exhausted = false;
    }
    discardCard(state, order.id);
    return;
  }

  // Move to a clearing with enemies or quests and act
  const allClearings = clearingsByPriority(state, true);
  const currentCid = Number(p.vagabondClearingOrForest) || allClearings[0]!;
  const targetCid =
    allClearings.find((cid) => pickBotDefenderInClearing(state, cid, faction) !== null) ?? currentCid;
  p.vagabondClearingOrForest = String(targetCid);

  // Quest score if matching quest
  scoreVp(state, faction, 1, 'Vagabot Quest/Aid');

  const def = pickBotDefenderInClearing(state, targetCid, faction);
  if (def) {
    startBattle(state, targetCid, faction, def);
  }

  // Evening refresh & repair 1 item
  const damagedItem = p.vagabondItems.find((it) => it.damaged);
  if (damagedItem) damagedItem.damaged = false;
  for (const it of p.vagabondItems) it.exhausted = false;

  discardCard(state, order.id);
}

function runLogicalLizards(state: GameState): void {
  const p = state.players.lizard;
  const order = drawBotOrderCard(state);
  if (!order) return;

  botCraftOrderIfAvailable(state, 'lizard', order);
  const targetSuit: BaseSuit =
    order.suit === 'fox' || order.suit === 'rabbit' || order.suit === 'mouse'
      ? order.suit
      : p.outcastSuit;
  p.outcastSuit = targetSuit;

  // Place warriors & gardens in matching clearings
  const matching = clearingsByPriority(state, true).filter((cid) =>
    cardMatchesClearing(state, targetSuit, cid, true),
  );
  for (const cid of matching.slice(0, 2)) {
    const c = state.clearings[cid]!;
    if (p.warriorsInSupply > 0 && canPlaceInClearing(state, 'lizard', cid)) {
      c.warriors.lizard = (c.warriors.lizard ?? 0) + 1;
      p.warriorsInSupply -= 1;
    }
    const gSuit = getClearingBaseSuit(state, cid);
    if (
      getClearingRuler(state, cid) === 'lizard' &&
      openBuildingSlots(c, state) > 0 &&
      p.gardensBuilt[gSuit] < 5 &&
      canPlaceInClearing(state, 'lizard', cid)
    ) {
      c.buildings.push({
        id: `ll_garden_${cid}_${state.log.length}`,
        owner: 'lizard',
        type: `garden_${gSuit}`,
      });
      p.gardensBuilt[gSuit] += 1;
    }
  }

  const vp = LIZARD_GARDEN_SCORE_VP[Math.min(5, p.gardensBuilt[targetSuit])] ?? 0;
  if (vp > 0) scoreVp(state, 'lizard', vp, 'Logical Lizards Gardens');
  discardCard(state, order.id);
}

function runRiverfolkRobots(state: GameState): void {
  const p = state.players.riverfolk;
  const order = drawBotOrderCard(state);
  if (!order) return;

  botCraftOrderIfAvailable(state, 'riverfolk', order);
  const orderedClearings = clearingsByPriority(state, true).filter((cid) =>
    cardMatchesClearing(state, order.suit, cid, true),
  );
  if (orderedClearings.length > 0) {
    const cid = orderedClearings[0]!;
    const c = state.clearings[cid]!;
    const suit = getClearingBaseSuit(state, cid);
    if (!c.tokens.some((t) => t.type.startsWith('tradepost_')) && canPlaceInClearing(state, 'riverfolk', cid)) {
      c.tokens.push({
        id: `rr_tp_${cid}_${state.log.length}`,
        owner: 'riverfolk',
        type: `tradepost_${suit}`,
      });
      scoreVp(state, 'riverfolk', 2, 'Riverfolk Robots Trade Post');
    }
    if (p.warriorsInSupply > 0 && canPlaceInClearing(state, 'riverfolk', cid)) {
      c.warriors.riverfolk = (c.warriors.riverfolk ?? 0) + 1;
      p.warriorsInSupply -= 1;
    }
  }
  discardCard(state, order.id);
}

function runDrillbitDuchy(state: GameState): void {
  const p = state.players.duchy;
  const order = drawBotOrderCard(state);
  if (!order) return;

  botCraftOrderIfAvailable(state, 'duchy', order);
  p.burrowWarriors = Math.min(20, p.burrowWarriors + 2 + p.citadelsBuilt);

  const orderedClearings = clearingsByPriority(state, true).filter((cid) =>
    cardMatchesClearing(state, order.suit, cid, true),
  );
  if (p.burrowWarriors >= 4 && orderedClearings.length > 0) {
    const cid = orderedClearings[0]!;
    const c = state.clearings[cid]!;
    if (canPlaceInClearing(state, 'duchy', cid)) {
      if (!c.tokens.some((t) => t.type === 'tunnel') && p.tunnelsInSupply > 0) {
        c.tokens.push({ id: `dd_tun_${cid}_${state.log.length}`, owner: 'duchy', type: 'tunnel' });
        p.tunnelsInSupply -= 1;
      }
      const moveW = Math.min(4, p.burrowWarriors);
      p.burrowWarriors -= moveW;
      c.warriors.duchy = (c.warriors.duchy ?? 0) + moveW;
    }
  }

  for (const cid of orderedClearings) {
    const def = pickBotDefenderInClearing(state, cid, 'duchy');
    if (def) startBattle(state, cid, 'duchy', def);
  }

  const buildCid = clearingsByPriority(state, true).find(
    (cid) => getClearingRuler(state, cid) === 'duchy' && openBuildingSlots(state.clearings[cid]!, state) > 0 && canPlaceInClearing(state, 'duchy', cid),
  );
  if (buildCid) {
    const bType = p.marketsBuilt < 3 ? 'market' : p.citadelsBuilt < 3 ? 'citadel' : null;
    if (bType) {
      state.clearings[buildCid]!.buildings.push({
        id: `dd_bld_${buildCid}_${state.log.length}`,
        owner: 'duchy',
        type: bType,
      });
      if (bType === 'market') p.marketsBuilt += 1;
      else p.citadelsBuilt += 1;
    }
  }

  if (p.marketsBuilt > 0) {
    scoreVp(state, 'duchy', p.marketsBuilt, 'Drillbit Duchy Markets');
  }
  discardCard(state, order.id);
}

function runCogwheelCorvids(state: GameState): void {
  const p = state.players.corvid;
  const order = drawBotOrderCard(state);
  if (!order) return;

  botCraftOrderIfAvailable(state, 'corvid', order);

  // Flip facedown plots
  for (const cid of clearingsByPriority(state, true)) {
    const c = state.clearings[cid]!;
    const plot = c.tokens.find((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp);
    if (plot) {
      plot.faceUp = true;
      const faceUpCount = Object.values(state.clearings).reduce(
        (acc, cl) => acc + cl.tokens.filter((t) => t.owner === 'corvid' && t.type === 'plot' && t.faceUp).length,
        0,
      );
      scoreVp(state, 'corvid', faceUpCount, `Cogwheel Corvids flipped ${plot.plotType}`);
      if (plot.plotType === 'bomb') {
        removeAllEnemyPiecesInClearing(state, cid, 'corvid');
        const idx = c.tokens.indexOf(plot);
        if (idx >= 0) removeTokenFromClearing(state, cid, idx, null);
      }
    }
  }

  // Recruit & Plot in ordered clearings
  const orderedClearings = clearingsByPriority(state, true).filter(
    (cid) => cardMatchesClearing(state, order.suit, cid, true) && canPlaceInClearing(state, 'corvid', cid),
  );
  for (const cid of orderedClearings.slice(0, 2)) {
    const c = state.clearings[cid]!;
    const w = Math.min(2, p.warriorsInSupply);
    c.warriors.corvid = (c.warriors.corvid ?? 0) + w;
    p.warriorsInSupply -= w;
    if (!c.tokens.some((t) => t.type === 'plot') && p.plotsInSupply.length > 0 && (c.warriors.corvid ?? 0) >= 1) {
      const [idx, nextRng] = rngInt(state.rngState, p.plotsInSupply.length);
      state.rngState = nextRng;
      const [pType] = p.plotsInSupply.splice(idx, 1);
      if (pType) {
        c.warriors.corvid = (c.warriors.corvid ?? 0) - 1;
        p.warriorsInSupply += 1;
        c.tokens.push({
          id: `cc_plot_${cid}_${state.log.length}`,
          owner: 'corvid',
          type: 'plot',
          plotType: pType,
          faceUp: false,
        });
      }
    }
  }

  discardCard(state, order.id);
}
