// The finder's question by title (CORE-21; ADR-0020 §2.4): a household whose providers name their
// categories, and their films, each in its own way. It runs as finder.test.ts does (the real data
// runtime, RPC and pool), and the home server is a stand-in for the companion's calls around the real
// matcher (core/search), so what is found is what the index would find. Every name is invented.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flush, NOW, RecordingLogger, testClock } from '../../data/catalogue.test-support.ts';
import {
  classifyCategory,
  CONTENT_LANGUAGE_RULES,
  fail,
  itemTitleOf,
  type Account,
  type AccountId,
  type CatalogueKind,
  type Category,
  type ErrorCode,
  type ItemSummary,
} from '../../domain/index.ts';
import type { SearchRequest, SearchResults } from '../../ports/index.ts';
import { createSearchEngine, searchRowOf } from '../../search/index.ts';
import { HOUR } from '../accounts/accounts.test-support.ts';
import { indexOf, SEARCHES } from '../search/account-indexes.test-support.ts';
import { openLibraryChoices } from '../search/search-service.test-support.ts';
import { createTitleIndex } from '../search/title-index.ts';
import { nameOf, setupFinder, type FinderSetup, type TestFinder } from './finder.test-support.ts';
import { accountOf } from './sources.test-support.ts';
import type { AccountSearch, FindOpts, FindOrigin } from './types.ts';

interface Titled {
  readonly id: number;
  readonly name: string;
  readonly year?: number;
}
interface Film extends Titled {
  readonly ext: 'mp4';
}
interface Show extends Titled {
  readonly seasons: readonly number[];
  readonly episodeTitle: string;
}
interface Shelf<T> {
  readonly id: number;
  readonly name: string;
  readonly items: readonly T[];
}
interface Panel {
  readonly live: readonly Shelf<Titled>[];
  readonly vod: readonly Shelf<Film>[];
  readonly series: readonly Shelf<Show>[];
}

let lastId = 1000;
const film = (name: string, year?: number): Film => ({
  ...{ id: ++lastId, name, ext: 'mp4' },
  ...(year === undefined ? {} : { year }),
});
const show = (name: string, seasons: readonly number[], year?: number): Show => ({
  ...{ id: ++lastId, name, seasons, episodeTitle: 'Episode {e}' },
  ...(year === undefined ? {} : { year }),
});
const shelf = <T>(name: string, ...items: readonly T[]): Shelf<T> => ({
  id: ++lastId,
  name,
  items,
});
const panel = (o: Partial<Panel>): Panel => ({ live: [], vod: [], series: [], ...o });

/** The shelf of an index whose titles are in no category. */
const NOWHERE = 0;

/** The film that fails, as account 1's provider writes it. */
const LARKHOLLOW = film('FR: Larkhollow (2021)');
const SUBTITLED = film('Larkhollow [VOSTFR]');
/** The same film where its provider says no language, and an older one that gives no year. */
const UNSTATED = film('Larkhollow (2021)');
const CLASSIC = film('FR: Larkhollow');
const OX = film('Ox (2009)');
const VOSTFR = film('Larkhollow (2021) VOSTFR');
const TURKISH = film('Larkhollow (2021) [TR]');
const SANDS = film('AR | مدينة الرمال', 2023);
/** Two that name no language, on a shelf whose name isn't sure either, and on one of Tunisian films. */
const HARBOUR = film('Low Harbour (2020)');
const ORCHARD = film('Last Orchard');
const PALMS = show('FR: Example Palms (2022)', [3]);
const MINE = panel({
  live: [shelf('FR • SPORT', { id: 71, name: 'FR: Channel A HD' })],
  vod: [
    shelf('FR • CINEMA', LARKHOLLOW, SUBTITLED, UNSTATED, OX),
    shelf('FR | CLASSICS', CLASSIC, VOSTFR),
    shelf('VOD | ACTION', TURKISH),
    shelf('EN 2024', HARBOUR),
    shelf('TN | FILMS', ORCHARD),
    shelf('AR • CINEMA', SANDS),
    shelf('EN • XXX', film('Late Larkhollow (2021)')),
  ],
  series: [shelf('FR • SERIES', PALMS)],
});

const COPY_2 = film('✅ Larkhollow (2021) FR HD');
const COPY_3 = film('FR - Larkhollow 2021');
const UNDATED = film('Larkhollow');
const REMAKE = film('Larkhollow (1984) FHD');
const NEXT = film('Larkhollow 2 (2021)');
const SANDS_4 = film('AR: مدينه الرمال (٢٠٢٣) HD');
const PALMS_2 = show('✅ Example Palms (2022) FR HD', [3]);

const FRENCH_2 = shelf('VOD | FR - ACTION', film('Brumeval (2019)'), REMAKE, NEXT, COPY_2);
const PANELS: Readonly<Record<number, Panel>> = {
  1: MINE,
  2: panel({
    live: [shelf('|FR| SPORTS', { id: 72, name: '|FR| CHANNEL A FHD' })],
    vod: [FRENCH_2, shelf('VOD | AR - ACTION', film('Brumeval (2019)'))],
    series: [shelf('VOD | FR - TV SHOWS', PALMS_2)],
  }),
  3: panel({ vod: [shelf('|FR| FILMS 2024', COPY_3), shelf('|FR| 4K', film('Brumeval 4K'))] }),
  4: panel({ vod: [shelf('Latest Ar Movies', SANDS_4), shelf('Latest Fr Movies', UNDATED)] }),
};

let fixtures: {
  readonly accountAnswer: (
    catalogue: Panel,
    action: string,
    params: Readonly<Record<string, string | undefined>>,
    now: number,
  ) => unknown;
};
let current: TestFinder | undefined;

beforeAll(async () => {
  fixtures = await vi.importActual<typeof fixtures>('../../../../test-fixtures/accounts/index.ts');
});

afterEach(() => {
  const whole = current?.transport.requests.filter((r) => r.whole) ?? [];
  current?.close();
  current = undefined;
  if (whole.length > 0) throw new Error(`a whole catalogue was listed: ${whole[0]?.call ?? ''}`);
});

/** What the companion's index of a panel answers: the real matcher over its titles. */
function answerOf(source: Panel, request: SearchRequest): SearchResults {
  const [kind] = request.kinds as [CatalogueKind];
  const shelves: readonly Shelf<Titled>[] = source[kind === 'movie' ? 'vod' : kind];
  const titles = shelves.flatMap(({ id, name, items }) => {
    return items.map((one) => {
      // A title in no category has its own languages.
      const says = id === NOWHERE ? one.name : name;
      const langTags = classifyCategory(says, kind, CONTENT_LANGUAGE_RULES).tags;
      const categoryIds = id === NOWHERE ? [] : [String(id)];
      const item = { kind, id: String(one.id), name: one.name, categoryIds };
      return { ...item, ...itemTitleOf(one.name, one.year), langTags };
    });
  });
  const matches = createSearchEngine(titles.map((item) => searchRowOf(kind, item)))(request)[kind];
  const hits = matches?.flatMap(({ at, rank }) =>
    titles.slice(at, at + 1).map((title) => ({ ...title, rank })),
  );
  return { scope: 'full', groups: { [kind]: hits ?? [] } };
}

interface Options extends Omit<FinderSetup, 'answer' | 'index' | 'choices'> {
  /** The libraries' choices are read once it resolves. */
  readonly choicesRead?: Promise<void>;
  readonly panels?: Readonly<Record<number, Panel>>;
  /** What an account's index was built from, when its panel has changed since. */
  readonly built?: Readonly<Record<number, Panel>>;
  /** Whose index is on the home server. Default: every account's. */
  readonly indexed?: readonly number[];
}

async function setup(o: Options = {}) {
  const { panels = PANELS, built = {}, accounts = [1, 2, 3, 4], indexed = accounts, ...more } = o;
  const { choicesRead = Promise.resolve(), ...rest } = more;
  const refs = new Map<AccountId, NonNullable<Account['indexRef']>>();
  const build = (n: number, builtAt = NOW): void => {
    refs.set(accountOf(n).id, { indexId: indexOf(n), builtAt });
  };
  for (const n of indexed) build(n);
  /** The home server: what it was asked, and whether it refuses, or never answers. */
  const home = { requests: [] as SearchRequest[], asked: [] as string[], status: 0, holds: false };
  const forgotten: string[] = [];
  const library = openLibraryChoices({ clock: testClock(), log: new RecordingLogger() });
  const t = await setupFinder({
    ...{ ...rest, accounts },
    choices(libraryKey) {
      const own = library.of(libraryKey);
      return { state: own.state, ready: () => choicesRead.then(() => own.ready()) };
    },
    answer: (n, action, params, now) =>
      fixtures.accountAnswer(panels[n] ?? panel({}), action, params, now),
    index: ({ clock, log }) =>
      createTitleIndex({
        index: {
          async search(indexId, request, signal) {
            const n = Number(indexId);
            home.asked.push(`${String(n)}: ${request.q}`);
            home.requests.push(request);
            if (home.holds) {
              await new Promise<void>((resolve) => {
                signal?.addEventListener('abort', () => resolve());
              });
              throw fail('UNKNOWN', 'search');
            }
            if (home.status !== 0) {
              throw fail('COMPANION_UNAVAILABLE', 'search', { httpStatus: home.status });
            }
            return answerOf(built[n] ?? panels[n] ?? panel({}), request);
          },
        },
        capabilities: { get: () => SEARCHES },
        account: (id) => {
          const indexRef = refs.get(id);
          return indexRef === undefined ? {} : { indexRef };
        },
        forget: (id) => {
          forgotten.push(nameOf(id));
          refs.delete(id);
        },
        clock,
        log,
      }),
  });
  current = t;
  return {
    ...{ t, home, forgotten, build },
    languagesOf: (n: number) => library.of(t.record(n).libraryKey),
    /** Account 1's title of this name, as its screen read it. */
    originOf: async (kind: 'live' | 'movie', name: string): Promise<FindOrigin> => {
      const shelves: readonly Shelf<Titled>[] = MINE[kind === 'live' ? 'live' : 'vod'];
      const on = shelves.find(({ items }) => items.some((one) => one.name === name));
      const id = on?.items.find((one) => one.name === name)?.id;
      return { accountId: t.id(1), item: await t.item(kind, String(on?.id), String(id)) };
    },
    find: async (origin: FindOrigin, opts: FindOpts = { mode: 'all' }): Promise<string[]> =>
      rowsOf(await t.finder.find(origin, opts).done),
  };
}

const NAMES = new Map(
  Object.values(PANELS)
    .flatMap(({ vod, series }) => [...vod, ...series])
    .flatMap(({ items }) => items as readonly (Film | Show)[])
    .map(({ id, name }) => [String(id), name]),
);

/** The last element (ES2020: no `Array.prototype.at`). */
const lastOf = <T>(items: readonly T[]): T | undefined => items[items.length - 1];

/** `<n>: <state>`, or a found row's copies as `<name> (<level>)`. */
function rowsOf(rows: readonly AccountSearch[]): string[] {
  return rows.map((row) => {
    const n = nameOf(row.accountId);
    if (row.state === 'found') {
      const copies = row.candidates.map(
        ({ item, level }) => `${NAMES.get(item.id) ?? item.id} (${level})`,
      );
      return `${n}: ${copies.join(' + ')}`;
    }
    return `${n}: ${row.state}${row.state === 'not-found' && row.partly === true ? ', partly' : ''}`;
  });
}

describe('the finder asks the home server’s index by title (CORE-21)', () => {
  it('finds a film in accounts that name everything differently, by the same match rules, and reads no category', async () => {
    const { t, home, find, originOf } = await setup();
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual([
      '2: ✅ Larkhollow (2021) FR HD (exact)',
      '3: FR - Larkhollow 2021 (exact)',
      '4: Larkhollow (likely)',
    ]);
    expect(home.asked.sort()).toEqual(['2: larkhollow', '3: larkhollow', '4: larkhollow']);
    for (const n of [2, 3, 4]) expect(t.sent(n)).toEqual(['get_vod_categories']);
  });

  it('without an index the same film is not found, and each account says it was looked at in part', async () => {
    const { home, find, originOf } = await setup({ indexed: [] });
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual([
      '2: not-found, partly',
      '3: not-found, partly',
      '4: not-found, partly',
    ]);
    expect(home.asked).toEqual([]);
  });

  it('a film that gives no year finds the copies that say theirs; none is a sure one', async () => {
    const { find, originOf } = await setup();
    expect(await find(await originOf('movie', SUBTITLED.name))).toEqual([
      // Which of the two films it is, nobody can say.
      '2: Larkhollow (1984) FHD (likely) + ✅ Larkhollow (2021) FR HD (likely)',
      '3: FR - Larkhollow 2021 (likely)',
      '4: Larkhollow (likely)',
    ]);
  });

  it.each([
    // The home server keeps a name as it is written, and its rules read it plain (CHORE-NAMES-21).
    ['Larkhollow³ (1992)', 'larkhollow', ['Larkhollow³ (1992)', 'Larkhollow 3 (1992) FR'], 'exact'],
    ['Le 7ᵉ Phare (1997)', 'le 7 phare', ['Le 7ᵉ Phare (1997)'], 'exact'],
    // Its year begins with the raised number, and the copy has none.
    ['Larkhollow² (2002)', 'larkhollow', ['Larkhollow²'], 'likely'],
    ['Larkhollow¹: Moth (1992)', 'larkhollow moth', ['Larkhollow¹: Moth'], 'likely'],
  ])('%s: a raised sign hides no copy', async (name, question, copies, level) => {
    const mine = { ...MINE, vod: [shelf('FR • CINEMA', film(name))] };
    const films = [...copies, 'Larkhollow (1992)', 'Le 8ᵉ Phare (1997)'].map((one) => film(one));
    const { t, home } = await setup({
      accounts: [1, 2],
      panels: { 1: mine, 2: panel({ vod: [shelf('VOD | FR - ACTION', ...films)] }) },
    });
    const [on] = mine.vod;
    const item = await t.item('movie', String(on?.id), String(on?.items[0]?.id));
    const [row] = await t.finder.find({ accountId: t.id(1), item }, { mode: 'all' }).done;
    expect(home.asked).toEqual([`2: ${question}`]);
    expect(row).toMatchObject({
      state: 'found',
      candidates: copies.map((one) => ({ item: { name: one }, level })),
    });
  });

  it('a name all in letters of another style is asked plain, and nothing found is "in part"', async () => {
    const mine = { ...MINE, vod: [shelf('FR • CINEMA', film('ʟᴀʀᴋʜᴏʟʟᴏᴡ (2021)'))] };
    const [on] = mine.vod;
    for (const [name, state] of [
      ['Larkhollow (2021)', 'found'],
      ['ʟᴀʀᴋʜᴏʟʟᴏᴡ (2021)', 'not-found'],
    ] as const) {
      const theirs = panel({ vod: [shelf('VOD | FR - ACTION', film(name))] });
      const { t } = await setup({ accounts: [1, 2], panels: { 1: mine, 2: theirs } });
      const item = await t.item('movie', String(on?.id), String(on?.items[0]?.id));
      const [row] = await t.finder.find({ accountId: t.id(1), item }, { mode: 'all' }).done;
      expect(row).toMatchObject({ state, ...(state === 'found' ? {} : { partly: true }) });
      t.close();
    }
  });

  it('a remake of another year, and another film whose name begins the same, are no copies', async () => {
    const { t, find, originOf } = await setup({
      accounts: [1, 2],
      panels: { ...PANELS, 2: panel({ vod: [shelf('VOD | FR - ACTION', REMAKE, NEXT)] }) },
    });
    // Its index is fresh: the whole account was looked at, and its provider isn't asked (CORE-21b).
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual(['2: not-found']);
    expect(t.sent(2)).toEqual([]);
  });

  describe('two copies that agree only because neither says (ADR-0020 §2.3)', () => {
    /** What account 2 has, asked by its index for a film of account 1. */
    const inAccount2 = async (name: string, ...vod: readonly Shelf<Film>[]) => {
      const t = await setup({ accounts: [1, 2], panels: { ...PANELS, 2: panel({ vod }) } });
      const [row] = await t.t.finder.find(await t.originOf('movie', name), { mode: 'all' }).done;
      return row?.state === 'found' ? row.candidates.map(({ level }) => level) : row?.state;
    };

    it('a language that both lists do say: the French copy is sure, the Arabic one another version', async () => {
      const arabic = shelf('VOD | AR - ACTION', film('Larkhollow (2021)'));
      const french = shelf('VOD | FR - ACTION', film('Larkhollow 2021 HD'));
      expect(await inAccount2(UNSTATED.name, arabic, french)).toEqual(['exact', 'differs']);
    });

    it('a year: it may be the remake', async () => {
      const films = shelf('FR | FILMS 2015', film('FR: Larkhollow'));
      expect(await inAccount2(CLASSIC.name, films)).toEqual(['likely']);
    });

    it.each([
      ['Arabic', 'AR | أفلام', 'Larkhollow (2021) [مترجم]'],
      ['English', 'EN | MOVIES', 'Larkhollow (2021) English Sub'],
      ['Arabic, in a category of no language,', 'Latest Ar Movies', 'Larkhollow (2021) [مترجم]'],
    ])('subtitles: %s ones don’t replace French ones by themselves', async (_, on, name) => {
      expect(await inAccount2(VOSTFR.name, shelf(on, film(name)))).toEqual(['likely']);
    });

    it('nor French ones the same, in another French category: sure', async () => {
      const french = shelf('FR | FILMS 2024', film('Larkhollow 2021 VOSTFR HD'));
      expect(await inAccount2(VOSTFR.name, french)).toEqual(['exact']);
    });

    it('a language that is neither French, Arabic nor English: it may be another one', async () => {
      const hindi = shelf('Latest Movies', film('Larkhollow (2021) (Hindi)'));
      expect(await inAccount2(TURKISH.name, hindi)).toEqual(['likely']);
    });

    it('a category named as the film’s own vouches for it, as before', async () => {
      const cinema = shelf('FR • CINEMA', film('Larkhollow (2021)'));
      expect(await inAccount2(UNSTATED.name, cinema)).toEqual(['exact']);
      current?.close();
      const classics = shelf('FR | CLASSICS', film('FR: Larkhollow'));
      expect(await inAccount2(CLASSIC.name, classics)).toEqual(['exact']);
    });

    it('a list whose language isn’t sure names none, on either side (CORE-18c)', async () => {
      const unsure = ['EN 2024 HD', 'IT EXAMPLE', 'MULTI | FILMS'].map((name) =>
        shelf(name, film('Low Harbour (2020)')),
      );
      expect(await inAccount2(HARBOUR.name, ...unsure)).toEqual(['likely', 'likely', 'likely']);
      const french = shelf('FR | FILMS', film('Low Harbour (2020)'));
      expect(await inAccount2(HARBOUR.name, french)).toEqual(['likely']);
      const unsureToo = shelf('IT EXAMPLE', film('Larkhollow (2021)'));
      expect(await inAccount2(UNSTATED.name, unsureToo)).toEqual(['likely']);
    });

    it.each([
      ['another country’s vouches for nothing', 'EG | FILMS', 'likely'],
      ['the same country’s vouches for it, however it is written', 'TUNISIA • FILMS', 'exact'],
    ])('a category of the same words: %s (AM-48)', async (_, on, level) => {
      expect(await inAccount2(ORCHARD.name, shelf(on, film('Last Orchard')))).toEqual([level]);
    });

    it.each([
      ['EN-AR | FILMS', 'it may be the English one with Arabic subtitles'],
      ['مسلسلات تركية', 'a Turkish one, in a list named in Arabic'],
    ])('a second language that the other doesn’t say, by its list (%s): %s', async (on) => {
      expect(await inAccount2(SANDS.name, shelf(on, film('مدينة الرمال', 2023)))).toEqual([
        'likely',
      ]);
      current?.close();
      // One that says its own language is sure, whatever its list.
      expect(await inAccount2(SANDS.name, shelf(on, film('AR | مدينة الرمال', 2023)))).toEqual([
        'exact',
      ]);
    });

    it('both said, and the same: sure, whatever the category', async () => {
      const latest = shelf('Latest Movies', film('FR: Larkhollow (2021)'));
      expect(await inAccount2(LARKHOLLOW.name, latest)).toEqual(['exact']);
    });
  });

  it('an Arabic title is found whatever its spelling and its digits', async () => {
    const { find, originOf } = await setup({ accounts: [1, 4] });
    expect(await find(await originOf('movie', SANDS.name))).toEqual([`4: ${SANDS_4.name} (exact)`]);
  });

  it('a title whose own account gives no category is looked for all the same', async () => {
    const { find, originOf } = await setup({ accounts: [1, 2] });
    const { accountId, item } = await originOf('movie', LARKHOLLOW.name);
    expect(await find({ accountId, item: { ...item, categoryIds: [] } })).toEqual([
      '2: ✅ Larkhollow (2021) FR HD (exact)',
    ]);
  });

  it('an episode: its series by title, then the same season and number', async () => {
    const { t, home, find } = await setup({ accounts: [1, 2] });
    const item: ItemSummary = {
      ...{ kind: 'episode', id: 'e2', name: 'Episode 2', title: 'Episode 2' },
      categoryIds: [String(MINE.series[0]?.id)],
    };
    const place = { seriesId: String(PALMS.id), season: 1 };
    const origin = { accountId: t.id(1), item, episode: { ...place, number: 2 } };
    const [row] = await t.finder.find(origin, { mode: 'all' }).done;
    expect(row).toMatchObject({
      state: 'found',
      candidates: [{ seriesId: String(PALMS_2.id), level: 'exact' }],
    });
    expect(home.asked).toEqual(['2: example palms']);
    expect(t.sent(2)).toEqual(['get_series_categories', `get_series_info:${String(PALMS_2.id)}`]);
    const beyond = { ...origin, episode: { ...place, number: 9 } };
    expect(await find(beyond)).toEqual(['2: not-found']);
  });

  it('an episode that the best of two matching series doesn’t have: the other one may, so "in part"', async () => {
    const twice = shelf('VOD | FR - TV SHOWS', PALMS_2, show('FR: Example Palms 2022 4K', [3, 9]));
    const { t, find } = await setup({
      ...{ accounts: [1, 2], panels: { ...PANELS, 2: panel({ series: [twice] }) } },
    });
    const item: ItemSummary = {
      ...{ kind: 'episode', id: 'e8', name: 'Episode 8', title: 'Episode 8' },
      categoryIds: [String(MINE.series[0]?.id)],
    };
    const episode = { seriesId: String(PALMS.id), season: 2, number: 8 };
    expect(await find({ accountId: t.id(1), item, episode })).toEqual(['2: not-found, partly']);
    expect(t.sent(2)).toHaveLength(2);
  });

  it('a channel is looked for in the categories of the same name alone, so always "in part"', async () => {
    const { home, find, originOf } = await setup();
    expect(await find(await originOf('live', 'FR: Channel A HD'))).toEqual([
      '2: not-found, partly',
      '3: not-found, partly',
      '4: not-found, partly',
    ]);
    expect(home.asked).toEqual([]);
  });

  it('the accounts of a server that has just refused the film come last; the rows keep their order', async () => {
    const { t, home, find, originOf } = await setup({
      servers: { 2: 1, 3: 1 },
      panels: { ...PANELS, 3: PANELS[2] as Panel, 4: PANELS[3] as Panel },
    });
    const origin = await originOf('movie', LARKHOLLOW.name);
    expect(await find(origin, { mode: 'first', refused: [t.id(1)] })).toEqual([
      '2: ✅ Larkhollow (2021) FR HD (exact)',
      '3: ✅ Larkhollow (2021) FR HD (exact)',
      '4: FR - Larkhollow 2021 (exact)',
    ]);
    expect(home.asked).toHaveLength(3);
    // Accounts 2 and 3 are on the server that failed.
    expect(t.transport.requests.map(({ n }) => n).filter((n) => n !== 1)).toEqual([4, 2, 3]);
  });
});

describe('what the library hides stays out (US-63, US-49)', () => {
  it('a hidden category is left out of the answer; shown again, the account is asked again', async () => {
    const { t, home, languagesOf, find, originOf } = await setup({ accounts: [1, 2] });
    const origin = await originOf('movie', LARKHOLLOW.name);
    const hidden: Category = {
      ...{ kind: 'movie', id: String(FRENCH_2.id), name: FRENCH_2.name },
      ...{ order: 0, adult: false, langTags: ['fr'] },
    };
    await languagesOf(2).setOverride('movie', hidden, 'hide');
    expect(await find(origin)).toEqual(['2: not-found']);
    // The index is asked before the account's categories are known (CORE-21b).
    expect(lastOf(home.requests)?.excludeCategoryIds).toEqual({});
    await languagesOf(2).setOverride('movie', hidden, null);
    expect(await find(origin)).toEqual(['2: ✅ Larkhollow (2021) FR HD (exact)']);
    expect(t.sent(2)).toEqual(['get_vod_categories']);
  });

  it('a title that the index has in a category the account doesn’t list is no copy, as nobody can say whether it is hidden; but the account may have it', async () => {
    const { find, originOf } = await setup({
      accounts: [1, 2, 3],
      built: {
        2: panel({ vod: [shelf('VOD | FR', COPY_2)] }),
        // Another film there says nothing.
        3: panel({ vod: [shelf('VOD | FR', REMAKE, NEXT)] }),
      },
    });
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual([
      '2: not-found, partly',
      '3: not-found',
    ]);
  });

  it('one in no category at all shows by its own languages, as in Search', async () => {
    const nowhere = { ...shelf('', film('Larkhollow (2021)'), COPY_3), id: NOWHERE };
    const { languagesOf, find, originOf } = await setup({
      accounts: [1, 3],
      panels: { ...PANELS, 3: panel({ vod: [shelf('Latest Movies')] }) },
      built: { 3: panel({ vod: [nowhere] }) },
    });
    const origin = await originOf('movie', LARKHOLLOW.name);
    expect(await find(origin)).toEqual([
      expect.stringMatching(/^3: FR - Larkhollow 2021 \(exact\) \+ \d+ \(likely\)$/),
    ]);
    await languagesOf(3).setSelection({ fr: false, ar: true, en: true, sub: true });
    expect(await find(origin)).toEqual([expect.stringMatching(/^3: \d+ \(likely\)$/)]);
  });

  it('the choices are read before the question', async () => {
    let read = (): void => undefined;
    const choicesRead = new Promise<void>((resolve) => {
      read = resolve;
    });
    const { home, find, originOf } = await setup({ accounts: [1, 2], choicesRead });
    const found = find(await originOf('movie', LARKHOLLOW.name));
    await flush(200);
    expect(home.asked).toEqual([]);
    read();
    expect(await found).toEqual(['2: ✅ Larkhollow (2021) FR HD (exact)']);
  });

  it('an adult title is no copy of a film that isn’t one, even where the library shows them', async () => {
    const adults = panel({
      vod: [
        shelf('VOD | XXX', film('Larkhollow (2021)'), film('Late Larkhollow (2021)')),
        shelf('VOD | FR'),
      ],
    });
    const { t, home, languagesOf, find, originOf } = await setup({
      accounts: [1, 2],
      panels: { ...PANELS, 2: adults },
    });
    await languagesOf(1).setShowAdult(true);
    await languagesOf(2).setShowAdult(true);
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual(['2: not-found']);
    expect(lastOf(home.requests)?.includeAdultItems).toBe(false);
    // An adult title's own copies are found, and marked so.
    const late = await originOf('movie', 'Late Larkhollow (2021)');
    const [row] = await t.finder.find(late, { mode: 'all' }).done;
    expect(row).toMatchObject({ state: 'found', candidates: [{ item: { adult: true } }] });
    expect(lastOf(home.requests)?.includeAdultItems).toBe(true);
  });

  it('an account whose list comes back empty wasn’t looked at, when its index has the film', async () => {
    const { t, home, find, originOf } = await setup({
      ...{ accounts: [1, 2], built: PANELS },
      panels: { ...PANELS, 2: panel({}) },
    });
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual(['2: not-found, partly']);
    expect(home.asked).toEqual(['2: larkhollow']);
    expect(t.sent(2)).toEqual(['get_vod_categories']);
  });

  it('nothing of an account that shows no category is a copy', async () => {
    const { languagesOf, find, originOf } = await setup({ accounts: [1, 3] });
    await languagesOf(3).setSelection({ fr: false, ar: true, en: true, sub: true });
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual(['3: not-found']);
  });
});

describe('an index that is missing, old or silent', () => {
  /** Account 2 with a category named as the origin's: the categories' way can find it. */
  const SAME_NAME = { ...PANELS, 2: panel({ vod: [shelf('FR • CINEMA', COPY_2)] }) };
  const STALE = { ...PANELS, 2: panel({ vod: [shelf('VOD | FR', REMAKE)] }) };

  it('without one, the categories of the same name answer, as before', async () => {
    const { t, find, originOf } = await setup({
      ...{ accounts: [1, 2], indexed: [], panels: SAME_NAME },
    });
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual([
      '2: ✅ Larkhollow (2021) FR HD (exact)',
    ]);
    expect(t.sent(2)).toHaveLength(2);
  });

  it('one of more than a day that knows no copy: the categories answer too, and the account was looked at in part', async () => {
    const { t, home, build, find, originOf } = await setup({ accounts: [1, 2], panels: STALE });
    const origin = await originOf('movie', LARKHOLLOW.name);
    build(2, NOW - 25 * HOUR);
    expect(await find(origin)).toEqual(['2: not-found, partly']);
    // Not kept: it is asked again the next time.
    expect(await find(origin)).toEqual(['2: not-found, partly']);
    expect(home.asked).toEqual(['2: larkhollow', '2: larkhollow']);
    // A new one has looked at the whole account; kept from then on.
    build(2, t.clock.now());
    expect(await find(origin)).toEqual(['2: not-found']);
    expect(await find(origin)).toEqual(['2: not-found']);
    expect(home.asked).toHaveLength(3);
  });

  describe('an answer that is full isn’t the whole account', () => {
    const others = (count: number, end = ''): Film[] =>
      Array.from({ length: count }, (_, n) => film(`Oxbow ${String(n + 1)}${end} (2020)`));
    const wide = (...films: readonly Film[]) => ({
      ...{ accounts: [1, 2] },
      panels: { ...PANELS, 2: panel({ vod: [shelf('VOD | FR - ACTION', ...films)] }) },
    });

    it('50 titles: "in part"; under that the account was looked at whole', async () => {
      const full = await setup(wide(...others(60)));
      expect(await full.find(await full.originOf('movie', OX.name))).toEqual([
        '2: not-found, partly',
      ]);
      full.t.close();
      const { find, originOf } = await setup(wide(...others(49)));
      expect(await find(await originOf('movie', OX.name))).toEqual(['2: not-found']);
    });

    it('so are 50 KB', async () => {
      const { find, originOf } = await setup(wide(...others(30, ` ${'of the river '.repeat(40)}`)));
      expect(await find(await originOf('movie', OX.name))).toEqual(['2: not-found, partly']);
    });

    it('the categories follow, and may have what it left out', async () => {
      const copy = film('Ox 2009 VF');
      const options = wide(...others(60));
      const { find, originOf } = await setup({
        ...options,
        built: options.panels,
        panels: { ...PANELS, 2: panel({ vod: [shelf('FR • CINEMA', copy)] }) },
      });
      expect(await find(await originOf('movie', OX.name))).toEqual([
        `2: ${String(copy.id)} (exact)`,
      ]);
    });
  });

  it('a copy that isn’t sure is looked for again once there is another index', async () => {
    const { build, find, originOf } = await setup({
      ...{ accounts: [1, 2], indexed: [] },
      panels: {
        ...PANELS,
        2: panel({ vod: [shelf('FR • CINEMA', UNDATED), shelf('VOD | FR', COPY_2)] }),
      },
    });
    const origin = await originOf('movie', LARKHOLLOW.name);
    expect(await find(origin)).toEqual(['2: Larkhollow (likely)']);
    build(2);
    expect(await find(origin)).toEqual([
      '2: ✅ Larkhollow (2021) FR HD (exact) + Larkhollow (likely)',
    ]);
  });

  it('nothing found without an index is looked for again once there is one', async () => {
    const { home, build, find, originOf } = await setup({ accounts: [1, 2], indexed: [] });
    const origin = await originOf('movie', LARKHOLLOW.name);
    expect(await find(origin)).toEqual(['2: not-found, partly']);
    build(2);
    expect(await find(origin)).toEqual(['2: ✅ Larkhollow (2021) FR HD (exact)']);
    // Found: kept, even when another index comes.
    build(2, NOW + HOUR);
    expect(await find(origin)).toEqual(['2: ✅ Larkhollow (2021) FR HD (exact)']);
    expect(home.asked).toHaveLength(1);
  });

  it('one that is gone (404) is forgotten; the categories answer', async () => {
    const { home, forgotten, find, originOf } = await setup({
      ...{ accounts: [1, 2], panels: SAME_NAME },
    });
    home.status = 404;
    expect(await find(await originOf('movie', LARKHOLLOW.name))).toEqual([
      '2: ✅ Larkhollow (2021) FR HD (exact)',
    ]);
    expect(forgotten).toEqual(['2']);
  });

  it('a home server that is away is asked four times at most, not once an account', async () => {
    const { t, home, find, originOf } = await setup({
      accounts: [1, 2, 3, 4, 5, 6, 7],
      panels: { ...PANELS, 5: PANELS[4] as Panel, 6: PANELS[4] as Panel, 7: PANELS[4] as Panel },
    });
    home.status = 502;
    const origin = await originOf('movie', LARKHOLLOW.name);
    expect(await find(origin, { mode: 'first' })).toEqual([
      '2: not-found, partly',
      '3: not-found, partly',
      '4: not-found, partly',
      '5: not-found, partly',
      '6: not-found, partly',
      '7: not-found, partly',
    ]);
    expect(home.asked).toHaveLength(4);
    // Back: it is asked again, because nothing it left unanswered was kept.
    home.status = 0;
    t.clock.advance(31_000);
    expect((await find(origin, { mode: 'first' }))[0]).toBe(
      '2: ✅ Larkhollow (2021) FR HD (exact)',
    );
  });
});

describe('an account that doesn’t answer', () => {
  /** Automatic, as after a failure: nobody opened the lookup. */
  const AFTER_A_FAILURE: FindOpts = { mode: 'first', skipSilent: true };
  const MINUTE = 60_000;

  /** Account 2's provider fails with `code`, and it was looked in once. */
  async function silent(code: ErrorCode = 'PROVIDER_DOWN') {
    const household = await setup({
      accounts: [1, 2, 3],
      panels: { ...PANELS, 3: panel({ vod: [shelf('VOD', NEXT)] }) },
    });
    const { t, find, originOf } = household;
    const origin = await originOf('movie', LARKHOLLOW.name);
    t.transport.failWith = code;
    t.transport.failing.add('2:get_vod_categories');
    expect(await find(origin, AFTER_A_FAILURE)).toEqual(['2: failed', '3: not-found']);
    /** How it answers now, and whether it was asked. */
    const again = async (opts = AFTER_A_FAILURE): Promise<string> => {
      t.clear();
      const [row = ''] = await find(origin, opts);
      return `${row}, ${t.sent(2).length === 0 ? 'not asked' : 'asked'}`;
    };
    return { ...household, origin, again };
  }

  it('isn’t asked again for five minutes: its row is that failure', async () => {
    const { t, again } = await silent();
    expect(await again()).toBe('2: failed, not asked');
    t.clock.advance(5 * MINUTE - 1);
    expect(await again()).toBe('2: failed, not asked');
    t.clock.advance(1);
    expect(await again()).toBe('2: failed, asked');
    expect(await again()).toBe('2: failed, not asked');
  });

  it('a list that a person opens asks it, and its answer ends the five minutes', async () => {
    const { t, again, find, origin } = await silent();
    expect(await again({ mode: 'all' })).toBe('2: failed, asked');
    t.transport.failing.clear();
    // Another film, so that nothing is remembered.
    await find({ ...origin, item: { ...origin.item, id: 'other' } });
    expect((await find(origin, AFTER_A_FAILURE))[0]).toBe('2: ✅ Larkhollow (2021) FR HD (exact)');
  });

  it('nor does a newer check that says it is active leave it out', async () => {
    const { t, again } = await silent();
    t.views.update((views) =>
      views.map((view) => ({ ...view, status: { ...view.status, checkedAt: t.clock.now() + 1 } })),
    );
    expect(await again()).toBe('2: failed, asked');
  });

  it('nor does it wait when its login was put right (`forget`)', async () => {
    const { t, again } = await silent('AUTH_REFUSED');
    t.finder.forget(t.id(3));
    expect(await again()).toBe('2: failed, not asked');
    t.finder.forget(t.id(2));
    expect(await again()).toBe('2: failed, asked');
  });

  it('the device’s own network says nothing of the account', async () => {
    const { again } = await silent('DEVICE_OFFLINE');
    expect(await again()).toBe('2: failed, asked');
  });

  it('nor does the account of the film that fails', async () => {
    const { t, find } = await setup({ accounts: [1, 2] });
    const item: ItemSummary = {
      ...{ kind: 'episode', id: 'e2', name: 'Episode 2', title: 'Episode 2' },
      categoryIds: [String(MINE.series[0]?.id)],
    };
    const episode = { seriesId: String(PALMS.id), season: 1, number: 2 };
    const origin = { accountId: t.id(1), item, episode };
    t.transport.failing.add('1:get_series_info');
    expect(await find(origin, AFTER_A_FAILURE)).toEqual(['2: failed']);
    t.transport.failing.clear();
    const [row] = await t.finder.find(origin, AFTER_A_FAILURE).done;
    expect(row?.state).toBe('found');
  });
});

describe('the end of a lookup', () => {
  it('a zap or Back stops the question; nothing is asked after it, and nothing is kept', async () => {
    const { t, home, find, originOf } = await setup();
    const origin = await originOf('movie', LARKHOLLOW.name);
    home.holds = true;
    const ac = new AbortController();
    const run = t.finder.find(origin, { mode: 'first', signal: ac.signal });
    await flush(200);
    expect(home.asked).toHaveLength(3);
    ac.abort();
    expect(rowsOf(await run.done)).toEqual(['2: waiting', '3: waiting', '4: waiting']);
    expect(home.asked).toHaveLength(3);
    // No provider was asked yet.
    for (const n of [2, 3, 4]) expect(t.sent(n)).toEqual([]);
    expect(t.holds.filter((h) => !h.endsWith(':1'))).toEqual([]);
    home.holds = false;
    expect((await find(origin, { mode: 'first' }))[0]).toBe(
      '2: ✅ Larkhollow (2021) FR HD (exact)',
    );
  });

  it('the log says how many, never which: no title, no account, no index', async () => {
    const { t, home, find, originOf } = await setup();
    home.status = 502;
    await find(await originOf('movie', LARKHOLLOW.name));
    const lines = JSON.stringify(t.log.lines);
    expect(lines).toContain('partly');
    for (const secret of ['arkhollow', 'provider', ...[2, 3, 4].map((n) => t.id(n)), indexOf(2)]) {
      expect(lines).not.toContain(secret);
    }
  });
});
