// The index file (CMP-03a, F1 to F6, F8 and F9; CMP-05, P1 and P2; DESIGN.md §5): what is written is found again, and nothing a
// disk can hold makes the companion crash. F7 is in index-format.test.ts. Invented names only.
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  CONTENT_LANGUAGE_RULES,
  GENRE_RULES,
  itemTitleOf,
  parseIndexId,
  THEME_RULES,
  TITLE_RULES,
  type AppFailure,
  type CatalogueKind,
  type Category,
  type IndexId,
  type ItemSummary,
} from '@salon/core/domain';
import type { SearchRequest } from '@salon/core/ports';
import { createSearchEngine, packRows, searchRowOf } from '@salon/core/search';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bytesOf,
  createIndexFileMaker,
  indexFileOf,
  keepPart,
  MAX_BYTES,
  numbersOf,
  openIndexFile,
  openTitles,
  partFileOf,
  readIndexHeader,
  type OpenIndex,
} from './index-file.ts';
import { FACT_LISTS, factOf, packFacts } from './facts.ts';
import { asFormat1, withoutRules } from './index.test-support.ts';
import { langTagsAmong } from './lang-tags.ts';
import { itemOf, NUMBERS, RULES, type FileHeader, type ItemRow } from './rows.ts';

const INDEX_ID = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const BUILT_AT = 1_798_000_000_000;

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-index-file-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const category = (kind: CatalogueKind, id: string, name: string): Category => ({
  kind,
  id,
  name,
  order: Number(id),
  adult: false,
  langTags: name.startsWith('FR') ? ['fr'] : [],
});
const CATEGORIES: readonly Category[] = [
  category('live', '1', 'FR | Brivo'),
  category('movie', '1', 'Lanterns'),
  category('movie', '2', 'FR - Phares'),
  category('movie', '9', 'Empty'),
  category('series', '3', 'Moths'),
];

type Title = readonly [kind: CatalogueKind, item: ItemSummary];

const FIRST = ['Lantern', 'Moth', 'Phare', 'Larkhollow', 'Été', 'منارة', 'Frostgate', 'It'];
const SECOND = ['Bay', 'Season', 'de Brume', 'الضباب', 'of Wick', 'Two', '', 'Bridge', 'Quill'];
const TAGS = ['', 'FR - ', '|AR| ', 'EN: '];

/** `count` titles, two in three of them films, of every kind and shape. */
function titles(count: number): Title[] {
  return Array.from({ length: count }, (_, at): Title => {
    const kind = at % 6 === 0 ? 'live' : at % 6 === 5 ? 'series' : 'movie';
    const words = `${FIRST[at % FIRST.length] ?? ''} ${SECOND[at % SECOND.length] ?? ''}`.trim();
    const name = `${TAGS[at % TAGS.length] ?? ''}${words}${at % 5 === 0 ? ' 4K' : ''}`;
    const categoryIds = kind === 'live' ? ['1'] : kind === 'series' ? ['3'] : ['1', '2'];
    return [
      kind,
      {
        kind,
        id: String(10_000 + at),
        name,
        ...(kind === 'live' ? { title: name } : itemTitleOf(name)),
        categoryIds: at % 7 === 0 ? categoryIds.slice(0, 1) : categoryIds,
        // Many share a date, and some have none.
        ...(at % 11 === 0 ? {} : { addedAt: BUILT_AT - (at % 97) * 86_400_000 }),
        ...(at % 13 === 0 ? { adult: true } : {}),
        ...(at % 3 === 0 ? { image: `http://images.example/${at}.png` } : {}),
      },
    ];
  });
}

async function write(given: readonly Title[], builtAt = BUILT_AT): Promise<string> {
  const maker = createIndexFileMaker(CATEGORIES);
  for (const [kind, item] of given) maker.add(kind, item);
  await maker.write(partFileOf(folder, INDEX_ID), builtAt);
  await keepPart(folder, INDEX_ID);
  return indexFileOf(folder, INDEX_ID);
}

async function opened(path: string): Promise<OpenIndex> {
  const index = await openIndexFile(path);
  if (!index.ok) throw new Error(index.error);
  return index.value;
}

const errorOf = (caught: unknown) => (caught as AppFailure).error;

const isFilmInOneCategory = ([kind, item]: Title): boolean =>
  kind === 'movie' && item.categoryIds.length === 1;

describe('an index file', () => {
  it('F1 the first line alone says when it was built, how many titles, and each category', async () => {
    const path = await write(titles(1_201));
    const [line = ''] = readFileSync(path, 'latin1').split('\n', 1);
    const header = JSON.parse(Buffer.from(line, 'latin1').toString('utf8')) as FileHeader;
    expect(header).toMatchObject({
      format: 2,
      builtAt: BUILT_AT,
      rules: {
        titles: TITLE_RULES.dataVersion,
        languages: CONTENT_LANGUAGE_RULES.dataVersion,
        genres: GENRE_RULES.dataVersion,
        themes: THEME_RULES.dataVersion,
      },
      counts: { live: 201, movie: 800, series: 200 },
    });
    expect(header.categories).toEqual([
      { ...CATEGORIES[0], items: 201 },
      { ...CATEGORIES[1], items: 800 },
      { ...CATEGORIES[2], items: 800 - titles(1_201).filter(isFilmInOneCategory).length },
      { ...CATEGORIES[3], items: 0 },
      { ...CATEGORIES[4], items: 200 },
    ]);
    expect(await readIndexHeader(path)).toEqual({ ok: true, value: header });
    expect((await opened(path)).header).toEqual(header);
  });

  it('F1 a header longer than the first read is read whole', async () => {
    const many = Array.from({ length: 3_000 }, (_, at) =>
      category('movie', `${at}`, `Phare ${at}`),
    );
    const maker = createIndexFileMaker(many);
    maker.add('live', titles(1)[0]?.[1] as ItemSummary);
    const path = join(folder, 'long.rows');
    expect(await maker.write(path, BUILT_AT)).toEqual({
      builtAt: BUILT_AT,
      rules: RULES,
      counts: { live: 1, movie: 0, series: 0 },
    });
    expect((await opened(path)).header.categories).toHaveLength(3_000);
  });

  it('F8 a file that says no rules, or odd ones, is a whole index all the same', async () => {
    const path = await write(titles(600));
    const { rules, ...header } = (await opened(path)).header;
    expect(rules).toEqual(RULES);
    withoutRules(path);
    expect(await readIndexHeader(path)).toEqual({ ok: true, value: header });
    for (const odd of [null, 7, 'old', { titles: '3' }]) {
      rewrite(path, partsOf(path), { rules: odd });
      expect((await opened(path)).header).toEqual({ ...header, rules: odd });
      expect(await (await opened(path)).itemsAt([599])).toMatchObject({ ok: true });
    }
  });

  it('N2 the facts come back as they were made, in the order of the matcher’s rows', async () => {
    const genres = ['Comedy, Drama', 'Guerre / Western', undefined, 'Talk'];
    const told = titles(1_201).map(([kind, item], at): Title => {
      const genre = genres[at % genres.length];
      const more = { rating: (at % 101) / 10, year: 1960 + (at % 67) };
      if (kind === 'live') return [kind, item];
      return [kind, { ...item, ...more, ...(genre === undefined ? {} : { genre }) }];
    });
    const path = await write(told);
    const { facts, header, itemsAt } = await opened(path);
    const { positions } = packRows(told.map(([kind, item]) => searchRowOf(kind, item)));
    const langTagsOf = langTagsAmong(CATEGORIES);
    const made = told.map(([kind, item]) => factOf(item, langTagsOf(kind, item)));
    expect(facts).toEqual(packFacts(made, positions));
    expect(Object.keys(header.facts ?? {})).toEqual([...FACT_LISTS, NUMBERS]);
    for (const list of FACT_LISTS) {
      expect(facts?.[list], list).toHaveLength(1_201);
      expect(new Set(facts?.[list]).size, list).toBeGreaterThan(2);
    }
    // Both bytes of a genre are used, and no title says it in words.
    expect(Math.max(...(facts?.genres ?? []))).toBeGreaterThan(255);
    expect(await itemsAt([1])).toMatchObject({ value: [{ rating: 0.1, year: 1961 }] });
    expect(gunzipSync(readFileSync(path).subarray(readFileSync(path).indexOf(0x0a) + 1))).toSatisfy(
      (content: Buffer) => !/Comedy|Guerre|Talk/.test(content.toString('latin1')),
    );
  });

  it('N1 a file of format 1 is read as before, and has no facts', async () => {
    const given = titles(1_201);
    const path = await write(given);
    const { header, search, itemsAt } = await opened(path);
    const all = given.map((_, at) => at);
    const items = await itemsAt(all);
    asFormat1(path);
    const old = await opened(path);
    const { facts, rules, ...others } = header;
    expect(Object.keys(facts ?? {})).toHaveLength(5);
    expect(old.facts).toBeUndefined();
    const { titles: ofTitles, languages } = rules ?? RULES;
    expect(old.header).toEqual({
      ...others,
      ...{ format: 1, rules: { titles: ofTitles, languages } },
    });
    expect(await readIndexHeader(path)).toEqual({ ok: true, value: old.header });
    const kinds = ['live', 'movie', 'series'] as const;
    const asked = { q: 'phare', kinds, excludeCategoryIds: {}, includeAdultItems: true };
    const found = old.search({ ...asked, limitPerKind: 50 });
    expect(found.movie?.length).toBeGreaterThan(0);
    expect(found).toEqual(search({ ...asked, limitPerKind: 50 }));
    expect(items.ok).toBe(true);
    expect(await old.itemsAt(all)).toEqual(items);
    expect([...old.positionsIn('movie', '2')]).toHaveLength(others.categories[2]?.items ?? -1);
  });

  it('N4 a list with a name that this build does not know is passed over', async () => {
    const path = await write(titles(600));
    const { facts, bytes, header } = await opened(path);
    const parts = partsOf(path);
    const later = { firstSeen: gzipSync(Buffer.alloc(1_200, 7)), more: Buffer.from('no gzip') };
    const { ratings = Buffer.alloc(0), ...others } = parts.facts;
    rewrite(path, { ...parts, facts: { ratings, ...later, ...others } });
    const index = await opened(path);
    expect(Object.keys(index.header.facts ?? {})).toHaveLength(7);
    expect(index.facts).toEqual(facts);
    expect(await index.itemsAt([0, 599])).toMatchObject({ ok: true });
    // Nor does it stay in memory: only the header is longer.
    const longer = JSON.stringify(index.header).length - JSON.stringify(header).length;
    expect(index.bytes - bytes).toBe(3 * longer);
  });

  it('N5 the facts count in what an index takes in memory: 10 bytes a title, 4 of them the rail’s', async () => {
    const path = await write(titles(1_201));
    const { bytes, header } = await opened(path);
    asFormat1(path);
    const old = await opened(path);
    const shorter = JSON.stringify(header).length - JSON.stringify(old.header).length;
    expect(bytes - old.bytes).toBe(10 * 1_201 + 3 * shorter);
  });

  it('N6 a title has the tags of its name and its categories, also in a file of older rules', async () => {
    const told = titles(1_201);
    const path = await write(told);
    const langTagsOf = langTagsAmong(CATEGORIES);
    const named = told.map(([kind, item]) => langTagsOf(kind, item));
    expect(new Set(named.map(String)).size).toBeGreaterThan(4);
    const tagsIn = (index: OpenIndex) =>
      told.map(([kind, item], at) => index.langTagsOf(kind, item, at));
    const index = await opened(path);
    expect(tagsIn(index)).toEqual(named);
    // They are the file's: no name is read for them.
    const unnamed: ItemSummary = { kind: 'movie', id: '1', name: '', title: '', categoryIds: [] };
    expect(named.map((_, at) => index.langTagsOf('movie', unnamed, at))).toEqual(named);

    // The tags that another rule gave are not today's: the name is read again.
    const parts = partsOf(path);
    const wrong = gzipSync(Buffer.alloc(1_201));
    const facts = { ...parts.facts, languages: wrong };
    rewrite(path, { ...parts, facts }, { rules: { ...RULES, languages: 'old' } });
    expect(tagsIn(await opened(path))).toEqual(named);
    rewrite(path, { ...parts, facts }, { rules: { ...RULES, titles: 'old' } });
    expect(tagsIn(await opened(path))).toEqual(named);
    rewrite(path, parts);
    asFormat1(path);
    expect(tagsIn(await opened(path))).toEqual(named);
  });

  it('F2 an engine opened from a file finds what one made from the same rows finds', async () => {
    const given = titles(1_201);
    const fromRows = createSearchEngine(given.map(([kind, item]) => searchRowOf(kind, item)));
    const { search, itemsAt } = await opened(await write(given));
    const asked: Omit<SearchRequest, 'q'> = {
      kinds: ['live', 'movie', 'series'],
      excludeCategoryIds: {},
      includeAdultItems: true,
      limitPerKind: 50,
    };
    const exclusions = { live: [], movie: ['1'], series: ['3'] };
    for (const q of ['lantern', 'l', 'moth two', 'larkhollwo', 'منار', 'مناره ضباب', 'ete fr 4k']) {
      for (const request of [
        { ...asked, q },
        { ...asked, q, excludeCategoryIds: exclusions, includeAdultItems: false },
        { ...asked, q, kinds: ['series'] as const, limitPerKind: 2_000 },
      ]) {
        const found = search(request);
        expect(found, q).toEqual(fromRows(request));
        const positions = Object.values(found)
          .flat()
          .map(({ at }) => at);
        expect(await itemsAt(positions), q).toEqual({
          ok: true,
          value: positions.map((at) => given[at]?.[1]),
        });
      }
    }
    expect(search({ ...asked, q: 'lantern' }).movie).toHaveLength(50);
  });

  it('F2 an index without a title opens, and finds nothing', async () => {
    const { header, search, itemsAt } = await opened(await write([]));
    expect(header).toMatchObject({ counts: { live: 0, movie: 0, series: 0 }, items: [] });
    const request = { q: 'moth', kinds: ['live'], excludeCategoryIds: {} } as const;
    expect(search({ ...request, includeAdultItems: true, limitPerKind: 9 })).toEqual({ live: [] });
    expect(await itemsAt([])).toEqual({ ok: true, value: [] });
    await expect(itemsAt([0])).rejects.toThrow('no title at 0');
  });

  it('F3 a title is read from its own block, and no other block is opened', async () => {
    const given = titles(3_001);
    const path = await write(given);
    const { itemsAt } = await opened(path);
    // In the order asked for, from more blocks than are read at once, and one asked for twice.
    const positions = [3_000, 0, 499, 500, 0, 2_999, 1_000, 2_000, 1_500];
    expect(await itemsAt(positions)).toEqual({
      ok: true,
      value: positions.map((at) => given[at]?.[1]),
    });

    // The first and the third of the seven blocks no longer unzip.
    const parts = partsOf(path);
    for (const block of [parts.items[0], parts.items[2]]) block?.fill(0);
    const damaged = await opened(rewrite(path, parts));
    expect(await damaged.itemsAt([500, 999])).toEqual({
      ok: true,
      value: [given[500]?.[1], given[999]?.[1]],
    });
    for (const at of [0, 499, 1_000]) {
      expect(await damaged.itemsAt([500, at]), `${at}`).toEqual({ ok: false, error: 'broken' });
    }
  });

  it('P1 a category’s titles stand in the provider’s order, whatever their dates', async () => {
    const given = titles(1_201);
    const { positionsIn, search, itemsAt } = await opened(await write(given));
    const ofCategory = (kind: CatalogueKind, id: string): number[] =>
      given.flatMap(([ofKind, item], at) =>
        ofKind === kind && item.categoryIds.includes(id) ? [at] : [],
      );
    for (const [kind, id, count] of [
      ['live', '1', 201],
      ['movie', '1', 800],
      ['movie', '2', 800 - given.filter(isFilmInOneCategory).length],
      ['series', '3', 200],
    ] as const) {
      const positions = [...positionsIn(kind, id)];
      expect(positions).toHaveLength(count);
      expect(positions, `${kind} ${id}`).toEqual(ofCategory(kind, id));
      const items = await itemsAt(positions);
      expect(items).toEqual({ ok: true, value: positions.map((at) => given[at]?.[1]) });
    }
    // The matcher has them newest first, and a search still does once a category was read.
    const phares = { q: 'phare', kinds: ['movie'], excludeCategoryIds: {} } as const;
    const found = search({ ...phares, includeAdultItems: true, limitPerKind: 9 }).movie ?? [];
    const dates = found.map(({ at }) => given[at]?.[1].addedAt ?? 0);
    expect(dates).toEqual(dates.slice().sort((a, b) => b - a));
  });

  it('P2 a category is one of its kind: the same ID in another kind is another', async () => {
    const { positionsIn } = await opened(await write(titles(60)));
    for (const [kind, id] of [
      ['live', '2'],
      ['movie', '3'],
      ['movie', '9'],
      ['series', '1'],
      ['series', ''],
    ] as const) {
      expect([...positionsIn(kind, id)], `${kind} ${id}`).toEqual([]);
    }
  });

  it('F4 is written beside, mode 0600, and never seen half written under its own name', async () => {
    const [part, file] = [partFileOf(folder, INDEX_ID), indexFileOf(folder, INDEX_ID)];
    await write(titles(3), 1);
    const before = await opened(file);

    // A part left behind, longer than the new one and open to everybody.
    writeFileSync(part, 'x'.repeat(100_000), { mode: 0o666 });
    const maker = createIndexFileMaker(CATEGORIES);
    for (const [kind, item] of titles(700)) maker.add(kind, item);
    await maker.write(part, 2);
    expect(statSync(part).mode & 0o777).toBe(0o600);
    expect(readdirSync(folder).sort()).toEqual([`${INDEX_ID}.part`, `${INDEX_ID}.rows`]);
    expect((await opened(file)).header.builtAt).toBe(1);

    await keepPart(folder, INDEX_ID);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(folder)).toEqual([`${INDEX_ID}.rows`]);
    expect((await opened(file)).header.builtAt).toBe(2);
    // The one a search still holds: what it has in memory is of the file before.
    expect(await before.itemsAt([2])).toEqual({ ok: false, error: 'replaced' });
  });

  it('F10 opened for its titles alone it is the same index, without its words', async () => {
    const given = titles(1_201);
    const path = await write(given);
    const whole = await opened(path);
    const alone = await openTitles(path);
    if (!alone.ok) throw new Error(alone.error);
    const index = alone.value;
    expect(index).not.toHaveProperty('search');
    expect(whole.titles).not.toHaveProperty('search');
    for (const other of [index, whole.titles]) {
      const { header, rows, facts, rail, positionsIn, itemsAt, bytes } = other;
      expect([header, rows, facts, rail()]).toEqual([
        ...[whole.header, whole.rows, whole.facts, whole.rail()],
      ]);
      expect(positionsIn('movie', '2')).toEqual(whole.positionsIn('movie', '2'));
      expect(await itemsAt([1_200, 0])).toEqual({
        ok: true,
        value: [given[1_200]?.[1], given[0]?.[1]],
      });
      expect(bytes).toBe(index.bytes);
    }
    // Nothing is there twice: an index keeps its titles when its words come and go.
    expect(whole.titles.rows).toBe(whole.rows);
    expect(index.bytes).toBeLessThan(whole.bytes);
    const later = await openIndexFile(path, index);
    if (!later.ok) throw new Error(later.error);
    expect(later.value.titles).toBe(index);
    expect([later.value.rail(), later.value.bytes]).toEqual([whole.rail(), whole.bytes]);
    const phares = { q: 'phare', kinds: ['movie'], excludeCategoryIds: {} } as const;
    const asked = { ...phares, includeAdultItems: true, limitPerKind: 9 };
    expect(later.value.search(asked)).toEqual(whole.search(asked));
    // Of another file the words would be another's.
    await write(titles(900), 2);
    expect(await openIndexFile(path, index)).toEqual({ ok: false, error: 'replaced' });
  });

  it('F11 finds where the places start, whatever a word or a category looks like', async () => {
    const odd = '"places":';
    const given = ['Places', `${odd} {`, 'Phare'].map((name, at): Title => {
      const ids = { id: String(at), categoryIds: [odd] };
      return ['movie', { kind: 'movie', ...ids, name, title: name }];
    });
    const { search, titles: alone } = await opened(await write(given));
    const asked = { kinds: ['movie'], excludeCategoryIds: {}, includeAdultItems: true } as const;
    expect(search({ ...asked, q: 'places', limitPerKind: 9 }).movie).toHaveLength(2);
    expect(alone.rows.places).toMatchObject([{ categoryIds: [odd] }]);
    expect(alone.positionsIn('movie', odd)).toHaveLength(3);
  });

  it('F12 the same titles written again are another file, and a use of it is not', async () => {
    const given = titles(900);
    const path = await write(given);
    const alone = await openTitles(path);
    if (!alone.ok) throw new Error(alone.error);
    utimesSync(path, 1, 1);
    expect(await openIndexFile(path, alone.value)).toMatchObject({ ok: true });
    const { size } = statSync(path);
    await write(given);
    // As a stretch may leave it: nothing else here tells them apart.
    expect(statSync(path).size).toBe(size);
    expect(await openIndexFile(path, alone.value)).toEqual({ ok: false, error: 'replaced' });
  });

  it.each(['ino', 'birthtimeMs'] as const)(
    'F12 its %s alone says that it is another',
    async (told) => {
      const path = await write(titles(900));
      const alone = await openTitles(path);
      if (!alone.ok) throw new Error(alone.error);
      const file = await open(path);
      const ofAnyFile = Object.getPrototypeOf(file) as FileHandle;
      const now = await file.stat();
      await file.close();
      // A disk gives a freed number again, and two files may come within one tick of its clock.
      now[told] += 1;
      const spy = vi.spyOn(ofAnyFile, 'stat').mockResolvedValue(now);
      try {
        expect(await openIndexFile(path, alone.value)).toEqual({ ok: false, error: 'replaced' });
      } finally {
        spy.mockRestore();
      }
      expect(await openIndexFile(path, alone.value)).toMatchObject({ ok: true });
    },
  );

  it('F6 `tail -n +2 <file> | zcat` reads it to the end', async () => {
    const given = titles(1_201);
    const path = await write(given);
    const text = execFileSync('sh', ['-c', 'tail -n +2 "$0" | zcat', path], {
      maxBuffer: 64 * 1024 * 1024,
    }).toString('utf8');
    const lines = text.trimEnd().split('\n').slice(-1_200);
    expect(lines.map((line) => itemOf(JSON.parse(line) as ItemRow))).toEqual(
      given.slice(-1_200).map(([, item]) => item),
    );
    expect(text).toContain('"words":[');
  });
});

/** A file taken apart, to be put together wrong. */
interface Parts {
  readonly header: FileHeader;
  readonly matcher: Buffer[];
  readonly facts: Readonly<Record<string, Buffer>>;
  readonly items: Buffer[];
}

function partsOf(path: string): Parts {
  const bytes = readFileSync(path);
  let end = bytes.indexOf(0x0a) + 1;
  const header = JSON.parse(bytes.subarray(0, end).toString('utf8')) as FileHeader;
  const take = (size: number): Buffer => bytes.subarray(end, (end += size));
  const matcher = header.matcher.map(take);
  const lists = Object.entries(header.facts ?? {}).map(([name, size]) => [name, take(size)]);
  const facts = Object.fromEntries(lists) as Parts['facts'];
  return { header, matcher, facts, items: header.items.map(take) };
}

/** Puts the parts in the file, with their right sizes but for what `fields` says. */
function rewrite(path: string, parts: Parts, fields: object = {}): string {
  const { header, matcher, facts, items } = parts;
  const sizesOf = (list: Buffer[]) => list.map(({ length }) => length);
  const factSizes = Object.entries(facts).map(([name, { length }]) => [name, length]);
  const sizes = {
    ...{ matcher: sizesOf(matcher), items: sizesOf(items) },
    facts: Object.fromEntries(factSizes) as FileHeader['facts'],
  };
  const line = `${JSON.stringify({ ...header, ...sizes, ...fields })}\n`;
  const content = [...matcher, ...Object.values(facts), ...items];
  writeFileSync(path, Buffer.concat([Buffer.from(line), ...content]));
  return path;
}

describe('F5 a file that is not a whole index of this format', () => {
  let path: string;
  beforeEach(async () => {
    path = await write(titles(600));
  });
  const BROKEN = { ok: false, error: 'broken' };

  /** Neither way to read it gives an index. */
  async function expectNone(problem: string, why?: string): Promise<void> {
    expect(await openIndexFile(path), why).toEqual({ ok: false, error: problem });
    expect(await openTitles(path), why).toEqual({ ok: false, error: problem });
    expect(await readIndexHeader(path), why).toEqual({ ok: false, error: problem });
  }

  it('is refused when it is of another format, whatever else it holds', async () => {
    for (const format of [0, 3, '1', '2', null]) {
      rewrite(path, partsOf(path), { format });
      await expectNone('other-format', String(format));
    }
    writeFileSync(path, '{"format":3}\nanything');
    await expectNone('other-format');
  });

  it('is refused when it is cut, wherever', async () => {
    const whole = readFileSync(path);
    const inHeader = whole.indexOf(0x0a);
    for (const length of [0, 1, inHeader, inHeader + 1, inHeader + 9, whole.length - 1]) {
      writeFileSync(path, whole.subarray(0, length));
      await expectNone('broken', `${length} bytes`);
    }
  });

  it('is refused when it goes on after its end', async () => {
    writeFileSync(path, Buffer.concat([readFileSync(path), Buffer.from([0])]));
    await expectNone('broken');
  });

  it('is refused when its first line is no header', async () => {
    const lines = [
      '',
      'null',
      '1',
      '[]',
      '{}',
      '{"format":1}',
      '{"format":2}',
      'not JSON',
      '\u001f\u008b',
    ];
    for (const line of lines) {
      writeFileSync(path, `${line}\n`);
      const result = await openIndexFile(path);
      expect(result.ok, line).toBe(false);
    }
  });

  it('is refused when a size, a count or a list of its header is wrong', async () => {
    const parts = partsOf(path);
    const { matcher, items, counts } = parts.header;
    const [first = 0, second = 0, ...others] = matcher;
    for (const fields of [
      // The same sum: only the file's length could not tell.
      { items: [(items[0] ?? 0) + (items[1] ?? 0)] },
      { items: [...items, 0] },
      { matcher: [...matcher, 0] },
      { matcher: [first + second, ...others] },
      { matcher: [-1, first + second + 1, ...others] },
      { matcher: [first + 0.5, second - 0.5, ...others] },
      { matcher: [first + 1, second, ...others] },
      { matcher: [2 ** 40, second, ...others] },
      { matcher: matcher.map(String) },
      { matcher: undefined },
      { items: 5 },
      { counts: undefined },
      { counts: { ...counts, live: counts.live + 1_000 } },
      { counts: { ...counts, live: undefined } },
      { builtAt: 'today' },
      { categories: undefined },
    ]) {
      rewrite(path, parts, fields);
      await expectNone('broken', JSON.stringify(fields));
    }
  });

  it('is refused when the sizes add up and the parts do not', async () => {
    const parts = partsOf(path);
    const { matcher, counts } = parts.header;
    const [first = 0, second = 0, ...others] = matcher;
    for (const fields of [
      { matcher: [first + 1, second - 1, ...others] },
      { matcher: [first - 1, second + 1, ...others] },
      // As many blocks, and one title more than the lists have.
      { counts: { ...counts, live: counts.live + 1 } },
    ]) {
      rewrite(path, parts, fields);
      expect(await openIndexFile(path), JSON.stringify(fields)).toEqual(BROKEN);
    }
  });

  it('is refused when a list of the matcher is missing, short, long or damaged', async () => {
    const parts = partsOf(path);
    const { matcher } = parts;
    for (let at = 0; at < matcher.length; at += 1) {
      const good = matcher[at] as Buffer;
      const content = gunzipSync(good);
      const damaged = Buffer.from(good);
      damaged.writeUInt8(damaged.readUInt8(good.length - 6) ^ 1, good.length - 6);
      for (const bad of [
        Buffer.alloc(0),
        Buffer.alloc(good.length),
        damaged,
        good.subarray(0, -1),
        gzipSync(content.subarray(0, -4)),
        gzipSync(Buffer.concat([content, Buffer.alloc(4, 1)])),
      ]) {
        rewrite(path, { ...parts, matcher: matcher.with(at, bad) });
        const which = `list ${at}, ${bad.length} bytes`;
        expect(await openIndexFile(path), which).toEqual(BROKEN);
        // A page needs the places, each row's own and its title. What is wrong with a word, a search says.
        expect((await openTitles(path)).ok, which).toBe(![0, 4, 5].includes(at));
      }
    }
  });

  it('N3 is refused when one of the four lists of facts has no name in the header', async () => {
    const parts = partsOf(path);
    for (const list of FACT_LISTS) {
      const others = Object.entries(parts.facts).filter(([name]) => name !== list);
      rewrite(path, { ...parts, facts: Object.fromEntries(others) });
      await expectNone('broken', list);
    }
    const { ratings = Buffer.alloc(0), ...others } = parts.facts;
    rewrite(path, { ...parts, facts: { Ratings: ratings, ...others } });
    await expectNone('broken', 'another name');
    const sizes = parts.header.facts ?? {};
    for (const facts of [
      ...[undefined, null, 5, 'ratings', Object.values(sizes)],
      { ...sizes, ratings: String(sizes['ratings']) },
      { ...sizes, ratings: -1 },
      { ...sizes, ratings: (sizes['ratings'] ?? 0) + 1 },
    ]) {
      rewrite(path, parts, { facts });
      await expectNone('broken', JSON.stringify(facts));
    }
  });

  it('N3 is refused when a list of facts is short, long, damaged or another’s', async () => {
    const parts = partsOf(path);
    for (const list of FACT_LISTS) {
      const good = parts.facts[list] as Buffer;
      const content = gunzipSync(good);
      const damaged = Buffer.from(good);
      damaged.writeUInt8(damaged.readUInt8(good.length - 6) ^ 1, good.length - 6);
      for (const bad of [
        Buffer.alloc(0),
        Buffer.alloc(good.length),
        damaged,
        gzipSync(content.subarray(0, -1)),
        gzipSync(Buffer.concat([content, Buffer.alloc(1)])),
        gzipSync(Buffer.alloc(list === 'genres' ? 600 : 1_200)),
      ]) {
        rewrite(path, { ...parts, facts: { ...parts.facts, [list]: bad } });
        expect(await openIndexFile(path), `${list}, ${bad.length} bytes`).toEqual(BROKEN);
        expect(await openTitles(path), `${list}, ${bad.length} bytes`).toEqual(BROKEN);
      }
    }
  });

  it('gives no title from a block that is damaged, short or no JSON', async () => {
    const parts = partsOf(path);
    const [good = Buffer.alloc(0), last = Buffer.alloc(0)] = parts.items;
    for (const bad of [
      Buffer.alloc(0),
      good.subarray(0, -1),
      gzipSync('["movie"]\n'),
      gzipSync('null\n'.repeat(500)),
      gzipSync('Lantern\n'.repeat(500)),
    ]) {
      rewrite(path, { ...parts, items: [bad, last] });
      expect(await (await opened(path)).itemsAt([499]), `${bad.length} bytes`).toEqual(BROKEN);
    }
  });

  it('gives no other title in place of one that a short block does not have', async () => {
    const parts = partsOf(path);
    const [good = Buffer.alloc(0), last = Buffer.alloc(0)] = parts.items;
    const lines = gunzipSync(good).toString('utf8').split('\n');
    const short = gzipSync(`${lines.slice(0, 3).join('\n')}\n`);
    rewrite(path, { ...parts, items: [short, last] });
    const { itemsAt } = await opened(path);
    expect(await itemsAt([2])).toMatchObject({ ok: true });
    for (const at of [3, 4, 5, 6, 7, 499]) expect(await itemsAt([at]), `${at}`).toEqual(BROKEN);
  });

  it('is refused when its first list has no places', async () => {
    const parts = partsOf(path);
    for (const json of ['{"words":["phare"]}', '{}', '"places":', 'null']) {
      const matcher = parts.matcher.with(0, gzipSync(json));
      rewrite(path, { ...parts, matcher });
      for (const open of [openIndexFile, openTitles])
        expect(await open(path), json).toEqual(BROKEN);
    }
  });

  it('is refused when its words are no list of words', async () => {
    const parts = partsOf(path);
    const first = gunzipSync(parts.matcher[0] as Buffer).toString();
    const places = first.slice(first.indexOf(',"places":'));
    const words = first.slice(0, -places.length);
    const withWords = (text: string) =>
      rewrite(path, { ...parts, matcher: parts.matcher.with(0, gzipSync(text + places)) });
    // As it was made, and with a letter that is written another way.
    for (const good of [words, words.replace('","', '\\u0061","')]) {
      withWords(good);
      expect((await openIndexFile(path)).ok, good.slice(0, 40)).toBe(true);
    }
    for (const bad of [
      words.replace('{"words":[', '{"words": ['),
      words.replace('","', '", "'),
      words.replace('","', '",7,"'),
      words.replace('","', '"'),
      words.replace('","', '\\u0061",7,"'),
      words.replace('","', '\\u00","'),
      words.slice(0, -1),
      words.slice(0, -2),
      `${words.slice(0, -1)},]`,
      `${words},"more":[]`,
    ]) {
      withWords(bad);
      expect(await openIndexFile(path), bad.slice(0, 40)).toEqual(BROKEN);
    }
  });

  it('is refused when a row of the matcher has no title: found as it opens, not in a search', async () => {
    const parts = partsOf(path);
    const { matcher } = parts;
    const positions = numbersOf(gunzipSync(matcher[5] as Buffer));
    for (const bad of [600, 0xffffffff]) {
      const list = gzipSync(bytesOf(positions.with(300, bad)));
      rewrite(path, { ...parts, matcher: matcher.with(5, list) });
      expect(await openIndexFile(path), `${bad}`).toEqual(BROKEN);
      expect(await openTitles(path), `${bad}`).toEqual(BROKEN);
    }
  });

  it('F9 is not what a wrong position says: that is a mistake of ours, and the file is good', async () => {
    const { itemsAt } = await opened(path);
    // The last one is what `list[row] as number` gives past the end of a list.
    for (const at of [600, 1_000, -1, 0.5, Number.NaN, undefined as unknown as number]) {
      await expect(itemsAt([0, at]), `${at}`).rejects.toThrow(`itemsAt: no title at ${at}`);
    }
    expect(await itemsAt([0, 599])).toMatchObject({ ok: true });
  });

  // Each of these files is good but for its size: without the limit it would open.
  it('is refused when its header or the whole of it is too large, before it is read', async () => {
    const parts = partsOf(path);
    const whole = readFileSync(path);
    const end = whole.indexOf(0x0a);
    const spaces = Buffer.alloc(MAX_BYTES.header, ' ');
    writeFileSync(path, Buffer.concat([whole.subarray(0, end), spaces, whole.subarray(end)]));
    await expectNone('broken', 'the header');

    // The second block is a hole in the file, which takes no room on the disk.
    const [first = 0] = parts.header.items;
    rewrite(path, { ...parts, items: parts.items.slice(0, 1) }, { items: [first, MAX_BYTES.file] });
    truncateSync(path, statSync(path).size + MAX_BYTES.file);
    await expectNone('broken', 'the file');
  });

  it('is refused when a part unzips to more than the limit', async () => {
    const parts = partsOf(path);
    // Spaces after what is asked for, as a second member.
    const spaces = gzipSync(Buffer.alloc(MAX_BYTES.member, ' '), { level: 1 });
    const padded = (list: Buffer[]): Buffer[] =>
      list.with(0, Buffer.concat([list[0] as Buffer, spaces]));
    rewrite(path, { ...parts, matcher: padded(parts.matcher) });
    expect(await openIndexFile(path)).toEqual(BROKEN);
    rewrite(path, { ...parts, items: padded(parts.items) });
    expect(await (await opened(path)).itemsAt([0])).toEqual(BROKEN);
  });

  it('is told from a file that the disk does not give', async () => {
    expect(await openIndexFile(join(folder, 'none.rows'))).toEqual({
      ok: false,
      error: 'unreadable',
    });
    expect(await readIndexHeader(folder)).toEqual({ ok: false, error: 'unreadable' });
  });

  it('is not written: what passes a limit could not be read again', async () => {
    const part = partFileOf(folder, INDEX_ID);
    // As much as the header may have for this one alone, and no room for the rest of it.
    const spare = MAX_BYTES.header - JSON.stringify(category('movie', '1', '')).length;
    const long = category('movie', '1', 'x'.repeat(spare));
    await expect(createIndexFileMaker([long]).write(part, 1)).rejects.toThrow('too large');
    // And a disk that refuses is no result either: the build says which failure it was.
    const nowhere = join(folder, 'no-folder', 'x.part');
    await expect(createIndexFileMaker([]).write(nowhere, 1)).rejects.toThrow('ENOENT');
    expect(readdirSync(folder)).toEqual([`${INDEX_ID}.rows`]);
  });

  it('is not made with more categories than its header holds, whatever makes them long', async () => {
    const tooHeavy = { code: 'CATEGORY_TOO_LARGE', op: 'load-categories', details: 'too-heavy' };
    const written = (count: number, name: string): Promise<unknown> => {
      const many = Array.from({ length: count }, (_, at) => category('movie', `${at}`, name));
      const write = createIndexFileMaker(many).write(join(folder, 'x.part'), 1);
      return write.then(
        ({ builtAt }) => builtAt,
        (caught: unknown) => errorOf(caught),
      );
    };
    // 4 MB: many of them, long names, and letters that are longer in the header than in memory.
    expect(await written(20_000, 'Phare')).toBe(1);
    expect(await written(50_000, 'Phare')).toEqual(tooHeavy);
    expect(await written(3_000, 'x'.repeat(1_000))).toBe(1);
    expect(await written(4_000, 'x'.repeat(1_000))).toEqual(tooHeavy);
    expect(await written(1_000, '\u0001'.repeat(1_000))).toEqual(tooHeavy);
    expect(await written(2_200, 'ق'.repeat(1_000))).toEqual(tooHeavy);
  });

  it('is not made of titles that the memory could not hold', async () => {
    const [, item] = titles(1)[0] as Title;
    const tooHeavy = { code: 'CATEGORY_TOO_LARGE', op: 'load-category', details: 'too-heavy' };
    /** Where one of these titles is refused, and with what. */
    const refused = (given: (at: number) => ItemSummary): [number, unknown] => {
      const maker = createIndexFileMaker([]);
      let at = 0;
      try {
        for (; at < 2_000; at += 1) maker.add('movie', given(at));
      } catch (caught) {
        return [at, errorOf(caught)];
      }
      return [at, undefined];
    };
    // 50,000 categories, 8 MB of titles in one block: neither has an account to it.
    const ids = (at: number) => Array.from({ length: 100 }, (_, more) => `${at * 100 + more}`);
    expect(refused((at) => ({ ...item, categoryIds: ids(at) }))).toEqual([500, tooHeavy]);
    expect(refused((at) => ({ ...item, categoryIds: ids(at % 500) }))).toEqual([2_000, undefined]);
    const image = 'x'.repeat(100_000);
    expect(refused(() => ({ ...item, image }))).toEqual([83, tooHeavy]);

    const maker = createIndexFileMaker(CATEGORIES, () => 1_000);
    for (const [kind, one] of titles(1_000)) maker.add(kind, one);
    const written = maker.write(partFileOf(folder, INDEX_ID), 1);
    expect(await written.catch(errorOf)).toEqual(tooHeavy);
    expect(readdirSync(folder)).toEqual([`${INDEX_ID}.rows`]);
  });
});

describe('the numbers of a file', () => {
  const NUMBERS = Uint32Array.of(1, 0x01020304, 0xffffffff, 0);
  const BYTES = [1, 0, 0, 0, 4, 3, 2, 1, 255, 255, 255, 255, 0, 0, 0, 0];

  it('are written the smallest byte first, on any machine', () => {
    expect([...bytesOf(NUMBERS)]).toEqual(BYTES);
    expect([...bytesOf(Uint16Array.of(1, 0x0102, 0xffff))]).toEqual([1, 0, 2, 1, 255, 255]);
    expect([...bytesOf(Uint8Array.of(1, 255))]).toEqual([1, 255]);
    // A part of a longer list: only its own numbers.
    expect([...bytesOf(NUMBERS.subarray(1, 2))]).toEqual([4, 3, 2, 1]);
    expect([...bytesOf(new Uint32Array(0))]).toEqual([]);
  });

  it('are read from wherever a buffer starts, and keep none of its memory', () => {
    for (const offset of [0, 1, 2, 3, 4, 7]) {
      const memory = Buffer.alloc(offset + BYTES.length + 5, 0xaa);
      memory.set(BYTES, offset);
      const bytes = memory.subarray(offset, offset + BYTES.length);
      const numbers = numbersOf(bytes);
      expect(numbers, `from byte ${offset}`).toEqual(NUMBERS);
      expect(numbers.buffer.byteLength).toBe(BYTES.length);
    }
    expect(numbersOf(Buffer.alloc(0))).toHaveLength(0);
  });
});
