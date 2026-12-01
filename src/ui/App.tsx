import React, { useEffect } from 'react';
import { roomCodeFromUrl } from '@/net';
import { useGameStore } from '@/store/gameStore';
import { useNetworkStore, warmUpNetwork } from '@/store/networkStore';
import { AIDriver } from './AIDriver';
import { ArtDefs } from './art/ArtDefs';
import { GameScreen } from './GameScreen';
import { LobbyScreen } from './LobbyScreen';
import { MenuScreen } from './MenuScreen';
import { RulesModal } from './RulesModal';

export const App: React.FC = () => {
  const screen = useGameStore((s) => s.screen);
  const showRulesModal = useGameStore((s) => s.showRulesModal);
  const setShowRulesModal = useGameStore((s) => s.setShowRulesModal);

  useEffect(() => {
    warmUpNetwork();
    const code = roomCodeFromUrl();
    if (code) {
      const net = useNetworkStore.getState();
      void net.joinRoom(code, net.myDisplayName || 'Woodlander');
    }
  }, []);

  return (
    <div className="app-root">
      <ArtDefs />
      <AIDriver />
      {screen === 'menu' && <MenuScreen />}
      {screen === 'lobby' && <LobbyScreen />}
      {screen === 'game' && <GameScreen />}
      {showRulesModal && <RulesModal onClose={() => setShowRulesModal(false)} />}
    </div>
  );
};
