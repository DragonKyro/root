import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  signInAnonymously,
  type Auth,
  type Persistence,
} from 'firebase/auth';
import {
  get,
  getDatabase,
  goOffline,
  goOnline,
  limitToFirst,
  onChildAdded,
  onDisconnect,
  onValue,
  orderByValue,
  push,
  query,
  ref,
  remove,
  runTransaction,
  serverTimestamp,
  set,
  update,
  type Database,
  type DatabaseReference,
  type DataSnapshot,
  type Unsubscribe,
} from 'firebase/database';
import { freshTabMode } from './identity';
import {
  DAY_MS,
  ROOM_LIFETIME_MS,
  ServerUnreachableError,
  decodeAction,
  encodeAction,
  parseSeqKey,
  seqKey,
  type RoomConnection,
  type RoomEvents,
  type RoomTransport,
} from './transport';
import type { ChatMessage, LobbyState, Presence, RoomMeta, StartRecord } from './types';

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAmAirzwcz926PyKh-bfUUIn7OSkcve6tI',
  authDomain: 'github-games-e7c7d.firebaseapp.com',
  databaseURL: 'https://github-games-e7c7d-default-rtdb.firebaseio.com',
  projectId: 'github-games-e7c7d',
  appId: '1:879254296864:web:58a7c931d374fa128f1f45',
};

/**
 * This app's top-level key in the shared Realtime Database (must match database.rules.json).
 */
export const DB_ROOT = 'root';

export const PROTOCOL_VERSION = 1;

const SERVER_TIMEOUT_MS = 15000;
const SWEEP_DAYS = 5;

function serverTimeOffset(db: Database): Promise<number> {
  return new Promise((resolve) => {
    onValue(ref(db, '.info/serverTimeOffset'), (s) => resolve(Number(s.val()) || 0), { onlyOnce: true });
  });
}

function dayBucket(serverNow: number): { day: string; endsAt: number } {
  const day = Math.floor(serverNow / DAY_MS);
  return { day: String(day), endsAt: (day + 1) * DAY_MS };
}

export async function sweepStaleRooms(db: Database): Promise<string[]> {
  const cutoff = Date.now() + (await serverTimeOffset(db)) - ROOM_LIFETIME_MS - 60_000;
  const days = await get(query(ref(db, `${DB_ROOT}/roomDays`), orderByValue(), limitToFirst(SWEEP_DAYS)));
  const stale: string[] = [];
  days.forEach((d) => {
    if (d.key && Number(d.val()) <= cutoff) stale.push(d.key);
  });
  const removed: string[] = [];
  for (const day of stale) {
    const codes: string[] = [];
    (await get(ref(db, `${DB_ROOT}/roomIndex/${day}`))).forEach((c) => {
      if (c.key) codes.push(c.key);
    });
    let kept = 0;
    await Promise.all(
      codes.map((code) =>
        update(ref(db, DB_ROOT), { [`rooms/${code}`]: null, [`roomIndex/${day}/${code}`]: null }).then(
          () => removed.push(code),
          () => kept++,
        ),
      ),
    );
    if (kept === 0) await remove(ref(db, `${DB_ROOT}/roomDays/${day}`)).catch(() => {});
  }
  return removed;
}

export interface FirebaseTransport extends RoomTransport {
  warmUp: () => void;
}

export interface FirebaseTransportOptions {
  appName?: string;
  persistence?: 'local' | 'session' | 'memory';
}

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new ServerUnreachableError(`Timed out ${what}.`)),
      SERVER_TIMEOUT_MS,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function errorText(e: unknown): string {
  const err = e as { code?: string; message?: string };
  return `${err.code ?? ''} ${err.message ?? String(e)}`;
}

const isPermissionDenied = (e: unknown) => /permission.denied/i.test(errorText(e));

function unreachable(e: unknown): Error {
  if (e instanceof ServerUnreachableError) return e;
  return new ServerUnreachableError(`Could not reach the game server (${errorText(e).trim()}).`);
}

function parseJson<T>(json: unknown): T | null {
  if (typeof json !== 'string') return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function persistenceFor(kind: FirebaseTransportOptions['persistence']): Persistence | Persistence[] {
  const resolved = kind ?? (typeof window === 'undefined' ? 'memory' : freshTabMode() ? 'session' : 'local');
  if (resolved === 'memory') return inMemoryPersistence;
  if (resolved === 'session') return browserSessionPersistence;
  return [indexedDBLocalPersistence, browserLocalPersistence];
}

export function createFirebaseTransport(opts: FirebaseTransportOptions = {}): FirebaseTransport {
  const name = opts.appName ?? '[DEFAULT]';
  let client: { app: FirebaseApp; auth: Auth; db: Database } | null = null;
  let signIn: Promise<string> | null = null;
  let openRooms = 0;
  let online = true;

  function connect(): Database {
    const { db } = firebase();
    if (!online) {
      goOnline(db);
      online = true;
    }
    return db;
  }

  function disconnectIfIdle(): void {
    if (openRooms > 0 || !online || !client) return;
    goOffline(client.db);
    online = false;
  }

  function firebase() {
    if (client) return client;
    const app = getApps().find((a) => a.name === name) ?? initializeApp(FIREBASE_CONFIG, name);
    let auth: Auth;
    try {
      auth = initializeAuth(app, { persistence: persistenceFor(opts.persistence) });
    } catch {
      auth = getAuth(app);
    }
    client = { app, auth, db: getDatabase(app) };
    return client;
  }

  function uid(): Promise<string> {
    signIn ??= withTimeout(
      (async () => {
        const { auth } = firebase();
        await auth.authStateReady();
        const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
        return user.uid;
      })(),
      'signing in',
    ).catch((e: unknown) => {
      signIn = null;
      throw unreachable(e);
    });
    return signIn;
  }

  function openRoom(code: string, meta: RoomMeta, myUid: string, me: Presence, events: RoomEvents): RoomConnection {
    const db = connect();
    openRooms++;
    const base = `${DB_ROOT}/rooms/${code}`;
    const offs: Unsubscribe[] = [];
    let presenceRef: DatabaseReference | null = null;
    let closed = false;
    const cancelled = (what: string) => (e: Error) => console.warn(`[net] ${what} listener stopped:`, e.message);

    offs.push(
      onValue(
        ref(db, `${base}/lobby`),
        (s) => {
          const lobby = parseJson<LobbyState>(s.val());
          if (lobby) events.lobby(lobby);
        },
        cancelled('lobby'),
      ),
    );
    offs.push(
      onValue(
        ref(db, `${base}/start`),
        (s) => {
          const start = parseJson<StartRecord>(s.val());
          if (start) events.start(start);
        },
        cancelled('start'),
      ),
    );
    offs.push(
      onChildAdded(
        ref(db, `${base}/actions`),
        (s) => {
          const seq = parseSeqKey(s.key ?? '');
          const entry = decodeAction(s.val());
          if (seq !== null && entry) events.action(seq, entry);
        },
        cancelled('actions'),
      ),
    );
    offs.push(
      onChildAdded(
        ref(db, `${base}/chat`),
        (s) => {
          const msg = parseJson<ChatMessage>(s.val());
          if (msg) events.chat(msg);
        },
        cancelled('chat'),
      ),
    );
    offs.push(
      onValue(
        ref(db, `${base}/presence`),
        (s) => {
          const people: Presence[] = [];
          s.forEach((c: DataSnapshot) => {
            const v = c.val() as { uuid?: unknown; name?: unknown } | null;
            if (v && typeof v.uuid === 'string') people.push({ uuid: v.uuid, name: String(v.name ?? '') });
          });
          events.presence(people);
        },
        cancelled('presence'),
      ),
    );
    offs.push(
      onValue(ref(db, '.info/connected'), (s) => {
        const up = s.val() === true;
        if (closed) return;
        events.connected(up);
        if (!up) return;
        const p = push(ref(db, `${base}/presence`));
        presenceRef = p;
        onDisconnect(p)
          .remove()
          .then(() => {
            if (!closed && presenceRef === p) {
              return set(p, { uid: myUid, uuid: me.uuid, name: me.name });
            }
          })
          .catch((e: Error) => console.warn('[net] presence failed:', e.message));
      }),
    );

    return {
      code,
      meta,
      updateLobby: async (edit) => {
        let result: LobbyState | null = null;
        const res = await runTransaction(ref(db, `${base}/lobby`), (current: unknown) => {
          result = null;
          if (current === null) return null;
          const lobby = parseJson<LobbyState>(current);
          if (!lobby) return undefined;
          result = edit(lobby);
          return result ? JSON.stringify(result) : undefined;
        });
        return res.committed ? result : null;
      },
      start: async (record) => {
        await set(ref(db, `${base}/start`), JSON.stringify(record));
      },
      appendAction: async (seq, entry) => {
        const value = encodeAction(entry);
        const res = await runTransaction(
          ref(db, `${base}/actions/${seqKey(seq)}`),
          (current: unknown) => (current === null ? value : undefined),
          { applyLocally: false },
        );
        return res.committed;
      },
      sendChat: async (msg) => {
        await push(ref(db, `${base}/chat`), JSON.stringify(msg));
      },
      leave: () => {
        if (closed) return;
        closed = true;
        offs.forEach((off) => off());
        const p = presenceRef;
        presenceRef = null;
        openRooms--;
        if (openRooms > 0 && p) {
          onDisconnect(p).cancel().catch(() => {});
          remove(p).catch(() => {});
        }
        disconnectIfIdle();
      },
    };
  }

  return {
    warmUp: () => {
      uid().catch(() => {});
    },

    createRoom: async (code, meta, lobby, me, events) => {
      const myUid = await uid();
      const db = connect();
      const { day, endsAt } = dayBucket(Date.now() + (await serverTimeOffset(db)));
      try {
        await withTimeout(
          update(ref(db, DB_ROOT), {
            [`rooms/${code}`]: {
              meta: {
                hostUuid: meta.hostUuid,
                hostUid: myUid,
                createdAt: serverTimestamp(),
                build: meta.build,
                v: PROTOCOL_VERSION,
              },
              lobby: JSON.stringify(lobby),
            },
            [`roomIndex/${day}/${code}`]: true,
            [`roomDays/${day}`]: endsAt,
          }),
          'creating the room',
        );
      } catch (e) {
        disconnectIfIdle();
        if (isPermissionDenied(e)) return null;
        throw unreachable(e);
      }
      const room = openRoom(code, meta, myUid, me, events);
      sweepStaleRooms(db).catch((e: Error) => console.warn('[net] stale-room sweep failed:', e.message));
      return room;
    },

    joinRoom: async (code, me, events) => {
      const myUid = await uid();
      const db = connect();
      let snap: DataSnapshot;
      try {
        snap = await withTimeout(get(ref(db, `${DB_ROOT}/rooms/${code}/meta`)), 'looking up the room');
      } catch (e) {
        disconnectIfIdle();
        throw unreachable(e);
      }
      const v = snap.val() as Partial<RoomMeta> | null;
      if (!v || typeof v.hostUuid !== 'string') {
        disconnectIfIdle();
        return null;
      }
      const meta: RoomMeta = {
        hostUuid: v.hostUuid,
        createdAt: typeof v.createdAt === 'number' ? v.createdAt : 0,
        build: typeof v.build === 'string' ? v.build : 'unknown',
      };
      return openRoom(code, meta, myUid, me, events);
    },
  };
}

let defaultTransport: FirebaseTransport | null = null;

export function getTransport(): FirebaseTransport {
  return (defaultTransport ??= createFirebaseTransport());
}
