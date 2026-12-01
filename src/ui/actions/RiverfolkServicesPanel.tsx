import React, { useState } from 'react';
import { ALL_CARDS } from '@/game/cards';
import {
  riverfolkServiceBlocker,
  riverfolkServiceLimit,
  riverfolkServicesWindowOpen,
  type RiverfolkService,
} from '@/game/factions/riverfolk';
import { riverfolkBotServiceBlocker, riverfolkBotServiceCost } from '@/game/bots';
import type { FactionActionProps } from './types';

const LABELS: Record<RiverfolkService, string> = {
  handCard: 'Hand Card',
  riverboats: 'Riverboats',
  mercenaries: 'Mercenaries',
};

/** Riverfolk services bought by another player at the start of their Birdsong (Law 11.2.6). Renders nothing when not applicable. */
export const RiverfolkServicesPanel: React.FC<FactionActionProps> = ({ game, p, activeFaction, onDispatch }) => {
  const [cardSel, setCardSel] = useState<string>('');
  const [itemSel, setItemSel] = useState<string[]>([]);
  const rf = game.players.riverfolk;
  if (!rf || !riverfolkServicesWindowOpen(game, activeFaction)) return null;

  const isVb = activeFaction === 'vagabond' || activeFaction === 'vagabond2';
  const limit = riverfolkServiceLimit(game, activeFaction);
  const card = rf.hand.includes(cardSel) ? cardSel : rf.hand[0] ?? '';
  const readyItems = p.vagabondItems.filter((it) => !it.damaged && !it.exhausted);
  const items = itemSel.filter((id) => readyItems.some((it) => it.id === id));
  const toggleItem = (id: string) => setItemSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // Riverfolk Robots (Rootbotics 9.2.3): cost by your VP, paid in warriors (the bot pays for a Vagabond).
  const isBotRf = rf.seatKind === 'bot';
  const costOf = (s: RiverfolkService) => (isBotRf ? riverfolkBotServiceCost(game, activeFaction) : rf.serviceCosts[s]);
  const blockerOf = (s: RiverfolkService) =>
    isBotRf ? riverfolkBotServiceBlocker(game, activeFaction, s) : riverfolkServiceBlocker(game, activeFaction, s);
  const buy = (service: RiverfolkService) => {
    const cost = costOf(service);
    const ok = onDispatch({
      type: 'riverfolkBuyService',
      faction: activeFaction,
      service,
      cardId: service === 'handCard' ? card : undefined,
      itemIds: isVb && items.length === cost ? items : undefined,
    });
    if (ok) setItemSel([]);
  };

  return (
    <div className="action-box">
      <h4>
        Riverfolk Services (start of Birdsong) · bought {p.servicesBoughtThisTurn}/{limit}
      </h4>
      <div className="action-row">
        {rf.hand.length > 0 && (
          <select value={card} onChange={(e) => setCardSel(e.target.value)} title="Riverfolk public hand">
            {rf.hand.map((cid) => (
              <option key={cid} value={cid}>
                {ALL_CARDS[cid]?.name ?? cid} ({ALL_CARDS[cid]?.suit})
              </option>
            ))}
          </select>
        )}
        {(['handCard', 'riverboats', 'mercenaries'] as const)
          .filter((s) => !(isVb && s === 'mercenaries'))
          .map((s) => {
            const blocker = blockerOf(s);
            return (
              <button key={s} className="btn btn-sm" disabled={blocker !== null} title={blocker ?? undefined} onClick={() => buy(s)}>
                Buy {LABELS[s]} ({costOf(s)}{isBotRf && isVb ? ' Riverfolk warriors' : isVb ? ' items' : ' warriors'})
              </button>
            );
          })}
      </div>
      {isVb && !isBotRf && readyItems.length > 0 && (
        <div className="action-row">
          <span className="muted-text">Items to exhaust (default: first ready):</span>
          {readyItems.map((it) => (
            <button key={it.id} className={`btn btn-xs ${items.includes(it.id) ? 'btn-primary' : ''}`} onClick={() => toggleItem(it.id)}>
              {it.type}
            </button>
          ))}
        </div>
      )}
      <div className="muted-text">Buying ends once you take any other Birdsong action (11.2.6).</div>
    </div>
  );
};
