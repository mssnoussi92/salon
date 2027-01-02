// The smart categories that a device keeps (US-64; core/app/smart/DESIGN.md §2, §8): the setting
// `smart.categories`, read from the device's own store and from a backup file (US-41), which carries
// it among its settings. Whoever wrote it may be a newer Salon.
// - A filter with a condition that this build doesn't know is refused, not read without it: "films in
//   4K, 7 and more" must not become "7 and more". So the objects are strict here, and a new condition
//   needs no new `v`.
// - One wrong smart category goes alone: the others stay.
// - What the household chose about Salon's own list (US-72) is in the same setting. A view or an order
//   that can't be read is left out alone, as if nobody had chosen.
import * as v from 'valibot';
import {
  ARAB_REGIONS,
  GENRE_IDS,
  LANG_TAGS,
  parsePersonId,
  PRESET_IDS,
  SALON_VIEWS,
  salonCategoryOf,
  TITLE_ORIGINS,
  TRACK_LANGS,
  type PersonId,
  type SmartCategories,
  type SmartCategory,
  type SmartLanguage,
  type TrackLang,
} from '../domain/index.ts';

/** What a setting may hold: 20 long filters are 200 KB, where a usual one is 100 bytes. */
export const SMART_LIMITS = {
  own: 20,
  home: 2,
  name: 60,
  leaveOut: 50,
  categoryName: 200,
} as const;

/** What a filter may ask for, in the order of the tags. */
export const SMART_LANGUAGES = LANG_TAGS.filter((tag): tag is SmartLanguage => tag !== 'other');

const wholeBetween = (least: number, most: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(least), v.maxValue(most));
const year = wholeBetween(1900, 2100);
const ratingMin = wholeBetween(1, 9);

/**
 * An empty list would be a condition that no title meets: nobody means it. One check for all of it: a
 * request from outside can hold 10,000 wrong ones.
 */
const oneOrMore = <T extends string>(all: readonly T[]) =>
  v.custom<T[]>(
    (list) =>
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= all.length &&
      list.every((one) => all.includes(one as T)),
  );

const YearsSchema = v.union([
  v.strictObject({ last: wholeBetween(0, 50) }),
  v.pipe(
    v.strictObject({ from: v.exactOptional(year), to: v.exactOptional(year) }),
    v.check(
      ({ from, to }) =>
        (from !== undefined || to !== undefined) &&
        (from === undefined || to === undefined || from <= to),
    ),
  ),
]);

export const SmartFilterSchema = v.strictObject({
  v: v.literal(1),
  kind: v.picklist(['movie', 'series']),
  ratingMin: v.exactOptional(ratingMin),
  years: v.exactOptional(YearsSchema),
  languages: v.exactOptional(oneOrMore(SMART_LANGUAGES)),
  genres: v.exactOptional(oneOrMore(GENRE_IDS)),
  leaveOut: v.exactOptional(
    v.pipe(
      v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(SMART_LIMITS.categoryName))),
      v.maxLength(SMART_LIMITS.leaveOut),
    ),
  ),
});

/** The filters that are on a whole rail: the `where` of `ShelvesRequestSchema` (./companion.ts). */
export const RailWhereSchema = v.strictObject({
  ratingMin: v.exactOptional(ratingMin),
  languages: v.exactOptional(oneOrMore(SMART_LANGUAGES)),
  genres: v.exactOptional(oneOrMore(GENRE_IDS)),
});

/** An ID of ours by its shape; whose it is, the home server says. */
export const PersonIdSchema = v.custom<PersonId>(
  (raw) => typeof raw === 'string' && parsePersonId(raw) !== null,
);

/** What one index is asked: the `where` of `TitlesRequestSchema` (./companion.ts). */
export const SmartWhereSchema = v.pipe(
  v.strictObject({
    ...RailWhereSchema.entries,
    yearFrom: v.exactOptional(year),
    yearTo: v.exactOptional(year),
    origins: v.exactOptional(oneOrMore(TITLE_ORIGINS)),
    regions: v.exactOptional(oneOrMore(ARAB_REGIONS)),
    undated: v.exactOptional(v.literal(true)),
    person: v.exactOptional(PersonIdSchema),
  }),
  v.check(
    ({ undated, yearFrom, yearTo }) =>
      undated === undefined || (yearFrom === undefined && yearTo === undefined),
  ),
);

const SmartCategorySchema = v.object({
  id: v.pipe(v.string(), v.regex(/^own-[a-z0-9]{1,40}$/)),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(SMART_LIMITS.name)),
  filter: SmartFilterSchema,
});

const isPresetId = (id: string): boolean => PRESET_IDS.some((preset) => preset === id);
/** Of a preset, or of an entry of Salon's own list. */
const isEntryId = (id: string): id is SmartCategories['hidden'][number] =>
  isPresetId(id) || salonCategoryOf(id) !== undefined;

/** The three languages of a list, each once; one that it doesn't have comes after them. */
function inOrder(list: unknown): readonly TrackLang[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const known = TRACK_LANGS.filter((language) => list.includes(language));
  if (known.length === 0) return undefined;
  known.sort((a, b) => list.indexOf(a) - list.indexOf(b));
  return [...known, ...TRACK_LANGS.filter((language) => !known.includes(language))];
}

/** What can be read of the list, each ID once, the first 20. */
function readable(list: readonly unknown[]): SmartCategory[] {
  const byId = new Map<string, SmartCategory>();
  for (const entry of list) {
    const { success, output } = v.safeParse(SmartCategorySchema, entry);
    if (success && !byId.has(output.id)) byId.set(output.id, output);
  }
  return [...byId.values()].slice(0, SMART_LIMITS.own);
}

/** The whole setting. An entry that this build doesn't have, and a row of nothing, are left out. */
export const SmartCategoriesSchema = v.pipe(
  v.object({
    own: v.array(v.unknown()),
    hidden: v.array(v.string()),
    home: v.exactOptional(v.array(v.string())),
    view: v.optional(v.unknown()),
    languages: v.optional(v.unknown()),
  }),
  v.transform((given): SmartCategories => {
    const { home } = given;
    const kept = readable(given.own);
    const isThere = (id: string): boolean => isPresetId(id) || kept.some((one) => one.id === id);
    const view = SALON_VIEWS.find((one) => one === given.view);
    const languages = inOrder(given.languages);
    return {
      own: kept,
      hidden: [...new Set(given.hidden.filter(isEntryId))],
      ...(home === undefined ? {} : { home: home.filter(isThere).slice(0, SMART_LIMITS.home) }),
      ...(view === undefined ? {} : { view }),
      ...(languages === undefined ? {} : { languages }),
    };
  }),
);
