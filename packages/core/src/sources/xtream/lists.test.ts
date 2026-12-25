import { describe, expect, it, vi } from 'vitest';
import { AppFailure, type AppError } from '../../domain/index.ts';
import { listEntries, readCategories, readCategory, readItem } from './lists.ts';

// Placeholders only (AGENTS.md rule 2).
const SECRETS = ['USER', 'PASS'];
const S = 1000;
const ADDED = 1_764_547_200;
const SERVER_NOW = 1_796_688_000;

function errorOf(run: () => unknown): AppError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

describe('listEntries', () => {
  it('takes an array as is', () => {
    const entries = [{ a: 1 }, null];
    expect(listEntries(entries, 'load-category')).toBe(entries);
  });

  it('reads an object keyed by index (PHP array with gaps) in key order', () => {
    expect(listEntries({ '5': 'c', '0': 'a', '2': 'b' }, 'load-category')).toStrictEqual([
      'a',
      'b',
      'c',
    ]);
    expect(listEntries({}, 'load-category')).toStrictEqual([]);
  });

  it.each([
    [{ user_info: { auth: 0 } }, 'AUTH_REFUSED'],
    [{ user_info: { auth: '0' } }, 'AUTH_REFUSED'],
    [{ user_info: { auth: 1, status: 'Expired' } }, 'ACCOUNT_EXPIRED'],
    [
      {
        user_info: { auth: 1, status: 'Active', exp_date: String(SERVER_NOW - 60) },
        server_info: { timestamp_now: SERVER_NOW },
      },
      'ACCOUNT_EXPIRED',
    ],
    [{ user_info: { auth: 1, status: 'Banned' } }, 'ACCOUNT_DISABLED'],
    [{ user_info: { auth: 1, status: 'disabled' } }, 'ACCOUNT_DISABLED'],
    [{ user_info: { auth: 1, status: 'Active' } }, 'NOT_XTREAM'],
    [{ user_info: { auth: 1, status: 'Suspended' } }, 'NOT_XTREAM'],
    [{ user_info: [] }, 'NOT_XTREAM'],
    [{ error: 'Example' }, 'NOT_XTREAM'],
    [{ '0': 'a', next: 'b' }, 'NOT_XTREAM'],
    ['text', 'NOT_XTREAM'],
    [42, 'NOT_XTREAM'],
    [true, 'NOT_XTREAM'],
  ])('%j → %s', (value, code) => {
    const error = errorOf(() => listEntries(value, 'load-categories'));
    expect(error.code).toBe(code);
    expect(error.op).toBe('load-categories');
  });
});

describe('readCategory', () => {
  it('reads a category with every quirk: ID as a number, parent as a string', () => {
    expect(
      readCategory(
        'live',
        { category_id: 9103, category_name: ' AR | Example ', parent_id: '9101', x: [1] },
        2,
      ),
    ).toStrictEqual({
      kind: 'live',
      id: '9103',
      name: 'AR | Example',
      parentId: '9101',
      order: 2,
      adult: false,
      langTags: [],
    });
  });

  it.each([0, '0', null, '', undefined, '9101'])('parent_id %j is the root', (parent_id) => {
    const category = readCategory(
      'movie',
      { category_id: '9101', category_name: 'A', parent_id },
      0,
    );
    expect(category !== undefined && 'parentId' in category).toBe(false);
  });

  it.each([
    [1, true],
    ['1', true],
    [0, false],
    ['', false],
    [undefined, false],
  ])('is_adult %j → adult %s (the panel flag only)', (is_adult, adult) => {
    expect(
      readCategory('movie', { category_id: '1', category_name: 'A', is_adult }, 0)?.adult,
    ).toBe(adult);
  });

  it.each([
    [{ category_name: 'Example' }],
    [{ category_id: '', category_name: 'Example' }],
    [{ category_id: null, category_name: 'Example' }],
    [{ category_id: '9101' }],
    [{ category_id: '9101', category_name: '  ' }],
    ['Example'],
    [null],
    [42],
    [['9101', 'Example']],
  ])('%j is broken', (entry) => {
    expect(readCategory('live', entry, 0)).toBeUndefined();
  });

  it('readCategories keeps panel order, skips broken and repeated entries, counts them', () => {
    const { categories, skipped } = readCategories('series', [
      { category_id: '3', category_name: 'C' },
      null,
      { category_id: '1', category_name: 'A' },
      { category_id: 3, category_name: 'C again' },
      { category_id: '2', category_name: 'B' },
    ]);
    expect(categories.map((c) => [c.id, c.order])).toStrictEqual([
      ['3', 0],
      ['1', 1],
      ['2', 2],
    ]);
    expect(skipped).toBe(2);
  });
});

describe('readItem: live channels', () => {
  it('reads a channel and drops what is outside the model', () => {
    const item = readItem(
      'live',
      {
        num: '2',
        name: 'FR: Example News',
        stream_type: 'live',
        stream_id: '91002',
        stream_icon: 'http://images.example/logo/91002.png',
        epg_channel_id: 'example-news',
        added: String(ADDED),
        is_adult: '0',
        category_id: '9101',
        category_ids: [9101, '9104', null, ''],
        custom_sid: 'x',
        tv_archive: 1,
        tv_archive_duration: '7',
        direct_source: 'http://edge.provider.example:8080/direct/91002.ts',
        thumbnail: '',
      },
      '9101',
      SECRETS,
    );
    expect(item).toStrictEqual({
      kind: 'live',
      id: '91002',
      name: 'FR: Example News',
      title: 'FR: Example News',
      image: 'http://images.example/logo/91002.png',
      addedAt: ADDED * S,
      categoryIds: ['9101', '9104'],
      adult: false,
      num: 2,
      epgChannelId: 'example-news',
      archiveDays: 7,
    });
    expect(JSON.stringify(item)).not.toContain('direct');
  });

  it('a channel without archive, EPG ID or image keeps only what it has', () => {
    expect(
      readItem(
        'live',
        {
          name: 'Example',
          stream_id: 91004,
          stream_icon: null,
          epg_channel_id: '',
          tv_archive: '0',
          tv_archive_duration: '7',
          category_id: '9104',
        },
        '9101',
        SECRETS,
      ),
    ).toStrictEqual({
      kind: 'live',
      id: '91004',
      name: 'Example',
      title: 'Example',
      categoryIds: ['9101', '9104'],
    });
  });

  it('drops image URLs that hold a credential or another scheme (03 §3.4.2)', () => {
    for (const stream_icon of [
      'http://provider.example:8080/images/1.png?username=USER&password=PASS',
      'ftp://images.example/logo/1.png',
    ]) {
      const item = readItem('live', { name: 'A', stream_id: 1, stream_icon }, '9101', SECRETS);
      expect(item !== undefined && 'image' in item).toBe(false);
    }
  });

  it('an archive of 0 days is no archive', () => {
    const item = readItem(
      'live',
      { name: 'A', stream_id: 1, tv_archive: 1, tv_archive_duration: 0 },
      '9101',
      SECRETS,
    );
    expect(item !== undefined && 'archiveDays' in item).toBe(false);
  });
});

describe('readItem: films', () => {
  it('reads a film: provider title, year, rating, container', () => {
    expect(
      readItem(
        'movie',
        {
          num: 1,
          name: 'Example Film One (2021)',
          title: 'Example Film One',
          year: '2021',
          stream_type: 'movie',
          stream_id: 92001,
          stream_icon: 'https://images.example/poster/92001.jpg',
          rating: '7.2',
          rating_5based: 3.6,
          added: ADDED,
          is_adult: 1,
          category_id: 9201,
          container_extension: ' MKV ',
        },
        '9201',
        SECRETS,
      ),
    ).toStrictEqual({
      kind: 'movie',
      id: '92001',
      name: 'Example Film One (2021)',
      title: 'Example Film One',
      year: 2021,
      image: 'https://images.example/poster/92001.jpg',
      rating: 7.2,
      addedAt: ADDED * S,
      categoryIds: ['9201'],
      container: 'mkv',
      adult: true,
    });
  });

  it.each([
    [{ rating: '', rating_5based: 3.6 }, 7.2],
    [{ rating: 0, rating_5based: '4' }, 8],
    [{ rating: '', rating_5based: 0 }, undefined],
    [{ rating: '11' }, undefined],
    [{ rating: '-1', rating_5based: '6' }, undefined],
    [{ rating: 'good' }, undefined],
  ])('rating from %j → %j (0 is no rating)', (fields, rating) => {
    expect(readItem('movie', { name: 'A', stream_id: 1, ...fields }, '1', SECRETS)?.rating).toBe(
      rating,
    );
  });

  it.each([
    [{ year: '', releaseDate: '2021-03-04', release_date: '2020-01-01' }, 2021],
    [{ year: null, release_date: '2020-05-01', releaseDate: '' }, 2020],
    [{ year: 2019 }, 2019],
    [{ year: '' }, undefined],
  ])('year from %j → %j (duplicate fields in a fixed order)', (fields, year) => {
    expect(readItem('movie', { name: 'A', stream_id: 1, ...fields }, '1', SECRETS)?.year).toBe(
      year,
    );
  });

  it.each([
    ['mp4', 'mp4'],
    ['', undefined],
    [null, undefined],
    ['m p4', undefined],
    ['../x', undefined],
    ['averyverylongext', undefined],
  ])('container_extension %j → %j', (container_extension, container) => {
    expect(
      readItem('movie', { name: 'A', stream_id: 1, container_extension }, '1', SECRETS)?.container,
    ).toBe(container);
  });

  it('an empty provider title falls back to the name; the name falls back to the title', () => {
    expect(readItem('movie', { name: 'A', title: '', stream_id: 1 }, '1', SECRETS)?.title).toBe(
      'A',
    );
    expect(readItem('movie', { title: 'B', stream_id: 1 }, '1', SECRETS)).toMatchObject({
      name: 'B',
      title: 'B',
    });
  });

  it.each([
    // The name is all there is: its title, and the year in brackets.
    [{ name: 'FR - Umbrella Court (2019) 4K' }, 'Umbrella Court', 2019],
    // The provider's year wins, and takes the same year out without brackets (OD-19).
    [{ name: 'Umbrella Court 2021 4K', year: '2021' }, 'Umbrella Court', 2021],
    [{ name: 'Umbrella Court - 2018', releaseDate: '2018-05-02' }, 'Umbrella Court', 2018],
    [{ name: 'Umbrella Court 2021 4K', year: '' }, 'Umbrella Court 2021', undefined],
    [{ name: 'Larkhollow 2049', year: 2017 }, 'Larkhollow 2049', 2017],
    [{ name: 'Umbrella Court (2019)', year: '2020' }, 'Umbrella Court', 2020],
    [{ name: '2012', year: '2012' }, '2012', 2012],
    // Its own title is the one to clean; the name's year still counts.
    [{ name: 'Umbrella Court (2019)', title: 'FR | Le Parapluie HD' }, 'Le Parapluie', 2019],
    [{ name: 'Umbrella Court', title: 'Umbrella Court (2019)' }, 'Umbrella Court', 2019],
    [{ name: 'AR | سبعة أباريق وقمر [مترجم]' }, 'سبعة أباريق وقمر', undefined],
    // Nothing but tags: the raw name (US-29 AC4).
    [{ name: 'FR - 4K' }, 'FR - 4K', undefined],
  ])('%j is titled %j, of %s (US-29 AC1), and keeps its raw name', (fields, title, year) => {
    for (const kind of ['movie', 'series'] as const) {
      const item = readItem(kind, { ...fields, stream_id: 1, series_id: 1 }, '1', SECRETS);
      expect(item?.name).toBe(fields.name);
      expect(item?.title).toBe(title);
      expect(item?.year).toBe(year);
      expect(item !== undefined && 'year' in item).toBe(year !== undefined);
    }
  });

  it('a channel keeps its name as its title: HD and FHD tell two copies apart', () => {
    const fields = { name: 'FR - Example News (2019) FHD', title: 'Other', stream_id: 1 };
    const item = readItem('live', fields, '1', SECRETS);
    expect(item?.title).toBe('FR - Example News (2019) FHD');
    expect(item).not.toHaveProperty('year');
  });

  it.each([
    ['↺ Larkhollow News', 'Larkhollow News'],
    ['🔴 Larkhollow Sport ✅✅', 'Larkhollow Sport'],
    ['##### SPORT #####', 'SPORT'],
    ['#################', '#################'],
  ])('a channel %j is titled %j, and keeps its raw name (CHORE-NAMES-20)', (name, title) => {
    const item = readItem('live', { name, stream_id: 1, num: 7 }, '1', SECRETS);
    expect(item).toMatchObject({ name, title, num: 7 });
  });

  it('a formatted added date is read', () => {
    expect(
      readItem('movie', { name: 'A', stream_id: 1, added: '2025-12-01 10:00:00' }, '1', SECRETS)
        ?.addedAt,
    ).toBe(Date.UTC(2025, 11, 1, 10));
  });
});

describe('readItem: the categories of a title', () => {
  const idsOf = (fields: object, categoryId?: string): readonly string[] | undefined =>
    readItem('movie', { name: 'A', stream_id: 1, ...fields }, categoryId, SECRETS)?.categoryIds;

  it('are each there once: the one asked for, then the title’s own, in their order', () => {
    const own = { category_id: 7, category_ids: ['9', 7, '3', '9', null, '5'] };
    expect(idsOf(own, '3')).toStrictEqual(['3', '7', '9', '5']);
    expect(idsOf(own)).toStrictEqual(['7', '9', '3', '5']);
    expect(idsOf({}, '3')).toStrictEqual(['3']);
    expect(idsOf({})).toStrictEqual([]);
  });

  it('are read in a time that grows with their number, no faster', () => {
    // Each was looked up in the list of those before it: minutes for this title.
    const many = Array.from({ length: 150_000 }, (_, at) => at + 1);
    const ids = idsOf({ category_ids: many }, '150000');
    expect(ids).toHaveLength(many.length);
    expect(ids?.slice(0, 3)).toStrictEqual(['150000', '1', '2']);
  });
});

describe('readItem: series', () => {
  it('reads a series from series_id and cover; addedAt from last_modified', () => {
    expect(
      readItem(
        'series',
        {
          num: '2',
          name: 'Example Series Two',
          title: 'Example Series Two',
          year: '',
          series_id: '93002',
          cover: 'http://images.example/cover/93002.jpg',
          releaseDate: '2021-03-04',
          release_date: '',
          last_modified: String(ADDED),
          rating: '8.1',
          backdrop_path: [],
          category_id: '9301',
          category_ids: [],
          stream_id: 5,
          container_extension: 'mkv',
        },
        '9301',
        SECRETS,
      ),
    ).toStrictEqual({
      kind: 'series',
      id: '93002',
      name: 'Example Series Two',
      title: 'Example Series Two',
      year: 2021,
      image: 'http://images.example/cover/93002.jpg',
      rating: 8.1,
      addedAt: ADDED * S,
      categoryIds: ['9301'],
    });
  });

  it('a series is found by series_id only', () => {
    expect(readItem('series', { name: 'A', stream_id: 5 }, '1', SECRETS)).toBeUndefined();
  });
});

describe('readItem: the genre, for the home server’s index (US-64)', () => {
  it.each([
    ['Comedy, Drama', 'Comedy, Drama'],
    ['  كوميديا ', 'كوميديا'],
    ['', undefined],
    [null, undefined],
    [['Drama'], undefined],
  ])('%j → %j', (genre, expected) => {
    const film = { name: 'A', stream_id: 1, genre };
    const series = { name: 'A', series_id: 1, genre };
    expect(readItem('movie', film, undefined, SECRETS, 'server')?.genre).toBe(expected);
    expect(readItem('series', series, undefined, SECRETS, 'server')?.genre).toBe(expected);
    // A channel has none, and no device keeps one.
    for (const [kind, role] of [
      ['live', 'server'],
      ['movie', 'device'],
      ['movie', undefined],
    ] as const) {
      const item = readItem(kind, film, '1', SECRETS, role);
      expect(item?.name, `${kind}, ${String(role)}`).toBe('A');
      expect(item).not.toHaveProperty('genre');
    }
  });
});

describe('readItem: the TMDB number, for the home server (CMP-06)', () => {
  // Over 2,000,000,000 no title has one: a small number would be a real film's.
  it.each([
    [2_000_000_001, 2_000_000_001],
    ['2000000001', 2_000_000_001],
    [' 2000000001 ', 2_000_000_001],
    [1, 1],
    [2_147_483_647, 2_147_483_647],
    // None: what panels write for it.
    [0, undefined],
    ['0', undefined],
    ['', undefined],
    [null, undefined],
    // And rubbish.
    [-5, undefined],
    [2_000_000_000.5, undefined],
    ['2000000001.0', undefined],
    [2_147_483_648, undefined],
    ['20000000010000', undefined],
    ['tt2000000001', undefined],
    ['movie/2000000001', undefined],
    ['N/A', undefined],
    [true, undefined],
    [[2_000_000_001], undefined],
    [{ id: 2_000_000_001 }, undefined],
  ])('%j → %j', (tmdb, expected) => {
    const film = readItem('movie', { name: 'A', stream_id: 1, tmdb }, undefined, SECRETS, 'server');
    const show = readItem('series', { name: 'A', series_id: 1, tmdb }, '1', SECRETS, 'server');
    for (const item of [film, show]) {
      expect(item?.name).toBe('A');
      expect(item?.tmdbId).toBe(expected);
      expect(item !== undefined && 'tmdbId' in item).toBe(expected !== undefined);
    }
  });

  it('a field that isn’t there gives none, and `tmdb_id` isn’t a list’s', () => {
    const film = { name: 'A', stream_id: 1, tmdb_id: 2_000_000_001 };
    expect(readItem('movie', film, '1', SECRETS, 'server')).not.toHaveProperty('tmdbId');
  });

  it('on a device the field isn’t even read, and a channel has none', () => {
    const read = vi.fn(() => 2_000_000_001);
    const entry = {
      ...{ name: 'A', stream_id: 1, series_id: 1 },
      get tmdb() {
        return read();
      },
    };
    for (const [kind, role] of [
      ['movie', 'device'],
      ['series', 'device'],
      ['movie', undefined],
      ['live', 'server'],
    ] as const) {
      const item = readItem(kind, entry, '1', SECRETS, role);
      expect(item?.name, `${kind}, ${String(role)}`).toBe('A');
      expect(item).not.toHaveProperty('tmdbId');
    }
    expect(read).not.toHaveBeenCalled();
    expect(readItem('movie', entry, '1', SECRETS, 'server')?.tmdbId).toBe(2_000_000_001);
  });
});

describe('readItem: broken entries are skipped', () => {
  it.each([
    [null],
    [42],
    ['Example'],
    [['Example', 'entry']],
    [[]],
    [{ name: 'A' }],
    [{ name: 'A', stream_id: '' }],
    [{ name: 'A', stream_id: null }],
    [{ name: 'A', stream_id: 1.5 }],
    [{ stream_id: 1 }],
    [{ name: '', title: '  ', stream_id: 1 }],
  ])('%j', (entry) => {
    expect(readItem('movie', entry, '9201', SECRETS)).toBeUndefined();
  });
});
