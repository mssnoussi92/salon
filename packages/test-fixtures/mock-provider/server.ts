// The mock Xtream provider (QA-02; 04 §6.4, 03 §8.3, ADR-0005): a small Node HTTP server on a
// loopback address for the engine contract tests (PLY-01c), the fetch transport tests (CORE-04d),
// the E2E harness (QA-03) and test-mode builds.
//
//   const mock = await startMockProvider();                 // an ephemeral port on 127.0.0.1
//   mock.use('rate-limited', { route: 'get_vod_streams', times: 2 });
//   await fetch(mock.apiUrl({ action: 'get_vod_streams', category_id: '9201' }));
//   mock.counters().streamRefusals;
//   await mock.close();
//
// - `player_api.php` answers every action from the hand-written fixtures and QA-04's catalogue,
//   with the scenarios of FixtureTransport (responder.ts): through `use()`, `POST /__mock/use`, or
//   `?scenario=<name>` on one request. The network failures are real here: `timeout` never
//   answers, `unreachable` and `offline` drop the connection, `reset` cuts the body.
// - `/live|movie|series/USER/PASS/<id>.<ext>` answers 302 to `/play/<token>/<id>.<ext>`, a fresh
//   token each time; `/play/` serves the synthetic media with byte ranges (206), live HLS as a
//   moving window, and a live `.ts` that never ends.
// - The account's connections: while `maxConnections` streams hold one, another stream is refused
//   as `secondStream` says (403, 503, a hung request, or let through), at the 302 and at `/play/`.
//   With `connectionsPer: 'request'` each open `/play/` answer takes one, a stream's own byte
//   ranges included; `tokenLifeMs` ends a token's life after its 302; `mediaBytesPerSec` paces the
//   media and `longFilm` serves a 60-s film, so a far seek needs a range of its own (BUG-SEEK-1);
//   `hevcStreams` names films whose picture is HEVC (CORE-20);
//   `stallStreams` stalls the streams given out so far, mid-body, while a fresh 302 plays (US-46).
// - `redirectApi` answers `player_api.php` itself with a 302 to another origin (CMP-03a).
// - `streamRequests` counts every request on a stream's path, whatever the answer, with the time of
//   the last one and of the last `/play/` answer that closed (US-47: released, nothing after).
// - The control API (`/__mock/state`, `/__mock/use`, `/__mock/config`, `/__mock/reset`) lets a
//   browser test or another process do what `use()`, `configure()` and `counters()` do.
// - Several accounts (QA-02b; ADR-0020 §8): one mock per account, each on its own loopback port
//   with its own `catalogue` (`a`, `b`, `c`: overlapping placeholder catalogues, accounts/) and its
//   own placeholder account (`USER`/`PASS`, `USER2`/`PASS2`, `USER3`/`PASS3`); `startMockAccounts()`
//   or `pnpm mock:provider --accounts a,b,c` starts them. Each counts its own connections, and its
//   own control API sets its account's `busy`, `accountState` (`expired`, …) and `failStreams`. With
//   a catalogue, a stream ID it doesn't have answers 404. The standard catalogue (the default) is
//   the hand-written fixtures and QA-04's. README.md has the browser-check recipe.
// It keeps no URL: the request log holds the call and its query without `username`/`password`.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  MOCK_ACCOUNT_CATALOGUES,
  isMockCatalogueName,
  type MockCatalogueName,
} from '../accounts/catalogues.ts';
import { accountFixtureStore } from '../accounts/store.ts';
import { hasStream } from '../accounts/xtream.ts';
import {
  FIXTURE_PASSWORD,
  FIXTURE_USERNAME,
  LIST_ACTIONS,
  type FixtureParams,
} from '../src/xtream/constants.ts';
import { nodeFixtureStore, type NodeFixtureStoreOptions } from '../src/xtream/node-store.ts';
import {
  FixtureRules,
  HTML_TYPE,
  JSON_TYPE,
  apiAnswer,
  classifyPanelPath,
  contentTypeOf,
  isFixtureScenario,
  type FixtureCall,
  type FixtureReply,
  type FixtureRule,
  type FixtureScenario,
  type FixtureStore,
  type FixtureTarget,
  type PanelAccount,
  type UseOptions,
} from '../src/xtream/responder.ts';
import { DEFAULT_CONFIG, parseConfigPatch, parseUse, type MockConfig } from './config.ts';
import { MEDIA_TYPES, MediaLibrary, livePlaylist, parseRange } from './media.ts';
import {
  StreamLedger,
  type MockStreamRecord,
  type StreamCounters,
  type StreamSession,
} from './streams.ts';

/** Loopback addresses only: the mock is never reachable from the network. */
export const MOCK_HOSTS = ['127.0.0.1', 'localhost', '::1'] as const;
export type MockHost = (typeof MOCK_HOSTS)[number];
/** The CLI's port (04 §6.4). Tests take an ephemeral one. */
export const MOCK_DEFAULT_PORT = 8899;

/**
 * What a mock serves: `standard` (the hand-written fixtures and QA-04's catalogue, account `USER`
 * / `PASS`), or one of the several-accounts catalogues (QA-02b, accounts/catalogues.ts).
 */
export const MOCK_PROVIDER_CATALOGUES = ['standard', 'a', 'b', 'c'] as const;
export type MockProviderCatalogue = (typeof MOCK_PROVIDER_CATALOGUES)[number];

export function isMockProviderCatalogue(value: string | undefined): value is MockProviderCatalogue {
  return value === 'standard' || isMockCatalogueName(value);
}

export interface MockProviderOptions extends Partial<MockConfig>, NodeFixtureStoreOptions {
  /** `standard` (default) or an account catalogue, with its own account (QA-02b). */
  readonly catalogue?: MockProviderCatalogue;
  /** 0 (default): an ephemeral port. */
  readonly port?: number;
  readonly host?: MockHost;
  /** A scenario every request starts with, kept across `reset()` (the CLI's `--scenario`). */
  readonly scenario?: FixtureScenario;
  /** The media folder; default the committed `media/`. */
  readonly mediaDir?: string;
  /** The clock for holds, token lifetimes and the live window. Default `Date.now`. */
  readonly now?: () => number;
}

export interface MockCounters extends StreamCounters {
  /** `player_api.php` requests. */
  readonly apiRequests: number;
  /** Item lists asked without `category_id`: never from a device (US-55 AC1, ADR-0004 §5). */
  readonly unfilteredLists: number;
  /**
   * CORS preflights (`OPTIONS`) on the panel and stream routes, the control API's left out. The
   * fetch transport's requests are simple ones and need none (CORE-04d): panels may not answer them.
   */
  readonly preflights: number;
}

/** One request as the mock saw it. Never the URL: it holds the credentials. */
export interface MockRequestRecord {
  readonly seq: number;
  readonly method: string;
  /** `stream` for a panel stream URL and for `/play/`. */
  readonly call: FixtureCall;
  /** The query without `username` and `password`; a stream: `kind`, `id`, `ext`; `/play/`: `token`, `file`. */
  readonly params: FixtureParams;
  /** Undefined when no answer was sent (a hung request or a dropped connection). */
  readonly status: number | undefined;
}

export interface MockState {
  readonly config: MockConfig;
  readonly counters: MockCounters;
  readonly streams: readonly MockStreamRecord[];
  readonly requests: readonly MockRequestRecord[];
}

type MutableRecord = { -readonly [K in keyof MockRequestRecord]: MockRequestRecord[K] };
type CorsKind = 'api' | 'stream' | 'control';
type Headers = Record<string, string>;

/** What one request needs on its way: the answer, its log line, its CORS headers. */
interface Exchange {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly record: MutableRecord | undefined;
  readonly cors: Headers;
  readonly head: boolean;
  /** No `Content-Length`: the body goes in chunks (`chunkedApi`). */
  readonly chunked: boolean;
}

/**
 * How a body is written: after a pause, or cut halfway (`reset`). A cut body pauses after its half
 * instead, so the client holds those bytes on an open connection until the cut. `bytesPerSec`
 * paces it (media only, `mediaBytesPerSec`); while `stalled()` says so, no more of it goes out
 * (media only, `stallStreams`).
 */
interface BodyOptions {
  readonly bodyLatencyMs: number;
  readonly cut: boolean;
  readonly bytesPerSec?: number;
  readonly stalled?: () => boolean;
}

const LOG_LIMIT = 5_000;
const CONTROL_BODY_LIMIT = 1024 * 1024;
const FORM_BODY_LIMIT = 64 * 1024;
/** Bodies are written in pieces of about this size, with back-pressure (the huge category). */
const WRITE_CHUNK = 64 * 1024;
const PLAY_PATH = /^\/play\/([A-Za-z0-9]+)\/((?:hls\/)?[A-Za-z0-9.-]+)$/;
const LIVE_PLAYLIST = /^hls\/[a-z0-9-]+\.m3u8$/;
const NO_BODY: BodyOptions = { bodyLatencyMs: 0, cut: false };
/** A paced body goes out in this many pieces a second. */
const PACE_TICKS_PER_SEC = 10;
/** How often a stalled body looks whether it may go on (`stallStreams`). */
const STALL_POLL_MS = 50;

/** Resolves true after `ms`, or false as soon as the client goes away. */
function pause(ms: number, res: ServerResponse): Promise<boolean> {
  if (res.destroyed) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (alive: boolean): void => {
      clearTimeout(timer);
      res.off('close', onClose);
      resolve(alive);
    };
    const onClose = (): void => {
      done(false);
    };
    const timer = setTimeout(() => {
      done(true);
    }, ms);
    res.once('close', onClose);
  });
}

/** Resolves true once `stalled()` says no more, false as soon as the client goes away (US-46). */
async function unstalled(stalled: () => boolean, res: ServerResponse): Promise<boolean> {
  while (stalled()) {
    if (!(await pause(STALL_POLL_MS, res))) return false;
  }
  return true;
}

/** Resolves true once the response can take more, false if the client went away first. */
function drained(res: ServerResponse): Promise<boolean> {
  return new Promise((resolve) => {
    const onDrain = (): void => {
      res.off('close', onClose);
      resolve(true);
    };
    const onClose = (): void => {
      res.off('drain', onDrain);
      resolve(false);
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
  });
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > limit) throw new RangeError('body too large');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Pieces as Buffers of about WRITE_CHUNK bytes each. */
function toChunks(pieces: readonly (string | Buffer)[]): Buffer[] {
  const chunks: Buffer[] = [];
  let pending: Buffer[] = [];
  let pendingSize = 0;
  for (const piece of pieces) {
    const buffer = typeof piece === 'string' ? Buffer.from(piece, 'utf8') : piece;
    pending.push(buffer);
    pendingSize += buffer.length;
    if (pendingSize >= WRITE_CHUNK) {
      chunks.push(Buffer.concat(pending));
      pending = [];
      pendingSize = 0;
    }
  }
  if (pendingSize > 0) chunks.push(Buffer.concat(pending));
  return chunks;
}

export class MockProvider {
  /** `http://127.0.0.1:<port>`: the server address as a user types it. */
  readonly url: string;
  readonly port: number;
  readonly catalogue: MockProviderCatalogue;
  /** The account this panel serves: placeholders only (`USER` / `PASS`, `USER2` / `PASS2`, …). */
  readonly credentials: PanelAccount;
  private readonly server: Server;
  /** The account catalogue's stream IDs check; undefined for the standard catalogue (any ID). */
  private readonly knownStream: ((kind: string, id: string) => boolean) | undefined;
  private readonly store: FixtureStore;
  private readonly rules: FixtureRules;
  private readonly library: MediaLibrary;
  private readonly ledger: StreamLedger;
  private readonly now: () => number;
  private readonly startConfig: MockConfig;
  private readonly startScenario: FixtureScenario | undefined;
  private settings: MockConfig;
  /** The tokens `stallStreams` stalled: their media answers send nothing more (US-46). */
  private stalled = new Set<string>();
  private log: MutableRecord[] = [];
  private seq = 0;
  private apiCounts = { apiRequests: 0, unfilteredLists: 0, preflights: 0 };
  private readonly hung = new Set<ServerResponse>();

  private constructor(server: Server, url: string, port: number, options: MockProviderOptions) {
    this.server = server;
    this.url = url;
    this.port = port;
    this.now = options.now ?? Date.now;
    this.catalogue = options.catalogue ?? 'standard';
    const name = this.catalogue === 'standard' ? undefined : this.catalogue;
    if (name === undefined) {
      this.store = nodeFixtureStore(options);
      this.credentials = { username: FIXTURE_USERNAME, password: FIXTURE_PASSWORD };
      this.knownStream = undefined;
    } else {
      const catalogue = MOCK_ACCOUNT_CATALOGUES[name];
      this.store = accountFixtureStore(name, { base: nodeFixtureStore(options), now: this.now });
      this.credentials = catalogue.credentials;
      this.knownStream = (kind, id) => hasStream(catalogue, kind, id);
    }
    this.rules = new FixtureRules(this.store);
    this.library = new MediaLibrary(options.mediaDir);
    this.ledger = new StreamLedger(this.now);
    this.startConfig = { ...DEFAULT_CONFIG, ...parseConfigPatch(configOf(options)) };
    this.settings = this.startConfig;
    this.startScenario = options.scenario;
    if (options.scenario !== undefined) this.rules.add(options.scenario);
    server.on('request', (req: IncomingMessage, res: ServerResponse) => {
      this.handle(req, res);
    });
  }

  /** Starts a mock provider on a loopback address; `port: 0` (default) picks a free port. */
  static async start(options: MockProviderOptions = {}): Promise<MockProvider> {
    const host = options.host ?? '127.0.0.1';
    if (!(MOCK_HOSTS as readonly string[]).includes(host)) {
      throw new RangeError('the mock provider listens on a loopback address only');
    }
    if (options.scenario !== undefined && !isFixtureScenario(options.scenario)) {
      throw new RangeError('unknown scenario');
    }
    if (options.catalogue !== undefined && !isMockProviderCatalogue(options.catalogue)) {
      throw new RangeError('unknown catalogue');
    }
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port ?? 0, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    const name = host === '::1' ? '[::1]' : host;
    try {
      return new MockProvider(server, `http://${name}:${port}`, port, options);
    } catch (error) {
      server.close();
      throw error;
    }
  }

  /** A `player_api.php` URL with this panel's placeholder account (`USER` / `PASS`, …). */
  apiUrl(params: FixtureParams = {}): string {
    const { username, password } = this.credentials;
    const query = new URLSearchParams({ username, password });
    for (const key of Object.keys(params)) query.set(key, params[key] ?? '');
    return `${this.url}/player_api.php?${query.toString()}`;
  }

  /** A stream URL with this panel's account, as `resolvePlayback` builds it (research §2.4). */
  streamUrl(kind: 'live' | 'movie' | 'series', id: string, ext: string): string {
    const { username, password } = this.credentials;
    return `${this.url}/${kind}/${username}/${password}/${id}.${ext}`;
  }

  /** Adds a scenario or a custom reply (as `FixtureTransport.use`); the newest matching one answers first. */
  use(scenario: FixtureScenario | FixtureReply, options: UseOptions = {}): this {
    this.rules.add(scenario, options);
    return this;
  }

  configure(patch: Partial<MockConfig>): this {
    const parsed = parseConfigPatch(patch);
    this.settings = { ...this.settings, ...parsed };
    // `stallStreams` (US-46): the streams given out by now stall; false lets them all go on.
    if (parsed.stallStreams === true) this.stalled = new Set(this.ledger.givenOut());
    else if (parsed.stallStreams === false) this.stalled = new Set();
    return this;
  }

  config(): MockConfig {
    return this.settings;
  }

  counters(): MockCounters {
    return { ...this.ledger.counters(this.settings.holdMs), ...this.apiCounts };
  }

  streams(): readonly MockStreamRecord[] {
    return this.ledger.records(this.settings.holdMs);
  }

  requests(): readonly MockRequestRecord[] {
    return this.log.map((record) => ({ ...record }));
  }

  state(): MockState {
    return {
      config: this.config(),
      counters: this.counters(),
      streams: this.streams(),
      requests: this.requests(),
    };
  }

  /**
   * Back to the start: the start options and scenario, no streams, no counts, an empty log. Open
   * stream answers and hung requests are cut. Tokens stay fresh: none is given out twice.
   */
  reset(): void {
    this.rules.clear();
    if (this.startScenario !== undefined) this.rules.add(this.startScenario);
    this.settings = this.startConfig;
    this.stalled = new Set();
    this.ledger.reset();
    this.log = [];
    this.seq = 0;
    this.apiCounts = { apiRequests: 0, unfilteredLists: 0, preflights: 0 };
    for (const res of [...this.hung]) res.destroy();
    this.hung.clear();
  }

  /** Cuts every connection and stops listening. */
  async close(): Promise<void> {
    for (const res of [...this.hung]) res.destroy();
    this.ledger.reset();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  // ---- requests ---------------------------------------------------------------------------------

  private handle(req: IncomingMessage, res: ServerResponse): void {
    this.route(req, res).catch((error: unknown) => {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      const message = error instanceof Error ? error.message : 'unexpected error';
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`mock provider: ${message}\n`);
    });
  }

  private async route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const method = req.method ?? 'GET';
    if (url.pathname.startsWith('/__mock/')) return this.control(req, res, url.pathname, method);

    const play = PLAY_PATH.exec(url.pathname);
    const query = new URLSearchParams(url.search);
    const named = query.get('scenario');
    query.delete('scenario');
    if (play === null && method === 'POST' && /\/player_api\.php$/.test(url.pathname)) {
      // Xtream panels take the same parameters as a form (UNVERIFIED for every panel).
      const form = new URLSearchParams(await readBody(req, FORM_BODY_LIMIT));
      form.forEach((value, key) => {
        query.set(key, value);
      });
    }
    const target: FixtureTarget =
      play === null
        ? classifyPanelPath(url.pathname, query, this.credentials)
        : {
            call: 'stream',
            params: { token: play[1] ?? '', file: play[2] ?? '' },
            credentialsOk: true,
            api: false,
          };
    const kind: CorsKind = target.call === 'stream' ? 'stream' : 'api';
    if (method === 'OPTIONS') {
      this.apiCounts.preflights += 1;
      this.preflight(req, res, kind);
      return;
    }
    if (kind === 'stream') this.ledger.asked();
    const exchange: Exchange = {
      req,
      res,
      record: this.record(method, target),
      cors: this.corsHeaders(kind),
      head: method === 'HEAD',
      chunked: target.api && this.settings.chunkedApi,
    };
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
      await this.send(exchange, 405, { Allow: 'GET, HEAD, POST, OPTIONS' }, [''], NO_BODY);
      return;
    }
    if (target.api) this.countApi(target);

    let rule: FixtureRule | undefined;
    if (named !== null) {
      if (!isFixtureScenario(named)) {
        await this.send(
          exchange,
          400,
          { 'Content-Type': HTML_TYPE },
          ['unknown scenario'],
          NO_BODY,
        );
        return;
      }
      const once = new FixtureRules(this.store);
      once.add(named);
      rule = once.match(target);
    }
    rule ??= this.rules.match(target);
    if (!(await pause(rule?.latencyMs ?? 0, res))) return;

    const reply = rule?.reply ?? { type: 'default' as const };
    const body: BodyOptions = {
      bodyLatencyMs: rule?.bodyLatencyMs ?? 0,
      cut: reply.type === 'fail' && reply.failure === 'reset',
    };
    if (reply.type === 'fail' && reply.failure === 'timeout') {
      this.hang(res);
      return;
    }
    if (reply.type === 'fail' && reply.failure !== 'reset') {
      // `unreachable`, `offline`: the connection drops before any answer.
      req.socket.destroy();
      return;
    }
    if (reply.type === 'fixed') {
      const headers: Headers = {
        'Content-Type':
          reply.contentType ??
          (reply.source.from === 'file' ? contentTypeOf(reply.source.path) : JSON_TYPE),
      };
      if (reply.retryAfterMs !== undefined) {
        headers['Retry-After'] = String(Math.ceil(reply.retryAfterMs / 1000));
      }
      await this.send(exchange, reply.status, headers, this.rules.pieces(reply.source), body);
      return;
    }
    const { accountState, redirectApi } = this.settings;
    if (target.api && redirectApi !== '' && new URL(redirectApi).host !== url.host) {
      const headers = { Location: `${redirectApi}${req.url ?? ''}`, 'Content-Type': HTML_TYPE };
      await this.send(exchange, 302, headers, [''], body);
      return;
    }
    if (target.api && target.credentialsOk && accountState !== 'active') {
      // The account block answers every call of an account the panel no longer serves (QA-02b).
      const pieces = this.rules.pieces({ from: 'file', path: `account/${accountState}.json` });
      await this.send(exchange, 200, { 'Content-Type': JSON_TYPE }, pieces, body);
    } else if (target.api) {
      const answer = apiAnswer(this.store, target, () => undefined);
      await this.send(
        exchange,
        answer.status,
        { 'Content-Type': answer.contentType },
        answer.pieces,
        body,
      );
    } else if (play !== null) {
      await this.play(exchange, play[1] ?? '', play[2] ?? '', body);
    } else if (target.stream !== undefined) {
      this.panelStream(exchange, target, body);
    } else {
      await this.send(exchange, 404, { 'Content-Type': HTML_TYPE }, [''], body);
    }
  }

  private record(method: string, target: FixtureTarget): MutableRecord {
    this.seq += 1;
    const record: MutableRecord = {
      seq: this.seq,
      method,
      call: target.call,
      params: target.params,
      status: undefined,
    };
    this.log.push(record);
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
    return record;
  }

  private countApi(target: FixtureTarget): void {
    this.apiCounts.apiRequests += 1;
    const isList = (LIST_ACTIONS as readonly string[]).includes(target.call);
    const categoryId = target.params['category_id'];
    if (isList && (categoryId === undefined || categoryId === '')) {
      this.apiCounts.unfilteredLists += 1;
    }
  }

  private hang(res: ServerResponse): void {
    this.hung.add(res);
    res.once('close', () => {
      this.hung.delete(res);
    });
  }

  // ---- streams ----------------------------------------------------------------------------------

  /**
   * Whether another stream (or, with `connectionsPer: 'request'`, another answer of `mine`) may
   * start now; if not, the refusal is sent (or the request hangs).
   */
  private admit(exchange: Exchange, mine?: StreamSession): boolean {
    const { secondStream, holdMs, maxConnections, connectionsPer, busy } = this.settings;
    // `busy` (QA-02b): another screen holds every connection, so none is free, `allow` or not.
    if (!busy) {
      if (secondStream === 'allow') return true;
      const taken =
        connectionsPer === 'request'
          ? this.ledger.requestCount(holdMs, mine)
          : this.ledger.activeCount(holdMs, mine);
      if (taken < maxConnections) return true;
    }
    this.ledger.refused();
    if (secondStream === 'hang') this.hang(exchange.res);
    else {
      const status = secondStream === 'refuse-503' ? 503 : 403;
      void this.send(exchange, status, { 'Content-Type': HTML_TYPE }, [''], NO_BODY);
    }
    return false;
  }

  /** `/live|movie|series/USER/PASS/<id>.<ext>` → 302 to a fresh token (research §2.4). */
  private panelStream(exchange: Exchange, target: FixtureTarget, body: BodyOptions): void {
    const stream = target.stream;
    if (stream === undefined) return;
    if (!target.credentialsOk) {
      // UNVERIFIED, as in FixtureTransport: a wrong account on a stream URL answers 401.
      void this.send(exchange, 401, { 'Content-Type': HTML_TYPE }, [''], body);
      return;
    }
    const unknown = this.knownStream !== undefined && !this.knownStream(stream.kind, stream.id);
    if (this.refuseStream(exchange, stream.id, unknown)) return;
    if (!this.admit(exchange)) return;
    const session = this.ledger.start(stream.kind, stream.id, stream.ext);
    const location = `http://${this.redirectAuthority(exchange.req)}/play/${session.token}/${stream.id}.${stream.ext}`;
    void this.send(exchange, 302, { Location: location, 'Content-Type': HTML_TYPE }, [''], body);
  }

  /**
   * Refuses a stream or token request without a connection being in question (QA-02b), and says
   * so: 403 while the account isn't Active, `failStatus` for a `failStreams` ID, 404 for an ID the
   * account catalogue doesn't have (`unknown`).
   */
  private refuseStream(exchange: Exchange, id: string, unknown: boolean): boolean {
    const { accountState, failStreams, failStatus } = this.settings;
    let status: number | undefined;
    if (accountState !== 'active') status = 403;
    else if (failStreams.includes(id)) status = failStatus;
    else if (unknown) status = 404;
    if (status === undefined) return false;
    this.ledger.failed();
    void this.send(exchange, status, { 'Content-Type': HTML_TYPE }, [''], NO_BODY);
    return true;
  }

  private redirectAuthority(req: IncomingMessage): string {
    const own = new URL(`http://${req.headers.host ?? `127.0.0.1:${this.port}`}`);
    if (this.settings.redirectHost === 'same') return own.host;
    const other = own.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    return `${other}:${own.port || String(this.port)}`;
  }

  /** `/play/<token>/<file>`: the stream's media, if the token is good and a connection is free. */
  private async play(
    exchange: Exchange,
    token: string,
    file: string,
    body: BodyOptions,
  ): Promise<void> {
    const { tokenTtlMs, tokenLifeMs, holdMs, liveWindow, connectionsPer } = this.settings;
    const session = this.ledger.find(token, tokenTtlMs, tokenLifeMs);
    if (session === undefined) {
      this.ledger.badToken();
      await this.send(exchange, 403, { 'Content-Type': HTML_TYPE }, [''], body);
      return;
    }
    if (this.refuseStream(exchange, session.id, false)) return;
    // Per stream, the stream's own connection serves its byte ranges; per request, each needs one.
    const holds = connectionsPer === 'stream' && this.ledger.isActive(session, holdMs);
    if (!holds && !this.admit(exchange, session)) return;
    this.ledger.connect(session, exchange.res, holdMs);

    if (file === `${session.id}.${session.ext}`) {
      if (session.ext === 'ts' && session.kind === 'live') {
        await this.endlessTs(exchange, session);
        return;
      }
      const { longFilm, hevcStreams } = this.settings;
      const film = longFilm ? 'vod-long.mp4' : 'vod.mp4';
      const main: Readonly<Record<string, string>> = {
        m3u8: 'master.m3u8',
        ts: 'live.ts',
        mp4: hevcStreams.includes(session.id) ? 'vod-hevc.mp4' : film,
        mkv: 'vod.mkv',
      };
      const name = main[session.ext];
      if (name !== undefined) {
        await this.sendMedia(exchange, session, name, body);
        return;
      }
    } else if (session.kind === 'live' && LIVE_PLAYLIST.test(file)) {
      const vod = this.library.playlist(file);
      if (vod !== undefined) {
        const text = livePlaylist(vod, this.now() - session.createdAt, liveWindow);
        const headers = { 'Content-Type': MEDIA_TYPES['m3u8'] ?? '', 'Cache-Control': 'no-cache' };
        await this.sendBytes(exchange, session, 200, headers, Buffer.from(text, 'utf8'), body);
        return;
      }
    } else if (file.startsWith('hls/')) {
      await this.sendMedia(exchange, session, file, body);
      return;
    }
    await this.send(exchange, 404, { 'Content-Type': HTML_TYPE }, [''], body);
  }

  /** A committed media file, whole or as one byte range (RFC 9110 §14). */
  private async sendMedia(
    exchange: Exchange,
    session: StreamSession,
    name: string,
    body: BodyOptions,
  ): Promise<void> {
    const bytes = this.library.file(name);
    if (bytes === undefined) {
      await this.send(exchange, 404, { 'Content-Type': HTML_TYPE }, [''], body);
      return;
    }
    const ext = /\.([a-z0-9]+)$/.exec(name)?.[1] ?? '';
    const headers: Headers = {
      'Content-Type': MEDIA_TYPES[ext] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
    };
    const paced: BodyOptions = {
      ...body,
      bytesPerSec: this.settings.mediaBytesPerSec,
      stalled: () => this.stalled.has(session.token),
    };
    const range = parseRange(exchange.req.headers.range, bytes.length);
    if (range === 'unsatisfiable') {
      headers['Content-Range'] = `bytes */${bytes.length}`;
      await this.sendBytes(exchange, session, 416, headers, Buffer.alloc(0), body);
      return;
    }
    if (range === undefined) {
      await this.sendBytes(exchange, session, 200, headers, bytes, paced);
      return;
    }
    this.ledger.ranged();
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${bytes.length}`;
    const part = bytes.subarray(range.start, range.end + 1);
    await this.sendBytes(exchange, session, 206, headers, part, paced);
  }

  /** Sends media bytes and counts what was written for the stream. */
  private async sendBytes(
    exchange: Exchange,
    session: StreamSession,
    status: number,
    headers: Headers,
    bytes: Buffer,
    body: BodyOptions,
  ): Promise<void> {
    this.ledger.sent(session, await this.send(exchange, status, headers, [bytes], body));
  }

  /**
   * A live MPEG-TS stream that never ends: the clip, once at once and then once per its duration,
   * until the client goes away (each copy restarts the timestamps, as after a discontinuity).
   */
  private async endlessTs(exchange: Exchange, session: StreamSession): Promise<void> {
    const { res } = exchange;
    const bytes = this.library.file('live.ts');
    if (bytes === undefined) throw new Error('media/live.mpegts is missing');
    this.writeHead(exchange, 200, { 'Content-Type': MEDIA_TYPES['ts'] ?? '' });
    if (exchange.head) {
      res.end();
      return;
    }
    const period = this.library.durationMs();
    for (;;) {
      if (res.destroyed) return;
      if (!res.write(bytes) && !(await drained(res))) return;
      this.ledger.sent(session, bytes.length);
      if (!(await pause(period, res))) return;
    }
  }

  // ---- answers ----------------------------------------------------------------------------------

  private writeHead(exchange: Exchange, status: number, headers: Headers): void {
    if (exchange.record !== undefined) exchange.record.status = status;
    exchange.res.writeHead(status, { ...exchange.cors, ...headers });
  }

  /**
   * Sends an answer with its Content-Length, or in chunks without one (`chunkedApi`); resolves with
   * the body bytes written. `cut` sends the headers and half the body, then drops the connection
   * (the `reset` scenario); with `bodyLatencyMs` it holds the connection open that long between the
   * half and the cut (`reset()` cuts it at once), so a client has taken the half before the cut.
   * With `bytesPerSec` the body goes out in PACE_TICKS_PER_SEC pieces a second; while `stalled()`
   * says so, the next piece waits and the connection stays open.
   */
  private async send(
    exchange: Exchange,
    status: number,
    headers: Headers,
    pieces: readonly (string | Buffer)[],
    options: BodyOptions,
  ): Promise<number> {
    const { res } = exchange;
    if (res.destroyed) return 0;
    const chunks = toChunks(pieces);
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    // A cut empty body still promises a byte, so reading it fails.
    const length = options.cut ? Math.max(total, 1) : total;
    this.writeHead(
      exchange,
      status,
      exchange.chunked ? headers : { ...headers, 'Content-Length': String(length) },
    );
    if (exchange.head) {
      res.end();
      return 0;
    }
    if (options.bodyLatencyMs > 0 && !options.cut) {
      res.flushHeaders();
      if (!(await pause(options.bodyLatencyMs, res))) return 0;
    }
    const limit = options.cut ? Math.floor(total / 2) : total;
    const rate = options.bytesPerSec ?? 0;
    const step = rate > 0 ? Math.max(1, Math.round(rate / PACE_TICKS_PER_SEC)) : Infinity;
    let written = 0;
    for (const chunk of chunks) {
      if (written >= limit) break;
      const part = written + chunk.length > limit ? chunk.subarray(0, limit - written) : chunk;
      for (let at = 0; at < part.length; at += step) {
        if (options.stalled !== undefined && !(await unstalled(options.stalled, res))) {
          return written;
        }
        const piece = step === Infinity ? part : part.subarray(at, at + step);
        written += piece.length;
        if (!res.write(piece) && !(await drained(res))) return written;
        if (rate > 0 && !(await pause(1000 / PACE_TICKS_PER_SEC, res))) return written;
      }
    }
    if (options.cut) {
      // The bytes written so far leave, then the connection closes short of Content-Length.
      res.flushHeaders();
      if (!(await pause(options.bodyLatencyMs, res))) return written;
      exchange.req.socket.end();
      return written;
    }
    res.end();
    return written;
  }

  private corsHeaders(kind: CorsKind): Headers {
    const { cors, exposeRetryAfter } = this.settings;
    const on = kind === 'control' || cors === 'on' || (cors === 'api-only' && kind === 'api');
    if (!on) return {};
    const headers: Headers = { 'Access-Control-Allow-Origin': '*' };
    if (kind !== 'control' && exposeRetryAfter) {
      headers['Access-Control-Expose-Headers'] = 'Retry-After';
    }
    return headers;
  }

  /** A CORS preflight: allowed when CORS is on for this kind of request, else no CORS headers. */
  private preflight(req: IncomingMessage, res: ServerResponse, kind: CorsKind): void {
    const cors = this.corsHeaders(kind);
    const headers: Headers = { ...cors, 'Content-Length': '0' };
    if (cors['Access-Control-Allow-Origin'] !== undefined) {
      headers['Access-Control-Allow-Methods'] = 'GET, HEAD, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] =
        req.headers['access-control-request-headers'] ?? 'Content-Type, Range';
      headers['Access-Control-Max-Age'] = '600';
      if (req.headers['access-control-request-private-network'] === 'true') {
        headers['Access-Control-Allow-Private-Network'] = 'true';
      }
    }
    res.writeHead(204, headers);
    res.end();
  }

  // ---- control API ------------------------------------------------------------------------------

  private async control(
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    method: string,
  ): Promise<void> {
    if (method === 'OPTIONS') {
      this.preflight(req, res, 'control');
      return;
    }
    const exchange: Exchange = {
      req,
      res,
      record: undefined,
      cors: this.corsHeaders('control'),
      head: method === 'HEAD',
      chunked: false,
    };
    const json = (status: number, value: unknown): void => {
      void this.send(
        exchange,
        status,
        { 'Content-Type': JSON_TYPE },
        [JSON.stringify(value)],
        NO_BODY,
      );
    };
    const action = `${method} ${path}`;
    if (action === 'GET /__mock/state') {
      json(200, this.state());
      return;
    }
    if (!['POST /__mock/use', 'POST /__mock/config', 'POST /__mock/reset'].includes(action)) {
      json(404, { error: 'unknown control request' });
      return;
    }
    try {
      const text = await readBody(req, CONTROL_BODY_LIMIT);
      const value: unknown = text.trim() === '' ? {} : JSON.parse(text);
      if (action === 'POST /__mock/use') {
        const { scenario, options } = parseUse(value);
        this.use(scenario, options);
        json(200, { ok: true });
      } else if (action === 'POST /__mock/config') {
        json(200, this.configure(parseConfigPatch(value)).config());
      } else {
        this.reset();
        json(200, { ok: true });
      }
    } catch (error) {
      json(400, { error: error instanceof Error ? error.message : 'bad request' });
    }
  }
}

/** The MockConfig fields of the start options. */
function configOf(options: MockProviderOptions): Partial<MockConfig> {
  const config: Partial<Record<keyof MockConfig, unknown>> = {};
  for (const key of Object.keys(DEFAULT_CONFIG) as (keyof MockConfig)[]) {
    if (options[key] !== undefined) config[key] = options[key];
  }
  return config as Partial<MockConfig>;
}

/** Starts a mock provider (see MockProvider.start). */
export function startMockProvider(options: MockProviderOptions = {}): Promise<MockProvider> {
  return MockProvider.start(options);
}

/**
 * Starts one mock provider per account catalogue (QA-02b), in the order given, each with `options`
 * and its own catalogue and account: on free ports with `port` 0 (the default), else on `port`,
 * `port + 1`, … If one can't start, those already started are closed.
 *
 *   const [a, b, c] = await startMockAccounts(['a', 'b', 'c']);
 *   b.configure({ busy: true });          // account b: in use on another screen
 */
export async function startMockAccounts(
  names: readonly MockCatalogueName[],
  options: Omit<MockProviderOptions, 'catalogue'> = {},
): Promise<MockProvider[]> {
  if (names.length === 0 || new Set(names).size !== names.length) {
    throw new RangeError('give each account catalogue once');
  }
  const base = options.port ?? 0;
  const started: MockProvider[] = [];
  try {
    for (const [index, catalogue] of names.entries()) {
      const port = base === 0 ? 0 : base + index;
      started.push(await MockProvider.start({ ...options, port, catalogue }));
    }
  } catch (error) {
    await Promise.all(started.map((mock) => mock.close()));
    throw error;
  }
  return started;
}
