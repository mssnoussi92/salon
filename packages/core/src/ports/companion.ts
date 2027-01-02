// Companion API types (03 §3.4.8, §4.4, §4.7; ADR-0003, ADR-0011, ADR-0012). Types only: the
// companion arrives in v0.2. In v0.1 `GET /api/v1/capabilities` answers 404, which means "no
// companion": `capabilities` stays null and every feature that requires it is hidden (CORE-12).
// Contract file (CORE-01): a change needs an ADR. The Valibot schemas for these bodies are
// core/schemas (L3), shared by the client and the server.
import type {
  ArabRegion,
  CatalogueKind,
  ErrorCode,
  GenreId,
  IndexId,
  ItemSummary,
  LangTag,
  PersonId,
  SmartKind,
  SmartLanguage,
  SmartWhere,
  SourceSecrets,
  SourceType,
  TitleOrigin,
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
    /**
     * Films and series by where they were made (US-74): `index.shelves`, and what a {@link TitlesRequest}
     * has for that rail, which are `origins`, `regions` and `undated` in its `where`, and `order`. Absent
     * is false, as for `titles`.
     */
    readonly titleOrigins: boolean;
    /**
     * The actors (US-75; ADR-0024 §9.2): `people`, and what a {@link TitlesRequest} has for an actor's
     * page, which are `person` in its `where` and `order: 'year'`. False without the film database's key,
     * and nothing more: while that one refuses the key this stays true, and each question is a 503. So it
     * can be read once a start. Absent is false, as for `titles`.
     */
    readonly people: boolean;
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
   * It is about the copy's language. Where the film was made is another question: `origins: ['unsaid']`.
   */
  readonly unsaid?: true;
  /** The answer then says how many titles each genre has: the rows under a year. For a first page. */
  readonly countGenres?: boolean;
  /**
   * The best first, for the Top 500 (US-74; ADR-0024 §1.3), instead of the newest. Only the titles that
   * have a score are in such an answer and in its `total`, whatever part of the request lets them in. Those
   * with the same score stand in one order, the same on each page while the file is the same (`filledAt`).
   * There is no end at 500: an index has a film once for each copy of it, and only the device knows which
   * copies are one card, so it stops reading at its 500th card. Only while `features.titleOrigins` is true.
   *
   * `year`, for an actor's page (US-75): the newest first by the year of release, and those of one year in
   * one order, as above. **Those without a year are last, and are there:** `top` leaves out what it can't
   * place, and this doesn't. Only while `features.people` is true.
   */
  readonly order?: 'top' | 'year';
  /** Of `kind`: the hidden categories and the filter's own, as a search says them (ADR-0011 §2). */
  readonly excludeCategoryIds: readonly string[];
  readonly includeAdultItems: boolean;
  readonly offset: number;
  /** At most 100. */
  readonly limit: number;
}

/**
 * The answer, the newest added first, or the best (`order`), under 50 KB: a page may hold fewer titles
 * than its `limit`, and the next one starts after those it got. `source.invalid` stands for the
 * account's own host, as in a {@link SearchHit}.
 */
export interface TitlesPage {
  /** The language tags as a hit of the search has them: the categories' and the name's own. */
  readonly items: readonly (ItemSummary & { readonly langTags: readonly LangTag[] })[];
  /** All that this index has for the request, whatever the page. */
  readonly total: number;
  /** Epoch ms. Another one than the page before had: the index was built again in between. */
  readonly builtAt: number;
  /**
   * Epoch ms: when facts of the film database were last put in this index; absent: it has none. **With
   * `builtAt`, which writing of the index this is:** the film database goes over a finished one without a
   * build, and titles then go from one entry to another and change places in `top`.
   *
   * When one of the two isn't what the page before had, the pages are of two writings, and a title may be
   * missed or there twice. The device then asks this index again from `offset` 0, as far as it had come:
   * the cards that are drawn stay where they are, a title it has already is passed over by its ID, and the
   * others go to the end. The next opening has the new order. A companion of before CMP-08 never says it.
   */
  readonly filledAt?: number;
  /**
   * Only for `countGenres`: how many of the `total` titles each genre has. One with two genres counts
   * in both, and a genre without a title isn't there.
   */
  readonly genres?: Readonly<Partial<Record<GenreId, number>>>;
  /**
   * Only for an `order`: one whole number for each of `items`, never a larger one after a smaller one.
   * It puts the pages of several indexes in one order and is for nothing else: no screen shows it, and a
   * device keeps it in memory alone (ADR-0024 §9). For `year` it is the year, and 0 without one.
   */
  readonly scores?: readonly number[];
  /**
   * Only for `where.person`, and then the answer is empty: the film database hasn't been through this
   * index, so **nobody can tell** whether it has a title with them. An empty answer without it is "none",
   * also when the film database doesn't have that person any more.
   */
  readonly isSorted?: false;
}

/**
 * `POST /api/v1/index/<indexId>/shelves` (US-74; ADR-0024 §6.1): all that the rail of films, or the one
 * of series, needs to know of one index, in one answer. One index a request, as for the titles, so the
 * companion never learns which accounts belong together.
 */
export interface ShelvesRequest {
  readonly kind: SmartKind;
  /** The filters that are on, for the whole rail; `{}`: none. */
  readonly where: Pick<SmartWhere, 'ratingMin' | 'languages' | 'genres'>;
  /** Of `kind`, and with the meaning that both have in a {@link TitlesRequest}. */
  readonly excludeCategoryIds: readonly string[];
  readonly includeAdultItems: boolean;
  /** The answer then has `markedAdult`. For a household that shows adult titles. */
  readonly countMarkedAdult?: true;
}

/**
 * A group, or a region inside Arabic. Each number is the `total` of the {@link TitlesRequest} that opens
 * that entry: the same request, its `where` with this `origin`, this `region` and the year. What would be
 * 0 isn't there.
 */
export interface Shelf {
  readonly origin: TitleOrigin;
  /** With `ar` alone. The shelf without it has all that is Arabic, of these regions too. */
  readonly region?: ArabRegion;
  /** By the year, four digits. The decades are the device's to make. */
  readonly years: Readonly<Record<string, number>>;
  /** Those whose year nobody knows. */
  readonly undated?: number;
  /** Those with a score, of whatever year: one is enough for the Top 500 to be there. */
  readonly scored?: number;
}

/**
 * The answer, under 50 KB. Every title that the request lets through is on a shelf: on two when it is of
 * two groups, and on `unsaid` when nobody says where it was made. **So is every title of an index that the
 * film database hasn't been through:** the names of its lists say the group, as they do for a title that
 * the database doesn't know. So the answers of several indexes make one rail whatever state each is in.
 * A count says "there are some": a film that two accounts have is in both, so they aren't added up.
 */
export interface Shelves {
  /** False: by the names of its lists alone, until the film database has been through. */
  readonly isSorted: boolean;
  /** As {@link TitlesPage}. */
  readonly builtAt: number;
  /**
   * As {@link TitlesPage}: when one of the two isn't what the device kept with a rail, that rail is an old
   * one. A page of titles that has another one says the same. The new rail is for the next opening.
   */
  readonly filledAt?: number;
  /** One without a title isn't there. In no order that means anything. */
  readonly shelves: readonly Shelf[];
  /**
   * How many titles have each language tag, as their cards show it: for the entries "Subtitled" and
   * "Dubbed into Arabic", and the numbers beside the filters "available in". Each is the `total` of the
   * {@link TitlesRequest} with this `where`, but `languages: [that one]` **in place of** its own: so a
   * filter by language takes nothing from these numbers, and the other filters do. 0 isn't there.
   */
  readonly languages: Readonly<Partial<Record<SmartLanguage, number>>>;
  /**
   * Only for `countMarkedAdult`: how many titles the provider marks as adult one by one, in categories
   * that aren't excluded and whatever the filters are, as `alsoMarkedAdult` asks for them. They are on
   * a shelf only with `includeAdultItems`.
   */
  readonly markedAdult?: number;
}

/** `POST /api/v1/index/<indexId>/cast` (US-75; ADR-0024 §9.2): who plays in one title of one index. */
export interface CastRequest {
  readonly kind: SmartKind;
  /** The title's own ID, as {@link ItemSummary} has it. */
  readonly itemId: string;
}

/** One person of a title. Two people of one name have two IDs. */
export interface CastMember {
  readonly person: PersonId;
  /** In the writing that the film database gives, whatever the app's language. */
  readonly name: string;
  /**
   * Whom they play, as the film database writes it: "Self", "(voice)" and "(uncredited)" are in it, and
   * what a screen says for those is its own. In a series, the role of the most episodes.
   */
  readonly role?: string;
  /** False: `people.photo` would be a 404, so nothing is asked. */
  readonly hasPhoto: boolean;
}

/** Twenty people at most, in the order of the credits. */
export interface Cast {
  /** Empty: the film database doesn't know this title or has nobody, or `isSorted` is there. */
  readonly people: readonly CastMember[];
  /** As {@link TitlesPage}: nobody can tell yet which film this is. Another time may. */
  readonly isSorted?: false;
}

/** `GET /api/v1/people/<person>`: whoever opens an actor's page from its address has nothing else. */
export interface Person {
  readonly name: string;
  readonly hasPhoto: boolean;
}

/** `row`: 185 wide, for a small arch. `window`: 632 high, for an actor's page. */
export type PhotoSize = 'row' | 'window';

/**
 * `GET /api/v1/people/<person>/photo?size=<size>`, `no-store`. Text, because that is all that a client
 * reads ({@link HttpResponse}): a screen shows it as `data:<type>;base64,<data>`.
 */
export interface PersonPhoto {
  readonly type: 'image/jpeg';
  /** Base64. */
  readonly data: string;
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
    /**
     * What a rail of films or series needs to know of this index (US-74). Only while
     * `features.titleOrigins` is true. An index that can't answer a filter rejects as `titles` does.
     */
    shelves(indexId: IndexId, request: ShelvesRequest, signal?: AbortSignal): Promise<Shelves>;
    /** Huge categories (ADR-0011 §7): offset and limit ≤ 500. */
    items(
      indexId: IndexId,
      kind: CatalogueKind,
      categoryId: string,
      page: { readonly offset: number; readonly limit: number },
      signal?: AbortSignal,
    ): Promise<CategoryItemsPage>;
  };
  /**
   * The actors (US-75; ADR-0024 §9.2). Only while `features.people` is true. The home server asks the
   * film database at that moment, so an answer may take its 10 s. What a device gets here it keeps in
   * memory alone: no store, no favourite, no export, no log.
   *
   * Each rejects with `COMPANION_UNAVAILABLE`, and its `httpStatus` says what it is about:
   * - 503: **the film database** is silent or wants a pause (`retryAfterMs`, when it says how long). It is
   *   never an empty answer. In `index.titles` with a `person` it is the same, so about the person and not
   *   about that account: whoever asks several accounts stops at the first one. The film database is asked
   *   before the index is, so an account without an index has this answer too, and not its 404.
   * - 404: no such index (`cast`); nobody of that ID, or no photo (`person`, `photo`).
   *   **In `index.titles` a 404 stays "no such index".** There an ID that the home server never gave is a
   *   400. One that it gave, and whom the film database has no more, gets an empty page: no title has
   *   them, which is true.
   * - 429: this device asks the home server too often, whoever it asks about. Nothing is known of them
   *   nor of the film database: ask again after `retryAfterMs`. Photos have a limit of their own, 600 a
   *   minute, so the faces of a row never use up what the pages need.
   * - 502, or none: the home server itself.
   */
  readonly people: {
    /** Asked once a page has stood for half a second, never for a card. */
    cast(indexId: IndexId, request: CastRequest, signal?: AbortSignal): Promise<Cast>;
    person(person: PersonId, signal?: AbortSignal): Promise<Person>;
    photo(person: PersonId, size: PhotoSize, signal?: AbortSignal): Promise<PersonPhoto>;
  };
}
