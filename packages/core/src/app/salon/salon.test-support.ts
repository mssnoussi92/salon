// Helpers for the specs of Salon's own list (US-72), imported by tests only. Invented names (ADR-0001).
//
// An account here is what the rail gets of one: its lists with what the real reader says of their names,
// each judged by the real rule under its library's choices.
import {
  categoryKeyOf,
  categoryNameSnapshot,
  MATCHING_RULES,
  type AccountId,
  type CatalogueKind,
  type Category,
  type CategoryMatchKey,
  type CategoryPref,
  type CategoryVisibility,
  type ContentLanguageSelection,
  type LibraryKey,
  type SalonCategoryId,
} from '../../domain/index.ts';
import { createCategoryReader } from '../../domain/salon/tagger.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { categoriesShown, isAdult } from '../sources/shown.ts';
import type { SalonAccount } from './entries.ts';
import type { SalonEntry, SalonRail } from './types.ts';

export const ALL_ON: ContentLanguageSelection = { fr: true, ar: true, en: true, sub: true };

export interface TestList {
  readonly name: string;
  /** By its place in the account when absent. */
  readonly id?: string;
  /** The provider's mark. */
  readonly adult?: boolean;
  /** What the household said of it by hand. */
  readonly by?: CategoryVisibility;
  /** Nobody has read its name yet. */
  readonly unread?: boolean;
}

export interface TestAccount {
  readonly lists: readonly (string | TestList)[];
  readonly shows?: Partial<ContentLanguageSelection>;
  readonly showAdult?: boolean;
}

const read = await createCategoryReader().load();

/** The account `n`, on its own server. */
export function accountOf(kind: CatalogueKind, n: number, account: TestAccount): SalonAccount {
  const { lists, shows, showAdult = false } = account;
  const at = String(n);
  const libraryKey = `lib-${at}` as LibraryKey;
  const given = lists.map((one, index) => ({
    id: String(index + 1),
    ...(typeof one === 'string' ? { name: one } : one),
  }));
  const categories = given.flatMap(({ id, name, adult, unread }): Category[] => {
    const plain: Category = {
      id,
      kind,
      name,
      langTags: [],
      ...(adult === undefined ? {} : { adult }),
    };
    return unread === true ? [plain] : [...read([plain])];
  });
  const overrides = given.flatMap(({ id, name, by }): CategoryPref[] =>
    by === undefined
      ? []
      : [
          {
            libraryKey,
            kind,
            categoryId: id,
            nameSnapshot: categoryNameSnapshot(name),
            visibility: by,
            reason: 'user',
            updatedAt: 1,
          },
        ],
  );
  const selection = { ...ALL_ON, ...shows };
  const state: ContentLanguageState = {
    libraryKey,
    loaded: true,
    selection,
    showAdult,
    overrides: { live: [], movie: [], series: [], [kind]: overrides },
  };
  const isShown = categoriesShown(state, kind, categories);
  return {
    accountId: `account-${at}` as AccountId,
    libraryKey,
    shows: selection,
    categories: categories.map((category) => {
      let key: CategoryMatchKey | null | undefined;
      return {
        category,
        // Made when it is asked for, once, as ../sources/account-categories.ts does.
        get key() {
          key ??= categoryKeyOf({ ...category, adult: isAdult(category) }, MATCHING_RULES);
          return key;
        },
        visible: isShown(category),
      };
    }),
  };
}

type Entries = Pick<SalonRail, 'blocks' | 'yearsByLanguage' | 'adult'>;

/** The rows of the rail, in order: without the years by language, which aren't rows of it. */
export const entriesOn = ({ blocks, adult }: Entries): readonly SalonEntry[] => [
  ...blocks.flatMap(({ entries }) => entries),
  ...(adult === null ? [] : [adult]),
];

export const idsOn = (rail: Entries): readonly SalonCategoryId[] =>
  entriesOn(rail).map(({ category }) => category.id);

export function entryOn(rail: Entries, id: string): SalonEntry {
  const all = [...entriesOn(rail), ...rail.yearsByLanguage];
  const found = all.find(({ category }) => category.id === id);
  if (found === undefined) throw new Error(`no entry ${id} among ${idsOn(rail).join(', ')}`);
  return found;
}

/** The names of an entry's lists, in order. */
export const namesIn = (rail: Entries, id: string): readonly string[] =>
  (entryOn(rail, id).lists?.members ?? []).map(({ category }) => category.name);
