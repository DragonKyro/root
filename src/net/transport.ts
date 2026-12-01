import type { Action } from '@/game/types';
import type {
  ChatMessage,
  LobbyState,
  LoggedAction,
  Presence,
  RoomMeta,
  StartRecord,
} from './types';

export interface RoomEvents {
  lobby: (lobby: LobbyState) => void;
  start: (start: StartRecord) => void;
  action: (seq: number, entry: LoggedAction) => void;
  chat: (msg: ChatMessage) => void;
  presence: (people: Presence[]) => void;
  connected: (up: boolean) => void;
}

export interface RoomConnection {
  readonly code: string;
  readonly meta: RoomMeta;
  updateLobby: (edit: (current: LobbyState) => LobbyState | null) => Promise<LobbyState | null>;
  start: (record: StartRecord) => Promise<void>;
  appendAction: (seq: number, entry: LoggedAction) => Promise<boolean>;
  sendChat: (msg: ChatMessage) => Promise<void>;
  leave: () => void;
}

export interface RoomTransport {
  createRoom: (
    code: string,
    meta: RoomMeta,
    lobby: LobbyState,
    me: Presence,
    events: RoomEvents,
  ) => Promise<RoomConnection | null>;
  joinRoom: (code: string, me: Presence, events: RoomEvents) => Promise<RoomConnection | null>;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const ROOM_LIFETIME_MS = 7 * DAY_MS;

export class ServerUnreachableError extends Error {
  constructor(message = 'Could not reach the game server.') {
    super(message);
    this.name = 'ServerUnreachableError';
  }
}

export function seqKey(seq: number): string {
  return `a${String(seq).padStart(6, '0')}`;
}

export function parseSeqKey(key: string): number | null {
  return /^a\d{6}$/.test(key) ? Number(key.slice(1)) : null;
}

export function encodeAction(entry: LoggedAction): string {
  return JSON.stringify({ a: entry.action, n: entry.nonce, t: entry.at });
}

export function decodeAction(value: unknown): LoggedAction | null {
  if (typeof value !== 'string') return null;
  try {
    const v = JSON.parse(value) as { a?: Action; n?: unknown; t?: unknown };
    if (!v.a || typeof v.a.type !== 'string' || typeof v.n !== 'string') return null;
    return { action: v.a, nonce: v.n, at: typeof v.t === 'number' ? v.t : 0 };
  } catch {
    return null;
  }
}
