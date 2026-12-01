// Deterministic Heuristic AI for all 13 Root factions (+ Vagabond II).
import {
  ALL_CARDS,
  ALL_QUESTS,
  ALLIANCE_SYMPATHY_COST,
  DUCHY_MINISTERS,
  HUNDREDS_MOODS,
  MARQUISE_BUILDING_COST,
} from './cards';
import { canInitiateBattle } from './combat';
import { applyAction, canCraftCard } from './engine';
import {
  areEnemies,
  canMoveBetween,
  canPlaceInClearing,
  cardMatchesClearing,
  cardMatchesSuit,
  countConnectedWood,
  countFactionWarriorsInClearing,
  getAdjacentClearings,
  getClearingBaseSuit,
  getClearingRuler,
  getClearingSuits,
  getEyrieCurrentDecreeColumn,
  hasFactionPieceInClearing,
  openBuildingSlots,
} from './rules';
import type { Action, FactionId, GameState, MinisterId, MoodId, RelicType } from './types';

function tryCandidate(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}

export function chooseAction(state: GameState, faction: FactionId): Action | null {
  if (state.phase === 'gameOver') return null;

  // 1. Answer pending prompt if owned by this faction
  if (state.pendingPrompts.length > 0) {
    const prompt = state.pendingPrompts[0]!;
    if (prompt.faction !== faction) return null;
    const options = prompt.options ?? [];
    if (options.length === 0) return null;
    // Prefer non-bird card when discarding/paying, or first option for ambush/hireling
    const preferred =
      prompt.kind === 'discardDownToFive' || prompt.kind === 'outragePayCard'
        ? options.find((o) => ALL_CARDS[o.key]?.suit !== 'bird') ?? options[0]!
        : options[0]!;
    return {
      type: 'answerPrompt',
      faction,
      choice: preferred.key,
    };
  }

  const activeFaction = state.factions[state.activePlayerIndex];
  if (activeFaction !== faction) return null;
  const p = state.players[faction]!;

  // 2. Always craft any craftable card first if legal in this phase
  for (const cardId of p.hand) {
    if (canCraftCard(state, faction, cardId)) {
      const candidate: Action = { type: 'craftCard', faction, cardId };
      if (tryCandidate(state, candidate)) return candidate;
    }
  }

  // 3. Use Royal Claim if it wins or gives >= 4 VP in Birdsong
  if (state.turnPhase === 'birdsong' && p.playArea.includes('std_royal_claim')) {
    const ruledCount = Object.values(state.clearings).filter((c) => getClearingRuler(state, c.id) === faction).length;
    if (ruledCount >= 4 || p.vp + ruledCount >= 30) {
      const act: Action = { type: 'usePersistentCard', faction, cardId: 'std_royal_claim' };
      if (tryCandidate(state, act)) return act;
    }
  }

  // 4. Faction-specific phase logic
  switch (faction) {
    case 'marquise':
      return chooseMarquiseAction(state, p);
    case 'eyrie':
      return chooseEyrieAction(state, p);
    case 'alliance':
      return chooseAllianceAction(state, p);
    case 'vagabond':
    case 'vagabond2':
      return chooseVagabondAction(state, p);
    case 'lizard':
      return chooseLizardAction(state, p);
    case 'riverfolk':
      return chooseRiverfolkAction(state, p);
    case 'duchy':
      return chooseDuchyAction(state, p);
    case 'corvid':
      return chooseCorvidAction(state, p);
    case 'hundreds':
      return chooseHundredsAction(state, p);
    case 'keepers':
      return chooseKeepersAction(state, p);
    case 'diaspora':
      return chooseDiasporaAction(state, p);
    case 'council':
      return chooseCouncilAction(state, p);
    case 'knaves':
      return chooseKnavesAction(state, p);
  }
}

function chooseMarquiseAction(state: GameState, p: GameState['players']['marquise']): Action {
  if (state.turnPhase === 'daylight') {
    if (p.actionsRemaining <= 0) {
      const birdCard = p.hand.find((cid) => ALL_CARDS[cid]?.suit === 'bird');
      if (birdCard) {
        const spendAct: Action = { type: 'marquiseSpendBird', faction: 'marquise', cardId: birdCard };
        if (tryCandidate(state, spendAct)) return spendAct;
      }
      return { type: 'endPhase', faction: 'marquise' };
    }

    // Build if possible
    for (const bType of ['sawmill', 'recruiter', 'workshop'] as const) {
      const builtCount =
        bType === 'sawmill' ? p.sawmillsBuilt : bType === 'workshop' ? p.workshopsBuilt : p.recruitersBuilt;
      if (builtCount >= 6) continue;
      const cost = MARQUISE_BUILDING_COST[builtCount]!;
      for (const c of Object.values(state.clearings)) {
        if (
          getClearingRuler(state, c.id) === 'marquise' &&
          openBuildingSlots(c, state) > 0 &&
          canPlaceInClearing(state, 'marquise', c.id) &&
          countConnectedWood(state, c.id) >= cost
        ) {
          const buildAct: Action = { type: 'marquiseBuild', faction: 'marquise', clearingId: c.id, buildingType: bType };
          if (tryCandidate(state, buildAct)) return buildAct;
        }
      }
    }

    // Recruit if not yet recruited and have supply
    if (!p.recruitedThisTurn && p.warriorsInSupply >= 2 && p.recruitersBuilt > 0) {
      const recAct: Action = { type: 'marquiseRecruit', faction: 'marquise' };
      if (tryCandidate(state, recAct)) return recAct;
    }

    // Overwork if close to next building cost
    if (p.woodInSupply > 0 && p.hand.length >= 2) {
      for (const c of Object.values(state.clearings)) {
        if (c.buildings.some((b) => b.owner === 'marquise' && b.type === 'sawmill')) {
          const matchCard = p.hand.find(
            (cid) => ALL_CARDS[cid]?.suit !== 'bird' && cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, false),
          );
          if (matchCard) {
            const owAct: Action = { type: 'marquiseOverwork', faction: 'marquise', clearingId: c.id, cardId: matchCard };
            if (tryCandidate(state, owAct)) return owAct;
          }
        }
      }
    }

    // Battle where Marquise has >= 2 warriors and enemy has buildings/tokens or weak warriors
    for (const c of Object.values(state.clearings)) {
      if ((c.warriors.marquise ?? 0) >= 2) {
        const enemy = state.factions.find((f) => f !== 'marquise' && canInitiateBattle(state, 'marquise', f, c.id));
        if (enemy) {
          const batAct: Action = { type: 'battle', faction: 'marquise', clearingId: c.id, defender: enemy };
          if (tryCandidate(state, batAct)) return batAct;
        }
      }
    }

    // Move from crowded clearing (>3 warriors)
    for (const c of Object.values(state.clearings)) {
      const w = c.warriors.marquise ?? 0;
      if (w >= 3) {
        for (const toId of getAdjacentClearings(state, c.id, 'marquise')) {
          if (canMoveBetween(state, 'marquise', c.id, toId)) {
            const mvAct: Action = {
              type: 'move',
              faction: 'marquise',
              fromClearingId: c.id,
              toClearingId: toId,
              count: w - 2,
            };
            if (tryCandidate(state, mvAct)) return mvAct;
          }
        }
      }
    }
  }
  return { type: 'endPhase', faction: 'marquise' };
}

function chooseEyrieAction(state: GameState, p: GameState['players']['eyrie']): Action {
  if (state.turnPhase === 'birdsong') {
    if (p.decreeCardsAddedThisTurn === 0 && p.hand.length > 0) {
      const nonBird = p.hand.find((cid) => ALL_CARDS[cid]?.suit !== 'bird');
      const cardId = nonBird ?? p.hand[0]!;
      const col = p.decree.recruit.length <= p.decree.move.length ? 'recruit' : 'battle';
      const addAct: Action = { type: 'eyrieAddToDecree', faction: 'eyrie', cardId, column: col };
      if (tryCandidate(state, addAct)) return addAct;
    }
    return { type: 'endPhase', faction: 'eyrie' };
  }

  if (state.turnPhase === 'daylight') {
    const col = getEyrieCurrentDecreeColumn(p);
    if (!col) return { type: 'endPhase', faction: 'eyrie' };
    const unresolved = p.decree[col].filter((cid) => !p.decreeResolved[col].includes(cid));
    const cardId = unresolved[0];
    if (!cardId) return { type: 'endPhase', faction: 'eyrie' };
    const card = ALL_CARDS[cardId]!;

    // Find a valid clearing for this Decree action
    for (const c of Object.values(state.clearings)) {
      if (!cardMatchesClearing(state, card.suit, c.id, true)) continue;
      if (col === 'recruit') {
        if (c.buildings.some((b) => b.owner === 'eyrie' && b.type === 'roost') && p.warriorsInSupply > 0 && canPlaceInClearing(state, 'eyrie', c.id)) {
          const act: Action = { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'recruit', cardId, clearingId: c.id };
          if (tryCandidate(state, act)) return act;
        }
      } else if (col === 'move') {
        if ((c.warriors.eyrie ?? 0) > 0) {
          for (const toId of getAdjacentClearings(state, c.id, 'eyrie')) {
            if (canMoveBetween(state, 'eyrie', c.id, toId)) {
              const count = Math.max(1, (c.warriors.eyrie ?? 1) - 1);
              const act: Action = {
                type: 'eyrieResolveDecree',
                faction: 'eyrie',
                column: 'move',
                cardId,
                clearingId: c.id,
                toClearingId: toId,
                count,
              };
              if (tryCandidate(state, act)) return act;
            }
          }
        }
      } else if (col === 'battle') {
        const enemy = state.factions.find((f) => f !== 'eyrie' && canInitiateBattle(state, 'eyrie', f, c.id));
        if (enemy) {
          const act: Action = {
            type: 'eyrieResolveDecree',
            faction: 'eyrie',
            column: 'battle',
            cardId,
            clearingId: c.id,
            defender: enemy,
          };
          if (tryCandidate(state, act)) return act;
        }
      } else if (col === 'build') {
        if (
          getClearingRuler(state, c.id) === 'eyrie' &&
          !c.buildings.some((b) => b.type === 'roost') &&
          openBuildingSlots(c, state) > 0 &&
          canPlaceInClearing(state, 'eyrie', c.id) &&
          p.roostsBuilt < 7
        ) {
          const act: Action = { type: 'eyrieResolveDecree', faction: 'eyrie', column: 'build', cardId, clearingId: c.id };
          if (tryCandidate(state, act)) return act;
        }
      }
    }

    // If no legal clearing exists, ending phase or attempting any matching clearing triggers Turmoil cleanly
    const fallbackC = Object.values(state.clearings).find((c) => cardMatchesClearing(state, card.suit, c.id, true)) ?? state.clearings[1]!;
    const turmoilAct: Action = {
      type: 'eyrieResolveDecree',
      faction: 'eyrie',
      column: col,
      cardId,
      clearingId: fallbackC.id,
    };
    if (tryCandidate(state, turmoilAct)) return turmoilAct;
  }

  return { type: 'endPhase', faction: 'eyrie' };
}

function chooseAllianceAction(state: GameState, p: GameState['players']['alliance']): Action {
  if (state.turnPhase === 'birdsong') {
    // Try Revolt first
    for (const c of Object.values(state.clearings)) {
      if (!c.tokens.some((t) => t.type === 'sympathy')) continue;
      const baseSuit = getClearingBaseSuit(state, c.id);
      if (p.basesBuilt[baseSuit] || openBuildingSlots(c, state) <= 0) continue;
      const matchingSups = p.supporters.filter((sid) => cardMatchesClearing(state, ALL_CARDS[sid]!.suit, c.id, true));
      if (matchingSups.length >= 2) {
        const revAct: Action = {
          type: 'allianceRevolt',
          faction: 'alliance',
          clearingId: c.id,
          supporterIds: [matchingSups[0]!, matchingSups[1]!],
        };
        if (tryCandidate(state, revAct)) return revAct;
      }
    }

    // Try Spread Sympathy
    if (p.sympathyPlaced < 10) {
      for (const c of Object.values(state.clearings)) {
        if (c.tokens.some((t) => t.type === 'sympathy') || !canPlaceInClearing(state, 'alliance', c.id)) continue;
        const baseCost = ALLIANCE_SYMPATHY_COST[p.sympathyPlaced]!;
        const martialLaw = state.factions.some(
          (f) => f !== 'alliance' && areEnemies(state, 'alliance', f) && countFactionWarriorsInClearing(c, f) >= 3,
        );
        const totalCost = baseCost + (martialLaw ? 1 : 0);
        const matchingSups = p.supporters.filter((sid) => cardMatchesClearing(state, ALL_CARDS[sid]!.suit, c.id, true));
        if (matchingSups.length >= totalCost) {
          const symAct: Action = {
            type: 'allianceSpreadSympathy',
            faction: 'alliance',
            clearingId: c.id,
            supporterIds: matchingSups.slice(0, totalCost),
          };
          if (tryCandidate(state, symAct)) return symAct;
        }
      }
    }
    return { type: 'endPhase', faction: 'alliance' };
  }

  if (state.turnPhase === 'daylight') {
    // Train if base is on map and officers < 4
    const anyBase = p.basesBuilt.fox || p.basesBuilt.rabbit || p.basesBuilt.mouse;
    if (anyBase && p.officers < 4 && p.warriorsInSupply > 1) {
      for (const cardId of p.hand) {
        const trainAct: Action = { type: 'allianceTrain', faction: 'alliance', cardId };
        if (tryCandidate(state, trainAct)) return trainAct;
      }
    }
    // Mobilize cards into Supporters if stack has capacity
    if ((anyBase || p.supporters.length < 5) && p.hand.length > 0) {
      const mobAct: Action = { type: 'allianceMobilize', faction: 'alliance', cardId: p.hand[0]! };
      if (tryCandidate(state, mobAct)) return mobAct;
    }
    return { type: 'endPhase', faction: 'alliance' };
  }

  if (state.turnPhase === 'evening') {
    if (p.militaryOpsRemaining > 0) {
      // Organize if warrior is in unsympathetic clearing
      for (const c of Object.values(state.clearings)) {
        if (
          (c.warriors.alliance ?? 0) > 0 &&
          !c.tokens.some((t) => t.type === 'sympathy') &&
          !c.buildings.some((b) => b.owner === 'alliance') &&
          p.sympathyPlaced < 10
        ) {
          const orgAct: Action = { type: 'allianceOrganize', faction: 'alliance', clearingId: c.id };
          if (tryCandidate(state, orgAct)) return orgAct;
        }
      }
      // Recruit at a base
      if (p.warriorsInSupply > 0) {
        for (const c of Object.values(state.clearings)) {
          if (c.buildings.some((b) => b.owner === 'alliance')) {
            const recAct: Action = { type: 'allianceRecruit', faction: 'alliance', clearingId: c.id };
            if (tryCandidate(state, recAct)) return recAct;
          }
        }
      }
      // Move from base to unsympathetic clearing
      for (const c of Object.values(state.clearings)) {
        if ((c.warriors.alliance ?? 0) >= 2) {
          for (const toId of getAdjacentClearings(state, c.id, 'alliance')) {
            if (!state.clearings[toId]!.tokens.some((t) => t.type === 'sympathy') && canMoveBetween(state, 'alliance', c.id, toId)) {
              const mvAct: Action = { type: 'move', faction: 'alliance', fromClearingId: c.id, toClearingId: toId, count: 1 };
              if (tryCandidate(state, mvAct)) return mvAct;
            }
          }
        }
      }
    }
  }
  return { type: 'endPhase', faction: 'alliance' };
}

function chooseVagabondAction(state: GameState, p: GameState['players']['vagabond']): Action {
  const faction = p.faction;
  if (state.turnPhase === 'birdsong') {
    if (!p.slippedThisTurn) {
      // If many damaged items, slip into adjacent forest to rest
      const damagedCount = p.vagabondItems.filter((it) => it.damaged).length;
      const curLoc = p.vagabondClearingOrForest;
      if (damagedCount >= 3 && !curLoc.startsWith('F')) {
        const adjForest = Object.values(state.forests).find((f) => f.adjacentClearings.includes(Number(curLoc)));
        if (adjForest) {
          const slipAct: Action = { type: 'vagabondSlip', faction, toId: adjForest.id };
          if (tryCandidate(state, slipAct)) return slipAct;
        }
      }
      // If in forest, slip out to a clearing with ruins or quests
      if (curLoc.startsWith('F')) {
        const f = state.forests[curLoc];
        const ruinCid = f?.adjacentClearings.find((cid) => state.clearings[cid]!.ruinItems.length > 0);
        const destCid = ruinCid ?? f?.adjacentClearings[0] ?? 1;
        const slipAct: Action = { type: 'vagabondSlip', faction, toId: String(destCid) };
        if (tryCandidate(state, slipAct)) return slipAct;
      }
    }
    return { type: 'endPhase', faction };
  }

  if (state.turnPhase === 'daylight') {
    const cid = Number(p.vagabondClearingOrForest);
    if (cid) {
      const c = state.clearings[cid]!;
      // Explore ruin if present
      if (c.ruinItems.length > 0) {
        const expAct: Action = { type: 'vagabondExplore', faction };
        if (tryCandidate(state, expAct)) return expAct;
      }

      // Complete Quest if in matching clearing
      for (const qId of state.activeQuests) {
        const q = ALL_QUESTS[qId]!;
        if (!cardMatchesClearing(state, q.suit, cid, false)) continue;
        const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
        const it1 = ready.find((it) => it.type === q.items[0]);
        const it2 = ready.find((it) => it.type === q.items[1] && it.id !== it1?.id);
        if (it1 && it2) {
          const qAct: Action = {
            type: 'vagabondQuest',
            faction,
            questId: qId,
            itemIds: [it1.id, it2.id],
            reward: 'vp',
          };
          if (tryCandidate(state, qAct)) return qAct;
        }
      }

      // Aid if matching card & ready item
      const readyAny = p.vagabondItems.find((it) => !it.damaged && !it.exhausted);
      const matchCard = p.hand.find((cardId) => cardMatchesClearing(state, ALL_CARDS[cardId]!.suit, cid, true));
      if (readyAny && matchCard) {
        const target = state.factions.find(
          (f) => f !== faction && hasFactionPieceInClearing(state, f, cid) && p.relationships[f] !== 'hostile',
        );
        if (target) {
          const aidAct: Action = {
            type: 'vagabondAid',
            faction,
            targetFaction: target,
            cardId: matchCard,
            exhaustItemId: readyAny.id,
          };
          if (tryCandidate(state, aidAct)) return aidAct;
        }
      }

      // Repair if damaged item & ready hammer
      const damaged = p.vagabondItems.find((it) => it.damaged);
      if (damaged) {
        const repAct: Action = { type: 'vagabondRepair', faction, damagedItemId: damaged.id };
        if (tryCandidate(state, repAct)) return repAct;
      }

      // Battle if sword available
      const enemy = state.factions.find((f) => f !== faction && canInitiateBattle(state, faction, f, cid));
      if (enemy) {
        const batAct: Action = { type: 'battle', faction, clearingId: cid, defender: enemy };
        if (tryCandidate(state, batAct)) return batAct;
      }

      // Move to adjacent clearing with ruin or quest
      const adj = getAdjacentClearings(state, cid, faction);
      const ruinNeighbor = adj.find((id) => state.clearings[id]!.ruinItems.length > 0);
      const destId = ruinNeighbor ?? adj[0];
      if (destId) {
        const mvAct: Action = { type: 'vagabondMove', faction, toClearingId: destId };
        if (tryCandidate(state, mvAct)) return mvAct;
      }
    }
  }

  return { type: 'endPhase', faction };
}

function chooseLizardAction(state: GameState, p: GameState['players']['lizard']): Action {
  if (state.turnPhase === 'birdsong') {
    if (p.acolytes >= 2) {
      for (const c of Object.values(state.clearings)) {
        if (!getClearingSuits(state, c.id).includes(p.outcastSuit)) continue;
        // Try Sanctify first
        const enemyBldOwner = c.buildings.find((b) => b.owner !== 'lizard')?.owner;
        if (enemyBldOwner) {
          const sancAct: Action = {
            type: 'lizardConspiracy',
            faction: 'lizard',
            kind: 'sanctify',
            clearingId: c.id,
            targetFaction: enemyBldOwner,
          };
          if (tryCandidate(state, sancAct)) return sancAct;
        }
        // Try Convert
        const enemyWarOwner = state.factions.find((f) => f !== 'lizard' && (c.warriors[f] ?? 0) > 0);
        if (enemyWarOwner) {
          const convAct: Action = {
            type: 'lizardConspiracy',
            faction: 'lizard',
            kind: 'convert',
            clearingId: c.id,
            targetFaction: enemyWarOwner,
          };
          if (tryCandidate(state, convAct)) return convAct;
        }
      }
    }
    return { type: 'endPhase', faction: 'lizard' };
  }

  if (state.turnPhase === 'daylight') {
    for (const cardId of p.hand) {
      const card = ALL_CARDS[cardId]!;
      if (card.suit === 'bird') {
        const sacAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'sacrifice', cardId };
        if (tryCandidate(state, sacAct)) return sacAct;
        continue;
      }
      // Score if >= 2 gardens of this suit and not yet scored
      if (
        (card.suit === 'fox' || card.suit === 'rabbit' || card.suit === 'mouse') &&
        p.gardensBuilt[card.suit] >= 2 &&
        !p.scoredSuitsThisTurn.includes(card.suit)
      ) {
        const scAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'score', cardId };
        if (tryCandidate(state, scAct)) return scAct;
      }
      // Build garden where ruled
      for (const c of Object.values(state.clearings)) {
        if (cardMatchesClearing(state, card.suit, c.id, false) && getClearingRuler(state, c.id) === 'lizard' && openBuildingSlots(c, state) > 0) {
          const bldAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'build', cardId, clearingId: c.id };
          if (tryCandidate(state, bldAct)) return bldAct;
        }
      }
      // Recruit warrior
      for (const c of Object.values(state.clearings)) {
        if (cardMatchesClearing(state, card.suit, c.id, false)) {
          const recAct: Action = { type: 'lizardRitual', faction: 'lizard', kind: 'recruit', cardId, clearingId: c.id };
          if (tryCandidate(state, recAct)) return recAct;
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'lizard' };
}

function chooseRiverfolkAction(state: GameState, p: GameState['players']['riverfolk']): Action {
  if (state.turnPhase === 'daylight') {
    // Establish Trade Post if 2 matching ruler funds available
    for (const c of Object.values(state.clearings)) {
      const tAct: Action = { type: 'riverfolkTradePost', faction: 'riverfolk', clearingId: c.id };
      if (tryCandidate(state, tAct)) return tAct;
    }
    // Recruit if low warriors on map
    if (p.funds.length >= 3 && p.warriorsInSupply > 3) {
      const riverC = Object.values(state.clearings).find((c) => c.isRiver && canPlaceInClearing(state, 'riverfolk', c.id));
      if (riverC) {
        const recAct: Action = { type: 'riverfolkRecruit', faction: 'riverfolk', clearingId: riverC.id };
        if (tryCandidate(state, recAct)) return recAct;
      }
    }
    // Draw if hand < 3 and funds >= 3
    if (p.hand.length < 3 && p.funds.length >= 3) {
      const drwAct: Action = { type: 'riverfolkDraw', faction: 'riverfolk' };
      if (tryCandidate(state, drwAct)) return drwAct;
    }
  }
  return { type: 'endPhase', faction: 'riverfolk' };
}

function chooseDuchyAction(state: GameState, p: GameState['players']['duchy']): Action {
  if (state.turnPhase === 'daylight') {
    // Sway a Minister if not yet swayed this turn
    if (!p.swayedThisTurn && p.hand.length >= 2) {
      const minOrder: MinisterId[] = ['duchess', 'baron', 'earl', 'brigadier', 'mayor', 'banker', 'foremole', 'marshal', 'captain'];
      for (const minId of minOrder) {
        if (p.swayedMinisters.includes(minId)) continue;
        const req = DUCHY_MINISTERS[minId].cardsRequired;
        if (p.hand.length >= req) {
          const swayAct: Action = {
            type: 'duchySway',
            faction: 'duchy',
            ministerId: minId,
            cardIds: p.hand.slice(0, req),
          };
          if (tryCandidate(state, swayAct)) return swayAct;
        }
      }
    }

    // Use Lord Ministers (Duchess, Baron, Earl) for immediate VP
    for (const minId of ['duchess', 'baron', 'earl'] as const) {
      if (p.swayedMinisters.includes(minId) && !p.usedMinistersThisTurn.includes(minId)) {
        const minAct: Action = { type: 'duchyMinister', faction: 'duchy', ministerId: minId };
        if (tryCandidate(state, minAct)) return minAct;
      }
    }

    if (p.actionsRemaining > 0) {
      // Dig if >= 2 warriors in Burrow
      if (p.burrowWarriors >= 2 && p.hand.length > 0) {
        for (const c of Object.values(state.clearings)) {
          if (!c.tokens.some((t) => t.type === 'tunnel')) {
            const matchCard = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
            if (matchCard) {
              const digAct: Action = {
                type: 'duchyDig',
                faction: 'duchy',
                clearingId: c.id,
                cardId: matchCard,
                count: Math.min(4, p.burrowWarriors),
              };
              if (tryCandidate(state, digAct)) return digAct;
            }
          }
        }
      }

      // Build Citadel or Market where ruled
      for (const c of Object.values(state.clearings)) {
        if (getClearingRuler(state, c.id) === 'duchy' && openBuildingSlots(c, state) > 0) {
          const matchCard = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
          const bType = p.marketsBuilt < 3 ? 'market' : 'citadel';
          if (matchCard) {
            const bldAct: Action = {
              type: 'duchyBuild',
              faction: 'duchy',
              clearingId: c.id,
              buildingType: bType,
              cardId: matchCard,
            };
            if (tryCandidate(state, bldAct)) return bldAct;
          }
        }
      }

      // Recruit into Burrow
      if (p.warriorsInSupply > 0) {
        const recAct: Action = { type: 'duchyRecruit', faction: 'duchy' };
        if (tryCandidate(state, recAct)) return recAct;
      }
    }
  }
  return { type: 'endPhase', faction: 'duchy' };
}

function chooseCorvidAction(state: GameState, p: GameState['players']['corvid']): Action {
  if (state.turnPhase === 'birdsong') {
    // Flip any facedown plot with a Corvid warrior
    for (const c of Object.values(state.clearings)) {
      if (
        (c.warriors.corvid ?? 0) > 0 &&
        c.tokens.some((t) => t.owner === 'corvid' && t.type === 'plot' && !t.faceUp)
      ) {
        const flipAct: Action = { type: 'corvidFlipPlot', faction: 'corvid', clearingId: c.id };
        if (tryCandidate(state, flipAct)) return flipAct;
      }
    }
    // Recruit once per turn
    if (!p.corvidRecruitedThisTurn && p.hand.length > 0 && p.warriorsInSupply > 0) {
      const recAct: Action = {
        type: 'corvidRecruit',
        faction: 'corvid',
        cardId: p.hand[0]!,
        chosenSuit: 'fox',
      };
      if (tryCandidate(state, recAct)) return recAct;
    }
    return { type: 'endPhase', faction: 'corvid' };
  }

  if (state.turnPhase === 'daylight') {
    if (p.actionsRemaining > 0) {
      // Place Plot where enough Corvid warriors
      const wCost = 1 + p.plotsPlacedThisTurn;
      const plotType = p.plotsInSupply[0];
      if (plotType) {
        for (const c of Object.values(state.clearings)) {
          if ((c.warriors.corvid ?? 0) >= wCost + 1 && !c.tokens.some((t) => t.type === 'plot')) {
            const plotAct: Action = {
              type: 'corvidPlot',
              faction: 'corvid',
              clearingId: c.id,
              plotType,
            };
            if (tryCandidate(state, plotAct)) return plotAct;
          }
        }
      }
      // Move to clearing without plot
      for (const c of Object.values(state.clearings)) {
        if ((c.warriors.corvid ?? 0) >= 2 && c.tokens.some((t) => t.type === 'plot')) {
          const destId = getAdjacentClearings(state, c.id, 'corvid').find(
            (id) => !state.clearings[id]!.tokens.some((t) => t.type === 'plot'),
          );
          if (destId) {
            const mvAct: Action = {
              type: 'move',
              faction: 'corvid',
              fromClearingId: c.id,
              toClearingId: destId,
              count: 1,
            };
            if (tryCandidate(state, mvAct)) return mvAct;
          }
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'corvid' };
}

function chooseHundredsAction(state: GameState, p: GameState['players']['hundreds']): Action {
  if (state.turnPhase === 'birdsong') {
    const validMoods = (Object.keys(HUNDREDS_MOODS) as MoodId[]).filter((m) => {
      if (m === p.mood) return false;
      const blocked = HUNDREDS_MOODS[m].blockedByItem;
      return !blocked || (!p.hoardCommand.includes(blocked) && !p.hoardProwess.includes(blocked));
    });
    const pick = validMoods.includes('wrathful')
      ? 'wrathful'
      : validMoods.includes('rowdy')
        ? 'rowdy'
        : validMoods[0] ?? 'lavish';
    const mAct: Action = { type: 'hundredsChooseMood', faction: 'hundreds', mood: pick };
    if (tryCandidate(state, mAct)) return mAct;
    return { type: 'endPhase', faction: 'hundreds' };
  }

  if (state.turnPhase === 'daylight') {
    if (p.commandRemaining > 0) {
      // Build stronghold if ruled & card matches
      if (p.strongholdsBuilt < 6) {
        for (const c of Object.values(state.clearings)) {
          if (getClearingRuler(state, c.id) === 'hundreds' && openBuildingSlots(c, state) > 0) {
            const cardId = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
            if (cardId) {
              const bldAct: Action = { type: 'hundredsBuild', faction: 'hundreds', clearingId: c.id, cardId };
              if (tryCandidate(state, bldAct)) return bldAct;
            }
          }
        }
      }
      // Spread warriors to oppress empty clearings
      for (const c of Object.values(state.clearings)) {
        if ((c.warriors.hundreds ?? 0) >= 3) {
          for (const toId of getAdjacentClearings(state, c.id, 'hundreds')) {
            if ((state.clearings[toId]!.warriors.hundreds ?? 0) === 0 && canMoveBetween(state, 'hundreds', c.id, toId)) {
              const mvAct: Action = {
                type: 'move',
                faction: 'hundreds',
                fromClearingId: c.id,
                toClearingId: toId,
                count: 2,
              };
              if (tryCandidate(state, mvAct)) return mvAct;
            }
          }
        }
      }
      p.commandRemaining = 0;
    }

    if (p.advanceRemaining > 0) {
      const warlordC = Object.values(state.clearings).find((c) => c.warlord);
      if (warlordC) {
        const enemyHere = state.factions.find((f) => f !== 'hundreds' && canInitiateBattle(state, 'hundreds', f, warlordC.id));
        if (enemyHere) {
          const advAct: Action = { type: 'hundredsAdvance', faction: 'hundreds', defender: enemyHere };
          if (tryCandidate(state, advAct)) return advAct;
        }
        const adjEnemyCid = getAdjacentClearings(state, warlordC.id, 'hundreds').find((toId) =>
          state.factions.some((f) => f !== 'hundreds' && countFactionWarriorsInClearing(state.clearings[toId]!, f) > 0),
        );
        if (adjEnemyCid && canMoveBetween(state, 'hundreds', warlordC.id, adjEnemyCid)) {
          const def = state.factions.find((f) => f !== 'hundreds' && countFactionWarriorsInClearing(state.clearings[adjEnemyCid]!, f) > 0);
          const advAct: Action = {
            type: 'hundredsAdvance',
            faction: 'hundreds',
            toClearingId: adjEnemyCid,
            moveCount: Math.max(1, (warlordC.warriors.hundreds ?? 1) - 1),
            defender: def,
          };
          if (tryCandidate(state, advAct)) return advAct;
        }
      }
    }
  }

  if (state.turnPhase === 'evening') {
    if (p.mobsInSupply > 0 && p.hand.length > 0) {
      for (const c of Object.values(state.clearings)) {
        if (
          countFactionWarriorsInClearing(c, 'hundreds') > 0 &&
          !c.tokens.some((t) => t.type === 'mob') &&
          (c.buildings.some((b) => b.owner !== 'hundreds') || c.ruinItems.length > 0)
        ) {
          const cardId = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
          if (cardId) {
            const incAct: Action = { type: 'hundredsIncite', faction: 'hundreds', clearingId: c.id, cardId };
            if (tryCandidate(state, incAct)) return incAct;
          }
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'hundreds' };
}

function chooseKeepersAction(state: GameState, p: GameState['players']['keepers']): Action {
  if (state.turnPhase === 'birdsong') {
    if (p.waystationsInSupply.length > 0) {
      for (const c of Object.values(state.clearings)) {
        if ((c.warriors.keepers ?? 0) >= 2 && openBuildingSlots(c, state) > 0 && !p.encampedClearingsThisTurn.includes(c.id)) {
          const rType: RelicType = p.waystationsInSupply[0]!.front;
          const encAct: Action = { type: 'keepersEncamp', faction: 'keepers', clearingId: c.id, relicType: rType };
          if (tryCandidate(state, encAct)) return encAct;
        }
      }
    }
    if (p.warriorsInSupply >= 2 && p.hand.length > 1) {
      for (const c of Object.values(state.clearings)) {
        if (c.buildings.some((b) => b.owner === 'keepers')) {
          const cardId = p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
          if (cardId) {
            const recAct: Action = { type: 'keepersRecruit', faction: 'keepers', clearingId: c.id, cardId };
            if (tryCandidate(state, recAct)) return recAct;
          }
        }
      }
    }
    return { type: 'endPhase', faction: 'keepers' };
  }

  if (state.turnPhase === 'daylight') {
    // 1. Delve relics
    for (const cardId of p.retinue.battleDelve) {
      if (p.retinueUsedThisTurn.battleDelve.includes(cardId)) continue;
      for (const c of Object.values(state.clearings)) {
        if (
          cardMatchesClearing(state, ALL_CARDS[cardId]!.suit, c.id, true) &&
          getClearingRuler(state, c.id) === 'keepers' &&
          (c.warriors.keepers ?? 0) > 0 &&
          Object.values(state.forests).some((f) => f.adjacentClearings.includes(c.id) && f.relics.length > 0)
        ) {
          const delveAct: Action = {
            type: 'keepersRetinueAct',
            faction: 'keepers',
            column: 'battleDelve',
            cardId,
            clearingId: c.id,
          };
          if (tryCandidate(state, delveAct)) return delveAct;
        }
      }
    }

    // 2. Recover relics at waystations
    for (const cardId of p.retinue.moveRecover) {
      if (p.retinueUsedThisTurn.moveRecover.includes(cardId)) continue;
      for (const c of Object.values(state.clearings)) {
        if (!cardMatchesClearing(state, ALL_CARDS[cardId]!.suit, c.id, true)) continue;
        const wsTypes = c.buildings
          .filter((b) => b.owner === 'keepers' && b.type.startsWith('waystation_'))
          .map((b) => b.type.replace('waystation_', ''));
        const hasMatchRelic = c.tokens.some((t) => t.type === 'relic' && t.relic && wsTypes.includes(t.relic.type));
        if (hasMatchRelic) {
          const recAct: Action = {
            type: 'keepersRetinueAct',
            faction: 'keepers',
            column: 'moveRecover',
            cardId,
            clearingId: c.id,
          };
          if (tryCandidate(state, recAct)) return recAct;
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'keepers' };
}

function chooseDiasporaAction(state: GameState, p: GameState['players']['diaspora']): Action {
  if (state.turnPhase === 'birdsong') {
    if (!p.ralliedOrReconciledThisTurn) {
      const milCount = Object.values(state.clearings).filter((c) =>
        c.tokens.some((t) => t.type === 'enclave_militant'),
      ).length;
      const mode = milCount >= 2 ? 'reconcile' : 'rally';
      const act: Action = { type: 'diasporaRallyOrReconcile', faction: 'diaspora', mode };
      if (tryCandidate(state, act)) return act;
    }
    return { type: 'endPhase', faction: 'diaspora' };
  }

  if (state.turnPhase === 'daylight') {
    if (p.actionsRemaining > 0) {
      // Settle to place Peaceful enclave where Diaspora rules
      for (const c of Object.values(state.clearings)) {
        if (
          getClearingRuler(state, c.id) === 'diaspora' &&
          !c.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant') &&
          p.enclavesInSupply > 0 &&
          canPlaceInClearing(state, 'diaspora', c.id)
        ) {
          const setAct: Action = {
            type: 'diasporaSettle',
            faction: 'diaspora',
            clearingId: c.id,
            fromClearings: [],
            followUp: 'enclave',
          };
          if (tryCandidate(state, setAct)) return setAct;
        }
      }
      // Provoke to place Militant enclave & warriors
      for (const c of Object.values(state.clearings)) {
        if (
          !c.tokens.some((t) => t.type === 'enclave_peaceful' || t.type === 'enclave_militant') &&
          (c.isRiver || (c.warriors.diaspora ?? 0) > 0) &&
          p.enclavesInSupply > 0 &&
          canPlaceInClearing(state, 'diaspora', c.id)
        ) {
          const provAct: Action = { type: 'diasporaProvoke', faction: 'diaspora', clearingId: c.id };
          if (tryCandidate(state, provAct)) return provAct;
        }
      }
    }
  }

  if (state.turnPhase === 'evening') {
    if (!p.integratedThisTurn && p.hand.length > 0) {
      for (const suit of ['fox', 'rabbit', 'mouse'] as const) {
        const peacefulCount = Object.values(state.clearings).filter(
          (c) => c.tokens.some((t) => t.type === 'enclave_peaceful') && getClearingSuits(state, c.id).includes(suit),
        ).length;
        if (peacefulCount > 0) {
          const cardId = p.hand.find((cid) => cardMatchesSuit(ALL_CARDS[cid]!.suit, suit, true));
          if (cardId) {
            const intAct: Action = { type: 'diasporaIntegrate', faction: 'diaspora', cardId, suit };
            if (tryCandidate(state, intAct)) return intAct;
          }
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'diaspora' };
}

function chooseCouncilAction(state: GameState, p: GameState['players']['council']): Action {
  if (state.turnPhase === 'birdsong') {
    for (const cardId of p.hand) {
      const card = ALL_CARDS[cardId]!;
      // Assemble where no assembly yet
      for (const c of Object.values(state.clearings)) {
        if (
          cardMatchesClearing(state, card.suit, c.id, true) &&
          !c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing') &&
          p.assembliesInSupply > 0 &&
          canPlaceInClearing(state, 'council', c.id)
        ) {
          const asAct: Action = {
            type: 'councilBirdsongAct',
            faction: 'council',
            cardId,
            kind: 'assemble',
            clearingId: c.id,
          };
          if (tryCandidate(state, asAct)) return asAct;
        }
      }
      // Recruit at assembly
      for (const c of Object.values(state.clearings)) {
        if (
          cardMatchesClearing(state, card.suit, c.id, true) &&
          c.tokens.some((t) => t.type === 'assembly_closed' || t.type === 'assembly_governing') &&
          p.warriorsInSupply > 0 &&
          canPlaceInClearing(state, 'council', c.id)
        ) {
          const recAct: Action = {
            type: 'councilBirdsongAct',
            faction: 'council',
            cardId,
            kind: 'recruit',
            clearingId: c.id,
          };
          if (tryCandidate(state, recAct)) return recAct;
        }
      }
    }
    return { type: 'endPhase', faction: 'council' };
  }

  if (state.turnPhase === 'evening') {
    if (p.revealedCards.length > 0) {
      const cardId = p.revealedCards[0]!;
      const card = ALL_CARDS[cardId]!;
      if (card.suit !== 'bird') {
        const asmC = Object.values(state.clearings).find(
          (c) =>
            c.tokens.some((t) => t.type === 'assembly_closed') &&
            cardMatchesClearing(state, card.suit, c.id, false),
        );
        if (asmC) {
          const agAct: Action = {
            type: 'councilConvene',
            faction: 'council',
            cardId,
            kind: 'agitate',
            clearingId: asmC.id,
          };
          if (tryCandidate(state, agAct)) return agAct;
        }
      }
      const skipAct: Action = { type: 'councilConvene', faction: 'council', cardId, kind: 'skip' };
      if (tryCandidate(state, skipAct)) return skipAct;
    }
  }

  return { type: 'endPhase', faction: 'council' };
}

function chooseKnavesAction(state: GameState, p: GameState['players']['knaves']): Action {
  if (state.turnPhase === 'birdsong') {
    if (!p.actingCaptain) {
      const avail = p.chosenCaptains.find((c) => !p.retiredCaptains.includes(c)) ?? p.chosenCaptains[0]!;
      const rAct: Action = { type: 'knavesReady', faction: 'knaves', captain: avail };
      if (tryCandidate(state, rAct)) return rAct;
    }
    return { type: 'endPhase', faction: 'knaves' };
  }

  if (state.turnPhase === 'daylight') {
    if (p.actionsRemaining > 0 && p.actingCaptain) {
      const cap = p.actingCaptain;
      const curForest = Object.values(state.forests).find((f) => f.captains.includes(cap));
      const curClearing = Object.values(state.clearings).find((c) => c.captains.includes(cap));

      // If in forest, Dash into adjacent clearing
      if (curForest) {
        const faceUpItem = p.stashItems.find((it) => it.faceUp);
        const destCid = curForest.adjacentClearings[0] ?? 1;
        if (faceUpItem) {
          const dashAct: Action = {
            type: 'knavesItemAct',
            faction: 'knaves',
            itemId: faceUpItem.id,
            kind: 'dash',
            toClearingOrForest: String(destCid),
          };
          if (tryCandidate(state, dashAct)) return dashAct;
        }
      }

      if (curClearing) {
        // Place Acclaim via Revel/Gift/Serve if not present
        const faceUpItem = p.stashItems.find((it) => it.faceUp);
        if (faceUpItem && !curClearing.tokens.some((t) => t.type === 'acclaim') && p.acclaimInSupply > 0) {
          const revAct: Action = {
            type: 'knavesItemAct',
            faction: 'knaves',
            itemId: faceUpItem.id,
            kind: 'revel',
          };
          if (tryCandidate(state, revAct)) return revAct;
        }
        // Battle enemy in clearing to capture Prisoner & place Acclaim
        const enemy = state.factions.find((f) => f !== 'knaves' && canInitiateBattle(state, 'knaves', f, curClearing.id));
        if (enemy) {
          const batAct: Action = { type: 'battle', faction: 'knaves', clearingId: curClearing.id, defender: enemy };
          if (tryCandidate(state, batAct)) return batAct;
        }
        // Move to adjacent clearing
        const adjId = getAdjacentClearings(state, curClearing.id, 'knaves')[0];
        if (adjId) {
          const mvAct: Action = {
            type: 'move',
            faction: 'knaves',
            fromClearingId: curClearing.id,
            toClearingId: adjId,
            count: 1,
          };
          if (tryCandidate(state, mvAct)) return mvAct;
        }
      }
    }
  }

  return { type: 'endPhase', faction: 'knaves' };
}
