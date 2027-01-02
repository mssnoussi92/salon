// Valibot schemas for companion bodies (04 §3 "Schemas"; 03 §3.4.8, §7.5; ADR-0012 §3,
// ADR-0016). Shared by the client and the server (`setValidatorCompiler`, v0.2).
// Stubs from CORE-01 (07 §4.1 row 15). L3 (BE-2) owns core/schemas after it; the bodies arrive with
// their items. Still to come: the import file (LIB-08, v0.2) and settings.
// Each schema's output is checked against its port type in companion.test.ts, so the two can't
// drift: a change to either is a contract PR (07 §7.2 rule 1).
import * as v from 'valibot';
import {
  ARAB_REGIONS,
  CATALOGUE_KINDS,
  GENRE_IDS,
  LANG_TAGS,
  SOURCE_TYPES,
  TITLE_ORIGINS,
  foldWords,
  isErrorCode,
  parseIndexId,
  type CatalogueKind,
  type IndexId,
} from '../domain/index.ts';
import type { IndexStatus, Shelf } from '../ports/index.ts';
import { PersonIdSchema, RailWhereSchema, SMART_LANGUAGES, SmartWhereSchema } from './smart.ts';

/**
 * `GET /api/v1/capabilities` → ServerCapabilities (CORE-12; in v0.1 a 404 means no companion).
 * Unknown keys, such as a feature added by a newer server, are dropped; another `apiVersion` fails.
 * A feature added since the first companion is false when an older one doesn't name it: an app and its
 * companion aren't always of one build (a tab left open, a rollback).
 */
export const ServerCapabilitiesSchema = v.object({
  apiVersion: v.literal(1),
  buildId: v.string(),
  serverTime: v.number(),
  features: v.object({
    handoff: v.boolean(),
    searchIndex: v.boolean(),
    titles: v.exactOptional(v.boolean(), false),
    salonTitles: v.exactOptional(v.boolean(), false),
    titleOrigins: v.exactOptional(v.boolean(), false),
    people: v.exactOptional(v.boolean(), false),
    relay: v.boolean(),
    sync: v.boolean(),
    catalogueCache: v.boolean(),
    qaSink: v.boolean(),
  }),
  appOrigins: v.object({
    lan: v.exactOptional(v.string()),
    tailnet: v.exactOptional(v.string()),
  }),
});

/** SourceSecrets: never logged, never stored outside the SecretStore (03 §3.1 rule 6). */
export const SourceSecretsSchema = v.object({
  username: v.exactOptional(v.string()),
  password: v.exactOptional(v.string()),
  mac: v.exactOptional(v.string()),
  token: v.exactOptional(v.string()),
});

/** Twice the 20 saved accounts of US-06 AC2: a household has 22 (ADR-0012 §6, AM-46). */
export const HANDOFF_MAX_ACCOUNTS = 40;

/**
 * The handoff envelope, version 2 (ADR-0012 §3): `PUT` by the phone, read once by the TV (CMP-02,
 * CORE-17). Unknown keys are dropped; any other version is refused. `config` stays `unknown` here:
 * the source type's own parser reads it (ONB-02). The server's 64 KB body limit (03 §7.5) is
 * Fastify's, not the schema's.
 */
export const HandoffEnvelopeSchema = v.object({
  v: v.literal(2),
  enc: v.literal('none'),
  accounts: v.pipe(
    v.array(
      v.object({
        sourceType: v.picklist(SOURCE_TYPES),
        nickname: v.exactOptional(v.string()),
        config: v.unknown(),
        secrets: SourceSecretsSchema,
      }),
    ),
    v.minLength(1),
    v.maxLength(HANDOFF_MAX_ACCOUNTS),
  ),
});

const textOf = (longest: number) => v.pipe(v.string(), v.maxLength(longest));

/**
 * `POST /api/v1/index/builds` (CMP-03a; ADR-0011 §1): what `CompanionClient.index.ensure` is given,
 * for the one source type whose whole lists the server can read. The limits are those of an account
 * a device has saved: `scheme://host:port` (a name has 253 characters at most), and the longest
 * login the Xtream form takes (`MAX_CREDENTIAL_LENGTH`). The source's own parser reads them after.
 * `onceADay` is a section's that opened (US-72): a companion from before it drops it, and builds.
 */
export const IndexBuildRequestSchema = v.object({
  type: v.literal('xtream'),
  config: v.object({ baseUrl: textOf(300) }),
  secrets: v.object({ username: textOf(256), password: textOf(256) }),
  onceADay: v.exactOptional(v.literal(true)),
});

type IndexStep = NonNullable<IndexStatus['step']>;
/** A record, so that a step added to the port and not here doesn't compile. */
const INDEX_STEPS: Readonly<Record<IndexStep, true>> = {
  categories: true,
  live: true,
  movie: true,
  series: true,
  saving: true,
};
const isIndexStep = (value: unknown): value is IndexStep =>
  typeof value === 'string' && Object.keys(INDEX_STEPS).includes(value);

/**
 * An index's status (CORE-01e; ADR-0011 §1). Unknown keys are dropped, and so is a `step` this build
 * doesn't know: it only explains the state, and a newer server may have more of them. An `error` it
 * doesn't know reads as `UNKNOWN`: `failed` without one would say that a device stopped the build.
 * Another `state` is refused.
 */
export const IndexStatusSchema = v.pipe(
  v.object({
    indexId: v.custom<IndexId>((raw) => typeof raw === 'string' && parseIndexId(raw) !== null),
    state: v.picklist(['building', 'ready', 'failed']),
    builtAt: v.exactOptional(v.number()),
    counts: v.exactOptional(v.object({ live: v.number(), movie: v.number(), series: v.number() })),
    step: v.exactOptional(v.unknown()),
    error: v.exactOptional(v.unknown()),
  }),
  v.transform(({ step, error, ...status }) => ({
    ...status,
    ...(isIndexStep(step) ? { step } : {}),
    ...(error === undefined ? {} : { error: isErrorCode(error) ? error : ('UNKNOWN' as const) }),
  })),
);

/**
 * What one search may ask (CMP-03b). Each word of a query costs a pass over the catalogue's distinct
 * words, so the words are counted too: 100 letters can be 50 words, and no title needs them. A longer
 * query is refused: a search field stops at `letters` itself (`maxLength`).
 */
export const SEARCH_LIMITS = { letters: 100, words: 16, perKind: 50 } as const;

/** The query, without the words past the limit, counted as the matcher does. */
function firstWords(query: string): string {
  const words = foldWords(query);
  return words.length > SEARCH_LIMITS.words ? words.slice(0, SEARCH_LIMITS.words).join(' ') : query;
}

/**
 * A list with one check for all of it: a refusal names the list. `v.array` would name each wrong
 * entry, and a body of 64 KB has room for 30,000.
 */
const listOf = <T>(isOne: (one: unknown) => one is T, longest = Infinity) =>
  v.custom<T[]>((list) => Array.isArray(list) && list.length <= longest && list.every(isOne));

const isCatalogueKind = (value: unknown): value is CatalogueKind =>
  CATALOGUE_KINDS.some((kind) => kind === value);
/** As long as a source's IDs can be (core/sources/xtream `readId`). */
const isCategoryId = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64;
const CategoryIdsSchema = listOf(isCategoryId);

/**
 * `POST /api/v1/index/<indexId>/search` (CMP-03b; ADR-0011 §2). The words after the 16th are left
 * out: a pasted sentence finds what its first words find. The number of categories has no limit of
 * its own; the body has (64 KB: 03 §7.5).
 */
export const SearchRequestSchema = v.object({
  q: v.pipe(textOf(SEARCH_LIMITS.letters), v.transform(firstWords)),
  kinds: listOf(isCatalogueKind, CATALOGUE_KINDS.length),
  excludeCategoryIds: v.object({
    live: v.exactOptional(CategoryIdsSchema),
    movie: v.exactOptional(CategoryIdsSchema),
    series: v.exactOptional(CategoryIdsSchema),
  }),
  includeAdultItems: v.boolean(),
  limitPerKind: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(SEARCH_LIMITS.perKind)),
});

/** As a URL has it. */
const WholeNumberSchema = v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number));

/** The query of `GET /api/v1/index/<indexId>/categories/<kind>/<categoryId>/items` (ADR-0011 §7). */
export const CategoryPageQuerySchema = v.object({
  offset: WholeNumberSchema,
  limit: v.pipe(WholeNumberSchema, v.minValue(1), v.maxValue(500)),
});

/**
 * One account's categories that say one entry of Salon's (US-72). The largest account measured has 458
 * categories in all, so this many with IDs of 7 digits take 10 KB of the body's 64.
 */
const MOST_ALSO_IN = 1_000;

/**
 * `POST /api/v1/index/<indexId>/titles` (US-64, US-72). Strict, as the filter is: a condition that this
 * companion doesn't know is refused, not passed over, or its answer would be another filter's. The
 * number of hidden categories has no limit of its own, as in a search. Whether this companion answers
 * what Salon's categories ask is `features.salonTitles`' to say, `features.titleOrigins`' and
 * `features.people`'s, not the schema's.
 */
export const TitlesRequestSchema = v.strictObject({
  kind: v.picklist(['movie', 'series']),
  where: v.nullable(SmartWhereSchema),
  alsoIn: v.exactOptional(listOf(isCategoryId, MOST_ALSO_IN)),
  alsoMarkedAdult: v.exactOptional(v.literal(true)),
  unsaid: v.exactOptional(v.literal(true)),
  countGenres: v.exactOptional(v.boolean()),
  order: v.exactOptional(v.picklist(['top', 'year'])),
  excludeCategoryIds: CategoryIdsSchema,
  includeAdultItems: v.boolean(),
  offset: v.pipe(v.number(), v.integer(), v.minValue(0)),
  limit: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100)),
});

/** `POST /api/v1/index/<indexId>/shelves` (US-74). Strict, and for the same reason. */
export const ShelvesRequestSchema = v.strictObject({
  kind: v.picklist(['movie', 'series']),
  where: RailWhereSchema,
  excludeCategoryIds: CategoryIdsSchema,
  includeAdultItems: v.boolean(),
  countMarkedAdult: v.exactOptional(v.literal(true)),
});

/** A title found. Not its `genre` or `tmdbId`: those are the server's, and no device keeps them. */
const HitSchema = v.object({
  kind: v.picklist(CATALOGUE_KINDS),
  id: v.string(),
  name: v.string(),
  title: v.string(),
  year: v.exactOptional(v.number()),
  image: v.exactOptional(v.string()),
  rating: v.exactOptional(v.number()),
  addedAt: v.exactOptional(v.number()),
  categoryIds: v.array(v.string()),
  container: v.exactOptional(v.string()),
  adult: v.exactOptional(v.boolean()),
  num: v.exactOptional(v.number()),
  epgChannelId: v.exactOptional(v.string()),
  archiveDays: v.exactOptional(v.number()),
  // A tag this build doesn't know gives no chip.
  langTags: v.pipe(
    v.array(v.string()),
    v.transform((tags) => LANG_TAGS.filter((tag) => tags.includes(tag))),
  ),
  rank: v.number(),
});
const HitsSchema = v.array(HitSchema);

/** The answer to a search. Unknown keys are dropped. */
export const SearchResultsSchema = v.object({
  scope: v.picklist(['full', 'cached-only']),
  groups: v.object({
    live: v.exactOptional(HitsSchema),
    movie: v.exactOptional(HitsSchema),
    series: v.exactOptional(HitsSchema),
  }),
});

/**
 * A page of titles that meet a filter (US-64), as hits without a rank. Unknown keys are dropped, and
 * so is a genre that this build doesn't know: it has no name for it. A score that stands for no title, or
 * a title without one, would put the others in a wrong place: such a page is refused.
 */
export const TitlesPageSchema = v.pipe(
  v.object({
    items: v.array(v.omit(HitSchema, ['rank'])),
    total: v.number(),
    builtAt: v.number(),
    filledAt: v.exactOptional(v.number()),
    genres: v.exactOptional(v.object(v.entriesFromList(GENRE_IDS, v.exactOptional(v.number())))),
    scores: v.exactOptional(v.array(v.number())),
    isSorted: v.exactOptional(v.literal(false)),
  }),
  v.forward(
    v.check(({ items, scores }) => scores === undefined || scores.length === items.length),
    ['scores'],
  ),
);

const ShelfSchema = v.object({
  origin: v.string(),
  region: v.exactOptional(v.string()),
  years: v.record(v.pipe(v.string(), v.regex(/^\d{4}$/)), v.number()),
  undated: v.exactOptional(v.number()),
  scored: v.exactOptional(v.number()),
});
/**
 * A shelf of a group or a region that this build doesn't know isn't one: it has no name for it. Never
 * read without its region, or a part of the Arabic films would be taken for all of them.
 */
const isKnownShelf = (shelf: v.InferOutput<typeof ShelfSchema>): shelf is Shelf =>
  TITLE_ORIGINS.some((origin) => origin === shelf.origin) &&
  (shelf.region === undefined || ARAB_REGIONS.some((region) => region === shelf.region));

/** What a rail needs to know of one index (US-74). Unknown keys are dropped. */
export const ShelvesSchema = v.object({
  isSorted: v.boolean(),
  builtAt: v.number(),
  filledAt: v.exactOptional(v.number()),
  shelves: v.pipe(
    v.array(ShelfSchema),
    v.transform((shelves) => shelves.filter(isKnownShelf)),
  ),
  languages: v.object(v.entriesFromList(SMART_LANGUAGES, v.exactOptional(v.number()))),
  markedAdult: v.exactOptional(v.number()),
});

/** `POST /api/v1/index/<indexId>/cast` (US-75). Strict, as every question to an index. */
export const CastRequestSchema = v.strictObject({
  kind: v.picklist(['movie', 'series']),
  itemId: v.pipe(textOf(64), v.minLength(1)),
});

/** Who plays in a title (US-75). Unknown keys are dropped. */
export const CastSchema = v.object({
  people: v.array(
    v.object({
      person: PersonIdSchema,
      name: v.string(),
      role: v.exactOptional(v.string()),
      hasPhoto: v.boolean(),
    }),
  ),
  isSorted: v.exactOptional(v.literal(false)),
});

/** One actor (US-75). */
export const PersonSchema = v.object({ name: v.string(), hasPhoto: v.boolean() });

/** The query of `GET /api/v1/people/<person>/photo`. */
export const PhotoQuerySchema = v.object({ size: v.picklist(['row', 'window']) });

/**
 * A photo (US-75). It becomes the address of an image, `data:` and the rest, so nothing but a picture and
 * the letters of base64 get through.
 */
export const PersonPhotoSchema = v.object({
  type: v.literal('image/jpeg'),
  data: v.pipe(v.string(), v.regex(/^[A-Za-z0-9+/]+={0,2}$/)),
});
