import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  FULL_SPEC,
  HUGE_CATEGORY,
  HUGE_CATEGORY_ID,
  LARGEST_PROFILE_CATEGORY_BYTES,
  SAMPLE_SPEC,
  buildBundle,
  containsArabic,
  containsLatin,
  createCatalogue,
  jsonByteLength,
  planSizes,
  toXtreamJson,
  type CatalogueSpec,
  type SyntheticCatalogue,
} from './index.ts';
import { checkOutDir, SAMPLE_PATH, writeCatalogue } from './cli.ts';
import { createRng } from './prng.ts';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const MB = 1_000_000;

/** Every response of a catalogue that the tests compare, as one string. */
function fingerprint(catalogue: SyntheticCatalogue): string {
  const parts = [
    toXtreamJson(catalogue.liveCategories()),
    toXtreamJson(catalogue.vodCategories()),
    toXtreamJson(catalogue.seriesCategories()),
  ];
  for (const c of catalogue.liveCategories())
    parts.push(toXtreamJson(catalogue.liveStreams(c.category_id)));
  for (const c of catalogue.vodCategories())
    parts.push(toXtreamJson(catalogue.vodStreams(c.category_id)));
  for (const c of catalogue.seriesCategories())
    parts.push(toXtreamJson(catalogue.series(c.category_id)));
  return parts.join('\n');
}

// OD-01 / ADR-0019 naming patterns, as they must appear in category names.
const OD01_MARKERS = [
  '[مترجم]',
  'Subtitled',
  'English Sub',
  'Multi-Sub',
  '[مدبلج]',
  'MODBLJ',
  '[AR-DUB]',
];

function allCategoryNames(catalogue: SyntheticCatalogue): string[] {
  return [
    ...catalogue.liveCategories(),
    ...catalogue.vodCategories(),
    ...catalogue.seriesCategories(),
  ].map((c) => c.category_name);
}

function expectOd01Patterns(catalogue: SyntheticCatalogue): void {
  const names = allCategoryNames(catalogue);
  for (const marker of OD01_MARKERS)
    expect(
      names.some((n) => n.includes(marker)),
      marker,
    ).toBe(true);
  expect(
    names.some((n) => n.startsWith('FR | ')),
    'FR | prefix',
  ).toBe(true);
  expect(
    names.some((n) => n.startsWith('EN | ')),
    'EN | prefix',
  ).toBe(true);
  // Bilingual "English words | Arabic words".
  expect(
    names.some(
      (n) => /^[^|]*[A-Za-z][^|]* \| [^|]+$/.test(n) && containsArabic(n.split('|')[1] ?? ''),
    ),
  ).toBe(true);
  // A live country name in both scripts, as "Tunisia تونس".
  expect(catalogue.liveCategories().some((c) => c.category_name.includes('Tunisia تونس'))).toBe(
    true,
  );
  // Every name is a placeholder.
  for (const name of names) expect(name).toMatch(/Example|مثال/);
}

describe('determinism', () => {
  it('gives the same bytes for the same seed and other names for another seed', () => {
    const a = fingerprint(createCatalogue(SAMPLE_SPEC));
    const b = fingerprint(createCatalogue(SAMPLE_SPEC));
    const other = createCatalogue({ ...SAMPLE_SPEC, seed: 2 });
    expect(sha256(a)).toBe(sha256(b));
    expect(sha256(fingerprint(other))).not.toBe(sha256(a));
    const names = (c: SyntheticCatalogue): string[] => c.vodStreams().map((item) => item.name);
    expect(names(other)).not.toEqual(names(createCatalogue(SAMPLE_SPEC)));
  });

  it('builds a category, a detail or the whole list alike, in any order', () => {
    const fresh = createCatalogue(SAMPLE_SPEC);
    const info = fresh.vodInfo(200_010);
    const all = createCatalogue(SAMPLE_SPEC).vodStreams();
    const byCategory = fresh.vodCategories().flatMap((c) => fresh.vodStreams(c.category_id));
    expect(byCategory.map((item) => ({ ...item, num: 0 }))).toEqual(
      all.map((item) => ({ ...item, num: 0 })),
    );
    expect(info).toEqual(createCatalogue(SAMPLE_SPEC).vodInfo('200010'));
  });

  it('matches the committed sample (regenerate: pnpm --filter @salon/test-fixtures catalogue:sample)', () => {
    const committed: unknown = JSON.parse(readFileSync(SAMPLE_PATH, 'utf8'));
    expect(committed).toEqual(
      JSON.parse(JSON.stringify(buildBundle(createCatalogue(SAMPLE_SPEC)))),
    );
  });
});

describe('full-size catalogue (07 §4.1 QA-04, 04 §6.4, OD-01)', () => {
  const catalogue = createCatalogue(FULL_SPEC);

  it('has 181 live, 103 film and 67 series categories', () => {
    expect(catalogue.liveCategories()).toHaveLength(181);
    expect(catalogue.vodCategories()).toHaveLength(103);
    expect(catalogue.seriesCategories()).toHaveLength(67);
    const ids = allCategoryNames(catalogue).length;
    const unique = new Set(
      [
        ...catalogue.liveCategories(),
        ...catalogue.vodCategories(),
        ...catalogue.seriesCategories(),
      ].map((c) => c.category_id),
    );
    expect(unique.size).toBe(ids);
  });

  it('has 71,234 films, 73 % mp4 and 27 % mkv, each in one category with a unique ID', () => {
    const ids = new Set<number>();
    let mkv = 0;
    let mp4 = 0;
    let largest = 0;
    let large = 0;
    for (const category of catalogue.vodCategories()) {
      const films = catalogue.vodStreams(category.category_id);
      if (category.category_id === catalogue.special.largeVodCategoryId) large = films.length;
      else largest = Math.max(largest, films.length);
      expect(films.length).toBeGreaterThan(0);
      for (const film of films) {
        ids.add(film.stream_id);
        expect(film.category_id).toBe(category.category_id);
        if (film.container_extension === 'mkv') mkv += 1;
        else if (film.container_extension === 'mp4') mp4 += 1;
      }
    }
    expect(ids.size).toBe(71_234);
    expect(mkv).toBe(19_233); // floor(71,234 × 27 / 100)
    expect(mp4).toBe(52_001);
    expect(large).toBe(5_000);
    expect(largest).toBeLessThan(5_000); // the 5,000-film category is the largest
    expect(catalogue.summary()).toMatchObject({
      films: 71_234,
      filmsMkv: 19_233,
      filmsMp4: 52_001,
    });
  });

  it('has 8,573 series and a 2,000-channel live category', () => {
    const seriesIds = new Set(
      catalogue
        .seriesCategories()
        .flatMap((c) => catalogue.series(c.category_id).map((s) => s.series_id)),
    );
    expect(seriesIds.size).toBe(8_573);
    expect(catalogue.liveStreams(catalogue.special.largeLiveCategoryId)).toHaveLength(2_000);
    const channels = catalogue
      .liveCategories()
      .reduce((n, c) => n + catalogue.liveStreams(c.category_id).length, 0);
    expect(channels).toBe(FULL_SPEC.live.channels);
  });

  it('is about 31 MB of JSON for the unfiltered lists (ADR-0011 §6)', () => {
    const bytes =
      jsonByteLength(catalogue.liveStreams()) +
      jsonByteLength(catalogue.vodStreams()) +
      jsonByteLength(catalogue.series());
    expect(bytes).toBeGreaterThan(28 * MB);
    expect(bytes).toBeLessThan(38 * MB);
  });

  it('mixes Latin and Arabic script in item names', () => {
    const names = catalogue.vodStreams().map((film) => film.name);
    const share = (test: (name: string) => boolean): number =>
      names.filter(test).length / names.length;
    expect(share(containsArabic)).toBeGreaterThan(0.3);
    expect(share(containsLatin)).toBeGreaterThan(0.5);
    expect(share((n) => containsArabic(n) && containsLatin(n))).toBeGreaterThan(0.2);
    // Forms the Arabic normaliser maps (ADR-0019 §7) all occur.
    const text = names.join(' ');
    const forms = [
      'أ',
      'إ',
      'آ',
      'ة',
      'ى',
      String.fromCharCode(0x640),
      String.fromCharCode(0x64e),
      '٢',
    ];
    for (const form of forms)
      expect(text.includes(form), `form U+${form.charCodeAt(0).toString(16)}`).toBe(true);
  });

  it('gives a TMDB number to two titles in three, in the ways of the panels (CMP-06)', () => {
    for (const titles of [catalogue.vodStreams(), catalogue.series()]) {
      const given = titles.map(({ tmdb }) => tmdb);
      const said = given.filter((tmdb) => Number(tmdb) > 0);
      const none = given.filter((tmdb) => !(Number(tmdb) > 0));
      expect(new Set(said.map((tmdb) => typeof tmdb))).toEqual(new Set(['string', 'number']));
      expect(new Set(said.map(Number)).size).toBe(said.length);
      expect(new Set(none)).toEqual(new Set(['', null, 0, '0', 'N/A']));
      expect(said.length / given.length).toBeCloseTo(2 / 3, 1);
    }
  });

  it('names categories with every OD-01 pattern, around placeholder words', () => {
    expectOd01Patterns(catalogue);
  });

  it('answers player_api actions like a panel', () => {
    const vodCategory = catalogue.special.largeVodCategoryId;
    expect(catalogue.respond('get_vod_categories')).toEqual(catalogue.vodCategories());
    expect(catalogue.respond('get_vod_streams', { category_id: vodCategory })).toEqual(
      catalogue.vodStreams(vodCategory),
    );
    expect(catalogue.respond('get_live_streams', { category_id: '999999' })).toEqual([]);
    expect(catalogue.respond('get_vod_info', { vod_id: '200001' })).toEqual(
      catalogue.vodInfo(200_001),
    );
    expect(catalogue.respond('get_series_info', { series_id: '8573' })).toEqual(
      catalogue.seriesInfo(8_573),
    );
    expect(catalogue.respond('get_vod_info', { vod_id: '1' })).toBeUndefined();
    expect(catalogue.respond('get_series_info', { series_id: '8574' })).toBeUndefined();
    expect(catalogue.respond('get_short_epg')).toBeUndefined();
  });
});

describe('response shapes (research §2.3)', () => {
  const catalogue = createCatalogue(SAMPLE_SPEC);
  const keys = (value: object): string[] => Object.keys(value);

  it('lists categories as { category_id: string, category_name, parent_id: 0 }', () => {
    const categories = [
      ...catalogue.liveCategories(),
      ...catalogue.vodCategories(),
      ...catalogue.seriesCategories(),
    ];
    expect(categories.length).toBeGreaterThan(0);
    for (const category of categories) {
      expect(keys(category)).toEqual(['category_id', 'category_name', 'parent_id']);
      expect(category.category_id).toMatch(/^\d+$/);
      expect(category.parent_id).toBe(0);
    }
  });

  it('has the Xtream fields and types in list items', () => {
    const live = catalogue.liveStreams()[0];
    const film = catalogue.vodStreams()[0];
    const series = catalogue.series()[0];
    expect(keys(live ?? {})).toEqual([
      'num',
      'name',
      'stream_type',
      'stream_id',
      'stream_icon',
      'epg_channel_id',
      'added',
      'category_id',
      'category_ids',
      'custom_sid',
      'tv_archive',
      'direct_source',
      'tv_archive_duration',
      'thumbnail',
    ]);
    expect(keys(film ?? {})).toEqual([
      'num',
      'name',
      'title',
      'year',
      'stream_type',
      'stream_id',
      'stream_icon',
      'rating',
      'rating_5based',
      'added',
      'category_id',
      'category_ids',
      'container_extension',
      'custom_sid',
      'direct_source',
      'tmdb',
    ]);
    expect(keys(series ?? {})).toEqual([
      'num',
      'name',
      'title',
      'year',
      'stream_type',
      'series_id',
      'cover',
      'plot',
      'cast',
      'director',
      'genre',
      'release_date',
      'releaseDate',
      'last_modified',
      'rating',
      'rating_5based',
      'backdrop_path',
      'youtube_trailer',
      'tmdb',
      'episode_run_time',
      'category_id',
      'category_ids',
    ]);
    for (const item of catalogue.vodStreams()) {
      expect(typeof item.stream_id).toBe('number');
      expect(item.category_id).toMatch(/^\d+$/);
      expect(item.added).toMatch(/^\d{10}$/);
      expect(item.rating).toMatch(/^\d\.\d$/);
      expect(['mp4', 'mkv']).toContain(item.container_extension);
    }
    for (const item of catalogue.liveStreams()) expect(item.stream_type).toBe('live');
    for (const category of catalogue.vodCategories()) {
      catalogue.vodStreams(category.category_id).forEach((item, k) => expect(item.num).toBe(k + 1));
    }
  });

  it('has get_vod_info { info, movie_data } without audio, video or subtitles (OD-01)', () => {
    for (const film of catalogue.vodStreams()) {
      const detail = catalogue.vodInfo(film.stream_id);
      expect(detail).toBeDefined();
      if (detail === undefined) continue;
      expect(keys(detail)).toEqual(['info', 'movie_data']);
      for (const absent of ['audio', 'video', 'subtitles'])
        expect(detail.info).not.toHaveProperty(absent);
      expect(detail.info.name).toBe(film.name);
      expect(detail.info.duration).toMatch(/^\d\d:\d\d:\d\d$/);
      expect(detail.movie_data).toMatchObject({
        stream_id: film.stream_id,
        container_extension: film.container_extension,
        category_id: film.category_id,
      });
    }
  });

  it('has get_series_info with episodes keyed by season number and unique string IDs', () => {
    const episodeIds = new Set<string>();
    let withoutSeasons = 0;
    for (const item of catalogue.series()) {
      const detail = catalogue.seriesInfo(String(item.series_id));
      expect(detail).toBeDefined();
      if (detail === undefined) continue;
      expect(keys(detail)).toEqual(['seasons', 'info', 'episodes']);
      expect(detail.info.name).toBe(item.name);
      const seasonKeys = Object.keys(detail.episodes);
      expect(seasonKeys.length).toBeGreaterThan(0);
      seasonKeys.forEach((key, k) => expect(key).toBe(String(k + 1)));
      // An empty `seasons` list is allowed; otherwise its counts match the episodes.
      const counts = detail.seasons.map((s) => s.episode_count);
      if (counts.length === 0) withoutSeasons += 1;
      expect(counts).toEqual(
        counts.length === 0 ? [] : seasonKeys.map((key) => detail.episodes[key]?.length),
      );
      for (const [key, episodes] of Object.entries(detail.episodes)) {
        for (const episode of episodes) {
          expect(typeof episode.id).toBe('string');
          expect(episode.season).toBe(Number(key));
          expect(['mp4', 'mkv']).toContain(episode.container_extension);
          episodeIds.add(episode.id);
        }
      }
    }
    expect(episodeIds.size).toBe(
      catalogue
        .series()
        .reduce(
          (n, s) =>
            n + Object.values(catalogue.seriesInfo(s.series_id)?.episodes ?? {}).flat().length,
          0,
        ),
    );
    expect(withoutSeasons).toBeLessThan(catalogue.series().length);
  });
});

describe('huge category (ADR-0004 §7, CATEGORY_TOO_LARGE)', () => {
  it('is absent unless asked for', () => {
    const catalogue = createCatalogue(SAMPLE_SPEC);
    expect(catalogue.special.hugeVodCategoryId).toBeNull();
    expect(catalogue.vodCategories().map((c) => c.category_id)).not.toContain(HUGE_CATEGORY_ID);
    expect(catalogue.hugeFilmCount()).toBe(0);
  });

  it('is above every profile byte limit with the default size', () => {
    const catalogue = createCatalogue({ ...FULL_SPEC, huge: HUGE_CATEGORY });
    expect(catalogue.vodCategories().at(-1)?.category_id).toBe(HUGE_CATEGORY_ID);
    const bytes = jsonByteLength(catalogue.vodStreams(HUGE_CATEGORY_ID));
    expect(bytes).toBeGreaterThanOrEqual(HUGE_CATEGORY.minBytes);
    expect(bytes).toBeGreaterThan(LARGEST_PROFILE_CATEGORY_BYTES);
  });

  it('stops at the first film past minBytes, and its films have details', () => {
    const spec: CatalogueSpec = { ...SAMPLE_SPEC, huge: { minBytes: 50_000 } };
    const catalogue = createCatalogue(spec);
    const films = catalogue.vodStreams(HUGE_CATEGORY_ID);
    expect(films).toHaveLength(catalogue.hugeFilmCount());
    expect(jsonByteLength(films)).toBeGreaterThanOrEqual(50_000);
    expect(jsonByteLength(films.slice(0, -1))).toBeLessThan(50_000);
    expect(jsonByteLength(films, 'php')).toBeGreaterThanOrEqual(50_000);
    const last = films.at(-1);
    expect(last && catalogue.vodInfo(last.stream_id)?.movie_data.category_id).toBe(
      HUGE_CATEGORY_ID,
    );
    expect(catalogue.vodStreams()).toHaveLength(SAMPLE_SPEC.vod.films + films.length);
  });
});

describe('content-free output (ADR-0001)', () => {
  it('uses only .example hosts and no IDs that point at real titles', () => {
    const catalogue = createCatalogue(SAMPLE_SPEC);
    const text = JSON.stringify(buildBundle(catalogue));
    const hosts = new Set([...text.matchAll(/https?:\/\/([^/:"]+)/g)].map((m) => m[1]));
    expect([...hosts]).toEqual(['images.example']);
    // TMDB counts from 1: a number under 2,000,000,000 could be a real title's (CMP-06).
    const titles = [...catalogue.vodStreams(), ...catalogue.series()];
    const numbers = titles.map(({ tmdb }) => Number(tmdb)).filter((number) => number > 0);
    expect(numbers.length).toBeGreaterThan(0);
    for (const number of numbers) expect(number).toBeGreaterThan(2_000_000_000);
    expect(() =>
      createCatalogue({ ...SAMPLE_SPEC, imageBaseUrl: 'http://cdn.example.com/' }),
    ).toThrow(RangeError);
  });

  it('covers every OD-01 pattern even in the small sample', () => {
    expectOd01Patterns(createCatalogue(SAMPLE_SPEC));
  });
});

describe('helpers', () => {
  it('planSizes splits a total exactly within bounds', () => {
    for (const [total, count, max] of [
      [100, 10, 30],
      [71_234, 102, 4_000],
      [7, 7, 1],
      [50, 3, 20],
    ] as const) {
      const sizes = planSizes(total, count, max, createRng(total));
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(total);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(max);
    }
    expect(() => planSizes(10, 2, 4, createRng(1))).toThrow(RangeError);
  });

  it("escapes like PHP's json_encode on request", () => {
    const value = { name: 'Été | عربي', url: 'http://images.example/p/1.jpg' };
    const php = toXtreamJson(value, 'php');
    expect(php).toMatch(/^[\x20-\x7e]*$/);
    expect(php).not.toMatch(/[^\\]\//);
    expect(JSON.parse(php)).toEqual(value);
    expect(toXtreamJson(value)).toBe(JSON.stringify(value));
  });
});

describe('CLI', () => {
  const temp = mkdtempSync(join(tmpdir(), 'salon-catalogue-'));
  afterAll(() => rmSync(temp, { recursive: true, force: true }));
  const repoRoot = resolve(import.meta.dirname, '../../..');

  it('writes the same tree twice, with unfiltered lists equal to the library', async () => {
    const out = join(temp, 'sample');
    const options = { out, spec: SAMPLE_SPEC, details: 'first', escape: 'none' } as const;
    const first = await writeCatalogue(options);
    const second = await writeCatalogue(options);
    expect(second['sha256']).toBe(first['sha256']);
    const catalogue = createCatalogue(SAMPLE_SPEC);
    expect(readFileSync(join(out, 'get_vod_streams.json'), 'utf8')).toBe(
      toXtreamJson(catalogue.vodStreams()),
    );
    expect(readFileSync(join(out, 'get_series.json'), 'utf8')).toBe(
      toXtreamJson(catalogue.series()),
    );
    expect(readFileSync(join(out, 'get_live_streams.json'), 'utf8')).toBe(
      toXtreamJson(catalogue.liveStreams()),
    );
    const category = catalogue.special.largeVodCategoryId;
    expect(
      JSON.parse(readFileSync(join(out, 'get_vod_streams', `${category}.json`), 'utf8')),
    ).toEqual(catalogue.vodStreams(category));
    expect(existsSync(join(out, 'get_vod_info', '200001.json'))).toBe(true);
    expect(existsSync(join(out, 'get_series_info', '1.json'))).toBe(true);
  });

  it('refuses a folder inside the repository outside out/', () => {
    expect(() => checkOutDir(join(repoRoot, 'packages', 'x'), repoRoot)).toThrow(/outside out/);
    expect(() => checkOutDir(repoRoot, repoRoot)).toThrow(/outside out/);
    expect(() => checkOutDir(join(repoRoot, 'out'), repoRoot)).toThrow(/outside out/);
    expect(() => checkOutDir(join(repoRoot, 'out', 'catalogue'), repoRoot)).not.toThrow();
    expect(() => checkOutDir(join(temp, 'elsewhere'), repoRoot)).not.toThrow();
  });

  it('runs with Node type stripping and refuses a non-empty foreign folder', () => {
    const cli = join(import.meta.dirname, 'cli.ts');
    expect(execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' })).toContain(
      '--huge',
    );
    const foreign = mkdtempSync(join(temp, 'foreign-'));
    writeFileSync(join(foreign, 'keep.txt'), 'x');
    expect(() =>
      execFileSync(process.execPath, [cli, '--size', 'sample', '--out', foreign], {
        stdio: 'pipe',
      }),
    ).toThrow();
    expect(readFileSync(join(foreign, 'keep.txt'), 'utf8')).toBe('x');
  });
});
