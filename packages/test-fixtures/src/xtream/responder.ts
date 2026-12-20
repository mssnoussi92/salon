// What the fixture panel answers, shared by FixtureTransport (QA-01b) and the mock provider
// server (QA-02): which call a request is, the named scenarios, the list of scenarios a test
// added, and the normal Xtream answers from the hand-written files and QA-04's catalogue.
// No Node built-ins in this file, and only ES2020 built-ins: `transport.ts` imports it.
import {
  FIXTURE_PASSWORD,
  FIXTURE_USERNAME,
  LIST_ACTIONS,
  isXtreamAction,
  type FixtureParams,
  type XtreamAction,
} from './constants.ts';

/** Where the answers come from. `nodeFixtureStore()` reads `xtream/` and QA-04's generator. */
export interface FixtureStore {
  /** The raw text of a hand-written fixture (`account/active.json`), or undefined. */
  file(path: string): string | undefined;
  /**
   * A generated answer, as pieces whose concatenation is the body (one piece per list item, so the
   * byte guard can stop early); undefined when the catalogue has none.
   */
  generated(action: XtreamAction, params: FixtureParams): readonly string[] | undefined;
  /** The body of the huge category (ADR-0004 §7), for the `huge` scenario. */
  huge(): readonly string[];
}

/** What a request asks for: `account` is `player_api.php` without an action; `other` is anything unknown. */
export type FixtureCall = 'account' | XtreamAction | 'stream' | 'other';
/** Which calls a scenario applies to: a call, every `player_api.php` call, the three item lists, or all. */
export type FixtureRoute = FixtureCall | 'api' | 'lists' | 'any';

/**
 * Named scenarios (04 §6.4 lists the mock provider's), each with its default route:
 * - `ok` (any): the normal answer; with `latencyMs` it slows everything down. `slow`: the same
 *   with 2,000 ms unless `latencyMs` says otherwise.
 * - `refused-login` (api): `{"user_info":{"auth":0}}`. `expired`, `expired-by-date`, `disabled`,
 *   `banned`, `unknown-status` (account): the account fixtures of the same name. So are
 *   `expires-in-days` (3 d 4 h left by the server's clock), `expires-soon` (5 h 12 min) and
 *   `expires-within-hour` (41 min): the expiry chip's and banner's thresholds (US-09).
 * - `html`, `empty-body`, `null-body`, `truncated-json` (api): a body that isn't Xtream JSON.
 * - `rate-limited` (api): 429 with `retryAfterMs` (2,000 unless given). `server-error` (api): 503
 *   unless `status` says otherwise (500, 502, a 52x), with an HTML page.
 * - `huge` (lists): the huge category's body, above every profile's `maxCategoryBytes`.
 * - `timeout` (any): no answer; the request fails at its `timeoutMs`. `unreachable` (any): a
 *   refused connection or DNS failure at once. `offline` (any): DEVICE_OFFLINE at once. `reset`
 *   (any): the headers arrive, then reading the body fails.
 */
export const FIXTURE_SCENARIOS = [
  'ok',
  'slow',
  'refused-login',
  'expired',
  'expired-by-date',
  'disabled',
  'banned',
  'unknown-status',
  'expires-in-days',
  'expires-soon',
  'expires-within-hour',
  'html',
  'empty-body',
  'null-body',
  'truncated-json',
  'rate-limited',
  'server-error',
  'huge',
  'timeout',
  'unreachable',
  'offline',
  'reset',
] as const;
export type FixtureScenario = (typeof FIXTURE_SCENARIOS)[number];

export function isFixtureScenario(value: string | undefined): value is FixtureScenario {
  return (FIXTURE_SCENARIOS as readonly (string | undefined)[]).includes(value);
}

/** A custom answer: a fixture file or a literal body (else empty), with a status (else 200). */
export interface FixtureReply {
  readonly status?: number;
  /** A path under `xtream/`, for example `account/expired.json`. */
  readonly fixture?: string;
  readonly body?: string;
  readonly contentType?: string;
  readonly retryAfterMs?: number;
}

export interface UseOptions {
  /** Default: the scenario's own route (see FIXTURE_SCENARIOS); `any` for a custom reply. */
  readonly route?: FixtureRoute;
  /** Only requests whose query has these values, for example `{ category_id: '9201' }`. */
  readonly params?: FixtureParams;
  /** How many requests it answers before it is used up. Default: all until `reset()`. */
  readonly times?: number;
  /** Before the headers arrive. */
  readonly latencyMs?: number;
  /** Between the headers and the end of the body. */
  readonly bodyLatencyMs?: number;
  /** Overrides the scenario's status (`server-error`: 503 by default). */
  readonly status?: number;
  /** Overrides the scenario's `Retry-After` (`rate-limited`: 2,000 ms by default). */
  readonly retryAfterMs?: number;
}

export type ReplySource =
  | { readonly from: 'file'; readonly path: string }
  | { readonly from: 'text'; readonly text: string }
  | { readonly from: 'huge' };

/** A failure that is not an HTTP answer: no answer, no connection, no network, a cut body. */
type ReplyFailure = 'timeout' | 'unreachable' | 'offline' | 'reset';

export type RuleReply =
  | { readonly type: 'default' }
  | {
      readonly type: 'fixed';
      readonly status: number;
      readonly source: ReplySource;
      readonly contentType: string | undefined;
      readonly retryAfterMs: number | undefined;
    }
  | { readonly type: 'fail'; readonly failure: ReplyFailure };

export interface FixtureRule {
  readonly route: FixtureRoute;
  readonly params: FixtureParams | undefined;
  remaining: number;
  readonly reply: RuleReply;
  readonly latencyMs: number;
  readonly bodyLatencyMs: number;
}

/** A request as the panel sees it, without the credentials. */
export interface FixtureTarget {
  readonly call: FixtureCall;
  /** The query without `username` and `password`; for a stream: `kind`, `id`, `ext`. */
  readonly params: FixtureParams;
  readonly credentialsOk: boolean;
  /** `player_api.php`, whatever the action. */
  readonly api: boolean;
  /** Stream requests: what the 302 points at (undefined for the redirect target itself). */
  readonly stream?: { readonly kind: string; readonly id: string; readonly ext: string };
}

export const JSON_TYPE = 'application/json';
export const HTML_TYPE = 'text/html; charset=UTF-8';
export const STREAM_TYPES: Readonly<Record<string, string>> = {
  m3u8: 'application/x-mpegurl',
  ts: 'video/mp2t',
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};
const EMPTY_EPG = '{"epg_listings":[]}';
const LIST_FOLDERS: Readonly<Record<(typeof LIST_ACTIONS)[number], string>> = {
  get_live_streams: 'live-streams',
  get_vod_streams: 'vod-streams',
  get_series: 'series',
};

function isListAction(call: FixtureCall): call is (typeof LIST_ACTIONS)[number] {
  return (LIST_ACTIONS as readonly string[]).includes(call);
}

function routeMatches(route: FixtureRoute, call: FixtureCall): boolean {
  if (route === 'any' || route === call) return true;
  if (route === 'api') return call !== 'stream';
  return route === 'lists' && isListAction(call);
}

function paramsMatch(wanted: FixtureParams | undefined, actual: FixtureParams): boolean {
  if (wanted === undefined) return true;
  return Object.keys(wanted).every((key) => actual[key] === wanted[key]);
}

export function contentTypeOf(path: string): string {
  return path.endsWith('.json') ? JSON_TYPE : HTML_TYPE;
}

const isId = (value: string | undefined): value is string =>
  value !== undefined && /^\d+$/.test(value);

/** The account a panel serves: the placeholder `USER` / `PASS`, or another (QA-02b: `USER2`, …). */
export interface PanelAccount {
  readonly username: string;
  readonly password: string;
}

const FIXTURE_ACCOUNT: PanelAccount = { username: FIXTURE_USERNAME, password: FIXTURE_PASSWORD };

/**
 * Which call a panel path is: `player_api.php` (any folder) with or without an action, or a stream
 * at `/live|movie|series/USER/PASS/<id>.<ext>` (research §2.4; `ts` without an extension), else
 * `other`. The credentials are checked against `account` here and never kept.
 */
export function classifyPanelPath(
  pathname: string,
  search: URLSearchParams,
  account: PanelAccount = FIXTURE_ACCOUNT,
): FixtureTarget {
  const query: Record<string, string> = {};
  search.forEach((value, key) => {
    if (key !== 'username' && key !== 'password') query[key] = value;
  });
  if (/\/player_api\.php$/.test(pathname)) {
    const action = query['action'];
    const credentialsOk =
      search.get('username') === account.username && search.get('password') === account.password;
    const call: FixtureCall =
      action === undefined ? 'account' : isXtreamAction(action) ? action : 'other';
    return { call, params: query, credentialsOk, api: true };
  }
  const stream = /\/(live|movie|series)\/([^/]+)\/([^/]+)\/(\d+)(?:\.([A-Za-z0-9]+))?$/.exec(
    pathname,
  );
  if (stream !== null) {
    const [, kind = '', user, pass, id = '', ext = 'ts'] = stream;
    return {
      call: 'stream',
      params: { kind, id, ext },
      credentialsOk: user === account.username && pass === account.password,
      api: false,
      stream: { kind, id, ext: ext.toLowerCase() },
    };
  }
  return { call: 'other', params: query, credentialsOk: false, api: false };
}

/** The scenarios a test added, newest first, and the bodies they answer with. */
export class FixtureRules {
  private readonly store: FixtureStore;
  private rules: FixtureRule[] = [];

  constructor(store: FixtureStore) {
    this.store = store;
  }

  /** Adds a scenario or a custom reply; the newest matching one answers first. */
  add(scenario: FixtureScenario | FixtureReply, options: UseOptions = {}): void {
    const { route, reply, latencyMs } =
      typeof scenario === 'string'
        ? this.scenarioRule(scenario, options)
        : { route: 'any' as const, reply: this.customReply(scenario), latencyMs: 0 };
    const times = options.times ?? Infinity;
    if (!(times > 0)) throw new RangeError('use: times must be at least 1');
    this.rules.unshift({
      route: options.route ?? route,
      params: options.params,
      remaining: times,
      reply,
      latencyMs: options.latencyMs ?? latencyMs,
      bodyLatencyMs: options.bodyLatencyMs ?? 0,
    });
  }

  clear(): void {
    this.rules = [];
  }

  /** The newest rule for this call, used up by one; undefined for the normal answer. */
  match(target: Pick<FixtureTarget, 'call' | 'params'>): FixtureRule | undefined {
    const index = this.rules.findIndex(
      (rule) => routeMatches(rule.route, target.call) && paramsMatch(rule.params, target.params),
    );
    const rule = this.rules[index];
    if (rule === undefined) return undefined;
    rule.remaining -= 1;
    if (rule.remaining <= 0) this.rules.splice(index, 1);
    return rule;
  }

  /** The body of a fixed reply, as pieces. */
  pieces(source: ReplySource): readonly string[] {
    if (source.from === 'file') return [fixtureText(this.store, source.path)];
    return source.from === 'text' ? [source.text] : this.store.huge();
  }

  private customReply(reply: FixtureReply): RuleReply {
    if (reply.fixture !== undefined && reply.body !== undefined) {
      throw new TypeError('use: give a fixture or a body, not both');
    }
    if (reply.fixture !== undefined) fixtureText(this.store, reply.fixture);
    return {
      type: 'fixed',
      status: reply.status ?? 200,
      source:
        reply.fixture === undefined
          ? { from: 'text', text: reply.body ?? '' }
          : { from: 'file', path: reply.fixture },
      contentType: reply.contentType,
      retryAfterMs: reply.retryAfterMs,
    };
  }

  private scenarioRule(
    scenario: FixtureScenario,
    options: UseOptions,
  ): { route: FixtureRoute; reply: RuleReply; latencyMs: number } {
    const fixed = (
      route: FixtureRoute,
      source: ReplySource,
      status = 200,
      contentType?: string,
      retryAfterMs?: number,
    ): { route: FixtureRoute; reply: RuleReply; latencyMs: number } => ({
      route,
      reply: {
        type: 'fixed',
        status: options.status ?? status,
        source,
        contentType,
        retryAfterMs: options.retryAfterMs ?? retryAfterMs,
      },
      latencyMs: 0,
    });
    const file = (path: string): ReplySource => {
      fixtureText(this.store, path);
      return { from: 'file', path };
    };
    const failing = (failure: ReplyFailure) => ({
      route: 'any' as const,
      reply: { type: 'fail', failure } as const,
      latencyMs: 0,
    });
    switch (scenario) {
      case 'ok':
        return { route: 'any', reply: { type: 'default' }, latencyMs: 0 };
      case 'slow':
        return { route: 'any', reply: { type: 'default' }, latencyMs: 2_000 };
      case 'refused-login':
        return fixed('api', file('account/refused.json'));
      case 'expired':
      case 'expired-by-date':
      case 'disabled':
      case 'banned':
      case 'unknown-status':
      case 'expires-in-days':
      case 'expires-soon':
      case 'expires-within-hour':
        return fixed('account', file(`account/${scenario}.json`));
      case 'html':
        return fixed('api', file('errors/html-error-page.html'));
      case 'empty-body':
        return fixed('api', file('errors/empty-body.txt'), 200, HTML_TYPE);
      case 'null-body':
        return fixed('api', file('errors/null.json'));
      case 'truncated-json':
        return fixed('api', file('errors/truncated-json.txt'), 200, JSON_TYPE);
      case 'rate-limited':
        return fixed('api', { from: 'text', text: '' }, 429, HTML_TYPE, 2_000);
      case 'server-error':
        return fixed('api', file('errors/server-error.html'), 503);
      case 'huge':
        return fixed('lists', { from: 'huge' });
      case 'timeout':
      case 'unreachable':
      case 'offline':
      case 'reset':
        return failing(scenario);
    }
  }
}

/** The raw text of `xtream/<path>`; throws when the store has no such fixture. */
function fixtureText(store: FixtureStore, path: string): string {
  const text = store.file(path);
  if (text === undefined) throw new Error(`no fixture at xtream/${path}`);
  return text;
}

/**
 * The normal answer to a `player_api.php` call: refused for wrong credentials, `[]` for an
 * unknown action (UNVERIFIED: like an unknown ID), else the hand-written file for the call and ID,
 * else the store's generated answer (QA-04's catalogue, or an account catalogue's, QA-02b), else
 * `[]` (the empty EPG for a short EPG). `onUnfilteredList` runs for an item list without
 * `category_id`.
 */
export function apiAnswer(
  store: FixtureStore,
  target: FixtureTarget,
  onUnfilteredList: () => void,
): { readonly status: number; readonly pieces: readonly string[]; readonly contentType: string } {
  const ok = (pieces: readonly string[]) => ({ status: 200, pieces, contentType: JSON_TYPE });
  if (!target.credentialsOk) return ok([fixtureText(store, 'account/refused.json')]);
  const { call, params } = target;
  if (call === 'other' || call === 'stream') return ok(['[]']);
  const file = (path: string): readonly string[] | undefined => {
    const text = store.file(path);
    return text === undefined ? undefined : [text];
  };
  const byId = (folder: string, id: string | undefined): readonly string[] | undefined =>
    isId(id) ? file(`${folder}/${id}.json`) : undefined;
  const generated = (action: XtreamAction): readonly string[] =>
    store.generated(action, params) ?? ['[]'];
  switch (call) {
    case 'account':
      return ok([fixtureText(store, 'account/active.json')]);
    case 'get_live_categories':
      return ok(file('categories/live.json') ?? generated(call));
    case 'get_vod_categories':
      return ok(file('categories/vod.json') ?? generated(call));
    case 'get_series_categories':
      return ok(file('categories/series.json') ?? generated(call));
    case 'get_live_streams':
    case 'get_vod_streams':
    case 'get_series': {
      const categoryId = params['category_id'];
      if (categoryId === undefined || categoryId === '') onUnfilteredList();
      return ok(byId(LIST_FOLDERS[call], categoryId) ?? generated(call));
    }
    case 'get_vod_info':
      return ok(byId('vod-info', params['vod_id']) ?? generated(call));
    case 'get_series_info':
      return ok(byId('series-info', params['series_id']) ?? generated(call));
    case 'get_short_epg':
      return ok(
        byId('short-epg', params['stream_id']) ?? store.generated(call, params) ?? [EMPTY_EPG],
      );
  }
}

/** UTF-8 length without encoding: surrogate pairs count 4, a lone surrogate 3 (as U+FFFD). */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < text.length &&
      (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00
    ) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}
