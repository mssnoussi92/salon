// A finished index file written again, with what the film database says where a title says nothing
// (CMP-06; US-73 AC1, AC4; docs/briefs/CMP-06.md §5; DESIGN.md §5), with where each title was made and
// its score (CMP-08; US-74; ADR-0024 §6.1), and with the film that it was found as (UI-23). In the worker
// of a stretch (tmdb/tmdb-worker.ts), never on the thread that answers.
//
// The matcher and the titles go into the new file as they are, still compressed: only the lists of
// facts are made again. `FILLED` says which of a title's are TMDB's, so that they can be taken out:
// each time, the facts are the title's own and what is known now, and nothing of the time before.
// What the names of its lists say comes last, and is read again here (title-origins.ts, list-facts.ts).
// `filledAt` is the day of the oldest that may be in the file: with less than 170 days when it is put
// in (tmdb/answer.ts), and a file written again after 8, or removed after 10, none is ever there for 180.
//
// The file has a name of its own until the main thread puts it in its place (index-files.ts).
import { rm, writeFile } from 'node:fs/promises';
import { setImmediate as breath } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import {
  ADULT_KEYWORD_RULES,
  isAdultCategory,
  LANG_TAGS,
  NO_ORIGIN,
  originFrom,
  type IndexId,
  type ItemSummary,
  type LangTag,
  type ListOrigin,
  type Origin,
  type Result,
  type SmartKind,
} from '@salon/core/domain';
import { someOf, yearByte, type TitleFact } from './facts.ts';
import {
  bytesAt,
  bytesOf,
  check,
  factSizesOf,
  fillFileOf,
  fromFile,
  headerIn,
  indexFileOf,
  MAX_BYTES,
  numbersOf,
  POSITIONS_AT,
  sum,
  zipped,
} from './index-file.ts';
import { listFactsAmong } from './list-facts.ts';
import {
  FILLED,
  FILMS,
  IDS,
  itemOf,
  NUMBERS,
  ORIGINS,
  SCORES,
  type FileHeader,
  type ItemRow,
} from './rows.ts';
import { idHash } from './title-film.ts';
import { listOriginsAmong, originBits } from './title-origins.ts';
import type { FileProblem } from './types.ts';
import type { Unbroken } from './worker-end.ts';

const DAY_MS = 24 * 60 * 60_000;
/**
 * Then it is written again, with the facts as they are known that day, and without the oldest: two nights
 * before it would be removed (tmdb/passes.ts), so that one night that fails loses no file.
 */
export const FILL_AGAIN_MS = 8 * DAY_MS;

/** The facts that can come from there: the lists they are in, and a bit each in `FILLED`. */
const FILLABLE = { ratings: 1, years: 2, genres: 4 } as const;
type Fillable = keyof typeof FILLABLE;
const LISTS = Object.keys(FILLABLE) as readonly Fillable[];
type Facts = Pick<TitleFact, Fillable>;
/** And of the lists that only this file writes. */
const ITS_ORIGIN = 8;
const ITS_SCORE = 16;
const ITS_FILM = 32;

/** What the film database says of a title. */
export interface Filling extends Facts {
  /** Without a group, or absent: it doesn't say where the title was made. */
  readonly origin?: Origin;
  /** In hundredths; 0, or absent: none. */
  readonly score?: number;
  /** Its own number of the film or the series; 0, or absent: not known. */
  readonly film?: number;
}

/** What the names of a title's lists say of it: where it was made, and when. */
export interface Listed {
  /** With what the title's own marks say. */
  readonly said: ListOrigin;
  /** As `yearByte` has it, of a film alone; 0: none, or several. */
  readonly years: number;
}

/** A film or a series of the file. */
export interface FileTitle {
  readonly item: ItemSummary;
  /** Of its categories, not of its name. */
  readonly categoryTags: readonly LangTag[];
  /** Marked by its provider, or in a list that is. */
  readonly isAdult: boolean;
  /** What the title and the names of its lists say, without the film database; 0: nothing. */
  readonly own: Facts;
  readonly listed: Listed;
}

/** Numbers for the log (docs/briefs/CMP-06.md §11). */
export interface LackCounts {
  /** Films and series. */
  titles: number;
  /** With a number of the film database, right or wrong. */
  withNumber: number;
  noGenre: number;
  noYear: number;
  noRating: number;
  /** Titles that the film database fills in this file, now. */
  filled: number;
}

export const noLackCounts = (): LackCounts => ({
  titles: 0,
  withNumber: 0,
  noGenre: 0,
  noYear: 0,
  noRating: 0,
  filled: 0,
});

export interface FillOrder {
  readonly dir: string;
  readonly indexId: IndexId;
  readonly now: () => number;
  readonly unbroken: Unbroken;
  readonly signal: AbortSignal;
  /** What is known of a title, in the lists' own numbers; undefined: nothing. */
  readonly known: (title: FileTitle) => Filling | undefined;
}

export interface FillEnd {
  readonly builtAt: number;
  /** There when the file was written again; `filledAt` when some facts in it are TMDB's. */
  readonly written?: { readonly filledAt: number | undefined };
  /**
   * Not in a file made before CMP-06: nobody knows which title comes with a number, so what to ask
   * about it. It is left as it is until its account's next build, a day later at most.
   */
  readonly hasNumbers: boolean;
  readonly counts: LackCounts;
}

/** Older than it may be, or of a day to come: the clock was wrong then. */
const isDue = (filledAt: number | undefined, now: number): boolean =>
  filledAt !== undefined && !(now >= filledAt && now - filledAt < FILL_AGAIN_MS);

const NEWLINE = '\n';
const LIVE = '["live"';

/**
 * Reads the file, asks `known` about each film and series, and writes the file beside it when that
 * changes a title's numbers, or when the facts in it are due. So is a file without one of the lists that
 * only this step writes: one that a build has just made, or that an older release has filled. `stopped`
 * when `signal` says so before the writing: nothing is left behind.
 */
export async function fillIndexFile(
  order: FillOrder,
): Promise<Result<FillEnd, FileProblem> | 'stopped'> {
  const { dir, indexId, now, unbroken, signal, known } = order;
  const read = await fromFile(indexFileOf(dir, indexId), async (file) => {
    const { header, end } = await headerIn(file);
    const size = end + sum([...header.matcher, ...factSizesOf(header), ...header.items]);
    return { header, content: await bytesAt(file, end, size - end) };
  });
  if (!read.ok) return read;
  const { header, content } = read.value;
  const { builtAt, filledAt: lastFilledAt, facts: listsThere = {} } = header;
  if (!Object.hasOwn(listsThere, NUMBERS)) {
    return { ok: true, value: { builtAt, hasNumbers: false, counts: noLackCounts() } };
  }
  return fromBytes(async () => {
    const parts = partsOf(header, content);
    const { live, movie, series } = header.counts;
    const titles = live + movie + series;
    const unzip = (member: Buffer | undefined, atMost: number): Buffer => {
      check(member !== undefined, 'no such part');
      return unbroken(() => gunzipSync(member, { maxOutputLength: Math.max(1, atMost) }));
    };
    const listIn = (name: string, size: number): Buffer => {
      const list = unzip(parts.facts.get(name), titles * size);
      check(list.byteLength === titles * size, 'a list has another length');
      return list;
    };
    const positions = numbersOf(unzip(parts.matcher[POSITIONS_AT], titles * 4));
    check(positions.length === titles, 'a list has another length');
    /** The row of each title, by its place in the file. */
    const rowAt = new Uint32Array(titles);
    positions.forEach((at, row) => (rowAt[at] = row));

    const numbers = numbersOf(listIn(NUMBERS, 4));
    const marks = parts.facts.has(FILLED) ? listIn(FILLED, 1) : new Uint8Array(titles);
    const pairsIn = (name: string): Uint16Array => {
      const list = listIn(name, 2);
      return Uint16Array.from({ length: titles }, (_, row) => list.readUInt16LE(row * 2));
    };
    const lists: Record<Fillable, Uint8Array | Uint16Array> = {
      ratings: listIn('ratings', 1),
      years: listIn('years', 1),
      genres: pairsIn('genres'),
    };
    const languages = listIn('languages', 1);
    const isSorted = parts.facts.has(ORIGINS) && parts.facts.has(SCORES);
    const origins = isSorted ? pairsIn(ORIGINS) : new Uint16Array(titles);
    const scores = isSorted ? pairsIn(SCORES) : new Uint16Array(titles);
    const hasFilms = parts.facts.has(FILMS);
    const films = hasFilms ? numbersOf(listIn(FILMS, 4)) : new Uint32Array(titles);
    /** Made once: the titles of a file don't change. */
    const ids = parts.facts.has(IDS) ? undefined : new Uint32Array(titles);
    const newMarks = new Uint8Array(titles);
    const counts = noLackCounts();
    const aboutCategories = categoriesOf(header);
    const listFactsOf = listFactsAmong(header.categories);
    const listOriginOf = listOriginsAmong(header.categories);
    let changes = isSorted && hasFilms && ids === undefined ? 0 : 1;

    let at = 0;
    for (const block of parts.items) {
      if (signal.aborted) return 'stopped';
      const lines = unzip(block, MAX_BYTES.member).toString('utf8').split(NEWLINE);
      check(lines.pop() === '', 'a block has no end');
      for (const line of lines) {
        const row = rowAt[at++] as number;
        if (line.startsWith(LIVE)) continue;
        const item = itemOf(JSON.parse(line) as ItemRow);
        const kind = item.kind as SmartKind;
        const mark = marks[row] as number;
        const factOf = (list: Fillable): number =>
          (mark & FILLABLE[list]) === 0 ? (lists[list][row] as number) : 0;
        // The film database's year goes before the one in a list's name (ADR-0024 §1.2), so that one
        // may not be in the file.
        const itsYear = yearByte(item.year);
        const listYear = listFactsOf(kind, item).years;
        const years = itsYear || listYear;
        const tags = someOf(LANG_TAGS, languages[row] as number);
        const said = listOriginOf(kind, item, tags);
        const own: Facts = { ratings: factOf('ratings'), years, genres: factOf('genres') };
        const tmdbId = numbers[row] as number;
        counts.titles += 1;
        if (tmdbId > 0) counts.withNumber += 1;
        if (own.genres === 0) counts.noGenre += 1;
        if (own.years === 0) counts.noYear += 1;
        if (own.ratings === 0) counts.noRating += 1;
        const found = known({
          item: tmdbId > 0 ? { ...item, tmdbId } : item,
          ...aboutCategories(item),
          own,
          listed: { said, years: listYear },
        });
        let newMark = 0;
        for (const list of LISTS) {
          if ((list === 'years' ? itsYear : own[list]) !== 0) continue;
          const its = found?.[list] ?? 0;
          if (its !== 0) {
            newMark |= FILLABLE[list];
            if (lists[list][row] !== its) changes += 1;
          }
          lists[list][row] = its || own[list];
        }
        const { origin = NO_ORIGIN, score = 0, film = 0 } = found ?? {};
        const made = originBits(originFrom(origin, said));
        if (origin.groups.length > 0) newMark |= ITS_ORIGIN;
        if (score !== 0) newMark |= ITS_SCORE;
        if (film !== 0) newMark |= ITS_FILM;
        // Another mark: a fact that is there now, or one that nobody knows any more.
        if (origins[row] !== made || scores[row] !== score || mark !== newMark) changes += 1;
        if (films[row] !== film) changes += 1;
        origins[row] = made;
        scores[row] = score;
        films[row] = film;
        if (ids !== undefined) ids[row] = idHash(item.id);
        newMarks[row] = newMark;
        if (newMark !== 0) counts.filled += 1;
      }
      // Whoever wants the thread to stop is heard between two blocks.
      await breath();
    }
    check(at === titles, 'the titles do not add up');

    const end = { builtAt, hasNumbers: true, counts };
    if (changes === 0 && !isDue(lastFilledAt, now())) return { ok: true, value: end };
    if (signal.aborted) return 'stopped';
    const filledAt = counts.filled > 0 ? now() : undefined;
    const zip = (list: Uint8Array | Uint16Array | Uint32Array): Buffer =>
      unbroken(() => zipped(bytesOf(list)));
    const facts = new Map(parts.facts);
    for (const list of LISTS) facts.set(list, zip(lists[list]));
    facts.set(ORIGINS, zip(origins));
    facts.set(SCORES, zip(scores));
    facts.set(FILMS, zip(films));
    if (ids !== undefined) facts.set(IDS, zip(ids));
    if (filledAt === undefined) facts.delete(FILLED);
    else facts.set(FILLED, zip(newMarks));
    await writeAgain(fillFileOf(dir, indexId), { ...header, filledAt }, parts, facts);
    return { ok: true, value: { ...end, written: { filledAt } } };
  });
}

/** Nothing of this file throws: like the reading of one (index-file.ts). */
async function fromBytes(
  work: () => Promise<Result<FillEnd, FileProblem> | 'stopped'>,
): Promise<Result<FillEnd, FileProblem> | 'stopped'> {
  try {
    return await work();
  } catch (error) {
    const isDisk = error instanceof Error && 'syscall' in error;
    return { ok: false, error: isDisk ? 'unreadable' : 'broken' };
  }
}

interface Parts {
  readonly matcher: readonly Buffer[];
  /** By name, in the file's order: the ones we don't know included. */
  readonly facts: ReadonlyMap<string, Buffer>;
  readonly items: readonly Buffer[];
}

function partsOf({ matcher, facts = {}, items }: FileHeader, content: Buffer): Parts {
  let end = 0;
  const next = (size: number): Buffer => content.subarray(end, (end += size));
  return {
    matcher: matcher.map(next),
    facts: new Map(Object.entries(facts).map(([name, size]) => [name, next(size)])),
    items: items.map(next),
  };
}

/** What the categories of a title say of it. */
function categoriesOf({ categories }: FileHeader) {
  const about = new Map(
    categories.map(({ kind, id, name, adult, langTags }) => [
      `${kind}:${id}`,
      { isAdult: adult || isAdultCategory(name, ADULT_KEYWORD_RULES.keywords), langTags },
    ]),
  );
  return ({ kind, categoryIds, adult }: ItemSummary) => {
    const its = categoryIds.flatMap((id) => about.get(`${kind}:${id}`) ?? []);
    return {
      isAdult: adult === true || its.some(({ isAdult }) => isAdult),
      categoryTags: [...new Set(its.flatMap(({ langTags }) => langTags))],
    };
  };
}

async function writeAgain(
  path: string,
  header: FileHeader,
  { matcher, items }: Parts,
  facts: ReadonlyMap<string, Buffer>,
): Promise<void> {
  const sizes = Object.fromEntries([...facts].map(([name, member]) => [name, member.byteLength]));
  const line = Buffer.from(`${JSON.stringify({ ...header, facts: sizes })}\n`);
  const parts = [line, ...matcher, ...facts.values(), ...items];
  check(line.byteLength <= MAX_BYTES.header, 'the header is too large');
  check(sum(parts.map(({ byteLength }) => byteLength)) <= MAX_BYTES.file, 'the file is too large');
  // `wx` makes a new file: one left behind would keep its own mode.
  await rm(path, { force: true });
  await writeFile(path, parts, { flag: 'wx', mode: 0o600, flush: true });
}
