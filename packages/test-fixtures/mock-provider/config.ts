// The mock provider's settings (QA-02; 04 §6.4) and the checks on what the control API receives.
// Tests change them in process (`mock.configure()`, `mock.use()`) or, from a browser or another
// process, through `POST /__mock/config` and `POST /__mock/use` with the same JSON.
import { XTREAM_ACTIONS } from '../src/xtream/constants.ts';
import {
  isFixtureScenario,
  type FixtureReply,
  type FixtureRoute,
  type FixtureScenario,
  type UseOptions,
} from '../src/xtream/responder.ts';
import { SECOND_STREAM_MODES, type SecondStream } from './streams.ts';

/**
 * CORS headers: on every answer (`on`, what G0-4 saw on panels B and D, docs/09 §2.3), on none
 * (`off`), or on `player_api.php` only (`api-only`: the stream chain is closed, as panel-C's film
 * target was). The control API always allows any origin.
 */
export const CORS_MODES = ['on', 'off', 'api-only'] as const;
export type CorsMode = (typeof CORS_MODES)[number];

/**
 * What takes one of the account's connections: a stream (`stream`, default: its own byte ranges
 * share it, so a seek's range request on its token is let through), or each open `/play/` answer
 * (`request`: a byte range asked while the stream's first answer is still open is a second
 * connection, refused as `secondStream` says). Which one a real panel counts is UNVERIFIED (G0-5,
 * OD-08); `request` is BUG-SEEK-1's suspect for the owner's far seek.
 */
const CONNECTION_COUNTS = ['stream', 'request'] as const;
type ConnectionCount = (typeof CONNECTION_COUNTS)[number];

/**
 * What the panel says of the account (QA-02b): `active`, or the word of the account fixture of the
 * same name (`account/expired.json`, …), which then answers every `player_api.php` call, the lists
 * and details too (the source reads that as ACCOUNT_EXPIRED or ACCOUNT_DISABLED), while every
 * stream and token request is refused with 403. Which panels answer an expired account's list
 * call with the account block is UNVERIFIED (`accountBlockFailure`, CORE-04b).
 */
export const ACCOUNT_STATES = ['active', 'expired', 'disabled', 'banned'] as const;
export type MockAccountState = (typeof ACCOUNT_STATES)[number];

export interface MockConfig {
  readonly cors: CorsMode;
  /**
   * `Retry-After` in `Access-Control-Expose-Headers`, so browser fetch can read it (03 §6.2,
   * `HttpResponse.retryAfterMs`). Whether real panels expose it is UNVERIFIED; off by default,
   * the normal web case.
   */
  readonly exposeRetryAfter: boolean;
  /** What a stream gets while the account's connections are all taken (see SECOND_STREAM_MODES). */
  readonly secondStream: SecondStream;
  /** Streams the account may hold at once (`max_connections`; 1 on 4 of the 5 accounts, docs/09 §2). */
  readonly maxConnections: number;
  /**
   * How long a stream keeps its slot after its last request ended. 0 by default (panels C and D
   * freed it at once); panel-B kept it at least 30 s (docs/09 §2.3, G0-5 not run).
   */
  readonly holdMs: number;
  /** A token unused for this long is refused with 403; 0 (default) means it never expires. */
  readonly tokenTtlMs: number;
  /**
   * A token is good for this long after its 302, used or not: a request after that is refused with
   * 403, while an answer already open goes on (a short-lived token, BUG-SEEK-1). 0 (default): no
   * limit.
   */
  readonly tokenLifeMs: number;
  /** What takes one of the `maxConnections` (see CONNECTION_COUNTS). */
  readonly connectionsPer: ConnectionCount;
  /**
   * Media answers on `/play/` are sent at about this many bytes a second, as a real line would, so
   * a player holds only part of a film; 0 (default): as fast as the client takes them.
   */
  readonly mediaBytesPerSec: number;
  /**
   * Films served as `.mp4` are `vod-long.mp4` (60 s, about 400 KB) instead of the 10-s clip: with
   * `mediaBytesPerSec`, a far seek in it needs a byte range of its own (BUG-SEEK-1). Off by default.
   */
  readonly longFilm: boolean;
  /**
   * Stream IDs whose `.mp4` is `vod-hevc.mp4`, a film with its picture in HEVC (CORE-20: a 4K copy):
   * a browser with no HEVC decoder plays its sound alone, and says no error. Empty by default.
   */
  readonly hevcStreams: readonly string[];
  /**
   * A line that stalls (US-46): while true, the streams given out before it was turned on get no
   * more media bytes. Their answers open now stop where they are and keep their connections (and
   * the account's slot) until the client goes away; a new request on their tokens gets nothing.
   * A stream given out after it (a fresh 302) plays as usual. Turned on again, it stalls the
   * streams given out by then too; false lets every stalled answer go on. Media answers only (a
   * film, its byte ranges, HLS segments), so pace them (`mediaBytesPerSec`) to stall one mid-body.
   * Off by default.
   */
  readonly stallStreams: boolean;
  /**
   * The host name in the 302: the panel's own (`same`, default) or the other loopback name
   * (`127.0.0.1` ↔ `localhost`), so the stream is on another origin as on every panel measured
   * (docs/09 §2.3). `other` needs `localhost` to reach the address the mock listens on.
   */
  readonly redirectHost: 'same' | 'other';
  /** Segments in a live HLS media playlist. */
  readonly liveWindow: number;
  /**
   * `player_api.php` answers without `Content-Length`, in chunks, as a panel that streams its
   * output would (UNVERIFIED which do): the fetch transport's streamed byte counter is then its
   * only byte guard (CORE-04d). Off by default: every answer carries `Content-Length`.
   */
  readonly chunkedApi: boolean;
  /**
   * An origin, `http://<host>[:<port>]`, that every `player_api.php` call asked of another host is
   * sent to with a 302, same path and query, as a panel does that has moved or shares its load
   * (CMP-03a; UNVERIFIED which do). The mock's own other loopback name works (`127.0.0.1` ↔
   * `localhost`): there it answers. Empty (default): no redirect. A `use()` still answers first.
   */
  readonly redirectApi: string;
  /** See ACCOUNT_STATES. `active` by default; a scenario added with `use()` still answers first. */
  readonly accountState: MockAccountState;
  /**
   * Another screen of the household holds every one of the account's connections (QA-02b; ADR-0020
   * §3.8): each stream that needs a connection is refused as `secondStream` says (`allow` refuses
   * with 403 here), the account check still answers Active, so the classifier reads ACCOUNT_BUSY.
   * A stream already holding its connection plays on. Off by default.
   */
  readonly busy: boolean;
  /**
   * Stream IDs (`stream_id`, or an episode's `id`) whose stream fails (QA-02b): their stream URL
   * answers `failStatus` instead of the 302, and so do their `/play/` requests, so a stream already
   * playing fails at its next request (a live playlist's reload, a film's byte range). Empty by
   * default. Each answer counts in `failedStreams`.
   */
  readonly failStreams: readonly string[];
  /**
   * The status of a `failStreams` answer, 400 to 599: 404 by default (hls.js reads TITLE_REMOVED,
   * html5 sees no status), 5xx for PROVIDER_DOWN (03 §6.3).
   */
  readonly failStatus: number;
}

export const DEFAULT_CONFIG: MockConfig = {
  cors: 'on',
  exposeRetryAfter: false,
  secondStream: 'refuse-403',
  maxConnections: 1,
  holdMs: 0,
  tokenTtlMs: 0,
  tokenLifeMs: 0,
  connectionsPer: 'stream',
  mediaBytesPerSec: 0,
  longFilm: false,
  hevcStreams: [],
  stallStreams: false,
  redirectHost: 'same',
  liveWindow: 3,
  chunkedApi: false,
  redirectApi: '',
  accountState: 'active',
  busy: false,
  failStreams: [],
  failStatus: 404,
};

/** Every route a rule can name (see `FixtureRoute`). */
export const FIXTURE_ROUTES: readonly FixtureRoute[] = [
  'account',
  ...XTREAM_ACTIONS,
  'stream',
  'other',
  'api',
  'lists',
  'any',
];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(values: readonly T[], value: unknown, name: string): T {
  if (typeof value === 'string' && (values as readonly string[]).includes(value)) return value as T;
  throw new TypeError(`${name} must be one of ${values.join(', ')}`);
}

function count(value: unknown, name: string, min = 0): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= min) return value;
  throw new TypeError(`${name} must be an integer of at least ${min}`);
}

function text(value: unknown, name: string): string {
  if (typeof value === 'string') return value;
  throw new TypeError(`${name} must be a string`);
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[], name: string): void {
  const unknown = Object.keys(value).filter((key) => !keys.includes(key));
  if (unknown.length > 0) throw new TypeError(`${name}: unknown field ${unknown.join(', ')}`);
}

/** A `POST /__mock/config` body: any subset of MockConfig. Throws a TypeError naming the field. */
export function parseConfigPatch(value: unknown): Partial<MockConfig> {
  if (!isRecord(value)) throw new TypeError('config must be an object');
  onlyKeys(value, Object.keys(DEFAULT_CONFIG), 'config');
  const patch: Partial<Mutable<MockConfig>> = {};
  if (value['cors'] !== undefined) patch.cors = oneOf(CORS_MODES, value['cors'], 'cors');
  const flags = ['exposeRetryAfter', 'chunkedApi', 'longFilm', 'stallStreams', 'busy'] as const;
  for (const key of flags) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'boolean') throw new TypeError(`${key} must be a boolean`);
    patch[key] = value[key];
  }
  if (value['secondStream'] !== undefined) {
    patch.secondStream = oneOf(SECOND_STREAM_MODES, value['secondStream'], 'secondStream');
  }
  if (value['maxConnections'] !== undefined) {
    patch.maxConnections = count(value['maxConnections'], 'maxConnections', 1);
  }
  if (value['holdMs'] !== undefined) patch.holdMs = count(value['holdMs'], 'holdMs');
  for (const key of ['tokenTtlMs', 'tokenLifeMs', 'mediaBytesPerSec'] as const) {
    if (value[key] !== undefined) patch[key] = count(value[key], key);
  }
  if (value['connectionsPer'] !== undefined) {
    patch.connectionsPer = oneOf(CONNECTION_COUNTS, value['connectionsPer'], 'connectionsPer');
  }
  if (value['redirectHost'] !== undefined) {
    patch.redirectHost = oneOf(['same', 'other'] as const, value['redirectHost'], 'redirectHost');
  }
  if (value['liveWindow'] !== undefined) {
    patch.liveWindow = count(value['liveWindow'], 'liveWindow', 1);
  }
  if (value['redirectApi'] !== undefined) {
    const origin = text(value['redirectApi'], 'redirectApi');
    if (origin !== '' && !(URL.canParse(origin) && new URL(origin).origin === origin)) {
      throw new TypeError('redirectApi must be an origin (http://<host>[:<port>]) or empty');
    }
    patch.redirectApi = origin;
  }
  if (value['accountState'] !== undefined) {
    patch.accountState = oneOf(ACCOUNT_STATES, value['accountState'], 'accountState');
  }
  for (const key of ['failStreams', 'hevcStreams'] as const) {
    if (value[key] !== undefined) patch[key] = streamIds(value[key], key);
  }
  if (value['failStatus'] !== undefined) {
    const status = count(value['failStatus'], 'failStatus', 400);
    if (status > 599) throw new TypeError('failStatus must be an integer from 400 to 599');
    patch.failStatus = status;
  }
  return patch;
}

/** Stream IDs, each a string of digits as in a stream URL. */
function streamIds(value: unknown, name: string): readonly string[] {
  if (Array.isArray(value) && value.every((id) => typeof id === 'string' && /^\d+$/.test(id))) {
    return [...(value as string[])];
  }
  throw new TypeError(`${name} must be a list of stream IDs (strings of digits)`);
}

function parseReply(value: unknown): FixtureReply {
  if (!isRecord(value)) throw new TypeError('reply must be an object');
  onlyKeys(value, ['status', 'fixture', 'body', 'contentType', 'retryAfterMs'], 'reply');
  const reply: Mutable<FixtureReply> = {};
  if (value['status'] !== undefined) reply.status = count(value['status'], 'reply.status', 100);
  if (value['fixture'] !== undefined) reply.fixture = text(value['fixture'], 'reply.fixture');
  if (value['body'] !== undefined) reply.body = text(value['body'], 'reply.body');
  if (value['contentType'] !== undefined) {
    reply.contentType = text(value['contentType'], 'reply.contentType');
  }
  if (value['retryAfterMs'] !== undefined) {
    reply.retryAfterMs = count(value['retryAfterMs'], 'reply.retryAfterMs');
  }
  return reply;
}

function parseOptions(value: unknown): UseOptions {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new TypeError('options must be an object');
  const keys = ['route', 'params', 'times', 'latencyMs', 'bodyLatencyMs', 'status', 'retryAfterMs'];
  onlyKeys(value, keys, 'options');
  const options: Mutable<UseOptions> = {};
  if (value['route'] !== undefined) options.route = oneOf(FIXTURE_ROUTES, value['route'], 'route');
  const params = value['params'];
  if (params !== undefined) {
    if (!isRecord(params) || !Object.values(params).every((v) => typeof v === 'string')) {
      throw new TypeError('options.params must map names to strings');
    }
    options.params = params as Record<string, string>;
  }
  if (value['times'] !== undefined) options.times = count(value['times'], 'options.times', 1);
  for (const key of ['latencyMs', 'bodyLatencyMs', 'retryAfterMs'] as const) {
    if (value[key] !== undefined) options[key] = count(value[key], `options.${key}`);
  }
  if (value['status'] !== undefined) options.status = count(value['status'], 'options.status', 100);
  return options;
}

/**
 * A `POST /__mock/use` body: `{ "scenario": "expired" }` or `{ "reply": { "status": 404 } }`,
 * with optional `options` (UseOptions). Throws a TypeError naming the field.
 */
export function parseUse(value: unknown): {
  readonly scenario: FixtureScenario | FixtureReply;
  readonly options: UseOptions;
} {
  if (!isRecord(value)) throw new TypeError('use must be an object');
  onlyKeys(value, ['scenario', 'reply', 'options'], 'use');
  const { scenario, reply } = value;
  if ((scenario === undefined) === (reply === undefined)) {
    throw new TypeError('use needs a scenario or a reply, not both');
  }
  const options = parseOptions(value['options']);
  if (reply !== undefined) return { scenario: parseReply(reply), options };
  if (typeof scenario !== 'string' || !isFixtureScenario(scenario)) {
    throw new TypeError(`unknown scenario`);
  }
  return { scenario, options };
}
