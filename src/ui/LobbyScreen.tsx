import React, { useState } from 'react';
import { FACTIONS } from '@/game/cards';
import { MAP_SPECS } from '@/game/maps';
import type { DeckId, FactionId, MapId, SeatKind } from '@/game/types';
import { roomLink } from '@/net';
import { lobbyStartProblem, useNetworkStore } from '@/store/networkStore';
import { FactionEmblem } from './svgArt';

const ALL_FACTIONS = Object.keys(FACTIONS) as FactionId[];

export const LobbyScreen: React.FC = () => {
  const roomCode = useNetworkStore((s) => s.roomCode);
  const role = useNetworkStore((s) => s.role);
  const lobby = useNetworkStore((s) => s.lobby);
  const chat = useNetworkStore((s) => s.chat);
  const leaveRoom = useNetworkStore((s) => s.leaveRoom);
  const hostAddSeat = useNetworkStore((s) => s.hostAddSeat);
  const hostRemoveSeat = useNetworkStore((s) => s.hostRemoveSeat);
  const setSeatFaction = useNetworkStore((s) => s.setSeatFaction);
  const setSeatKind = useNetworkStore((s) => s.setSeatKind);
  const hostUpdateSettings = useNetworkStore((s) => s.hostUpdateSettings);
  const hostStartGame = useNetworkStore((s) => s.hostStartGame);
  const sendChat = useNetworkStore((s) => s.sendChat);

  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);

  const problem = lobbyStartProblem(lobby);
  const inviteUrl = roomCode ? roomLink(roomCode) : '';

  const copyInvite = () => {
    if (!inviteUrl) return;
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="lobby-screen">
      <div className="lobby-header">
        <div>
          <h2>Online Room: {roomCode ?? '...'}</h2>
          <p className="muted-text">Share this code or invite link with friends to join.</p>
        </div>
        <div className="lobby-header-actions">
          <button className="btn btn-sm" onClick={copyInvite}>
            {copied ? 'Copied Link!' : 'Copy Invite Link'}
          </button>
          <button className="btn btn-sm btn-danger" onClick={leaveRoom}>
            Leave Room
          </button>
        </div>
      </div>

      <div className="lobby-grid">
        <div className="lobby-main">
          <div className="setup-options-row">
            <label>
              Map
              <select
                disabled={role !== 'host'}
                value={lobby.settings.mapId}
                onChange={(e) => hostUpdateSettings({ mapId: e.target.value as MapId })}
              >
                {Object.values(MAP_SPECS).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Deck
              <select
                disabled={role !== 'host'}
                value={lobby.settings.deckId}
                onChange={(e) => hostUpdateSettings({ deckId: e.target.value as DeckId })}
              >
                <option value="standard">Standard Deck</option>
                <option value="exiles">Exiles &amp; Partisans Deck</option>
              </select>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                disabled={role !== 'host'}
                checked={lobby.settings.useHirelings}
                onChange={(e) => hostUpdateSettings({ useHirelings: e.target.checked })}
              />
              Hirelings
            </label>
          </div>

          <div className="seats-header">
            <h3>Seats ({lobby.seats.length} / 6)</h3>
            {role === 'host' && (
              <div className="action-row">
                <button className="btn btn-xs" onClick={() => hostAddSeat('ai')}>
                  + Add AI Seat
                </button>
                <button className="btn btn-xs" onClick={() => hostAddSeat('bot')}>
                  + Add Clockwork Bot
                </button>
              </div>
            )}
          </div>

          <div className="seats-list">
            {lobby.seats.map((seat, idx) => (
              <div key={idx} className="seat-row" style={{ borderLeftColor: FACTIONS[seat.faction].color }}>
                <FactionEmblem faction={seat.faction} size={26} />
                <strong>{seat.name}</strong>
                <select
                  value={seat.faction}
                  onChange={(e) => setSeatFaction(idx, e.target.value as FactionId)}
                >
                  {ALL_FACTIONS.map((f) => (
                    <option key={f} value={f}>
                      {FACTIONS[f].name}
                    </option>
                  ))}
                </select>
                {role === 'host' && (
                  <select
                    value={seat.seatKind}
                    onChange={(e) => setSeatKind(idx, e.target.value as SeatKind)}
                  >
                    <option value="human">Human</option>
                    <option value="ai">Heuristic AI</option>
                    <option value="bot">Clockwork Bot</option>
                  </select>
                )}
                {role === 'host' && idx > 0 && (
                  <button className="btn btn-xs btn-danger" onClick={() => hostRemoveSeat(idx)}>
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>

          {problem && <div className="error-banner">{problem}</div>}

          {role === 'host' && (
            <button
              className="btn btn-lg btn-primary start-btn"
              disabled={Boolean(problem)}
              onClick={() => void hostStartGame()}
            >
              Start Online Match →
            </button>
          )}
        </div>

        <div className="lobby-chat">
          <h3>Room Chat</h3>
          <div className="chat-messages">
            {chat.map((m) => (
              <div key={m.id} className={`chat-line ${m.kind}`}>
                <strong>{m.senderName}: </strong>
                <span>{m.text}</span>
              </div>
            ))}
          </div>
          <form
            className="chat-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              sendChat(chatText);
              setChatText('');
            }}
          >
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Send a message..."
            />
            <button type="submit" className="btn btn-sm btn-primary">
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
