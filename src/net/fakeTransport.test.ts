import { beforeEach, describe, expect, it } from 'vitest';
import { DB_ROOT } from './firebaseRoom';
import { createFakeTransport, fakeServer, releaseWrites, resetFakeServer } from './fakeTransport';
import type { RoomEvents } from './transport';
import type { LobbyState, StartRecord } from './types';

function noopEvents(overrides: Partial<RoomEvents> = {}): RoomEvents {
  return {
    lobby: () => {},
    start: () => {},
    action: () => {},
    chat: () => {},
    presence: () => {},
    connected: () => {},
    ...overrides,
  };
}

describe('Root Firebase Realtime Database Room Transport', () => {
  beforeEach(() => {
    resetFakeServer();
  });

  it('prefixes all Firebase RTDB data under DB_ROOT = "root"', () => {
    expect(DB_ROOT).toBe('root');
  });

  it('creates rooms, joins guests, starts matches, and orders concurrent action writes identically', async () => {
    const transport = createFakeTransport();
    const lobby: LobbyState = {
      hostUuid: 'host-1',
      seats: [
        { uuid: 'host-1', name: 'Host', seatKind: 'human', faction: 'marquise' },
        { uuid: 'guest-1', name: 'Guest', seatKind: 'human', faction: 'eyrie' },
      ],
      seed: 42,
      settings: {
        mapId: 'autumn',
        deckId: 'standard',
        setupMode: 'standard',
        useLandmarks: [],
        useHirelings: false,
      },
    };

    const hostLog: string[] = [];
    const guestLog: string[] = [];

    const hostConn = await transport.createRoom(
      'WOOD',
      { hostUuid: 'host-1', createdAt: Date.now(), build: 'test' },
      lobby,
      { uuid: 'host-1', name: 'Host' },
      noopEvents({
        action: (seq, entry) => hostLog.push(`${seq}:${entry.nonce}`),
      }),
    );
    expect(hostConn).not.toBeNull();

    const guestConn = await transport.joinRoom(
      'WOOD',
      { uuid: 'guest-1', name: 'Guest' },
      noopEvents({
        action: (seq, entry) => guestLog.push(`${seq}:${entry.nonce}`),
      }),
    );
    expect(guestConn).not.toBeNull();

    const startRec: StartRecord = {
      options: {
        seed: 42,
        seats: [
          { faction: 'marquise', name: 'Host', seatKind: 'human' },
          { faction: 'eyrie', name: 'Guest', seatKind: 'human' },
        ],
      },
      seatUuids: ['host-1', 'guest-1'],
      hostUuid: 'host-1',
      startedAt: Date.now(),
      check: '12345678',
    };
    await hostConn!.start(startRec);

    fakeServer().holdWrites = true;
    const p1 = hostConn!.appendAction(0, {
      action: { type: 'endPhase', faction: 'marquise' },
      nonce: 'n1',
      at: 100,
    });
    const p2 = guestConn!.appendAction(0, {
      action: { type: 'endPhase', faction: 'eyrie' },
      nonce: 'n2',
      at: 101,
    });
    releaseWrites();

    const [ok1, ok2] = await Promise.all([p1, p2]);
    expect(ok1).toBe(true);
    expect(ok2).toBe(false);
    await Promise.resolve();
    expect(hostLog).toEqual(['0:n1']);
    expect(guestLog).toEqual(['0:n1']);
  });
});
