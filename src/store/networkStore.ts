import { create } from 'zustand';
import { FACTIONS } from '@/game/cards';
import { createGame } from '@/game/engine';
import type { Action, BotDifficulty, CreateGameOptions, FactionId, SeatKind } from '@/game/types';
import { isClockworkBotFaction } from '@/game/bots/meta';
import {
  type ChatMessage,
  type ConnectionState,
  type LobbySeat,
  type LobbySettings,
  type LobbyState,
  type LocalRole,
  type Presence,
  type RoomConnection,
  type RoomEvents,
  type RoomTransport,
  type StartRecord,
  ServerUnreachableError,
  generateRoomCode,
  getOrCreateUuid,
  getSavedDisplayName,
  normalizeRoomCode,
  saveDisplayName,
  setRoomCodeInUrl,
} from '@/net';
import { ActionSync } from './actionSync';
import {
  registerBroadcastHandler,
  registerDispatchGuard,
  registerOnlinePredicate,
  useGameStore,
  type GameSnapshot,
} from './gameStore';

declare const __APP_BUILD__: string | undefined;
export const APP_BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev';

const SYSTEM_NAME = 'System';
const ALL_FACTION_ORDER: FactionId[] = [
  'marquise',
  'eyrie',
  'alliance',
  'vagabond',
  'lizard',
  'riverfolk',
  'duchy',
  'corvid',
  'hundreds',
  'keepers',
  'diaspora',
  'council',
  'knaves',
  'vagabond2',
];

export function gameChecksum(state: unknown): string {
  const json = JSON.stringify(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function defaultLobbySettings(): LobbySettings {
  return {
    mapId: 'autumn',
    deckId: 'standard',
    setupMode: 'standard',
    useLandmarks: [],
    useHirelings: false,
  };
}

export function lobbyStartProblem(lobby: LobbyState): string | null {
  if (lobby.seats.length < 2) return 'Need at least 2 factions to start a game.';
  if (lobby.seats.length > 6) return 'Maximum 6 factions supported in a single game.';
  const chosen = lobby.seats.map((s) => s.faction);
  if (new Set(chosen).size !== chosen.length) {
    return 'Each seat must play a distinct faction.';
  }
  // Law 18.2.1 Exclusive with Vagabond: Knaves cannot be played in the same game as the Vagabond
  if (
    chosen.includes('knaves') &&
    (chosen.includes('vagabond') || chosen.includes('vagabond2'))
  ) {
    return 'Law 18.2.1: Knaves of the Deepwood cannot be played in the same game as the Vagabond.';
  }
  const noBot = lobby.seats.find((s) => s.seatKind === 'bot' && !isClockworkBotFaction(s.faction));
  if (noBot) return `${FACTIONS[noBot.faction].name} has no Clockwork bot; seat it as a human or AI.`;
  return null;
}

type LoadedTransport = RoomTransport & { warmUp: () => void };
let transportPromise: Promise<LoadedTransport> | null = null;
function loadTransport(): Promise<LoadedTransport> {
  transportPromise ??= import('@/net/firebaseRoom')
    .then((m) => m.getTransport())
    .catch((e: unknown) => {
      transportPromise = null;
      throw new ServerUnreachableError(`Could not load online transport (${(e as Error).message}).`);
    });
  return transportPromise;
}

export function warmUpNetwork(): void {
  loadTransport().then(
    (t) => t.warmUp(),
    () => {},
  );
}

interface NetStore {
  connection: ConnectionState;
  errorMessage: string | null;
  role: LocalRole;
  myUuid: string;
  myDisplayName: string;
  roomCode: string | null;
  hostUuid: string | null;
  serverConnected: boolean;
  lobby: LobbyState;
  onlineUuids: Set<string>;
  chat: ChatMessage[];

  setDisplayName: (name: string) => void;
  createRoom: (name: string) => Promise<void>;
  joinRoom: (code: string, name: string) => Promise<void>;
  leaveRoom: () => void;
  clearError: () => void;

  hostAddSeat: (seatKind: SeatKind) => void;
  hostRemoveSeat: (index: number) => void;
  setSeatFaction: (index: number, faction: FactionId) => void;
  setSeatKind: (index: number, kind: SeatKind) => void;
  /** Clockwork bot difficulty for a bot seat (Law of Rootbotics 3.3.1). */
  setSeatBotDifficulty: (index: number, difficulty: BotDifficulty) => void;
  hostUpdateSettings: (partial: Partial<LobbySettings>) => void;
  hostStartGame: () => Promise<void>;

  sendChat: (text: string) => void;
  uuidForFaction: (faction: FactionId) => string | null;
}

let conn: RoomConnection | null = null;
let session = 0;
let sync: ActionSync<GameSnapshot> | null = null;
let seatToUuid: (string | null)[] = [];
let gameStarted = false;

function emptyLobby(): LobbyState {
  return {
    hostUuid: '',
    seats: [],
    seed: Math.floor(Math.random() * 0x7fffffff),
    settings: defaultLobbySettings(),
  };
}

function nextAvailableFaction(seats: LobbySeat[]): FactionId {
  const used = new Set(seats.map((s) => s.faction));
  for (const f of ALL_FACTION_ORDER) {
    if (used.has(f)) continue;
    if (f === 'knaves' && (used.has('vagabond') || used.has('vagabond2'))) continue;
    if ((f === 'vagabond' || f === 'vagabond2') && used.has('knaves')) continue;
    return f;
  }
  return 'marquise';
}

function sysMessage(text: string, myUuid: string): ChatMessage {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    senderUuid: myUuid,
    senderName: SYSTEM_NAME,
    text,
    timestamp: Date.now(),
    kind: 'system',
  };
}

export const useNetworkStore = create<NetStore>((set, get) => {
  registerOnlinePredicate(() => {
    const c = get().connection;
    return c === 'lobby' || c === 'in-game';
  });

  registerBroadcastHandler((action, before, at) => {
    sync?.local(action, before, at);
  });

  registerDispatchGuard((action: Action) => {
    const s = get();
    if (s.connection !== 'in-game') return null;
    if (s.role === 'spectator') return "You're spectating this game.";
    const ownerUuid = s.uuidForFaction(action.faction);
    if (ownerUuid === s.myUuid || (ownerUuid === null && s.role === 'host')) {
      return null;
    }
    return `Waiting for ${FACTIONS[action.faction].shortName}'s player.`;
  });

  const myUuid = getOrCreateUuid();

  function beginSession(): number {
    session++;
    sync?.close();
    sync = null;
    conn?.leave();
    conn = null;
    seatToUuid = [];
    gameStarted = false;
    return session;
  }

  function addSystem(text: string): void {
    set({ chat: [...get().chat, sysMessage(text, get().myUuid)] });
  }

  function makeSync(): ActionSync<GameSnapshot> {
    return new ActionSync<GameSnapshot>({
      apply: (entry) => {
        useGameStore.getState().applyLocal(entry.action, entry.at);
      },
      reapply: (entry) => useGameStore.getState().applyLocal(entry.action, entry.at),
      snapshot: () => useGameStore.getState().takeSnapshot()!,
      restore: (snap) => useGameStore.getState().restoreSnapshot(snap),
      write: (seq, entry) => (conn ? conn.appendAction(seq, entry) : Promise.resolve(false)),
      dropped: (_action, why) => {
        useGameStore.setState({
          error:
            why === 'overtaken'
              ? "Another player's action arrived first; state resynchronized."
              : 'The server rejected that move.',
        });
      },
    });
  }

  function onLobby(lobby: LobbyState): void {
    const s = get();
    const me = s.myUuid;
    const toLobby = s.connection === 'connecting' && !gameStarted && !lobby.started;
    set({
      lobby,
      hostUuid: lobby.hostUuid,
      role: gameStarted ? s.role : lobby.hostUuid === me ? 'host' : 'guest',
      connection: toLobby ? 'lobby' : s.connection,
    });
    if (toLobby) {
      useGameStore.getState().setScreen('lobby');
    }
  }

  function onStart(rec: StartRecord): void {
    if (gameStarted) return;
    gameStarted = true;
    seatToUuid = rec.seatUuids.slice();
    const me = get().myUuid;
    const isPlayer = seatToUuid.includes(me);
    const role: LocalRole = rec.hostUuid === me ? 'host' : isPlayer ? 'guest' : 'spectator';
    set({
      connection: 'in-game',
      role,
      hostUuid: rec.hostUuid,
      errorMessage: null,
    });
    const g = createGame(rec.options);
    if (gameChecksum(g) !== rec.check) {
      addSystem('Warning: game state checksum mismatch; ensure all players are on the latest version.');
    }
    useGameStore.getState().setGameState(g);
    sync?.begin();
  }

  function onChat(msg: ChatMessage): void {
    if (get().chat.some((c) => c.id === msg.id)) return;
    set({ chat: [...get().chat, msg] });
  }

  function onPresence(people: Presence[]): void {
    const online = new Set(people.map((p) => p.uuid));
    online.add(get().myUuid);
    set({ onlineUuids: online });
  }

  function roomEvents(my: number): RoomEvents {
    const live = () => my === session;
    return {
      lobby: (l) => live() && onLobby(l),
      start: (r) => live() && onStart(r),
      action: (seq, entry) => live() && sync?.receive(seq, entry),
      chat: (msg) => live() && onChat(msg),
      presence: (p) => live() && onPresence(p),
      connected: (up) => live() && set({ serverConnected: up }),
    };
  }

  function editLobby(edit: (l: LobbyState) => LobbyState | null): Promise<LobbyState | null> {
    if (!conn) return Promise.resolve(null);
    return conn.updateLobby(edit).catch(() => null);
  }

  return {
    connection: 'disconnected',
    errorMessage: null,
    role: 'solo',
    myUuid,
    myDisplayName: getSavedDisplayName() || 'Woodlander',
    roomCode: null,
    hostUuid: null,
    serverConnected: true,
    lobby: emptyLobby(),
    onlineUuids: new Set(),
    chat: [],

    setDisplayName: (name) => {
      saveDisplayName(name);
      set({ myDisplayName: name });
    },

    createRoom: async (name) => {
      saveDisplayName(name);
      const my = beginSession();
      const me = get().myUuid;
      const lobby: LobbyState = {
        hostUuid: me,
        seats: [
          { uuid: me, name, seatKind: 'human', faction: 'marquise' },
          { uuid: null, name: 'Eyrie AI', seatKind: 'ai', faction: 'eyrie' },
        ],
        seed: Math.floor(Math.random() * 0x7fffffff),
        settings: defaultLobbySettings(),
      };
      sync = makeSync();
      set({
        connection: 'connecting',
        role: 'host',
        myDisplayName: name,
        roomCode: null,
        hostUuid: me,
        errorMessage: null,
        lobby,
        onlineUuids: new Set([me]),
        chat: [],
      });
      try {
        const transport = await loadTransport();
        let c: RoomConnection | null = null;
        for (let attempt = 0; attempt < 6 && !c && my === session; attempt++) {
          c = await transport.createRoom(
            generateRoomCode(),
            { hostUuid: me, createdAt: Date.now(), build: APP_BUILD },
            lobby,
            { uuid: me, name },
            roomEvents(my),
          );
        }
        if (my !== session) {
          c?.leave();
          return;
        }
        if (!c) throw new Error('Could not allocate room code.');
        conn = c;
        setRoomCodeInUrl(c.code);
        set({ roomCode: c.code, connection: 'lobby' });
        useGameStore.getState().setScreen('lobby');
      } catch (e) {
        if (my !== session) return;
        beginSession();
        set({
          connection: 'error',
          errorMessage: (e as Error).message,
        });
      }
    },

    joinRoom: async (code, name) => {
      saveDisplayName(name);
      const upper = normalizeRoomCode(code);
      const my = beginSession();
      const me = get().myUuid;
      sync = makeSync();
      set({
        connection: 'connecting',
        role: 'guest',
        myDisplayName: name,
        roomCode: upper,
        errorMessage: null,
      });
      try {
        const transport = await loadTransport();
        const c = await transport.joinRoom(upper, { uuid: me, name }, roomEvents(my));
        if (my !== session) {
          c?.leave();
          return;
        }
        if (!c) {
          beginSession();
          set({
            connection: 'error',
            errorMessage: `Room ${upper} not found.`,
          });
          return;
        }
        conn = c;
        setRoomCodeInUrl(upper);
        await editLobby((l) => {
          if (l.started) return null;
          if (l.seats.some((s) => s.uuid === me)) return null;
          const aiIdx = l.seats.findIndex((s) => s.seatKind !== 'human');
          if (aiIdx >= 0 && l.seats.length >= 4) {
            const nextSeats = l.seats.slice();
            nextSeats[aiIdx] = {
              ...nextSeats[aiIdx]!,
              uuid: me,
              name,
              seatKind: 'human',
            };
            return { ...l, seats: nextSeats };
          }
          if (l.seats.length >= 6) return null;
          const fac = nextAvailableFaction(l.seats);
          return {
            ...l,
            seats: [...l.seats, { uuid: me, name, seatKind: 'human', faction: fac }],
          };
        });
      } catch (e) {
        if (my !== session) return;
        beginSession();
        set({
          connection: 'error',
          errorMessage: (e as Error).message,
        });
      }
    },

    leaveRoom: () => {
      beginSession();
      setRoomCodeInUrl(null);
      set({
        connection: 'disconnected',
        errorMessage: null,
        role: 'solo',
        roomCode: null,
        hostUuid: null,
        lobby: emptyLobby(),
        chat: [],
      });
      useGameStore.getState().setScreen('menu');
    },

    clearError: () => set({ errorMessage: null, connection: 'disconnected' }),

    hostAddSeat: (seatKind) => {
      if (get().role !== 'host') return;
      void editLobby((l) => {
        if (l.started || l.seats.length >= 6) return null;
        const fac = nextAvailableFaction(l.seats);
        const label =
          seatKind === 'bot'
            ? `${FACTIONS[fac].shortName} Bot`
            : `${FACTIONS[fac].shortName} AI`;
        return {
          ...l,
          seats: [...l.seats, { uuid: null, name: label, seatKind, faction: fac }],
        };
      });
    },

    hostRemoveSeat: (index) => {
      if (get().role !== 'host' || index <= 0) return;
      void editLobby((l) => {
        if (l.started || index >= l.seats.length) return null;
        return { ...l, seats: l.seats.filter((_, i) => i !== index) };
      });
    },

    setSeatFaction: (index, faction) => {
      void editLobby((l) => {
        if (l.started || !l.seats[index]) return null;
        const nextSeats = l.seats.map((s, i) =>
          i === index
            ? {
                ...s,
                faction,
                name: s.seatKind === 'human' ? s.name : `${FACTIONS[faction].shortName} ${s.seatKind === 'bot' ? 'Bot' : 'AI'}`,
              }
            : s,
        );
        return { ...l, seats: nextSeats };
      });
    },

    setSeatKind: (index, seatKind) => {
      if (get().role !== 'host') return;
      void editLobby((l) => {
        if (l.started || !l.seats[index]) return null;
        const nextSeats = l.seats.map((s, i) =>
          i === index
            ? {
                ...s,
                seatKind,
                uuid: seatKind === 'human' ? s.uuid : null,
              }
            : s,
        );
        return { ...l, seats: nextSeats };
      });
    },

    setSeatBotDifficulty: (index, botDifficulty) => {
      if (get().role !== 'host') return;
      void editLobby((l) => {
        if (l.started || !l.seats[index]) return null;
        return { ...l, seats: l.seats.map((s, i) => (i === index ? { ...s, botDifficulty } : s)) };
      });
    },

    hostUpdateSettings: (partial) => {
      if (get().role !== 'host') return;
      void editLobby((l) => (l.started ? null : { ...l, settings: { ...l.settings, ...partial } }));
    },

    hostStartGame: async () => {
      const c = conn;
      const my = session;
      if (get().role !== 'host' || !c || lobbyStartProblem(get().lobby)) return;
      const final = await editLobby((l) =>
        l.started || lobbyStartProblem(l) ? null : { ...l, started: true },
      );
      if (!final || my !== session) return;

      const options: CreateGameOptions = {
        seed: final.seed,
        mapId: final.settings.mapId,
        deckId: final.settings.deckId,
        setupMode: final.settings.setupMode,
        useLandmarks: final.settings.useLandmarks,
        useHirelings: final.settings.useHirelings,
        landmarkCount: 1,
        // Players make their own setup choices (5.1.7 / A.8.3); seating and first player are random (5.1.1).
        // Every client rebuilds the same game from the seed, so this stays deterministic.
        interactiveSetup: true,
        randomSeating: true,
        seats: final.seats.map((s) => ({
          faction: s.faction,
          name: s.name,
          seatKind: s.seatKind,
          botDifficulty: s.botDifficulty,
          eyrieLeader: s.eyrieLeader,
          vagabondCharacter: s.vagabondCharacter,
          knaveCaptains: s.knaveCaptains,
        })),
      };

      const g = createGame(options);
      const record: StartRecord = {
        options,
        seatUuids: final.seats.map((s) => (s.seatKind === 'human' ? s.uuid : null)),
        hostUuid: final.hostUuid,
        startedAt: Date.now(),
        check: gameChecksum(g),
      };
      await c.start(record);
    },

    sendChat: (text) => {
      const clean = text.trim();
      if (!clean || !conn) return;
      const s = get();
      const msg: ChatMessage = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        senderUuid: s.myUuid,
        senderName: s.myDisplayName,
        text: clean,
        timestamp: Date.now(),
        kind: 'user',
      };
      void conn.sendChat(msg);
    },

    uuidForFaction: (faction) => {
      const g = useGameStore.getState().game;
      if (!g) return null;
      // Seats keep their lobby index even when seating is randomised or Advanced Setup re-keys factions.
      const idx = g.players[faction]?.seatIndex ?? -1;
      return idx >= 0 ? seatToUuid[idx] ?? null : null;
    },
  };
});
