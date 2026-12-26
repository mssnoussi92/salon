// Companion API types (03 §3.4.8, §4.4, §4.7; ADR-0003, ADR-0011, ADR-0012). Types only: the
// companion arrives in v0.2. In v0.1 `GET /api/v1/capabilities` answers 404, which means "no
// companion": `capabilities` stays null and every feature that requires it is hidden (CORE-12).
// Contract file (CORE-01): a change needs an ADR. The Valibot schemas for these bodies are
// core/schemas (L3), shared by the client and the server.
import type {
  CatalogueKind,
  ErrorCode,
  GenreId,
  IndexId,
  ItemSummary,
  LangTag,
  SmartKind,
  SmartWhere,
  SourceSecrets,
  SourceType,
} from '../domain/index.ts';
import type { ReadableStore } from './store.ts';

/** `GET /api/v1/capabilities` (2 s timeout; 03 §6.2). */
export interface ServerCapabilities {
  readonly apiVersion: 1;
  readonly buildId: string;
  /** Epoch ms. */
  readonly serverTime: number;
  readonly features: {
    readonly handoff: boolean;
    readonly searchIndex: boolean;
    /**
     * `index.titles` (US-64). An older companion doesn't say it, and its 404 for the route would read
     * as "no index": the schema makes an absent one false, and then nothing is asked.
     */
    readonly titles: boolean;
    /**
     * `index.titles` also answers what Salon's own categories ask (US-72): `where: null` and the
     * optional parts of {@link TitlesRequest}. Absent is false, as for `titles`.
     */
    readonly salonTitles: boolean;
    readonly relay: boolean;
    readonly sync: boolean;
    readonly catalogueCache: boolean;
    /** Staging instance only. */
    readonly qaSink: boolean;
  };
  /** This channel's origins, for the handoff QR code. */
  readonly appOrigins: { readonly lan?: string; readonly tailnet?: string };
}

/** `POST /api/v1/handoff/sessions` (TV): 6 digits, a 128-bit poll token, 10 min (ADR-0012 §1). */
export interface HandoffSession {
  readonly code: string;
  readonly pollToken: string;
  readonly expiresAt: number;
}

/** One account in a handoff (ADR-0012 §3). */
export interface HandoffAccount {
  readonly sourceType: SourceType;
  readonly nickname?: string;
  readonly config: unknown;
  readonly secrets: SourceSecrets;
}

/**
 * The accounts a phone sends to a TV (ADR-0012 §3): in server memory only, read once, never logged.
 * Version 1, with one `account`, was never sent, and nobody reads it.
 * `enc` leaves room for a sealed box later without an API change (ADR-0012 §4).
 */
export interface HandoffEnvelope {
  readonly v: 2;
  readonly enc: 'none';
  /** 1 to 40 (HANDOFF_MAX_ACCOUNTS), in the phone's order. */
  readonly accounts: readonly HandoffAccount[];
}

/** An index and its last build: the answer to `ensure` and to `status` (ADR-0011 §1). */
export interface IndexStatus {
  readonly indexId: IndexId;
  readonly state: 'building' | 'ready' | 'failed';
  /**
   * Epoch ms of the last finished build. Present: the index can be searched, whatever the `state`,
   * because a refresh, a failure and a stop all keep the last good one.
   */
  readonly builtAt?: number;
  readonly counts?: Readonly<Record<CatalogueKind, number>>;
  /**
   * Only while `building`: the list being read, in this order, then the file being written. There
   * is no percentage: a list's size is known only once it is there.
   */
  readonly step?: 'categories' | 'live' | 'movie' | 'series' | 'saving';
  /** Why the build failed. `failed` without it: a device stopped the build (`cancel`). */
  readonly error?: ErrorCode;
}

/** `POST /api/v1/index/<indexId>/search`, and the device's fallback search (ADR-0011 §2). */
export interface SearchRequest {
  readonly q: string;
  readonly kinds: readonly CatalogueKind[];
  /**
   * Computed on the device by the visibility function (ADR-0019 §2); the server stores no
   * preference. Per kind: category IDs are unique only within a kind (`categoryPrefs` is keyed by
   * kind, and Xtream's three category lists have separate ID spaces).
   */
  readonly excludeCategoryIds: Readonly<Partial<Record<CatalogueKind, readonly string[]>>>;
  readonly includeAdultItems: boolean;
  /** 50. */
  readonly limitPerKind: number;
}

/**
 * A title found. In an answer of the companion, `source.invalid` stands for the account's own host
 * in its name, title, image and `epgChannelId`: the device puts the host back.
 */
export interface SearchHit extends ItemSummary {
  /** The tags of its categories (ADR-0019 §5). */
  readonly langTags: readonly LangTag[];
  /**
   * Where the matcher puts it for this query, the smaller the better (PRD US-38 AC4). Ties go to
   * the most recently added. It puts the answers of several accounts in one order, so it compares
   * only hits of one kind, for the same query. Not a score: 0, 5 and 6 mean nothing by themselves.
   */
  readonly rank: number;
}

/** Grouped by kind, best first, at most `limitPerKind` each, under 50 KB (ADR-0011 §2). */
export interface SearchResults {
  /** `cached-only`: the device searched the categories it has cached (03 §4.4). */
  readonly scope: 'full' | 'cached-only';
  readonly groups: Readonly<Partial<Record<CatalogueKind, readonly SearchHit[]>>>;
}

/**
 * `POST /api/v1/index/<indexId>/titles`: a smart category's filter (US-64), or one of Salon's own
 * categories (US-72; ADR-0024 §6), asked of one index. One index a request, as a search: the companion
 * never learns which accounts belong together.
 *
 * What the household hides goes first (`excludeCategoryIds`, `includeAdultItems`). Of the rest, a title
 * is in when it meets `where` (and `unsaid`), **or** is in a category of `alsoIn`, **or** is one that
 * `alsoMarkedAdult` asks for. When nothing can be, the answer is an empty page, not a refusal.
 *
 * `where: null` and the optional parts are for Salon's categories, and asked only while
 * `features.salonTitles` is true. A companion that can't answer one refuses the request (400): an
 * answer without it would be another category's.
 */
export interface TitlesRequest {
  readonly kind: SmartKind;
  /** Null: no title by a filter (`{}` would be the whole catalogue). */
  readonly where: SmartWhere | null;
  /**
   * This account's categories whose names say the entry, 1,000 at most: a title in one of them is in,
   * whatever `where` and `unsaid` say of it. One that is in `excludeCategoryIds` too gives nothing.
   * The body's 64 KB hold a thousand IDs of a usual length, not a thousand of 64 characters (413).
   */
  readonly alsoIn?: readonly string[];
  /**
   * The adult entry's, beside the adult categories in `alsoIn`: the titles that the provider marks as
   * adult one by one, in whatever category. No other entry has them, so they would be nowhere. With
   * `includeAdultItems`, which leaves them out when it is false.
   */
  readonly alsoMarkedAdult?: true;
  /**
   * One condition more on `where`: only titles that nothing says a language of, neither a category nor
   * a mark of their own. So "Action, language not said" also has those of lists with unknown names, by
   * the title's own genre. Not on `alsoIn`: a title marked in a language that is off, or that `where`
   * can't ask for (`other`), would leave its list's entry and be in no other (US-72 AC4).
   */
  readonly unsaid?: true;
  /** The answer then says how many titles each genre has: the rows under a year. For a first page. */
  readonly countGenres?: boolean;
  /** Of `kind`: the hidden categories and the filter's own, as a search says them (ADR-0011 §2). */
  readonly excludeCategoryIds: readonly string[];
  readonly includeAdultItems: boolean;
  readonly offset: number;
  /** At most 100. */
  readonly limit: number;
}

/**
 * The answer, the newest added first, under 50 KB: a page may hold fewer titles than its `limit`,
 * and the next one starts after those it got. `source.invalid` stands for the account's own host, as
 * in a {@link SearchHit}.
 */
export interface TitlesPage {
  /** The language tags as a hit of the search has them: the categories' and the name's own. */
  readonly items: readonly (ItemSummary & { readonly langTags: readonly LangTag[] })[];
  /** All that this index has for the request, whatever the page. */
  readonly total: number;
  /** Epoch ms. Another one than the page before had: the index was built again in between. */
  readonly builtAt: number;
  /**
   * Only for `countGenres`: how many of the `total` titles each genre has. One with two genres counts
   * in both, and a genre without a title isn't there.
   */
  readonly genres?: Readonly<Partial<Record<GenreId, number>>>;
}

/** A page of a huge category from the index, at most 500 items (ADR-0011 §7). */
export interface CategoryItemsPage {
  readonly items: readonly ItemSummary[];
  readonly total: number;
}

/** Main thread, `core/app/companion` (L3). Small JSON calls to `/api/v1`. */
export interface CompanionClient {
  /** null = no companion (v0.1: 404) or unreachable. */
  readonly capabilities: ReadableStore<ServerCapabilities | null>;
  readonly handoff: {
    open(): Promise<HandoffSession>;
    /** One GET answered at once: 204 → null. The TV repeats it every 2 s (ADR-0012 §1). */
    poll(code: string, pollToken: string, signal: AbortSignal): Promise<HandoffEnvelope | null>;
    send(code: string, envelope: HandoffEnvelope): Promise<void>;
  };
  readonly index: {
    /**
     * Starts this account's build, joins the one that runs, or says that nothing has to be built.
     *
     * `onceADay`: nobody asked for it, a section that opened did (OD-30 item 2). The provider's server has
     * had its day when, in the last 24 h and for any account on it, a build asked for in this way has
     * started, however it ended, or any other build has given an index. Then none is started: it rejects
     * with `COMPANION_UNAVAILABLE`, `httpStatus: 409` and `retryAfterMs`, what is left of the 24 h. Only
     * in place of a start: an index that is being built, is fresh or rests answers as ever. What a
     * person asks for goes without it, and is never refused by this rule. An older companion doesn't know
     * the part, and starts the build.
     */
    ensure(source: {
      readonly type: SourceType;
      readonly config: unknown;
      readonly secrets: SourceSecrets;
      readonly onceADay?: true;
    }): Promise<IndexStatus>;
    status(indexId: IndexId): Promise<IndexStatus>;
    /**
     * Stops this index's build, whichever device asked for it: a film starts (AGENTS.md rule 4).
     * It resolves when nothing runs too, and a build that is `saving` finishes.
     */
    cancel(indexId: IndexId): Promise<void>;
    search(indexId: IndexId, request: SearchRequest, signal?: AbortSignal): Promise<SearchResults>;
    /** The titles that meet a filter, newest first (US-64). Only while `features.titles` is true. */
    titles(indexId: IndexId, request: TitlesRequest, signal?: AbortSignal): Promise<TitlesPage>;
    /** Huge categories (ADR-0011 §7): offset and limit ≤ 500. */
    items(
      indexId: IndexId,
      kind: CatalogueKind,
      categoryId: string,
      page: { readonly offset: number; readonly limit: number },
      signal?: AbortSignal,
    ): Promise<CategoryItemsPage>;
  };
}
