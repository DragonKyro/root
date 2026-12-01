import React, { useState } from 'react';
import { FACTIONS } from '@/game/cards';
import { canInitiateBattle } from '@/game/combat';
import type { FactionId } from '@/game/types';
import type { FactionActionProps } from './types';

type Cost = 1 | 2 | 3 | 4;
const COSTS: Cost[] = [1, 2, 3, 4];

function fundSummary(funds: FactionId[]): string {
  const counts = new Map<FactionId, number>();
  for (const f of funds) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts].map(([f, n]) => `${FACTIONS[f].shortName} ×${n}`).join(', ') || 'none';
}

/** Riverfolk Company: Daylight funds actions (Law 11.5) and Evening Set Costs (11.6.2). */
export const RiverfolkActions: React.FC<FactionActionProps> = (props) => {
  const {
    game,
    p,
    activeFaction,
    curClearingId,
    onDispatch,
    moveFrom,
    moveTo,
    moveCount,
  } = props;
  const [fundSel, setFundSel] = useState<FactionId | ''>('');
  const [prices, setPrices] = useState<{ handCard: Cost; riverboats: Cost; mercenaries: Cost } | null>(null);

  if (activeFaction !== 'riverfolk') return null;

  const owners = [...new Set(p.funds)];
  const fundOwner = fundSel && owners.includes(fundSel) ? fundSel : undefined; // undefined = engine default
  const fundLabel = fundOwner ? FACTIONS[fundOwner].shortName : 'auto';
  const enemiesHere = game.factions.filter((f) => f !== 'riverfolk' && canInitiateBattle(game, 'riverfolk', f, curClearingId));
  const curPrices = prices ?? p.serviceCosts;

  return (
    <div className="action-box">
      <h4>
        Riverfolk Company · Funds: {fundSummary(p.funds)} · Committed {p.committed.length} · Payments {p.payments.length}
      </h4>
      {game.turnPhase === 'daylight' && (
        <>
          <div className="action-row">
            <label>
              Fund to use
              <select value={fundOwner ?? ''} onChange={(e) => setFundSel(e.target.value as FactionId | '')}>
                <option value="">auto (keep pairs)</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {FACTIONS[o].shortName} ({p.funds.filter((x) => x === o).length})
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-sm" onClick={() => onDispatch({ type: 'riverfolkDraw', faction: 'riverfolk', fundOwner })}>
              Draw (commit {fundLabel})
            </button>
            <button className="btn btn-sm" onClick={() => onDispatch({ type: 'riverfolkRecruit', faction: 'riverfolk', clearingId: curClearingId, fundOwner })}>
              Recruit on river #{curClearingId} (spend {fundLabel})
            </button>
            <button
              className="btn btn-sm"
              onClick={() =>
                onDispatch({ type: 'move', faction: 'riverfolk', fromClearingId: moveFrom, toClearingId: moveTo, count: moveCount, fundOwner })
              }
            >
              Move #{moveFrom}→#{moveTo} ×{moveCount} (commit {fundLabel})
            </button>
            {enemiesHere.map((d) => (
              <button
                key={d}
                className="btn btn-sm btn-danger"
                onClick={() => onDispatch({ type: 'battle', faction: 'riverfolk', clearingId: curClearingId, defender: d, fundOwner })}
              >
                Battle {FACTIONS[d].shortName} #{curClearingId} (commit {fundLabel})
              </button>
            ))}
          </div>
          <div className="action-row">
            <button
              className="btn btn-sm btn-primary"
              onClick={() => onDispatch({ type: 'riverfolkTradePost', faction: 'riverfolk', clearingId: curClearingId })}
            >
              Establish Trade Post #{curClearingId} (spend 2 of the ruler's funds)
            </button>
          </div>
        </>
      )}
      {game.turnPhase === 'evening' && (
        <div className="action-row">
          <span className="muted-text">Set Costs (11.6.2):</span>
          {(['handCard', 'riverboats', 'mercenaries'] as const).map((svc) => (
            <label key={svc}>
              {svc === 'handCard' ? 'Hand Card' : svc === 'riverboats' ? 'Riverboats' : 'Mercenaries'}
              <select
                value={curPrices[svc]}
                onChange={(e) => setPrices({ ...curPrices, [svc]: Number(e.target.value) as Cost })}
              >
                {COSTS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
          ))}
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              if (onDispatch({ type: 'riverfolkSetPrices', faction: 'riverfolk', ...curPrices })) setPrices(null);
            }}
          >
            Set Costs
          </button>
        </div>
      )}
    </div>
  );
};
