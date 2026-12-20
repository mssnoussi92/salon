// Three small overlapping catalogues for the several-accounts work (QA-02b; ADR-0020 §2, §8; OD-14
// item 4, OD-15): the same channels, films and series under differently written categories and
// names, some in one account only, one ambiguous pair. Each is served by its own mock provider on
// its own loopback port with its own placeholder account (mock-provider/README.md).
//
// Placeholder names only (ADR-0001, AGENTS.md rule 2): "Example …" and the Arabic placeholder
// "مثال" around generic words, never a real channel, film, series or provider name.
// `work` is the ground truth the app can't see: items with the same `work` are the same channel,
// film or series. Whether the matcher pairs them is CORE-19b's: MOCK_CASES says what each case is
// for, with the level ADR-0020 §2.3 gives it (UNVERIFIED until CORE-19b runs on these names).
// IDs never meet the hand-written ones (9xxx, 9xxxx) or QA-04's: account a's start with 61, b's
// with 62, c's with 63; categories 6x10–6x19 live, 6x40–6x49 films, 6x70–6x79 series.
// No Node built-ins here: a browser test or FixtureTransport may read the data too.

export const MOCK_CATALOGUES = ['a', 'b', 'c'] as const;
export type MockCatalogueName = (typeof MOCK_CATALOGUES)[number];

export function isMockCatalogueName(value: string | undefined): value is MockCatalogueName {
  return (MOCK_CATALOGUES as readonly (string | undefined)[]).includes(value);
}

/** Placeholders the scanner allows (SEC-08: USER, PASS, USER2, PASS2, …). */
export interface MockCredentials {
  readonly username: string;
  readonly password: string;
}

export interface MockChannel {
  readonly id: number;
  readonly name: string;
  readonly work?: string;
}

export interface MockFilm {
  readonly id: number;
  /** As the provider writes it: prefixes, quality words, a year or none. */
  readonly name: string;
  /** The list's `year` field; absent: "" (a year may still stand in the name). */
  readonly year?: number;
  readonly ext: 'mp4' | 'mkv';
  readonly work?: string;
}

export interface MockShow {
  readonly id: number;
  readonly name: string;
  readonly year?: number;
  /** Episodes per season: `[3, 2]` is S1E1–S1E3 and S2E1–S2E2. */
  readonly seasons: readonly number[];
  /** Each episode's title: `{s}` and `{e}` are the numbers, `{ss}` and `{ee}` with two digits. */
  readonly episodeTitle: string;
  readonly work?: string;
}

export interface MockCategory<T> {
  readonly id: number;
  readonly name: string;
  readonly items: readonly T[];
}

export interface MockAccountCatalogue {
  readonly name: MockCatalogueName;
  /** The nickname to type for this account in the browser checks. */
  readonly label: string;
  readonly credentials: MockCredentials;
  readonly live: readonly MockCategory<MockChannel>[];
  readonly vod: readonly MockCategory<MockFilm>[];
  readonly series: readonly MockCategory<MockShow>[];
}

const A: MockAccountCatalogue = {
  name: 'a',
  label: 'Example A',
  credentials: { username: 'USER', password: 'PASS' },
  live: [
    {
      id: 6110,
      name: 'FR | Example News',
      items: [
        { id: 611001, name: 'FR: Example Info HD', work: 'info' },
        { id: 611002, name: 'FR: Example Info +1', work: 'info-plus-1' },
        { id: 611003, name: 'FR: Example Débats', work: 'debats' },
        { id: 611004, name: 'FR: Example Monde', work: 'monde' },
        { id: 611005, name: 'FR: Example Région', work: 'region' },
      ],
    },
    {
      id: 6111,
      name: 'FR | Example Sports',
      items: [
        { id: 611101, name: 'FR: Example Sport 1 HD', work: 'sport-1' },
        { id: 611102, name: 'FR: Example Sport 2 HD', work: 'sport-2' },
        { id: 611103, name: 'FR: Example Sport 3', work: 'sport-3' },
      ],
    },
    {
      id: 6112,
      name: 'DE | Example Sports',
      items: [{ id: 611201, name: 'DE: Example Sport 1', work: 'sport-1-de' }],
    },
    {
      id: 6113,
      name: 'AR | أخبار مثال',
      items: [
        { id: 611301, name: 'AR: قناة مثال الأولى HD', work: 'ar-first' },
        { id: 611302, name: 'AR: قناة مثال الثانية', work: 'ar-second' },
      ],
    },
    {
      id: 6114,
      name: 'Example Kids | أطفال مثال',
      items: [{ id: 611401, name: 'Example Cartoon Club', work: 'cartoon' }],
    },
    {
      id: 6115,
      name: 'Example Tunisia تونس',
      items: [{ id: 611501, name: 'Example Tunis | قناة تونس مثال HD', work: 'tunis' }],
    },
  ],
  vod: [
    {
      id: 6140,
      name: 'FR | Example Films',
      items: [
        {
          id: 614001,
          name: 'FR - Example Grand Film (2021)',
          year: 2021,
          ext: 'mp4',
          work: 'grand-film',
        },
        {
          id: 614002,
          name: 'Example Le Film Étrange (2018)',
          year: 2018,
          ext: 'mkv',
          work: 'etrange',
        },
        { id: 614003, name: 'Example Voyage (1984)', year: 1984, ext: 'mp4', work: 'voyage-1984' },
        { id: 614004, name: 'Example Petit Film', ext: 'mp4', work: 'petit-film' },
        { id: 614005, name: 'Example Film Seul (2020)', year: 2020, ext: 'mp4', work: 'film-seul' },
      ],
    },
    {
      id: 6141,
      name: 'Example Films [مترجم]',
      items: [
        {
          id: 614101,
          name: 'Example Night Story VOSTFR',
          year: 2022,
          ext: 'mp4',
          work: 'night-story',
        },
      ],
    },
    {
      id: 6142,
      name: 'EN | Example Movies',
      items: [
        { id: 614201, name: 'Example Sequel (2015)', year: 2015, ext: 'mp4', work: 'sequel-1' },
        { id: 614202, name: 'Example Sequel 2 (2017)', year: 2017, ext: 'mp4', work: 'sequel-2' },
      ],
    },
    {
      id: 6143,
      name: 'أفلام مثال عربية',
      items: [{ id: 614301, name: 'فيلم مثال (2019)', year: 2019, ext: 'mp4', work: 'ar-film' }],
    },
  ],
  series: [
    {
      id: 6170,
      name: 'FR | Example Séries',
      items: [
        {
          id: 617001,
          name: 'Example Saga (2020)',
          year: 2020,
          seasons: [3, 3],
          episodeTitle: 'Example Saga S{ss}E{ee}',
          work: 'saga',
        },
        {
          id: 617002,
          name: 'Example Famille',
          seasons: [4],
          episodeTitle: 'Example Famille S{ss}E{ee}',
          work: 'famille',
        },
      ],
    },
    {
      id: 6171,
      name: 'EN | Example Series',
      items: [
        {
          id: 617101,
          name: 'Example Detective (2016)',
          year: 2016,
          seasons: [3],
          episodeTitle: 'Example Detective S{ss}E{ee}',
          work: 'detective',
        },
      ],
    },
  ],
};

const B: MockAccountCatalogue = {
  name: 'b',
  label: 'Example B',
  credentials: { username: 'USER2', password: 'PASS2' },
  live: [
    {
      id: 6210,
      name: 'fr - EXAMPLE NEWS',
      items: [
        { id: 621001, name: 'Example Info HD', work: 'info' },
        { id: 621002, name: 'Example Info FHD', work: 'info' },
        { id: 621003, name: 'EXAMPLE DEBATS HD', work: 'debats' },
        { id: 621004, name: 'Example Monde HEVC', work: 'monde' },
      ],
    },
    {
      id: 6211,
      name: 'France Example Sports',
      items: [
        { id: 621101, name: 'Example Sport 1 FHD', work: 'sport-1' },
        { id: 621102, name: 'Example Sport 2', work: 'sport-2' },
      ],
    },
    {
      id: 6212,
      name: 'Example Sports HD',
      items: [{ id: 621201, name: 'Example Sport 3 HD', work: 'sport-3' }],
    },
    {
      id: 6213,
      name: 'اخبار مثال عربي',
      items: [
        { id: 621301, name: 'قناه مثال الاولى', work: 'ar-first' },
        { id: 621302, name: 'قناة مثال الثالثة', work: 'ar-third' },
      ],
    },
    {
      id: 6214,
      name: 'Example Tunisia تونس',
      items: [{ id: 621401, name: 'Example Tunis | قناة تونس مثال', work: 'tunis' }],
    },
  ],
  vod: [
    {
      id: 6240,
      name: 'French Example Films',
      items: [
        { id: 624001, name: 'Example Grand Film [MULTI] 2021', ext: 'mp4', work: 'grand-film' },
        { id: 624002, name: 'EXAMPLE LE FILM ETRANGE 2018', ext: 'mp4', work: 'etrange' },
        {
          id: 624003,
          name: 'Example Petit Film (2010)',
          year: 2010,
          ext: 'mp4',
          work: 'petit-film',
        },
        { id: 624004, name: 'Example Night Story', year: 2022, ext: 'mp4', work: 'night-story' },
        { id: 624005, name: 'EXAMPLE VOYAGE', ext: 'mp4', work: 'voyage-2019' },
      ],
    },
    {
      id: 6242,
      name: 'English Example Movies',
      items: [
        { id: 624201, name: 'Example Sequel (2015)', year: 2015, ext: 'mp4', work: 'sequel-1' },
        { id: 624202, name: 'Example Sequel 2 (2017)', year: 2017, ext: 'mp4', work: 'sequel-2' },
        { id: 624203, name: 'Example Sequel 3 (2019)', year: 2019, ext: 'mp4', work: 'sequel-3' },
      ],
    },
  ],
  series: [
    {
      id: 6270,
      name: 'FR: Example Series',
      items: [
        {
          id: 627001,
          name: 'FR - Example Saga',
          year: 2020,
          seasons: [3, 3, 2],
          episodeTitle: 'Épisode {e}',
          work: 'saga',
        },
      ],
    },
    {
      id: 6271,
      name: 'English Example Series',
      items: [
        {
          id: 627101,
          name: 'Example Detective (2016)',
          year: 2016,
          seasons: [2],
          episodeTitle: 'Example Detective {s}x{ee}',
          work: 'detective',
        },
      ],
    },
  ],
};

const C: MockAccountCatalogue = {
  name: 'c',
  label: 'Example C',
  credentials: { username: 'USER3', password: 'PASS3' },
  live: [
    {
      id: 6310,
      name: 'French Example News',
      items: [
        { id: 631001, name: '|FR| Example Info', work: 'info' },
        { id: 631002, name: '|FR| Example Info +1', work: 'info-plus-1' },
        { id: 631003, name: 'Example Debats 1080p', work: 'debats' },
      ],
    },
    {
      id: 6311,
      name: 'Example Sports | رياضة مثال',
      items: [{ id: 631101, name: 'Example Sport 1', work: 'sport-1' }],
    },
    {
      id: 6312,
      name: 'DE | Example Sports',
      items: [{ id: 631201, name: 'DE: Example Sport 1 HD', work: 'sport-1-de' }],
    },
    {
      id: 6313,
      name: 'AR - أخبار مثال',
      items: [
        { id: 631301, name: 'AR | قناة مثال الأولى FHD', work: 'ar-first' },
        { id: 631302, name: 'AR | قناة مثال الثانية', work: 'ar-second' },
      ],
    },
    {
      id: 6314,
      name: 'Example Kids | أطفال مثال',
      items: [{ id: 631401, name: 'Example Cartoon Club', work: 'cartoon' }],
    },
  ],
  vod: [
    {
      id: 6340,
      name: 'FR | EXAMPLE FILMS',
      items: [
        {
          id: 634001,
          name: 'Example Grand Film 4K (2021)',
          year: 2021,
          ext: 'mp4',
          work: 'grand-film',
        },
        { id: 634002, name: 'Example Voyage (2019)', year: 2019, ext: 'mp4', work: 'voyage-2019' },
      ],
    },
    {
      id: 6341,
      name: 'France Example Films',
      items: [
        {
          id: 634101,
          name: 'Example Le Film Étrange (2018)',
          year: 2018,
          ext: 'mp4',
          work: 'etrange',
        },
      ],
    },
    {
      id: 6342,
      name: 'Example Films [مترجم]',
      items: [
        {
          id: 634201,
          name: 'Example Night Story [مترجم]',
          year: 2022,
          ext: 'mp4',
          work: 'night-story',
        },
      ],
    },
    {
      id: 6343,
      name: 'افلام مثال عربيه',
      items: [{ id: 634301, name: 'فيلم مثال 2019', ext: 'mp4', work: 'ar-film' }],
    },
  ],
  series: [
    {
      id: 6370,
      name: 'FR | Example Séries',
      items: [
        {
          id: 637001,
          name: 'Example Saga',
          seasons: [3, 3],
          episodeTitle: 'Example Saga {s}x{ee}',
          work: 'saga',
        },
        {
          id: 637002,
          name: 'Example Famille (2019)',
          year: 2019,
          seasons: [4],
          episodeTitle: 'Example Famille S{ss}E{ee}',
          work: 'famille',
        },
      ],
    },
  ],
};

export const MOCK_ACCOUNT_CATALOGUES: Readonly<Record<MockCatalogueName, MockAccountCatalogue>> = {
  a: A,
  b: B,
  c: C,
};

/** What a case is for: the works it names and what ADR-0020 §2 makes of them. */
export interface MockCase {
  readonly id: string;
  readonly works: readonly string[];
  readonly note: string;
}

/** The cases the catalogues hold, for the matcher's and the finder's tests and the browser checks. */
export const MOCK_CASES: readonly MockCase[] = [
  {
    id: 'same-everywhere',
    works: ['info', 'debats', 'ar-first'],
    note: 'in all three, under three spellings of one category (prefix, language word); "FR:", "|FR|" or no prefix, HD, FHD, HEVC or 1080p: exact',
  },
  {
    id: 'tie',
    works: ['info'],
    note: 'account b holds two copies, "Example Info HD" and "Example Info FHD": two exact candidates, kept in provider order',
  },
  {
    id: 'other-feed',
    works: ['info-plus-1'],
    note: '"+1" leaves the word "1": another channel than "info", in a and c',
  },
  {
    id: 'accents-and-case',
    works: ['debats', 'etrange'],
    note: '"Débats", "DEBATS", "Étrange", "ETRANGE": case and accents fold',
  },
  {
    id: 'digits',
    works: ['sport-1', 'sport-2', 'sequel-1', 'sequel-2', 'sequel-3'],
    note: 'digits are words: Sport 1 is not Sport 2, Sequel is not Sequel 2',
  },
  {
    id: 'other-language',
    works: ['night-story', 'sport-1-de'],
    note: 'the same film as VOSTFR (sub, a) and in a French category (b): differs; c\'s [مترجم] copy is exact against a\'s; "DE: Example Sport 1" is the German version of "sport-1": differs',
  },
  {
    id: 'year-unknown',
    works: ['petit-film', 'saga', 'famille'],
    note: "one side has no year (a's Petit Film, c's Saga, a's Famille): likely, never automatic",
  },
  {
    id: 'year-in-name',
    works: ['grand-film', 'ar-film'],
    note: 'the year only in the name ("[MULTI] 2021", "فيلم مثال 2019"), "4K", "[MULTI]" and a prefix around it: exact',
  },
  {
    id: 'ambiguous-pair',
    works: ['voyage-1984', 'voyage-2019'],
    note: 'a\'s "Example Voyage (1984)" and b\'s "EXAMPLE VOYAGE" (no year) fold to one title, so the matcher can only say likely, yet b\'s copy is the 2019 film: shown as "Year unknown", never switched to automatically',
  },
  {
    id: 'remake',
    works: ['voyage-1984', 'voyage-2019'],
    note: "a's 1984 film against c's 2019 one: two known years that differ, no candidate",
  },
  {
    id: 'arabic-forms',
    works: ['ar-first', 'ar-second'],
    note: 'أ and ا, ة and ه, in the channel names and in the category (أخبار, اخبار): they fold the same',
  },
  {
    id: 'mixed-script',
    works: ['tunis', 'cartoon'],
    note: 'a Latin and Arabic channel name with and without HD; bilingual kids categories, whose Latin words alone make the key',
  },
  {
    id: 'one-account-only',
    works: ['region', 'film-seul', 'ar-third', 'sequel-3'],
    note: 'in one account only: "Not in your other accounts"',
  },
  {
    id: 'category-miss',
    works: ['etrange', 'sport-3'],
    note: 'c files Étrange under "France Example Films" (country words count on live only, so untagged) and b files Sport 3 under "Example Sports HD": the matching categories don\'t hold them, so the finder says not found though they exist (ADR-0020 Consequences)',
  },
  {
    id: 'other-container',
    works: ['etrange'],
    note: 'MKV in a, MP4 in b and c: a format failure on a may play from another account',
  },
  {
    id: 'episodes',
    works: ['saga', 'detective'],
    note: "b's Saga has a third season, b's Detective lacks S1E3; episode titles are written three ways and never compared",
  },
];

export type MockItemKind = 'live' | 'movie' | 'series';

/** One account's copy of a work, as the app reads it from that account. */
export interface MockCopy {
  readonly catalogue: MockCatalogueName;
  readonly kind: MockItemKind;
  /** `stream_id`, or `series_id` for a series. */
  readonly id: string;
  readonly name: string;
  readonly categoryId: string;
}

/** Every copy of a work across the three accounts, account by account, in provider order. */
export function copiesOf(work: string): MockCopy[] {
  const copies: MockCopy[] = [];
  for (const name of MOCK_CATALOGUES) {
    const catalogue = MOCK_ACCOUNT_CATALOGUES[name];
    const add = (
      kind: MockItemKind,
      categories: readonly MockCategory<{ id: number; name: string; work?: string }>[],
    ): void => {
      for (const category of categories) {
        for (const item of category.items) {
          if (item.work !== work) continue;
          copies.push({
            catalogue: name,
            kind,
            id: String(item.id),
            name: item.name,
            categoryId: String(category.id),
          });
        }
      }
    };
    add('live', catalogue.live);
    add('movie', catalogue.vod);
    add('series', catalogue.series);
  }
  return copies;
}

/** An episode's stream ID: the series ID, then the season and the number (617001 S2E3: 617001203). */
export function episodeId(seriesId: number, season: number, episode: number): number {
  return seriesId * 1000 + season * 100 + episode;
}
