// Heuristic AI: Vagabond.
import {
  ALL_CARDS,
  ALL_QUESTS,
} from '../cards';
import { canInitiateBattle } from '../combat';
import {
  areEnemies,
  cardMatchesClearing,
  countFactionWarriorsInClearing,
  getAdjacentClearings,
  hasFactionPieceInClearing,
} from '../rules';
import type { Action, GameState } from '../types';
import { tryCandidate } from '../ai';
import { vagabondCanSlipTo } from '../factions/vagabond';

function attractive(state: GameState, p: GameState['players']['vagabond'], cid: number): number {
  const c = state.clearings[cid];
  if (!c) return -1;
  let score = c.ruinItems.length > 0 ? 3 : 0;
  for (const qid of state.activeQuests) {
    if (cardMatchesClearing(state, ALL_QUESTS[qid]!.suit, cid, false)) score += 1;
  }
  if (p.hand.some((id) => cardMatchesClearing(state, ALL_CARDS[id]!.suit, cid, true))) score += 1;
  return score;
}

export function chooseVagabondAction(state: GameState, p: GameState['players']['vagabond']): Action {
  const faction = p.faction;
  const ready = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
  if (state.turnPhase === 'birdsong') {
    if (!p.slippedThisTurn) {
      const curLoc = p.vagabondClearingOrForest;
      const damagedCount = p.vagabondItems.filter((it) => it.damaged).length;
      // Many damaged items: slip into an adjacent forest to rest
      if (damagedCount >= 3 && !curLoc.startsWith('F')) {
        const adjForest = Object.values(state.forests).find((f) => vagabondCanSlipTo(state, p, f.id));
        if (adjForest) {
          const slipAct: Action = { type: 'vagabondSlip', faction, toId: adjForest.id };
          if (tryCandidate(state, slipAct)) return slipAct;
        }
      }
      // In a forest: slip out to the most interesting adjacent clearing
      if (curLoc.startsWith('F')) {
        const options = (state.forests[curLoc]?.adjacentClearings ?? [])
          .filter((cid) => vagabondCanSlipTo(state, p, String(cid)))
          .sort((a, b) => attractive(state, p, b) - attractive(state, p, a));
        for (const cid of options) {
          const slipAct: Action = { type: 'vagabondSlip', faction, toId: String(cid) };
          if (tryCandidate(state, slipAct)) return slipAct;
        }
      }
    }
    return { type: 'endPhase', faction };
  }

  if (state.turnPhase === 'daylight') {
    const loc = p.vagabondClearingOrForest;
    if (loc.startsWith('F')) {
      // Daylight move out of a forest into an adjacent clearing
      const options = [...(state.forests[loc]?.adjacentClearings ?? [])].sort((a, b) => attractive(state, p, b) - attractive(state, p, a));
      for (const toId of options) {
        const mvAct: Action = { type: 'vagabondMove', faction, toClearingId: toId };
        if (tryCandidate(state, mvAct)) return mvAct;
      }
      return { type: 'endPhase', faction };
    }
    const cid = Number(loc);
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
      const it1 = ready.find((it) => it.type === q.items[0]);
      const it2 = ready.find((it) => it.type === q.items[1] && it.id !== it1?.id);
      if (it1 && it2) {
        const qAct: Action = {
          type: 'vagabondQuest',
          faction,
          questId: qId,
          itemIds: [it1.id, it2.id],
          reward: p.hand.length <= 1 ? 'cards' : 'vp',
        };
        if (tryCandidate(state, qAct)) return qAct;
      }
    }

    // Repair a damaged item with a ready hammer
    const damaged = p.vagabondItems.find((it) => it.damaged);
    if (damaged && ready.some((it) => it.type === 'hammer')) {
      const repAct: Action = { type: 'vagabondRepair', faction, damagedItemId: damaged.id };
      if (tryCandidate(state, repAct)) return repAct;
    }

    // Aid with a spare item (keep boots for moving)
    const spare = ready.find((it) => it.type !== 'boot' && it.type !== 'hammer') ?? (ready.length > 2 ? ready[0] : undefined);
    const matchCard = p.hand.find((cardId) => cardMatchesClearing(state, ALL_CARDS[cardId]!.suit, cid, true));
    if (spare && matchCard) {
      const target = state.factions.find(
        (f) => f !== faction && hasFactionPieceInClearing(state, f, cid) && p.relationships[f] !== undefined && p.relationships[f] !== 'hostile',
      );
      if (target) {
        const aidAct: Action = { type: 'vagabondAid', faction, targetFaction: target, cardId: matchCard, exhaustItemId: spare.id };
        if (tryCandidate(state, aidAct)) return aidAct;
      }
    }

    // Character special (only the safe, self-contained ones)
    const special: Action | null = (() => {
      switch (p.vagabondCharacter) {
        case 'thief':
        case 'tinker':
          return { type: 'vagabondSpecial', faction };
        case 'ranger':
          return p.vagabondItems.filter((it) => it.damaged).length >= 2 ? { type: 'vagabondSpecial', faction } : null;
        case 'gladiator': {
          const hostile = state.factions.find((f) => p.relationships[f] === 'hostile' && (c.warriors[f] ?? 0) > 0);
          return hostile && ready.length > 2 ? { type: 'vagabondSpecial', faction, targetFaction: hostile } : null;
        }
        case 'harrier': {
          // Glide needs a torch, and so does exploring the ruin afterwards.
          if (ready.filter((it) => it.type === 'torch').length < 2) return null;
          const dest = Object.values(state.clearings).find((cl) => cl.ruinItems.length > 0 && cl.id !== cid);
          return dest ? { type: 'vagabondSpecial', faction, clearingId: dest.id } : null;
        }
        default:
          return null;
      }
    })();
    if (special && tryCandidate(state, special)) return special;

    // Battle (Hostile factions or undefended pieces) with spare swords
    const swords = ready.filter((it) => it.type === 'sword').length;
    if (swords >= 1) {
      const enemy = state.factions.find(
        (f) =>
          f !== faction &&
          areEnemies(state, faction, f) &&
          canInitiateBattle(state, faction, f, cid) &&
          (p.relationships[f] === 'hostile' || countFactionWarriorsInClearing(c, f) === 0),
      );
      if (enemy) {
        const batAct: Action = { type: 'battle', faction, clearingId: cid, defender: enemy };
        if (tryCandidate(state, batAct)) return batAct;
      }
    }

    // Move to the most interesting adjacent clearing
    const adj = getAdjacentClearings(state, cid, faction).sort((a, b) => attractive(state, p, b) - attractive(state, p, a));
    for (const destId of adj) {
      if (attractive(state, p, destId) <= attractive(state, p, cid) && ready.filter((it) => it.type === 'boot').length < 2) break;
      const mvAct: Action = { type: 'vagabondMove', faction, toClearingId: destId };
      if (tryCandidate(state, mvAct)) return mvAct;
    }
  }

  return { type: 'endPhase', faction };
}
