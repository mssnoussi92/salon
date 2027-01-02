// The accounts' indexes for the specs of Salon's films and series (US-72 PR 6), imported by tests only:
// the panels of ./titles.test-support.ts as the companion would index them, with its rule for what a
// request gives (server/companion, pick-titles.ts), and answers after a time that the test gives. With
// what the rail of films and series asks too (US-74): its shelves, and the titles of one. And with the
// actors (US-75): who plays in a title, somebody's name and photo, and the titles with them.
// Invented names and placeholders only.
import {
  fail,
  GENRES_OF,
  itemTitleOf,
  NO_ORIGIN,
  originAmong,
  originFrom,
  originOfList,
  type AccountId,
  type ArabRegion,
  type GenreId,
  type IndexId,
  type LangTag,
  type PersonId,
  type SalonCategoryId,
  type SmartKind,
  type SmartLanguage,
  type SmartWhere,
  type ThemeId,
  type TitleOrigin,
} from '../../domain/index.ts';
import {
  writable,
  type Cast,
  type CompanionClient,
  type Person,
  type ServerCapabilities,
  type Shelf,
  type Shelves,
  type ShelvesRequest,
  type TitlesPage,
  type TitlesRequest,
} from '../../ports/index.ts';
import { TITLES } from '../smart/smart-titles.test-support.ts';
import { TITLES_JOIN } from '../smart/titles-join.ts';
import type { TestGrouped } from '../sources/grouped-live.test-support.ts';
import { createIndexEntries } from './index-entries.ts';
import { createSalonEntryTitles, type SalonEntryTitlesDeps } from './entry-titles.ts';
import { setupTitles, type Panel, type Title } from './titles.test-support.ts';

const SALON: ServerCapabilities = {
  ...TITLES,
  features: { ...TITLES.features, salonTitles: true },
};
const DAY = 86_400_000;
const indexOf = (n: number): IndexId => `index-${String(n)}` as IndexId;

interface Question<Request = TitlesRequest> {
  readonly n: number;
  readonly request: Request;
}

export interface IndexedOptions extends NonNullable<Parameters<typeof setupTitles>[1]> {
  /** Whose index is there. Default: everyone's. */
  readonly indexed?: readonly number[];
  /** Whose index the film database has been through. Default: nobody's. */
  readonly sorted?: readonly number[];
  readonly capabilities?: ServerCapabilities | null;
  readonly limits?: SalonEntryTitlesDeps['limits'];
  /** The rails ask the indexes for the entries that no list says. */
  readonly railAsks?: boolean;
  readonly pages?: SalonEntryTitlesDeps['pages'];
  /** Whom the film database knows, by the number that a title's `cast` has. */
  readonly people?: Readonly<Record<number, Person>>;
}

/**
 * The ID of the person `n`: of the shape of a real one, which says nothing either. Digits alone are an ID
 * that the home server gave; one with a letter isn't.
 */
export const personOf = (n: number): PersonId => String(n).padStart(32, '0') as PersonId;
/** A photo: the letters of a picture that nobody draws. */
const PHOTO = { type: 'image/jpeg', data: 'cGhvdG8=' } as const;

/** A name is read once, as when a real index is built. */
const titlesRead = new Map<string, ReturnType<typeof itemTitleOf>>();
function titleOf(name: string): ReturnType<typeof itemTitleOf> {
  const read = titlesRead.get(name) ?? itemTitleOf(name);
  titlesRead.set(name, read);
  return read;
}

/** The rating of a title, here from its name: "Example ★9 (2021)". */
const ratingOf = (name: string): number => Number(/★(\d)/.exec(name)?.[1] ?? 0);

/** What the index has of a title, beside the title itself. */
interface IndexRow {
  readonly category: string;
  readonly genres: readonly GenreId[];
  readonly year: number | undefined;
  readonly origins: readonly TitleOrigin[];
  readonly regions: readonly ArabRegion[];
  readonly score: number;
  /** Undefined: the film database hasn't been through this index. */
  readonly cast: readonly (readonly [who: number, role?: string])[] | undefined;
  readonly item: TitlesPage['items'][number];
}

/** What the household sees of an index: the same rule in a page and in the shelves. */
const isShown = (
  { category, item }: IndexRow,
  request: Pick<TitlesRequest, 'excludeCategoryIds' | 'includeAdultItems'>,
): boolean =>
  !request.excludeCategoryIds.includes(category) &&
  (item.adult !== true || request.includeAdultItems);

const isAmong = <T>(wanted: readonly T[] | undefined, said: readonly T[]): boolean =>
  wanted === undefined || said.some((one) => wanted.includes(one));

/** What puts a title in an order: its score, or its year, and 0 without one. */
const placeIn = (order: NonNullable<TitlesRequest['order']>, row: IndexRow): number =>
  order === 'top' ? row.score : (row.year ?? 0);

const languagesOf = ({ item }: IndexRow): readonly SmartLanguage[] =>
  item.langTags.filter((tag) => tag !== 'other');

function meets(row: IndexRow, where: SmartWhere): boolean {
  const { ratingMin = 0, yearFrom, yearTo, undated } = where;
  const { item, year } = row;
  const needsYear = yearFrom !== undefined || yearTo !== undefined;
  const isInYears =
    !needsYear || (year !== undefined && year >= (yearFrom ?? 0) && year <= (yearTo ?? 9_999));
  return (
    ratingOf(item.name) >= ratingMin &&
    isInYears &&
    (undated !== true || year === undefined) &&
    isAmong(where.languages, languagesOf(row)) &&
    isAmong(where.genres, row.genres) &&
    isAmong(where.origins, row.origins) &&
    isAmong(where.regions, row.regions) &&
    (where.person === undefined ||
      row.cast?.some(([who]) => personOf(who) === where.person) === true)
  );
}

export async function setupIndexed(
  panels: Readonly<Record<number, Panel>>,
  options: IndexedOptions = {},
) {
  const { indexed, capabilities = SALON, limits, pages, railAsks = false, ...others } = options;
  const { sorted: isThrough = [], people: known = {}, ...rest } = others;
  /** The film database can go through another one meanwhile. */
  const sorted = [...isThrough];
  const have = new Set(indexed ?? Object.keys(panels).map(Number));
  const said = writable(capabilities);
  /** When an account's index was built: another one than 1. */
  const built = new Map<number, number>();
  /** When the film database was last over a sorted one: another one than 2. */
  const filled = new Map<number, number>();
  /** Which writing of the index an answer is from. */
  const writingOf = (n: number): Pick<Shelves, 'builtAt' | 'filledAt'> => ({
    builtAt: 1,
    ...(sorted.includes(n) ? { filledAt: filled.get(n) ?? 2 } : {}),
  });
  /** `TestGrouped.number` makes every account again to find one, and this is asked all the time. */
  const numbers = new Map<AccountId, number>();
  const indexesOf = (t: TestGrouped) => ({
    refOf: (id: AccountId) => {
      const n = numbers.get(id) ?? t.number(id);
      numbers.set(id, n);
      return have.has(n) ? { indexId: indexOf(n), builtAt: built.get(n) ?? 1 } : null;
    },
  });
  const s = await setupTitles(panels, {
    ...rest,
    ...(railAsks
      ? {
          byIndex: (kind, t, rail) =>
            createIndexEntries(kind, {
              join: TITLES_JOIN,
              ...t.deps,
              rail,
              indexes: indexesOf(t),
              capabilities: said,
              index: { titles },
              replacedSince: () => false,
            }),
        }
      : {}),
  });
  const { t } = s;
  const questions: Question[] = [];
  const shelfQuestions: Question<ShelvesRequest>[] = [];
  /** How long each answer takes, and what it is instead of titles. */
  const answer: {
    ms: (n: number) => number;
    status: (n: number) => number | undefined;
    /** Pages of titles that the home server takes in a minute, as it counts them; the next ones get 429. */
    perMinute: number;
    /** The film database says nothing: 503, in whatever asks about somebody. */
    isDatabaseSilent: boolean;
    /** What it says with a 429. Default: what is left of its minute. */
    retryAfterMs: (left: number) => number | undefined;
  } = {
    ms: () => 20,
    status: () => undefined,
    perMinute: Infinity,
    isDatabaseSilent: false,
    retryAfterMs: (left) => left,
  };
  /** The minute begins with its first question, as the home server's does. */
  const minute = { until: 0, count: 0 };
  /** The questions that were too many, by account. */
  const refused: number[] = [];
  function isTooMany(): boolean {
    const now = t.clock.monotonic();
    if (now >= minute.until) Object.assign(minute, { until: now + 60_000, count: 0 });
    minute.count += 1;
    return minute.count > answer.perMinute;
  }

  /** One row a title, in the order of the lists. */
  function rowsOf(n: number, kind: SmartKind): readonly IndexRow[] {
    const categories = s.rails[kind].categories(t.id(n));
    return Object.entries(s.panels[n] ?? {}).flatMap(([name, list], at) => {
      const category = categories[at];
      const id = String(at + 1);
      const themes: readonly ThemeId[] = category?.about?.themes ?? [];
      const byName = themes.flatMap((theme): readonly GenreId[] => GENRES_OF[kind][theme] ?? []);
      const saidByList = originOfList(name, kind);
      const given = list.map((one, place) =>
        typeof one === 'string' ? { id: String((at + 1) * 1_000 + place + 1), name: one } : one,
      );
      const isOurs = (one: Exclude<Title, string>): boolean => (one.only ?? kind) === kind;
      return given.filter(isOurs).map((title: Exclude<Title, string>) => {
        const { year = titleOf(title.name).year ?? category?.about?.years[0] } = title;
        const langTags: LangTag[] = [...(category?.langTags ?? []), ...(title.langTags ?? [])];
        const isSorted = sorted.includes(n);
        const { groups, places } = originFrom(
          (isSorted ? title.origin : undefined) ?? NO_ORIGIN,
          originAmong([saidByList], langTags),
        );
        return {
          category: id,
          genres: title.genre === undefined ? byName : [title.genre],
          year,
          origins: groups.length > 0 ? groups : ['unsaid'],
          regions: places.filter((region) => region !== 'elsewhere'),
          score: isSorted ? (title.score ?? 0) : 0,
          cast: isSorted ? (title.cast ?? []) : undefined,
          item: {
            ...{ kind, id: title.id, name: title.name },
            ...titleOf(title.name),
            addedAt: (title.added ?? 0) * DAY,
            categoryIds: [id],
            ...(title.adult === true ? { adult: true } : {}),
            langTags,
          },
        };
      });
    });
  }

  function titlesOf(n: number, request: TitlesRequest): TitlesPage {
    const { kind, where, alsoIn = [], unsaid, alsoMarkedAdult, order } = request;
    const found = rowsOf(n, kind)
      .filter((row) => {
        if (!isShown(row, request) || (order === 'top' && row.score === 0)) return false;
        if (alsoIn.includes(row.category)) return true;
        if (alsoMarkedAdult === true && row.item.adult === true) return true;
        if (where === null || (unsaid === true && row.item.langTags.length > 0)) return false;
        return meets(row, where);
      })
      .sort((a, b) =>
        order === undefined
          ? (b.item.addedAt ?? 0) - (a.item.addedAt ?? 0)
          : placeIn(order, b) - placeIn(order, a),
      );
    const { offset, limit } = request;
    const page = found.slice(offset, offset + limit);
    const counts: Partial<Record<GenreId, number>> = {};
    for (const genre of found.flatMap(({ genres }) => genres)) {
      counts[genre] = (counts[genre] ?? 0) + 1;
    }
    return {
      items: page.map(({ item }) => item),
      total: found.length,
      ...writingOf(n),
      ...(request.countGenres === true ? { genres: counts } : {}),
      ...(order === undefined ? {} : { scores: page.map((row) => placeIn(order, row)) }),
      // Nobody can tell, which is no "none".
      ...(where?.person !== undefined && !sorted.includes(n) ? { isSorted: false } : {}),
    };
  }

  function shelvesOf(n: number, request: ShelvesRequest): Shelves {
    const shown = rowsOf(n, request.kind).filter((row) => isShown(row, request));
    const found = shown.filter((row) => meets(row, request.where));
    const others: SmartWhere = Object.fromEntries(
      Object.entries(request.where).filter(([part]) => part !== 'languages'),
    );
    const shelves = new Map<string, { -readonly [K in keyof Shelf]: Shelf[K] }>();
    const languages: Partial<Record<SmartLanguage, number>> = {};
    for (const row of found) {
      const places = row.origins.flatMap((origin) =>
        (origin === 'ar' ? [undefined, ...row.regions] : [undefined]).map((region) => ({
          origin,
          ...(region === undefined ? {} : { region }),
        })),
      );
      for (const place of places) {
        const key = JSON.stringify(place);
        const shelf = shelves.get(key) ?? { ...place, years: {} };
        const { year } = row;
        if (year === undefined) shelf.undated = (shelf.undated ?? 0) + 1;
        else shelf.years = { ...shelf.years, [year]: (shelf.years[year] ?? 0) + 1 };
        if (row.score > 0) shelf.scored = (shelf.scored ?? 0) + 1;
        shelves.set(key, shelf);
      }
    }
    // Each in the place of the filter by language, so that one takes nothing from them.
    for (const row of shown.filter((one) => meets(one, others))) {
      for (const tag of new Set(languagesOf(row))) languages[tag] = (languages[tag] ?? 0) + 1;
    }
    const isMarked = (row: IndexRow): boolean =>
      row.item.adult === true && isShown(row, { ...request, includeAdultItems: true });
    const marked = rowsOf(n, request.kind).filter(isMarked).length;
    return {
      isSorted: sorted.includes(n),
      ...writingOf(n),
      shelves: [...shelves.values()],
      languages,
      ...(request.countMarkedAdult === true ? { markedAdult: marked } : {}),
    };
  }

  /** After its time, or never when it is taken back; or the refusal that the test gives. */
  async function answered<T>(
    indexId: IndexId,
    signal: AbortSignal | undefined,
    of: (n: number) => T,
  ): Promise<T> {
    const n = Number(indexId.slice('index-'.length));
    await new Promise<void>((resolve, reject) => {
      t.clock.after(answer.ms(n), resolve);
      signal?.addEventListener('abort', () => {
        reject(fail('COMPANION_UNAVAILABLE', 'search'));
      });
    });
    const status = answer.status(n);
    if (status !== undefined) {
      throw fail('COMPANION_UNAVAILABLE', 'search', { httpStatus: status });
    }
    return of(n);
  }

  function titles(
    indexId: IndexId,
    request: TitlesRequest,
    signal?: AbortSignal,
  ): Promise<TitlesPage> {
    questions.push({ n: Number(indexId.slice('index-'.length)), request });
    const isRefused = isTooMany();
    return answered(indexId, signal, (n) => {
      const person = request.where?.person;
      if (person !== undefined) {
        // A 404 would be "no such index".
        if (!isOurs(person)) throw refusal(400);
        if (answer.isDatabaseSilent) throw refusal(503);
      }
      if (!isRefused) return titlesOf(n, request);
      refused.push(n);
      const left = Math.ceil((minute.until - t.clock.monotonic()) / 1_000) * 1_000;
      const retryAfterMs = answer.retryAfterMs(left);
      throw fail('COMPANION_UNAVAILABLE', 'search', {
        httpStatus: 429,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      });
    });
  }

  function shelves(
    indexId: IndexId,
    request: ShelvesRequest,
    signal?: AbortSignal,
  ): Promise<Shelves> {
    shelfQuestions.push({ n: Number(indexId.slice('index-'.length)), request });
    return answered(indexId, signal, (n) => shelvesOf(n, request));
  }

  const refusal = (httpStatus: number) => fail('COMPANION_UNAVAILABLE', 'search', { httpStatus });

  const isOurs = (person: PersonId): boolean => /^\d+$/.test(person);

  function whoIs(person: PersonId): Person {
    if (isOurs(person) && answer.isDatabaseSilent) throw refusal(503);
    const found = Object.entries(known).find(([who]) => personOf(Number(who)) === person);
    if (found === undefined) throw refusal(404);
    return found[1];
  }

  function castOf(n: number, kind: SmartKind, itemId: string): Cast {
    if (!have.has(n)) throw refusal(404);
    if (!sorted.includes(n)) return { people: [], isSorted: false };
    const row = rowsOf(n, kind).find(({ item }) => item.id === itemId);
    const cast = row?.cast ?? [];
    if (cast.length > 0 && answer.isDatabaseSilent) throw refusal(503);
    return {
      people: cast.slice(0, 20).map(([who, role]) => {
        const person = personOf(who);
        return { person, ...whoIs(person), ...(role === undefined ? {} : { role }) };
      }),
    };
  }

  /** After the time of account 0, which no account has: this is about nobody's index. */
  const after = <T>(signal: AbortSignal | undefined, of: () => T): Promise<T> =>
    answered(indexOf(0), signal, of);
  const people: CompanionClient['people'] = {
    cast: (indexId, { kind, itemId }, signal) =>
      answered(indexId, signal, (n) => castOf(n, kind, itemId)),
    person: (person, signal) => after(signal, () => whoIs(person)),
    photo: (person, _size, signal) =>
      after(signal, () => {
        if (whoIs(person).hasPhoto) return PHOTO;
        throw refusal(404);
      }),
  };

  const cards = createSalonEntryTitles({
    join: TITLES_JOIN,
    ...t.deps,
    rails: s.rails,
    playback: s.playback,
    maxCopies: 10_000,
    replacedSince: () => false,
    indexes: indexesOf(t),
    capabilities: said,
    index: { titles },
    ...(limits === undefined ? {} : { limits }),
    ...(pages === undefined ? {} : { pages }),
  });

  return {
    ...s,
    cards,
    /** As the companion's client has them. */
    index: { titles, shelves },
    people,
    indexes: indexesOf(t),
    indexId: indexOf,
    have,
    built,
    filled,
    sorted,
    questions,
    shelfQuestions,
    answer,
    refused,
    said,
    /** Whose index was asked since the last time, and from where: `1 0`. */
    askedIndexes: (): string[] =>
      questions.splice(0).map(({ n, request }) => `${String(n)} ${String(request.offset)}`),
    open: async (id: SalonCategoryId) => {
      const entry = await s.entry(id);
      return { entry, visit: cards.open(entry) };
    },
  };
}
