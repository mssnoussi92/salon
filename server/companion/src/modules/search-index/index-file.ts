// The index file, format 1 (CMP-03a; DESIGN.md §5): the build's worker writes one, the main thread
// opens it. After the header's line it is gzip members, one after another, their sizes in the header:
//   matcher  the matcher's words, places and ranges, as JSON; then its lists of numbers, in the order
//            of `membersOf`: `bareAt` a byte each, the others four, the smallest first;
//   items    the titles in the order they were added, ITEMS_PER_BLOCK to a member, a line of JSON each.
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
  type SearchEngine,
  type SearchRow,
} from '@salon/core/search';
import {
  FILE_FORMAT,
  itemOf,
  ITEMS_PER_BLOCK,
  rowOf,
  type FileHeader,
  type ItemRow,
} from './rows.ts';
import type { IndexFile } from './types.ts';
import { bytesToPack, tooHeavy } from './weigh.ts';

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

/** Where a build writes it first. */
export const partFileOf = (folder: string, indexId: IndexId): string =>
  join(folder, `${indexId}.part`);

/**
 * The part becomes the index's file in one move. Whoever opens the index gets the file before or
 * this one, and both are whole; one already open stays readable.
 */
export const keepPart = (folder: string, indexId: IndexId): Promise<void> =>
  rename(partFileOf(folder, indexId), indexFileOf(folder, indexId));

/** Four bytes each, the smallest first, on any machine. */
export function bytesOf(numbers: Uint32Array): Buffer {
  const bytes = Buffer.allocUnsafe(numbers.length * 4);
  numbers.forEach((number, at) => bytes.writeUInt32LE(number, at * 4));
  return bytes;
}

/**
 * The numbers {@link bytesOf} wrote. Never a view on the bytes themselves: a Buffer may start
 * anywhere in its memory, and a Uint32Array only at a multiple of 4.
 */
export function numbersOf(bytes: Uint8Array): Uint32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numbers = new Uint32Array(bytes.byteLength / 4);
  for (let at = 0; at < numbers.length; at += 1) numbers[at] = view.getUint32(at * 4, true);
  return numbers;
}

function check(isTrue: boolean, what: string): asserts isTrue {
  if (!isTrue) throw new RangeError(`index file: ${what}`);
}

function zipped(bytes: Uint8Array): Buffer {
  check(bytes.byteLength <= MAX_BYTES.member, 'a part is too large');
  return gzipSync(bytes);
}

/** The matcher's rows as members. `packedOf` reads them back in the same order. */
function membersOf(packed: PackedRows): Buffer[] {
  const { words, places, ranges, bareAt } = packed;
  const { titleEnds, rowEnds, placeOf, positions, cells } = packed;
  return [
    zipped(Buffer.from(JSON.stringify({ words, places, ranges }))),
    zipped(bareAt),
    ...[titleEnds, rowEnds, placeOf, positions, cells].map((list) => zipped(bytesOf(list))),
  ];
}
const MATCHER_MEMBERS = 7;

const sum = (sizes: readonly number[]): number => sizes.reduce((all, size) => all + size, 0);
const lengthOf = (bytes: Uint8Array): number => bytes.byteLength;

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
   * titles are too much for the memory.
   */
  add(kind: CatalogueKind, item: ItemSummary): void;
  /**
   * Writes the whole file, new, readable by the companion's user alone, and on the disk when this
   * resolves. Rejects when the disk refuses, and when a limit is passed: a file that could not be
   * opened again is no index, nor is one that there is no memory to make. The part it leaves is the
   * caller's to remove.
   */
  write(partFile: string, builtAt: number, categories: readonly Category[]): Promise<IndexFile>;
}

/** `room`: how much memory there is, in bytes, when it is asked. */
export function createIndexFileMaker(room: () => number = () => Infinity): IndexFileMaker {
  const counts: Record<CatalogueKind, number> = { live: 0, movie: 0, series: 0 };
  const titlesIn = new Map<string, number>();
  const categoryKey = (kind: CatalogueKind, id: string): string => `${kind}:${id}`;
  const rows: SearchRow[] = [];
  const blocks: Buffer[] = [];
  let lines: string[] = [];
  let letters = 0;
  const closeBlock = (): void => {
    blocks.push(zipped(Buffer.from(lines.join(''))));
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
      const line = `${JSON.stringify(rowOf(kind, item))}\n`;
      lines.push(line);
      letters += line.length;
      if (titlesIn.size > MOST.categories || letters > MOST.blockLetters) {
        throw tooHeavy('load-category');
      }
      if (lines.length === ITEMS_PER_BLOCK) closeBlock();
    },

    async write(partFile, builtAt, categories) {
      checkCategories(categories);
      if (lines.length > 0) closeBlock();
      if (bytesToPack(rows) > room()) throw tooHeavy('load-category');
      const matcher = membersOf(packRows(rows));
      const header: FileHeader = {
        format: FILE_FORMAT,
        builtAt,
        counts: { ...counts },
        categories: categories.map((category) => ({
          ...category,
          items: titlesIn.get(categoryKey(category.kind, category.id)) ?? 0,
        })),
        matcher: matcher.map(lengthOf),
        items: blocks.map(lengthOf),
      };
      const line = Buffer.from(`${JSON.stringify(header)}\n`);
      const parts = [line, ...matcher, ...blocks];
      check(line.byteLength <= MAX_BYTES.header, 'the header is too large');
      check(sum(parts.map(lengthOf)) <= MAX_BYTES.file, 'the file is too large');
      // `wx` makes a new file: one left behind would keep its own mode.
      await rm(partFile, { force: true });
      await writeFile(partFile, parts, { flag: 'wx', mode: 0o600, flush: true });
      return { builtAt, counts: header.counts };
    },
  };
}

/**
 * Why a file gives no index. `unreadable` is the disk's word, the file itself may be good; the other
 * two never get better, and the file can go.
 */
export type FileProblem = 'unreadable' | 'other-format' | 'broken';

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

function fromFile<T>(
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
async function bytesAt(file: FileHandle, from: number, length: number): Promise<Buffer> {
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

function parseHeader(line: Buffer): FileHeader {
  // Its fields are checked below: nothing else about a line of the disk is sure.
  const header = JSON.parse(line.toString('utf8')) as FileHeader;
  if (header.format !== FILE_FORMAT) throw new OtherFormat();
  const { builtAt, counts, categories, matcher, items } = header;
  const { live, movie, series } = counts;
  check(
    [builtAt, live, movie, series, ...matcher, ...items].every(isSize) &&
      Array.isArray(categories) &&
      matcher.length === MATCHER_MEMBERS &&
      items.length === Math.ceil((live + movie + series) / ITEMS_PER_BLOCK),
    'the header does not add up',
  );
  return header;
}

/** The header, and where it ends, of a file that is as long as it says. */
async function headerIn(file: FileHandle): Promise<{ header: FileHeader; end: number }> {
  const { size } = await file.stat();
  const line = await firstLineOf(file, size);
  const header = parseHeader(line);
  const end = line.byteLength + 1;
  check(
    size <= MAX_BYTES.file && size === end + sum(header.matcher) + sum(header.items),
    'the sizes do not add up',
  );
  return { header, end };
}

/** Reads what stands from `from` on: members of these sizes, still compressed. */
async function membersAt(
  file: FileHandle,
  from: number,
  sizes: readonly number[],
): Promise<Buffer[]> {
  const bytes = await bytesAt(file, from, sum(sizes));
  let end = 0;
  return sizes.map((size) => bytes.subarray(end, (end += size)));
}

/** Node unzips four things at a time: more would only take memory. */
const BLOCKS_AT_ONCE = 4;
const gunzipped = promisify(gunzip);

/** Unzips a member, and stops at `atMost` bytes, whatever it holds. */
function unzipped(member: Buffer | undefined, atMost: number = MAX_BYTES.member): Promise<Buffer> {
  check(member !== undefined, 'no such part');
  const maxOutputLength = Math.max(1, Math.min(atMost, MAX_BYTES.member));
  return gunzipped(member, { maxOutputLength });
}

async function packedOf(members: readonly Buffer[], titles: number): Promise<PackedRows> {
  const bytesIn = async (at: number, length: number): Promise<Buffer> => {
    const bytes = await unzipped(members[at], length);
    check(bytes.byteLength === length, 'a list has another length');
    return bytes;
  };
  const listIn = async (at: number, length: number): Promise<Uint32Array> =>
    numbersOf(await bytesIn(at, length * 4));

  const text = (await unzipped(members[0])).toString('utf8');
  const { words, places, ranges } = JSON.parse(text) as Pick<
    PackedRows,
    'words' | 'places' | 'ranges'
  >;
  const bareAt = new Uint8Array(await bytesIn(1, words.length));
  const titleEnds = await listIn(2, titles);
  const rowEnds = await listIn(3, titles);
  const placeOf = await listIn(4, titles);
  const positions = await listIn(5, titles);
  const cells = await listIn(6, rowEnds[titles - 1] ?? 0);
  return { words, places, ranges, bareAt, titleEnds, rowEnds, placeOf, positions, cells };
}

/** The items at these positions, in this order. Opens each block they are in once, and no other. */
async function itemsIn(
  blocks: readonly Buffer[],
  positions: readonly number[],
): Promise<ItemSummary[]> {
  const askedOf = new Map<number, number[]>();
  positions.forEach((position, at) => {
    const block = Math.floor(position / ITEMS_PER_BLOCK);
    const asked = askedOf.get(block);
    if (asked === undefined) askedOf.set(block, [at]);
    else asked.push(at);
  });
  const items: ItemSummary[] = [];
  // Each of the readers takes the next block that none has taken.
  const left = askedOf.entries();
  const readBlocks = async (): Promise<void> => {
    for (const [block, asked] of left) {
      const lines = (await unzipped(blocks[block])).toString('utf8').split('\n');
      for (const at of asked) {
        const line = lines[(positions[at] as number) % ITEMS_PER_BLOCK] as string;
        items[at] = itemOf(JSON.parse(line) as ItemRow);
      }
    }
  };
  await Promise.all(Array.from({ length: BLOCKS_AT_ONCE }, readBlocks));
  return items;
}

/** An index in memory: what a search reads, and the items still compressed. */
export interface OpenIndex {
  readonly header: FileHeader;
  /** The `at` of its matches are positions for `itemsAt`. */
  readonly search: SearchEngine;
  readonly itemsAt: (
    positions: readonly number[],
  ) => Promise<Result<readonly ItemSummary[], FileProblem>>;
}

/** Reads the first line alone, and compares it with the size of the file. */
export function readIndexHeader(path: string): Promise<Result<FileHeader, FileProblem>> {
  return fromFile(path, async (file) => (await headerIn(file)).header);
}

export function openIndexFile(path: string): Promise<Result<OpenIndex, FileProblem>> {
  return fromFile(path, async (file) => {
    const { header, end } = await headerIn(file);
    const { live, movie, series } = header.counts;
    const matcher = await membersAt(file, end, header.matcher);
    const search = searchEngineOf(await packedOf(matcher, live + movie + series));
    const blocks = await membersAt(file, end + sum(header.matcher), header.items);
    return { header, search, itemsAt: (positions) => tried(() => itemsIn(blocks, positions)) };
  });
}
