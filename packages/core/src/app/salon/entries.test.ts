// The entries of Salon's own list (US-72 PR 2b; ADR-0024 §1 to §4): which there are, which lists are in
// each, and what a settled rail does. Invented names (ADR-0001). E8 to E8b, and what the setting keeps,
// are in ./rails.test.ts and ./choices.test.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CATALOGUE_KINDS,
  DEFAULT_SALON_CHOICES,
  MAX_ENTRIES_PER_LANGUAGE,
  SALON_GROUPS,
  salonCategory,
  SIGNAL_RULES,
  THEMES_OF,
  type CatalogueKind,
  type SalonCategoryId,
  type SignalRules,
} from '../../domain/index.ts';
import { NAMES, NAMES_AFTER_CORE_18C } from '../../domain/salon/names.test-support.ts';
import { voicesOfItems } from '../../domain/salon/signals.ts';
import { isAdult } from '../sources/shown.ts';
import { arrangeRail, entryIn, type RailOptions, type SalonAccount } from './entries.ts';
import type { SalonEntry } from './types.ts';
import {
  accountOf,
  ALL_ON,
  entriesOn,
  entryOn,
  idsOn,
  namesIn,
  type TestAccount,
  type TestList,
} from './salon.test-support.ts';

const YEAR = 2026;

const rail = (
  kind: CatalogueKind,
  accounts: readonly TestAccount[],
  o: Partial<Omit<RailOptions, 'kind'>> = {},
) =>
  arrangeRail(
    accounts.map((account, at) => accountOf(kind, at + 1, account)),
    { kind, choices: DEFAULT_SALON_CHOICES, year: YEAR, ...o },
  );

const hiding = (...hidden: SalonCategoryId[]): Pick<RailOptions, 'choices'> => ({
  choices: { ...DEFAULT_SALON_CHOICES, hidden },
});

/** All the signals, as if the count had found the last two right. */
const ALL_SIGNALS: SignalRules = {
  letters: SIGNAL_RULES.letters,
  items: { ...SIGNAL_RULES.items, isOn: true },
  account: { ...SIGNAL_RULES.account, isOn: true },
};
const BY_ACCOUNT: SignalRules = { ...SIGNAL_RULES, account: ALL_SIGNALS.account };

/** An account whose names say French, enough times for its silent lists to be placed there. */
const FRENCH_LISTS = Array.from({ length: 12 }, (_, at) => `FR | EXAMPLE ${String(at)}`);

/** French films: a list for each theme there is, seventeen of them. */
const MANY = [
  'FR | NOUVEAUTÉS',
  'FR | FILMS',
  'FR | ACTION',
  'FR | COMÉDIES',
  'FR | DRAMES',
  'FR | CRIME',
  'FR | HORREUR',
  'FR | SCIENCE FICTION',
  'FR | ENFANTS',
  'FR | DOCUMENTAIRES',
  'FR | SAGAS',
  'FR | 4K',
  'FR | MUSIQUE',
  'FR | SPORT',
  'FR | RELIGION',
  'FR | EXAMPLE PLUS',
];

describe('the entries', () => {
  it('are made of the visible lists of every account, account by account, in each one’s order', () => {
    const live = rail('live', [
      { lists: ['AR | SPORT 1', 'FR | SPORT', 'AR | SPORT 2'] },
      { lists: ['AR: Sport'] },
    ]);
    expect(idsOn(live)).toEqual(['live/ar/sport', 'live/fr/sport']);
    expect(namesIn(live, 'live/ar/sport')).toEqual(['AR | SPORT 1', 'AR | SPORT 2', 'AR: Sport']);
    const { lists, where, folded } = entryOn(live, 'live/ar/sport');
    expect(lists).toMatchObject({ key: 'live/ar/sport', name: 'AR | SPORT 1' });
    expect(lists?.members.every(({ visible }) => visible)).toBe(true);
    expect({ where, folded }).toEqual({ where: null, folded: [] });
  });

  it('show a list in each theme that its name says', () => {
    const live = rail('live', [{ lists: ['FR | Infos & Sport'] }]);
    expect(idsOn(live)).toEqual(['live/fr/news', 'live/fr/sport']);
  });

  it('keep a list that nobody has read yet: in "Others", by its tags', () => {
    const live = rail('live', [{ lists: [{ name: 'FR | SPORT', unread: true }] }]);
    expect(idsOn(live)).toEqual(['live/unsaid/other']);
  });

  it('have the film years of all together, and of a language beside the rail', () => {
    const movie = rail('movie', [
      { lists: ['FR | FILMS 2026', 'EN | NEW RELEASES 2024-2026', 'AR | FILMS 2019'] },
    ]);
    expect(idsOn(movie)).toEqual([
      'movie/all/2026',
      'movie/all/2025',
      'movie/all/2024',
      'movie/ar/general',
      'movie/fr/general',
      'movie/en/new',
    ]);
    expect(namesIn(movie, 'movie/all/2026')).toEqual([
      'FR | FILMS 2026',
      'EN | NEW RELEASES 2024-2026',
    ]);
    // From 2024 to 2026: so 2025 too.
    expect(namesIn(movie, 'movie/all/2025')).toEqual(['EN | NEW RELEASES 2024-2026']);
    expect(movie.yearsByLanguage.map(({ category }) => category.id)).toEqual([
      'movie/fr/2026',
      'movie/en/2026',
      'movie/en/2025',
      'movie/en/2024',
    ]);
    expect(rail('series', [{ lists: ['EN | NEW RELEASES 2026'] }]).yearsByLanguage).toEqual([]);
  });

  it('take the years of a language off with the year', () => {
    const movie = rail('movie', [{ lists: ['FR | FILMS 2026'] }], hiding('movie/all/2026'));
    expect(idsOn(movie)).toEqual(['movie/fr/general']);
    expect(movie.yearsByLanguage).toEqual([]);
  });

  it('E1a a signal says a language that is off: the list stays in `unsaid`', () => {
    const lists = [...FRENCH_LISTS, 'SPORTS HD'];
    const on = rail('live', [{ lists }], { signals: BY_ACCOUNT });
    expect(namesIn(on, 'live/fr/sport')).toEqual(['SPORTS HD']);
    const off = rail('live', [{ lists, shows: { fr: false } }], { signals: BY_ACCOUNT });
    expect(idsOn(off)).toEqual(['live/unsaid/sport']);
  });

  it('E1b a list shown by hand whose languages are all off is in `other`', () => {
    const name = 'FR | SPORT';
    const live = rail('live', [
      { lists: [{ name, by: 'show' }, 'FR | INFOS'], shows: { fr: false } },
    ]);
    expect(idsOn(live)).toEqual(['live/other/sport']);
    expect(namesIn(live, 'live/other/sport')).toEqual([name]);
  });

  it('E1c an adult list is in `‹kind›/all/adult` and in no other entry, nor is it folded', () => {
    // By the provider's mark with a name that says French and action, and by a name alone.
    const lists = [...MANY, { name: 'FR | ACTION 2026', adult: true }, 'FR | ADULT 2026'];
    const shown = rail('movie', [{ lists, showAdult: true }]);
    expect(namesIn(shown, 'movie/all/adult')).toEqual(['FR | ACTION 2026', 'FR | ADULT 2026']);
    expect([...idsOn(shown)].pop()).toBe('movie/all/adult');
    const elsewhere = entriesOn(shown).filter(({ category }) => category.about !== 'adult');
    const names = [...elsewhere, ...shown.yearsByLanguage].flatMap(({ lists: of }) =>
      (of?.members ?? []).map(({ category }) => category.name),
    );
    expect(names).toContain('FR | ACTION');
    expect(names).not.toContain('FR | ACTION 2026');
    expect(names).not.toContain('FR | ADULT 2026');

    expect(rail('movie', [{ lists, showAdult: false }]).adult).toBeNull();
    expect(rail('movie', [{ lists, showAdult: true }], hiding('movie/all/adult')).adult).toBeNull();
  });

  it('E2 hidden by its language, by hand or as adult: the rule is `isCategoryVisible`, no other', () => {
    const live = rail('live', [
      {
        lists: [
          'AR | SPORT',
          { name: 'FR | SPORT', by: 'hide' },
          'EN | SPORT',
          { name: 'SPORTS HD', adult: true, by: 'show' },
        ],
        shows: { en: false },
      },
      // The same names are another library's here: its own choices decide.
      { lists: ['EN | SPORT'] },
    ]);
    expect(idsOn(live)).toEqual(['live/ar/sport', 'live/en/sport']);
    const [member, ...others] = entryOn(live, 'live/en/sport').lists?.members ?? [];
    expect(member?.accountId).toBe('account-2');
    expect(others).toEqual([]);
  });

  it('E3 a list with subtitles is under "Subtitled" alone, or under its language when that is off', () => {
    const lists = ['FR | VOSTFR'];
    expect(idsOn(rail('movie', [{ lists }]))).toEqual(['movie/sub/general']);
    expect(idsOn(rail('movie', [{ lists, shows: { sub: false } }]))).toEqual(['movie/fr/general']);
    expect(idsOn(rail('movie', [{ lists, shows: { fr: false } }]))).toEqual(['movie/sub/general']);
  });

  it('E3 a foreign list leaves Arabic alone, not the other languages that its name says', () => {
    const idsOf = (name: string, shows = {}) => idsOn(rail('movie', [{ lists: [name], shows }]));
    expect(idsOf('EN-AR | HOLLYWOOD')).toEqual(['movie/en/other']);
    expect(idsOf('EN-AR | HOLLYWOOD', { ar: false })).toEqual(['movie/en/other']);
    expect(idsOf('AR | HOLLYWOOD')).toEqual(['movie/other/other']);
    expect(idsOf('AR | أفلام أجنبية', { sub: false })).toEqual(['movie/other/general']);
  });

  it('E3 a category of two languages is in the one the household has on, or in both', () => {
    const lists = ['FR | AR | EXAMPLE'];
    expect(idsOn(rail('movie', [{ lists }]))).toEqual(['movie/ar/other', 'movie/fr/other']);
    expect(idsOn(rail('movie', [{ lists, shows: { ar: false } }]))).toEqual(['movie/fr/other']);
  });

  it('E4 the blocks follow the household’s order; an entry without a list isn’t there', () => {
    const lists = ['EN | SPORT', 'SPORTS HD', 'FR | FILMS 2026', 'AR | SPORT', 'FR | SPORT'];
    const groups = (o: Partial<RailOptions> = {}): readonly string[] =>
      rail('movie', [{ lists }], o).blocks.map(({ group }) => group);
    expect(groups()).toEqual(['all', 'ar', 'fr', 'en', 'unsaid']);
    const choices = { languages: ['fr', 'en', 'ar'], hidden: [] } as const;
    expect(groups({ choices })).toEqual(['all', 'fr', 'en', 'ar', 'unsaid']);
    // A setting that lost a language loses no list.
    expect(groups({ choices: { languages: ['en'], hidden: [] } })).toEqual([
      'all',
      'en',
      'ar',
      'fr',
      'unsaid',
    ]);
    expect(rail('live', [{ lists: [] }]).blocks).toEqual([]);
  });

  it('E5 past 12 entries themes join `other` in the order of FOLDS_FIRST, and no list is lost', () => {
    const movie = rail('movie', [{ lists: MANY }]);
    const [block] = movie.blocks;
    expect(block?.entries).toHaveLength(MAX_ENTRIES_PER_LANGUAGE);
    const other = entryOn(movie, 'movie/fr/other');
    expect(other.folded).toEqual(['sport', 'music', 'religion', 'uhd']);
    // Its own first, then theirs.
    expect(namesIn(movie, 'movie/fr/other')).toEqual([
      'FR | EXAMPLE PLUS',
      'FR | SPORT',
      'FR | MUSIQUE',
      'FR | RELIGION',
      'FR | 4K',
    ]);
    const names = entriesOn(movie).flatMap(({ lists }) =>
      (lists?.members ?? []).map(({ category }) => category.name),
    );
    expect([...new Set(names)].sort()).toEqual([...MANY].sort());
  });

  it('counts "Others" among the twelve once a theme has to stand in it', () => {
    const themes = MANY.filter(
      (name) => !['FR | EXAMPLE PLUS', 'FR | 4K', 'FR | SAGAS'].includes(name),
    );
    expect(themes).toHaveLength(13);
    const movie = rail('movie', [{ lists: themes }]);
    expect(movie.blocks[0]?.entries).toHaveLength(MAX_ENTRIES_PER_LANGUAGE);
    expect(entryOn(movie, 'movie/fr/other').folded).toEqual(['sport', 'music']);
  });

  it('fold themes that only an index says as the others, and "Others" has their genres', () => {
    const movie = rail(
      'movie',
      [{ lists: MANY.slice(0, 12).filter((name) => name !== 'FR | HORREUR') }],
      { byIndex: (id) => (/^movie\/fr\/(horror|music)$/.test(id) ? 'there' : 'no') },
    );
    expect(movie.blocks[0]?.entries).toHaveLength(MAX_ENTRIES_PER_LANGUAGE);
    expect(entryOn(movie, 'movie/fr/horror').lists).toBeNull();
    const other = entryOn(movie, 'movie/fr/other');
    expect(other).toMatchObject({ folded: ['music', 'uhd'], where: { genres: ['music'] } });
    expect(namesIn(movie, 'movie/fr/other')).toEqual(['FR | 4K']);
  });

  it('doesn’t fold what the household took off, nor into an "Others" that isn’t there', () => {
    const off = hiding('movie/fr/sport', 'movie/fr/music', 'movie/fr/action', 'movie/fr/crime');
    const movie = rail('movie', [{ lists: MANY }], off);
    expect(movie.blocks[0]?.entries).toHaveLength(MAX_ENTRIES_PER_LANGUAGE);
    expect(entryOn(movie, 'movie/fr/other').folded).toEqual([]);
    const without = rail('movie', [{ lists: MANY }], hiding('movie/fr/other'));
    expect(without.blocks[0]?.entries).toHaveLength(MANY.length - 1);
  });

  it('E6 a signal places a list whose name says no language, and changes no tag and no chip', () => {
    const items = new Map([['2', voicesOfItems(Array.from({ length: 12 }, () => 'AR | Example'))]]);
    const account: SalonAccount = {
      ...accountOf('live', 1, { lists: ['FR | INFOS', 'SPORTS HD'] }),
      items,
    };
    const o: RailOptions = { kind: 'live', choices: DEFAULT_SALON_CHOICES, year: YEAR };
    // This one isn't on until the orchestrator's count has approved it.
    expect(idsOn(arrangeRail([account], o))).toEqual(['live/fr/news', 'live/unsaid/sport']);
    const placed = arrangeRail([account], { ...o, signals: ALL_SIGNALS });
    expect(idsOn(placed)).toEqual(['live/ar/sport', 'live/fr/news']);
    const [member] = entryOn(placed, 'live/ar/sport').lists?.members ?? [];
    expect(member?.category).toBe(account.categories[1]?.category);
    expect(member?.category.langTags).toEqual([]);
    expect(member?.category.about?.groups).toEqual(['unsaid']);
  });

  describe('a name in Arabic letters that says no language', () => {
    it.each([
      ['live', 'قنوات أجنبية', 'general'],
      ['series', 'مسلسلات | Series', 'general'],
      ['movie', 'Action | أكشن', 'action'],
      ['live', 'قنوات EXAMPLE', 'other'],
      ['movie', 'أفلام غير مترجمة', 'general'],
    ] as const)('%s: %s stands with the Arabic lists, without a tag', (kind, name, theme) => {
      const placed = rail(kind, [{ lists: [name] }]);
      expect(idsOn(placed)).toEqual([`${kind}/ar/${theme}`]);
      const [member] = entryOn(placed, `${kind}/ar/${theme}`).lists?.members ?? [];
      expect(member?.category.langTags).toEqual([]);
      expect(member?.category.about?.groups).toEqual(['unsaid']);
    });

    it.each([
      ['movie', 'أفلام أجنبية'],
      ['series', 'مسلسلات أجنبية | Foreign Series'],
    ] as const)('%s: not %s, which says that they are from elsewhere', (kind, name) => {
      expect(idsOn(rail(kind, [{ lists: [name] }]))).toEqual([`${kind}/other/general`]);
    });

    it('comes after the lists whose names say Arabic, with its country and its year', () => {
      const lists = ['Example مصر 2026', 'AR | EXAMPLE'];
      const movie = rail('movie', [{ lists }]);
      expect(namesIn(movie, 'movie/ar/other')).toEqual(['AR | EXAMPLE', 'Example مصر 2026']);
      expect(movie.yearsByLanguage.map(({ category }) => category.id)).toEqual(['movie/ar/2026']);
    });

    it('stays in `unsaid` when that account has Arabic off, whatever another signal says', () => {
      const lists = [...FRENCH_LISTS, 'قنوات أجنبية'];
      const off = rail('live', [{ lists, shows: { ar: false } }], { signals: BY_ACCOUNT });
      expect(namesIn(off, 'live/unsaid/general')).toEqual(['قنوات أجنبية']);
      const both = rail('live', [
        { lists: ['قنوات أجنبية'], shows: { ar: false } },
        { lists: ['قنوات أجنبية'] },
      ]);
      expect(idsOn(both)).toEqual(['live/ar/general', 'live/unsaid/general']);
    });

    it('is asked before the two other signals', () => {
      const lists = [...FRENCH_LISTS, 'قنوات أجنبية'];
      const live = rail('live', [{ lists }], { signals: ALL_SIGNALS });
      expect(namesIn(live, 'live/ar/general')).toEqual(['قنوات أجنبية']);
    });

    it('not with a letter of Persian or Urdu, nor a name that says another language', () => {
      for (const letter of 'پچژگکیٹڈے') {
        expect(idsOn(rail('live', [{ lists: [`مثال ${letter}مثال`] }])), letter).toEqual([
          'live/unsaid/other',
        ]);
      }
      expect(idsOn(rail('live', [{ lists: ['FR | قنوات'] }]))).toEqual(['live/fr/general']);
      expect(idsOn(rail('movie', [{ lists: ['أفلام أجنبية مترجمة'] }]))).toEqual([
        'movie/sub/general',
      ]);
      const turkish = { name: 'TR | قنوات', by: 'show' } as const;
      expect(idsOn(rail('live', [{ lists: [turkish] }]))).toEqual(['live/other/general']);
    });

    it('nor before its name was read: it may have a code', () => {
      const live = rail('live', [{ lists: [{ name: 'TR | قنوات', unread: true }] }]);
      expect(idsOn(live)).toEqual(['live/unsaid/other']);
    });
  });

  it('asks the titles of a list before the names of its account', () => {
    const lists = [...FRENCH_LISTS, 'SPORTS HD'];
    const account = accountOf('live', 1, { lists });
    const items = new Map([
      ['13', voicesOfItems(Array.from({ length: 12 }, () => 'AR | Example'))],
    ]);
    const o = {
      kind: 'live',
      choices: DEFAULT_SALON_CHOICES,
      year: YEAR,
      signals: ALL_SIGNALS,
    } as const;
    expect(namesIn(arrangeRail([account], o), 'live/fr/sport')).toEqual(['SPORTS HD']);
    expect(namesIn(arrangeRail([{ ...account, items }], o), 'live/ar/sport')).toEqual([
      'SPORTS HD',
    ]);
  });

  it('E7 a list placed by a signal comes after those whose names say it', () => {
    const live = rail(
      'live',
      [{ lists: ['SPORTS HD', ...FRENCH_LISTS] }, { lists: ['FR | SPORT'] }],
      { signals: BY_ACCOUNT },
    );
    expect(namesIn(live, 'live/fr/sport')).toEqual(['FR | SPORT', 'SPORTS HD']);
  });

  it('E11 `other` offers its lists by their names, equal names joined as on today’s rail', () => {
    const live = rail('live', [
      { lists: ['FR | EXAMPLE PLUS', 'FR | EXAMPLE EXTRA'] },
      { lists: ['FR: Example Plus'] },
    ]);
    const { narrowBy } = entryOn(live, 'live/fr/other');
    expect(narrowBy.map(({ by }) => by.by)).toEqual(['list', 'list']);
    expect(narrowBy.map(({ lists }) => lists?.name)).toEqual([
      'FR | EXAMPLE PLUS',
      'FR | EXAMPLE EXTRA',
    ]);
    expect(narrowBy[0]?.lists?.members.map(({ accountId }) => accountId)).toEqual([
      'account-1',
      'account-2',
    ]);
    // One list alone is there by its name too: "Others" says nothing of it.
    const [row, ...more] = entryOn(
      rail('live', [{ lists: ['EXAMPLE+'] }]),
      'live/unsaid/other',
    ).narrowBy;
    expect(row?.lists?.name).toBe('EXAMPLE+');
    expect(more).toEqual([]);
  });

  it('E11a `platform` offers a row for each platform from two on, also for one with one list', () => {
    const lists = ['EN | Disney+ & Hulu', 'EN | Disney+', 'EN | PRIME ORIGINALS'];
    const { narrowBy } = entryOn(rail('series', [{ lists }]), 'series/en/platform');
    const rows = narrowBy.map(({ lists: those }) => [
      those?.key,
      those?.members.map(({ category }) => category.name),
    ]);
    // In the order of `PLATFORM_IDS`, not by their number of lists.
    expect(rows).toEqual([
      ['series/en/platform/disney', ['EN | Disney+ & Hulu', 'EN | Disney+']],
      ['series/en/platform/prime', ['EN | PRIME ORIGINALS']],
      ['series/en/platform/hulu', ['EN | Disney+ & Hulu']],
    ]);
    expect(narrowBy[1]?.by).toEqual({ by: 'platform', id: 'prime' });
    const one = rail('series', [{ lists: ['EN | PRIME ORIGINALS'] }]);
    expect(entryOn(one, 'series/en/platform').narrowBy).toEqual([]);
  });

  it('offers the countries of an Arabic entry from two on, with the lists of each', () => {
    const live = rail('live', [{ lists: ['TN | SPORT', 'AR | SPORT', 'مصر - رياضة'] }]);
    const { narrowBy } = entryOn(live, 'live/ar/sport');
    expect(narrowBy.map(({ by }) => ('id' in by ? by.id : by.key)).sort()).toEqual(['eg', 'tn']);
    const tunisia = narrowBy.find(({ by }) => 'id' in by && by.id === 'tn')?.lists;
    expect(tunisia).toMatchObject({ key: 'live/ar/sport/tn', name: 'TN | SPORT' });
    expect(tunisia?.members).toHaveLength(1);
    expect(entryOn(rail('live', [{ lists: ['TN | SPORT'] }]), 'live/ar/sport').narrowBy).toEqual(
      [],
    );
  });
});

describe('a rail that is there already', () => {
  const first = accountOf('live', 1, { lists: ['AR | SPORT', 'FR | SPORT'] });
  const last = accountOf('live', 2, { lists: ['AR | SPORT', 'AR | NEWS'] });
  const o: RailOptions = { kind: 'live', choices: DEFAULT_SALON_CHOICES, year: YEAR };

  it('keeps the entries that didn’t change as they are', () => {
    const before = arrangeRail([first], o);
    const after = arrangeRail([first, last], { ...o, before });
    expect(idsOn(after)).toEqual(['live/ar/news', 'live/ar/sport', 'live/fr/sport']);
    expect(entryOn(after, 'live/fr/sport')).toBe(entryOn(before, 'live/fr/sport'));
    expect(entryOn(after, 'live/ar/sport')).not.toBe(entryOn(before, 'live/ar/sport'));
  });

  it('takes no entry more once it is settled, and says whose lists are missing', () => {
    const before = arrangeRail([first], o);
    const after = arrangeRail([first, last], { ...o, before, isSettled: true });
    expect(idsOn(after)).toEqual(['live/ar/sport', 'live/fr/sport']);
    expect(entryOn(after, 'live/ar/sport').lists?.members).toHaveLength(2);
    expect(after.late).toEqual(['account-2']);
    // Decided again, at the next opening.
    expect(arrangeRail([first, last], { ...o, before }).late).toEqual([]);
  });

  it('takes a theme that folded into its "Others", also once it is settled', () => {
    const many = accountOf('movie', 1, { lists: MANY });
    const more = accountOf('movie', 2, { lists: ['FR | SPORT', 'FR | ACTION'] });
    const movies: RailOptions = { ...o, kind: 'movie' };
    const before = arrangeRail([many], movies);
    const after = arrangeRail([many, more], { ...movies, before, isSettled: true });
    expect(entryOn(after, 'movie/fr/other').lists?.members).toHaveLength(6);
    expect(after.late).toEqual([]);
  });

  it('keeps an entry whose lists are gone, once it is settled', () => {
    const before = arrangeRail([first, last], o);
    const renamed = accountOf('live', 2, { lists: ['AR | SPORT'] });
    const after = arrangeRail([first, renamed], { ...o, before, isSettled: true });
    expect(entryOn(after, 'live/ar/news')).toBe(entryOn(before, 'live/ar/news'));
  });

  it('E2 has nothing that was hidden since, also once it is settled', () => {
    // French is switched off, the adult lists too; the account's others are as they were.
    const lists = ['AR | SPORT', 'FR | SPORT', { name: 'EN | SPORT', adult: true }];
    const before = arrangeRail([accountOf('live', 1, { lists, showAdult: true })], o);
    expect(idsOn(before)).toEqual(['live/ar/sport', 'live/fr/sport', 'live/all/adult']);
    const settled = { ...o, before, isSettled: true };
    const less = accountOf('live', 1, { lists, shows: { fr: false } });
    expect(idsOn(arrangeRail([less], settled))).toEqual(['live/ar/sport']);
    // An adult list that left its account: nobody can say any more that it may show.
    const gone = accountOf('live', 1, { lists: ['AR | SPORT', 'FR | SPORT'] });
    expect(idsOn(arrangeRail([gone], settled))).toEqual(['live/ar/sport', 'live/fr/sport']);
  });

  it('has no list that was marked as adult since in an ordinary entry, also once it is settled', () => {
    const marked = (adult: boolean) =>
      accountOf('live', 1, {
        lists: ['AR | SPORT', { name: 'FR | SPORT', adult }],
        showAdult: true,
      });
    const before = arrangeRail([marked(false)], o);
    expect(idsOn(before)).toEqual(['live/ar/sport', 'live/fr/sport']);
    const after = arrangeRail([marked(true)], { ...o, before, isSettled: true });
    expect(idsOn(after)).toEqual(['live/ar/sport']);
    // Its own entry comes at the next opening, as every other.
    expect(after.late).toEqual(['account-1']);
  });

  it('keeps of an entry without a list of now what isn’t hidden', () => {
    const names = ['FR | EXAMPLE PLUS', 'FR | EXAMPLE EXTRA'];
    const before = arrangeRail([accountOf('live', 1, { lists: names })], o);
    // The first is hidden by hand; the second has another name, so another entry, not here yet.
    const lists = [{ name: 'FR | EXAMPLE PLUS', by: 'hide' } as const, 'FR | SPORT'];
    const after = arrangeRail([accountOf('live', 1, { lists })], { ...o, before, isSettled: true });
    expect(namesIn(after, 'live/fr/other')).toEqual(['FR | EXAMPLE EXTRA']);
    expect(entryOn(after, 'live/fr/other').narrowBy.map(({ lists: of }) => of?.name)).toEqual([
      'FR | EXAMPLE EXTRA',
    ]);
    expect(after.late).toEqual(['account-1']);
  });

  it('takes off what the household hides, and it isn’t late', () => {
    const before = arrangeRail([first], o);
    const after = arrangeRail([first, last], {
      ...o,
      ...hiding('live/ar/sport', 'live/ar/news'),
      before,
      isSettled: true,
    });
    expect(idsOn(after)).toEqual(['live/fr/sport']);
    expect(after.late).toEqual([]);
  });

  it('E8c the entry that is open is never folded nor taken away', () => {
    const movie = rail('movie', [{ lists: MANY }], { open: 'movie/fr/sport' });
    expect(idsOn(movie)).toContain('movie/fr/sport');
    expect(entryOn(movie, 'movie/fr/other').folded).toEqual(['music', 'religion', 'uhd', 'saga']);
    // So a language can have one more, when all that could fold is one of them.
    const all = [...MANY, 'FR | MULTI'];
    const open = rail('movie', [{ lists: all }], { open: 'movie/fr/horror' });
    expect(idsOn(open)).toContain('movie/fr/horror');
    expect((open.blocks[0]?.entries.length ?? 0) - MAX_ENTRIES_PER_LANGUAGE).toBeLessThanOrEqual(1);
  });
});

describe('the entry of a place, in the rail that is asked', () => {
  // The page opened on sport, which stayed; the player's list has its own rail, where it folded.
  const page = rail('movie', [{ lists: MANY }], { open: 'movie/fr/sport' });
  const list = rail('movie', [{ lists: MANY }]);

  it('is the one of that ID, or the "Others" where it stands here', () => {
    expect(entryIn(page, { entry: 'movie/fr/sport' })?.category.id).toBe('movie/fr/sport');
    expect(entryIn(list, { entry: 'movie/fr/sport' })?.category.id).toBe('movie/fr/other');
    expect(entryIn(list, { entry: 'movie/ar/sport' })).toBeUndefined();
    expect(entryIn(list, {})).toBeUndefined();
  });

  it('else is one with the list it came from, of the same language if there is one', () => {
    const live = rail('live', [{ lists: ['FR | Infos & Sport', 'FR | VOSTFR INFOS'] }]);
    const member = { accountId: 'account-1', categoryId: '1' } as never;
    expect(entryIn(live, { member })?.category.id).toBe('live/fr/news');
    expect(entryIn(live, { entry: 'live/fr/cinema', member })?.category.id).toBe('live/fr/news');
    const other = { accountId: 'account-1', categoryId: '2' } as never;
    expect(entryIn(live, { entry: 'live/sub/cinema', member: other })?.category.group).toBe('sub');
    const gone = { accountId: 'account-2', categoryId: '1' } as never;
    expect(entryIn(live, { member: gone })).toBeUndefined();
  });

  it('finds a year of a language, which is no row of the rail', () => {
    const movie = rail('movie', [{ lists: ['FR | FILMS 2026'] }]);
    expect(entryIn(movie, { entry: 'movie/fr/2026' })?.category.id).toBe('movie/fr/2026');
    // By the list alone: the row of its language and theme first.
    const member = { accountId: 'account-1', categoryId: '1' } as never;
    expect(entryIn(movie, { member })?.category.id).toBe('movie/fr/general');
  });
});

/** A small generator, the same draws for the same seed (mulberry32). */
function draws(seed: number) {
  let at = seed;
  const next = (): number => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n: number): number => Math.floor(next() * (n + 1));
  const chance = (share: number): boolean => next() < share;
  const one = <T>(from: readonly T[]): T => from[upTo(from.length - 1)] as T;
  return {
    upTo,
    chance,
    one,
    some: <T>(n: number, make: () => T) => Array.from({ length: n }, make),
  };
}

/** What the titles of a list may say: Arabic, French, both or nothing. */
const SAID = [['AR'], ['FR'], ['AR', 'FR'], ['']].map((codes) =>
  voicesOfItems(
    Array.from({ length: 12 }, (_, at) => `${codes[at % codes.length] ?? ''} | Example`),
  ),
);

function draw(seed: number) {
  const { upTo, chance, one, some } = draws(seed);
  const kind = one(CATALOGUE_KINDS);
  const names = [...NAMES, ...NAMES_AFTER_CORE_18C].filter((each) => each.kind === kind);
  const given = some(1 + upTo(4), (): TestAccount => {
    const lists = some(upTo(40), (): TestList => ({
      name: one(names).name,
      ...(chance(0.1) ? { adult: true } : {}),
      ...(chance(0.15) ? { by: one(['show', 'hide'] as const) } : {}),
      ...(chance(0.05) ? { unread: true } : {}),
    }));
    const shows = {
      ...ALL_ON,
      ...(chance(0.6) ? { [one(['ar', 'fr', 'en', 'sub'])]: false } : {}),
    };
    return { lists, shows, showAdult: chance(0.5) };
  });
  const accounts = given.map((account, at): SalonAccount => {
    const items = new Map(
      account.lists.flatMap((_, index) =>
        chance(0.3) ? [[String(index + 1), one(SAID)] as const] : [],
      ),
    );
    return { ...accountOf(kind, at + 1, account), items };
  });
  const ids = SALON_GROUPS.flatMap((group) =>
    [...THEMES_OF[kind], 'adult' as const, YEAR].map(
      (about) => salonCategory(kind, group, about).id,
    ),
  );
  const low = { isOn: true, sayingAtLeast: 2, sayingShare: 10, agreeing: 50 };
  const signals: SignalRules = {
    letters: { isOn: chance(0.5) },
    items: { ...low, isOn: chance(0.5) },
    account: { ...low, isOn: chance(0.5) },
  };
  const o: RailOptions = {
    kind,
    choices: DEFAULT_SALON_CHOICES,
    year: YEAR,
    signals,
    open: chance(0.3) ? one(ids) : null,
  };
  /** The same lists, once each household has changed its switches and hidden others by hand. */
  const changed = given.map((account, at) =>
    accountOf(kind, at + 1, {
      showAdult: chance(0.5),
      shows: { ...ALL_ON, [one(['ar', 'fr', 'en', 'sub'])]: false },
      lists: account.lists.map((list) => ({
        ...(typeof list === 'string' ? { name: list } : list),
        ...(chance(0.2) ? { by: one(['show', 'hide'] as const) } : {}),
      })),
    }),
  );
  const hidden = chance(0.8) ? some(upTo(20), () => one(ids)) : ids;
  return { accounts, changed, o, hidden, already: upTo(accounts.length) };
}

/** Each household is drawn once for all the tests below: to read its names is most of their time. */
const households: ReturnType<typeof draw>[] = [];
function drawn(seed: number): ReturnType<typeof draw> {
  const household = households[seed];
  if (household === undefined) throw new Error(`household ${String(seed)} isn’t drawn`);
  return household;
}

describe('for any accounts and any choices', () => {
  const SEEDS = Array.from({ length: 150 }, (_, seed) => seed);
  // Apart, with a limit of its own: 0.2 s, and over 5 on a very busy laptop.
  beforeAll(() => {
    households.push(...SEEDS.map(draw));
  }, 60_000);
  const at = (accountId: string, categoryId: string): string => `${accountId} ${categoryId}`;
  type Arranged = ReturnType<typeof arrangeRail>;
  const listsIn = ({ lists }: Pick<SalonEntry, 'lists'>): readonly string[] =>
    (lists?.members ?? []).map((one) => at(one.accountId, one.category.id));
  /** Where each list is: the entries of the rail, and those beside it. */
  function placesOf(arranged: Arranged): ReadonlyMap<string, readonly string[]> {
    const places = new Map<string, readonly string[]>();
    for (const entry of [...entriesOn(arranged), ...arranged.yearsByLanguage]) {
      for (const list of listsIn(entry)) {
        places.set(list, [...(places.get(list) ?? []), entry.category.id]);
      }
    }
    return places;
  }
  const listsOf = (accounts: readonly SalonAccount[]) =>
    accounts.flatMap(({ accountId, categories }) =>
      categories.map(({ category, visible }) => ({
        list: at(accountId, category.id),
        accountId,
        category,
        visible,
      })),
    );
  /** What is wrong in each draw, so that a failure says its seed. */
  const wrongIn = (check: (seed: number) => readonly string[]): readonly string[] =>
    SEEDS.flatMap((seed) => check(seed).map((what) => `seed ${String(seed)}: ${what}`));

  it('E1 every visible category is in one entry at least; a hidden one in none, whatever it says', () => {
    const wrong = wrongIn((seed) => {
      const { accounts, o } = drawn(seed);
      const arranged = arrangeRail(accounts, o);
      const places = placesOf(arranged);
      const rows = new Set<string>(idsOn(arranged));
      return listsOf(accounts).flatMap(({ list, category, visible }) => {
        const where = places.get(list) ?? [];
        const isRight = !visible
          ? where.length === 0
          : isAdult(category)
            ? where.join() === `${o.kind}/all/adult`
            : // On a row of the rail: the years of a language aren't one.
              where.some((id) => rows.has(id)) && !where.some((id) => id.endsWith('/adult'));
        return isRight ? [] : [`${category.name} is in [${where.join(', ')}]`];
      });
    });
    expect(wrong).toEqual([]);
  });

  it('a language has twelve entries at most, one more when the open one would fold', () => {
    const wrong = wrongIn((seed) => {
      const { accounts, o } = drawn(seed);
      return arrangeRail(accounts, o).blocks.flatMap(({ group, entries }) => {
        const isOpenHere = entries.some(({ category }) => category.id === o.open);
        const most = MAX_ENTRIES_PER_LANGUAGE + (isOpenHere ? 1 : 0);
        return entries.length > 0 && entries.length <= most ? [] : [group];
      });
    });
    expect(wrong).toEqual([]);
  });

  it('an entry has each list once, its rows only lists of its own, and "Others" names them all', () => {
    const wrong = wrongIn((seed) => {
      const { accounts, o } = drawn(seed);
      return entriesOn(arrangeRail(accounts, o)).flatMap((entry) => {
        const own = listsIn(entry);
        const under = entry.narrowBy.flatMap(listsIn);
        const isRight =
          new Set(own).size === own.length &&
          under.every((one) => own.includes(one)) &&
          (entry.category.about !== 'other' || [...under].sort().join() === [...own].sort().join());
        return isRight ? [] : [entry.category.id];
      });
    });
    expect(wrong).toEqual([]);
  });

  it('what the household takes off the rail is off, and takes nothing else with it', () => {
    const wrong = wrongIn((seed) => {
      const { accounts, o, hidden } = drawn(seed);
      const isOff = (id: string): boolean => hidden.some((one) => one === id);
      const less = arrangeRail(accounts, { ...o, choices: { ...o.choices, hidden } });
      const places = placesOf(less);
      const all = placesOf(arrangeRail(accounts, o));
      // "Others" may have had it only because its theme had folded, and a year isn't there without
      // the year of all: elsewhere an entry that isn't off keeps its lists.
      const stays = (id: string): boolean =>
        !isOff(id) && !id.endsWith('/other') && !/\d$/.test(id);
      return [
        ...idsOn(less).filter(isOff),
        ...[...all].flatMap(([list, where]) =>
          where.some(stays) && !places.has(list) ? [list] : [],
        ),
        ...[...places.keys()].filter((list) => !all.has(list)),
      ];
    });
    expect(wrong).toEqual([]);
  });

  it('a settled rail keeps its entries, and has each list or names its account', () => {
    const wrong = wrongIn((seed) => {
      const { accounts, o, already } = drawn(seed);
      const before = arrangeRail(accounts.slice(0, already), o);
      const after = arrangeRail(accounts, { ...o, before, isSettled: true });
      const places = placesOf(after);
      return [
        ...(idsOn(after).join() === idsOn(before).join() ? [] : ['the entries']),
        ...listsOf(accounts).flatMap(({ list, accountId, visible }) =>
          visible === places.has(list) || (visible && after.late.includes(accountId)) ? [] : [list],
        ),
      ];
    });
    expect(wrong).toEqual([]);
  });

  it('E2 once it is settled too: what the household hides since is in no entry', () => {
    const wrong = wrongIn((seed) => {
      const { accounts, changed, o } = drawn(seed);
      const before = arrangeRail(accounts, o);
      const after = arrangeRail(changed, { ...o, before, isSettled: true });
      const places = placesOf(after);
      const under = new Set(entriesOn(after).flatMap(({ narrowBy }) => narrowBy.flatMap(listsIn)));
      const isThere = new Set<string>(idsOn(before));
      return [
        ...idsOn(after).filter((id) => !isThere.has(id)),
        ...listsOf(changed).flatMap(({ list, visible }) =>
          !visible && (places.has(list) || under.has(list)) ? [list] : [],
        ),
      ];
    });
    expect(wrong).toEqual([]);
  });
});
