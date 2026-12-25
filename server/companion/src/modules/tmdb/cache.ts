// What TMDB answered, kept on the disk (CMP-06; US-73 AC3, AC4; docs/briefs/CMP-06.md §3): one file
// an instance, numbers only, 16 bytes a title. A stretch of a pass reads it, writes it and lets it go
// (stretch.ts); nothing of it is resident between two. When no stretch can save it, the main thread
// takes out what is too old, a small piece at a time (`dropOldAnswers`). The file:
//
//   8 bytes   `SALTMDB1`: the last one is the format
//   4         how many records
//   4         the CRC-32 of the records
//   16 each   a hash of the question (8), the day (2, since 1970), genres (2), state (1: found,
//             2: nothing sure), year, rating, votes (1 each; look-up.ts)
//
// Numbers of more than a byte have the smallest first. A record of 180 days is gone, when the file is
// read, when it is asked for and when it is written. A file that is cut, damaged or of another format
// is deleted and says nothing: a pass makes it again.
//
// The hash is of all that the answer depends on: a wrong number of the provider's must not give its
// "nothing", or its film, to another title. No title, account or provider is in the file.
import { createHash } from 'node:crypto';
import { open, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import type { TmdbFacts } from './look-up.ts';
import type { TmdbQuestion } from './question.ts';

/**
 * Raise its digit when a number says something else: another order of `GENRE_IDS`, another genre in
 * genres.ts, other `VOTE_STEPS`, another layout (cache.test.ts holds them).
 */
const MAGIC = Buffer.from('SALTMDB1');
const HEADER_BYTES = 16;
const RECORD_BYTES = 16;
const HASH_BYTES = 8;
/** Four million titles: no file of ours. */
const MAX_BYTES = 64 * 1024 * 1024;

/** What `dropOldAnswers` has in memory at a time. */
const PIECE_BYTES = 4096 * RECORD_BYTES;

const DAY_MS = 24 * 60 * 60_000;
/** TMDB's terms: nothing is kept over 6 months. */
export const KEEP_DAYS = 180;

const FOUND = 1;
const NOTHING = 2;

interface CachedAnswer {
  /** Whole days since TMDB was asked. */
  readonly ageDays: number;
  /** Null: there was nothing sure. */
  readonly facts: TmdbFacts | null;
}

export interface TmdbCache {
  get(question: TmdbQuestion): CachedAnswer | undefined;
  /** In memory, until `save`. */
  set(question: TmdbQuestion, facts: TmdbFacts | null): void;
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

function headerOf(count: number, crc: number): Buffer {
  const header = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(header);
  header.writeUInt32LE(count, 8);
  header.writeUInt32LE(crc, 12);
  return header;
}

/** The records of a file; undefined for one that isn't whole or isn't ours. */
async function recordsIn(path: string): Promise<Buffer | undefined> {
  if ((await stat(path)).size > MAX_BYTES) return undefined;
  const file = await readFile(path);
  if (file.length < HEADER_BYTES || !file.subarray(0, MAGIC.length).equals(MAGIC)) return undefined;
  const records = file.subarray(HEADER_BYTES);
  const isWhole =
    records.length === file.readUInt32LE(8) * RECORD_BYTES &&
    crc32(records) === file.readUInt32LE(12);
  return isWhole ? records : undefined;
}

/** Each record of a piece of memory, as a view on it. */
function* recordsOf(bytes: Buffer): Generator<Buffer> {
  for (let at = 0; at < bytes.length; at += RECORD_BYTES) {
    yield bytes.subarray(at, at + RECORD_BYTES);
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
 */
function createTable(expected: number) {
  let slots = 1024;
  while (slots < expected * 2) slots *= 2;
  let used = 0;
  let bytes = Buffer.alloc(slots * RECORD_BYTES);

  /** Where the record of this hash stands, or would. A record starts with its hash. */
  const placeOf = (hash: Buffer): Buffer => {
    for (let slot = hash.readUInt32LE(0) % slots; ; slot = (slot + 1) % slots) {
      const place = bytes.subarray(slot * RECORD_BYTES, (slot + 1) * RECORD_BYTES);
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
        bytes = Buffer.alloc(slots * RECORD_BYTES);
        for (const one of recordsOf(before)) if (stateOf(one) !== 0) put(one);
      }
      put(record);
    },
    get(hash: Buffer): Buffer | undefined {
      const place = placeOf(hash);
      return stateOf(place) === 0 ? undefined : place;
    },
    /** Those that pass, one after another. */
    packed(isKept: (record: Buffer) => boolean): Buffer {
      const packed = Buffer.alloc(used * RECORD_BYTES);
      let end = 0;
      for (const one of recordsOf(bytes)) {
        if (stateOf(one) !== 0 && isKept(one)) end += one.copy(packed, end);
      }
      return packed.subarray(0, end);
    },
  };
}

/** `path`: in a folder that is there. Never rejects: what can't be read is an empty cache. */
export async function openTmdbCache(path: string, now: () => number): Promise<TmdbCache> {
  const part = `${path}.part`;
  const isKept = (record: Buffer): boolean => isYoung(record, now());

  const records = await recordsIn(path).catch(() => undefined);
  const table = createTable((records?.length ?? 0) / RECORD_BYTES);
  if (records !== undefined) {
    for (const record of recordsOf(records)) if (isKept(record)) table.put(record);
  }
  // The part of a save that was cut short holds answers too, and nothing else would delete it.
  for (const useless of records === undefined ? [path, part] : [part]) {
    await rm(useless, { force: true }).catch(() => undefined);
  }

  return {
    get(question) {
      const record = table.get(hashOf(question));
      if (record === undefined || !isKept(record)) return undefined;
      const [state, year = 0, rating = 0, votes = 0] = record.subarray(12);
      const facts = { genres: record.readUInt16LE(10), year, rating, votes };
      return { ageDays: ageOf(record, now()), facts: state === FOUND ? facts : null };
    },

    set(question, facts) {
      const { genres, year, rating, votes } = facts ?? { genres: 0, year: 0, rating: 0, votes: 0 };
      const record = Buffer.alloc(RECORD_BYTES);
      hashOf(question).copy(record);
      record.writeUInt16LE(Math.floor(now() / DAY_MS), 8);
      record.writeUInt16LE(genres, 10);
      record.set([facts === null ? NOTHING : FOUND, year, rating, votes], 12);
      table.put(record);
    },

    async save() {
      const kept = table.packed(isKept);
      const header = headerOf(kept.length / RECORD_BYTES, crc32(kept));
      // `wx` makes a new file: one left behind would keep its own mode.
      await rm(part, { force: true });
      await writeFile(part, [header, kept], { flag: 'wx', mode: 0o600, flush: true });
      await rename(part, path);
    },
  };
}

/** The records of an open file, a piece at a time. Throws when it ends in the middle of one. */
async function* piecesOf(file: FileHandle, size: number): AsyncGenerator<Buffer> {
  for (let at = HEADER_BYTES; at < size; at += PIECE_BYTES) {
    const length = Math.min(PIECE_BYTES, size - at);
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, at);
    if (bytesRead !== length) throw new Error('the file is cut');
    yield buffer;
  }
}

/** The file without its old records, beside it; false when it has none. Throws for a broken one. */
async function writeYoung(file: FileHandle, part: string, now: number): Promise<boolean> {
  const { size } = await file.stat();
  const header = Buffer.alloc(HEADER_BYTES);
  await file.read(header, 0, HEADER_BYTES, 0);
  const count = header.readUInt32LE(8);
  const youngOf = (piece: Buffer): Buffer =>
    Buffer.concat([...recordsOf(piece)].filter((record) => isYoung(record, now)));

  let crc = 0;
  let young = 0;
  let youngCrc = 0;
  const isWhole = size <= MAX_BYTES && size === HEADER_BYTES + count * RECORD_BYTES;
  if (!isWhole) throw new Error('the file has another length');
  for await (const piece of piecesOf(file, size)) {
    const kept = youngOf(piece);
    crc = crc32(piece, crc);
    young += kept.length / RECORD_BYTES;
    youngCrc = crc32(kept, youngCrc);
  }
  if (!headerOf(count, crc).equals(header)) throw new Error('the file is damaged, or not ours');
  if (young === count) return false;

  const target = await open(part, 'wx', 0o600);
  try {
    await target.appendFile(headerOf(young, youngCrc));
    for await (const piece of piecesOf(file, size)) await target.appendFile(youngOf(piece));
    await target.sync();
  } finally {
    await target.close();
  }
  return true;
}

/**
 * For the main thread, when no worker could save the cache: what is too old goes, and the rest stays.
 * A file that can't be read, or not written again, goes whole. Never beside a stretch. Rejects when
 * the disk refuses that too.
 */
export async function dropOldAnswers(path: string, now: () => number): Promise<void> {
  const part = `${path}.part`;
  try {
    await rm(part, { force: true });
    const file = await open(path);
    let isWritten: boolean;
    try {
      isWritten = await writeYoung(file, part, now());
    } finally {
      await file.close();
    }
    if (isWritten) await rename(part, path);
  } catch {
    for (const useless of [path, part]) await rm(useless, { force: true });
  }
}
