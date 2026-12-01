import React from 'react';
import { areEnemies } from '@/game/rules';
import type { FactionActionProps } from './types';

/** Twilight Council Entreating taken by an enemy on their own turn (Law 17.2.4). Renders nothing when not applicable. */
export const CouncilEntreatPanel: React.FC<FactionActionProps> = ({ game, activeFaction, curClearingId, onDispatch }) => {
  if (!game.players.council || activeFaction === 'council' || !areEnemies(game, activeFaction, 'council')) return null;
  const governing = Object.values(game.clearings).filter((c) => c.tokens.some((t) => t.type === 'assembly_governing'));
  if (governing.length === 0) return null;
  const curGoverning = governing.some((c) => c.id === curClearingId);
  return (
    <div className="action-box">
      <h4>Entreat the Twilight Council</h4>
      <div className="action-row">
        <span className="muted-text">Governing at: {governing.map((c) => `#${c.id}`).join(', ')}</span>
        <button
          className="btn btn-sm"
          disabled={!curGoverning}
          title="17.2.4: force the Council to flip this assembly to Closed (they may place or gain Loyalists)"
          onClick={() => onDispatch({ type: 'councilEntreat', faction: activeFaction, clearingId: curClearingId })}
        >
          Entreat at #{curClearingId}
        </button>
      </div>
    </div>
  );
};
