// The index file, format 2 (CMP-03a, US-64; DESIGN.md §5): the build's worker writes one, the main
// thread opens it. After the header's line it is gzip members, one after another, their sizes in the
// header:
//   matcher  the matcher's words, places and ranges, as JSON; then its lists of numbers, in the order
//            of `membersOf`: `bareAt` a byte each, the others four, the smallest first;
//   facts    a list of numbers for each name, in the order of the matcher's rows: a byte a title, the
//            genres two (facts.ts). A file of format 1 has none, and is read all the same. Others are
//            the film database's (fill-file.ts): an open index keeps two of them, the rail's;
//   items    the titles in the order they were added, ITEMS_PER_BLOCK to a member, a line of JSON each.
//            They stay on the disk: what needs a title reads its block there.
//
// The file on the disk may be cut, damaged or another version's. Opening one never throws: it gives
// the index, or a FileProblem. And it takes a bounded amount of memory, whatever the file says: its
// size is compared with the header's before it is read, and no member unzips to more than its limit.
import { open, rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzipSync } from 'node:zlib';
import type { CatalogueKind, Category, IndexId, ItemSummary, Result } from '@salon/core/domain';
import {
  packRows,
  searchEngineOf,
  searchRowOf,
  type PackedRows,
  type SearchableRows,
  type SearchEngine,
  type SearchRow,
  type WordList,
  wordListOf,
} from '@salon/core/search';
import {
  FACT_LISTS,
  factOf,
  filledFrom,
  packFacts,
  type AddedTitle,
  type TitleFact,
  type TitleFacts,
} from './facts.ts';
import { langTagsAmong, langTagsIn, type LangTagsOf } from './lang-tags.ts';
import { listFactsAmong } from './list-facts.ts';
import {
  FILE_FORMAT,
  FORMAT_WITHOUT_FACTS,
  itemOf,
  ITEMS_PER_BLOCK,
  NUMBERS,
  ORIGINS,
  rowOf,
  RULES,
  SCORES,
  type FileHeader,
  type FILMS,
  type IDS,
  type ItemRow,
} from './rows.ts';
import { railByNames, type RailFacts } from './title-origins.ts';
import type { FileProblem, IndexFile, ReadProblem } from './types.ts';
import { bytesToPack, tooHeavy } from './weigh.ts';
import type { Unbroken } from './worker-end.ts';

const MB = 1024 * 1024;
/**
 * Far above what an index needs: 85,807 titles with 95,000 different words make a file of 5 MB, a
 * header of 44 KB and members of 2 MB at most, unzipped. The writer keeps to them too, so what it
 * writes can be read.
 */
export const MAX_BYTES = { header: 4 * MB, file: 64 * MB, member: 32 * MB } as const;

/** Far above any account too: what the build's memory has to hold in one piece, and could not. */
const MOST = { categories: 50_000, blockLetters: 8 * MB } as const;

/** What a first read takes: the whole header, for most accounts. */
const FIRST_READ_BYTES = 64 * 1024;
const NEWLINE = 0x0a;

/** The finished file of an index, in the folder of them all. */
export const indexFileOf = (folder: string, indexId: IndexId): string =>
  join(folder, `${indexId}.rows`);

/** Where fill-file.ts writes it again, with the film database's facts. Never a build's own part. */
export const fillFileOf = (folder: string, indexId: IndexId): string =>
  join(folder, `${indexId}.fill`);

/** Where a build writes it first. */
export const partFileOf = (folder: string, indexId: IndexId): string =>
  join(folder, `${indexId}.part`);

/**
 * The part becomes the index's file in one move. Whoever opens the index gets the file before or
 * this one, and both are whole; one already open says at its next title that it was replaced.
 */
export const keepPart = (folder: string, indexId: IndexId): Promise<void> =>
  rename(partFileOf(folder, indexId), indexFileOf(folder, indexId));

/** Each number in the bytes of its list, one, two or four, the smallest first, on any machine. */
export function bytesOf(numbers: Uint8Array | Uint16Array | Uint32Array): Buffer {
  const { length, BYTES_PER_ELEMENT: size } = numbers;
  const bytes = Buffer.allocUnsafe(length * size);
  numbers.forEach((number, at) => bytes.writeUIntLE(number, at * size, size));
  return bytes;
}

/**
 * The numbers of four bytes that {@link bytesOf} wrote. Never a view on the bytes themselves: a
 * Buffer may start anywhere in its memory, and a Uint32Array only at a multiple of 4.
 */
export function numbersOf(bytes: Uint8Array): Uint32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numbers = new Uint32Array(bytes.byteLength / 4);
  for (let at = 0; at < numbers.length; at += 1) numbers[at] = view.getUint32(at * 4, true);
  return numbers;
}

export function check(isTrue: boolean, what: string): asserts isTrue {
  if (!isTrue) throw new RangeError(`index file: ${what}`);
}

export function zipped(bytes: Uint8Array): Buffer {
  check(bytes.byteLength <= MAX_BYTES.member, 'a part is too large');
  return gzipSync(bytes);
}

/** The matcher's rows as members. `packedOf` reads them back in the same order. */
function membersOf(packed: PackedRows, zip: typeof zipped): Buffer[] {
  const { words, places, ranges, bareAt } = packed;
  const { titleEnds, rowEnds, placeOf, positions, cells } = packed;
  return [
    zip(Buffer.from(JSON.stringify({ words, places, ranges }))),
    zip(bareAt),
    ...[titleEnds, rowEnds, placeOf, positions, cells].map((list) => zip(bytesOf(list))),
  ];
}
const MATCHER_MEMBERS = 7;
/** Which of them is `positions`: each row's title, by its place in the file. */
export const POSITIONS_AT = 5;
/**
 * Where the places start in the first member, after the words. No word can hold this: a quote inside
 * one is written `\"`.
 */
const PLACES = '"places":';

export const sum = (sizes: readonly number[]): number => sizes.reduce((all, size) => all + size, 0);
const lengthOf = ({ byteLength }: ArrayBufferView): number => byteLength;

/**
 * Throws when these categories take more than a header may have. The header is made in one call of the
 * engine, which can end the whole process (DESIGN.md §6): so they are counted before it, one by one.
 */
export function checkCategories(categories: readonly Category[]): void {
  let bytes = 0;
  for (const category of categories) {
    bytes += Buffer.byteLength(JSON.stringify(category));
    if (bytes > MAX_BYTES.header) throw tooHeavy('load-categories');
  }
}

/** Takes a build's titles one by one, and keeps no item: 500 of them become a compressed block. */
export interface IndexFileMaker {
  /**
   * The login and the account's host are taken out before (build.ts; `withoutHost`). Throws when the
   * titles are too much for the memory. Gives the numbers that the file will have of the title, beside
   * those that the title gives alone.
   */
  add(kind: CatalogueKind, item: ItemSummary): AddedTitle;
  /**
   * Writes the whole file, new, readable by the companion's user alone, and on the disk when this
   * resolves. Rejects when the disk refuses, and when a limit is passed: a file that could not be
   * opened again is no index, nor is one that there is no memory to make. The part it leaves is the
   * caller's to remove.
   */
  write(partFile: string, builtAt: number): Promise<IndexFile>;
}

/**
 * `categories`: of the titles to come, with their names and their language tags. `room`: how much
 * memory there is, in bytes, when it is asked. `unbroken`: in the build's worker, for each member
 * (worker-end.ts).
 */
export function createIndexFileMaker(
  categories: readonly Category[],
  room: () => number = () => Infinity,
  unbroken: Unbroken = (make) => make(),
): IndexFileMaker {
  const zip = (bytes: Uint8Array): Buffer => unbroken(() => zipped(bytes));
  const counts: Record<CatalogueKind, number> = { live: 0, movie: 0, series: 0 };
  const titlesIn = new Map<string, number>();
  const categoryKey = (kind: CatalogueKind, id: string): string => `${kind}:${id}`;
  const langTagsOf = langTagsAmong(categories);
  const listFactsOf = listFactsAmong(categories);
  const rows: SearchRow[] = [];
  const facts: TitleFact[] = [];
  /** Theirs in TMDB, as the provider gives them; 0: none. */
  const numbers: number[] = [];
  const blocks: Buffer[] = [];
  let lines: string[] = [];
  let letters = 0;
  const closeBlock = (): void => {
    blocks.push(zip(Buffer.from(lines.join(''))));
    lines = [];
    letters = 0;
  };

  return {
    add(kind, item) {
      counts[kind] += 1;
      for (const id of item.categoryIds) {
        const key = categoryKey(kind, id);
        titlesIn.set(key, (titlesIn.get(key) ?? 0) + 1);
      }
      rows.push(searchRowOf(kind, item));
      const own = factOf(item, langTagsOf(kind, item));
      const kept = filledFrom(own, listFactsOf(kind, item));
      facts.push(kept);
      numbers.push(item.tmdbId ?? 0);
      const line = `${JSON.stringify(rowOf(kind, item))}\n`;
      lines.push(line);
      letters += line.length;
      if (titlesIn.size > MOST.categories || letters > MOST.blockLetters) {
        throw tooHeavy('load-category');
      }
      if (lines.length === ITEMS_PER_BLOCK) closeBlock();
      return { own, kept };
    },

    async write(partFile, builtAt) {
      checkCategories(categories);
      if (lines.length > 0) closeBlock();
      if (bytesToPack(rows) > room()) throw tooHeavy('load-category');
      const packed = packRows(rows);
      const matcher = membersOf(packed, zip);
      const lists = packFacts(facts, packed.positions);
      const inRows = packed.positions.map((at) => numbers[at] as number);
      const factMembers = [
        ...FACT_LISTS.map((list) => [list, zip(bytesOf(lists[list]))] as const),
        [NUMBERS, zip(bytesOf(inRows))] as const,
      ];
      const header: FileHeader = {
        format: FILE_FORMAT,
        builtAt,
        rules: RULES,
        counts: { ...counts },
        categories: categories.map((category) => ({
          ...category,
          items: titlesIn.get(categoryKey(category.kind, category.id)) ?? 0,
        })),
        matcher: matcher.map(lengthOf),
        facts: Object.fromEntries(factMembers.map(([list, member]) => [list, lengthOf(member)])),
        items: blocks.map(lengthOf),
      };
      const line = Buffer.from(`${JSON.stringify(header)}\n`);
      const parts = [line, ...matcher, ...factMembers.map(([, member]) => member), ...blocks];
      check(line.byteLength <= MAX_BYTES.header, 'the header is too large');
      check(sum(parts.map(lengthOf)) <= MAX_BYTES.file, 'the file is too large');
      // `wx` makes a new file: one left behind would keep its own mode.
      await rm(partFile, { force: true });
      await writeFile(partFile, parts, { flag: 'wx', mode: 0o600, flush: true });
      return { builtAt, rules: header.rules, counts: header.counts };
    },
  };
}

class OtherFormat extends Error {}

/** The one place where a failure becomes an answer: nothing of this file's reading throws past it. */
async function tried<T>(read: () => Promise<T>): Promise<Result<T, FileProblem>> {
  try {
    return { ok: true, value: await read() };
  } catch (error) {
    if (error instanceof OtherFormat) return { ok: false, error: 'other-format' };
    // Node's file errors name their system call. The others say that this is no gzip, no JSON, or
    // that the sizes don't add up.
    const isDisk = error instanceof Error && 'syscall' in error;
    return { ok: false, error: isDisk ? 'unreadable' : 'broken' };
  }
}

export function fromFile<T>(
  path: string,
  read: (file: FileHandle) => Promise<T>,
): Promise<Result<T, FileProblem>> {
  return tried(async () => {
    const file = await open(path, 'r');
    try {
      return await read(file);
    } finally {
      await file.close();
    }
  });
}

/** Exactly these bytes of the file. */
export async function bytesAt(
  file: FileHandle,
  from: number,
  length: number,
): Promise<Buffer<ArrayBuffer>> {
  const bytes = Buffer.allocUnsafeSlow(length);
  let read = 0;
  while (read < length) {
    const { bytesRead } = await file.read(bytes, read, length - read, from + read);
    check(bytesRead > 0, 'it ends too early');
    read += bytesRead;
  }
  return bytes;
}

async function firstLineOf(file: FileHandle, size: number): Promise<Buffer> {
  const most = Math.min(size, MAX_BYTES.header);
  let length = Math.min(FIRST_READ_BYTES, most);
  for (;;) {
    const bytes = await bytesAt(file, 0, length);
    const end = bytes.indexOf(NEWLINE);
    if (end >= 0) return bytes.subarray(0, end);
    check(length < most, 'no header');
    length = Math.min(length * 4, most);
  }
}

const isSize = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;

/** Of the lists of facts, the ones we don't know included, in the file's order; none in format 1. */
export const factSizesOf = ({ facts = {} }: Pick<FileHeader, 'facts'>): number[] =>
  Object.values(facts);

function parseHeader(line: Buffer): FileHeader {
  // Its fields are checked below: nothing else about a line of the disk is sure.
  const header = JSON.parse(line.toString('utf8')) as FileHeader;
  const { format, builtAt, filledAt = 0, counts, categories, matcher, facts = {}, items } = header;
  const hasFacts = format !== FORMAT_WITHOUT_FACTS;
  if (hasFacts && format !== FILE_FORMAT) throw new OtherFormat();
  const { live, movie, series } = counts;
  check(
    [builtAt, filledAt, live, movie, series].every(isSize) &&
      [...matcher, ...factSizesOf(header), ...items].every(isSize) &&
      (!hasFacts || FACT_LISTS.every((list) => Object.hasOwn(facts, list))) &&
      Array.isArray(categories) &&
      matcher.length === MATCHER_MEMBERS &&
      items.length === Math.ceil((live + movie + series) / ITEMS_PER_BLOCK),
    'the header does not add up',
  );
  return header;
}

/** The header, and where it ends, of a file that is as long as it says. */
export async function headerIn(file: FileHandle): Promise<{ header: FileHeader; end: number }> {
  const { size } = await file.stat();
  const line = await firstLineOf(file, size);
  const header = parseHeader(line);
  const end = line.byteLength + 1;
  const members = [...header.matcher, ...factSizesOf(header), ...header.items];
  check(size <= MAX_BYTES.file && size === end + sum(members), 'the sizes do not add up');
  return { header, end };
}

/**
 * What parsed JSON takes in memory, against its own size. Measured on the words of both catalogues of
 * the benchmark: a word of 8 letters is 11 bytes in the file, and 32 as a string in a list.
 */
const PARSED_SIZE = 3;

/** Reads what stands from `from` on: members of these sizes, still compressed. */
async function membersAt(
  file: FileHandle,
  from: number,
  sizes: readonly number[],
): Promise<Buffer<ArrayBuffer>[]> {
  const bytes = await bytesAt(file, from, sum(sizes));
  let end = 0;
  return sizes.map((size) => bytes.subarray(end, (end += size)));
}

/** Node unzips four things at a time: more would only take memory. */
const BLOCKS_AT_ONCE = 4;
const gunzipped = promisify(gunzip);

/** Room for most blocks in one piece: from Node's pieces of 16 KB each would be copied together. */
const CHUNK_BYTES = 256 * 1024;

/** Unzips a member, and stops at `atMost` bytes, whatever it holds. */
function unzipped(
  member: Buffer | undefined,
  atMost: number = MAX_BYTES.member,
): Promise<Buffer<ArrayBuffer>> {
  check(member !== undefined, 'no such part');
  const maxOutputLength = Math.max(1, Math.min(atMost, MAX_BYTES.member));
  return gunzipped(member, { maxOutputLength, chunkSize: CHUNK_BYTES });
}

/** Its own memory, never a part of what Node shares among small buffers. Nobody may read it after. */
function giveBack({ buffer }: Buffer<ArrayBuffer>): void {
  if (buffer.byteLength >= CHUNK_BYTES) buffer.transfer(0);
}

/**
 * Reads an unzipped member, then gives its memory back at once: a search opens up to 90 blocks of
 * 200 KB, and Node would let 60 MB of them gather before it collects any. What `read` gives must not
 * be a view of the bytes.
 */
async function readFrom<T>(
  unzipping: Promise<Buffer<ArrayBuffer>>,
  read: (bytes: Buffer) => T,
): Promise<T> {
  const bytes = await unzipping;
  try {
    return read(bytes);
  } finally {
    giveBack(bytes);
  }
}

/** A list of one byte each, never a view on the member: its memory is given back. */
const copyOf = (bytes: Buffer): Uint8Array => new Uint8Array(bytes);
/** The same of two bytes each. A plain loop: `Uint16Array.from` with a function takes ten times as long. */
function pairsOf(bytes: Buffer): Uint16Array {
  const pairs = new Uint16Array(bytes.byteLength / 2);
  for (let at = 0; at < pairs.length; at += 1) pairs[at] = bytes.readUInt16LE(at * 2);
  return pairs;
}

/** What `read` makes of a list that must have this length in bytes. */
const listOf = <T>(
  member: Buffer | undefined,
  length: number,
  read: (bytes: Buffer) => T,
): Promise<T> =>
  readFrom(unzipped(member, length), (bytes) => {
    check(bytes.byteLength === length, 'a list has another length');
    return read(bytes);
  });

/** What a page of titles and the rail read of the matcher's rows. */
export type TitleRows = Pick<PackedRows, 'places' | 'placeOf' | 'positions' | 'ranges'>;
/** What a search reads beside them. */
type WordRows = Omit<SearchableRows, keyof TitleRows>;

/** A part of the matcher's rows, and what it takes in memory. */
interface Weighed<T> {
  readonly rows: T;
  readonly bytes: number;
}

const listIn = (member: Buffer | undefined, length: number): Promise<Uint32Array> =>
  listOf(member, length * 4, numbersOf);

/**
 * From the matcher's members. The words, most of the first one, don't become text. Here and below, what
 * can be unzipped side by side is: an opening is most of the first search after a pause.
 */
async function titleRowsOf(
  members: readonly Buffer[],
  titles: number,
): Promise<Weighed<TitleRows>> {
  let jsonBytes = 0;
  const [{ places, ranges }, placeOf, positions] = await Promise.all([
    readFrom(unzipped(members[0]), (json) => {
      const from = json.indexOf(PLACES);
      check(from >= 0, 'no places');
      jsonBytes = json.byteLength - from;
      return JSON.parse(`{${json.toString('utf8', from)}`) as Pick<TitleRows, 'places' | 'ranges'>;
    }),
    listIn(members[4], titles),
    listIn(members[POSITIONS_AT], titles),
  ]);
  check(
    positions.every((at) => at < titles),
    'a row has no title',
  );
  const bytes = jsonBytes * PARSED_SIZE + placeOf.byteLength + positions.byteLength;
  return { rows: { places, placeOf, positions, ranges }, bytes };
}

const WORDS = '{"words":[';
const [QUOTE, COMMA] = [0x22, 0x2c];

function parsedWordsIn(text: string): WordList {
  const { words } = JSON.parse(text) as { readonly words: readonly unknown[] };
  check(
    words.every((word) => typeof word === 'string'),
    'a word is no text',
  );
  return wordListOf(words);
}

/**
 * The words of the file's text, `{"words":["lantern","bay"]}`, without making a string of each: that takes
 * three times as long as this. A word is letters and digits, which JSON writes as they are. One thing else
 * can be in it, half of an emoji, from a provider that cuts its names: JSON writes that with a backslash.
 */
function wordsIn(text: string): WordList {
  check(text.startsWith(WORDS), 'no words');
  if (text.includes('\\')) return parsedWordsIn(text);
  // More than enough of both: a word has two quotes and a comma.
  const letters = new Uint16Array(text.length);
  const ends = new Uint32Array(Math.ceil(text.length / 3));
  let [at, next, count] = [WORDS.length, 0, 0];
  while (text.charCodeAt(at) === QUOTE) {
    for (at += 1; at < text.length && text.charCodeAt(at) !== QUOTE; at += 1) {
      letters[next++] = text.charCodeAt(at);
    }
    ends[count++] = next;
    at += 1;
    if (text.charCodeAt(at) !== COMMA) break;
    at += 1;
  }
  const isList = text.charCodeAt(at - 1) !== COMMA && text.slice(at) === ']}';
  check(isList, 'the words are no list');
  return { letters: letters.slice(0, next), ends: ends.slice(0, count) };
}

/** The same of what stands before the places, and of the other lists. */
async function wordRowsOf(members: readonly Buffer[], titles: number): Promise<Weighed<WordRows>> {
  const [words, titleEnds, rowEnds] = await Promise.all([
    // Without the comma between the two.
    readFrom(unzipped(members[0]), (json) =>
      wordsIn(`${json.toString('utf8', 0, json.indexOf(PLACES) - 1)}}`),
    ),
    listIn(members[2], titles),
    listIn(members[3], titles),
  ]);
  const [bareAt, cells] = await Promise.all([
    listOf(members[1], words.ends.length, copyOf),
    listIn(members[6], rowEnds[titles - 1] ?? 0),
  ]);
  const lists = { bareAt, titleEnds, rowEnds, cells };
  const bytes = sum([words.letters, words.ends, ...Object.values(lists)].map(lengthOf));
  return { rows: { words, ...lists }, bytes };
}

/** The facts, from the members under their names; undefined for a file of format 1. */
async function factsOf(
  { format, facts = {} }: FileHeader,
  members: readonly Buffer[],
  titles: number,
): Promise<TitleFacts | undefined> {
  if (format === FORMAT_WITHOUT_FACTS) return undefined;
  const names = Object.keys(facts);
  const memberOf = (list: keyof TitleFacts): Buffer | undefined => members[names.indexOf(list)];
  const [ratings, years, languages, genres] = await Promise.all([
    listOf(memberOf('ratings'), titles, copyOf),
    listOf(memberOf('years'), titles, copyOf),
    listOf(memberOf('languages'), titles, copyOf),
    listOf(memberOf('genres'), titles * 2, pairsOf),
  ]);
  return { ratings, years, languages, genres };
}

/** The two lists of the rail, from the members under their names; undefined when one isn't there. */
async function railOf(
  { facts = {} }: FileHeader,
  members: readonly Buffer[],
  titles: number,
): Promise<RailFacts | undefined> {
  const names = Object.keys(facts);
  if (![ORIGINS, SCORES].every((list) => names.includes(list))) return undefined;
  const listIn = (list: string): Promise<Uint16Array> =>
    listOf(members[names.indexOf(list)], titles * 2, pairsOf);
  const [origins, scores] = await Promise.all([listIn(ORIGINS), listIn(SCORES)]);
  return { isSorted: true, origins, scores };
}

/**
 * Reads single lines of an unzipped block. Only the ones asked for become text: a search opens up to
 * 90 blocks for its 150 titles, and all their lines as strings are 13 MB to clean up after it.
 */
function linesIn(bytes: Buffer): (line: number) => string {
  const starts = [0];
  return (line) => {
    for (let last = starts.length - 1; last <= line; last += 1) {
      const end = bytes.indexOf(NEWLINE, starts[last]);
      check(end >= 0, 'no such line');
      starts.push(end + 1);
    }
    return bytes.toString('utf8', starts[line], (starts[line + 1] as number) - 1);
  };
}

const blockOf = (position: number): number => Math.floor(position / ITEMS_PER_BLOCK);

/** Some of the titles' blocks, one after another, still compressed. */
interface Blocks {
  readonly first: number;
  readonly blocks: readonly Buffer<ArrayBuffer>[];
}

/**
 * Those that hold these positions, and the ones between: one read, which takes a millisecond for all the
 * blocks of an account, where a read for each of 90 takes many.
 */
async function blocksWith(
  positions: readonly number[],
  file: FileHandle,
  from: number,
  sizes: readonly number[],
): Promise<Blocks> {
  const asked = positions.map(blockOf);
  const [first, last] = [Math.min(...asked), Math.max(...asked)];
  const before = sum(sizes.slice(0, first));
  return { first, blocks: await membersAt(file, from + before, sizes.slice(first, last + 1)) };
}

/** The items at these positions, in this order. Opens each block they are in once, and no other. */
async function itemsIn(
  { first, blocks }: Blocks,
  positions: readonly number[],
): Promise<ItemSummary[]> {
  const askedOf = new Map<number, number[]>();
  positions.forEach((position, at) => {
    const block = blockOf(position);
    const asked = askedOf.get(block);
    if (asked === undefined) askedOf.set(block, [at]);
    else asked.push(at);
  });
  const items: ItemSummary[] = [];
  // Each of the readers takes the next block that none has taken.
  const left = askedOf.entries();
  const readBlocks = async (): Promise<void> => {
    for (const [block, asked] of left) {
      await readFrom(unzipped(blocks[block - first]), (bytes) => {
        const lineOf = linesIn(bytes);
        for (const at of asked) {
          const line = lineOf((positions[at] as number) % ITEMS_PER_BLOCK);
          items[at] = itemOf(JSON.parse(line) as ItemRow);
        }
      });
    }
  };
  await Promise.all(Array.from({ length: BLOCKS_AT_ONCE }, readBlocks));
  // All of them have been read: after a failure another reader may still be unzipping one.
  blocks.slice(0, 1).forEach(giveBack);
  return items;
}

/**
 * Where a category's titles stand in the file, the first first: that is the provider's order, while
 * the matcher's rows have the newest first.
 */
function positionsIn(
  { places, placeOf, positions, ranges }: TitleRows,
  kind: CatalogueKind,
  categoryId: string,
): Uint32Array {
  const isIn = places.map((place) => place.categoryIds.includes(categoryId));
  const [from, to] = ranges[kind];
  return positions
    .subarray(from, to)
    .filter((_, row) => isIn[placeOf[from + row] as number])
    .sort();
}

/**
 * An index in memory for its pages of titles and its rail (CMP-08): without a search's words, which are
 * most of it, and most of the work of opening it.
 */
export interface TitlesIndex {
  readonly header: FileHeader;
  /** Of the matcher's rows, what a smart category reads with the facts (US-64). */
  readonly rows: TitleRows;
  /**
   * What a smart category asks, in the order of `rows` (US-64). undefined: a file of format 1, which
   * has none until its account's next build.
   */
  readonly facts: TitleFacts | undefined;
  /**
   * What the rail of films and series asks (CMP-08). Of a file without the two lists, one that the film
   * database hasn't been through, it is made from the lists' names, the first time that it is asked.
   * undefined: as `facts`.
   */
  readonly rail: () => RailFacts | undefined;
  /**
   * One of the lists that stay on the disk, in the order of `rows` (UI-23; title-film.ts). undefined: no
   * stretch has written it into this file yet.
   */
  readonly numbersIn: (
    list: typeof FILMS | typeof IDS,
  ) => Promise<Result<Uint32Array | undefined, ReadProblem>>;
  /** The positions of a category's titles, in the provider's order (CMP-05). */
  readonly positionsIn: (kind: CatalogueKind, categoryId: string) => Uint32Array;
  /**
   * From the disk. `replaced`: another writing of the file stands there by now, and what is in memory
   * isn't of that one.
   *
   * Rejects for a position that no title has. Those of `search`, `rows` and `positionsIn` were
   * compared with the counts when the file was opened, so this one is the caller's own mistake: it
   * fails that request, and not a file that is good, which `broken` would remove.
   */
  readonly itemsAt: (
    positions: readonly number[],
  ) => Promise<Result<readonly ItemSummary[], ReadProblem>>;
  /** The language tags of one of its titles, as its card shows them. */
  readonly langTagsOf: LangTagsOf;
  /** The same index for its searches too: the rest of the file is read. */
  readonly withWords: () => Promise<Result<OpenIndex, ReadProblem>>;
  /** What it takes in memory, more or less. */
  readonly bytes: number;
}

/** An index in memory for its searches too. */
export interface OpenIndex extends TitlesIndex {
  /** The `at` of its matches are positions for `itemsAt`. */
  readonly search: SearchEngine;
  /** The same index without what only a search reads; the two share the rest. */
  readonly titles: TitlesIndex;
}

/** Which writing of an index an answer is from: a build's, and the film database's over it (CMP-08). */
export const writingOf = ({
  builtAt,
  filledAt,
}: FileHeader): { readonly builtAt: number; readonly filledAt?: number } => ({
  builtAt,
  ...(filledAt !== undefined && { filledAt }),
});

/** Reads the first line alone, and compares it with the size of the file. */
export function readIndexHeader(path: string): Promise<Result<FileHeader, FileProblem>> {
  return fromFile(path, async (file) => (await headerIn(file)).header);
}

/** Which file this is, whatever its name is now. Not by its times: each use of an index changes them. */
async function identityOf(file: FileHandle): Promise<string> {
  const { dev, ino, size, birthtimeMs } = await file.stat();
  return [dev, ino, size, birthtimeMs].join();
}

/** For the pages of titles and the rail. */
export function openTitles(path: string): Promise<Result<TitlesIndex, FileProblem>> {
  return fromFile(path, async (file) => titlesIn(file, path));
}

/** For the searches too. `titles`: the same index, when it is open without its words. */
export async function openIndexFile(
  path: string,
  titles?: TitlesIndex,
): Promise<Result<OpenIndex, ReadProblem>> {
  const opened =
    titles === undefined ? await openTitles(path) : { ok: true as const, value: titles };
  return opened.ok ? opened.value.withWords() : opened;
}

/** What an open index has of the lists beside the matcher. What stands after the last of them isn't read. */
const KEPT_LISTS: readonly string[] = [...FACT_LISTS, ORIGINS, SCORES];

async function titlesIn(file: FileHandle, path: string): Promise<TitlesIndex> {
  const { header, end } = await headerIn(file);
  const identity = await identityOf(file);
  const { live, movie, series } = header.counts;
  const count = live + movie + series;
  const factSizes = factSizesOf(header);
  const names = Object.keys(header.facts ?? {});
  const kept = names.findLastIndex((name) => KEPT_LISTS.includes(name)) + 1;
  const members = await membersAt(file, end, [...header.matcher, ...factSizes.slice(0, kept)]);
  const factMembers = members.slice(MATCHER_MEMBERS);
  const [{ rows, bytes }, facts, sorted] = await Promise.all([
    titleRowsOf(members, count),
    factsOf(header, factMembers, count),
    railOf(header, factMembers, count),
  ]);
  members.slice(0, 1).forEach(giveBack);
  let rail = facts && sorted;
  // The rail's two lists as well, whether they are there or made later; and the tags (`langTagsIn`).
  const factBytes = facts ? sum(Object.values(facts).map(lengthOf)) + count * 5 : 0;

  /** More of the file, if it is still this one. */
  async function more<T>(read: (now: FileHandle) => Promise<T>): Promise<Result<T, ReadProblem>> {
    const found = await fromFile(path, async (now) =>
      (await identityOf(now)) === identity ? { value: await read(now) } : undefined,
    );
    if (!found.ok) return found;
    if (found.value === undefined) return { ok: false, error: 'replaced' };
    return { ok: true, value: found.value.value };
  }

  const titles: TitlesIndex = {
    header,
    rows,
    facts,
    rail: () => (rail ??= facts && railByNames(header.categories, rows, facts)),
    async numbersIn(list) {
      const place = names.indexOf(list);
      if (place < 0) return { ok: true, value: undefined };
      const from = end + sum(header.matcher) + sum(factSizes.slice(0, place));
      const size = factSizes[place] as number;
      return more(async (now) => listIn(await bytesAt(now, from, size), count));
    },
    positionsIn: (kind, categoryId) => positionsIn(rows, kind, categoryId),
    langTagsOf: langTagsIn(header, rows.positions, facts),
    async itemsAt(positions) {
      // Where it stands, not what it is: a wrong position can be `undefined`, as one read past the
      // end of a list is.
      const wrong = positions.findIndex((at) => !(isSize(at) && at < count));
      // Before the file, whose failure any other one is taken for.
      if (wrong >= 0) throw new RangeError(`itemsAt: no title at ${positions[wrong]}`);
      if (positions.length === 0) return { ok: true, value: [] };
      const from = end + sum(header.matcher) + sum(factSizes);
      const blocks = await more((now) => blocksWith(positions, now, from, header.items));
      return blocks.ok ? tried(() => itemsIn(blocks.value, positions)) : blocks;
    },
    async withWords() {
      const words = await more(async (now) => {
        const members = await membersAt(now, end, header.matcher);
        const made = await wordRowsOf(members, count);
        members.slice(0, 1).forEach(giveBack);
        return made;
      });
      if (!words.ok) return words;
      const search = searchEngineOf({ ...words.value.rows, ...rows });
      return {
        ok: true,
        value: { ...titles, search, titles, bytes: titles.bytes + words.value.bytes },
      };
    },
    bytes: end * PARSED_SIZE + bytes + factBytes,
  };
  return titles;
}
