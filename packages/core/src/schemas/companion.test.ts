import type * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ERROR_CODES, presetsFor, whereOf, type SourceSecrets } from '../domain/index.ts';
import type {
  Cast,
  CastRequest,
  CompanionClient,
  HandoffAccount,
  HandoffEnvelope,
  IndexStatus,
  Person,
  PersonPhoto,
  PhotoSize,
  SearchHit,
  SearchRequest,
  SearchResults,
  ServerCapabilities,
  Shelves,
  ShelvesRequest,
  TitlesPage,
  TitlesRequest,
} from '../ports/index.ts';
import {
  CastRequestSchema,
  CastSchema,
  HANDOFF_MAX_ACCOUNTS,
  HandoffEnvelopeSchema,
  CategoryPageQuerySchema,
  IndexBuildRequestSchema,
  IndexStatusSchema,
  PersonPhotoSchema,
  PersonSchema,
  PhotoQuerySchema,
  SEARCH_LIMITS,
  SearchRequestSchema,
  SearchResultsSchema,
  ServerCapabilitiesSchema,
  ShelvesRequestSchema,
  ShelvesSchema,
  SourceSecretsSchema,
  TitlesPageSchema,
  TitlesRequestSchema,
  parseWith,
} from './index.ts';

type Out<S extends v.GenericSchema> = v.InferOutput<S>;

const capabilities = {
  apiVersion: 1,
  buildId: '20261208-0000-abcdef0',
  serverTime: 1_796_000_000_000,
  features: {
    handoff: true,
    searchIndex: true,
    titles: false,
    salonTitles: false,
    titleOrigins: false,
    people: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: { lan: 'http://192.0.2.10', tailnet: 'http://salon' },
};

const account = {
  sourceType: 'xtream',
  nickname: 'Living room',
  config: { baseUrl: 'http://provider.example:8080' },
  secrets: { username: 'USER', password: 'PASS' },
};
const envelopeOf = (...accounts: readonly unknown[]) => ({ v: 2, enc: 'none', accounts });
const envelope = envelopeOf(account, { ...account, nickname: 'Bedroom' });

describe('schemas match their port types', () => {
  it('in both directions (only readonly differs)', () => {
    expectTypeOf<Out<typeof ServerCapabilitiesSchema>>().toExtend<ServerCapabilities>();
    expectTypeOf<ServerCapabilities>().toExtend<Out<typeof ServerCapabilitiesSchema>>();
    expectTypeOf<Out<typeof HandoffEnvelopeSchema>>().toExtend<HandoffEnvelope>();
    // The port's list is read-only, which a schema's isn't: its accounts are compared on their own.
    type Envelope = Out<typeof HandoffEnvelopeSchema>;
    expectTypeOf<Omit<HandoffEnvelope, 'accounts'>>().toExtend<Omit<Envelope, 'accounts'>>();
    expectTypeOf<HandoffAccount>().toExtend<Envelope['accounts'][number]>();
    // Stricter than what `ensure` takes: an Xtream account has both halves of its login.
    type Ensured = Parameters<CompanionClient['index']['ensure']>[0];
    expectTypeOf<Out<typeof IndexBuildRequestSchema>>().toExtend<Ensured>();
    expectTypeOf<Out<typeof IndexStatusSchema>>().toExtend<IndexStatus>();
    expectTypeOf<IndexStatus>().toExtend<Out<typeof IndexStatusSchema>>();
    expectTypeOf<Out<typeof SourceSecretsSchema>>().toExtend<SourceSecrets>();
    expectTypeOf<SourceSecrets>().toExtend<Out<typeof SourceSecretsSchema>>();
    expectTypeOf<Out<typeof SearchRequestSchema>>().toExtend<SearchRequest>();
    expectTypeOf<Out<typeof SearchResultsSchema>>().toExtend<SearchResults>();
    // Their lists are read-only in the port, like the envelope's: each field is compared.
    type Request = Out<typeof SearchRequestSchema>;
    expectTypeOf<keyof SearchRequest>().toEqualTypeOf<keyof Request>();
    expectTypeOf<SearchRequest['kinds'][number]>().toEqualTypeOf<Request['kinds'][number]>();
    type Results = Out<typeof SearchResultsSchema>;
    expectTypeOf<keyof SearchResults['groups']>().toEqualTypeOf<keyof Results['groups']>();
    type Hit = NonNullable<Results['groups']['movie']>[number];
    // The genre and the TMDB number are the server's own: no answer brings them to a device.
    expectTypeOf<Exclude<keyof SearchHit, 'genre' | 'tmdbId'>>().toEqualTypeOf<keyof Hit>();
    // An episode is an item too, and never in a catalogue: its kind is refused.
    type Others = 'categoryIds' | 'langTags' | 'kind';
    expectTypeOf<Omit<SearchHit, Others>>().toExtend<Omit<Hit, Others>>();
    // The smart categories' (US-64).
    expectTypeOf<Out<typeof TitlesRequestSchema>>().toExtend<TitlesRequest>();
    expectTypeOf<Out<typeof TitlesPageSchema>>().toExtend<TitlesPage>();
    type Titles = Out<typeof TitlesRequestSchema>;
    expectTypeOf<keyof TitlesRequest>().toEqualTypeOf<keyof Titles>();
    type Where = NonNullable<TitlesRequest['where']>;
    expectTypeOf<keyof Where>().toEqualTypeOf<keyof NonNullable<Titles['where']>>();
    type Page = Out<typeof TitlesPageSchema>;
    expectTypeOf<keyof TitlesPage>().toEqualTypeOf<keyof Page>();
    expectTypeOf<Omit<Hit, 'rank'>>().toEqualTypeOf<Page['items'][number]>();
    expectTypeOf<NonNullable<TitlesPage['genres']>>().toExtend<NonNullable<Page['genres']>>();
    // The rail of films and series (US-74).
    expectTypeOf<Out<typeof ShelvesRequestSchema>>().toExtend<ShelvesRequest>();
    expectTypeOf<keyof ShelvesRequest>().toEqualTypeOf<keyof Out<typeof ShelvesRequestSchema>>();
    type RailWhere = Out<typeof ShelvesRequestSchema>['where'];
    expectTypeOf<keyof ShelvesRequest['where']>().toEqualTypeOf<keyof RailWhere>();
    expectTypeOf<Out<typeof ShelvesSchema>>().toExtend<Shelves>();
    expectTypeOf<keyof Shelves>().toEqualTypeOf<keyof Out<typeof ShelvesSchema>>();
    // The actors (US-75).
    type Asked = Out<typeof CastRequestSchema>;
    expectTypeOf<Asked>().toExtend<CastRequest>();
    expectTypeOf<CastRequest>().toExtend<Asked>();
    type Row = Out<typeof CastSchema>;
    expectTypeOf<Row>().toExtend<Cast>();
    expectTypeOf<keyof Cast>().toEqualTypeOf<keyof Row>();
    expectTypeOf<Cast['people'][number]>().toExtend<Row['people'][number]>();
    expectTypeOf<Out<typeof PersonSchema>>().toExtend<Person>();
    expectTypeOf<Person>().toExtend<Out<typeof PersonSchema>>();
    expectTypeOf<Out<typeof PersonPhotoSchema>>().toExtend<PersonPhoto>();
    expectTypeOf<PersonPhoto>().toExtend<Out<typeof PersonPhotoSchema>>();
    expectTypeOf<Out<typeof PhotoQuerySchema>['size']>().toEqualTypeOf<PhotoSize>();
  });
});

describe('ServerCapabilitiesSchema (CORE-12)', () => {
  it('accepts a capabilities body and drops unknown keys', () => {
    const result = parseWith(ServerCapabilitiesSchema, {
      ...capabilities,
      extra: 1,
      features: { ...capabilities.features, laterFeature: true },
    });
    expect(result).toEqual({ ok: true, value: capabilities });
  });

  it('reads a body without `titles` as a companion that hasn’t the route (US-64)', () => {
    const { titles, ...older } = capabilities.features;
    expect(titles).toBe(false);
    expect(parseWith(ServerCapabilitiesSchema, { ...capabilities, features: older })).toEqual({
      ok: true,
      value: capabilities,
    });
    const features = { ...capabilities.features, titles: true };
    expect(parseWith(ServerCapabilitiesSchema, { ...capabilities, features })).toEqual({
      ok: true,
      value: { ...capabilities, features },
    });
    const wrong = { ...capabilities, features: { ...features, titles: 'yes' } };
    expect(parseWith(ServerCapabilitiesSchema, wrong)).toEqual({
      ok: false,
      error: ['features.titles'],
    });
  });

  it('reads a body without `salonTitles` as a companion that can’t answer Salon’s categories (US-72)', () => {
    // What staging says today: the route of the smart categories, and nothing of the rest.
    const { salonTitles, ...older } = { ...capabilities.features, titles: true };
    expect(salonTitles).toBe(false);
    const read = (features: object) =>
      parseWith(ServerCapabilitiesSchema, { ...capabilities, features });
    expect(read(older)).toMatchObject({
      ok: true,
      value: { features: { titles: true, salonTitles: false } },
    });
    expect(read({ ...older, salonTitles: true })).toMatchObject({
      value: { features: { titles: true, salonTitles: true } },
    });
    expect(read({ ...older, salonTitles: 1 })).toEqual({
      ok: false,
      error: ['features.salonTitles'],
    });
  });

  it('reads a body without `titleOrigins` as a companion that doesn’t know where a title was made (US-74)', () => {
    const { titleOrigins, ...older } = { ...capabilities.features, salonTitles: true };
    expect(titleOrigins).toBe(false);
    const read = (features: object) =>
      parseWith(ServerCapabilitiesSchema, { ...capabilities, features });
    expect(read(older)).toMatchObject({
      ok: true,
      value: { features: { salonTitles: true, titleOrigins: false } },
    });
    expect(read({ ...older, titleOrigins: true })).toMatchObject({
      value: { features: { titleOrigins: true } },
    });
  });

  it('reads a body without `people` as a companion that knows no actor (US-75)', () => {
    const { people, ...older } = { ...capabilities.features, titleOrigins: true };
    expect(people).toBe(false);
    const read = (features: object) =>
      parseWith(ServerCapabilitiesSchema, { ...capabilities, features });
    expect(read(older)).toMatchObject({
      ok: true,
      value: { features: { titleOrigins: true, people: false } },
    });
    expect(read({ ...older, people: true })).toMatchObject({
      value: { features: { people: true } },
    });
  });

  it('accepts a body without app origins', () => {
    const result = parseWith(ServerCapabilitiesSchema, { ...capabilities, appOrigins: {} });
    expect(result.ok).toBe(true);
  });

  it('refuses another API version or a wrong field, naming the field', () => {
    expect(parseWith(ServerCapabilitiesSchema, { ...capabilities, apiVersion: 2 })).toEqual({
      ok: false,
      error: ['apiVersion'],
    });
    const wrong = { ...capabilities, features: { ...capabilities.features, relay: 'no' } };
    expect(parseWith(ServerCapabilitiesSchema, wrong)).toEqual({
      ok: false,
      error: ['features.relay'],
    });
    expect(parseWith(ServerCapabilitiesSchema, '<html>').ok).toBe(false);
    expect(parseWith(ServerCapabilitiesSchema, null).ok).toBe(false);
  });
});

describe('HandoffEnvelopeSchema (ADR-0012 §3)', () => {
  it('accepts an envelope in the phone’s order, and drops unknown keys', () => {
    const url = 'http://provider.example:8080/live/USER/PASS/1.ts';
    const [first, second] = envelope.accounts as readonly object[];
    const result = parseWith(HandoffEnvelopeSchema, {
      ...envelopeOf({ ...first, url }, second),
      later: 1,
    });
    expect(result).toEqual({ ok: true, value: envelope });
  });

  it('holds 1 to 40 accounts', () => {
    const many = (count: number) => envelopeOf(...Array.from({ length: count }, () => account));
    expect(HANDOFF_MAX_ACCOUNTS).toBe(40);
    expect(parseWith(HandoffEnvelopeSchema, many(1)).ok).toBe(true);
    expect(parseWith(HandoffEnvelopeSchema, many(40)).ok).toBe(true);
    for (const count of [0, 41]) {
      expect(parseWith(HandoffEnvelopeSchema, many(count))).toEqual({
        ok: false,
        error: ['accounts'],
      });
    }
  });

  it('refuses version 1, with its one account, and a later one', () => {
    expect(parseWith(HandoffEnvelopeSchema, { v: 1, enc: 'none', account })).toEqual({
      ok: false,
      error: ['v', 'accounts'],
    });
    for (const v of [1, 3, '2']) {
      expect(parseWith(HandoffEnvelopeSchema, { ...envelope, v })).toEqual({
        ok: false,
        error: ['v'],
      });
    }
  });

  it('refuses an encryption it does not know, or a source type', () => {
    expect(parseWith(HandoffEnvelopeSchema, { ...envelope, enc: 'x25519' })).toEqual({
      ok: false,
      error: ['enc'],
    });
    const other = envelopeOf(account, { ...account, sourceType: 'ftp' });
    expect(parseWith(HandoffEnvelopeSchema, other)).toEqual({
      ok: false,
      error: ['accounts.1.sourceType'],
    });
  });

  it('reports only paths on failure, never the secrets it was given', () => {
    const bad = envelopeOf({ ...account, secrets: { username: 'USER', password: 42 } });
    const result = parseWith(HandoffEnvelopeSchema, bad);
    expect(result).toEqual({ ok: false, error: ['accounts.0.secrets.password'] });
    expect(JSON.stringify(result)).not.toContain('USER');
  });

  it('needs the config key, whatever its value', () => {
    const withoutConfig: Record<string, unknown> = { ...account };
    delete withoutConfig['config'];
    expect(parseWith(HandoffEnvelopeSchema, envelopeOf(withoutConfig))).toEqual({
      ok: false,
      error: ['accounts.0.config'],
    });
    expect(parseWith(HandoffEnvelopeSchema, envelopeOf({ ...account, config: null })).ok).toBe(
      true,
    );
  });
});

describe('IndexBuildRequestSchema (CMP-03a)', () => {
  const body = {
    type: 'xtream',
    config: { baseUrl: 'http://provider.example:8080' },
    secrets: { username: 'USER', password: 'PASS' },
  };
  const text = (length: number) => 'x'.repeat(length);

  it('takes what ensure sends, and drops every other key, inside too', () => {
    const result = parseWith(IndexBuildRequestSchema, {
      ...body,
      nickname: text(5_000),
      config: { ...body.config, extra: text(5_000) },
      secrets: { ...body.secrets, token: text(5_000) },
    });
    expect(result).toEqual({ ok: true, value: body });
  });

  it('reads `onceADay` when it is there, and nothing but true (US-72)', () => {
    const asked = { ...body, onceADay: true };
    expect(parseWith(IndexBuildRequestSchema, asked)).toEqual({ ok: true, value: asked });
    for (const onceADay of [false, 1, null]) {
      expect(parseWith(IndexBuildRequestSchema, { ...body, onceADay })).toEqual({
        ok: false,
        error: ['onceADay'],
      });
    }
  });

  it('bounds the length of each string', () => {
    const longest = {
      type: 'xtream',
      config: { baseUrl: text(300) },
      secrets: { username: text(256), password: text(256) },
    };
    expect(parseWith(IndexBuildRequestSchema, longest).ok).toBe(true);
    const longer = {
      type: text(5_000),
      config: { baseUrl: text(301) },
      secrets: { username: text(257), password: text(257) },
    };
    expect(parseWith(IndexBuildRequestSchema, longer)).toEqual({
      ok: false,
      error: ['type', 'config.baseUrl', 'secrets.username', 'secrets.password'],
    });
  });

  it.each([
    ['another source type', { ...body, type: 'stalker' }, ['type']],
    ['no config', { ...body, config: null }, ['config']],
    ['half a login', { ...body, secrets: { username: 'USER' } }, ['secrets.password']],
    [
      'a login that is no text',
      { ...body, secrets: { ...body.secrets, username: 1 } },
      ['secrets.username'],
    ],
  ])('refuses %s, naming the field', (_what, given, error) => {
    expect(parseWith(IndexBuildRequestSchema, given)).toEqual({ ok: false, error });
  });
});

describe('IndexStatusSchema (ADR-0011 §1; CORE-01e)', () => {
  const indexId = '0123456789abcdef0123456789abcdef';
  const counts = { live: 6_000, movie: 71_234, series: 8_573 };
  const refreshing = { indexId, state: 'building', builtAt: 1_798_000_000_000, counts };
  const building = { ...refreshing, step: 'movie' };

  it('reads each state, with the last good build beside it or without', () => {
    for (const status of [
      building,
      { indexId, state: 'building', step: 'categories' },
      { indexId, state: 'ready', builtAt: 1_798_000_000_000, counts },
      { indexId, state: 'failed', error: 'AUTH_REFUSED', builtAt: 1_798_000_000_000, counts },
      { indexId, state: 'failed' },
    ]) {
      expect(parseWith(IndexStatusSchema, status)).toStrictEqual({ ok: true, value: status });
    }
  });

  it('knows every step and every error code', () => {
    for (const step of ['categories', 'live', 'movie', 'series', 'saving']) {
      const status = { indexId, state: 'building', step };
      expect(parseWith(IndexStatusSchema, status)).toStrictEqual({ ok: true, value: status });
    }
    for (const error of ERROR_CODES) {
      const status = { indexId, state: 'failed', error };
      expect(parseWith(IndexStatusSchema, status)).toStrictEqual({ ok: true, value: status });
    }
  });

  const unknown = ['sorting', 'toString', '', 3, null, {}];
  it.each(unknown)('drops a step it does not know (%j), and keeps the rest', (value) => {
    expect(parseWith(IndexStatusSchema, { ...refreshing, step: value })).toStrictEqual({
      ok: true,
      value: refreshing,
    });
  });

  it.each(unknown)(
    'I15 a status whose `error` this app doesn’t know reads as UNKNOWN, not as stopped (%j)',
    (value) => {
      const failed = { indexId, state: 'failed', builtAt: 1_798_000_000_000, counts };
      expect(parseWith(IndexStatusSchema, { ...failed, error: value })).toStrictEqual({
        ok: true,
        value: { ...failed, error: 'UNKNOWN' },
      });
      // Without one, a device stopped the build (CORE-01e).
      expect(parseWith(IndexStatusSchema, failed)).toStrictEqual({ ok: true, value: failed });
    },
  );

  it('drops unknown keys', () => {
    expect(parseWith(IndexStatusSchema, { ...building, etaMs: 9_000 })).toStrictEqual({
      ok: true,
      value: building,
    });
  });

  it.each([
    ['an ID that is not one', { ...building, indexId: '../builds' }, 'indexId'],
    ['no ID', { state: 'ready' }, 'indexId'],
    ['another state', { ...building, state: 'queued' }, 'state'],
    ['a date that is no number', { ...building, builtAt: '2026-12-23' }, 'builtAt'],
    ['a count missing', { ...building, counts: { live: 1, movie: 2 } }, 'counts.series'],
  ])('refuses %s, naming the field', (_, body, field) => {
    expect(parseWith(IndexStatusSchema, body)).toEqual({ ok: false, error: [field] });
  });
});

describe('CategoryPageQuerySchema (CMP-05; ADR-0011 §7)', () => {
  it('reads both numbers from a URL’s text', () => {
    for (const [offset, limit] of [
      ['0', '500'],
      ['35000', '1'],
    ] as const) {
      expect(parseWith(CategoryPageQuerySchema, { offset, limit, more: 'x' })).toEqual({
        ok: true,
        value: { offset: Number(offset), limit: Number(limit) },
      });
    }
  });

  it('refuses anything but a whole number from 0, and from 1 to 500, naming the field', () => {
    for (const offset of [undefined, '', '-1', '1.5', '1e3', ' 1', '1'.repeat(10), ['1', '2']]) {
      const refused = parseWith(CategoryPageQuerySchema, { offset, limit: '500' });
      expect(refused, String(offset)).toEqual({ ok: false, error: ['offset'] });
    }
    for (const limit of [undefined, '0', '501', 'all']) {
      const refused = parseWith(CategoryPageQuerySchema, { offset: '0', limit });
      expect(refused, limit).toEqual({ ok: false, error: ['limit'] });
    }
  });
});

describe('SearchRequestSchema (CMP-03b; ADR-0011 §2)', () => {
  const request = {
    q: 'le phare',
    kinds: ['live', 'movie', 'series'],
    excludeCategoryIds: { live: ['1', '2'], movie: [] },
    includeAdultItems: false,
    limitPerKind: 50,
  };
  const queryOf = (q: string) => {
    const result = parseWith(SearchRequestSchema, { ...request, q });
    return result.ok ? result.value.q : result.error;
  };

  it('takes what search sends, as it is, and drops every other key', () => {
    for (const given of [
      request,
      { ...request, q: '', kinds: [], excludeCategoryIds: {}, includeAdultItems: true },
    ]) {
      expect(parseWith(SearchRequestSchema, { ...given, nickname: 'Salon' })).toStrictEqual({
        ok: true,
        value: given,
      });
    }
    const more = { ...request.excludeCategoryIds, radio: ['3'] };
    expect(parseWith(SearchRequestSchema, { ...request, excludeCategoryIds: more })).toStrictEqual({
      ok: true,
      value: request,
    });
  });

  it('refuses a query of more than 100 characters', () => {
    expect(SEARCH_LIMITS).toEqual({ letters: 100, words: 16, perKind: 50 });
    const longest = 'x'.repeat(100);
    expect(queryOf(longest)).toBe(longest);
    expect(queryOf(`${longest}x`)).toEqual(['q']);
  });

  it('leaves out what follows the 16th word, counted as the search does', () => {
    const letters = 'abcdefghijklmnop'.split('');
    const sixteen = letters.join('  ');
    expect(queryOf(sixteen)).toBe(sixteen);
    expect(queryOf(`${sixteen} q`)).toBe(letters.join(' '));
    // Fifty words without a space.
    expect(queryOf('a.'.repeat(50))).toBe('a '.repeat(16).trim());
  });

  it('has no limit of its own for the number of categories', () => {
    const live = Array.from({ length: 6_000 }, (_, at) => `${1_000_000 + at}`);
    const given = { ...request, excludeCategoryIds: { live } };
    expect(parseWith(SearchRequestSchema, given)).toEqual({ ok: true, value: given });
  });

  it.each([
    ['no query', { q: undefined }, 'q'],
    ['a query that is no text', { q: ['phare'] }, 'q'],
    ['another kind', { kinds: ['live', 'radio'] }, 'kinds'],
    ['more kinds than there are', { kinds: ['live', 'live', 'live', 'live'] }, 'kinds'],
    ['one kind outside a list', { kinds: 'live' }, 'kinds'],
    ['no exclusions', { excludeCategoryIds: undefined }, 'excludeCategoryIds'],
    ['a list that is none', { excludeCategoryIds: { movie: '1' } }, 'excludeCategoryIds.movie'],
    [
      'an ID that is longer than a source’s can be',
      { excludeCategoryIds: { live: ['1'], series: ['x'.repeat(65)] } },
      'excludeCategoryIds.series',
    ],
    ['no word on adult items', { includeAdultItems: undefined }, 'includeAdultItems'],
    ['no limit', { limitPerKind: undefined }, 'limitPerKind'],
    ['a limit of none', { limitPerKind: 0 }, 'limitPerKind'],
    ['a limit above 50', { limitPerKind: 51 }, 'limitPerKind'],
    ['half a title', { limitPerKind: 1.5 }, 'limitPerKind'],
  ])('refuses %s, naming the field', (_, wrong, field) => {
    const result = parseWith(SearchRequestSchema, { ...request, ...wrong });
    expect(result).toEqual({ ok: false, error: [field] });
  });

  it('names a list once, however many of its entries are wrong', () => {
    const movie = Array.from({ length: 30_000 }, () => 0);
    const result = parseWith(SearchRequestSchema, { ...request, excludeCategoryIds: { movie } });
    expect(result).toEqual({ ok: false, error: ['excludeCategoryIds.movie'] });
  });
});

describe('SearchResultsSchema (CMP-03b; ADR-0019 §5)', () => {
  const film = {
    kind: 'movie',
    id: '7',
    name: 'FR - Le Phare Gris (2024)',
    title: 'Le Phare Gris',
    year: 2024,
    image: 'http://images.example/7.png',
    rating: 7.5,
    addedAt: 1_798_000_000_000,
    categoryIds: ['1', '12'],
    container: 'mkv',
    adult: true,
    langTags: ['fr'],
    rank: 0,
  };
  const channel = {
    kind: 'live',
    id: '8',
    name: 'Brivo Un',
    title: 'Brivo Un',
    categoryIds: [],
    num: 3,
    epgChannelId: 'brivo.example',
    archiveDays: 7,
    langTags: [],
    rank: 3,
  };

  it('reads a full answer and one of the cached categories', () => {
    for (const results of [
      { scope: 'full', groups: { live: [channel], movie: [film], series: [] } },
      { scope: 'cached-only', groups: {} },
    ]) {
      expect(parseWith(SearchResultsSchema, results)).toStrictEqual({ ok: true, value: results });
    }
  });

  it('drops unknown keys, and a language tag this build does not know', () => {
    const later = { ...film, langTags: ['xx', 'fr'], score: 3 };
    const results = { scope: 'full', groups: { movie: [later], radio: [film] }, tookMs: 5 };
    expect(parseWith(SearchResultsSchema, results)).toStrictEqual({
      ok: true,
      value: { scope: 'full', groups: { movie: [film] } },
    });
  });

  it('refuses a title without its ID or its rank, naming the field', () => {
    const broken = [
      { ...film, id: 7 },
      { ...film, rank: undefined },
    ];
    const results = { scope: 'full', groups: { movie: [film, ...broken] } };
    const error = ['groups.movie.1.id', 'groups.movie.2.rank'];
    expect(parseWith(SearchResultsSchema, results)).toEqual({ ok: false, error });
  });
});

describe('TitlesRequestSchema (US-64; ADR-0011 §2)', () => {
  const request = {
    kind: 'movie',
    where: { ratingMin: 7, yearFrom: 2023, yearTo: 2026, languages: ['fr'], genres: ['comedy'] },
    excludeCategoryIds: ['1', '2'],
    includeAdultItems: false,
    offset: 0,
    limit: 100,
  };
  const errorOf = (given: unknown) => {
    const result = parseWith(TitlesRequestSchema, given);
    return result.ok ? [] : result.error;
  };

  it('takes a filter as an index is asked it, and one without a condition', () => {
    for (const given of [
      request,
      { ...request, kind: 'series', where: {}, excludeCategoryIds: [], offset: 13_200, limit: 1 },
    ]) {
      expect(parseWith(TitlesRequestSchema, given)).toStrictEqual({ ok: true, value: given });
    }
  });

  it('takes each preset', () => {
    const presets = (['fr', 'ar', 'en'] as const).flatMap((language) =>
      presetsFor({ audio: [language], shown: ['fr', 'ar', 'en'] }),
    );
    expect(new Set(presets.map(({ id }) => id)).size).toBe(7);
    for (const { id, filter } of presets) {
      const given = { ...request, kind: filter.kind, where: whereOf(filter, 2026) };
      expect(errorOf(given), id).toEqual([]);
    }
  });

  it('has no limit of its own for the number of categories', () => {
    const excludeCategoryIds = Array.from({ length: 6_000 }, (_, at) => `${1_000_000 + at}`);
    expect(errorOf({ ...request, excludeCategoryIds })).toEqual([]);
  });

  it('refuses a condition it doesn’t know: the answer would be another filter’s', () => {
    expect(errorOf({ ...request, where: { ratingMin: 7, quality: '4k' } })).toEqual([
      'where.quality',
    ]);
    expect(errorOf({ ...request, sort: 'rating' })).toEqual(['sort']);
  });

  it.each([
    ['channels', { kind: 'live' }, 'kind'],
    ['no word on a filter', { where: undefined }, 'where'],
    ['half a point', { where: { ratingMin: 7.5 } }, 'where.ratingMin'],
    ['a rating that no title is believed to have', { where: { ratingMin: 10 } }, 'where.ratingMin'],
    ['years that move', { where: { yearFrom: { last: 3 } } }, 'where.yearFrom'],
    ['a year that no title has', { where: { yearTo: 20_260 } }, 'where.yearTo'],
    ['an empty list', { where: { languages: [] } }, 'where.languages'],
    ['a language that is none', { where: { languages: ['fr', 'other'] } }, 'where.languages'],
    ['a genre that nobody knows', { where: { genres: ['talk'] } }, 'where.genres'],
    ['a genre outside a list', { where: { genres: 'comedy' } }, 'where.genres'],
    ['categories by kind', { excludeCategoryIds: { movie: ['1'] } }, 'excludeCategoryIds'],
    [
      'an ID longer than a source’s',
      { excludeCategoryIds: ['x'.repeat(65)] },
      'excludeCategoryIds',
    ],
    ['no word on adult items', { includeAdultItems: undefined }, 'includeAdultItems'],
    ['a place before the first', { offset: -1 }, 'offset'],
    ['half a title', { offset: 0.5 }, 'offset'],
    ['a page of none', { limit: 0 }, 'limit'],
    ['a page above 100', { limit: 101 }, 'limit'],
  ])('refuses %s, naming the field', (_, wrong, field) => {
    expect(errorOf({ ...request, ...wrong })).toEqual([field]);
  });

  it('names a list once, however many of its entries are wrong', () => {
    const genres = Array.from({ length: 10_000 }, () => 'talk');
    expect(errorOf({ ...request, where: { genres } })).toEqual(['where.genres']);
  });
});

describe('TitlesRequestSchema: what Salon’s own categories ask (US-72; ADR-0024 §6)', () => {
  const request = {
    kind: 'movie',
    where: { languages: ['fr'], genres: ['action'] },
    alsoIn: ['7', '12'],
    excludeCategoryIds: ['1'],
    includeAdultItems: false,
    offset: 0,
    limit: 100,
  };
  const read = (more: object) => parseWith(TitlesRequestSchema, { ...request, ...more });
  const idsOf = (count: number, first = 1_000_000) =>
    Array.from({ length: count }, (_, at) => String(first + at));

  it.each<[string, object]>([
    ['a language and a genre, and the lists that say it', {}],
    ['a language where no list says the theme', { alsoIn: [] }],
    ['a theme that only names say: those lists and no other title', { where: null }],
    ['a language not said', { where: { genres: ['action'] }, unsaid: true }],
    ['a year with its genres', { where: { yearFrom: 2026, yearTo: 2026 }, countGenres: true }],
    ['its next page, which counts nothing', { offset: 100, countGenres: false }],
    [
      'the adult entry: its lists, and the titles marked adult in the others',
      { where: null, alsoMarkedAdult: true, includeAdultItems: true },
    ],
    // No title can be in the answer, and an empty page says so.
    ['nothing at all', { where: null, alsoIn: [] }],
  ])('takes %s, as it is', (_, more) => {
    expect(read(more)).toStrictEqual({ ok: true, value: { ...request, ...more } });
  });

  it('takes 1,000 categories, and not one more', () => {
    expect(read({ alsoIn: idsOf(1_000) }).ok).toBe(true);
    expect(read({ alsoIn: idsOf(1_001) })).toEqual({ ok: false, error: ['alsoIn'] });
  });

  it.each<[string, object, string]>([
    ['categories that aren’t a list', { alsoIn: '7' }, 'alsoIn'],
    ['an ID that is a number', { alsoIn: [7] }, 'alsoIn'],
    ['an ID longer than a source’s', { alsoIn: ['x'.repeat(65)] }, 'alsoIn'],
    ['null for no categories', { alsoIn: null }, 'alsoIn'],
    ['a language said', { unsaid: false }, 'unsaid'],
    ['no marked titles', { alsoMarkedAdult: false }, 'alsoMarkedAdult'],
    ['the genres to count', { countGenres: ['comedy'] }, 'countGenres'],
    ['a condition inside `where`', { where: { unsaid: true } }, 'where.unsaid'],
    ['a part that nobody knows', { alsoNamed: ['Comedy'] }, 'alsoNamed'],
  ])('refuses %s, naming the field once', (_, wrong, field) => {
    expect(read(wrong)).toEqual({ ok: false, error: [field] });
  });
});

describe('TitlesRequestSchema: what the rail of films and series asks (US-74; ADR-0024 §6.1)', () => {
  const request = {
    ...{ kind: 'movie', where: { origins: ['ar'] }, excludeCategoryIds: ['1'] },
    ...{ includeAdultItems: false, offset: 0, limit: 100 },
  };
  const read = (more: object) => parseWith(TitlesRequestSchema, { ...request, ...more });

  it.each<[string, object]>([
    ['a group and a year', { where: { origins: ['asian'], yearFrom: 2026, yearTo: 2026 } }],
    ['a group and a decade', { where: { origins: ['fr'], yearFrom: 2010, yearTo: 2019 } }],
    ['a region', { where: { origins: ['ar'], regions: ['egypt'], yearFrom: 2024, yearTo: 2024 } }],
    ['where nobody says the origin', { where: { origins: ['unsaid'] } }],
    ['where nobody knows the year', { where: { origins: ['ar'], undated: true } }],
    ['the Top 500 of every group', { where: {}, order: 'top' }],
    [
      'that of one, with filters',
      { where: { origins: ['en'], languages: ['fr'], genres: ['comedy'] }, order: 'top' },
    ],
  ])('takes %s, as it is', (_, more) => {
    expect(read(more)).toStrictEqual({ ok: true, value: { ...request, ...more } });
  });

  it.each<[string, object, string]>([
    ['a group that nobody knows', { where: { origins: ['ar', 'klingon'] } }, 'where.origins'],
    ['no group', { where: { origins: [] } }, 'where.origins'],
    ['a region that is none of ours', { where: { regions: ['elsewhere'] } }, 'where.regions'],
    ['a year that is known', { where: { undated: false } }, 'where.undated'],
    ['no year beside one', { where: { undated: true, yearFrom: 2026 } }, 'where'],
    ['another order', { order: 'newest' }, 'order'],
    ['a region outside `where`', { regions: ['egypt'] }, 'regions'],
  ])('refuses %s, naming the field', (_, wrong, field) => {
    expect(read(wrong)).toEqual({ ok: false, error: [field] });
  });
});

describe('ShelvesRequestSchema (US-74; ADR-0024 §6.1)', () => {
  const request = { kind: 'series', where: {}, excludeCategoryIds: [], includeAdultItems: false };
  const read = (more: object) => parseWith(ShelvesRequestSchema, { ...request, ...more });

  it.each<[string, object]>([
    ['a rail without a filter', {}],
    ['one with its three filters', { where: { ratingMin: 7, languages: ['ar'], genres: ['war'] } }],
    [
      'one of a household that shows adult titles',
      { includeAdultItems: true, countMarkedAdult: true },
    ],
  ])('takes %s, as it is', (_, more) => {
    expect(read(more)).toStrictEqual({ ok: true, value: { ...request, ...more } });
  });

  it.each<[string, object, string]>([
    ['a year: the answer has them all', { where: { yearFrom: 2026 } }, 'where.yearFrom'],
    ['a group: the answer has them all', { where: { origins: ['ar'] } }, 'where.origins'],
    ['channels', { kind: 'live' }, 'kind'],
    ['a second index', { indexId: 'b'.repeat(64) }, 'indexId'],
    ['no count of marked titles', { countMarkedAdult: false }, 'countMarkedAdult'],
  ])('refuses %s, naming the field', (_, wrong, field) => {
    expect(read(wrong)).toEqual({ ok: false, error: [field] });
  });
});

describe('ShelvesSchema (US-74)', () => {
  const answer = {
    isSorted: true,
    builtAt: 1_798_000_000_000,
    filledAt: 1_798_000_600_000,
    shelves: [
      { origin: 'ar', years: { '1994': 2, '2026': 120 }, undated: 3, scored: 41 },
      { origin: 'ar', region: 'egypt', years: { '2026': 70 } },
      { origin: 'unsaid', years: {}, undated: 9 },
    ],
    languages: { ar: 130, sub: 12 },
    markedAdult: 4,
  };
  const read = (more: object) => parseWith(ShelvesSchema, { ...answer, ...more });

  it('reads an answer, and one of an index that has nothing', () => {
    expect(read({})).toStrictEqual({ ok: true, value: answer });
    const nothing = { isSorted: false, builtAt: 1, shelves: [], languages: {} };
    expect(parseWith(ShelvesSchema, nothing)).toStrictEqual({ ok: true, value: nothing });
  });

  it('leaves out what a later companion may say: it has no word for it, and the rest stands', () => {
    const shelves = [
      ...answer.shelves,
      { origin: 'nordic', years: { '2026': 1 } },
      // Never read as all the Arabic films.
      { origin: 'ar', region: 'maghreb', years: { '2026': 8 } },
    ].map((shelf) => ({ ...shelf, actors: 12 }));
    const languages = { ...answer.languages, 'dub-fr': 3 };
    expect(read({ shelves, languages, cast: true })).toStrictEqual({ ok: true, value: answer });
  });

  it.each<[string, object, string]>([
    ['no word on the film database', { isSorted: undefined }, 'isSorted'],
    [
      'a year that is none',
      { shelves: [{ origin: 'ar', years: { '26': 1 } }] },
      'shelves.0.years.26',
    ],
    ['a writing without a date', { filledAt: 'today' }, 'filledAt'],
    ['a count that is none', { languages: { ar: 'many' } }, 'languages.ar'],
  ])('refuses %s, naming the field', (_, wrong, field) => {
    expect(read(wrong)).toEqual({ ok: false, error: [field] });
  });
});

describe('TitlesPageSchema (US-64)', () => {
  const film = {
    kind: 'movie',
    id: '7',
    name: 'FR - Le Phare Gris (2024)',
    title: 'Le Phare Gris',
    year: 2024,
    rating: 7.5,
    addedAt: 1_798_000_000_000,
    categoryIds: ['1', '12'],
    langTags: ['fr'],
  };
  const page = { items: [film], total: 356, builtAt: 1_798_000_000_000 };

  it('reads a page, and one that has nothing', () => {
    for (const given of [page, { ...page, items: [], total: 0 }]) {
      expect(parseWith(TitlesPageSchema, given)).toStrictEqual({ ok: true, value: given });
    }
  });

  it('drops unknown keys and tags, a genre and a TMDB number: no device keeps one', () => {
    const servers = { genre: 'Comedy', tmdbId: 2_000_000_001 };
    const later = { ...film, langTags: ['xx', 'fr'], ...servers, rank: 0 };
    expect(parseWith(TitlesPageSchema, { ...page, items: [later], tookMs: 5 })).toStrictEqual({
      ok: true,
      value: page,
    });
  });

  it('reads how many titles each genre has, and drops a genre this build doesn’t know (US-72)', () => {
    const genres = { comedy: 120, 'science-fiction': 0 };
    for (const [given, value] of [
      [genres, genres],
      [{ ...genres, cooking: 4 }, genres],
      [{}, {}],
    ]) {
      expect(parseWith(TitlesPageSchema, { ...page, genres: given })).toStrictEqual({
        ok: true,
        value: { ...page, genres: value },
      });
    }
  });

  it('reads the scores that put several accounts in one order (US-74), and none for no title', () => {
    const top = { ...page, items: [film, { ...film, id: '8' }], scores: [812, 640] };
    expect(parseWith(TitlesPageSchema, top)).toStrictEqual({ ok: true, value: top });
    for (const scores of [[812], [812, 640, 3]]) {
      expect(parseWith(TitlesPageSchema, { ...top, scores })).toEqual({
        ok: false,
        error: ['scores'],
      });
    }
  });

  it.each([
    ['a title without its ID', { items: [film, { ...film, id: undefined }] }, 'items.1.id'],
    ['a count that is none', { genres: { comedy: 'many' } }, 'genres.comedy'],
    ['no total', { total: undefined }, 'total'],
    ['no time of the build', { builtAt: undefined }, 'builtAt'],
  ])('refuses %s, naming the field', (_, wrong, field) => {
    const result = parseWith(TitlesPageSchema, { ...page, ...wrong });
    expect(result).toEqual({ ok: false, error: [field] });
  });
});

describe('what an actor’s page asks (US-75; ADR-0024 §9.2)', () => {
  const PERSON = '0123456789abcdef0123456789abcdef';
  const request = {
    ...{ kind: 'movie', where: { person: PERSON }, order: 'year', excludeCategoryIds: ['1'] },
    ...{ includeAdultItems: false, offset: 0, limit: 100 },
  };
  const page = { items: [], total: 0, builtAt: 1_798_000_000_000 };

  it('the titles with somebody, the newest first, go as they are', () => {
    for (const where of [{ person: PERSON }, { person: PERSON, genres: ['comedy'] }, {}]) {
      const given = { ...request, where };
      expect(parseWith(TitlesRequestSchema, given)).toStrictEqual({ ok: true, value: given });
    }
  });

  it.each(['287', '', PERSON.toUpperCase(), `${PERSON}0`, 287, null])(
    'refuses %j as somebody: the film database’s number is none of ours',
    (person) => {
      expect(parseWith(TitlesRequestSchema, { ...request, where: { person } })).toEqual({
        ok: false,
        error: ['where.person'],
      });
    },
  );

  it('a rail can’t ask for somebody: no such number is counted', () => {
    const rail = { kind: 'movie', where: { person: PERSON }, excludeCategoryIds: [] };
    expect(parseWith(ShelvesRequestSchema, { ...rail, includeAdultItems: false })).toEqual({
      ok: false,
      error: ['where.person'],
    });
  });

  it('"nobody can tell yet" is read, and anything else in its place refused', () => {
    const unsaid = { ...page, isSorted: false };
    expect(parseWith(TitlesPageSchema, unsaid)).toStrictEqual({ ok: true, value: unsaid });
    expect(parseWith(CastSchema, { people: [], isSorted: false })).toStrictEqual({
      ok: true,
      value: { people: [], isSorted: false },
    });
    for (const isSorted of [true, 'no']) {
      const wrong = { ok: false, error: ['isSorted'] };
      expect(parseWith(TitlesPageSchema, { ...page, isSorted })).toEqual(wrong);
      expect(parseWith(CastSchema, { people: [], isSorted })).toEqual(wrong);
    }
  });

  it.each<[string, object, string]>([
    ['another kind', { kind: 'live' }, 'kind'],
    ['no title', { itemId: '' }, 'itemId'],
    ['an ID that no title has', { itemId: 'x'.repeat(65) }, 'itemId'],
    ['a part of a newer Salon', { crew: true }, 'crew'],
  ])('a question about one title refuses %s, naming the field', (_, wrong, field) => {
    const asked = { kind: 'series', itemId: '41' };
    expect(parseWith(CastRequestSchema, asked)).toStrictEqual({ ok: true, value: asked });
    expect(parseWith(CastRequestSchema, { ...asked, ...wrong })).toEqual({
      ok: false,
      error: [field],
    });
  });

  it('reads the people of a title, and drops what a later companion says more of them', () => {
    const people = [
      { person: PERSON, name: 'Théo Marchelin', role: 'Le capitaine Brenn', hasPhoto: true },
      { person: PERSON.replace('0', 'f'), name: 'سمير الورداني', hasPhoto: false },
    ];
    const given = { people: people.map((one) => ({ ...one, tmdbId: 2_000_000_001 })) };
    expect(parseWith(CastSchema, given)).toStrictEqual({ ok: true, value: { people } });
    const [first, second] = people;
    expect(parseWith(CastSchema, { people: [first, { ...second, person: '287' }] })).toEqual({
      ok: false,
      error: ['people.1.person'],
    });
  });

  it('a photo is a picture in base64, and nothing else can become its address', () => {
    const photo = { type: 'image/jpeg', data: 'cGhvdG8=' };
    expect(parseWith(PersonPhotoSchema, photo)).toStrictEqual({ ok: true, value: photo });
    for (const [wrong, field] of [
      [{ type: 'image/svg+xml' }, 'type'],
      [{ type: 'text/html' }, 'type'],
      [{ data: '' }, 'data'],
      [{ data: 'cGhv"><p>' }, 'data'],
    ] as const) {
      expect(parseWith(PersonPhotoSchema, { ...photo, ...wrong })).toEqual({
        ok: false,
        error: [field],
      });
    }
  });
});
