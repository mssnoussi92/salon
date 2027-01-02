// What TMDB answered, kept on the disk (CMP-06, CMP-08; US-73 AC3, AC4; docs/briefs/CMP-08.md §3): one
// file an instance, `titles.bin`, numbers and codes only, 32 bytes a title. A stretch of a pass reads
// it, writes it and lets it go (stretch.ts); nothing of it is resident between two. When no stretch can
// save it, the main thread takes out what is too old, a small piece at a time (`dropOldAnswers`). The
// file:
//
//   8 bytes   `SALTMDB2`: the last one is the format
//   4         how many records
//   4         the CRC-32 of the records
//   32 each   0  a hash of the question (8)       16  votes (2)
//             8  the day, since 1970 (2)          18  the original language, two letters (2)
//             10 genres (2)                       20  two countries, two letters each (4)
//             12 1: found, 2: nothing sure,       24  TMDB's number (4)
//                3: found, of a year beside (1)
//             13 the year (1)                     28  IMDb's number (4)
//             14 the rating (2)                   look-up.ts says what each one counts
//
// Of a "nothing sure", 13 is why: 1, TMDB has none; 2, it has several; 0, the release before didn't say.
// Numbers of more than a byte have the smallest first; 0 is "not known". A record of 180 days is gone,
// when the file is read, when it is asked for and when it is written. A file that is cut, damaged or of
// another format is deleted and says nothing: a pass makes it again.
//
// **The file of the release before,** `answers.bin`, has 16 bytes a title: no language, no country and no
// number. It is read beside the other one, for what that one doesn't have yet, and never written but to
// take out what is too old, so that the release before finds it as it left it. It goes with its last
// record.
//
// The hash is of all that the answer depends on: a wrong number of the provider's must not give its
// "nothing", or its film, to another title. No title, account or provider is in the file.
import { createHash } from 'node:crypto';
import { open, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';
import type { Said, TmdbFacts } from './look-up.ts';
import { isOfYearBeside, isWiderNow, type TmdbQuestion } from './question.ts';

/** Both have the hash, the day, the genres and the state of a record at the same places. */
interface Format {
  readonly name: string;
  readonly magic: Buffer;
  readonly recordBytes: number;
}
/**
 * Raise the digit when a number says something else: another order of `GENRE_IDS`, another genre in
 * genres.ts, another layout (cache.test.ts holds them).
 */
const NOW: Format = { name: 'titles.bin', magic: Buffer.from('SALTMDB2'), recordBytes: 32 };
const BEFORE: Format = { name: 'answers.bin', magic: Buffer.from('SALTMDB1'), recordBytes: 16 };
/** In their folder. The first is the one that is written. */
export const CACHE_FILES = [NOW.name, BEFORE.name] as const;
const besideOf = (path: string): string => join(dirname(path), BEFORE.name);

const HEADER_BYTES = 16;
const HASH_BYTES = 8;
/** Two million titles: no file of ours. */
const MAX_BYTES = 64 * 1024 * 1024;

/** What `dropOldAnswers` has in memory at a time. */
const PIECE_RECORDS = 4096;

/** In the format before, the votes were a class: the last of these that they reach, by its place. */
const VOTE_STEPS = [0, 1, 10, 25, 50, 100, 250, 500, 1_000, 5_000];

const DAY_MS = 24 * 60 * 60_000;
/** TMDB's terms: nothing is kept over 6 months. */
export const KEEP_DAYS = 180;

const FOUND = 1;
const NOTHING = 2;
/**
 * Found by its number, and its year is the one beside the title's. Such an answer with `FOUND` was let
 * through by the first rule for it, which took `Gala Night 2024` for the show of 2023 when it is
 * `Gala Night` in French. TMDB's titles aren't kept, so only TMDB can tell which ones are wrong. The
 * release with that rule reads a 3 as "nothing sure".
 */
const FOUND_BESIDE = 3;

/** Where a found one has its year. Any but 0 was said by the match of today. */
const WHY_NOTHING = { none: 1, several: 2 } as const;

interface CachedAnswer {
  /** Whole days since TMDB was asked. */
  readonly ageDays: number;
  /** Null: there was nothing sure. */
  readonly facts: TmdbFacts | null;
  /** Nothing is sure because TMDB has more than one that it may be. */
  readonly isSeveral?: true;
  /**
   * False: to be asked once more. Of the release before, what was found has no language, no country and
   * no number, and "nothing" about a number was said by a stricter rule (look-up.ts). So was one about
   * an Arabic name or a series, in either file (`isWiderNow`). Or it is of a year beside, let through by
   * a rule that was too wide (`FOUND_BESIDE`).
   */
  readonly isWhole: boolean;
}

export interface TmdbCache {
  get(question: TmdbQuestion): CachedAnswer | undefined;
  /** In memory, until `save`. */
  set(question: TmdbQuestion, said: Said): void;
  /** Writes the whole file, readable by the companion's user alone. Rejects when the disk refuses. */
  save(): Promise<void>;
}

function hashOf({ kind, words, alsoWords, year, by }: TmdbQuestion): Buffer {
  const asked = 'number' in by ? by.number : by.languages;
  const also = alsoWords === undefined ? [] : [alsoWords];
  const whole = JSON.stringify([kind, words, year ?? null, asked, ...also]);
  return createHash('sha256').update(whole).digest().subarray(0, HASH_BYTES);
}
/** The same for two questions that have one answer. No title can be read in it. */
export const keyOf = (question: TmdbQuestion): string => hashOf(question).toString('base64url');

/** Whole days since the record was written. */
const ageOf = (record: Buffer, now: number): number =>
  Math.floor(now / DAY_MS) - record.readUInt16LE(8);
/** Not one of a day to come either: the clock was wrong then, and it would stay too long. */
const isYoung = (record: Buffer, now: number): boolean => {
  const age = ageOf(record, now);
  return age >= 0 && age < KEEP_DAYS;
};

function headerOf({ magic }: Format, count: number, crc: number): Buffer {
  const header = Buffer.alloc(HEADER_BYTES);
  magic.copy(header);
  header.writeUInt32LE(count, 8);
  header.writeUInt32LE(crc, 12);
  return header;
}

/** The records of a file; undefined for one that isn't whole or isn't ours. */
async function recordsIn(path: string, format: Format): Promise<Buffer | undefined> {
  const { magic, recordBytes } = format;
  if ((await stat(path)).size > MAX_BYTES) return undefined;
  const file = await readFile(path);
  if (file.length < HEADER_BYTES || !file.subarray(0, magic.length).equals(magic)) return undefined;
  const records = file.subarray(HEADER_BYTES);
  const isWhole =
    records.length === file.readUInt32LE(8) * recordBytes &&
    crc32(records) === file.readUInt32LE(12);
  return isWhole ? records : undefined;
}

/** Each record of a piece of memory, as a view on it. */
function* recordsOf(bytes: Buffer, { recordBytes }: Format): Generator<Buffer> {
  for (let at = 0; at < bytes.length; at += recordBytes) {
    yield bytes.subarray(at, at + recordBytes);
  }
}

const stateOf = (record: Buffer): number => record[12] as number;

/**
 * The records by their hash, in one piece of memory: a `Map` of as many objects would take many times
 * more. Each stands at the place its hash names, or at the first free one after it. The state of a
 * free one is 0.
 *
 * `expected`: how many are to come at once. A saved file has them in the order of their hashes, and in
 * that order they would all want the same places of a table that grows with them: 50 s for 130,000.
 * Three places for two of them: 20 MB for 400,000 titles.
 */
function createTable(format: Format, expected: number) {
  const { recordBytes } = format;
  let slots = Math.ceil(expected * 1.5) + 1024;
  let used = 0;
  let bytes = Buffer.alloc(slots * recordBytes);

  /** Where the record of this hash stands, or would. A record starts with its hash. */
  const placeOf = (hash: Buffer): Buffer => {
    for (let slot = hash.readUInt32LE(0) % slots; ; slot = (slot + 1) % slots) {
      const place = bytes.subarray(slot * recordBytes, (slot + 1) * recordBytes);
      if (stateOf(place) === 0 || hash.compare(place, 0, HASH_BYTES, 0, HASH_BYTES) === 0) {
        return place;
      }
    }
  };
  const put = (record: Buffer): void => {
    const place = placeOf(record);
    if (stateOf(place) === 0) used += 1;
    record.copy(place);
  };

  return {
    put(record: Buffer): void {
      if (used * 4 >= slots * 3) {
        const before = bytes;
        slots *= 2;
        used = 0;
        bytes = Buffer.alloc(slots * recordBytes);
        for (const one of recordsOf(before, format)) if (stateOf(one) !== 0) put(one);
      }
      put(record);
    },
    get(hash: Buffer): Buffer | undefined {
      const place = placeOf(hash);
      return stateOf(place) === 0 ? undefined : place;
    },
    /** Those that pass, one after another. */
    packed(isKept: (record: Buffer) => boolean): Buffer {
      const packed = Buffer.alloc(used * recordBytes);
      let end = 0;
      for (const one of recordsOf(bytes, format)) {
        if (stateOf(one) !== 0 && isKept(one)) end += one.copy(packed, end);
      }
      return packed.subarray(0, end);
    },
  };
}

/** A question's answer as a record of 32 bytes. */
function recordOf(question: TmdbQuestion, said: Said, now: number): Buffer {
  const record = Buffer.alloc(NOW.recordBytes);
  hashOf(question).copy(record);
  record.writeUInt16LE(Math.floor(now / DAY_MS), 8);
  if (said === null || said === 'several') {
    record.writeUInt8(NOTHING, 12);
    record.writeUInt8(WHY_NOTHING[said ?? 'none'], 13);
    return record;
  }
  const facts = said;
  record.writeUInt8(isOfYearBeside(question, facts.year) ? FOUND_BESIDE : FOUND, 12);
  record.writeUInt16LE(facts.genres, 10);
  record.writeUInt8(facts.year, 13);
  record.writeUInt16LE(facts.rating, 14);
  record.writeUInt16LE(facts.votes, 16);
  record.write(facts.language, 18, 2, 'latin1');
  record.write(facts.countries.join(''), 20, 4, 'latin1');
  record.writeUInt32LE(facts.tmdbId, 24);
  record.writeUInt32LE(facts.imdbId, 28);
  return record;
}

function factsOf(record: Buffer): TmdbFacts {
  const textAt = (at: number): string =>
    record[at] === 0 ? '' : record.toString('latin1', at, at + 2);
  return {
    genres: record.readUInt16LE(10),
    year: record.readUInt8(13),
    rating: record.readUInt16LE(14),
    votes: record.readUInt16LE(16),
    language: textAt(18),
    countries: [textAt(20), textAt(22)].filter((country) => country !== ''),
    tmdbId: record.readUInt32LE(24),
    imdbId: record.readUInt32LE(28),
  };
}

/** Of a record of 16 bytes: the rating was in tenths. */
const factsOfBefore = (record: Buffer): TmdbFacts => ({
  genres: record.readUInt16LE(10),
  year: record.readUInt8(13),
  rating: record.readUInt8(14) * 100,
  votes: VOTE_STEPS[record.readUInt8(15)] ?? 0,
  ...{ language: '', countries: [], tmdbId: 0, imdbId: 0 },
});

/** What a stretch may add, beside what is there: a table that grows has both in memory for a moment. */
const ROOM = 16_000;

/**
 * `path`: of `titles.bin`, in a folder that is there; `answers.bin` is looked for beside it. Never
 * rejects: what can't be read is an empty cache.
 */
export async function openTmdbCache(path: string, now: () => number): Promise<TmdbCache> {
  const part = `${path}.part`;
  const isKept = (record: Buffer): boolean => isYoung(record, now());
  const read = async (file: string, format: Format, room: number) => {
    const records = await recordsIn(file, format).catch(() => undefined);
    const table = createTable(format, (records?.length ?? 0) / format.recordBytes + room);
    for (const record of recordsOf(records ?? Buffer.alloc(0), format)) {
      if (isKept(record)) table.put(record);
    }
    return { table, isThere: records !== undefined };
  };

  const { table, isThere } = await read(path, NOW, ROOM);
  const before = await read(besideOf(path), BEFORE, 0);
  // The part of a save that was cut short holds answers too, and nothing else would delete it.
  for (const useless of isThere ? [part] : [path, part]) {
    await rm(useless, { force: true }).catch(() => undefined);
  }

  return {
    get(question) {
      const hash = hashOf(question);
      const answerIn = (record: Buffer | undefined) =>
        record !== undefined && isKept(record)
          ? { record, ageDays: ageOf(record, now()), isFound: stateOf(record) !== NOTHING }
          : undefined;
      const known = answerIn(table.get(hash));
      if (known !== undefined) {
        const { record, ageDays, isFound } = known;
        if (!isFound) {
          const why = record.readUInt8(13);
          const isWhole = why !== 0 || !isWiderNow(question);
          const isSeveral = why === WHY_NOTHING.several && ({ isSeveral: true } as const);
          return { ageDays, facts: null, isWhole, ...isSeveral };
        }
        const facts = factsOf(record);
        const isWhole = stateOf(record) === FOUND_BESIDE || !isOfYearBeside(question, facts.year);
        return { ageDays, facts, isWhole };
      }
      const old = answerIn(before.table.get(hash));
      if (old === undefined) return undefined;
      const { record, ageDays, isFound } = old;
      const isWhole = !isFound && !('number' in question.by) && !isWiderNow(question);
      return { ageDays, facts: isFound ? factsOfBefore(record) : null, isWhole };
    },

    set(question, said) {
      table.put(recordOf(question, said, now()));
    },

    async save() {
      const kept = table.packed(isKept);
      const header = headerOf(NOW, kept.length / NOW.recordBytes, crc32(kept));
      // `wx` makes a new file: one left behind would keep its own mode.
      await rm(part, { force: true });
      await writeFile(part, [header, kept], { flag: 'wx', mode: 0o600, flush: true });
      await rename(part, path);
      await dropOldIn(besideOf(path), BEFORE, now);
    },
  };
}

/** The records of an open file, a piece at a time. Throws when it ends in the middle of one. */
async function* piecesOf(
  file: FileHandle,
  { recordBytes }: Format,
  size: number,
): AsyncGenerator<Buffer> {
  const pieceBytes = PIECE_RECORDS * recordBytes;
  for (let at = HEADER_BYTES; at < size; at += pieceBytes) {
    const length = Math.min(pieceBytes, size - at);
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, at);
    if (bytesRead !== length) throw new Error('the file is cut');
    yield buffer;
  }
}

/**
 * The file without its old records, beside it. `same`: it has no old one; `none`: no other, and
 * nothing is written. Throws for a broken one.
 */
async function writeYoung(
  file: FileHandle,
  format: Format,
  part: string,
  now: number,
): Promise<'same' | 'none' | 'written'> {
  const { size } = await file.stat();
  const header = Buffer.alloc(HEADER_BYTES);
  await file.read(header, 0, HEADER_BYTES, 0);
  const count = header.readUInt32LE(8);
  const youngOf = (piece: Buffer): Buffer =>
    Buffer.concat([...recordsOf(piece, format)].filter((record) => isYoung(record, now)));

  let crc = 0;
  let young = 0;
  let youngCrc = 0;
  const isWhole = size <= MAX_BYTES && size === HEADER_BYTES + count * format.recordBytes;
  if (!isWhole) throw new Error('the file has another length');
  for await (const piece of piecesOf(file, format, size)) {
    const kept = youngOf(piece);
    crc = crc32(piece, crc);
    young += kept.length / format.recordBytes;
    youngCrc = crc32(kept, youngCrc);
  }
  if (!headerOf(format, count, crc).equals(header)) {
    throw new Error('the file is damaged, or not ours');
  }
  if (young === 0) return 'none';
  if (young === count) return 'same';

  const target = await open(part, 'wx', 0o600);
  try {
    await target.appendFile(headerOf(format, young, youngCrc));
    for await (const piece of piecesOf(file, format, size)) {
      await target.appendFile(youngOf(piece));
    }
    await target.sync();
  } finally {
    await target.close();
  }
  return 'written';
}

/** What is too old goes, and the rest stays. Rejects when the disk refuses to delete. */
async function dropOldIn(path: string, format: Format, now: () => number): Promise<void> {
  const part = `${path}.part`;
  try {
    await rm(part, { force: true });
    const file = await open(path);
    let left: Awaited<ReturnType<typeof writeYoung>>;
    try {
      left = await writeYoung(file, format, part, now());
    } finally {
      await file.close();
    }
    if (left === 'written') await rename(part, path);
    if (left === 'none') await rm(path);
  } catch {
    for (const useless of [path, part]) await rm(useless, { force: true });
  }
}

/**
 * For the main thread, when no worker could save the cache: what is too old goes from both files. One
 * that can't be read, or not written again, goes whole, and so does one that has nothing left. Never
 * beside a stretch. Rejects when the disk refuses that too.
 */
export async function dropOldAnswers(path: string, now: () => number): Promise<void> {
  try {
    await dropOldIn(path, NOW, now);
  } finally {
    await dropOldIn(besideOf(path), BEFORE, now);
  }
}
