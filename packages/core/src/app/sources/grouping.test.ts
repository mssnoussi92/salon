// The groups, the rows and the zap order (CORE-19d1; ADR-0020 §2.3, §4.2, §4.6, §4.8), pure, over
// QA-02b's three overlapping catalogues (packages/test-fixtures/accounts, read at run time as
// finder.test.ts reads them) and a few hand-written names. Placeholders only (AGENTS.md rule 2).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  categoryKeyOf,
  classifyCategory,
  CONTENT_LANGUAGE_RULES,
  isHeading,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type LangTag,
} from '../../domain/index.ts';
import { recordOf } from './accounts-view.test-support.ts';
import {
  entryHolding,
  groupCategories,
  mergeSources,
  rowHolding,
  rowsOf,
  shownMember,
  sourcesOf,
  zapEntriesOfRows,
  type AccountCategories,
  type MemberItems,
} from './grouping.ts';
import type { GroupedChannel, LiveGroup } from './types.ts';

interface FixtureItem {
  readonly id: number;
  readonly name: string;
  readonly year?: number;
}
interface FixtureCategory {
  readonly id: number;
  readonly name: string;
  readonly items: readonly FixtureItem[];
}
interface FixtureCatalogue {
  readonly live: readonly FixtureCategory[];
  readonly vod: readonly FixtureCategory[];
}
interface Fixtures {
  readonly MOCK_ACCOUNT_CATALOGUES: Readonly<Record<'a' | 'b' | 'c', FixtureCatalogue>>;
}

let fixtures: Fixtures;
beforeAll(async () => {
  fixtures = await vi.importActual<Fixtures>('../../../../test-fixtures/accounts/catalogues.ts');
});

/** Account 1 has catalogue a, 2 has b, 3 has c. */
const catalogueOf = (n: number): FixtureCatalogue =>
  fixtures.MOCK_ACCOUNT_CATALOGUES[(['a', 'b', 'c'] as const)[n - 1] ?? 'a'];

/** Tagged as the data worker tags it. */
function categoryOf(kind: CatalogueKind, id: string, name: string): Category {
  const langTags = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES).tags;
  return { kind, id, name, order: 0, adult: false, langTags };
}

const itemOf = (kind: CatalogueKind, { id, name, year }: FixtureItem): ItemSummary => ({
  kind,
  id: String(id),
  name,
  title: name,
  categoryIds: [],
  ...(year === undefined ? {} : { year }),
});

/** Account `n`'s categories, all visible but `hidden`. */
function listOf(
  n: number,
  names: readonly (readonly [string, string])[],
  hidden: readonly string[] = [],
): AccountCategories {
  const { id: accountId, libraryKey } = recordOf(n);
  return {
    accountId,
    libraryKey,
    categories: names.map(([id, name]) => {
      const category = categoryOf('live', id, name);
      return { category, key: categoryKeyOf(category), visible: !hidden.includes(id) };
    }),
  };
}

/** Account `n`'s items of one category, as an opened member gives them. */
function itemsOf(
  n: number,
  kind: CatalogueKind,
  categoryName: string,
  items: readonly FixtureItem[],
  langTags?: readonly LangTag[],
): MemberItems {
  const { id: accountId, libraryKey } = recordOf(n);
  const category = categoryOf(kind, `c${String(n)}`, categoryName);
  return {
    member: {
      accountId,
      libraryKey,
      visible: true,
      category: langTags === undefined ? category : { ...category, langTags },
    },
    items: items.map((item) => itemOf(kind, item)),
  };
}

const fixtureItems = (n: number, kind: 'live' | 'vod', id: number): MemberItems => {
  const category = catalogueOf(n)[kind].find((one) => one.id === id);
  if (category === undefined) throw new Error(`no category ${String(id)}`);
  return itemsOf(n, kind === 'live' ? 'live' : 'movie', category.name, category.items);
};

const membersOf = (groups: readonly LiveGroup[]): string[] =>
  groups.map(({ name, members }) => `${name}: ${members.map((m) => m.category.id).join(' ')}`);
const idsOf = (rows: readonly GroupedChannel[]): string[] =>
  rows.map(({ sources }) => sources.map(({ item }) => item.id).join(' '));

const named = (...names: readonly string[]): FixtureItem[] =>
  names.map((name, i) => ({ id: i + 1, name }));

describe('groupCategories (ADR-0020 §2.1, §4.2, §4.3)', () => {
  it('one entry per category key, several categories of one account included; the order given stands', () => {
    const groups = groupCategories([
      listOf(1, [
        ['10', 'FR | Example Sports'],
        ['11', 'Example Kids'],
        ['12', 'FR: Example Sports'],
      ]),
      listOf(2, [
        ['20', 'Example Music'],
        ['21', 'Example Kids'],
        ['22', 'France Example Sports'],
      ]),
      listOf(3, [
        ['30', 'Example Radio'],
        ['31', 'Example Music'],
        ['32', 'Example Sports'],
      ]),
    ]);
    expect(membersOf(groups)).toEqual([
      'FR | Example Sports: 10 12 22',
      'Example Kids: 11 21',
      'Example Music: 20 31',
      'Example Radio: 30',
      // An untagged category matches only an untagged one.
      'Example Sports: 32',
    ]);
  });

  it('a category with no key is an entry of its own, whatever others look like it', () => {
    const groups = groupCategories([
      listOf(1, [
        ['10', '|||'],
        ['11', '***'],
      ]),
      listOf(2, [['10', '|||']]),
    ]);
    expect(membersOf(groups)).toEqual(['|||: 10', '***: 11', '|||: 10']);
    expect(new Set(groups.map((group) => group.key)).size).toBe(3);
  });

  it('a hidden member keeps the place of its entry but not its name; all hidden, no entry', () => {
    const groups = groupCategories([
      listOf(
        1,
        [
          ['10', 'FR | Example News'],
          ['11', 'Example Kids'],
          ['12', 'Example Music'],
        ],
        ['10', '12'],
      ),
      listOf(
        2,
        [
          ['20', 'Example Music'],
          ['21', 'fr - EXAMPLE NEWS'],
        ],
        ['20'],
      ),
    ]);
    expect(membersOf(groups)).toEqual(['fr - EXAMPLE NEWS: 10 21', 'Example Kids: 11']);
    expect(groups[0]?.members.map((member) => member.visible)).toEqual([false, true]);
  });
});

describe('rowsOf (ADR-0020 §2.3, §4.6)', () => {
  it('the news of a, b and c: one row per channel, the tie of b both kept in its order, "+1" apart', () => {
    const rows = rowsOf([
      fixtureItems(1, 'live', 6110),
      fixtureItems(2, 'live', 6210),
      fixtureItems(3, 'live', 6310),
    ]);
    expect(idsOf(rows)).toEqual([
      // "FR: Example Info HD", b's "HD" and "FHD" (the tie), "|FR| Example Info".
      '611001 621001 621002 631001',
      '611002 631002',
      '611003 621003 631003',
      '611004 621004',
      '611005',
    ]);
    // The other way round: b's own order first, then the channels only a and c have.
    expect(
      idsOf(
        rowsOf([
          fixtureItems(2, 'live', 6210),
          fixtureItems(1, 'live', 6110),
          fixtureItems(3, 'live', 6310),
        ]),
      ),
    ).toEqual([
      '621001 621002 611001 631001',
      '621003 611003 631003',
      '621004 611004',
      '611002 631002',
      '611005',
    ]);
  });

  it('the ambiguous pair stays two rows: "Example Voyage (1984)" and "EXAMPLE VOYAGE" are only likely', () => {
    const rows = rowsOf([fixtureItems(1, 'vod', 6140), fixtureItems(2, 'vod', 6240)]);
    expect(idsOf(rows)).toEqual([
      '614001 624001',
      '614002 624002',
      '614003',
      // The year is unknown on one side here too.
      '614004',
      '614005',
      '624003',
      '624004',
      '624005',
    ]);
  });

  it('a channel whose language only one side knows, or known otherwise, is a row of its own', () => {
    const rows = rowsOf([
      itemsOf(
        1,
        'live',
        'Example Kids',
        named('FR: Example Club', 'Example Club', 'AR: Example Club'),
      ),
      itemsOf(2, 'live', 'Example Kids', named('Example Club HD', 'FR - Example Club FHD')),
    ]);
    expect(rows.map(({ sources }) => sources.map(({ item }) => item.name))).toEqual([
      ['FR: Example Club', 'FR - Example Club FHD'],
      ['Example Club', 'Example Club HD'],
      ['AR: Example Club'],
    ]);
    // One item key, three rows: each still has its own.
    expect(new Set(rows.map((row) => row.key)).size).toBe(3);
  });

  it('a row never holds two language versions: exact against every source, not only one of them', () => {
    const copies = (['fr', 'fr sub', 'sub'] as const).map((tags, i) =>
      itemsOf(i + 1, 'live', 'Example', named('Example Club'), tags.split(' ') as LangTag[]),
    ) as [MemberItems, MemberItems, MemberItems];
    const [fr, both, sub] = copies;
    const tagsOf = (lists: readonly MemberItems[]): string[][] =>
      rowsOf(lists).map(({ sources }) => sources.map(({ langHint }) => langHint.join('+')));
    expect(tagsOf([fr, both, sub])).toEqual([['fr', 'fr+sub'], ['sub']]);
    expect(tagsOf([both, fr, sub])).toEqual([['fr+sub', 'fr'], ['sub']]);
  });

  it('the same stream in two categories of one account is one source; two accounts keep both', () => {
    const items = named('Example Club', 'HD');
    const rows = rowsOf([
      itemsOf(1, 'live', 'Example Kids', items),
      itemsOf(1, 'live', 'Example  Kids', items),
      itemsOf(2, 'live', 'Example Kids', items),
    ]);
    // "HD" has no title word: never grouped, a row of its own in each account.
    expect(idsOf(rows)).toEqual(['1 1', '2', '2']);
    expect(new Set(rows.map((row) => row.key)).size).toBe(3);
  });
});

describe('the qualities of a channel (CHORE-NAMES-21)', () => {
  it('two qualities of one account are two sources of one row: none is lost, each keeps its name', () => {
    const names = [
      'Example Club',
      'Example Club ᴴᴰ',
      'Example Club 1080',
      'Example Club 2 FULL HD',
    ];
    const rows = rowsOf([
      itemsOf(1, 'live', 'Example', named(...names)),
      itemsOf(
        2,
        'live',
        'Example',
        named('EXAMPLE CLUB RAW', 'Example Club VIP', 'Example Club 2'),
      ),
    ]);
    expect(rows.map(({ sources }) => sources.map(({ item }) => item.name))).toEqual([
      ['Example Club', 'Example Club ᴴᴰ', 'Example Club 1080', 'EXAMPLE CLUB RAW'],
      ['Example Club 2 FULL HD', 'Example Club 2'],
      ['Example Club VIP'],
    ]);
  });
});

describe('the headings that a provider sells as channels (CHORE-NAMES-20)', () => {
  it('a heading is no copy of the channel it names; the same one of two accounts is one row', () => {
    const rows = rowsOf([
      itemsOf(1, 'live', 'Example', named('=== EXAMPLE CLUB ===', 'Example Club HD')),
      itemsOf(2, 'live', 'Example', named('##### Example Club #####', '↺ Example Club')),
    ]);
    expect(rows.map(({ sources }) => sources.map(({ item }) => item.name))).toEqual([
      ['=== EXAMPLE CLUB ===', '##### Example Club #####'],
      ['Example Club HD', '↺ Example Club'],
    ]);
    // What CH+ and CH− read is there: the raw name of the row's first source.
    expect(zapEntriesOfRows(rows).map(({ item }) => isHeading(item.name))).toEqual([true, false]);
  });
});

describe('zapEntriesOfRows (ADR-0020 §4.8, §6)', () => {
  it("one entry per row: its first source, its account always named, its category's tags as the hint", () => {
    const rows = rowsOf([
      itemsOf(1, 'live', 'FR | Example News', named('Example Info')),
      itemsOf(2, 'live', 'FR | Example News', named('Example Info', 'Example Débats')),
      itemsOf(2, 'live', 'Example Kids', [{ id: 9, name: 'Example Club' }]),
    ]);
    const [one, two] = [recordOf(1), recordOf(2)];
    expect(zapEntriesOfRows(rows)).toEqual([
      {
        accountId: one.id,
        itemKey: `${one.libraryKey}|live|1`,
        item: rows[0]?.sources[0].item,
        langHint: ['fr'],
      },
      {
        accountId: two.id,
        itemKey: `${two.libraryKey}|live|2`,
        item: rows[1]?.sources[0].item,
        langHint: ['fr'],
      },
      { accountId: two.id, itemKey: `${two.libraryKey}|live|9`, item: rows[2]?.sources[0].item },
    ]);
  });
});

describe('mergeSources (ADR-0020 §4.7)', () => {
  it('channels of no category: merged by the same rule, on the tags each one carries', () => {
    const [one, two, three] = [recordOf(1), recordOf(2), recordOf(3)];
    const starred = [
      ...rowsOf([itemsOf(1, 'live', 'FR | Example News', named('Example Info', 'Example Monde'))]),
      ...rowsOf([itemsOf(2, 'live', 'Example', named('FR: Example Monde HD'))]),
      ...rowsOf([itemsOf(3, 'live', 'Example', named('Example Info HD'))]),
    ].flatMap((row) => row.sources);
    const rows = mergeSources(starred);
    expect(rows.map(({ sources }) => sources.map(({ accountId }) => accountId))).toEqual([
      // Its language is unknown in account 3: a `likely` pair stays two rows (§2.3).
      [one.id],
      [one.id, two.id],
      [three.id],
    ]);
  });
});

describe('found again by a member or an item (ADR-0020 §4.10, §12.2)', () => {
  it('entryHolding: the entry with that account’s category, by a visible member only', () => {
    const groups = groupCategories([
      listOf(1, [
        ['10', 'FR | Example News'],
        ['11', 'Example Kids'],
      ]),
      listOf(
        2,
        [
          ['10', 'Example Kids'],
          ['11', 'fr - EXAMPLE NEWS'],
        ],
        ['11'],
      ),
    ]);
    const [one, two] = [recordOf(1).id, recordOf(2).id];
    const nameOf = (id: typeof one, categoryId: string): string | undefined =>
      entryHolding(groups, id, categoryId)?.name;
    expect(nameOf(one, '10')).toBe('FR | Example News');
    // The same ID is another category in another account.
    expect(nameOf(two, '10')).toBe('Example Kids');
    expect(nameOf(two, '11')).toBeUndefined();
    expect(nameOf(one, '12')).toBeUndefined();
  });

  it('rowHolding: the row that has the channel as any of its sources, whatever its key became', () => {
    const [first, second] = [
      itemsOf(1, 'live', 'FR | Example News', named('Example Info')),
      itemsOf(2, 'live', 'FR | Example News', [{ id: 9, name: 'Example Info HD' }]),
    ];
    const itemKey = rowsOf([second])[0]?.sources[0].itemKey;
    if (itemKey === undefined) throw new Error('no row');
    const rows = rowsOf([first, second]);
    expect(rowHolding(rows, itemKey)).toBe(rows[0]);
    expect(rowHolding(rowsOf([first]), itemKey)).toBeUndefined();
  });
});

describe('the member a film or series entry shows (ADR-0020 §11.2)', () => {
  it('sourcesOf leaves out an account that is no longer saved; an entry with no visible member has none to show', () => {
    const [group] = groupCategories([
      listOf(1, [['10', 'FR | Example Films']]),
      listOf(2, [['20', 'FR: Example Films']]),
    ]);
    if (group === undefined) throw new Error('no entry');
    const shown = shownMember(group);
    expect(shown.category.id).toBe('10');
    const { id, nickname } = recordOf(1);
    expect(sourcesOf(group, [{ id, nickname }], shown)).toEqual([
      { member: shown, nickname, shown: true },
    ]);
    const hidden = group.members.map((member) => ({ ...member, visible: false }));
    expect(() => shownMember({ ...group, members: hidden })).toThrow();
  });
});
