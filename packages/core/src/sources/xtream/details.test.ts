import { describe, expect, it } from 'vitest';
import { AppFailure, type AppError } from '../../domain/index.ts';
import {
  readCodecs,
  readDuration,
  readMovieDetail,
  readReleaseDate,
  readSeriesDetail,
} from './details.ts';

// Placeholders only (AGENTS.md rule 2). Literal bodies here; QA-01b's files run through the
// provider in @salon/test-fixtures (src/xtream/details.test.ts).
const SECRETS = ['USER', 'PASS'];
const FETCHED = 1_796_688_000_000;
const IMG = 'http://images.example';

function failureOf(run: () => unknown): AppError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

const movie = (body: unknown) => readMovieDetail(body, '92001', 'load-detail', SECRETS);
const series = (body: unknown) => readSeriesDetail(body, '93001', 'load-detail', SECRETS, FETCHED);
const episode = (id: string | number, more: Record<string, unknown> = {}) => ({
  id,
  episode_num: 1,
  container_extension: 'mkv',
  ...more,
});

describe('readCodecs (U7, G0-8, docs/09 §2.6)', () => {
  it.each([
    [{}, undefined],
    [{ video: [], audio: [] }, undefined],
    [{ video: {}, audio: {} }, undefined],
    [{ video: { codec_name: 'H264' } }, { video: 'h264' }],
    [{ audio: { codec_name: 'aac', channels: '2' } }, { audio: 'aac', audioChannels: 2 }],
    [{ audio: { codec_name: 'aac', channels: 0 } }, { audio: 'aac' }],
    // Cover art: a picture codec, or ffprobe's attached picture, is not the film's video.
    [{ video: { codec_name: 'png' }, audio: { codec_name: 'eac3' } }, { audio: 'eac3' }],
    [{ video: { codec_name: 'mjpeg' } }, undefined],
    [{ video: { codec_name: 'h264', disposition: { attached_pic: 1 } } }, undefined],
    [{ video: [{ codec_name: 'png' }, { codec_name: 'hevc' }] }, { video: 'hevc' }],
    [
      { audio: [{ channels: 6 }, { codec_name: 'ac3', channels: 6 }] },
      { audio: 'ac3', audioChannels: 6 },
    ],
    [{ video: { codec_name: 'not a codec!' } }, undefined],
    [{ video: 'h264', audio: [[{ codec_name: 'aac' }]] }, undefined],
  ])('%j → %j', (info, expected) => {
    expect(readCodecs(info)).toStrictEqual(expected);
  });
});

describe('readDuration', () => {
  it.each([
    [{ duration_secs: 6120 }, 6120],
    [{ duration_secs: '5400' }, 5400],
    [{ duration_secs: '5400.4' }, 5400],
    [{ duration_secs: 0, duration: '01:42:00' }, 6120],
    [{ duration_secs: '', duration: '00:45:30' }, 2730],
    [{ duration: '00:00:00' }, undefined],
    [{ duration: '1:42' }, undefined],
    [{ duration: '01:75:00' }, undefined],
    [{}, undefined],
  ])('%j → %s', (info, expected) => {
    expect(readDuration(info)).toBe(expected);
  });
});

describe('readReleaseDate', () => {
  it.each([
    ['2021-06-01', '2021-06-01'],
    [' 2021-06-01 00:00:00', '2021-06-01'],
    ['0000-00-00', undefined],
    ['2021-02-30', undefined],
    ['1899-12-31', undefined],
    ['01/06/2021', undefined],
    ['', undefined],
    [null, undefined],
    [2021, undefined],
  ])('%j → %s', (value, expected) => {
    expect(readReleaseDate(value)).toBe(expected);
  });
});

describe('readMovieDetail (get_vod_info, US-27)', () => {
  it('reads info and movie_data, with the item itself as the summary', () => {
    const detail = movie({
      info: {
        name: 'Example Film One',
        movie_image: `${IMG}/poster/1.jpg`,
        releasedate: '2021-06-01',
        plot: 'An example plot.',
        genre: 'Drama',
        cast: 'Example Person',
        director: 'Example Director',
        backdrop_path: [`${IMG}/backdrop/1.jpg`],
        duration_secs: 6120,
        video: { codec_name: 'h264' },
        audio: { codec_name: 'aac', channels: 2 },
        rating: '7.2',
        bitrate: 4200,
        subtitles: [],
      },
      movie_data: {
        stream_id: 92001,
        name: 'Example Film One (2021)',
        title: 'Example Film One',
        added: '1764547200',
        category_id: '9201',
        category_ids: [9201, 9203],
        container_extension: 'MKV',
        direct_source: 'http://edge.provider.example:8080/direct/1.mkv',
      },
    });
    expect(detail).toStrictEqual({
      id: '92001',
      tags: [],
      summary: {
        kind: 'movie',
        id: '92001',
        name: 'Example Film One (2021)',
        title: 'Example Film One',
        categoryIds: ['9201', '9203'],
        addedAt: 1_764_547_200_000,
        image: `${IMG}/poster/1.jpg`,
        year: 2021,
        rating: 7.2,
        container: 'mkv',
      },
      plot: 'An example plot.',
      genre: 'Drama',
      durationSec: 6120,
      cast: 'Example Person',
      director: 'Example Director',
      backdrop: `${IMG}/backdrop/1.jpg`,
      releaseDate: '2021-06-01',
      codecs: { video: 'h264', audio: 'aac', audioChannels: 2 },
    });
  });

  it('merges duplicate fields in a fixed order (03 §3.4.2)', () => {
    const detail = movie({
      info: {
        plot: '',
        description: 'The description.',
        actors: 'Example Person',
        releasedate: '',
        release_date: '2019-02-03',
        releaseDate: '2018-01-01',
        o_name: '',
        name_o: 'Example Original Title',
        cover_big: `${IMG}/poster/big.jpg`,
        rating_5based: 3.6,
      },
      movie_data: {},
    });
    expect(detail).toMatchObject({
      plot: 'The description.',
      cast: 'Example Person',
      releaseDate: '2019-02-03',
      summary: {
        name: 'Example Original Title',
        image: `${IMG}/poster/big.jpg`,
        year: 2019,
        rating: 7.2,
        categoryIds: [],
      },
    });
  });

  it('keeps the list fields of movie_data before those of info', () => {
    const detail = movie({
      info: {
        name: 'Info Name',
        movie_image: `${IMG}/b.jpg`,
        rating: '5',
        releasedate: '2001-01-01',
      },
      movie_data: { name: 'Data Name', stream_icon: `${IMG}/a.jpg`, rating: '8', year: '2002' },
    });
    expect(detail.summary).toMatchObject({
      name: 'Data Name',
      image: `${IMG}/a.jpg`,
      rating: 8,
      year: 2002,
    });
  });

  it('cleans the title with the year of the film page, and gives the tags of the raw name', () => {
    const detail = movie({
      info: { releasedate: '2021-06-01' },
      movie_data: { name: 'FR - Umbrella Court 2021 [MULTI] 4K' },
    });
    expect(detail.tags).toStrictEqual(['MULTI', '4K']);
    expect(detail.summary).toMatchObject({
      name: 'FR - Umbrella Court 2021 [MULTI] 4K',
      title: 'Umbrella Court',
      year: 2021,
    });
  });

  it('takes the year in brackets only when neither part of the answer has one', () => {
    const name = 'Umbrella Court (2019)';
    const yearOf = (info: object): number | undefined =>
      movie({ info, movie_data: { name } }).summary?.year;
    expect(yearOf({})).toBe(2019);
    expect(yearOf({ releaseDate: '2020-01-01' })).toBe(2020);
  });

  it('the tags are the raw name’s when the provider sends a title too', () => {
    const detail = movie({ movie_data: { name: 'Umbrella Court [4K]', title: 'Umbrella Court' } });
    expect(detail.tags).toStrictEqual(['4K']);
  });

  it('the summary always has the ID asked for', () => {
    expect(movie({ movie_data: { stream_id: 1, name: 'Example' } }).summary?.id).toBe('92001');
  });

  it.each([[[]], [{}], [{ info: [], movie_data: [] }], [{ info: 'x', movie_data: null }]])(
    'an empty answer is an empty detail (an unknown ID): %j',
    (body) => {
      expect(movie(body)).toStrictEqual({ id: '92001', tags: [] });
    },
  );

  it.each(['', ' ', null, 'null', 'undefined', ' NULL ', 'Undefined', ' UNDEFINED\n'])(
    'leaves out empty, zero and unreadable fields (US-27 AC3): text %j',
    (empty) => {
      const detail = movie({
        info: {
          plot: empty,
          description: empty,
          genre: empty,
          cast: empty,
          actors: empty,
          director: empty,
          duration_secs: '0',
          backdrop_path: [''],
          releasedate: '0000-00-00',
          rating: '0',
          video: [],
          audio: [],
        },
        movie_data: { name: 'Example', added: '', container_extension: 'not an ext' },
      });
      expect(detail).toStrictEqual({
        id: '92001',
        tags: [],
        summary: { kind: 'movie', id: '92001', name: 'Example', title: 'Example', categoryIds: [] },
      });
    },
  );

  it('"null" and "undefined" fall through to the next duplicate; longer text keeps them', () => {
    const detail = movie({
      info: {
        plot: 'null',
        description: 'The description.',
        cast: 'Undefined',
        actors: 'Example Person',
        genre: 'Null and void',
        director: 'undefined behaviour',
      },
      movie_data: { name: 'Example' },
    });
    expect(detail).toMatchObject({
      plot: 'The description.',
      cast: 'Example Person',
      genre: 'Null and void',
      director: 'undefined behaviour',
    });
  });

  it('drops images that hold a credential or are not http(s) (03 §3.4.2)', () => {
    const detail = movie({
      info: {
        movie_image: `${IMG}/USER/PASS/poster.jpg`,
        cover_big: 'javascript:alert(1)',
        backdrop_path: [`${IMG}/b.jpg?password=PASS`, `${IMG}/backdrop.jpg`],
      },
      movie_data: { name: 'Example' },
    });
    expect(detail.summary?.image).toBeUndefined();
    expect(detail.backdrop).toBe(`${IMG}/backdrop.jpg`);
    expect(movie({ info: { backdrop_path: `${IMG}/one.jpg` } }).backdrop).toBe(`${IMG}/one.jpg`);
  });

  it('the account block instead of a detail is its failure; another shape is NOT_XTREAM', () => {
    expect(failureOf(() => movie({ user_info: { auth: 0 } }))).toStrictEqual({
      code: 'AUTH_REFUSED',
      op: 'load-detail',
    });
    expect(failureOf(() => movie({ user_info: { auth: 1, status: 'Banned' } })).code).toBe(
      'ACCOUNT_DISABLED',
    );
    for (const body of [[1], 'text', 7]) {
      expect(failureOf(() => movie(body))).toStrictEqual({
        code: 'NOT_XTREAM',
        op: 'load-detail',
        details: 'shape',
      });
    }
  });
});

describe('readSeriesDetail (get_series_info, US-33)', () => {
  it('builds seasons from the keys of episodes, an object keyed by season (US-33 AC1)', () => {
    const read = series({
      seasons: [{ season_number: 1, name: 'Season 1' }],
      info: { name: 'Example Series', cover: `${IMG}/c.jpg`, plot: 'A plot.', category_id: 9301 },
      episodes: {
        '2': [episode('94004', { title: 'S02E01', info: { duration_secs: '2580' } })],
        '1': [
          episode(94001, {
            title: 'S01E01',
            info: {
              duration: '00:45:00',
              plot: 'An episode plot.',
              movie_image: `${IMG}/e.jpg`,
              video: { codec_name: 'hevc' },
              audio: { codec_name: 'eac3', channels: 6 },
            },
          }),
        ],
      },
    });
    expect(read).toStrictEqual({
      detail: {
        id: '93001',
        fetchedAt: FETCHED,
        summary: {
          kind: 'series',
          id: '93001',
          name: 'Example Series',
          title: 'Example Series',
          image: `${IMG}/c.jpg`,
          categoryIds: ['9301'],
        },
        plot: 'A plot.',
        seasons: [{ number: 1, name: 'Season 1' }, { number: 2 }],
        episodes: [
          {
            id: '94001',
            seriesId: '93001',
            season: 1,
            number: 1,
            container: 'mkv',
            title: 'S01E01',
            durationSec: 2700,
            plot: 'An episode plot.',
            image: `${IMG}/e.jpg`,
            codecs: { video: 'hevc', audio: 'eac3', audioChannels: 6 },
          },
          {
            id: '94004',
            seriesId: '93001',
            season: 2,
            number: 1,
            container: 'mkv',
            title: 'S02E01',
            durationSec: 2580,
          },
        ],
      },
      entries: 2,
      skipped: 0,
    });
  });

  it('accepts episodes as an array when the season keys are 0..n (research §2.7)', () => {
    const { detail } = series({
      seasons: [],
      episodes: [[episode('1')], [episode('2'), episode('3', { episode_num: 2 })]],
    });
    expect(detail.seasons).toStrictEqual([{ number: 0 }, { number: 1 }]);
    expect(detail.episodes.map((e) => [e.id, e.season, e.number])).toStrictEqual([
      ['1', 0, 1],
      ['2', 1, 1],
      ['3', 1, 2],
    ]);
  });

  it('accepts a season sent as an object keyed by index (PHP, gaps in the keys)', () => {
    const { detail } = series({ episodes: { '1': { '0': episode('1'), '2': episode('2') } } });
    expect(detail.episodes.map((e) => e.id)).toStrictEqual(['1', '2']);
  });

  it('the key wins over the episode’s own season; a key that is not a number leaves it', () => {
    const { detail } = series({
      episodes: {
        '3': [episode('1', { season: 1 })],
        Specials: [episode('2', { season: '4' }), episode('3', { info: { season: 5 } })],
      },
    });
    expect(detail.episodes.map((e) => [e.id, e.season])).toStrictEqual([
      ['1', 3],
      ['2', 4],
      ['3', 5],
    ]);
  });

  it('sorts episodes by number in a season; without episode_num, the place in it', () => {
    const { detail } = series({
      episodes: {
        '1': [
          episode('3', { episode_num: '3' }),
          episode('1', { episode_num: 1 }),
          { id: '2', container_extension: 'mp4' },
        ],
      },
    });
    expect(detail.episodes.map((e) => [e.id, e.number])).toStrictEqual([
      ['1', 1],
      ['3', 3],
      ['2', 3],
    ]);
  });

  it('skips and counts broken and repeated episodes (US-55 AC6)', () => {
    const read = series({
      episodes: {
        '1': [
          episode('1'),
          { episode_num: 2, container_extension: 'mkv' },
          episode('3', { container_extension: '' }),
          episode('1'),
          null,
          [episode('4')],
        ],
        x: [episode('5')],
        '2': 'not a list',
        '3': null,
        '4': '',
        '5': [],
      },
    });
    expect(read.detail.episodes.map((e) => e.id)).toStrictEqual(['1']);
    expect(read.detail.seasons).toStrictEqual([{ number: 1 }]);
    expect([read.entries, read.skipped]).toStrictEqual([8, 7]);
  });

  it.each([[[]], [{}], [{ seasons: [], info: [], episodes: [] }], [{ episodes: null }]])(
    'an empty answer has no season and no episode: %j',
    (body) => {
      expect(series(body)).toStrictEqual({
        detail: { id: '93001', seasons: [], episodes: [], fetchedAt: FETCHED },
        entries: 0,
        skipped: 0,
      });
    },
  );

  it('names seasons from the seasons list only (decoration), first name wins', () => {
    const { detail } = series({
      seasons: {
        '0': { season_number: '2', name: 'Two' },
        '1': { season_number: 2, name: 'Second' },
        '2': { season_number: 9, name: 'Nine' },
        '3': { name: 'No number' },
      },
      episodes: { '1': [episode('1')], '2': [episode('2')] },
    });
    expect(detail.seasons).toStrictEqual([{ number: 1 }, { number: 2, name: 'Two' }]);
  });

  it('backdrop and plot from info, plot then description', () => {
    const { detail } = series({
      info: { name: 'Example', description: 'A description.', backdrop_path: [`${IMG}/b.jpg`] },
    });
    expect([detail.plot, detail.backdrop]).toStrictEqual(['A description.', `${IMG}/b.jpg`]);
  });

  it('leaves out "null" and "undefined" text: plot, episode title and plot, season name (US-27 AC3)', () => {
    const { detail } = series({
      seasons: [
        { season_number: 1, name: 'null' },
        { season_number: 1, name: 'Season one' },
        { season_number: 2, name: ' Undefined ' },
      ],
      info: { name: 'Example', plot: 'NULL', description: 'undefined' },
      episodes: {
        '1': [episode('1', { title: 'undefined', info: { plot: 'null', description: 'Null' } })],
        '2': [episode('2', { title: ' NULL ', info: { plot: 'Undefined' } })],
      },
    });
    expect(detail.seasons).toStrictEqual([{ number: 1, name: 'Season one' }, { number: 2 }]);
    expect('plot' in detail).toBe(false);
    expect(detail.episodes).toStrictEqual([
      { id: '1', seriesId: '93001', season: 1, number: 1, container: 'mkv' },
      { id: '2', seriesId: '93001', season: 2, number: 1, container: 'mkv' },
    ]);
  });

  it('drops an episode image that holds a credential', () => {
    const { detail } = series({
      episodes: { '1': [episode('1', { info: { movie_image: `${IMG}/x.jpg?username=USER` } })] },
    });
    expect('image' in (detail.episodes[0] ?? {})).toBe(false);
  });

  it('the account block instead of a detail is its failure; another shape is NOT_XTREAM', () => {
    expect(failureOf(() => series({ user_info: { auth: 1, status: 'Expired' } }))).toStrictEqual({
      code: 'ACCOUNT_EXPIRED',
      op: 'load-detail',
    });
    expect(failureOf(() => series([{ episodes: [] }])).code).toBe('NOT_XTREAM');
  });
});
