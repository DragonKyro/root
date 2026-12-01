import React, { useEffect } from 'react';
import { chooseAction } from '@/game/ai';
import { waitingForFaction } from '@/game/engine';
import { useGameStore } from '@/store/gameStore';
import { useNetworkStore } from '@/store/networkStore';

export const AIDriver: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const aiSpeedMs = useGameStore((s) => s.aiSpeedMs);
  const dispatch = useGameStore((s) => s.dispatch);
  const connection = useNetworkStore((s) => s.connection);
  const role = useNetworkStore((s) => s.role);

  useEffect(() => {
    if (!game || game.phase === 'gameOver') return;

    // Online: only the host runs AI seats
    if (connection === 'in-game' && role !== 'host') return;

    const actor = waitingForFaction(game);
    if (!actor) return;

    const p = game.players[actor];
    if (!p || p.seatKind === 'human') return;

    const timer = setTimeout(() => {
      const latest = useGameStore.getState().game;
      if (!latest || latest.phase === 'gameOver') return;
      const latestActor = waitingForFaction(latest);
      if (latestActor !== actor) return;
      const action = chooseAction(latest, actor);
      if (action) {
        dispatch(action);
      }
    }, Math.max(40, aiSpeedMs));

    return () => clearTimeout(timer);
  }, [game, aiSpeedMs, dispatch, connection, role]);

  return null;
};
