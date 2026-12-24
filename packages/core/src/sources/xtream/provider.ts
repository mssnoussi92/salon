// The Xtream SourceProvider (ADR-0004; 03 §3.4.2, §4.2, §4.3, §6.1, §6.2). CORE-04b: the account
// check, the category lists and one category's items, as pages. CORE-04c: film and series details,
// now/next, resolvePlayback, capabilities() and the listAllItems role guard; `xtreamFactory.create`
// makes it. CORE-04d: the byte guard on a category's items (ADR-0004 §7).
//
// Every request goes through `deps.http`, which the data runtime has already wrapped in the
// RequestScheduler (CORE-06): it holds the 4-at-a-time limit, the lanes, the timeouts and the
// retries, so a call here sends one request and reads one answer. Each request carries the op of
// its 03 §6.2 row (the scheduler's policy) and the caller's lane and signal (SourceCallOpts).
// Every method rejects with an AppFailure; credentials exist only in the request URL and in
// `PlaybackSource.url`, which is built fresh on every call and never kept here.
import {
  AppFailure,
  fail,
  type AccountStatus,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type MovieDetail,
  type OperationId,
  type Programme,
  type SeriesDetail,
  type SourceKey,
  type SourceSecrets,
} from '../../domain/index.ts';
import {
  START_MAX_CATEGORY_BYTES,
  type HttpRequest,
  type LogFields,
  type PlaybackPrefs,
  type PlaybackSource,
  type PlayTarget,
  type SourceCallOpts,
  type SourceCapabilities,
  type SourceDeps,
  type SourceProvider,
} from '../../ports/index.ts';
import { readAccountStatus } from './account.ts';
import { parseBody, statusFailure, transportFailure } from './answer.ts';
import { xtreamSourceKey, type XtreamConfig } from './config.ts';
import { readMovieDetail, readSeriesDetail } from './details.ts';
import { epgEntries, readProgrammes } from './epg.ts';
import { listEntries, readCategories, readItem } from './lists.ts';
import { playbackSource, type StreamAccount } from './playback.ts';
import { normaliseServerUrl } from './server-url.ts';
import { holdsSecret, isProviderId } from './values.ts';

/**
 * Items per page of `listItems`: the companion's page size for huge categories (ADR-0011 §7), so
 * both sources page alike. Xtream answers a whole category at once; pages are cut from it.
 */
export const XTREAM_PAGE_SIZE = 500;

/** One `player_api.php` call: its action, and the op, timeout and retry of its 03 §6.2 row. */
interface CallSpec {
  /** Absent: the account check (`player_api.php` without an action). */
  readonly action?: string;
  readonly op: OperationId;
  readonly timeoutMs: number;
  readonly retry?: 'never';
}

const ACCOUNT_CHECK: CallSpec = { op: 'check-account', timeoutMs: 10_000, retry: 'never' };
const CATEGORY_CALLS: Readonly<Record<CatalogueKind, CallSpec>> = {
  live: { action: 'get_live_categories', op: 'load-categories', timeoutMs: 10_000 },
  movie: { action: 'get_vod_categories', op: 'load-categories', timeoutMs: 10_000 },
  series: { action: 'get_series_categories', op: 'load-categories', timeoutMs: 10_000 },
};
const ITEM_CALLS: Readonly<Record<CatalogueKind, CallSpec>> = {
  live: { action: 'get_live_streams', op: 'load-category', timeoutMs: 30_000 },
  movie: { action: 'get_vod_streams', op: 'load-category', timeoutMs: 30_000 },
  series: { action: 'get_series', op: 'load-category', timeoutMs: 30_000 },
};
const MOVIE_DETAIL: CallSpec = { action: 'get_vod_info', op: 'load-detail', timeoutMs: 10_000 };
const SERIES_DETAIL: CallSpec = { action: 'get_series_info', op: 'load-detail', timeoutMs: 10_000 };
const NOW_NEXT: CallSpec = { action: 'get_short_epg', op: 'load-epg', timeoutMs: 5_000 };

/** US-23 AC3: "After 3 failures in a row, EPG requests for that provider stop for 1 hour." */
const EPG_FAILURES_BEFORE_PAUSE = 3;
const EPG_PAUSE_MS = 60 * 60 * 1_000;

/**
 * Declared, not discovered (ADR-0004 §2). Now/next is in (OD-08, G0-6: an empty answer shows
 * nothing); no full EPG, no catch-up in v0.1; both live formats (`PlaybackPrefs.liveFormat` picks
 * one); the companion can index an Xtream catalogue (v0.2). `maxConnections` is the account's
 * (`AccountStatus`), not the source's.
 */
const CAPABILITIES: SourceCapabilities = {
  kinds: ['live', 'movie', 'series'],
  movieDetail: true,
  seriesDetail: true,
  nowNext: 'yes',
  fullEpg: 'none',
  catchup: false,
  accountStatus: true,
  liveFormats: ['m3u8', 'ts'],
  transport: 'browser',
  serverIndexable: true,
};

/**
 * The byte guard of one category's items (ADR-0004 §7, US-26 AC5): `deps.maxCategoryBytes`, the
 * device profile's `limits.maxCategoryBytes`. A device composed without one takes the smallest
 * starting limit (the TV's), so the guard is never off on a device; the server has none. A value
 * that isn't a finite positive number is a composition bug: RangeError, as for an unparsed session.
 */
function categoryByteLimit(deps: SourceDeps): number | undefined {
  const { maxCategoryBytes, role } = deps;
  if (maxCategoryBytes === undefined) {
    return role === 'device' ? START_MAX_CATEGORY_BYTES.tv : undefined;
  }
  if (!(Number.isFinite(maxCategoryBytes) && maxCategoryBytes > 0)) {
    throw new RangeError('createXtreamProvider: maxCategoryBytes must be a positive number');
  }
  return maxCategoryBytes;
}

/** An Xtream session: the config's `{ baseUrl }` and the SecretStore's user name and password. */
export interface XtreamSession {
  readonly config: XtreamConfig;
  readonly secrets: SourceSecrets;
}

class XtreamSourceProvider implements SourceProvider {
  readonly type = 'xtream';
  readonly sourceKey: SourceKey;
  private readonly account: StreamAccount;
  private readonly deps: SourceDeps;
  /** `maxBytes` of every category's item list; undefined on the server (categoryByteLimit). */
  private readonly categoryMaxBytes: number | undefined;
  /**
   * Server time minus device time, from this session's last account check (US-09 AC3); 0 until
   * one told it. Now/next drops what ended by the server's clock, not the device's.
   */
  private clockOffsetMs = 0;
  /** Now/next failures in a row, and the monotonic time its pause ends (US-23 AC3). */
  private epgFailures = 0;
  private epgPausedUntil: number | undefined;

  constructor(session: XtreamSession, deps: SourceDeps) {
    const clean = normaliseServerUrl(session.config.baseUrl);
    const { username = '', password = '' } = session.secrets;
    // The caller parsed the config and split the account (CORE-04a): anything else is a bug.
    if (!clean.ok || username === '' || password === '') {
      throw new RangeError('createXtreamProvider: the config or the secrets were not parsed');
    }
    this.sourceKey = xtreamSourceKey(session.config);
    this.account = { baseUrl: clean.value.baseUrl, username, password };
    this.deps = deps;
    this.categoryMaxBytes = categoryByteLimit(deps);
  }

  capabilities(): SourceCapabilities {
    return CAPABILITIES;
  }

  secretsForRedaction(): readonly string[] {
    const secrets: string[] = [];
    for (const secret of [this.account.username, this.account.password]) {
      // The encoded forms too: a request URL holds `p@ss w` as `p%40ss+w` (the query string the
      // requests are built with) or `p%40ss%20w` (a stream path, `resolvePlayback`).
      const query = new URLSearchParams({ v: secret }).toString().slice('v='.length);
      for (const form of [secret, query, encodeURIComponent(secret)]) {
        if (!secrets.includes(form)) secrets.push(form);
      }
    }
    return secrets;
  }

  async checkAccount(o?: SourceCallOpts): Promise<AccountStatus> {
    const body = await this.call(ACCOUNT_CHECK, {}, o);
    const status = readAccountStatus(body, ACCOUNT_CHECK.op, this.deps.clock.now(), this.secrets());
    if (status.clockOffsetMs !== undefined) this.clockOffsetMs = status.clockOffsetMs;
    return status;
  }

  async listCategories(kind: CatalogueKind, o?: SourceCallOpts): Promise<Category[]> {
    const spec = CATEGORY_CALLS[kind];
    const entries = listEntries(await this.call(spec, {}, o), spec.op);
    const { categories, skipped } = readCategories(kind, entries);
    this.logSkipped(spec, { kind, categoryId: undefined }, entries.length, skipped);
    return categories;
  }

  async *listItems(
    kind: CatalogueKind,
    categoryId: string,
    o?: SourceCallOpts,
  ): AsyncGenerator<ItemSummary[], void, undefined> {
    const spec = ITEM_CALLS[kind];
    // US-55 AC1, ADR-0004 §5: an empty `category_id` would ask for the whole catalogue.
    if (!isProviderId(categoryId)) {
      throw fail('UNKNOWN', spec.op, { details: 'invalid-category-id' });
    }
    yield* this.pages(spec, kind, categoryId, o);
  }

  /**
   * SERVER ONLY (ADR-0004 §5; AGENTS.md rule 5): the companion's index builds (v0.2) read a whole
   * kind at once. Throws at the call, before any request, unless `deps.role` is `server`; the lint
   * rule `salon/no-list-all-items-on-device` keeps calls out of device code.
   */
  listAllItems(kind: CatalogueKind, o?: SourceCallOpts): AsyncIterable<ItemSummary[]> {
    const spec = ITEM_CALLS[kind];
    if (this.deps.role !== 'server') {
      throw fail('UNKNOWN', spec.op, { details: 'list-all-items-on-device' });
    }
    return this.pages(spec, kind, undefined, o);
  }

  async getMovieDetail(id: string, o?: SourceCallOpts): Promise<MovieDetail> {
    const spec = MOVIE_DETAIL;
    const body = await this.call(spec, { vod_id: this.providerId(id, spec) }, o);
    return readMovieDetail(body, id, spec.op, this.secrets());
  }

  async getSeriesDetail(id: string, o?: SourceCallOpts): Promise<SeriesDetail> {
    const spec = SERIES_DETAIL;
    const body = await this.call(spec, { series_id: this.providerId(id, spec) }, o);
    const read = readSeriesDetail(body, id, spec.op, this.secrets(), this.deps.clock.now());
    this.logSkipped(spec, { kind: 'series', id }, read.entries, read.skipped);
    return read.detail;
  }

  /**
   * The channel's programmes still on or to come by the server's clock, by start time; `[]` when
   * the panel has none (G0-6: not an error). After 3 failures in a row it sends nothing for an
   * hour and answers `[]` (US-23 AC3); an abort or an offline device doesn't count.
   */
  async getNowNext(channel: ItemSummary, o?: SourceCallOpts): Promise<Programme[]> {
    const spec = NOW_NEXT;
    if (channel.kind !== 'live') throw fail('UNKNOWN', spec.op, { details: 'not-a-channel' });
    const streamId = this.providerId(channel.id, spec);
    if (this.epgPaused()) return [];
    let read: ReturnType<typeof readProgrammes>;
    try {
      const body = await this.call(spec, { stream_id: streamId }, o);
      const serverNow = this.deps.clock.now() + this.clockOffsetMs;
      read = readProgrammes(epgEntries(body, spec.op), streamId, serverNow);
    } catch (caught) {
      this.epgFailed(caught, o);
      throw caught;
    }
    this.epgFailures = 0;
    this.logSkipped(spec, { kind: 'live', id: streamId }, read.entries, read.skipped);
    return read.programmes;
  }

  /** The original URL, built now without any network call (03 §3.3); never kept or logged. */
  resolvePlayback(target: PlayTarget, prefs: PlaybackPrefs): Promise<PlaybackSource> {
    return new Promise((resolve) => {
      resolve(playbackSource(this.account, target, prefs));
    });
  }

  private secrets(): readonly string[] {
    return [this.account.username, this.account.password];
  }

  /** `id` when it can go into a request; otherwise UNKNOWN for the call's op, and no request. */
  private providerId(id: string, spec: CallSpec): string {
    if (!isProviderId(id)) throw fail('UNKNOWN', spec.op, { details: 'invalid-id' });
    return id;
  }

  /**
   * One item list as pages: a category (`categoryId`), with the byte guard, or the whole kind on
   * the server. Past the guard the transport rejects with CATEGORY_TOO_LARGE before anything is
   * parsed, and it passes on as is. Broken and repeated items are skipped, counted and logged
   * before the first page.
   */
  private async *pages(
    spec: CallSpec,
    kind: CatalogueKind,
    categoryId: string | undefined,
    o: SourceCallOpts | undefined,
  ): AsyncGenerator<ItemSummary[], void, undefined> {
    const body =
      categoryId === undefined
        ? await this.call(spec, {}, o)
        : await this.call(spec, { category_id: categoryId }, o, this.categoryMaxBytes);
    const entries = listEntries(body, spec.op);
    const secrets = this.secrets();
    const seen = new Set<string>();
    const items: ItemSummary[] = [];
    for (const entry of entries) {
      const item = readItem(kind, entry, categoryId, secrets, this.deps.role);
      if (item === undefined || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    // Logged before the first page: a consumer that stops early, or an abort, still leaves it.
    this.logSkipped(spec, { kind, categoryId }, entries.length, entries.length - items.length);
    for (let start = 0; start < items.length; start += XTREAM_PAGE_SIZE) {
      if (start > 0) this.throwIfAborted(spec, o);
      yield items.slice(start, start + XTREAM_PAGE_SIZE);
    }
  }

  /** An abort between pages ends the iteration as an abort of the request would (03 §3.4.3). */
  private throwIfAborted(spec: CallSpec, o: SourceCallOpts | undefined): void {
    if (o?.signal?.aborted === true) throw fail('UNKNOWN', spec.op);
  }

  private epgPaused(): boolean {
    if (this.epgPausedUntil === undefined) return false;
    if (this.deps.clock.monotonic() < this.epgPausedUntil) return true;
    this.epgPausedUntil = undefined;
    return false;
  }

  /** Counts a failed now/next call; the third in a row pauses now/next for an hour. */
  private epgFailed(caught: unknown, o: SourceCallOpts | undefined): void {
    // A row that scrolled away aborts its request; an offline device is not the endpoint failing.
    if (o?.signal?.aborted === true) return;
    const code = caught instanceof AppFailure ? caught.error.code : 'UNKNOWN';
    if (code === 'DEVICE_OFFLINE') return;
    this.epgFailures += 1;
    if (this.epgFailures < EPG_FAILURES_BEFORE_PAUSE) return;
    this.epgFailures = 0;
    this.epgPausedUntil = this.deps.clock.monotonic() + EPG_PAUSE_MS;
    this.deps.log.info('now/next paused after failures in a row', {
      op: NOW_NEXT.op,
      endpoint: NOW_NEXT.action,
      code,
      failures: EPG_FAILURES_BEFORE_PAUSE,
      pauseMs: EPG_PAUSE_MS,
    });
  }

  /**
   * Sends one call and returns its parsed JSON; every failure is an AppFailure for its op.
   * `maxBytes`: the byte guard, for a category's items only.
   */
  private async call(
    spec: CallSpec,
    params: Readonly<Record<string, string>>,
    o: SourceCallOpts | undefined,
    maxBytes?: number,
  ): Promise<unknown> {
    const { baseUrl, username, password } = this.account;
    const query = new URLSearchParams({ username, password });
    if (spec.action !== undefined) query.set('action', spec.action);
    for (const key of Object.keys(params)) query.set(key, params[key] ?? '');
    const request: HttpRequest = {
      url: `${baseUrl}/player_api.php?${query.toString()}`,
      timeoutMs: spec.timeoutMs,
      endpoint: spec.action ?? 'player_api',
      op: spec.op,
      ...(spec.retry === undefined ? {} : { retry: spec.retry }),
      ...(maxBytes === undefined ? {} : { maxBytes }),
      ...(o?.signal === undefined ? {} : { signal: o.signal }),
      ...(o?.priority === undefined ? {} : { priority: o.priority }),
    };
    const leaks = (text: string): boolean => holdsSecret(text, this.secretsForRedaction());
    let text: string;
    try {
      const response = await this.deps.http.send(request);
      const failure = statusFailure(response.status, spec.op, response.retryAfterMs);
      if (failure !== undefined) {
        // Read the error page and drop it, so a raw transport ends the exchange now.
        await response.text().catch(() => undefined);
        throw failure;
      }
      text = await response.text();
    } catch (caught) {
      throw transportFailure(caught, spec.op, leaks);
    }
    return parseBody(text, spec.op);
  }

  /**
   * US-55 AC6: a broken item is skipped and logged. `scope` is the kind and the category or item
   * asked for: IDs and counts only, never an entry's text.
   */
  private logSkipped(spec: CallSpec, scope: LogFields, entries: number, skipped: number): void {
    if (skipped === 0) return;
    this.deps.log.warn('skipped broken provider entries', {
      code: 'DATA_PARTIAL',
      op: spec.op,
      endpoint: spec.action ?? 'player_api',
      ...scope,
      entries,
      skipped,
    });
  }
}

/**
 * The provider for one Xtream account session (`xtreamFactory.create`). `deps.http` is the data
 * runtime's RequestScheduler (03 §3.3). Throws RangeError when the config or the secrets were not
 * parsed (CORE-04a).
 */
export function createXtreamProvider(session: XtreamSession, deps: SourceDeps): SourceProvider {
  return new XtreamSourceProvider(session, deps);
}
