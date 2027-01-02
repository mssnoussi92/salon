// Type-level tests of the ports (CORE-01). `pnpm typecheck` proves them; Vitest runs the few
// runtime assertions. Placeholder names only (ADR-0001).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  AccountId,
  CatalogueKind,
  ErrorCode,
  GenreId,
  IndexId,
  ItemKey,
  ItemSummary,
  LangTag,
  PersonId,
  SmartKind,
  SmartLanguage,
  SmartWhere,
  SourceSecrets,
  SourceType,
} from '../domain/index.ts';
import {
  BACK_DELIVERIES,
  DATA_RUNTIMES,
  MB,
  RELEASE_REASONS,
  START_BACK_DELIVERY,
  START_DATA_RUNTIME,
  START_MAX_CATEGORY_BYTES,
  type BackDeliveries,
  type BackDelivery,
  type CapabilityProfile,
  type Cast,
  type CastMember,
  type CastRequest,
  type CategoryItemsPage,
  type Clock,
  type CompanionClient,
  type DataRuntime,
  type Db,
  type DbKey,
  type DbTx,
  type EngineEvents,
  type ExternalKind,
  type ExternalMedia,
  type ExternalOutcome,
  type ExternalPlayerPort,
  type HandoffAccount,
  type HandoffEnvelope,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type IndexStatus,
  type KeyMapProfile,
  type LogFields,
  type Logger,
  type PlaybackController,
  type PlaybackRoute,
  type PlaybackSource,
  type PlaybackState,
  type PlaybackTracks,
  type PlayContext,
  type PlayerEngine,
  type PlayOrigin,
  type ReadableStore,
  type RequestPriority,
  type RequestScheduler,
  type SalonHost,
  type SearchHit,
  type SearchRequest,
  type SearchResults,
  type SecretStore,
  type ServerCapabilities,
  type Person,
  type PersonPhoto,
  type PhotoSize,
  type Shelf,
  type Shelves,
  type ShelvesRequest,
  type SourceCallOpts,
  type SourceProvider,
  type StreamLease,
  type TitlesPage,
  type TitlesRequest,
  type Unsubscribe,
  type UpgradeFn,
  type ZapEntry,
} from './index.ts';

describe('values frozen by OD-08 (decisions-log; 07 DL-5)', () => {
  it('profiles carry limits.maxCategoryBytes and dataRuntime; key maps carry backDelivery', () => {
    expectTypeOf<CapabilityProfile['limits']['maxCategoryBytes']>().toEqualTypeOf<number>();
    expectTypeOf<CapabilityProfile['dataRuntime']>().toEqualTypeOf<DataRuntime>();
    expectTypeOf<DataRuntime>().toEqualTypeOf<'worker' | 'main'>();
    expectTypeOf<KeyMapProfile['backDelivery']>().toEqualTypeOf<BackDeliveries>();
    expectTypeOf<BackDelivery>().toEqualTypeOf<'popstate' | 'keydown' | 'native-event'>();
    expect(DATA_RUNTIMES).toEqual(['worker', 'main']);
    expect(BACK_DELIVERIES).toEqual(['popstate', 'keydown', 'native-event']);
  });

  it('starting values follow OD-08 (ADR-0004 §7, ADR-0006 §4, ADR-0008 §5; UNVERIFIED on a TV)', () => {
    expect(START_MAX_CATEGORY_BYTES).toEqual({
      tv: 4_000_000,
      iphone: 12_000_000,
      desktop: 32_000_000,
    });
    expect(START_DATA_RUNTIME).toBe('worker');
    expect(START_BACK_DELIVERY).toEqual(['popstate', 'keydown']);
  });

  it('a profile takes Back from one or more ways, never none (05 §6.1: a key, a history step or both)', () => {
    const lg: KeyMapProfile = {
      id: 'lg-webos-browser',
      match: { family: 'lg-webos-browser', minEngine: 79 },
      keys: { 'kc:461': 'back', Enter: 'ok' },
      backDelivery: ['popstate', 'keydown'],
    };
    const launcher: KeyMapProfile = {
      id: 'android-launcher',
      match: { family: 'android-launcher' },
      keys: {},
      backDelivery: ['native-event', 'popstate'],
    };
    const desktop = { family: 'desktop-chromium' } as const;
    // @ts-expect-error: a profile that takes Back from nowhere
    const none: KeyMapProfile = { id: 'desktop', match: desktop, keys: {}, backDelivery: [] };
    const bareWay = { id: 'desktop', match: desktop, keys: {}, backDelivery: 'popstate' } as const;
    // @ts-expect-error: one way is a list, not a bare value
    const bare: KeyMapProfile = bareWay;
    expect([lg, launcher, none, bare].map((p) => p.id)).toHaveLength(4);
    expect(lg.backDelivery).toContain('keydown');
  });

  it('the 03 §3.7 excerpt is a valid profile (illustrative values)', () => {
    const profile: CapabilityProfile = {
      id: 'ios-standalone',
      match: { family: 'ios-standalone' },
      limits: { maxCategoryBytes: 12 * MB },
      dataRuntime: 'worker',
      rules: [
        {
          when: { mode: 'live' },
          routes: [{ via: 'direct', engine: 'html5', confidence: 'verified' }],
        },
        {
          when: { container: ['mkv', 'avi'] },
          badge: 'plays-in-external',
          routes: [
            { via: 'relay', confidence: 'expected' },
            { via: 'external', external: 'vlc-ios', confidence: 'expected' },
            { via: 'direct', engine: 'html5', confidence: 'unknown' },
          ],
        },
        { when: { audio: ['dts'], maxEngine: 87 }, routes: [], badge: 'format-unsupported' },
      ],
    };
    expect(profile.rules).toHaveLength(3);
  });

  it('a direct route names its engine, an external route its kind', () => {
    const noEngine = { via: 'direct', confidence: 'expected' } as const;
    // @ts-expect-error: a direct route without an engine
    const direct: PlaybackRoute = noEngine;
    const noKind = { via: 'external', confidence: 'verified' } as const;
    // @ts-expect-error: an external route without its kind
    const external: PlaybackRoute = noKind;
    expect([direct.via, external.via]).toEqual(['direct', 'external']);
  });
});

describe('the logger and the stream URL (03 §6.6; AGENTS.md rule 12)', () => {
  it('log fields are flat scalars, so a whole object cannot be logged', () => {
    expectTypeOf<{ code: 'UNKNOWN'; op: 'play'; ms: number }>().toExtend<LogFields>();
    expectTypeOf<{ nested: { url: string } }>().not.toExtend<LogFields>();
    expectTypeOf<{ source: PlaybackSource }>().not.toExtend<LogFields>();
    expectTypeOf<Parameters<Logger['info']>[1]>().toEqualTypeOf<LogFields | undefined>();
  });

  it('a PlaybackSource keeps the url field the lint rule watches', () => {
    expectTypeOf<PlaybackSource['url']>().toEqualTypeOf<string>();
  });
});

describe('sources (03 §3.4.2; ADR-0004)', () => {
  it('lists one category at a time, in pages; the full list is optional and server-only', () => {
    expectTypeOf<ReturnType<SourceProvider['listItems']>>().toEqualTypeOf<
      AsyncIterable<ItemSummary[]>
    >();
    expectTypeOf<SourceProvider>().toHaveProperty('listItems');
    expectTypeOf<undefined>().toExtend<SourceProvider['listAllItems']>();
    expectTypeOf<ReturnType<SourceProvider['resolvePlayback']>>().toEqualTypeOf<
      Promise<PlaybackSource>
    >();
  });

  it('every request names its endpoint and operation; the scheduler is a transport', () => {
    const request: HttpRequest = {
      url: 'http://provider.example:8080/player_api.php',
      timeoutMs: 30_000,
      maxBytes: START_MAX_CATEGORY_BYTES.tv,
      priority: 'user',
      endpoint: 'get_vod_streams',
      op: 'load-category',
    };
    expect(request.op).toBe('load-category');
    expectTypeOf<HttpRequest['method']>().toEqualTypeOf<'GET' | 'POST' | 'PUT' | undefined>();
    expectTypeOf<RequestScheduler>().toExtend<HttpTransport>();
  });

  it('every network call carries its lane and abort signal down to the request', () => {
    expectTypeOf<SourceCallOpts['priority']>().toEqualTypeOf<RequestPriority | undefined>();
    expectTypeOf<Parameters<SourceProvider['checkAccount']>[0]>().toEqualTypeOf<
      SourceCallOpts | undefined
    >();
    expectTypeOf<Parameters<SourceProvider['listItems']>[2]>().toEqualTypeOf<
      SourceCallOpts | undefined
    >();
    expectTypeOf<Parameters<NonNullable<SourceProvider['getNowNext']>>[1]>().toEqualTypeOf<
      SourceCallOpts | undefined
    >();
  });

  it('a response can carry Retry-After for the scheduler', () => {
    expectTypeOf<HttpResponse['retryAfterMs']>().toEqualTypeOf<number | undefined>();
  });
});

describe('platform services (03 §3.4.7)', () => {
  it('timers go through the Clock (04 §7.3)', () => {
    expectTypeOf<ReturnType<Clock['after']>>().toEqualTypeOf<Unsubscribe>();
  });

  it('storage keys need no DOM type, and an upgrade transaction is a DbTx', () => {
    expectTypeOf<['salon', 1, ['x', '']]>().toExtend<DbKey>();
    expectTypeOf<Date>().not.toExtend<DbKey>();
    expectTypeOf<Db>().toExtend<DbTx>();
    expectTypeOf<Parameters<UpgradeFn>[0]>().toExtend<DbTx>();
  });

  it('the SecretStore is keyed by AccountId', () => {
    expectTypeOf<Parameters<SecretStore['get']>[0]>().toEqualTypeOf<AccountId>();
  });
});

describe('playback (03 §3.4.5; ADR-0005 §1)', () => {
  it('stop and the lease resolve only after release', () => {
    expectTypeOf<ReturnType<PlaybackController['stop']>>().toEqualTypeOf<Promise<void>>();
    expectTypeOf<Parameters<StreamLease['acquire']>[1]>().toEqualTypeOf<() => Promise<void>>();
    expectTypeOf<Parameters<StreamLease['acquire']>[2]>().toEqualTypeOf<AbortSignal>();
  });

  it('a zap list carries what the banner and the next PlayContext need (US-20 AC3)', () => {
    type ZapList = NonNullable<PlayContext['zapList']>;
    expectTypeOf<ZapList['entries']>().toEqualTypeOf<readonly ZapEntry[]>();
    expectTypeOf<ZapEntry['item']>().toEqualTypeOf<ItemSummary>();
    expectTypeOf<ZapList>().not.toHaveProperty('keys');
  });

  it('the engine reports a pause and moving frames, whoever caused them', () => {
    expectTypeOf<EngineEvents['pause']>().toEqualTypeOf<undefined>();
    expectTypeOf<EngineEvents['playing']>().toEqualTypeOf<undefined>();
    expectTypeOf<ReturnType<PlayerEngine['paused']>>().toEqualTypeOf<boolean>();
    expectTypeOf<Parameters<PlayerEngine['load']>[1]['muted']>().toEqualTypeOf<
      boolean | undefined
    >();
  });

  it('the UI reads tracks and "Still watching?"; a failure offers the external kinds left', () => {
    expectTypeOf<PlaybackController['tracks']>().toEqualTypeOf<ReadableStore<PlaybackTracks>>();
    expectTypeOf<PlaybackTracks['textId']>().toEqualTypeOf<string | null>();
    expectTypeOf<PlaybackController['stillWatching']>().toEqualTypeOf<
      ReadableStore<{ readonly deadline: number } | null>
    >();
    expectTypeOf<Extract<PlaybackState, { s: 'failed' }>['external']>().toEqualTypeOf<
      readonly ExternalKind[]
    >();
  });

  it('an external open returns its outcome; copy-link comes back as a PlaybackSource (US-45)', () => {
    expectTypeOf<ReturnType<PlaybackController['openExternally']>>().toEqualTypeOf<
      Promise<ExternalOutcome>
    >();
    expectTypeOf<Parameters<PlaybackController['openExternally']>[1]>().toEqualTypeOf<
      PlayContext | undefined
    >();
    expectTypeOf<
      Extract<ExternalOutcome, { result: 'show-link' }>['source']
    >().toEqualTypeOf<PlaybackSource>();
    expectTypeOf<Parameters<ExternalPlayerPort['options']>[0]>().toEqualTypeOf<ExternalMedia>();
    expectTypeOf<ExternalMedia>().not.toHaveProperty('url');
    expect(RELEASE_REASONS).toContain('external');
  });
});

describe('several accounts together: a copy and its origin (ADR-0020 §6; CORE-01b)', () => {
  /** ZapEntry as CORE-01 froze it, before CORE-01b. */
  interface ZapEntryBefore {
    readonly itemKey: ItemKey;
    readonly item: ItemSummary;
    readonly langHint?: readonly LangTag[];
  }
  /** PlayContext as CORE-01 froze it, before CORE-01b. */
  interface PlayContextBefore {
    readonly accountId: AccountId;
    readonly item: ItemSummary;
    readonly itemKey: ItemKey;
    readonly zapList?: {
      readonly listId: string;
      readonly entries: readonly ZapEntryBefore[];
      readonly index: number;
    };
    readonly seriesId?: string;
    readonly startAtSec?: number;
    readonly langHint?: readonly LangTag[];
  }
  type RequiredKeys<T> = {
    [K in keyof T]-?: Pick<T, K> extends Required<Pick<T, K>> ? K : never;
  }[keyof T];

  it('both new fields are optional: a context or a zap entry written before still type-checks', () => {
    expectTypeOf<PlayContext['origin']>().toEqualTypeOf<PlayOrigin | undefined>();
    expectTypeOf<ZapEntry['accountId']>().toEqualTypeOf<AccountId | undefined>();
    expectTypeOf<RequiredKeys<PlayContext>>().toEqualTypeOf<'accountId' | 'item' | 'itemKey'>();
    expectTypeOf<RequiredKeys<ZapEntry>>().toEqualTypeOf<'itemKey' | 'item'>();
    expectTypeOf<PlayContextBefore>().toExtend<PlayContext>();
    expectTypeOf<ZapEntryBefore>().toExtend<ZapEntry>();
    expectTypeOf<Pick<PlayContext, 'accountId' | 'item' | 'itemKey'>>().toExtend<PlayContext>();
    // And code written before reads a context that carries them, as it did.
    expectTypeOf<PlayContext>().toExtend<PlayContextBefore>();
    expectTypeOf<ZapEntry>().toExtend<ZapEntryBefore>();
  });

  it('only those two fields were added; every other field is as CORE-01 froze it', () => {
    type ZapList = NonNullable<PlayContext['zapList']>;
    type ZapListBefore = NonNullable<PlayContextBefore['zapList']>;
    expectTypeOf<Exclude<keyof PlayContext, keyof PlayContextBefore>>().toEqualTypeOf<'origin'>();
    expectTypeOf<Exclude<keyof PlayContextBefore, keyof PlayContext>>().toEqualTypeOf<never>();
    expectTypeOf<Exclude<keyof ZapEntry, keyof ZapEntryBefore>>().toEqualTypeOf<'accountId'>();
    expectTypeOf<Exclude<keyof ZapEntryBefore, keyof ZapEntry>>().toEqualTypeOf<never>();
    expectTypeOf<Omit<PlayContext, 'origin' | 'zapList'>>().toEqualTypeOf<
      Omit<PlayContextBefore, 'zapList'>
    >();
    expectTypeOf<Omit<ZapList, 'entries'>>().toEqualTypeOf<Omit<ZapListBefore, 'entries'>>();
    expectTypeOf<Omit<ZapEntry, 'accountId'>>().toEqualTypeOf<ZapEntryBefore>();
  });

  it('the origin is the chosen item in its own account: its key, summary, series and tags', () => {
    expectTypeOf<RequiredKeys<PlayOrigin>>().toEqualTypeOf<'accountId' | 'itemKey' | 'item'>();
    expectTypeOf<PlayOrigin['accountId']>().toEqualTypeOf<AccountId>();
    expectTypeOf<PlayOrigin['itemKey']>().toEqualTypeOf<ItemKey>();
    expectTypeOf<PlayOrigin['item']>().toEqualTypeOf<ItemSummary>();
    expectTypeOf<PlayOrigin['seriesId']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<PlayOrigin['langHint']>().toEqualTypeOf<readonly LangTag[] | undefined>();
    // The zap list stays the context's, and an origin is never a copy of a copy.
    expectTypeOf<keyof PlayOrigin>().toEqualTypeOf<
      'accountId' | 'itemKey' | 'item' | 'seriesId' | 'langHint'
    >();
    expectTypeOf<PlayOrigin>().not.toHaveProperty('zapList');
    expectTypeOf<PlayOrigin>().not.toHaveProperty('origin');
  });
});

describe('the phone-to-TV handoff (ADR-0012 §3; CORE-01c)', () => {
  it('carries a list of accounts, version 2; there is no version 1 any more', () => {
    expectTypeOf<HandoffEnvelope>().toEqualTypeOf<{
      readonly v: 2;
      readonly enc: 'none';
      readonly accounts: readonly HandoffAccount[];
    }>();
    expectTypeOf<HandoffAccount>().toEqualTypeOf<{
      readonly sourceType: SourceType;
      readonly nickname?: string;
      readonly config: unknown;
      readonly secrets: SourceSecrets;
    }>();
    type Calls = CompanionClient['handoff'];
    expectTypeOf<Parameters<Calls['send']>>().toEqualTypeOf<[string, HandoffEnvelope]>();
    expectTypeOf<ReturnType<Calls['poll']>>().toEqualTypeOf<Promise<HandoffEnvelope | null>>();
  });
});

describe('an index build: its step, its error and a stop (ADR-0011 §1; CORE-01e)', () => {
  /** IndexStatus as CORE-01 froze it, before CORE-01e. */
  interface IndexStatusBefore {
    readonly indexId: IndexId;
    readonly state: 'building' | 'ready' | 'failed';
    readonly builtAt?: number;
    readonly counts?: Readonly<Record<CatalogueKind, number>>;
  }

  it('adds two optional fields to the status, and changes no other', () => {
    expectTypeOf<IndexStatus['step']>().toEqualTypeOf<
      'categories' | 'live' | 'movie' | 'series' | 'saving' | undefined
    >();
    expectTypeOf<IndexStatus['error']>().toEqualTypeOf<ErrorCode | undefined>();
    expectTypeOf<Omit<IndexStatus, 'step' | 'error'>>().toEqualTypeOf<IndexStatusBefore>();
    expectTypeOf<IndexStatusBefore>().toExtend<IndexStatus>();
  });

  it('adds `cancel` to the calls: an index ID, and nothing to read', () => {
    type Calls = CompanionClient['index'];
    expectTypeOf<keyof Calls>().toEqualTypeOf<
      'ensure' | 'status' | 'cancel' | 'search' | 'titles' | 'shelves' | 'items'
    >();
    expectTypeOf<Calls['cancel']>().toEqualTypeOf<(indexId: IndexId) => Promise<void>>();
  });
});

describe('a title found (ADR-0011 §2; CORE-16)', () => {
  it('is the item, its tags and its rank: what puts several accounts in one order', () => {
    expectTypeOf<SearchHit>().toExtend<ItemSummary>();
    expectTypeOf<Omit<SearchHit, keyof ItemSummary>>().toEqualTypeOf<{
      readonly langTags: readonly LangTag[];
      readonly rank: number;
    }>();
    expectTypeOf<SearchResults>().toEqualTypeOf<{
      readonly scope: 'full' | 'cached-only';
      readonly groups: Readonly<Partial<Record<CatalogueKind, readonly SearchHit[]>>>;
    }>();
  });
});

describe('the titles that meet a filter (ADR-0011 §2; US-64)', () => {
  /** As US-64 made them: what an app from before US-72 sends. */
  interface SmartWhereBefore {
    readonly ratingMin?: number;
    readonly yearFrom?: number;
    readonly yearTo?: number;
    readonly languages?: readonly SmartLanguage[];
    readonly genres?: readonly GenreId[];
  }
  interface TitlesRequestBefore {
    readonly kind: SmartKind;
    readonly where: SmartWhereBefore;
    readonly excludeCategoryIds: readonly string[];
    readonly includeAdultItems: SearchRequest['includeAdultItems'];
    readonly offset: number;
    readonly limit: number;
  }

  it('asks one index, with no place for an account or a second index', () => {
    expectTypeOf<CompanionClient['index']['titles']>().toEqualTypeOf<
      (indexId: IndexId, request: TitlesRequest, signal?: AbortSignal) => Promise<TitlesPage>
    >();
    expectTypeOf<TitlesRequest>().toEqualTypeOf<{
      readonly kind: SmartKind;
      readonly where: SmartWhere | null;
      readonly alsoIn?: readonly string[];
      readonly alsoMarkedAdult?: true;
      readonly unsaid?: true;
      readonly countGenres?: boolean;
      readonly order?: 'top' | 'year';
      readonly excludeCategoryIds: readonly string[];
      readonly includeAdultItems: SearchRequest['includeAdultItems'];
      readonly offset: number;
      readonly limit: number;
    }>();
  });

  it('adds parts for Salon’s own categories, and a smart category asks as it did (US-72)', () => {
    expectTypeOf<TitlesRequestBefore>().toExtend<TitlesRequest>();
    expectTypeOf<
      Omit<TitlesPage, 'genres' | 'scores' | 'filledAt' | 'isSorted'>
    >().toExtend<TitlesPage>();
    expectTypeOf<TitlesPage['genres']>().toEqualTypeOf<
      Readonly<Partial<Record<GenreId, number>>> | undefined
    >();
  });

  it('answers with titles as a hit of the search is, without its rank', () => {
    expectTypeOf<Omit<SearchHit, 'rank'>>().toExtend<TitlesPage['items'][number]>();
    expectTypeOf<TitlesPage['items'][number]>().toExtend<Omit<SearchHit, 'rank'>>();
    expectTypeOf<Omit<TitlesPage, 'builtAt'>>().toExtend<CategoryItemsPage>();
    expectTypeOf<TitlesPage['builtAt']>().toEqualTypeOf<number>();
    expectTypeOf<TitlesPage['filledAt']>().toEqualTypeOf<number | undefined>();
  });

  it('is a feature of its own: a companion that searches may not have it', () => {
    expectTypeOf<ServerCapabilities['features']>().toEqualTypeOf<
      Readonly<
        Record<
          | 'handoff'
          | 'searchIndex'
          | 'titles'
          | 'salonTitles'
          | 'titleOrigins'
          | 'people'
          | 'relay'
          | 'sync'
          | 'catalogueCache'
          | 'qaSink',
          boolean
        >
      >
    >();
  });

  it('has a genre that an item needn’t say: only a source of the server gives it', () => {
    expectTypeOf<ItemSummary['genre']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Omit<ItemSummary, 'genre'>>().toExtend<ItemSummary>();
  });

  it('has a TMDB number in the same way (CMP-06)', () => {
    expectTypeOf<ItemSummary['tmdbId']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<Omit<ItemSummary, 'tmdbId'>>().toExtend<ItemSummary>();
  });
});

describe('the rail of films and of series by origin (ADR-0024 §6.1; US-74)', () => {
  it('asks one index once, with no place for an account, a device or a name', () => {
    expectTypeOf<CompanionClient['index']['shelves']>().toEqualTypeOf<
      (indexId: IndexId, request: ShelvesRequest, signal?: AbortSignal) => Promise<Shelves>
    >();
    expectTypeOf<ShelvesRequest>().toEqualTypeOf<{
      readonly kind: SmartKind;
      readonly where: {
        readonly ratingMin?: number;
        readonly languages?: readonly SmartLanguage[];
        readonly genres?: readonly GenreId[];
      };
      readonly excludeCategoryIds: readonly string[];
      readonly includeAdultItems: TitlesRequest['includeAdultItems'];
      readonly countMarkedAdult?: true;
    }>();
  });

  it('gives numbers alone: no title, no list, and no fact of the film database', () => {
    expectTypeOf<keyof Shelves>().toEqualTypeOf<
      'isSorted' | 'builtAt' | 'filledAt' | 'shelves' | 'languages' | 'markedAdult'
    >();
    expectTypeOf<keyof Shelf>().toEqualTypeOf<
      'origin' | 'region' | 'years' | 'undated' | 'scored'
    >();
  });

  it('names an entry as the request for its titles does', () => {
    expectTypeOf<Shelf['origin']>().toEqualTypeOf<NonNullable<SmartWhere['origins']>[number]>();
    expectTypeOf<NonNullable<Shelf['region']>>().toEqualTypeOf<
      NonNullable<SmartWhere['regions']>[number]
    >();
    expectTypeOf<keyof Shelves['languages']>().toEqualTypeOf<
      NonNullable<SmartWhere['languages']>[number]
    >();
  });
});

describe('the actors (ADR-0024 §9.2; US-75)', () => {
  type People = CompanionClient['people'];

  it('asks about one title of one index, or about one person, and never with a name', () => {
    expectTypeOf<People['cast']>().toEqualTypeOf<
      (indexId: IndexId, request: CastRequest, signal?: AbortSignal) => Promise<Cast>
    >();
    expectTypeOf<CastRequest>().toEqualTypeOf<{
      readonly kind: SmartKind;
      readonly itemId: string;
    }>();
    expectTypeOf<People['person']>().toEqualTypeOf<
      (person: PersonId, signal?: AbortSignal) => Promise<Person>
    >();
    expectTypeOf<People['photo']>().toEqualTypeOf<
      (person: PersonId, size: PhotoSize, signal?: AbortSignal) => Promise<PersonPhoto>
    >();
  });

  it('gives an ID of ours, and no number of the film database, no address and no photo’s path', () => {
    expectTypeOf<keyof CastMember>().toEqualTypeOf<'person' | 'name' | 'role' | 'hasPhoto'>();
    expectTypeOf<keyof Person>().toEqualTypeOf<'name' | 'hasPhoto'>();
    expectTypeOf<CastMember['person']>().toEqualTypeOf<PersonId>();
    expectTypeOf<NonNullable<SmartWhere['person']>>().toEqualTypeOf<PersonId>();
    expectTypeOf<string>().not.toExtend<PersonId>();
    expectTypeOf<number>().not.toExtend<PersonId>();
  });

  it('says "nobody can tell yet" in one way, which an app of before never reads', () => {
    expectTypeOf<Cast['isSorted']>().toEqualTypeOf<false | undefined>();
    expectTypeOf<TitlesPage['isSorted']>().toEqualTypeOf<false | undefined>();
  });
});

describe('the SalonHost bridge (DIST-07)', () => {
  it('passes only strings, numbers and booleans, as addJavascriptInterface allows', () => {
    type Primitive = string | number | boolean | void;
    expectTypeOf<ReturnType<SalonHost[keyof SalonHost]>>().toExtend<Primitive>();
    expectTypeOf<Parameters<SalonHost['openExternal']>>().toEqualTypeOf<[string, string, string]>();
  });
});
