// Pluggable sources (03 §3.4.2; ADR-0004). Contract file (CORE-01): a change needs an ADR.
// Implemented in core/sources (L2: `xtream/` from CORE-04a). `PlaybackSource` is the type name the
// lint rule `salon/no-raw-stream-url-log` matches (FND-05): keep it.
import type {
  AccountStatus,
  CatalogueKind,
  Category,
  Codecs,
  FieldError,
  ItemSummary,
  MovieDetail,
  Programme,
  Result,
  SeriesDetail,
  SourceKey,
  SourceSecrets,
  SourceType,
} from '../domain/index.ts';
import type { Clock } from './clock.ts';
import type { HttpTransport, RequestPriority } from './http.ts';
import type { Logger } from './logger.ts';

/** Declared, not discovered by trial and error (ADR-0004 §2). Features hide what isn't met. */
export interface SourceCapabilities {
  readonly kinds: readonly CatalogueKind[];
  /** `get_vod_info`. */
  readonly movieDetail: boolean;
  /** `get_series_info`. */
  readonly seriesDetail: boolean;
  /**
   * Xtream: `yes`, so `EPG-01` is in (OD-08 default; revisit after the owner's device test).
   * `get_short_epg` worked on 2 of 5 panels with base64 titles and answered empty on the others
   * (G0-6): an empty answer is not an error, the channel just shows no programme. `probe` (a
   * source that can only tell by asking) stays in the list (ADR-0004); no v0.1 source declares it.
   */
  readonly nowNext: 'yes' | 'no' | 'probe';
  readonly fullEpg: 'none' | 'xmltv';
  readonly catchup: boolean;
  /** `user_info`. */
  readonly accountStatus: boolean;
  readonly liveFormats: readonly ('m3u8' | 'ts')[];
  /** Stalker needs headers a browser can't set. */
  readonly transport: 'browser' | 'native-or-proxy';
  /** The companion can build a search index for it (v0.2). */
  readonly serverIndexable: boolean;
  readonly maxConnections?: number;
}

export interface SourceDeps {
  /** Already wrapped by the RequestScheduler. */
  readonly http: HttpTransport;
  readonly clock: Clock;
  readonly log: Logger;
  /** `listAllItems()` throws when `role === 'device'` (ADR-0004 §5). */
  readonly role: 'device' | 'server';
  /** Devices: the profile's `limits.maxCategoryBytes` (ADR-0004 §7). */
  readonly maxCategoryBytes?: number;
}

/** What smart paste found (ONB-03, US-03): shown for confirmation, nothing guessed. */
export interface PasteResult<Config> {
  readonly config?: Partial<Config>;
  readonly secrets?: SourceSecrets;
}

export interface SourceFactory<Config> {
  readonly type: SourceType;
  /** Form, import and handoff input (ONB-02). */
  parseConfig(input: unknown): Result<Config, readonly FieldError[]>;
  /** Smart paste; null when the text isn't recognised. */
  parsePaste?(text: string): PasteResult<Config> | null;
  /** Never contains credentials (built with `sourceKeyOf`). */
  sourceKey(config: Config): SourceKey;
  create(
    session: { readonly config: Config; readonly secrets: SourceSecrets },
    deps: SourceDeps,
  ): SourceProvider;
}

/** What to play (ADR-0005). */
export interface PlayTarget {
  readonly kind: 'live' | 'movie' | 'episode';
  readonly id: string;
  readonly container?: string;
}

export interface PlaybackPrefs {
  readonly liveFormat: 'm3u8' | 'ts';
}

/**
 * The ORIGINAL provider URL and how to play it. `url` holds the account's credentials in its path:
 * it lives only in the PlaybackController's memory for the current attempt, and is never written
 * to storage, logs, the perf log, the URL hash or history state (03 §4.5; AGENTS.md rule 12).
 */
export interface PlaybackSource {
  /** The engine follows the provider's 302 to a per-request token. Never cached. */
  readonly url: string;
  readonly mode: 'live' | 'vod';
  /** 'm3u8' | 'ts' | 'mp4' | 'mkv' | 'avi' | ... */
  readonly container: string;
  /** From the detail, when the provider fills it (U7). */
  readonly codecs?: Codecs;
  /** Honoured only by native and relay routes. */
  readonly headers?: Readonly<Record<string, string>>;
}

/**
 * What every network call of a SourceProvider takes (03 §3.4.2, §4.3, §6.2). The adapter copies
 * both into every HttpRequest it sends for the call, so a screen's lane and its abort reach the
 * scheduler (CORE-05 tests it).
 */
export interface SourceCallOpts {
  readonly signal?: AbortSignal;
  /** Absent: the lane of the call's 03 §6.2 row. */
  readonly priority?: RequestPriority;
}

/**
 * One account session of one source. Every method throws an AppFailure, never a raw error.
 * The adapter owns every quirk (ADR-0004 §3): above it, data is clean and typed.
 */
export interface SourceProvider {
  readonly type: SourceType;
  readonly sourceKey: SourceKey;
  capabilities(): SourceCapabilities;
  /** Never retried (03 §6.2). */
  checkAccount(o?: SourceCallOpts): Promise<AccountStatus>;
  listCategories(kind: CatalogueKind, o?: SourceCallOpts): Promise<Category[]>;
  /**
   * One category, in pages, so paged sources (Stalker) and streamed parsing fit the same shape.
   * On a device it raises `CATEGORY_TOO_LARGE` past `deps.maxCategoryBytes`, before parsing.
   */
  listItems(
    kind: CatalogueKind,
    categoryId: string,
    o?: SourceCallOpts,
  ): AsyncIterable<ItemSummary[]>;
  /**
   * SERVER ONLY (v0.2 index builds). Throws when `role === 'device'`; the lint rule
   * `salon/no-list-all-items-on-device` keeps calls out of client code (ADR-0004 §5).
   */
  listAllItems?(kind: CatalogueKind, o?: SourceCallOpts): AsyncIterable<ItemSummary[]>;
  /** Fills `summary` from the same response (`movie_data`, `info`). */
  getMovieDetail?(id: string, o?: SourceCallOpts): Promise<MovieDetail>;
  /** Fills `summary` from the same response (`info`). */
  getSeriesDetail?(id: string, o?: SourceCallOpts): Promise<SeriesDetail>;
  getNowNext?(channel: ItemSummary, o?: SourceCallOpts): Promise<Programme[]>;
  /** Builds the ORIGINAL url without any network call. Called again on every play, retry and long pause. */
  resolvePlayback(target: PlayTarget, prefs: PlaybackPrefs): Promise<PlaybackSource>;
  /** Strings the redactor must mask (user name, password, MAC, token). */
  secretsForRedaction(): readonly string[];
}
