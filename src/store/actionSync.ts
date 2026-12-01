import type { Action } from '@/game/types';
import type { LoggedAction } from '@/net/types';

export interface ActionSyncDeps<S> {
  apply: (entry: LoggedAction) => void;
  reapply: (entry: LoggedAction) => boolean;
  snapshot: () => S;
  restore: (snapshot: S) => void;
  write: (seq: number, entry: LoggedAction) => Promise<boolean>;
  dropped: (action: Action, why: 'overtaken' | 'refused') => void;
}

interface Pending<S> {
  entry: LoggedAction;
  before: S;
}

const RETRY_MS = 1000;

function isRefusal(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  return /permission.denied/i.test(`${String(e?.code ?? '')} ${String(e?.message ?? err)}`);
}

function newNonce(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
}

export class ActionSync<S> {
  private confirmed = 0;
  private started = false;
  private closed = false;
  private readonly inbox = new Map<number, LoggedAction>();
  private pending: Pending<S>[] = [];
  private inFlight: number | null = null;
  private writeToken = 0;

  constructor(private readonly deps: ActionSyncDeps<S>) {}

  get confirmedCount(): number {
    return this.confirmed;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  begin(): void {
    if (this.started) return;
    this.started = true;
    this.drain();
  }

  close(): void {
    this.closed = true;
    this.pending = [];
    this.inbox.clear();
  }

  local(action: Action, before: S, at: number): void {
    if (this.closed || !this.started) return;
    this.pending.push({ entry: { action, nonce: newNonce(), at }, before });
    this.pump();
  }

  receive(seq: number, entry: LoggedAction): void {
    if (this.closed || seq < this.confirmed) return;
    this.inbox.set(seq, entry);
    this.drain();
  }

  private drain(): void {
    if (!this.started || this.closed) return;
    while (this.inbox.has(this.confirmed)) {
      const entry = this.inbox.get(this.confirmed)!;
      this.inbox.delete(this.confirmed);
      this.confirmed++;
      const head = this.pending[0];
      if (head && head.entry.nonce === entry.nonce) {
        this.pending.shift();
        this.inFlight = null;
        continue;
      }
      if (!head) {
        this.deps.apply(entry);
        continue;
      }
      const replay = this.pending;
      this.pending = [];
      this.inFlight = null;
      this.deps.restore(head.before);
      this.deps.apply(entry);
      this.replay(replay);
    }
    this.pump();
  }

  private replay(moves: Pending<S>[]): void {
    for (const move of moves) {
      const before = this.deps.snapshot();
      if (this.deps.reapply(move.entry)) {
        this.pending.push({ entry: { ...move.entry, nonce: newNonce() }, before });
      } else {
        this.deps.dropped(move.entry.action, 'overtaken');
      }
    }
  }

  private pump(): void {
    if (!this.started || this.closed || this.inFlight !== null) return;
    const head = this.pending[0];
    if (!head) return;
    const token = ++this.writeToken;
    this.inFlight = token;
    this.deps.write(this.confirmed, head.entry).then(
      () => {},
      (err: unknown) => {
        if (this.closed || this.inFlight !== token || this.pending[0] !== head) return;
        if (!isRefusal(err)) {
          this.inFlight = null;
          setTimeout(() => this.pump(), RETRY_MS);
          return;
        }
        console.warn('[net] move refused by the server:', (err as Error)?.message ?? err);
        const rest = this.pending.slice(1);
        this.pending = [];
        this.inFlight = null;
        this.deps.restore(head.before);
        this.deps.dropped(head.entry.action, 'refused');
        this.replay(rest);
        this.pump();
      },
    );
  }
}
