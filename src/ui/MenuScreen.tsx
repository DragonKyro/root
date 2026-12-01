import React, { useState } from 'react';
import { FACTIONS, LANDMARK_DEFS, VAGABOND_CHARACTERS } from '@/game/cards';
import { MAP_SPECS } from '@/game/maps';
import { BOT_DIFFICULTIES, isClockworkBotFaction, VAGABOT_CHARACTERS } from '@/game/bots/meta';
import { DEFAULT_ADSET_FACTIONS, validateSetupOptions } from '@/game/setup';
import type {
  BotDifficulty,
  CreateGameOptions,
  DeckId,
  FactionId,
  LandmarkId,
  MapId,
  SeatKind,
  SetupMode,
  VagabondCharacterId,
} from '@/game/types';
import { useGameStore } from '@/store/gameStore';
import { useNetworkStore } from '@/store/networkStore';
import { FactionEmblem } from './svgArt';
import { AmbientLayer } from './art/BoardFx';
import { MenuHeroArt } from './art/MenuHeroArt';

const ALL_FACTIONS = Object.keys(FACTIONS) as FactionId[];

interface SeatDraft {
  faction: FactionId;
  name: string;
  seatKind: SeatKind;
  vagabondCharacter: VagabondCharacterId;
  /** Clockwork bot difficulty (Law of Rootbotics 3.3.1). */
  botDifficulty?: BotDifficulty;
}

export const MenuScreen: React.FC = () => {
  const startLocalGame = useGameStore((s) => s.startLocalGame);
  const setShowRulesModal = useGameStore((s) => s.setShowRulesModal);

  const myDisplayName = useNetworkStore((s) => s.myDisplayName);
  const createRoom = useNetworkStore((s) => s.createRoom);
  const joinRoom = useNetworkStore((s) => s.joinRoom);
  const netError = useNetworkStore((s) => s.errorMessage);

  const [playerName, setPlayerName] = useState(myDisplayName || 'Woodlander');
  const [joinCode, setJoinCode] = useState('');

  const [mapId, setMapId] = useState<MapId>('autumn');
  const [deckId, setDeckId] = useState<DeckId>('standard');
  const [setupMode, setSetupMode] = useState<SetupMode>('standard');
  const [useHirelings, setUseHirelings] = useState(false);
  const [useLandmarks, setUseLandmarks] = useState<LandmarkId[]>([]);
  const [landmarkCount, setLandmarkCount] = useState<1 | 2>(1);
  const [interactiveSetup, setInteractiveSetup] = useState(true);
  const [randomSeating, setRandomSeating] = useState(true);
  const [adsetPool, setAdsetPool] = useState<FactionId[]>([...DEFAULT_ADSET_FACTIONS]);
  const [coopBots, setCoopBots] = useState(false);
  const [seats, setSeats] = useState<SeatDraft[]>([
    { faction: 'marquise', name: 'Marquise de Cat', seatKind: 'human', vagabondCharacter: 'thief' },
    { faction: 'eyrie', name: 'Eyrie Dynasties', seatKind: 'ai', vagabondCharacter: 'thief' },
    { faction: 'alliance', name: 'Woodland Alliance', seatKind: 'ai', vagabondCharacter: 'thief' },
    { faction: 'vagabond', name: 'Vagabond', seatKind: 'ai', vagabondCharacter: 'thief' },
  ]);

  const totalReach = seats.reduce((acc, s) => acc + FACTIONS[s.faction].reach, 0);

  const addSeat = () => {
    if (seats.length >= 6) return;
    const used = new Set(seats.map((s) => s.faction));
    const nextF =
      ALL_FACTIONS.find(
        (f) =>
          !used.has(f) &&
          !(f === 'knaves' && (used.has('vagabond') || used.has('vagabond2'))) &&
          !((f === 'vagabond' || f === 'vagabond2') && used.has('knaves')),
      ) ?? 'lizard';
    setSeats([
      ...seats,
      {
        faction: nextF,
        name: FACTIONS[nextF].name,
        seatKind: 'ai',
        vagabondCharacter: 'thief',
      },
    ]);
  };

  const removeSeat = (idx: number) => {
    if (seats.length <= 2) return;
    setSeats(seats.filter((_, i) => i !== idx));
  };

  const buildOptions = (): CreateGameOptions => ({
    seed: Math.floor(Math.random() * 0x7fffffff),
    mapId,
    deckId,
    setupMode,
    useHirelings,
    useLandmarks,
    landmarkCount: Math.min(landmarkCount, Math.max(1, useLandmarks.length)) as 1 | 2,
    // Humans make every setup choice (5.1.7 / A.8.3); seating and first player are random (5.1.1 / A.4).
    interactiveSetup,
    randomSeating,
    ...(setupMode === 'adset' ? { adsetFactions: adsetPool } : {}),
    seats: seats.map((s) => ({
      faction: s.faction,
      name: s.name,
      seatKind: s.seatKind,
      vagabondCharacter: s.vagabondCharacter,
      botDifficulty: s.seatKind === 'bot' ? s.botDifficulty ?? 'default' : undefined,
    })),
    cooperativeBotMode: coopBots && seats.some((s) => s.seatKind === 'bot') ? true : undefined,
  });
  let setupProblem: string | null = null;
  try {
    validateSetupOptions(buildOptions());
  } catch (e) {
    setupProblem = (e as Error).message;
  }
  const handleStartLocal = () => {
    if (!setupProblem) startLocalGame(buildOptions());
  };
  const toggleAdset = (f: FactionId) =>
    setAdsetPool((pool) => {
      if (pool.includes(f)) return pool.filter((x) => x !== f);
      // A.8.1: the pool cannot include both the Vagabond and the Knaves.
      const isVb = (x: FactionId) => x === 'vagabond' || x === 'vagabond2';
      return [...pool.filter((x) => (f === 'knaves' ? !isVb(x) : isVb(f) ? x !== 'knaves' : true)), f];
    });

  const applyPreset = (factionsList: FactionId[], map: MapId = 'autumn', deck: DeckId = 'standard') => {
    setMapId(map);
    setDeckId(deck);
    setSeats(
      factionsList.map((f, idx) => ({
        faction: f,
        name: FACTIONS[f].name,
        seatKind: idx === 0 ? 'human' : 'ai',
        vagabondCharacter: f === 'vagabond2' ? 'vagrant' : 'thief',
      })),
    );
  };

  return (
    <div className="menu-screen">
      <header className="menu-hero">
        <MenuHeroArt />
        <AmbientLayer mapId="autumn" />
        <div className="menu-title-row">
          <div>
            <h1>ROOT</h1>
            <p className="menu-subtitle">
              A Game of Woodland Might and Right — Base Game + Riverfolk + Underworld + Marauder + Homeland + Clockwork
            </p>
          </div>
          <button className="btn btn-secondary" onClick={() => setShowRulesModal(true)}>
            📖 Law of Root Rulebook
          </button>
        </div>
      </header>

      <div className="menu-grid">
        {/* Local / Solo / Hot-Seat Game Setup */}
        <section className="menu-card">
          <h2>Local / Solo / Bot Table Setup</h2>

          <div className="preset-bar">
            <span>Presets:</span>
            <button
              className="btn btn-xs"
              onClick={() => applyPreset(['marquise', 'eyrie', 'alliance', 'vagabond'], 'autumn', 'standard')}
            >
              Base 4P Classic
            </button>
            <button
              className="btn btn-xs"
              onClick={() => applyPreset(['marquise', 'eyrie', 'lizard', 'riverfolk'], 'winter', 'standard')}
            >
              Riverfolk Expansion
            </button>
            <button
              className="btn btn-xs"
              onClick={() => applyPreset(['duchy', 'corvid', 'eyrie', 'alliance'], 'mountain', 'exiles')}
            >
              Underworld (Mountain)
            </button>
            <button
              className="btn btn-xs"
              onClick={() => applyPreset(['hundreds', 'keepers', 'marquise', 'corvid'], 'lake', 'exiles')}
            >
              Marauder Clash
            </button>
            <button
              className="btn btn-xs"
              onClick={() => applyPreset(['diaspora', 'council', 'knaves', 'hundreds'], 'marsh', 'exiles')}
            >
              Homeland Expansion
            </button>
          </div>

          <div className="setup-options-row">
            <label>
              Woodland Map
              <select value={mapId} onChange={(e) => setMapId(e.target.value as MapId)}>
                {Object.values(MAP_SPECS).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.expansion})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Shared Deck
              <select value={deckId} onChange={(e) => setDeckId(e.target.value as DeckId)}>
                <option value="standard">Standard Deck (54 Cards)</option>
                <option value="exiles">Exiles &amp; Partisans Deck (54 Cards)</option>
              </select>
            </label>

            <label>
              Setup Mode
              <select value={setupMode} onChange={(e) => setSetupMode(e.target.value as SetupMode)}>
                <option value="standard">Standard Setup</option>
                <option value="adset">Advanced Setup (ADSET)</option>
              </select>
            </label>
          </div>

          <div className="setup-toggles-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={useHirelings}
                onChange={(e) => setUseHirelings(e.target.checked)}
              />
              Include 3 Hirelings (4 / 8 / 12 VP Thresholds)
            </label>
            <label className="checkbox-label" title="Humans choose corners, leaders, characters, ... themselves (Law 5.1.7)">
              <input type="checkbox" checked={interactiveSetup} onChange={(e) => setInteractiveSetup(e.target.checked)} />
              Players make their setup choices
            </label>
            <label className="checkbox-label" title="Law 5.1.1 / A.4">
              <input type="checkbox" checked={randomSeating} onChange={(e) => setRandomSeating(e.target.checked)} />
              Random seating &amp; first player
            </label>
          </div>

          <div className="setup-toggles-row" title="A.5: choose the landmark cards to deal from; 1 or 2 are dealt at random and set up by the last players in turn order.">
            <span className="muted-text">Landmarks (A.5):</span>
            {(Object.keys(LANDMARK_DEFS) as LandmarkId[]).map((lm) => (
              <label key={lm} className="checkbox-label" title={LANDMARK_DEFS[lm].description}>
                <input
                  type="checkbox"
                  checked={useLandmarks.includes(lm)}
                  onChange={(e) => {
                    if (e.target.checked) setUseLandmarks([...useLandmarks, lm]);
                    else setUseLandmarks(useLandmarks.filter((x) => x !== lm));
                  }}
                />
                {LANDMARK_DEFS[lm].name}
              </label>
            ))}
            {useLandmarks.length > 1 && (
              <select value={landmarkCount} onChange={(e) => setLandmarkCount(Number(e.target.value) as 1 | 2)}>
                <option value={1}>Deal 1 landmark</option>
                <option value={2}>Deal 2 landmarks</option>
              </select>
            )}
          </div>

          {setupMode === 'adset' && (
            <div className="setup-toggles-row" title="A.8.1 draft pool: one militant card plus one card per player is dealt from these.">
              <span className="muted-text">
                Advanced Setup draft pool (seats' factions are placeholders; bots keep theirs):
              </span>
              {ALL_FACTIONS.map((f) => (
                <button
                  key={f}
                  className={`btn btn-xs ${adsetPool.includes(f) ? 'btn-primary' : ''}`}
                  title={`${FACTIONS[f].name} (${FACTIONS[f].isMilitant ? 'militant' : 'insurgent'})`}
                  onClick={() => toggleAdset(f)}
                >
                  {FACTIONS[f].shortName}
                  {FACTIONS[f].isMilitant ? ' ⚔' : ''}
                </button>
              ))}
            </div>
          )}

          <div className="seats-header">
            <h3>
              Factions ({seats.length} Players · Total Reach: {totalReach})
            </h3>
            <button className="btn btn-xs" disabled={seats.length >= 6} onClick={addSeat}>
              + Add Faction Seat
            </button>
          </div>

          <div className="seats-list">
            {seats.map((seat, idx) => {
              const fm = FACTIONS[seat.faction];
              return (
                <div key={idx} className="seat-row" style={{ borderLeftColor: fm.color }}>
                  <FactionEmblem faction={seat.faction} size={28} />
                  <select
                    value={seat.faction}
                    onChange={(e) => {
                      const nextF = e.target.value as FactionId;
                      setSeats(
                        seats.map((s, i) =>
                          i === idx ? { ...s, faction: nextF, name: FACTIONS[nextF].name } : s,
                        ),
                      );
                    }}
                  >
                    {ALL_FACTIONS.map((f) => (
                      <option key={f} value={f}>
                        {FACTIONS[f].name} ({FACTIONS[f].expansion}) [Reach {FACTIONS[f].reach}]
                      </option>
                    ))}
                  </select>

                  <select
                    value={seat.seatKind}
                    onChange={(e) =>
                      setSeats(
                        seats.map((s, i) => {
                          if (i !== idx) return s;
                          const seatKind = e.target.value as SeatKind;
                          // The Vagabot only has the Rootbotics characters (RB 7.7).
                          const vagabondCharacter =
                            seatKind === 'bot' && !VAGABOT_CHARACTERS.includes(s.vagabondCharacter)
                              ? s.faction === 'vagabond2'
                                ? 'vagrant'
                                : 'thief'
                              : s.vagabondCharacter;
                          return { ...s, seatKind, vagabondCharacter };
                        }),
                      )
                    }
                  >
                    <option value="human">Human</option>
                    <option value="ai">Heuristic AI</option>
                    {(isClockworkBotFaction(seat.faction) || seat.seatKind === 'bot') && (
                      <option value="bot">Clockwork Bot</option>
                    )}
                  </select>

                  {seat.seatKind === 'bot' && isClockworkBotFaction(seat.faction) && (
                    <select
                      title="Bot difficulty (Law of Rootbotics 3.3.1)"
                      value={seat.botDifficulty ?? 'default'}
                      onChange={(e) =>
                        setSeats(
                          seats.map((s, i) =>
                            i === idx ? { ...s, botDifficulty: e.target.value as BotDifficulty } : s,
                          ),
                        )
                      }
                    >
                      {BOT_DIFFICULTIES.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {seat.seatKind === 'bot' && !isClockworkBotFaction(seat.faction) && (
                    <span className="muted-text">No Clockwork bot for this faction — choose Human or AI.</span>
                  )}
                  {seat.seatKind === 'bot' &&
                    (seat.faction === 'vagabond' || seat.faction === 'vagabond2') &&
                    !VAGABOT_CHARACTERS.includes(seat.vagabondCharacter) && (
                      <span className="muted-text">The Vagabot can be Thief, Tinker, Ranger, Vagrant, Scoundrel or Arbiter.</span>
                    )}

                  {(seat.faction === 'vagabond' || seat.faction === 'vagabond2') && (
                    <select
                      value={seat.vagabondCharacter}
                      onChange={(e) =>
                        setSeats(
                          seats.map((s, i) =>
                            i === idx
                              ? { ...s, vagabondCharacter: e.target.value as VagabondCharacterId }
                              : s,
                          ),
                        )
                      }
                    >
                      {Object.values(VAGABOND_CHARACTERS).map((vc) => (
                        <option key={vc.id} value={vc.id}>
                          {vc.name} ({vc.expansion})
                        </option>
                      ))}
                    </select>
                  )}

                  {seats.length > 2 && (
                    <button className="btn btn-xs btn-danger" onClick={() => removeSeat(idx)}>
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {seats.some((s) => s.seatKind === 'bot') && (
            <label className="muted-text" title="Law of Rootbotics: Fully Cooperative Play">
              <input type="checkbox" checked={coopBots} onChange={(e) => setCoopBots(e.target.checked)} /> Fully
              cooperative vs. the bots (every human must reach 30 VP before any bot does)
            </label>
          )}

          {setupProblem && <div className="error-banner">{setupProblem}</div>}

          <button className="btn btn-lg btn-primary start-btn" disabled={Boolean(setupProblem)} onClick={handleStartLocal}>
            Start Woodland Battle →
          </button>
        </section>

        {/* Online Multiplayer via Firebase Realtime Database */}
        <section className="menu-card">
          <h2>Online Multiplayer (Firebase RTDB)</h2>
          <p className="muted-text">
            Host a room or join friends with a 4-letter code. Data is synced in real time under <code>/root</code>.
          </p>

          <div className="online-form">
            <label>
              Your Display Name
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Woodlander"
              />
            </label>

            <button
              className="btn btn-primary"
              onClick={() => void createRoom(playerName || 'Woodlander')}
            >
              Create Online Room
            </button>

            <div className="join-row">
              <input
                type="text"
                maxLength={6}
                placeholder="Room Code (e.g. WOOD)"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              />
              <button
                className="btn btn-secondary"
                disabled={joinCode.trim().length < 3}
                onClick={() => void joinRoom(joinCode, playerName || 'Woodlander')}
              >
                Join Room
              </button>
            </div>

            {netError && <div className="error-banner">{netError}</div>}
          </div>
        </section>
      </div>
    </div>
  );
};
