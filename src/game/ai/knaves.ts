// Heuristic AI: Knaves of the Deepwood (all actions are taken with the Acting Captain, Law 18.5).
import { ALL_CARDS } from '../cards';
import { canInitiateBattle } from '../combat';
import {
  cardMatchesClearing,
  countFactionWarriorsInClearing,
} from '../rules';
import type { Action, FactionId, GameState } from '../types';
import { tryCandidate } from '../ai';
import { KNAVES_ITEM_ACTION, knavesCaptainLocation, knavesStepTargets } from '../factions/knaves';
import type { KnavesItemKind } from '../factions/knaves';

function skunksAt(state: GameState, loc: string): number {
  return state.forests[loc]?.skunks ?? state.clearings[Number(loc)]?.warriors.knaves ?? 0;
}

function enemiesAt(state: GameState, cid: number): FactionId[] {
  return state.factions.filter((f) => f !== 'knaves' && canInitiateBattle(state, 'knaves', f, cid));
}

export function chooseKnavesAction(state: GameState, p: GameState['players']['knaves']): Action {
  if (state.turnPhase === 'birdsong') {
    if (!p.actingCaptain) {
      const avail = p.chosenCaptains.filter((c) => !p.retiredCaptains.includes(c));
      const onMap = avail.filter((c) => knavesCaptainLocation(state, c));
      for (const captain of [...onMap, ...avail]) {
        const rAct: Action = { type: 'knavesReady', faction: 'knaves', captain };
        if (tryCandidate(state, rAct)) return rAct;
      }
    }
    return { type: 'endPhase', faction: 'knaves' };
  }

  if (state.turnPhase === 'daylight' && p.actingCaptain && p.actionsRemaining > 0) {
    const cap = p.actingCaptain;
    const loc = knavesCaptainLocation(state, cap);
    if (loc) {
      const faceUp = p.stashItems.filter((it) => it.faceUp);
      const itemFor = (kind: KnavesItemKind) => faceUp.find((it) => KNAVES_ITEM_ACTION[it.type] === kind);
      const inForest = !!state.forests[loc];
      const here = inForest ? undefined : state.clearings[Number(loc)];
      const targets = knavesStepTargets(state, loc);
      const clearingTargets = targets.filter((t) => !state.forests[t]);
      const skunks = skunksAt(state, loc);

      if (inForest) {
        // Skirmish out of the forest into a clearing with an enemy.
        const xbow = itemFor('skirmish');
        if (xbow) {
          for (const to of clearingTargets) {
            if (enemiesAt(state, Number(to)).length === 0) continue;
            const act: Action = { type: 'knavesItemAct', faction: 'knaves', itemId: xbow.id, kind: 'skirmish', toClearingOrForest: to, skunksCount: skunks };
            if (tryCandidate(state, act)) return act;
          }
        }
      }

      if (here) {
        // Filch an enemy item, or craft with the Captain.
        if (!p.filchedThisTurn) {
          const steal: Action = { type: 'knavesFilch', faction: 'knaves', mode: 'steal' };
          if (tryCandidate(state, steal)) return steal;
          for (const cardId of p.hand) {
            if (ALL_CARDS[cardId]?.kind !== 'item') continue;
            const craft: Action = { type: 'knavesFilch', faction: 'knaves', mode: 'craft', cardId };
            if (tryCandidate(state, craft)) return craft;
          }
        }
        const hasAcclaim = here.tokens.some((t) => t.type === 'acclaim');
        // Place acclaim with Gift / Revel / Serve.
        if (!hasAcclaim && p.acclaimInSupply > 0) {
          for (const kind of ['gift', 'revel', 'serve'] as KnavesItemKind[]) {
            const it = itemFor(kind);
            if (!it) continue;
            const act: Action = { type: 'knavesItemAct', faction: 'knaves', itemId: it.id, kind };
            if (tryCandidate(state, act)) return act;
          }
        }
        // Serve to craft with acclaim already here.
        const hammer = itemFor('serve');
        if (hasAcclaim && hammer) {
          for (const cardId of p.hand) {
            const act: Action = { type: 'knavesItemAct', faction: 'knaves', itemId: hammer.id, kind: 'serve', craftCardIds: [cardId] };
            if (tryCandidate(state, act)) return act;
          }
        }
        // Battle an enemy with warriors (Prisoners + acclaim), with Assault if possible.
        const myW = countFactionWarriorsInClearing(here, 'knaves');
        const defender = enemiesAt(state, here.id).find((f) => countFactionWarriorsInClearing(here, f) <= myW + 1);
        if (defender) {
          const sword = itemFor('assault');
          if (sword) {
            const act: Action = { type: 'knavesItemAct', faction: 'knaves', itemId: sword.id, kind: 'assault', defender };
            if (tryCandidate(state, act)) return act;
          }
          const batAct: Action = { type: 'battle', faction: 'knaves', clearingId: here.id, defender };
          if (tryCandidate(state, batAct)) return batAct;
        }
      }

      // Move: prefer a clearing without acclaim (ideally with enemies), then any target.
      const ranked = [...targets].sort((a, b) => {
        const score = (t: string) => {
          const c = state.forests[t] ? undefined : state.clearings[Number(t)];
          if (!c) return 0;
          return (c.tokens.some((x) => x.type === 'acclaim') ? 0 : 2) + (enemiesAt(state, c.id).length > 0 ? 1 : 0);
        };
        return score(b) - score(a);
      });
      for (const to of ranked) {
        const mvAct: Action = { type: 'knavesMove', faction: 'knaves', to, skunks };
        if (tryCandidate(state, mvAct)) return mvAct;
      }
    }
  }

  if (state.turnPhase === 'evening') {
    // 18.6.2 Protect the Weak at each acclaim with a matching card.
    for (const c of Object.values(state.clearings)) {
      if (!c.tokens.some((t) => t.type === 'acclaim') || p.protectedAcclaimClearingsThisTurn.includes(c.id)) continue;
      const cardId =
        p.hand.find((cid) => ALL_CARDS[cid]?.suit !== 'bird' && cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, false)) ??
        p.hand.find((cid) => cardMatchesClearing(state, ALL_CARDS[cid]!.suit, c.id, true));
      if (!cardId) continue;
      const act: Action = { type: 'knavesProtect', faction: 'knaves', clearingId: c.id, cardId };
      if (tryCandidate(state, act)) return act;
    }
  }

  return { type: 'endPhase', faction: 'knaves' };
}
