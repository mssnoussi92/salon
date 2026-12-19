// The Xtream provider's details, now/next and stream URLs (CORE-04c) on the fixture panel: every
// detail and short-EPG fixture of QA-01b, one test per quirk they carry (US-55 AC6), QA-04's
// synthetic details, the request policies through the real RequestScheduler (CORE-06), the stream
// URLs against the panel's stream routes, and the listAllItems role guard (ADR-0004 §5).
// Placeholders only (AGENTS.md rule 2).
import type {
  AppError,
  ItemSummary,
  MovieDetail,
  Programme,
  SeriesDetail,
} from '@salon/core/domain';
import type { PlaybackSource, PlayTarget, SourceProvider } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_IDS,
  FIXTURE_ORIGIN,
  FIXTURE_PASSWORD,
  FIXTURE_STREAM_ORIGIN,
  FIXTURE_USERNAME,
} from './constants.ts';
import { S, collect, dataPartial, failureOf, flush, setupProvider } from './harness.ts';
import {
  XTREAM_FIXTURES,
  type EpgExpectation,
  type MovieExpectation,
  type SeriesExpectation,
  type XtreamQuirk,
} from './manifest.ts';

const setup = setupProvider;

// The optional members of the port, called as the data runtime calls them.
async function movieDetail(provider: SourceProvider, id: string): Promise<MovieDetail> {
  const detail = await provider.getMovieDetail?.(id);
  if (detail === undefined) throw new Error('no getMovieDetail');
  return detail;
}

async function seriesDetail(provider: SourceProvider, id: string): Promise<SeriesDetail> {
  const detail = await provider.getSeriesDetail?.(id);
  if (detail === undefined) throw new Error('no getSeriesDetail');
  return detail;
}

async function nowNext(provider: SourceProvider, item: ItemSummary): Promise<Programme[]> {
  const programmes = await provider.getNowNext?.(item);
  if (programmes === undefined) throw new Error('no getNowNext');
  return programmes;
}

const film = (id: string): Promise<MovieDetail> => movieDetail(setup().provider, id);
const show = (id: string): Promise<SeriesDetail> => seriesDetail(setup().provider, id);
const channel = (id: string): ItemSummary => ({
  kind: 'live',
  id,
  name: 'Example Channel',
  title: 'Example Channel',
  categoryIds: [FIXTURE_IDS.liveCategory],
});
const epg = (id: string): Promise<Programme[]> => nowNext(setup().provider, channel(id));

function byId<T extends { readonly id: string }>(list: readonly T[], id: string): T {
  const found = list.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
}

const MOVIE_CASES = XTREAM_FIXTURES.flatMap((f) =>
  f.expect.kind === 'movie' ? [{ path: f.path, id: f.id ?? '', expected: f.expect }] : [],
) satisfies { path: string; id: string; expected: MovieExpectation }[];
const SERIES_CASES = XTREAM_FIXTURES.flatMap((f) =>
  f.expect.kind === 'series' ? [{ path: f.path, id: f.id ?? '', expected: f.expect }] : [],
) satisfies { path: string; id: string; expected: SeriesExpectation }[];
const EPG_CASES = XTREAM_FIXTURES.flatMap((f) =>
  f.expect.kind === 'epg' ? [{ path: f.path, id: f.id ?? '', expected: f.expect }] : [],
) satisfies { path: string; id: string; expected: EpgExpectation }[];

const DETAIL_KEYS = [
  'id',
  'summary',
  'plot',
  'genre',
  'durationSec',
  'cast',
  'director',
  'backdrop',
  'releaseDate',
  'codecs',
  'tags',
];
const SERIES_KEYS = ['id', 'summary', 'plot', 'backdrop', 'seasons', 'episodes', 'fetchedAt'];
const EPISODE_KEYS = [
  'id',
  'seriesId',
  'season',
  'number',
  'title',
  'container',
  'durationSec',
  'plot',
  'image',
  'codecs',
];
const ITEM_KEYS = [
  'kind',
  'id',
  'name',
  'title',
  'year',
  'image',
  'rating',
  'addedAt',
  'categoryIds',
  'container',
  'adult',
];
const PROGRAMME_KEYS = ['channelId', 'title', 'description', 'start', 'end'];
const CODEC_KEYS = ['video', 'audio', 'audioChannels'];
const foreignKeys = (objects: readonly object[], known: readonly string[]): string[] =>
  objects.flatMap((object) => Object.keys(object).filter((key) => !known.includes(key)));

/**
 * One check per quirk a detail or short-EPG fixture carries (US-55 AC6: "Each quirk has an
 * automated test with sample data"). The account, list and error quirks are in provider.test.ts.
 * Built by a function, so `vitest/no-standalone-expect` sees the expects inside one.
 */
function quirkChecks(): Partial<Record<XtreamQuirk, () => Promise<void>>> {
  return {
    'duplicate-fields': async () => {
      // `plot` empty: `description`; no `cast`: `actors`; `release_date` empty: `releasedate`.
      expect(await film('92003')).toMatchObject({
        plot: 'The description is used when the plot is empty.',
        cast: 'Example Person',
        releaseDate: '2019-02-03',
      });
      expect(await film('92001')).toMatchObject({
        plot: 'An example plot.',
        cast: 'Example Person, Other Example Person',
        releaseDate: '2021-06-01',
      });
      // Series: `release_date` and `releaseDate` give the year.
      expect((await show('93001')).summary?.year).toBe(2022);
    },
    'empty-object-as-array': async () => {
      // `info: []`: the detail is what movie_data says.
      expect(await film('92002')).toStrictEqual({
        id: '92002',
        tags: [],
        summary: {
          kind: 'movie',
          id: '92002',
          name: 'Example Film Two',
          title: 'Example Film Two',
          year: 2019,
          addedAt: 1_764_547_200 * S,
          categoryIds: ['9201'],
          container: 'mp4',
        },
      });
      // `video: []`, `audio: []`, `backdrop_path: []`.
      const three = await film('92003');
      expect(['codecs', 'backdrop'].filter((key) => key in three)).toStrictEqual([]);
      // An episode's `info: []`.
      const two = byId((await show('93001')).episodes, '94002');
      expect(['durationSec', 'plot', 'image', 'codecs'].filter((key) => key in two)).toStrictEqual(
        [],
      );
      // Everything `[]`: no season, no episode, no summary.
      const four = await show('93004');
      expect(Object.keys(four).sort()).toStrictEqual(['episodes', 'fetchedAt', 'id', 'seasons']);
      expect([four.seasons, four.episodes]).toStrictEqual([[], []]);
    },
    'mixed-id-types': async () => {
      expect((await film('92002')).summary?.categoryIds).toStrictEqual(['9201']);
      const one = await show('93001');
      expect(one.episodes.map((e) => e.id)).toStrictEqual(['94001', '94002', '94004', '94005']);
      expect((await show('93006')).summary?.categoryIds).toStrictEqual(['9301']);
    },
    'numbers-as-strings': async () => {
      expect(await film('92003')).toMatchObject({ durationSec: 5400, summary: { rating: 6.5 } });
      const one = await show('93001');
      expect(byId(one.episodes, '94002')).toMatchObject({ season: 1, number: 2 });
      expect(byId(one.episodes, '94004').durationSec).toBe(2580);
      expect(one.seasons.map((s) => s.number)).toStrictEqual([1, 2]);
      expect((await epg(FIXTURE_IDS.epgChannel))[0]?.start).toBe(1_796_713_200 * S);
    },
    'empty-strings': async () => {
      const three = await film('92003');
      expect(['director', 'genre'].map((key) => key in three)).toStrictEqual([false, true]);
      // `cover_big` empty: `movie_image`; `added` empty: no date.
      expect(three.summary?.image).toBe('http://images.example/poster/92003.jpg');
      expect(three.summary !== undefined && 'addedAt' in three.summary).toBe(false);
    },
    'unknown-fields': async () => {
      const films = await Promise.all(['92001', '92003', '92005'].map(film));
      expect(foreignKeys(films, DETAIL_KEYS)).toStrictEqual([]);
      const summaries = films.flatMap((d) => (d.summary === undefined ? [] : [d.summary]));
      expect(foreignKeys(summaries, ITEM_KEYS)).toStrictEqual([]);
      const codecs = films.flatMap((d) => (d.codecs === undefined ? [] : [d.codecs]));
      expect(foreignKeys(codecs, CODEC_KEYS)).toStrictEqual([]);
      const one = await show('93001');
      expect(foreignKeys([one], SERIES_KEYS)).toStrictEqual([]);
      expect(foreignKeys(one.episodes, EPISODE_KEYS)).toStrictEqual([]);
      expect(foreignKeys(await epg(FIXTURE_IDS.epgChannel), PROGRAMME_KEYS)).toStrictEqual([]);
    },
    'cover-art-codec': async () => {
      // The first video stream is a png picture: no video codec, the audio kept (docs/09 §2.6).
      expect((await film('92005')).codecs).toStrictEqual({ audio: 'eac3', audioChannels: 6 });
      expect((await film('92001')).codecs).toStrictEqual({
        video: 'h264',
        audio: 'aac',
        audioChannels: 2,
      });
    },
    'direct-source': async () => {
      // `direct_source` is filled on 92005 and 94004: neither the field nor its URL is kept.
      const text = JSON.stringify([await film('92005'), await show('93001')]);
      expect(text).not.toContain('direct_source');
      expect(text).not.toContain('/direct/');
      expect(text).not.toContain('edge.provider.example');
    },
    'episodes-as-object': async () => {
      const one = await show('93001');
      expect(one.seasons).toStrictEqual([
        { number: 1, name: 'Season 1' },
        { number: 2, name: 'Season 2' },
      ]);
      expect(byId(one.episodes, '94001')).toStrictEqual({
        id: '94001',
        seriesId: '93001',
        season: 1,
        number: 1,
        title: 'Example Series One S01E01',
        container: 'mkv',
        durationSec: 2700,
        plot: 'An example episode plot.',
        image: 'http://images.example/still/94001.jpg',
        codecs: { video: 'h264', audio: 'aac', audioChannels: 2 },
      });
      expect(byId(one.episodes, '94005').codecs).toStrictEqual({
        video: 'hevc',
        audio: 'eac3',
        audioChannels: 6,
      });
    },
    'episodes-as-array': async () => {
      const three = await show(FIXTURE_IDS.seriesEpisodesArray);
      expect(three.episodes.map((e) => [e.id, e.season, e.number])).toStrictEqual([
        ['94101', 0, 1],
        ['94102', 1, 1],
        ['94103', 1, 2],
        ['94104', 2, 1],
      ]);
    },
    'seasons-incomplete': async () => {
      // `seasons` empty, or naming season 1 only: seasons come from `episodes`.
      expect((await show('93003')).seasons).toStrictEqual([
        { number: 0 },
        { number: 1 },
        { number: 2 },
      ]);
      const six = await show('93006');
      expect(six.seasons).toStrictEqual([{ number: 1, name: 'Season 1' }, { number: 3 }]);
      // 94202 has no `season` of its own: the key says 3.
      expect(byId(six.episodes, '94202').season).toBe(3);
    },
    'malformed-items': async () => {
      const { log, provider } = setup();
      expect((await seriesDetail(provider, '93001')).episodes).toHaveLength(4);
      expect(dataPartial(log)).toStrictEqual([
        {
          code: 'DATA_PARTIAL',
          op: 'load-detail',
          endpoint: 'get_series_info',
          kind: 'series',
          id: '93001',
          entries: 5,
          skipped: 1,
        },
      ]);
    },
    'null-and-missing': async () => {
      const six = await show('93006');
      // `cast`, `director`, `genre`, `releaseDate` empty; `backdrop_path` empty.
      expect(six.summary).toStrictEqual({
        kind: 'series',
        id: '93006',
        name: 'مسلسل مثال | Example Series Six',
        title: 'مسلسل مثال | Example Series Six',
        image: 'http://images.example/cover/93006.jpg',
        rating: 7,
        categoryIds: ['9301'],
      });
      expect('backdrop' in six).toBe(false);
      expect(byId(six.episodes, '94201').plot).toBe('حلقة مثال.');
    },
    'base64-epg': async () => {
      const programmes = await epg(FIXTURE_IDS.epgChannel);
      expect(programmes.map((p) => p.description)).toStrictEqual([
        'An example programme.',
        'Résumé : déjà vu, ça !',
        'وصف البرنامج',
        undefined,
        'Example Late Show',
      ]);
      // UTF-8, not `atob`'s Latin-1: no "Ã©".
      expect(JSON.stringify(programmes)).not.toContain('Ã');
    },
    'epg-time-strings': async () => {
      // `start` "2026-12-08 08:00:00" is the server's local time; the timestamp is 07:00 UTC.
      const [first] = await epg(FIXTURE_IDS.epgChannel);
      expect(first?.start).toBe(Date.UTC(2026, 11, 8, 7));
      expect(first?.end).toBe(Date.UTC(2026, 11, 8, 8));
    },
    'empty-epg': async () => {
      const { log, provider, transport } = setup();
      for (let i = 0; i < 4; i += 1) {
        expect(await nowNext(provider, channel(FIXTURE_IDS.emptyEpgChannel))).toStrictEqual([]);
      }
      // Not an error: no log, and no pause after 3 empty answers.
      expect(log.entries).toStrictEqual([]);
      expect(transport.requests()).toHaveLength(4);
    },
  };
}

const QUIRK_CHECKS = quirkChecks();

describe('every film detail fixture (MOV-02, US-27)', () => {
  it.each(MOVIE_CASES)('$path', async ({ id, expected }) => {
    const detail = await film(id);
    expect(detail.id).toBe(id);
    expect(detail.summary?.id).toBe(id);
    expect(detail.summary?.container).toBe(expected.container);
    expect(detail.tags).toStrictEqual([]);
    // A field the expectation leaves out is not pinned; `codecs: null` means none.
    const pinned = (['durationSec', 'plot', 'cast', 'releaseDate'] as const).filter(
      (key) => expected[key] !== undefined,
    );
    const pick = (from: MovieDetail | MovieExpectation) =>
      Object.fromEntries(pinned.map((key) => [key, from[key]]));
    expect(pick(detail)).toStrictEqual(pick(expected));
    const codecs =
      expected.codecs === null
        ? undefined
        : expected.codecs === undefined
          ? detail.codecs
          : { ...detail.codecs, ...expected.codecs };
    expect(detail.codecs).toStrictEqual(codecs);
  });
});

describe('every series detail fixture (SER-02, US-33)', () => {
  it.each(SERIES_CASES)('$path', async ({ id, expected }) => {
    const { clock, log, provider } = setup();
    const detail = await seriesDetail(provider, id);
    expect(detail.seasons.map((s) => s.number)).toStrictEqual(expected.seasons);
    expect(detail.episodes.map((e) => e.id)).toStrictEqual(expected.episodeIds);
    expect(detail.episodes.every((e) => e.seriesId === id)).toBe(true);
    expect(detail.fetchedAt).toBe(clock.now());
    const skipped = dataPartial(log).map((fields) => fields?.['skipped']);
    expect(skipped).toStrictEqual(expected.skipped === 0 ? [] : [expected.skipped]);
  });
});

describe('every short-EPG fixture (EPG-01, US-23)', () => {
  it.each(EPG_CASES)('$path', async ({ id, expected }) => {
    const programmes = await epg(id);
    expect(programmes.map((p) => p.title)).toStrictEqual(expected.titles);
    expect(programmes.map((p) => p.start)).toStrictEqual(expected.starts);
    expect(programmes.every((p) => p.channelId === id && p.end > p.start)).toBe(true);
  });

  it('drops what ended by the server’s clock, learned at the account check (US-09 AC3)', async () => {
    // 09:59:45 UTC on the device, which runs 30 s behind the server: by the device's clock the
    // 09:00–10:00 programme is still on; by the server's, it ended 15 s ago.
    const at = Date.UTC(2026, 11, 8, 9, 59, 45);
    const onAir = async (checkFirst: boolean) => {
      const { clock, provider } = setup();
      const status = checkFirst ? await provider.checkAccount() : undefined;
      await clock.advance(at - clock.now());
      const programmes = await nowNext(provider, channel(FIXTURE_IDS.epgChannel));
      return { offset: status?.clockOffsetMs, titles: programmes.map((p) => p.title) };
    };
    expect(await onAir(false)).toStrictEqual({
      offset: undefined,
      titles: ['برنامج مثال', 'Example Plain Title!', 'AQIDBA=='],
    });
    expect(await onAir(true)).toStrictEqual({
      offset: 30_000,
      titles: ['Example Plain Title!', 'AQIDBA=='],
    });
  });
});

describe('one test per quirk (US-55 AC6)', () => {
  const carried = new Set(
    XTREAM_FIXTURES.filter((f) => ['movie', 'series', 'epg'].includes(f.expect.kind)).flatMap(
      (f) => f.quirks,
    ),
  );

  it('every quirk of a detail or short-EPG fixture has a check', () => {
    expect([...carried].filter((quirk) => QUIRK_CHECKS[quirk] === undefined)).toStrictEqual([]);
  });

  it.each([...carried].sort())('%s', async (quirk) => {
    expect.hasAssertions();
    await QUIRK_CHECKS[quirk]?.();
  });
});

describe('QA-04’s synthetic details (the mock provider’s catalogue)', () => {
  it('a generated film and series read without a skipped entry', async () => {
    const { log, provider } = setup();
    const movie = await movieDetail(provider, '200001');
    expect(movie.summary?.id).toBe('200001');
    expect(movie.summary?.container).toMatch(/^(mp4|mkv)$/);
    expect(movie.durationSec).toBeGreaterThan(0);
    const series = await seriesDetail(provider, '1');
    expect(series.episodes.length).toBeGreaterThan(0);
    expect(series.seasons.map((s) => s.number)).toStrictEqual(
      [...new Set(series.episodes.map((e) => e.season))].sort((a, b) => a - b),
    );
    expect(dataPartial(log)).toStrictEqual([]);
  });

  it('an unknown ID is an empty detail, not an error (the panel answers [])', async () => {
    expect(await film('99999999')).toStrictEqual({ id: '99999999', tags: [] });
    expect((await show('99999999')).episodes).toStrictEqual([]);
  });
});

describe('through the RequestScheduler (CORE-06; 03 §6.2)', () => {
  it('details are retried twice after a 503, then PROVIDER_DOWN', async () => {
    const { clock, provider, transport } = setup();
    transport.use('server-error', { route: 'get_vod_info' });
    const result = failureOf(movieDetail(provider, FIXTURE_IDS.movie));
    await clock.advance(20_000);
    expect(await result).toStrictEqual({
      code: 'PROVIDER_DOWN',
      op: 'load-detail',
      httpStatus: 503,
    });
    expect(transport.requests().map((r) => [r.op, r.endpoint, r.timeoutMs])).toStrictEqual([
      ['load-detail', 'get_vod_info', 10_000],
      ['load-detail', 'get_vod_info', 10_000],
      ['load-detail', 'get_vod_info', 10_000],
    ]);
  });

  it('a detail retried after a 429 succeeds on the next answer', async () => {
    const { clock, provider, transport } = setup();
    transport.use('rate-limited', { route: 'get_series_info', times: 1 });
    const result = seriesDetail(provider, FIXTURE_IDS.seriesEpisodesObject);
    await clock.advance(5_000);
    expect((await result).episodes).toHaveLength(4);
    expect(transport.requests()).toHaveLength(2);
  });

  it('now/next is never retried, in the visible lane, 5 s (03 §6.2)', async () => {
    const { clock, provider, transport } = setup();
    transport.use('timeout', { route: 'get_short_epg' });
    const result = failureOf(nowNext(provider, channel(FIXTURE_IDS.epgChannel)));
    await clock.advance(5_000);
    expect(await result).toStrictEqual({ code: 'PROVIDER_UNREACHABLE', op: 'load-epg' });
    expect(transport.requests().map((r) => [r.op, r.timeoutMs, r.priority])).toStrictEqual([
      ['load-epg', 5_000, undefined],
    ]);
  });

  it('after 3 failures in a row, now/next sends nothing for an hour (US-23 AC3)', async () => {
    const { clock, provider, transport } = setup();
    transport.use('server-error', { route: 'get_short_epg', times: 3 });
    for (let i = 0; i < 3; i += 1) {
      expect((await failureOf(nowNext(provider, channel(FIXTURE_IDS.epgChannel)))).code).toBe(
        'PROVIDER_DOWN',
      );
    }
    expect(await nowNext(provider, channel(FIXTURE_IDS.epgChannel))).toStrictEqual([]);
    expect(transport.requests()).toHaveLength(3);
    await clock.advance(60 * 60 * 1_000);
    expect(await nowNext(provider, channel(FIXTURE_IDS.epgChannel))).toHaveLength(5);
    expect(transport.requests()).toHaveLength(4);
  });

  it('an abort rejects at once and cancels the exchange', async () => {
    const { provider, transport } = setup();
    transport.use('slow', { latencyMs: 5_000 });
    const controller = new AbortController();
    const result = failureOf(
      provider.getSeriesDetail?.(FIXTURE_IDS.seriesEpisodesObject, { signal: controller.signal }) ??
        Promise.resolve(),
    );
    await flush();
    controller.abort();
    expect(await result).toStrictEqual({ code: 'UNKNOWN', op: 'load-detail' });
    expect(transport.stats().aborted).toBe(1);
  });

  it.each(['html', 'empty-body', 'null-body', 'truncated-json'] as const)(
    '%s → NOT_XTREAM on details and now/next',
    async (scenario) => {
      const { provider, transport } = setup();
      transport.use(scenario);
      const errors: AppError[] = [
        await failureOf(movieDetail(provider, FIXTURE_IDS.movie)),
        await failureOf(seriesDetail(provider, FIXTURE_IDS.seriesEpisodesArray)),
        await failureOf(nowNext(provider, channel(FIXTURE_IDS.epgChannel))),
      ];
      expect(errors.map((e) => [e.code, e.op])).toStrictEqual([
        ['NOT_XTREAM', 'load-detail'],
        ['NOT_XTREAM', 'load-detail'],
        ['NOT_XTREAM', 'load-epg'],
      ]);
    },
  );

  it('wrong credentials are refused on details and now/next (the panel answers auth: 0)', async () => {
    const { provider } = setup({ secrets: { username: 'USER_2', password: 'PASS_2' } });
    expect((await failureOf(movieDetail(provider, FIXTURE_IDS.movie))).code).toBe('AUTH_REFUSED');
    expect((await failureOf(nowNext(provider, channel(FIXTURE_IDS.epgChannel)))).code).toBe(
      'AUTH_REFUSED',
    );
  });
});

describe('resolvePlayback: the original URL, which the panel’s stream routes answer', () => {
  /** Sends the stream URL as the engine would load it: the panel answers 302 to a fresh token. */
  async function play(target: PlayTarget, liveFormat: 'm3u8' | 'ts' = 'm3u8') {
    const { provider, transport } = setup();
    const source: PlaybackSource = await provider.resolvePlayback(target, { liveFormat });
    const response = await transport.send({
      url: source.url,
      timeoutMs: 15_000,
      endpoint: 'stream',
      op: 'play',
    });
    await response.text();
    return { source, response, record: transport.requests()[0], transport };
  }

  it.each([
    [{ kind: 'live', id: FIXTURE_IDS.epgChannel }, 'm3u8', 'live', 'm3u8'],
    [{ kind: 'live', id: FIXTURE_IDS.epgChannel }, 'ts', 'live', 'ts'],
    [{ kind: 'movie', id: FIXTURE_IDS.movie, container: 'mkv' }, 'm3u8', 'movie', 'mkv'],
    [{ kind: 'episode', id: '94004', container: 'mp4' }, 'ts', 'series', 'mp4'],
  ] as const)('%j (%s) → /%s/…/<id>.%s', async (target, liveFormat, kind, ext) => {
    const { source, response, record, transport } = await play(target, liveFormat);
    expect(source.url.startsWith(`${FIXTURE_ORIGIN}/${kind}/`)).toBe(true);
    expect([source.mode, source.container]).toStrictEqual([kind === 'live' ? 'live' : 'vod', ext]);
    expect(record?.params).toStrictEqual({ kind, id: target.id, ext });
    expect(response.status).toBe(200);
    expect(response.finalUrl.startsWith(`${FIXTURE_STREAM_ORIGIN}/play/`)).toBe(true);
    expect(transport.stats().streamRedirects).toBe(1);
  });

  it('a film plays from its detail alone: the summary carries the container (US-27 AC1)', async () => {
    const { provider } = setup();
    const detail = await movieDetail(provider, FIXTURE_IDS.movie);
    const summary = detail.summary;
    if (summary?.container === undefined) throw new Error('no container');
    const source = await provider.resolvePlayback(
      { kind: 'movie', id: summary.id, container: summary.container },
      { liveFormat: 'm3u8' },
    );
    expect(source.container).toBe('mkv');
  });

  it('an episode plays with its own container from the series detail', async () => {
    const { provider } = setup();
    const detail = await seriesDetail(provider, FIXTURE_IDS.seriesEpisodesObject);
    const episode = byId(detail.episodes, '94005');
    const { response, record } = await play({
      kind: 'episode',
      id: episode.id,
      container: episode.container,
    });
    expect(record?.params).toStrictEqual({ kind: 'series', id: '94005', ext: 'mp4' });
    expect(response.status).toBe(200);
  });

  it('every call builds the URL again; each load gets a fresh token (never cached)', async () => {
    const { provider, transport } = setup();
    const target: PlayTarget = { kind: 'live', id: FIXTURE_IDS.epgChannel };
    const finals: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const source = await provider.resolvePlayback(target, { liveFormat: 'm3u8' });
      const response = await transport.send({
        url: source.url,
        timeoutMs: 15_000,
        endpoint: 'stream',
        op: 'play',
      });
      finals.push(response.finalUrl);
    }
    expect(finals[0]).not.toBe(finals[1]);
    expect(transport.requests().every((r) => r.call === 'stream')).toBe(true);
  });

  it('no request and no log while resolving', async () => {
    const { log, provider, transport } = setup();
    await provider.resolvePlayback(
      { kind: 'movie', id: '92001', container: 'mkv' },
      {
        liveFormat: 'ts',
      },
    );
    expect(transport.requests()).toHaveLength(0);
    expect(log.entries).toHaveLength(0);
  });
});

describe('listAllItems: the role guard (ADR-0004 §5; AGENTS.md rule 5)', () => {
  function listAll(provider: SourceProvider): AsyncIterable<ItemSummary[]> {
    // eslint-disable-next-line salon/no-list-all-items-on-device -- the role guard's own test (ADR-0004 §5)
    const pages = provider.listAllItems?.('live');
    if (pages === undefined) throw new Error('no listAllItems');
    return pages;
  }

  it('on a device it throws at the call: no request, no unfiltered list', () => {
    const { provider, transport } = setup();
    expect(() => listAll(provider)).toThrow('UNKNOWN during load-category');
    expect(transport.requests()).toHaveLength(0);
    expect(transport.stats().unfilteredLists).toBe(0);
  });

  it('on the server it reads the whole kind in one unfiltered request, as pages', async () => {
    const { provider, transport } = setup({ role: 'server' });
    const pages = await collect(listAll(provider));
    expect(pages.flat()).toHaveLength(6_000);
    expect(pages.every((page) => page.length <= 500)).toBe(true);
    expect(pages.flat().every((item) => item.categoryIds.length > 0)).toBe(true);
    expect(transport.stats().unfilteredLists).toBe(1);
    expect(transport.requests()).toHaveLength(1);
  });
});

describe('no credentials leave the provider (03 §3.1 rule 6; AGENTS.md rule 12)', () => {
  it('in details, programmes, errors and log fields', async () => {
    const { clock, log, provider, transport } = setup();
    const outputs: unknown[] = [
      await movieDetail(provider, '92001'),
      await movieDetail(provider, '92005'),
      await seriesDetail(provider, '93001'),
      await seriesDetail(provider, '93003'),
      await nowNext(provider, channel(FIXTURE_IDS.epgChannel)),
    ];
    transport.use('server-error', { route: 'api' });
    const failed = failureOf(seriesDetail(provider, '93006'));
    await clock.advance(20_000);
    outputs.push(await failed, log.entries);
    const text = JSON.stringify(outputs);
    expect(text).not.toContain(FIXTURE_USERNAME);
    expect(text).not.toContain(FIXTURE_PASSWORD);
  });
});
