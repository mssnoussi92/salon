// The CatalogueRepository (CORE-07b; ADR-0007 §3, §4; ADR-0004 §5, §7; 03 §3.4.3, §4.3, §6.5):
// one per open account session, in the data runtime. It reads through the session's
// SourceProvider, whose transport is the runtime's RequestScheduler (CORE-06), and keeps what it
// read in `salon-cache` (catalogue-cache.ts).
//
// - Stale-while-revalidate: a cached entry is returned at once, marked stale past its TTL
//   (categories 6 h, contents 12 h, details 24 h), and a stale one is fetched again behind, in the
//   `background` lane, whatever the caller's signal does.
// - Content hash: a network answer whose hash equals the stored one only moves `fetchedAt`; one that
//   differs replaces the entry and emits `{ ref, changed: true }`. Nothing is emitted otherwise.
// - In-flight deduplication: one request per entry at a time, shared by every caller
//   (shared-flights.ts), aborted only when all of them left.
// - One category at a time (US-55 AC1, ADR-0004 §5): `items` reads one category, never
//   `listAllItems`, and refuses an empty ID.
// - CATEGORY_TOO_LARGE leaves an oversize marker for 6 h, with the byte limit that refused it: the
//   next visit rejects at once while the device's limit is no larger. A raised limit applies at
//   once (OD-13 item 3): the category is asked again, and the guard marks it again if it still
//   doesn't fit. A download of that category that succeeds (a forced refresh) removes the marker,
//   stored or not.
// - A refused category comes from the account's index instead, when there is one (CMP-05:
//   index-pages.ts): right after the provider's refusal, and while a marker blocks, without asking
//   the provider. If the index doesn't have it, the refusal stands, and so does the marker as it was.
// - 50 MB per sourceKey: each write walks that source's entries least recently used first and
//   evicts until the total fits (US-55 AC5). STORAGE_FULL: 25 % of the whole cache is evicted, least
//   recently used first, and the write retried once; then the entry stays in memory for the session
//   and the failure is logged (03 §6.5).
// - Content languages (ADR-0019 §1): categories are stored with their tags and the version of the
//   rules that gave them; a list tagged with other rules is tagged again when it is read. The rules
//   load the first time a list needs them, and no list waits long for them (tag-rules.ts; CORE-18c).
//   Meanwhile a stored list keeps its tags, and a new one has those of the stored list for the names
//   that are the same; the other names have none: "not sure", which shows them. When the rules come,
//   the lists handed out so are tagged, and `{ ref, changed: true }` says so.
// - What a name says for Salon's own categories (`Category.about`; US-72) goes with the tags all the
//   way: read, stored, kept and read again with them. One version stands for both (salon/version.ts).
// - Clean titles (US-29b): films and series come from the provider with theirs, and are stored with
//   `TITLE_RULES.dataVersion`. What was stored before, or by other rules, is cleaned again when it is
//   read, from the raw names and with no request, so an update shows at once.
// - The search among what is cached (CORE-16) reads through `cached`: no request, no mark of use.
// The cache is best effort: a failed read is a miss, a failed write keeps the data in memory, and
// only the provider's failures reach the caller. Nothing stored holds a credential: the provider
// hands over domain objects only (03 §3.4.2), and nothing here adds a URL. Logs carry codes, ops,
// kinds, store names, provider IDs and counts.
import {
  AppFailure,
  cleanTitle,
  fail,
  itemTitleOf,
  TITLE_RULES,
  toAppError,
  type AccountId,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type MovieDetail,
  type OperationId,
  type SeriesDetail,
} from '../domain/index.ts';
import {
  MB,
  type Clock,
  type Db,
  type DbTx,
  type Logger,
  type SourceCallOpts,
  type SourceProvider,
} from '../ports/index.ts';
import type { CacheRef, Cached, CatalogueRepository, LoadOpts, Revalidated } from './api.ts';
import {
  CACHE_INDEXES,
  CACHE_STORES,
  type OversizeRecord,
  type PayloadRecord,
  type PayloadStore,
  type UsageRecord,
} from './catalogue-cache.ts';
import { contentHash } from './content-hash.ts';
import { NO_ANSWER, type FirstAnswers } from './first-answer.ts';
import type { ListRefused } from './index-pages.ts';
import { createNowNextLoader } from './now-next.ts';
import type { CachedSearch, SearchableCache } from './search-cached.ts';
import { SharedFlights, type Flight } from './shared-flights.ts';
import type { TagRules } from './tag-rules.ts';

const HOUR = 3_600_000;

/** ADR-0007 §3. The oversize marker lasts as long as a category list (03 §5.3). */
export const CATALOGUE_TTL_MS = {
  categories: 6 * HOUR,
  items: 12 * HOUR,
  details: 24 * HOUR,
  oversize: 6 * HOUR,
} as const;

/** US-55 AC5: per sourceKey, when the profile sets no `limits.cacheBudgetBytes`. */
export const DEFAULT_CACHE_BUDGET_BYTES = 50 * MB;
/** ADR-0007 §4: the share of the cache evicted after STORAGE_FULL, before the one retry. */
export const QUOTA_EVICTION_SHARE = 0.25;
/** A read moves `lastUsedAt` at most once a minute: the LRU order needs no finer grain. */
const TOUCH_INTERVAL_MS = 60_000;
/** What stays in memory when storage refuses a write (ADR-0007 §4); the oldest goes first. */
const MEMORY_FALLBACK_BYTES = 8 * MB;

/** The provider members the repository reads; CORE-04b's provider has the first three. */
export type CatalogueSource = Pick<
  SourceProvider,
  'sourceKey' | 'listCategories' | 'listItems' | 'getMovieDetail' | 'getSeriesDetail' | 'getNowNext'
>;

export interface CatalogueRepositoryDeps {
  readonly accountId: AccountId;
  /** The session's provider; its transport is the data runtime's RequestScheduler. */
  readonly source: CatalogueSource;
  /** The same one, whose requests are never retried (`LoadOpts.answerWithinMs`). Absent: `source`. */
  readonly sourceOnce?: () => CatalogueSource;
  /** When a request has gone without an answer (`FirstAnswers.wait`). Absent: nobody can say. */
  readonly firstAnswer?: FirstAnswers['wait'];
  /** `salon-cache`, from `openCatalogueCache`. Shared by every session of the data runtime. */
  readonly db: Db;
  readonly clock: Clock;
  readonly log: Logger;
  /** The profile's `limits.cacheBudgetBytes`; default {@link DEFAULT_CACHE_BUDGET_BYTES}. */
  readonly budgetBytes?: number;
  /**
   * The byte guard the source applies: the profile's `limits.maxCategoryBytes` (ADR-0004 §7). An
   * oversize marker blocks only while it was recorded under a limit no smaller (OD-13 item 3).
   * Absent (a test, a server without a guard): no limit is known, and every fresh marker blocks.
   */
  readonly maxCategoryBytes?: number;
  /** A category past the byte guard, from the account's index (CMP-05). Absent: there is none. */
  readonly listRefused?: ListRefused;
  /** What gives the categories their language tags: the runtime's, for every session. */
  readonly tagRules: TagRules;
  /** The runtime's search: it stands back while a list or a detail is read from the cache. */
  readonly search?: Pick<CachedSearch, 'after'>;
}

/** The repository plus what closing the session needs. */
export interface SessionCatalogue extends CatalogueRepository {
  /** What the search reads. Its calls reject once the session is closed. */
  readonly cached: SearchableCache;
  /** Aborts every request (revalidations too) and drops the listeners; later calls reject UNKNOWN. */
  dispose(): void;
}

/** A network answer, measured. */
interface Fetched<T> {
  readonly data: T;
  readonly fetchedAt: number;
  readonly hash: string;
  readonly bytes: number;
  readonly rulesVersion?: number;
}

/** A cached entry as read back. */
interface Stored<T> extends Fetched<T> {
  readonly lastUsedAt: number;
}

interface Lookup<T> {
  readonly entry?: Stored<T>;
  readonly oversize?: { readonly approxBytes?: number };
}

/** Which entry: its data's store and its key. `id` is `''` for a kind's category list. */
type EntryName = Pick<UsageRecord, 'store' | 'kind' | 'id'>;

interface EntryAddress extends EntryName {
  readonly op: OperationId;
}

interface EntrySpec<T> extends EntryAddress {
  readonly ttlMs: number;
  readonly ref: CacheRef;
  readonly flights: SharedFlights<Fetched<T>>;
  /** A shallow check of what storage handed back. */
  readonly isData: (value: unknown) => value is T;
  readonly fetch: (o: SourceCallOpts, from: CatalogueSource) => Promise<T>;
  /** What the byte guard refused, from elsewhere; undefined: the refusal stands. */
  readonly fetchRefused?: (o: SourceCallOpts) => Promise<T | undefined>;
  /**
   * What rules the data was made with: categories' tags, films' and series' titles. `apply` makes
   * it again from data stored by the rules `storedBy`, or before they had a version.
   */
  readonly rules?: {
    readonly version: number;
    readonly apply: (data: T, storedBy: number | undefined) => T;
    /** When what `apply` needs isn't there from the start. */
    readonly late?: LateRules<T>;
  };
}

interface LateRules<T> {
  /** Loads them; false: not here, for now. */
  readonly ready: () => Promise<boolean>;
  /** Without them: what the stored data already has of theirs, for what is the same in `data`. */
  readonly keep: (data: T, stored: Stored<T>) => Pick<Fetched<T>, 'data' | 'rulesVersion'>;
  /** Data with this hash was handed out without them. */
  readonly missed: (hash: string) => void;
}

interface SaveOpts {
  /** The hash of what a caller was served, when the network call revalidates it. */
  readonly previousHash?: string;
  /** Write only if the stored hash is still this one (new rules must not undo a newer write). */
  readonly expect?: string;
  readonly notify: boolean;
  /** `clear()` bumps the generation: work started before it stores nothing. */
  readonly generation: number;
}

const { usage: USAGE, oversize: OVERSIZE } = CACHE_STORES;
const PAYLOAD_STORES: readonly PayloadStore[] = ['categories', 'items', 'details'];
const ENTRY_STORES = [...PAYLOAD_STORES, USAGE, OVERSIZE];

const noop = (): void => undefined;
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;
const isList = <T>(value: unknown): value is T[] => Array.isArray(value);
const isDetail = <T>(value: unknown): value is T => isObject(value) && !Array.isArray(value);
const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const field = (value: object, name: string): unknown => Reflect.get(value, name);

function isUsage(value: unknown): value is UsageRecord {
  if (!isObject(value)) return false;
  const text = (name: string): boolean => typeof field(value, name) === 'string';
  return (
    PAYLOAD_STORES.includes(field(value, 'store') as PayloadStore) &&
    text('accountId') &&
    text('kind') &&
    text('id') &&
    text('sourceKey') &&
    text('hash') &&
    isTime(field(value, 'fetchedAt')) &&
    isTime(field(value, 'bytes')) &&
    isTime(field(value, 'lastUsedAt'))
  );
}

function isOversize(value: unknown): value is OversizeRecord {
  return isObject(value) && isTime(field(value, 'seenAt'));
}

/** Older than `ms`, or from the future (the clock went back): either way, not to be trusted. */
const isOlder = (at: number, now: number, ms: number): boolean => now < at || now - at > ms;

function measure(data: unknown): { readonly hash: string; readonly bytes: number } {
  const json = JSON.stringify(data);
  return { hash: contentHash(json), bytes: json.length };
}

function asFailure(caught: unknown, op: OperationId): AppFailure {
  return caught instanceof AppFailure ? caught : new AppFailure(toAppError(caught, op));
}

/** `LoadOpts.answerWithinMs`, the one place that reads it: 0, negative or not finite is ignored. */
const answerWait = ({ answerWithinMs: ms }: LoadOpts): number | undefined =>
  ms !== undefined && Number.isFinite(ms) && ms > 0 ? ms : undefined;

function throwIfAborted(signal: AbortSignal | undefined, op: OperationId): void {
  if (signal?.aborted === true) throw fail('UNKNOWN', op);
}

const usageKeyOf = (r: Pick<UsageRecord, 'accountId' | 'store' | 'kind' | 'id'>): string[] => [
  r.accountId,
  r.store,
  r.kind,
  r.id,
];

/** Deletes an entry's data and its usage record. */
async function removeEntry(t: DbTx, r: UsageRecord): Promise<void> {
  await t.delete(r.store, [r.accountId, r.kind, r.id]);
  await t.delete(USAGE, usageKeyOf(r));
}

/**
 * A stored film or series with the title and the year today's rules give. Stored before clean titles,
 * its `title` is still the provider's own; since, it is clean, and a clean title is never cleaned
 * again: the raw name is.
 */
function titled(item: ItemSummary, storedBy: number | undefined): ItemSummary {
  const shown = storedBy === undefined ? item.title : item.name;
  return { ...item, ...itemTitleOf(item.name, item.year, shown) };
}

/** A stored detail, its item {@link titled}; a film's tags are the ones its raw name holds. */
function movieTitled(detail: MovieDetail, storedBy: number | undefined): MovieDetail {
  if (detail.summary === undefined) return detail;
  const summary = titled(detail.summary, storedBy);
  return { ...detail, summary, tags: cleanTitle(summary.name, summary.year).tags };
}

function seriesTitled(detail: SeriesDetail, storedBy: number | undefined): SeriesDetail {
  if (detail.summary === undefined) return detail;
  return { ...detail, summary: titled(detail.summary, storedBy) };
}

export function createCatalogueRepository(deps: CatalogueRepositoryDeps): SessionCatalogue {
  const { accountId, source, sourceOnce, db, clock, log, listRefused } = deps;
  const budgetBytes = deps.budgetBytes ?? DEFAULT_CACHE_BUDGET_BYTES;
  const limitBytes = deps.maxCategoryBytes;
  const { tagRules } = deps;
  const flights = {
    categories: new SharedFlights<Fetched<Category[]>>(),
    items: new SharedFlights<Fetched<ItemSummary[]>>(),
    movie: new SharedFlights<Fetched<MovieDetail>>(),
    series: new SharedFlights<Fetched<SeriesDetail>>(),
  };
  const nowNext = createNowNextLoader({ source, clock, log });
  const listeners = new Set<{ readonly listener: (event: Revalidated) => void }>();
  /** Entries storage refused, newest last. */
  const memory = new Map<string, Stored<unknown> & EntryName>();
  let memoryBytes = 0;
  /** Oversize markers seen in this session, so a marker that failed to store still counts. */
  const markers = new Map<string, OversizeRecord>();
  let generation = 0;
  let disposed = false;

  const entryKey = (spec: EntryName): string => `${spec.store}|${spec.kind}|${spec.id}`;
  const payloadKey = (spec: EntryAddress): string[] => [accountId, spec.kind, spec.id];
  const usageKey = (spec: EntryAddress): string[] =>
    usageKeyOf({ accountId, store: spec.store, kind: spec.kind, id: spec.id });

  function emit(ref: CacheRef): void {
    const event: Revalidated = { ref, changed: true };
    for (const subscription of [...listeners]) {
      // Unsubscribed by an earlier listener of this same event: not called (ports/store.ts).
      if (!listeners.has(subscription)) continue;
      try {
        subscription.listener(event);
      } catch {
        log.warn('a revalidation listener threw', { store: ref.store });
      }
    }
  }

  function remember<T>(spec: EntrySpec<T>, fetched: Fetched<T>): void {
    forget(spec);
    if (fetched.bytes > MEMORY_FALLBACK_BYTES) return;
    const { store, kind, id } = spec;
    memory.set(entryKey(spec), { ...fetched, store, kind, id, lastUsedAt: clock.now() });
    memoryBytes += fetched.bytes;
    for (const [key, entry] of memory) {
      if (memoryBytes <= MEMORY_FALLBACK_BYTES) break;
      memory.delete(key);
      memoryBytes -= entry.bytes;
    }
  }

  function forget(spec: EntryAddress): void {
    const key = entryKey(spec);
    const entry = memory.get(key);
    if (entry === undefined) return;
    memory.delete(key);
    memoryBytes -= entry.bytes;
  }

  /**
   * The marker, while it still holds (OD-13 item 3): fresh (6 h) and, when the limit is known,
   * recorded under a limit no smaller than this one. A marker without its limit (written before
   * BUG-OVERSIZE-1) can't tell which limit refused it, nor can its `approxBytes` (just past that
   * limit after a streamed count, the whole size after a Content-Length refusal), so it doesn't
   * block. A stored marker and this session's own follow the same rule; the session's own holds
   * for its 6 h, as the limit is fixed for the worker's life (the boot message).
   */
  function blockingMarker(marker: OversizeRecord | undefined): OversizeRecord | undefined {
    if (marker === undefined) return undefined;
    if (isOlder(marker.seenAt, clock.now(), CATALOGUE_TTL_MS.oversize)) return undefined;
    if (limitBytes === undefined) return marker;
    const refusedUnder = marker.limitBytes;
    return isTime(refusedUnder) && refusedUnder >= limitBytes ? marker : undefined;
  }

  function storedOf<T>(
    spec: EntrySpec<T>,
    payload: unknown,
    usage: unknown,
  ): Stored<T> | undefined {
    if (!isObject(payload) || !isUsage(usage)) return undefined;
    const data = field(payload, 'data');
    if (!spec.isData(data)) return undefined;
    const rulesVersion = field(payload, 'rulesVersion');
    const { fetchedAt, hash, bytes, lastUsedAt } = usage;
    return {
      data,
      fetchedAt,
      hash,
      bytes,
      lastUsedAt,
      ...(typeof rulesVersion === 'number' ? { rulesVersion } : {}),
    };
  }

  function logFailedRead(caught: unknown, { op, store }: EntryAddress): void {
    log.warn('catalogue cache read failed', { code: toAppError(caught, op).code, op, store });
  }

  /** The cached entry as it is, and the oversize marker. A failed read is logged and counts as a miss. */
  async function read<T>(spec: EntrySpec<T>): Promise<{
    readonly entry: Stored<T> | undefined;
    readonly marker: OversizeRecord | undefined;
  }> {
    const remembered = memory.get(entryKey(spec));
    let entry: Stored<T> | undefined =
      remembered !== undefined && spec.isData(remembered.data)
        ? { ...remembered, data: remembered.data }
        : undefined;
    let marker = markers.get(entryKey(spec));
    const withMarker = spec.store === 'items';
    if (entry === undefined || withMarker) {
      const stores = withMarker ? [spec.store, USAGE, OVERSIZE] : [spec.store, USAGE];
      try {
        const read = await db.tx(stores, 'readonly', async (t) => ({
          payload: entry === undefined ? await t.get<unknown>(spec.store, payloadKey(spec)) : null,
          usage: entry === undefined ? await t.get<unknown>(USAGE, usageKey(spec)) : null,
          marker: withMarker ? await t.get<unknown>(OVERSIZE, payloadKey(spec)) : null,
        }));
        entry = entry ?? storedOf(spec, read.payload, read.usage);
        // This session's own marker first: it is the newest, and stays if its write failed.
        if (marker === undefined && isOversize(read.marker)) marker = read.marker;
      } catch (caught) {
        logFailedRead(caught, spec);
      }
    }
    return { entry, marker };
  }

  /** The cached entry, by today's rules, and the oversize marker while it blocks. */
  async function lookup<T>(spec: EntrySpec<T>): Promise<Lookup<T>> {
    const { entry: stored, marker } = await read(spec);
    const { rules } = spec;
    let entry = stored;
    if (entry !== undefined && rules !== undefined && entry.rulesVersion !== rules.version) {
      if (rules.late === undefined || (await rules.late.ready())) {
        entry = applyRules(spec, rules, entry);
      } else rules.late.missed(entry.hash);
    }
    const blocking = blockingMarker(marker);
    if (blocking === undefined) return entry === undefined ? {} : { entry };
    const oversize =
      blocking.approxBytes === undefined ? {} : { approxBytes: blocking.approxBytes };
    return entry === undefined ? { oversize } : { entry, oversize };
  }

  /**
   * Makes an entry stored by other rules again (03 §4.3) and stores it, with its `fetchedAt`. What
   * memory keeps was made by this repository's own rules, or before they could be loaded.
   */
  function applyRules<T>(
    spec: EntrySpec<T>,
    entryRules: NonNullable<EntrySpec<T>['rules']>,
    entry: Stored<T>,
  ): Stored<T> {
    const data = entryRules.apply(entry.data, entry.rulesVersion);
    const made: Stored<T> = {
      ...entry,
      ...measure(data),
      data,
      rulesVersion: entryRules.version,
    };
    void save(spec, made, { expect: entry.hash, notify: false, generation });
    return made;
  }

  /** Moves `lastUsedAt`, at most once a minute per entry; a failure only costs LRU precision. */
  function touch(spec: EntryAddress, entry: Stored<unknown>, now: number): void {
    if (now >= entry.lastUsedAt && now - entry.lastUsedAt < TOUCH_INTERVAL_MS) return;
    db.tx([USAGE], 'readwrite', async (t) => {
      const found = await t.get<unknown>(USAGE, usageKey(spec));
      if (isUsage(found)) await t.put<UsageRecord>(USAGE, { ...found, lastUsedAt: now });
    }).then(noop, (caught: unknown) => {
      log.debug('catalogue cache touch failed', {
        code: toAppError(caught, spec.op).code,
        op: spec.op,
      });
    });
  }

  /** US-55 AC5: evicts this source's least recently used entries until the total fits. */
  async function enforceBudget(t: DbTx, kept: UsageRecord): Promise<void> {
    const found = await t.query<unknown>(USAGE, {
      index: CACHE_INDEXES.bySourceLastUsed,
      range: {
        lower: [kept.sourceKey, Number.NEGATIVE_INFINITY],
        upper: [kept.sourceKey, Number.POSITIVE_INFINITY],
      },
    });
    const records = found.filter(isUsage);
    let total = records.reduce((sum, r) => sum + r.bytes, 0);
    let evicted = 0;
    for (const r of records) {
      if (total <= budgetBytes) break;
      if (
        r.accountId === kept.accountId &&
        r.store === kept.store &&
        r.kind === kept.kind &&
        r.id === kept.id
      ) {
        continue;
      }
      await removeEntry(t, r);
      total -= r.bytes;
      evicted += 1;
    }
    if (evicted > 0)
      log.info('catalogue cache over budget', { evicted, totalBytes: total, budgetBytes });
  }

  /** ADR-0007 §4: evicts a share of the whole cache, least recently used first. */
  function evictShare(share: number, op: OperationId): Promise<void> {
    return db.tx(ENTRY_STORES, 'readwrite', async (t) => {
      const records = (await t.query<unknown>(USAGE, { index: CACHE_INDEXES.byLastUsed })).filter(
        isUsage,
      );
      const target = records.reduce((sum, r) => sum + r.bytes, 0) * share;
      let freed = 0;
      let evicted = 0;
      for (const r of records) {
        if (freed >= target) break;
        await removeEntry(t, r);
        freed += r.bytes;
        evicted += 1;
      }
      log.info('storage full: catalogue cache evicted', {
        code: 'STORAGE_FULL',
        op,
        evicted,
        freedBytes: freed,
      });
    });
  }

  /**
   * One write in one transaction. `written` is false when `o.expect` no longer holds; `oldHash` is
   * the hash it replaced.
   */
  function writeOnce<T>(
    spec: EntrySpec<T>,
    fetched: Fetched<T>,
    o: SaveOpts,
  ): Promise<{ readonly written: boolean; readonly oldHash?: string }> {
    return db.tx(ENTRY_STORES, 'readwrite', async (t) => {
      const found = await t.get<unknown>(USAGE, usageKey(spec));
      const old = isUsage(found) ? found : undefined;
      const replaced = old === undefined ? {} : { oldHash: old.hash };
      if (o.expect !== undefined && old?.hash !== o.expect) return { written: false, ...replaced };
      const now = clock.now();
      if (spec.store === 'items') await t.delete(OVERSIZE, payloadKey(spec));
      const usage: UsageRecord = {
        accountId,
        store: spec.store,
        kind: spec.kind,
        id: spec.id,
        sourceKey: source.sourceKey,
        fetchedAt: fetched.fetchedAt,
        hash: fetched.hash,
        bytes: fetched.bytes,
        lastUsedAt: now,
      };
      // 03 §4.3 "else same: touch fetchedAt". Only for a revalidation, which read the whole entry.
      if (o.previousHash !== undefined && old?.hash === fetched.hash) {
        await t.put<UsageRecord>(USAGE, usage);
        return { written: true, ...replaced };
      }
      const payload: PayloadRecord<T> = {
        accountId,
        kind: spec.kind,
        id: spec.id,
        data: fetched.data,
        ...(fetched.rulesVersion === undefined ? {} : { rulesVersion: fetched.rulesVersion }),
      };
      await t.put(spec.store, payload);
      await t.put<UsageRecord>(USAGE, usage);
      await enforceBudget(t, usage);
      return { written: true, ...replaced };
    });
  }

  /**
   * Stores an answer: once, then after the quota eviction, then in memory. Never rejects. Emits
   * when the answer differs from what the caller was served (a revalidation) or from what was
   * stored (a forced refresh).
   */
  async function save<T>(spec: EntrySpec<T>, fetched: Fetched<T>, o: SaveOpts): Promise<void> {
    if (o.generation !== generation) return;
    let oldHash: string | undefined;
    try {
      let result;
      try {
        result = await writeOnce(spec, fetched, o);
      } catch (caught) {
        if (toAppError(caught, spec.op).code !== 'STORAGE_FULL') throw caught;
        await evictShare(QUOTA_EVICTION_SHARE, spec.op);
        result = await writeOnce(spec, fetched, o);
      }
      if (!result.written) return;
      oldHash = result.oldHash;
      forget(spec);
    } catch (caught) {
      // 03 §6.5: "then carry on with that data in memory only". Logged for Diagnostics.
      remember(spec, fetched);
      log.warn('catalogue cache write failed: kept in memory', {
        code: toAppError(caught, spec.op).code,
        op: spec.op,
        store: spec.store,
        kind: spec.kind,
      });
      // The failed write took its marker deletion with it; a lone delete frees space, so try it.
      if (spec.store === 'items') await dropStoredMarker(spec);
    }
    const before = o.previousHash ?? oldHash;
    const changed = before !== undefined && before !== fetched.hash;
    if (changed && o.notify && o.generation === generation) emit(spec.ref);
  }

  async function markOversize(spec: EntryAddress, approxBytes: number | undefined): Promise<void> {
    const marker: OversizeRecord = {
      accountId,
      kind: spec.kind,
      id: spec.id,
      seenAt: clock.now(),
      ...(approxBytes === undefined ? {} : { approxBytes }),
      ...(limitBytes === undefined ? {} : { limitBytes }),
    };
    markers.set(entryKey(spec), marker);
    try {
      await db.put<OversizeRecord>(OVERSIZE, marker);
    } catch (caught) {
      log.warn('oversize marker not stored', {
        code: toAppError(caught, spec.op).code,
        op: spec.op,
      });
    }
  }

  /** A category that downloaded but couldn't be stored: its stored marker must not outlive it. */
  async function dropStoredMarker(spec: EntryAddress): Promise<void> {
    try {
      await db.delete(OVERSIZE, payloadKey(spec));
    } catch (caught) {
      log.debug('oversize marker not removed', {
        code: toAppError(caught, spec.op).code,
        op: spec.op,
      });
    }
  }

  /** `marked`: what the oversize marker says. The provider isn't asked then. */
  async function fetchEntry<T>(
    spec: EntrySpec<T>,
    o: SourceCallOpts,
    from: CatalogueSource,
    marked: AppFailure | undefined,
  ): Promise<Fetched<T>> {
    let data: T;
    try {
      if (marked !== undefined) throw marked;
      data = await spec.fetch(o, from);
    } catch (caught) {
      const failure = asFailure(caught, spec.op);
      const isTooLarge = failure.error.code === 'CATEGORY_TOO_LARGE';
      const refused = isTooLarge ? await spec.fetchRefused?.(o) : undefined;
      if (refused === undefined) throw failure;
      data = refused;
    }
    const { rules } = spec;
    // `fetch` has applied the rules that are always there.
    let made: Pick<Fetched<T>, 'data' | 'rulesVersion'> = rules === undefined
      ? { data }
      : { data, rulesVersion: rules.version };
    let isMissed = false;
    if (rules?.late !== undefined) {
      if (await rules.late.ready()) made = { ...made, data: rules.apply(data, undefined) };
      else {
        const { entry } = await read(spec);
        made = entry === undefined ? { data } : rules.late.keep(data, entry);
        isMissed = made.rulesVersion !== rules.version;
      }
    }
    const measured = measure(made.data);
    if (isMissed) rules?.late?.missed(measured.hash);
    return { ...measured, ...made, fetchedAt: clock.now() };
  }

  function startFlight<T>(
    spec: EntrySpec<T>,
    signal: AbortSignal,
    o: LoadOpts,
    previousHash: string | undefined,
    marked?: AppFailure,
  ): Flight<Fetched<T>> {
    const startedIn = generation;
    const call = { signal, ...(o.priority === undefined ? {} : { priority: o.priority }) };
    const isOnce = answerWait(o) !== undefined;
    const from = isOnce ? (sourceOnce?.() ?? source) : source;
    const data = fetchEntry(spec, call, from, marked);
    const done = data.then(
      (fetched) => {
        // The category fits now. This session's marker goes at once, whatever the write does:
        // `lookup` reads it first, so it would outlive the entry once that left storage.
        markers.delete(entryKey(spec));
        return save(spec, fetched, {
          ...(previousHash === undefined ? {} : { previousHash }),
          notify: true,
          generation: startedIn,
        }).then(tagLate);
      },
      async (caught: unknown) => {
        const { code, approxBytes } = toAppError(caught, spec.op);
        // The provider refused, even if the caller left while the index was asked. A marker that was
        // there stays as it is: its 6 h count from the last time the provider was asked.
        if (code !== 'CATEGORY_TOO_LARGE' || marked !== undefined) return;
        if (disposed || startedIn !== generation) return;
        await markOversize(spec, approxBytes);
      },
    );
    return { data, done, isOnce };
  }

  /** Joins the read for a caller that waits so long for its answer to begin, and then leaves alone. */
  async function joinWithin<T>(
    ms: number,
    spec: EntrySpec<T>,
    start: (signal: AbortSignal) => Flight<Fetched<T>>,
    signal: AbortSignal | undefined,
  ): Promise<Fetched<T>> {
    const key = entryKey(spec);
    const mine = new AbortController();
    const leave = (): void => mine.abort();
    signal?.addEventListener('abort', leave, { once: true });
    const fetched = spec.flights.join(key, start, { signal: mine.signal, op: spec.op });
    const flight = spec.flights.at(key);
    let isLate = false;
    const stop =
      flight === undefined
        ? noop
        : (deps.firstAnswer?.(flight.signal, ms, () => {
            isLate = true;
            leave();
          }) ?? noop);
    try {
      return await fetched;
    } catch (caught) {
      throw isLate ? fail('PROVIDER_UNREACHABLE', spec.op, { details: NO_ANSWER }) : caught;
    } finally {
      stop();
      signal?.removeEventListener('abort', leave);
    }
  }

  async function fromNetwork<T>(
    spec: EntrySpec<T>,
    o: LoadOpts,
    previousHash: string | undefined,
    marked?: AppFailure,
  ): Promise<Cached<T>> {
    const { signal } = o;
    const caller = signal === undefined ? { op: spec.op } : { signal, op: spec.op };
    const key = entryKey(spec);
    const start = (within: AbortSignal): Flight<Fetched<T>> =>
      startFlight(spec, within, o, previousHash, marked);
    const wait = answerWait(o);
    const isOthers = wait === undefined && spec.flights.at(key)?.isOnce === true;
    let fetched: Fetched<T>;
    try {
      fetched = await (wait === undefined
        ? spec.flights.join(key, start, caller)
        : joinWithin(wait, spec, start, signal));
    } catch (caught) {
      const { code } = toAppError(caught, spec.op);
      if (!isOthers || disposed || signal?.aborted === true || code === 'CATEGORY_TOO_LARGE') {
        throw caught;
      }
      // The read of a look was asked once: this caller asks for itself, with the retries.
      fetched = await spec.flights.join(`again|${key}`, start, caller);
    }
    return { data: fetched.data, fetchedAt: fetched.fetchedAt, stale: false, origin: 'network' };
  }

  /** Behind the caller, in the background lane; it finishes even if every screen leaves. */
  function revalidate<T>(spec: EntrySpec<T>, previousHash: string): void {
    const key = entryKey(spec);
    if (spec.flights.pin(key)) return;
    spec.flights
      .join(key, (signal) => startFlight(spec, signal, { priority: 'background' }, previousHash), {
        op: spec.op,
      })
      .then(noop, (caught: unknown) => {
        // 03 §4.3: the stale entry stays. The next stale read tries again.
        if (disposed) return;
        log.info('catalogue revalidation failed', {
          code: toAppError(caught, spec.op).code,
          op: spec.op,
          store: spec.store,
          kind: spec.kind,
          id: spec.id,
        });
      });
  }

  async function load<T>(
    spec: EntrySpec<T>,
    o: LoadOpts & { readonly maxAgeMs?: number },
  ): Promise<Cached<T>> {
    if (disposed) throw fail('UNKNOWN', spec.op);
    throwIfAborted(o.signal, spec.op);
    if (o.forceRefresh !== true) {
      const reading = lookup(spec);
      deps.search?.after(reading);
      const { entry, oversize } = await reading;
      throwIfAborted(o.signal, spec.op);
      if (entry !== undefined) {
        const now = clock.now();
        if (o.maxAgeMs !== undefined && isOlder(entry.fetchedAt, now, o.maxAgeMs)) {
          return refreshFirst(spec, o, entry);
        }
        const stale = isOlder(entry.fetchedAt, now, spec.ttlMs);
        if (stale && oversize === undefined && answerWait(o) === undefined) {
          revalidate(spec, entry.hash);
        }
        touch(spec, entry, now);
        return { data: entry.data, fetchedAt: entry.fetchedAt, stale, origin: 'cache' };
      }
      if (oversize !== undefined) {
        return fromNetwork(spec, o, undefined, fail('CATEGORY_TOO_LARGE', spec.op, oversize));
      }
    }
    return fromNetwork(spec, o, undefined);
  }

  /** US-36 AC2: too old for the caller, so refreshed first; the saved copy if that fails. */
  async function refreshFirst<T>(
    spec: EntrySpec<T>,
    o: LoadOpts,
    entry: Stored<T>,
  ): Promise<Cached<T>> {
    try {
      return await fromNetwork(spec, o, entry.hash);
    } catch (caught) {
      if (o.signal?.aborted === true || disposed) throw caught;
      log.info('catalogue refresh failed: the saved copy is used', {
        code: toAppError(caught, spec.op).code,
        op: spec.op,
        store: spec.store,
        id: spec.id,
      });
      return { data: entry.data, fetchedAt: entry.fetchedAt, stale: true, origin: 'cache' };
    }
  }

  /** IDs cross the worker boundary: an empty one would ask Xtream for a whole kind (ADR-0004 §5). */
  function checkId(id: unknown, op: OperationId): void {
    if (typeof id !== 'string' || id === '') throw fail('UNKNOWN', op, { details: 'invalid-id' });
  }

  /** The category lists handed out without today's tags: the hash of the last one, by kind. */
  const untagged = new Map<CatalogueKind, string>();
  let stopTagRules = noop;

  /** Tags them, as soon as the rules and the stored list are both here, and says so if it changes them. */
  function tagLate(): void {
    if (disposed || tagRules.current() === undefined) return;
    for (const [kind, handedOut] of [...untagged]) {
      const spec = categoriesSpec(kind);
      lookup(spec).then(({ entry }) => {
        // Not stored yet: the end of its save comes here again.
        if (disposed || entry === undefined || untagged.get(kind) !== handedOut) return;
        untagged.delete(kind);
        if (entry.hash !== handedOut) emit(spec.ref);
      }, noop);
    }
  }

  function handedOutUntagged(kind: CatalogueKind, hash: string): void {
    const isFirst = untagged.size === 0;
    untagged.set(kind, hash);
    if (isFirst) stopTagRules = tagRules.onLoaded(tagLate);
  }

  const tagsKept: LateRules<Category[]>['keep'] = (categories, stored) => {
    const read = new Map(
      stored.data.map(({ name, langTags, about }) => [
        name,
        about === undefined ? { langTags } : { langTags, about },
      ]),
    );
    const isSame = categories.every(({ name }) => read.has(name));
    return {
      data: categories.map((category) => ({ ...category, ...read.get(category.name) })),
      ...(isSame && stored.rulesVersion !== undefined ? { rulesVersion: stored.rulesVersion } : {}),
    };
  };

  const categoriesSpec = (kind: CatalogueKind): EntrySpec<Category[]> => ({
    store: 'categories',
    kind,
    id: '',
    op: 'load-categories',
    ttlMs: CATALOGUE_TTL_MS.categories,
    ref: { store: 'categories', kind },
    flights: flights.categories,
    isData: isList,
    fetch: (call, from) => {
      // Beside the request, not after it.
      void tagRules.ready();
      return from.listCategories(kind, call);
    },
    rules: {
      version: tagRules.version,
      apply: (categories) => tagRules.current()?.(categories) ?? categories,
      late: {
        ready: () => tagRules.ready(),
        keep: tagsKept,
        missed: (hash) => {
          handedOutUntagged(kind, hash);
        },
      },
    },
  });

  const itemsSpec = (kind: CatalogueKind, categoryId: string): EntrySpec<ItemSummary[]> => ({
    store: 'items',
    kind,
    id: categoryId,
    op: 'load-category',
    ttlMs: CATALOGUE_TTL_MS.items,
    ref: { store: 'items', kind, categoryId },
    flights: flights.items,
    isData: isList,
    async fetch(call, from) {
      const items: ItemSummary[] = [];
      for await (const page of from.listItems(kind, categoryId, call)) {
        for (const item of page) items.push(item);
      }
      return items;
    },
    ...(listRefused === undefined
      ? {}
      : { fetchRefused: (call: SourceCallOpts) => listRefused(kind, categoryId, call) }),
    // A channel's title is its name.
    ...(kind === 'live'
      ? {}
      : {
          rules: {
            version: TITLE_RULES.dataVersion,
            apply: (items, storedBy) => items.map((item) => titled(item, storedBy)),
          },
        }),
  });

  function throwIfClosed(op: OperationId): void {
    if (disposed) throw fail('UNKNOWN', op);
  }

  const cached: SearchableCache = {
    async lists() {
      throwIfClosed('search');
      // Every key that starts with these two: an array sorts after any text.
      const range = { lower: [accountId, 'items'], upper: [accountId, 'items', []] };
      const stored = (await db.query<unknown>(USAGE, { range })).filter(isUsage);
      const kept = [...memory.values()].filter(({ store }) => store === 'items');
      return [...kept, ...stored.filter((record) => !memory.has(entryKey(record)))].map(
        ({ kind, id, hash, lastUsedAt }) => ({ kind, id, hash, lastUsedAt }),
      );
    },

    async items(kind, categoryId) {
      const spec = itemsSpec(kind, categoryId);
      let stored: unknown = memory.get(entryKey(spec));
      try {
        stored = stored ?? (await db.get<unknown>(spec.store, payloadKey(spec)));
      } catch (caught) {
        logFailedRead(caught, spec);
      }
      throwIfClosed('search');
      const items = isObject(stored) ? field(stored, 'data') : undefined;
      if (!isObject(stored) || !spec.isData(items)) return undefined;
      const storedBy = field(stored, 'rulesVersion') as number | undefined;
      const titles = spec.rules;
      return titles === undefined || titles.version === storedBy
        ? { items }
        : { items, titled: (some) => titles.apply(some, storedBy) };
    },

    async categories(kind) {
      const { entry } = await lookup(categoriesSpec(kind));
      throwIfClosed('search');
      return entry?.data ?? [];
    },
  };

  return {
    cached,

    categories(kind, o = {}) {
      return load(categoriesSpec(kind), o);
    },

    async items(kind, categoryId, o = {}) {
      checkId(categoryId, 'load-category');
      return load(itemsSpec(kind, categoryId), o);
    },

    async movieDetail(id, o = {}) {
      checkId(id, 'load-detail');
      return load<MovieDetail>(
        {
          store: 'details',
          kind: 'movie',
          id,
          op: 'load-detail',
          ttlMs: CATALOGUE_TTL_MS.details,
          ref: { store: 'movie-detail', id },
          flights: flights.movie,
          isData: isDetail,
          fetch: (call, from) =>
            from.getMovieDetail?.(id, call) ??
            Promise.reject(fail('UNKNOWN', 'load-detail', { details: 'not-supported' })),
          rules: { version: TITLE_RULES.dataVersion, apply: movieTitled },
        },
        o,
      );
    },

    async seriesDetail(id, o = {}) {
      checkId(id, 'load-detail');
      return load<SeriesDetail>(
        {
          store: 'details',
          kind: 'series',
          id,
          op: 'load-detail',
          ttlMs: CATALOGUE_TTL_MS.details,
          ref: { store: 'series-detail', id },
          flights: flights.series,
          isData: isDetail,
          fetch: (call, from) =>
            from.getSeriesDetail?.(id, call) ??
            Promise.reject(fail('UNKNOWN', 'load-detail', { details: 'not-supported' })),
          rules: { version: TITLE_RULES.dataVersion, apply: seriesTitled },
        },
        o,
      );
    },

    nowNext(channels, o) {
      if (disposed) return Promise.reject(fail('UNKNOWN', 'load-epg'));
      return nowNext.load(channels, o?.signal);
    },

    onRevalidated(listener) {
      if (disposed) return noop;
      const subscription = { listener };
      listeners.add(subscription);
      return () => {
        listeners.delete(subscription);
      };
    },

    async clear(scope) {
      if (disposed) throw fail('UNKNOWN', 'clear-cache');
      generation += 1;
      memory.clear();
      memoryBytes = 0;
      markers.clear();
      untagged.clear();
      stopTagRules();
      nowNext.clear();
      try {
        await db.tx(ENTRY_STORES, 'readwrite', async (t) => {
          if (scope === 'all') {
            for (const store of ENTRY_STORES) await t.clear(store);
            return;
          }
          const mine = { index: CACHE_INDEXES.byAccount, range: { only: accountId } };
          for (const r of (await t.query<unknown>(USAGE, mine)).filter(isUsage)) {
            await removeEntry(t, r);
          }
          for (const m of await t.query<OversizeRecord>(OVERSIZE, mine)) {
            await t.delete(OVERSIZE, [m.accountId, m.kind, m.id]);
          }
        });
      } catch (caught) {
        throw new AppFailure({ ...toAppError(caught, 'clear-cache'), op: 'clear-cache' });
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopTagRules();
      for (const shared of Object.values(flights)) shared.abortAll();
      nowNext.dispose();
      listeners.clear();
      memory.clear();
      memoryBytes = 0;
    },
  };
}
