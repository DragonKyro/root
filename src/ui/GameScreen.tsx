import React from 'react';
import { ALL_CARDS, FACTIONS } from '@/game/cards';
import { MAP_SPECS } from '@/game/maps';
import type { CraftableItemType } from '@/game/types';
import { useGameStore } from '@/store/gameStore';
import { useNetworkStore } from '@/store/networkStore';
import { ActionPanel } from './ActionPanel';
import { FactionBoardsPanel } from './FactionBoardsPanel';
import { HirelingsSummary } from './HirelingsSummary';
import { MatchCharts } from './MatchCharts';
import { FactionEmblem, ItemIcon, SuitIcon } from './svgArt';
import { WoodlandBoard } from './WoodlandBoard';
import { useFxPrefs } from './art/fxPrefs';

export const GameScreen: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const error = useGameStore((s) => s.error);
  const clearError = useGameStore((s) => s.clearError);
  const dispatch = useGameStore((s) => s.dispatch);
  const undo = useGameStore((s) => s.undo);
  const undoStack = useGameStore((s) => s.undoStack);
  const selectedClearingId = useGameStore((s) => s.selectedClearingId);
  const setSelectedClearingId = useGameStore((s) => s.setSelectedClearingId);
  const viewingFaction = useGameStore((s) => s.viewingFaction);
  const setViewingFaction = useGameStore((s) => s.setViewingFaction);
  const setShowRulesModal = useGameStore((s) => s.setShowRulesModal);
  const setScreen = useGameStore((s) => s.setScreen);
  const aiSpeedMs = useGameStore((s) => s.aiSpeedMs);
  const setAiSpeedMs = useGameStore((s) => s.setAiSpeedMs);

  const connection = useNetworkStore((s) => s.connection);
  const roomCode = useNetworkStore((s) => s.roomCode);
  const leaveRoom = useNetworkStore((s) => s.leaveRoom);
  const fxEnabled = useFxPrefs((s) => s.enabled);
  const toggleFx = useFxPrefs((s) => s.toggle);

  if (!game) return null;

  const activeFaction = game.factions[game.activePlayerIndex]!;
  const currentViewing = viewingFaction && game.players[viewingFaction] ? viewingFaction : activeFaction;

  return (
    <div className={`game-screen${fxEnabled ? '' : ' fx-off'}`}>
      {/* Top Bar */}
      <header className="game-topbar">
        <div className="topbar-left">
          <strong className="brand-logo">ROOT</strong>
          <span className="map-badge">
            {MAP_SPECS[game.mapId].name} · {game.deckId === 'exiles' ? 'Exiles & Partisans' : 'Standard'} Deck
          </span>
          {connection === 'in-game' && roomCode && (
            <span className="room-badge">Room: {roomCode}</span>
          )}
        </div>

        {/* Shared Item Supply on Map */}
        <div className="topbar-supply">
          <span>Map Supply:</span>
          {(Object.keys(game.itemSupply) as CraftableItemType[]).map((item) => {
            const count = game.itemSupply[item];
            return (
              <span key={item} className="supply-item-chip" style={{ opacity: count > 0 ? 1 : 0.35 }}>
                <ItemIcon item={item} size={18} /> ×{count}
              </span>
            );
          })}
          <span>Deck: {game.deck.length}</span>
          <span>Discard: {game.discardPile.length}</span>
          {game.availableDominance.length > 0 && (
            <span>
              Available Dom:{' '}
              {game.availableDominance.map((cid) => (
                <SuitIcon key={cid} suit={ALL_CARDS[cid]?.suit ?? 'bird'} size={15} />
              ))}
            </span>
          )}
        </div>

        <div className="topbar-right">
          <label className="speed-select">
            AI Speed
            <select value={aiSpeedMs} onChange={(e) => setAiSpeedMs(Number(e.target.value))}>
              <option value={800}>Slow</option>
              <option value={450}>Normal</option>
              <option value={120}>Fast</option>
            </select>
          </label>
          {connection !== 'in-game' && (
            <button
              className="btn btn-xs"
              disabled={undoStack.length === 0}
              onClick={undo}
              title="Undo last local action"
            >
              ↶ Undo ({undoStack.length})
            </button>
          )}
          <button
            className={`btn btn-xs btn-fx${fxEnabled ? ' is-on' : ''}`}
            onClick={toggleFx}
            aria-pressed={fxEnabled}
            title="Toggle board animations and ambient effects"
          >
            ✦ FX {fxEnabled ? 'On' : 'Off'}
          </button>
          <button className="btn btn-xs" onClick={() => setShowRulesModal(true)}>
            ? Rules
          </button>
          <button
            className="btn btn-xs btn-danger"
            onClick={() => {
              if (connection === 'in-game') leaveRoom();
              else setScreen('menu');
            }}
          >
            Exit
          </button>
        </div>
      </header>

      {/* Error Toast */}
      {error && (
        <div className="error-toast" onClick={clearError}>
          <span>⚠ {error}</span>
          <button className="btn btn-xs">Dismiss</button>
        </div>
      )}

      {/* Victory Banner */}
      {game.phase === 'gameOver' && game.winner && (
        <div className="victory-banner">
          <FactionEmblem faction={game.winner} size={40} />
          <div>
            <h2>{ game.winReason ?? `${FACTIONS[game.winner].name} Wins the Woodland!` }</h2>
            {game.coWinner && (
              <p>
                Shared Coalition Victory with{' '}
                {(game.coWinners?.length ? game.coWinners : [game.coWinner]).map((f) => FACTIONS[f].name).join(' and ')}!
              </p>
            )}
          </div>
        </div>
      )}

      {/* Main Split Layout: Left = Map + Action Bar, Right = Faction Boards + Log + Charts */}
      <div className="game-layout">
        <div className="game-left-col">
          <WoodlandBoard
            game={game}
            selectedClearingId={selectedClearingId}
            onSelectClearing={setSelectedClearingId}
          />
          <ActionPanel
            game={game}
            selectedClearingId={selectedClearingId}
            onDispatch={dispatch}
          />
        </div>

        <div className="game-right-col">
          <FactionBoardsPanel
            game={game}
            viewingFaction={currentViewing}
            onSelectFaction={(f) => setViewingFaction(f)}
          />

          {/* Hirelings Panel if enabled (Appendix H) */}
          <HirelingsSummary game={game} />

          <MatchCharts game={game} />

          {/* Action Log */}
          <div className="log-panel">
            <h4>Woodland Chronicle ({game.log.length} events)</h4>
            <div className="log-entries">
              {game.log
                .slice(-40)
                .reverse()
                .map((entry) => (
                  <div key={entry.id} className="log-line">
                    <span className="log-turn">T{entry.turn}</span>
                    <FactionEmblem faction={entry.faction} size={15} />
                    <span>{entry.text}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
