// The several-accounts catalogues (QA-02b): their data, what CORE-18a reads in their category
// names, the Xtream answers each account's panel gives and its FixtureStore. The mock serving
// them over HTTP is tested in mock-provider/accounts-http.test.ts.
import { CONTENT_LANGUAGE_RULES, classifyCategory, type LangTag } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { FIXTURE_IDS } from '../src/xtream/constants.ts';
import type { FixtureStore } from '../src/xtream/responder.ts';
import {
  MOCK_ACCOUNT_CATALOGUES,
  MOCK_CASES,
  MOCK_CATALOGUES,
  copiesOf,
  episodeId,
  isMockCatalogueName,
  type MockAccountCatalogue,
  type MockCategory,
} from './catalogues.ts';
import { accountFixtureStore } from './store.ts';
import { accountAnswer, hasStream } from './xtream.ts';

const all = MOCK_CATALOGUES.map((name) => MOCK_ACCOUNT_CATALOGUES[name]);
const NOW = Date.UTC(2026, 11, 20, 9, 30);

type Named = { readonly id: number; readonly name: string; readonly work?: string };
const categoriesOf = (c: MockAccountCatalogue): readonly MockCategory<Named>[] => [
  ...c.live,
  ...c.vod,
  ...c.series,
];
const itemsOf = (c: MockAccountCatalogue): readonly Named[] =>
  categoriesOf(c).flatMap((category) => category.items);
const json = (value: unknown): Record<string, unknown>[] => value as Record<string, unknown>[];

/** An EPG text as the app decodes it: base64 of UTF-8. */
const decode = (text: unknown): string =>
  new TextDecoder().decode(Uint8Array.from(atob(String(text)), (ch) => ch.charCodeAt(0)));

describe('three placeholder accounts (QA-02b)', () => {
  it('each with its own placeholder account and nickname', () => {
    expect(all.map((c) => [c.name, c.label, c.credentials])).toEqual([
      ['a', 'Example A', { username: 'USER', password: 'PASS' }],
      ['b', 'Example B', { username: 'USER2', password: 'PASS2' }],
      ['c', 'Example C', { username: 'USER3', password: 'PASS3' }],
    ]);
    expect(isMockCatalogueName('b')).toBe(true);
    expect(isMockCatalogueName('standard')).toBe(false);
  });

  it("keeps every ID in its account's range, once, away from the hand-written and QA-04 IDs", () => {
    const seen = new Set<number>();
    for (const [index, c] of all.entries()) {
      const prefix = String(61 + index);
      for (const category of categoriesOf(c)) {
        expect(String(category.id).startsWith(prefix), category.name).toBe(true);
        expect(seen.has(category.id)).toBe(false);
        seen.add(category.id);
      }
      for (const item of itemsOf(c)) {
        expect(String(item.id)).toMatch(new RegExp(`^${prefix}\\d{4}$`));
        expect(seen.has(item.id)).toBe(false);
        seen.add(item.id);
      }
    }
    const handWritten = Object.values(FIXTURE_IDS).map(Number);
    expect(handWritten.some((id) => seen.has(id))).toBe(false);
  });

  it('names nothing real: every name holds "Example" or the Arabic "مثال"', () => {
    for (const c of all) {
      for (const named of [...categoriesOf(c), ...itemsOf(c)]) {
        expect(/example|مثال/i.test(named.name), named.name).toBe(true);
      }
      for (const category of c.series) {
        for (const show of category.items) {
          expect(/example|^Épisode \{e\}$/i.test(show.episodeTitle), show.episodeTitle).toBe(true);
        }
      }
    }
  });

  it('writes the same works in many ways: prefixes, quality words, years, accents, Arabic and mixed scripts', () => {
    const names = all.flatMap((c) => [...categoriesOf(c), ...itemsOf(c)].map((n) => n.name));
    const has = (pattern: RegExp): boolean => names.some((name) => pattern.test(name));
    for (const pattern of [
      /^FR: /,
      /^\|FR\| /,
      /^FR \| /,
      /^fr - /,
      /^French /,
      /^France /,
      / HD$/,
      / FHD$/,
      / 4K /,
      /\[MULTI\]/,
      /\(\d{4}\)$/,
      / \d{4}$/,
      /[éÉ]/,
      /^[؀-ۿ ]+$/,
      /[A-Za-z].*[؀-ۿ]/,
    ]) {
      expect(has(pattern), String(pattern)).toBe(true);
    }
  });

  it('overlaps: works in all three, in two, and in one only, of every kind', () => {
    const accountsOf = (work: string): string[] => [
      ...new Set(copiesOf(work).map((c) => c.catalogue)),
    ];
    for (const work of [
      'info',
      'debats',
      'ar-first',
      'grand-film',
      'etrange',
      'night-story',
      'saga',
    ]) {
      expect(accountsOf(work), work).toEqual(['a', 'b', 'c']);
    }
    for (const work of ['monde', 'sport-2', 'petit-film', 'sequel-1', 'famille', 'detective']) {
      expect(accountsOf(work), work).toHaveLength(2);
    }
    for (const work of ['region', 'film-seul', 'ar-third', 'sequel-3']) {
      expect(accountsOf(work), work).toHaveLength(1);
    }
    const kinds = (work: string) => new Set(copiesOf(work).map((c) => c.kind));
    expect(kinds('info')).toEqual(new Set(['live']));
    expect(kinds('etrange')).toEqual(new Set(['movie']));
    expect(kinds('saga')).toEqual(new Set(['series']));
  });

  it('lists every copy of a work, account by account, in provider order', () => {
    expect(copiesOf('info').map((c) => [c.catalogue, c.id, c.name, c.categoryId])).toEqual([
      ['a', '611001', 'FR: Example Info HD', '6110'],
      ['b', '621001', 'Example Info HD', '6210'],
      ['b', '621002', 'Example Info FHD', '6210'],
      ['c', '631001', '|FR| Example Info', '6310'],
    ]);
    expect(copiesOf('nothing')).toEqual([]);
  });
});

describe('the cases (MOCK_CASES)', () => {
  const works = new Set(all.flatMap((c) => itemsOf(c).map((item) => item.work)));

  it('name works that exist, each case once', () => {
    expect(new Set(MOCK_CASES.map((c) => c.id)).size).toBe(MOCK_CASES.length);
    for (const c of MOCK_CASES) {
      for (const work of c.works) expect(works.has(work), `${c.id}: ${work}`).toBe(true);
    }
  });

  it('the tie: two copies of one channel in account b', () => {
    expect(copiesOf('info').filter((c) => c.catalogue === 'b')).toHaveLength(2);
  });

  it("the ambiguous pair: a's 1984 film and b's yearless copy of the 2019 one fold to one title", () => {
    const [a1984] = copiesOf('voyage-1984');
    const [b2019, c2019] = copiesOf('voyage-2019');
    expect([a1984?.catalogue, b2019?.catalogue, c2019?.catalogue]).toEqual(['a', 'b', 'c']);
    const fold = (name = '') => name.toLowerCase().replace(/\s*\(\d{4}\)$/, '');
    expect(fold(a1984?.name)).toBe(fold(b2019?.name));
    expect(
      MOCK_ACCOUNT_CATALOGUES.b.vod[0]?.items.find((f) => f.work === 'voyage-2019')?.year,
    ).toBe(undefined);
    expect(c2019?.name).toBe('Example Voyage (2019)');
  });

  it("episodes: b has a third season of the saga, and lacks the detective's S1E3", () => {
    const shows = (work: string) =>
      all.flatMap((c) => c.series.flatMap((cat) => cat.items.filter((s) => s.work === work)));
    expect(shows('saga').map((s) => s.seasons)).toEqual([
      [3, 3],
      [3, 3, 2],
      [3, 3],
    ]);
    expect(shows('detective').map((s) => s.seasons)).toEqual([[3], [2]]);
  });
});

describe('category names as CORE-18a reads them (ADR-0019 §1; the matcher keys on these tags)', () => {
  const TAGS: Readonly<Record<number, readonly LangTag[]>> = {
    6110: ['fr'],
    6210: ['fr'],
    6310: ['fr'],
    6111: ['fr'],
    6211: ['fr'],
    6212: [],
    6311: [],
    6112: ['other'],
    6312: ['other'],
    6113: ['ar'],
    6213: ['ar'],
    6313: ['ar'],
    6114: [],
    6314: [],
    6115: ['ar'],
    6214: ['ar'],
    6140: ['fr'],
    6240: ['fr'],
    6340: ['fr'],
    // Country names count on live categories only (ADR-0020 §2.1): untagged.
    6341: [],
    6141: ['sub'],
    6342: ['sub'],
    6142: ['en'],
    6242: ['en'],
    6143: ['ar'],
    6343: ['ar'],
    6170: ['fr'],
    6270: ['fr'],
    6370: ['fr'],
    6171: ['en'],
    6271: ['en'],
  };

  it('gives every category the tags the cases rely on', () => {
    const kinds = [
      ['live', 'live'],
      ['vod', 'movie'],
      ['series', 'series'],
    ] as const;
    let checked = 0;
    for (const c of all) {
      for (const [field, kind] of kinds) {
        for (const category of c[field]) {
          const tags = classifyCategory(category.name, kind, CONTENT_LANGUAGE_RULES).tags;
          expect(tags, category.name).toEqual(TAGS[category.id]);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(Object.keys(TAGS).length);
  });

  it('writes one group three ways: no two accounts spell their French news category alike', () => {
    const names = [6110, 6210, 6310].map(
      (id) => all.flatMap((c) => c.live).find((category) => category.id === id)?.name,
    );
    expect(new Set(names).size).toBe(3);
  });
});

describe("an account's panel answers (accountAnswer)", () => {
  const b = MOCK_ACCOUNT_CATALOGUES.b;

  it('lists its own categories of each kind, in its order', () => {
    expect(json(accountAnswer(b, 'get_live_categories', {}, NOW))).toEqual(
      b.live.map((c) => ({ category_id: String(c.id), category_name: c.name, parent_id: 0 })),
    );
    expect(
      json(accountAnswer(b, 'get_vod_categories', {}, NOW)).map((c) => c['category_id']),
    ).toEqual(['6240', '6242']);
    expect(json(accountAnswer(b, 'get_series_categories', {}, NOW))).toHaveLength(2);
  });

  it("one category's items, numbered across the kind; the whole kind without a category", () => {
    const sports = json(accountAnswer(b, 'get_live_streams', { category_id: '6211' }, NOW));
    expect(sports.map((s) => [s['num'], s['stream_id'], s['name'], s['category_id']])).toEqual([
      [5, 621101, 'Example Sport 1 FHD', '6211'],
      [6, 621102, 'Example Sport 2', '6211'],
    ]);
    expect(sports[0]).toMatchObject({
      stream_type: 'live',
      stream_icon: '',
      epg_channel_id: 'example-sport-1',
    });
    expect(json(accountAnswer(b, 'get_live_streams', {}, NOW))).toHaveLength(10);
    expect(json(accountAnswer(b, 'get_live_streams', { category_id: '' }, NOW))).toHaveLength(10);
    expect(json(accountAnswer(b, 'get_live_streams', { category_id: '6110' }, NOW))).toEqual([]);
  });

  it('films with their year field or none, and their container', () => {
    const films = json(accountAnswer(b, 'get_vod_streams', { category_id: '6240' }, NOW));
    expect(films.map((f) => [f['name'], f['year'], f['container_extension']])).toEqual([
      ['Example Grand Film [MULTI] 2021', '', 'mp4'],
      ['EXAMPLE LE FILM ETRANGE 2018', '', 'mp4'],
      ['Example Petit Film (2010)', '2010', 'mp4'],
      ['Example Night Story', '2022', 'mp4'],
      ['EXAMPLE VOYAGE', '', 'mp4'],
    ]);
    const a = MOCK_ACCOUNT_CATALOGUES.a;
    const etrange = json(accountAnswer(a, 'get_vod_streams', { category_id: '6140' }, NOW))[1];
    expect(etrange).toMatchObject({ stream_id: 614002, container_extension: 'mkv', is_adult: '0' });
  });

  it("a film's detail, a series' detail with its seasons and episodes, else nothing", () => {
    expect(accountAnswer(b, 'get_vod_info', { vod_id: '624003' }, NOW)).toMatchObject({
      info: { name: 'Example Petit Film (2010)', release_date: '2010-01-01' },
      movie_data: { stream_id: 624003, category_id: '6240', container_extension: 'mp4' },
    });
    const saga = accountAnswer(b, 'get_series_info', { series_id: '627001' }, NOW) as {
      seasons: { season_number: number; episode_count: number }[];
      info: { name: string; year: string };
      episodes: Record<
        string,
        { id: string; episode_num: number; title: string; season: number }[]
      >;
    };
    expect(saga.info).toMatchObject({ name: 'FR - Example Saga', year: '2020' });
    expect(saga.seasons.map((s) => [s.season_number, s.episode_count])).toEqual([
      [1, 3],
      [2, 3],
      [3, 2],
    ]);
    expect(saga.episodes['3']?.map((e) => [e.id, e.episode_num, e.title, e.season])).toEqual([
      [String(episodeId(627001, 3, 1)), 1, 'Épisode 1', 3],
      ['627001302', 2, 'Épisode 2', 3],
    ]);
    const detective = accountAnswer(b, 'get_series_info', { series_id: '627101' }, NOW) as {
      episodes: Record<string, { title: string }[]>;
    };
    expect(detective.episodes['1']?.map((e) => e.title)).toEqual([
      'Example Detective 1x01',
      'Example Detective 1x02',
    ]);
    expect(accountAnswer(b, 'get_vod_info', { vod_id: '614003' }, NOW)).toBeUndefined();
    expect(accountAnswer(b, 'get_series_info', { series_id: '617001' }, NOW)).toBeUndefined();
    expect(accountAnswer(b, 'get_vod_info', {}, NOW)).toBeUndefined();
  });

  it('a short EPG from the current hour: the same programmes for the same channel in every account', () => {
    type Listing = Record<string, unknown>;
    const epg = (c: MockAccountCatalogue, id: string, limit?: string): Listing[] =>
      (
        accountAnswer(
          c,
          'get_short_epg',
          limit === undefined ? { stream_id: id } : { stream_id: id, limit },
          NOW,
        ) as { epg_listings: Listing[] }
      ).epg_listings;
    const a = epg(MOCK_ACCOUNT_CATALOGUES.a, '611001');
    expect(a).toHaveLength(4);
    const hour = Date.UTC(2026, 11, 20, 9) / 1000;
    expect(a[0]).toMatchObject({
      start_timestamp: String(hour),
      stop_timestamp: String(hour + 3_600),
      start: '2026-12-20 09:00:00',
      channel_id: 'example-info',
    });
    expect(decode(a[0]?.['title'])).toMatch(/^Example Programme [1-6]$/);
    expect(decode(a[0]?.['description'])).toBe('An example programme.');
    const titles = (listings: Listing[]) => listings.map((l) => decode(l['title']));
    expect(titles(epg(b, '621002'))).toEqual(titles(a));
    expect(titles(epg(MOCK_ACCOUNT_CATALOGUES.c, '631001'))).toEqual(titles(a));
    expect(epg(b, '621001', '2')).toHaveLength(2);
    expect(epg(b, '621001', 'lots')).toHaveLength(4);
    expect(accountAnswer(b, 'get_short_epg', { stream_id: '611001' }, NOW)).toBeUndefined();
  });

  it("knows its streams: channels, films and episodes, never another account's", () => {
    expect(hasStream(b, 'live', '621001')).toBe(true);
    expect(hasStream(b, 'movie', '624005')).toBe(true);
    expect(hasStream(b, 'series', String(episodeId(627001, 3, 2)))).toBe(true);
    expect(hasStream(b, 'series', String(episodeId(627101, 1, 3)))).toBe(false);
    expect(hasStream(b, 'series', '627001')).toBe(false);
    expect(hasStream(b, 'live', '611001')).toBe(false);
    expect(hasStream(b, 'movie', '621001')).toBe(false);
    expect(hasStream(b, 'radio', '621001')).toBe(false);
  });
});

describe('accountFixtureStore', () => {
  const base: FixtureStore = {
    file: (path) =>
      ({
        'account/active.json': JSON.stringify({
          user_info: { username: 'USER', password: 'PASS', status: 'Active' },
          server_info: { url: 'provider.example' },
        }),
        'account/refused.json': '{"user_info":{"auth":0}}',
        'errors/null.json': 'null',
        'categories/live.json': '[]',
      })[path],
    generated: () => ['["standard"]'],
    huge: () => ['["huge"]'],
  };

  it("answers the account fixtures with the account's own credentials, the error pages as they are", () => {
    const store = accountFixtureStore('c', { base });
    expect(JSON.parse(store.file('account/active.json') ?? '')).toEqual({
      user_info: { username: 'USER3', password: 'PASS3', status: 'Active' },
      server_info: { url: 'provider.example' },
    });
    expect(store.file('account/refused.json')).toBe('{"user_info":{"auth":0}}');
    expect(store.file('account/nope.json')).toBeUndefined();
    expect(store.file('errors/null.json')).toBe('null');
  });

  it('never the standard catalogue: lists and details come from the account catalogue', () => {
    const store = accountFixtureStore('a', { base, now: () => NOW });
    expect(store.file('categories/live.json')).toBeUndefined();
    const pieces = store.generated('get_live_streams', { category_id: '6112' }) ?? [];
    expect(pieces).toHaveLength(2);
    expect(JSON.parse(pieces.join(''))).toMatchObject([{ stream_id: 611201 }]);
    expect(store.generated('get_live_streams', { category_id: '9101' })).toEqual(['[]']);
    expect(store.generated('get_vod_info', { vod_id: '92001' })).toBeUndefined();
    expect(
      JSON.parse((store.generated('get_vod_info', { vod_id: '614001' }) ?? []).join('')),
    ).toMatchObject({
      movie_data: { stream_id: 614001 },
    });
    expect(store.huge()).toEqual(['["huge"]']);
  });
});
