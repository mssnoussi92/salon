// The account's connections (QA-02; ADR-0005 §1, 04 §6.4, 03 §8.3): which streams hold them, and
// the counters tests read to check that `release()` means no further request and that two
// `load()` calls never overlap.
import type { ServerResponse } from 'node:http';

/**
 * What a stream gets while the account's connections are all taken: refused with 403 or 503, a
 * request that never answers (`hang`), or let through (`allow`, to watch an overlap in the
 * counters). Which one a real panel does is UNVERIFIED (G0-5 and GA-7 were not run, OD-08).
 */
export const SECOND_STREAM_MODES = ['refuse-403', 'refuse-503', 'hang', 'allow'] as const;
export type SecondStream = (typeof SECOND_STREAM_MODES)[number];

export interface StreamCounters {
  /** Stream URLs answered with a 302 to a fresh token. */
  readonly streamStarts: number;
  /** Stream and token requests refused (or hung) because the account's connections were taken. */
  readonly streamRefusals: number;
  /**
   * Requests for a token the mock never gave out, one unused for `tokenTtlMs`, or one past its
   * `tokenLifeMs`.
   */
  readonly badTokens: number;
  /** Requests on `/play/<token>/…`: the stream, its playlists, segments and byte ranges. */
  readonly playRequests: number;
  /** `/play/` answers open now, and the most at once. */
  readonly openConnections: number;
  readonly maxOpenConnections: number;
  /**
   * Streams holding a connection now (an answer open, or closed less than `holdMs` ago), and the
   * most at once. With one connection allowed, `maxActiveStreams > 1` means two streams overlapped.
   */
  readonly activeStreams: number;
  readonly maxActiveStreams: number;
  /** 206 answers. */
  readonly rangeRequests: number;
  /** Media bytes written. */
  readonly mediaBytes: number;
  /**
   * Every request on a stream's path (its original URL or `/play/`), whatever the answer: a 302, the
   * media, a refusal, a bad token, a scenario's reply, a hung or dropped request (US-47 AC4: "no
   * further requests to stream URLs" is this number staying put).
   */
  readonly streamRequests: number;
  /** The mock clock's time of the last of those requests; null before any (US-47). */
  readonly lastStreamRequestAt: number | null;
  /** The mock clock's time a `/play/` answer last closed: the provider sees the stream go (US-47 AC1). */
  readonly lastStreamClosedAt: number | null;
  /**
   * Stream and token requests refused without a connection being in question (QA-02b): a
   * `failStreams` ID, an ID the account catalogue doesn't have, an account that isn't Active.
   */
  readonly failedStreams: number;
}

/** One stream: a token and everything asked through it. The token is not a credential. */
export interface MockStreamRecord {
  readonly token: string;
  readonly kind: string;
  readonly id: string;
  readonly ext: string;
  /** Requests on its `/play/` path. */
  readonly requests: number;
  /** Its answers open now, and the most at once. */
  readonly open: number;
  readonly maxOpen: number;
  readonly bytes: number;
  /** Holding a connection now. */
  readonly active: boolean;
}

export interface StreamSession {
  readonly token: string;
  readonly kind: string;
  readonly id: string;
  readonly ext: string;
  /** When the 302 gave the token out (the live HLS window starts here). */
  readonly createdAt: number;
  requests: number;
  open: number;
  maxOpen: number;
  bytes: number;
  /** When its last answer ended; undefined while none has. */
  closedAt: number | undefined;
  /** When it was last used: the 302, or a `/play/` answer starting or ending. */
  lastSeenAt: number;
  readonly responses: Set<ServerResponse>;
}

type Counts = { -readonly [K in keyof StreamCounters]: StreamCounters[K] };

const zero = (): Counts => ({
  streamStarts: 0,
  streamRefusals: 0,
  badTokens: 0,
  playRequests: 0,
  openConnections: 0,
  maxOpenConnections: 0,
  activeStreams: 0,
  maxActiveStreams: 0,
  rangeRequests: 0,
  mediaBytes: 0,
  streamRequests: 0,
  lastStreamRequestAt: null,
  lastStreamClosedAt: null,
  failedStreams: 0,
});

export class StreamLedger {
  private readonly now: () => number;
  private sessions = new Map<string, StreamSession>();
  private counts: Counts = zero();
  private tokens = 0;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** A new stream with a fresh token (research §2.4: every 302 carries a new one). */
  start(kind: string, id: string, ext: string): StreamSession {
    this.tokens += 1;
    const token = `tok${this.tokens.toString(36).padStart(6, '0')}`;
    const now = this.now();
    const session: StreamSession = {
      token,
      kind,
      id,
      ext,
      createdAt: now,
      requests: 0,
      open: 0,
      maxOpen: 0,
      bytes: 0,
      closedAt: undefined,
      lastSeenAt: now,
      responses: new Set(),
    };
    this.sessions.set(token, session);
    this.counts.streamStarts += 1;
    return session;
  }

  /**
   * The stream of a token, unless it was never given out, sat unused for `ttlMs`, or was given out
   * `lifeMs` ago or more (0: no limit for either).
   */
  find(token: string, ttlMs: number, lifeMs = 0): StreamSession | undefined {
    const session = this.sessions.get(token);
    if (session === undefined) return undefined;
    const now = this.now();
    if (ttlMs > 0 && session.open === 0 && now - session.lastSeenAt >= ttlMs) {
      return undefined;
    }
    if (lifeMs > 0 && now - session.createdAt >= lifeMs) return undefined;
    return session;
  }

  /** The tokens given out since the last reset (US-46's `stallStreams` stalls them). */
  givenOut(): string[] {
    return [...this.sessions.keys()];
  }

  /** Whether `session` holds a connection now: an answer open, or closed less than `holdMs` ago. */
  isActive(session: StreamSession, holdMs: number): boolean {
    if (session.open > 0) return true;
    return holdMs > 0 && session.closedAt !== undefined && this.now() - session.closedAt < holdMs;
  }

  /** How many streams other than `except` hold a connection now. */
  activeCount(holdMs: number, except?: StreamSession): number {
    let active = 0;
    for (const session of this.sessions.values()) {
      if (session !== except && this.isActive(session, holdMs)) active += 1;
    }
    return active;
  }

  /**
   * The account's connections taken now when each open `/play/` answer counts as one (the mock's
   * `connectionsPer: 'request'`): every open answer, and every other stream still in its hold.
   * `mine`'s own hold doesn't count against it.
   */
  requestCount(holdMs: number, mine?: StreamSession): number {
    let taken = 0;
    for (const session of this.sessions.values()) {
      if (session.open > 0) taken += session.open;
      else if (session !== mine && this.isActive(session, holdMs)) taken += 1;
    }
    return taken;
  }

  /** Counts a `/play/` answer as an open connection of `session` until it closes. */
  connect(session: StreamSession, res: ServerResponse, holdMs: number): void {
    session.requests += 1;
    session.open += 1;
    session.maxOpen = Math.max(session.maxOpen, session.open);
    session.lastSeenAt = this.now();
    session.responses.add(res);
    this.counts.playRequests += 1;
    this.counts.openConnections += 1;
    this.counts.maxOpenConnections = Math.max(
      this.counts.maxOpenConnections,
      this.counts.openConnections,
    );
    this.counts.maxActiveStreams = Math.max(this.counts.maxActiveStreams, this.activeCount(holdMs));
    res.once('close', () => {
      // A reset() in between dropped this session and its counts.
      if (this.sessions.get(session.token) !== session) return;
      session.open -= 1;
      session.responses.delete(res);
      session.closedAt = this.now();
      session.lastSeenAt = session.closedAt;
      this.counts.openConnections -= 1;
      this.counts.lastStreamClosedAt = session.closedAt;
    });
  }

  /** A request on a stream's path, before anything else is decided about it (US-47). */
  asked(): void {
    this.counts.streamRequests += 1;
    this.counts.lastStreamRequestAt = this.now();
  }

  refused(): void {
    this.counts.streamRefusals += 1;
  }

  badToken(): void {
    this.counts.badTokens += 1;
  }

  failed(): void {
    this.counts.failedStreams += 1;
  }

  ranged(): void {
    this.counts.rangeRequests += 1;
  }

  sent(session: StreamSession, bytes: number): void {
    session.bytes += bytes;
    this.counts.mediaBytes += bytes;
  }

  counters(holdMs: number): StreamCounters {
    return { ...this.counts, activeStreams: this.activeCount(holdMs) };
  }

  records(holdMs: number): MockStreamRecord[] {
    return [...this.sessions.values()].map((s) => ({
      token: s.token,
      kind: s.kind,
      id: s.id,
      ext: s.ext,
      requests: s.requests,
      open: s.open,
      maxOpen: s.maxOpen,
      bytes: s.bytes,
      active: this.isActive(s, holdMs),
    }));
  }

  /** Forgets every stream and count, and cuts the connections still open. Tokens stay fresh. */
  reset(): void {
    const open = [...this.sessions.values()].flatMap((s) => [...s.responses]);
    this.sessions = new Map();
    this.counts = zero();
    for (const res of open) res.destroy();
  }
}
