import type {
  Action,
  BotDifficulty,
  CreateGameOptions,
  DeckId,
  EyrieLeaderId,
  FactionId,
  KnaveCaptainId,
  LandmarkId,
  MapId,
  SeatKind,
  SetupMode,
  VagabondCharacterId,
} from '@/game/types';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'lobby'
  | 'in-game'
  | 'error';

export type LocalRole = 'solo' | 'host' | 'guest' | 'spectator';

export interface LobbySeat {
  uuid: string | null;
  name: string;
  seatKind: SeatKind;
  faction: FactionId;
  botDifficulty?: BotDifficulty;
  eyrieLeader?: EyrieLeaderId;
  vagabondCharacter?: VagabondCharacterId;
  knaveCaptains?: KnaveCaptainId[];
}

export interface LobbySettings {
  mapId: MapId;
  deckId: DeckId;
  setupMode: SetupMode;
  useLandmarks: LandmarkId[];
  useHirelings: boolean;
}

export interface LobbyState {
  hostUuid: string;
  seats: LobbySeat[];
  seed: number;
  settings: LobbySettings;
  started?: boolean;
}

export interface ChatMessage {
  id: string;
  senderUuid: string;
  senderName: string;
  text: string;
  timestamp: number;
  kind: 'user' | 'system';
}

export interface RoomMeta {
  hostUuid: string;
  createdAt: number;
  build: string;
}

export interface StartRecord {
  options: CreateGameOptions;
  seatUuids: (string | null)[];
  hostUuid: string;
  startedAt: number;
  check: string;
}

export interface LoggedAction {
  action: Action;
  nonce: string;
  at: number;
}

export interface Presence {
  uuid: string;
  name: string;
}
