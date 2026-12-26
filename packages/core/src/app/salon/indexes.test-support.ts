// The accounts' indexes for the specs of Salon's films and series (US-72 PR 6), imported by tests only:
// the panels of ./titles.test-support.ts as the companion would index them, with its rule for what a
// request gives (server/companion, pick-titles.ts), and answers after a time that the test gives.
// Invented names and placeholders only.
import {
  fail,
  GENRES_OF,
  itemTitleOf,
  type AccountId,
  type GenreId,
  type IndexId,
  type LangTag,
  type SalonCategoryId,
  type ThemeId,
} from '../../domain/index.ts';
import {
  writable,
  type ServerCapabilities,
  type TitlesPage,
  type TitlesRequest,
} from '../../ports/index.ts';
import { TITLES } from '../smart/smart-titles.test-support.ts';
import type { TestGrouped } from '../sources/grouped-live.test-support.ts';
import { createIndexEntries } from './index-entries.ts';
import { createSalonEntryTitles, type SalonEntryTitlesDeps } from './entry-titles.ts';
import { setupTitles, type Panel } from './titles.test-support.ts';

const SALON: ServerCapabilities = {
  ...TITLES,
  features: { ...TITLES.features, salonTitles: true },
};
const DAY = 86_400_000;
const indexOf = (n: number): IndexId => `index-${String(n)}` as IndexId;

interface Question {
  readonly n: number;
  readonly request: TitlesRequest;
}

export interface IndexedOptions extends NonNullable<Parameters<typeof setupTitles>[1]> {
  /** Whose index is there. Default: everyone's. */
  readonly indexed?: readonly number[];
  readonly capabilities?: ServerCapabilities | null;
  readonly limits?: SalonEntryTitlesDeps['limits'];
  /** The rails ask the indexes for the entries that no list says. */
  readonly railAsks?: boolean;
  readonly pages?: SalonEntryTitlesDeps['pages'];
}

/** The rating of a title, here from its name: "Example ★9 (2021)". */
const ratingOf = (name: string): number => Number(/★(\d)/.exec(name)?.[1] ?? 0);

export async function setupIndexed(
  panels: Readonly<Record<number, Panel>>,
  { indexed, capabilities = SALON, limits, pages, railAsks = false, ...rest }: IndexedOptions = {},
) {
  const have = new Set(indexed ?? Object.keys(panels).map(Number));
  const said = writable(capabilities);
  /** When an account's index was built: another one than 1. */
  const built = new Map<number, number>();
  const indexesOf = (t: TestGrouped) => ({
    refOf: (id: AccountId) => {
      const n = t.number(id);
      return have.has(n) ? { indexId: indexOf(n), builtAt: built.get(n) ?? 1 } : null;
    },
  });
  const s = await setupTitles(panels, {
    ...rest,
    ...(railAsks
      ? {
          byIndex: (kind, t, rail) =>
            createIndexEntries(kind, {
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
  /** How long each answer takes, and what it is instead of titles. */
  const answer: { ms: (n: number) => number; status: (n: number) => number | undefined } = {
    ms: () => 20,
    status: () => undefined,
  };

  function titlesOf(n: number, request: TitlesRequest): TitlesPage {
    const { kind, where, alsoIn = [], unsaid, alsoMarkedAdult, excludeCategoryIds } = request;
    const categories = s.rails[kind].categories(t.id(n));
    const rows = Object.entries(s.panels[n] ?? {}).flatMap(([, list], at) => {
      const category = categories[at];
      const id = String(at + 1);
      const themes: readonly ThemeId[] = category?.about?.themes ?? [];
      const byName = themes.flatMap((theme): readonly GenreId[] => GENRES_OF[kind][theme] ?? []);
      return list.map((one, place) => {
        const title =
          typeof one === 'string' ? { id: String((at + 1) * 1_000 + place + 1), name: one } : one;
        const { year = itemTitleOf(title.name).year ?? category?.about?.years[0] } = title;
        const langTags: LangTag[] = [...(category?.langTags ?? []), ...(title.langTags ?? [])];
        return {
          category: id,
          genres: title.genre === undefined ? byName : [title.genre],
          year,
          item: {
            ...{ kind, id: title.id, name: title.name },
            ...itemTitleOf(title.name),
            addedAt: (title.added ?? 0) * DAY,
            categoryIds: [id],
            ...(title.adult === true ? { adult: true } : {}),
            langTags,
          },
        };
      });
    });
    const found = rows
      .filter(({ category, genres, year, item }) => {
        if (excludeCategoryIds.includes(category)) return false;
        if (item.adult === true && !request.includeAdultItems) return false;
        if (alsoIn.includes(category)) return true;
        if (alsoMarkedAdult === true && item.adult === true) return true;
        if (where === null) return false;
        const { genres: wanted, languages, ratingMin = 0, yearFrom = 0, yearTo = 9_999 } = where;
        if (ratingOf(item.name) < ratingMin) return false;
        const needsYear = where.yearFrom !== undefined || where.yearTo !== undefined;
        if (needsYear && (year === undefined || year < yearFrom || year > yearTo)) return false;
        if (unsaid === true && item.langTags.length > 0) return false;
        if (
          languages !== undefined &&
          !item.langTags.some((tag) => tag !== 'other' && languages.includes(tag))
        )
          return false;
        return wanted === undefined || genres.some((genre) => wanted.includes(genre));
      })
      .sort((a, b) => b.item.addedAt - a.item.addedAt);
    const { offset, limit } = request;
    const items = found.slice(offset, offset + limit).map(({ item }) => item);
    const counts: Partial<Record<GenreId, number>> = {};
    for (const genre of found.flatMap(({ genres }) => genres)) {
      counts[genre] = (counts[genre] ?? 0) + 1;
    }
    const said = request.countGenres === true ? { genres: counts } : {};
    return { items, total: found.length, builtAt: 1, ...said };
  }

  async function titles(
    indexId: IndexId,
    request: TitlesRequest,
    signal?: AbortSignal,
  ): Promise<TitlesPage> {
    const n = Number(indexId.slice('index-'.length));
    questions.push({ n, request });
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
    return titlesOf(n, request);
  }

  const cards = createSalonEntryTitles({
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
    have,
    built,
    questions,
    answer,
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
