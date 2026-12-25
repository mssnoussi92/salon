// The Data API (03 §3.3, §3.4.3; ADR-0007, ADR-0008). TL-owned contract file inside L2's folder
// (07 §7.1: "the Data API types"); changed only through a contract PR.
// DataClient is the main thread's typed facade over the data runtime: the worker, or the same code
// on the main thread for a profile with `dataRuntime: 'main'` (ADR-0008 §5), or the in-process
// transport in unit tests. Only commands and compact view items cross it, never raw provider JSON,
// and every rejection is an AppFailure (serialised by core/rpc, CORE-02).
// An aborted call rejects at once on the calling side with AppFailure(UNKNOWN, op), and the worker
// is told to abort; there is no ABORTED code. Callers check `signal.aborted` before treating a
// rejection as an error, and CORE-02 never logs or counts such a rejection.
// ui and features never import this (03 §3.1 rule 3, depcruise `ui-uses-services-only`): screen
// models reach the catalogue through `CatalogueService` in core/app, which re-exports the view
// types below (03 §3.4.4).
import type {
  AccountId,
  AccountStatus,
  CatalogueKind,
  Category,
  Favourite,
  ItemKind,
  ItemSummary,
  LibraryKey,
  LibrarySnapshot,
  MovieDetail,
  Programme,
  Progress,
  ProgressInput,
  CategoryPref,
  ItemKey,
  ItemPrefs,
  SeriesDetail,
  SourcePrefs,
  SourceSecrets,
  SourceType,
} from '../domain/index.ts';
import type {
  PlaybackPrefs,
  PlaybackSource,
  PlayTarget,
  RequestPriority,
  SearchRequest,
  SearchResults,
  SourceCapabilities,
  Unsubscribe,
} from '../ports/index.ts';

/** Stale-while-revalidate (ADR-0007 §3): cached data is returned at once and refreshed behind. */
export interface Cached<T> {
  readonly data: T;
  /** Epoch ms. */
  readonly fetchedAt: number;
  /** Older than the TTL: categories 6 h, contents 12 h, details 24 h. */
  readonly stale: boolean;
  readonly origin: 'cache' | 'network';
}

export interface LoadOpts {
  /** Passed down to the source (`SourceCallOpts`) and the scheduler. */
  readonly priority?: RequestPriority;
  /** Leaving a screen aborts its `user` and `visible` requests; background ones finish (03 §4.3). */
  readonly signal?: AbortSignal;
  readonly forceRefresh?: boolean;
  /**
   * For a look through many accounts, some of which may be dead (CORE-21b). The network is asked once
   * and has this many ms to begin to answer, else PROVIDER_UNREACHABLE; a saved answer past its TTL is
   * returned as it is, with nothing refreshed behind. Absent: the retries of 03 §6.2.
   * - It counts from when the request is sent, never in the scheduler's queue, to the headers; then the
   *   list has its usual time and the byte guard.
   * - It is this caller's own. A read that is on its way for another one is joined, and goes on without
   *   this caller when its time is up. Another one that joins this caller's has neither its limit nor
   *   its "once": should that read fail, it asks again, with the retries.
   * - 0, negative or not finite: ignored, as if absent.
   */
  readonly answerWithinMs?: number;
}

/**
 * What a revalidation event is about. A structured form of 03 §3.4.3's `key: string`, so a screen
 * model can tell whether the event concerns the list it shows.
 */
export type CacheRef =
  | { readonly store: 'categories'; readonly kind: CatalogueKind }
  | { readonly store: 'items'; readonly kind: CatalogueKind; readonly categoryId: string }
  | { readonly store: 'movie-detail'; readonly id: string }
  | { readonly store: 'series-detail'; readonly id: string };

export interface Revalidated {
  readonly ref: CacheRef;
  /** Only `true` makes a screen swap its list (keeping focus by ItemKey, 03 §3.5). */
  readonly changed: boolean;
}

/** Lives in the data runtime. One instance per open account session. Keyed by AccountId (03 §5.1). */
export interface CatalogueRepository {
  /** TTL 6 h. Categories carry their language tags. */
  categories(kind: CatalogueKind, o?: LoadOpts): Promise<Cached<Category[]>>;
  /**
   * One category's contents. TTL 12 h. Rejects with CATEGORY_TOO_LARGE past the profile's byte
   * limit and remembers the category as oversize, so the next visit downloads nothing (ADR-0004 §7).
   */
  items(kind: CatalogueKind, categoryId: string, o?: LoadOpts): Promise<Cached<ItemSummary[]>>;
  /** TTL 24 h. */
  movieDetail(id: string, o?: LoadOpts): Promise<Cached<MovieDetail>>;
  /** Refreshed when older than 6 h right before the next episode (US-36 AC2): `maxAgeMs`. */
  seriesDetail(
    id: string,
    o?: LoadOpts & { readonly maxAgeMs?: number },
  ): Promise<Cached<SeriesDetail>>;
  /**
   * 5 min; at most 2 at a time, in the `visible` lane. Keyed by `ItemSummary.id`, the stream the
   * request named (several streams can share an EPG channel, or have none). A row that scrolled
   * away aborts its request through `signal`.
   */
  nowNext(
    channels: readonly ItemSummary[],
    o?: { readonly signal?: AbortSignal },
  ): Promise<ReadonlyMap<string, readonly Programme[]>>;
  /**
   * v0.2 (US-37 AC5): the fallback search over the categories cached on this device. An empty `q`
   * prepares them and finds nothing.
   */
  searchCached?(
    request: SearchRequest,
    o?: { readonly signal?: AbortSignal },
  ): Promise<SearchResults>;
  onRevalidated(listener: (event: Revalidated) => void): Unsubscribe;
  clear(scope: 'account' | 'all'): Promise<void>;
}

export interface OpenSessionRequest {
  readonly accountId: AccountId;
  readonly libraryKey: LibraryKey;
  readonly sourceType: SourceType;
  readonly config: unknown;
  /** Kept in the data runtime's memory only, until `closeSession` or unload (ADR-0008 §4). */
  readonly secrets: SourceSecrets;
}

/** Main-thread facade over the data runtime (ADR-0008 §3). */
export interface DataClient {
  /** Resolves with the source's capabilities, so the shell can apply `FeatureModule.requires.source`. */
  openSession(session: OpenSessionRequest): Promise<SourceCapabilities>;
  /** Wipes the credentials from the data runtime's memory. */
  closeSession(accountId: AccountId): Promise<void>;
  /** Login, replace and handoff: 10 s, never retried (03 §6.2). Nothing is stored. */
  checkDraft(
    sourceType: SourceType,
    config: unknown,
    secrets: SourceSecrets,
    signal?: AbortSignal,
  ): Promise<AccountStatus>;
  /**
   * Not throttled here: `SessionService.refreshStatus` applies the 30 s rule (US-55 AC4) and the
   * classifier's bypass (`'play-refused'`, 03 §2.3, §6.3).
   */
  checkAccount(accountId: AccountId, signal?: AbortSignal): Promise<AccountStatus>;
  /** An RPC proxy; the repository itself stays in the data runtime. */
  catalogue(accountId: AccountId): CatalogueRepository;
  /** Built from the credentials without any network call (03 §3.3). Never cached. */
  resolvePlayback(
    accountId: AccountId,
    target: PlayTarget,
    prefs: PlaybackPrefs,
  ): Promise<PlaybackSource>;
}

/**
 * Main thread, `salon-library`. Everything is keyed by LibraryKey, never by user name. No sync
 * methods (ADR-0007 §5); export and import arrive with LIB-08 (v0.2) in their own contract PR.
 */
export interface LibraryRepository {
  favourites(libraryKey: LibraryKey, kind?: ItemKind): Promise<Favourite[]>;
  setFavourite(snapshot: LibrarySnapshot, on: boolean): Promise<void>;
  progress(
    libraryKey: LibraryKey,
    o?: { readonly inProgressOnly?: boolean; readonly limit?: number },
  ): Promise<Progress[]>;
  /**
   * Writes at once; the caller paces the calls (LibraryService: at most 1 write per item per 5 s,
   * flushed on pause, Back and hidden; 03 §4.6).
   */
  saveProgress(progress: ProgressInput): Promise<void>;
  /** Tombstones one record (US-40 AC4). */
  removeProgress(itemKey: ItemKey): Promise<void>;
  /** Tombstones every progress record of this library (US-53 "Clear watch progress"). */
  clearProgress(libraryKey: LibraryKey): Promise<void>;
  /** The per-item track choices (US-44 AC1, AC2). */
  itemPrefs(itemKey: ItemKey): Promise<ItemPrefs | undefined>;
  setItemPrefs(prefs: ItemPrefs): Promise<void>;
  categoryPrefs(libraryKey: LibraryKey, kind: CatalogueKind): Promise<CategoryPref[]>;
  setCategoryPref(pref: CategoryPref): Promise<void>;
  sourcePrefs(libraryKey: LibraryKey): Promise<SourcePrefs | undefined>;
  /** Includes `contentLanguages` (ADR-0019 §3). */
  setSourcePrefs(prefs: SourcePrefs): Promise<void>;
}
