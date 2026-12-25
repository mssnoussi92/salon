// Category lists and one category's items as domain objects (CORE-04b; 03 §3.4.1, §3.4.2;
// ADR-0004 §3; research §2.3, §2.7). One entry at a time: an entry that isn't an object, has no
// usable ID or name, or repeats an ID is a broken item, which the caller skips and counts
// (`DATA_PARTIAL` in the log); it never breaks a list. Fields outside the domain model
// (`direct_source`, `custom_sid`, …) are never read, and on a device neither are `genre` and `tmdb`.
import {
  channelTitleOf,
  itemTitleOf,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type OperationId,
} from '../../domain/index.ts';
import type { SourceDeps } from '../../ports/index.ts';
import { accountBlockFailure } from './account.ts';
import { notXtream } from './answer.ts';
import {
  fieldsOf,
  firstOf,
  readCount,
  readEpochMs,
  readFlag,
  readId,
  readImageUrl,
  readNumber,
  readText,
  readYear,
  type Fields,
} from './values.ts';

type MutableItem = { -readonly [K in keyof ItemSummary]: ItemSummary[K] };

const INDEX_KEY = /^\d+$/;

/**
 * The entries of a JSON array, or of an object keyed `"0"`, `"1"`, `"5"`… (PHP's `json_encode` of
 * an array with gaps), in key order; `{}` has none. Anything else → undefined.
 */
export function indexedEntries(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) return value as readonly unknown[];
  const fields = fieldsOf(value);
  if (fields === undefined) return undefined;
  const keys = Object.keys(fields);
  if (!keys.every((key) => INDEX_KEY.test(key))) return undefined;
  // Integer-like keys enumerate in ascending order (ES2015 property order).
  return keys.map((key) => fields[key]);
}

/**
 * The entries of a list answer ({@link indexedEntries}). An object with `user_info` is the account
 * block (AUTH_REFUSED, ACCOUNT_EXPIRED, ACCOUNT_DISABLED); anything else is NOT_XTREAM.
 */
export function listEntries(value: unknown, op: OperationId): readonly unknown[] {
  const fields = Array.isArray(value) ? undefined : fieldsOf(value);
  if (fields !== undefined && 'user_info' in fields) throw accountBlockFailure(fields, op);
  const entries = indexedEntries(value);
  if (entries === undefined) throw notXtream(op, 'shape');
  return entries;
}

/** `container_extension`: a short lowercase word (`mkv`, `mp4`); it ends a stream URL. */
const CONTAINER = /^[a-z0-9]{1,10}$/;

/** A container extension in lower case (`MKV` → `mkv`); undefined when it can't end a URL. */
export function readContainer(value: unknown): string | undefined {
  const container = readText(value)?.toLowerCase();
  return container !== undefined && CONTAINER.test(container) ? container : undefined;
}

/** The field that holds an item's ID, and its image, per kind (research §2.3). */
const ID_FIELD: Readonly<Record<CatalogueKind, string>> = {
  live: 'stream_id',
  movie: 'stream_id',
  series: 'series_id',
};
const IMAGE_FIELD: Readonly<Record<CatalogueKind, string>> = {
  live: 'stream_icon',
  movie: 'stream_icon',
  series: 'cover',
};

/**
 * One category list entry, or undefined when it is broken. `order` is its place among the kept
 * entries: the panel's order is the default (research §2.7, providers curate it). `adult` is the
 * panel's `is_adult` flag only; the keyword rule is the domain's (US-49 AC1). `langTags` stays `[]`
 * for the classifier (CORE-18a), which runs in the data worker.
 */
export function readCategory(
  kind: CatalogueKind,
  entry: unknown,
  order: number,
): Category | undefined {
  const fields = fieldsOf(entry);
  const id = readId(fields?.['category_id']);
  const name = readText(fields?.['category_name']);
  if (fields === undefined || id === undefined || name === undefined) return undefined;
  const parentId = readId(fields['parent_id']);
  const category = {
    kind,
    id,
    name,
    order,
    adult: readFlag(fields['is_adult']) === true,
    langTags: [],
  };
  // parent_id 0 (or the category itself) is the root.
  return parentId === undefined || parentId === '0' || parentId === id
    ? category
    : { ...category, parentId };
}

/** The kept categories, in panel order, and how many entries were skipped (broken or repeated). */
export function readCategories(
  kind: CatalogueKind,
  entries: readonly unknown[],
): { readonly categories: Category[]; readonly skipped: number } {
  const categories: Category[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const category = readCategory(kind, entry, categories.length);
    if (category === undefined || seen.has(category.id)) continue;
    seen.add(category.id);
    categories.push(category);
  }
  return { categories, skipped: entries.length - categories.length };
}

/** `rating` out of 10, else `rating_5based` doubled; 0 is "no rating" on Xtream panels. */
export function readRating(fields: Fields): number | undefined {
  const outOfTen = readNumber(fields['rating']);
  if (outOfTen !== undefined && outOfTen > 0 && outOfTen <= 10) return outOfTen;
  const outOfFive = readNumber(fields['rating_5based']);
  return outOfFive !== undefined && outOfFive > 0 && outOfFive <= 5
    ? Math.round(outOfFive * 20) / 10
    : undefined;
}

/** TMDB's numbers are `int32` (its public documentation of a film's, read on 2026-12-25). */
const MAX_TMDB_ID = 2 ** 31 - 1;

/**
 * `tmdb`: a whole number from 1 on, as a number or as its digits. A panel writes `""`, `null`, `0` or
 * `"0"` for a title without one. Anything else says nothing either: a fraction, a word, an address, or
 * IMDb's number (`tt…`). Whether it is this title's is the match's to say (CMP-06 §3).
 */
function readTmdbId(value: unknown): number | undefined {
  const id = readCount(value);
  return id !== undefined && id > 0 && id <= MAX_TMDB_ID ? id : undefined;
}

/**
 * The category asked for first (none for a detail's own item or the server's whole list), then
 * the item's own `category_id` and `category_ids` (XUI), as strings without repeats.
 */
function readCategoryIds(fields: Fields, categoryId: string | undefined): string[] {
  // A set keeps the order, and one title may be in a great many categories.
  const ids = new Set(categoryId === undefined ? [] : [categoryId]);
  const add = (value: unknown): void => {
    const id = readId(value);
    if (id !== undefined) ids.add(id);
  };
  add(fields['category_id']);
  const more = fields['category_ids'];
  if (Array.isArray(more)) more.forEach(add);
  return [...ids];
}

function addLiveFields(item: MutableItem, fields: Fields): void {
  const num = readCount(fields['num']);
  if (num !== undefined) item.num = num;
  const epgChannelId = readText(fields['epg_channel_id']);
  if (epgChannelId !== undefined) item.epgChannelId = epgChannelId;
  const archiveDays = readCount(fields['tv_archive_duration']);
  if (readFlag(fields['tv_archive']) === true && archiveDays !== undefined && archiveDays > 0) {
    item.archiveDays = archiveDays;
  }
}

function addTitleFields(item: MutableItem, fields: Fields, role: SourceDeps['role']): void {
  // Duplicate fields in a fixed order (03 §3.4.2): `year`, then `releaseDate`, then `release_date`.
  const given = firstOf(readYear, [fields['year'], fields['releaseDate'], fields['release_date']]);
  const { title, year } = itemTitleOf(item.name, given, readText(fields['title']));
  item.title = title;
  if (year !== undefined) item.year = year;
  const rating = readRating(fields);
  if (rating !== undefined) item.rating = rating;
  if (role !== 'server') return;
  const genre = readText(fields['genre']);
  if (genre !== undefined) item.genre = genre;
  const tmdbId = readTmdbId(fields['tmdb']);
  if (tmdbId !== undefined) item.tmdbId = tmdbId;
}

/**
 * One item of a category, or undefined when it is broken. `categoryId` is the category asked for;
 * undefined for a detail's own item and for the server's whole list (`listAllItems`).
 * `secrets` are the account's credentials: an image URL holding one is dropped (03 §3.4.2).
 *
 * `name` is the raw name. `title` is it for a channel, without the marks around it (CHORE-NAMES-20);
 * for a film or a series it is the clean title (US-29b) of the provider's own `title`, else of the
 * name, and `year` is the provider's, else the one in brackets there. Series take `addedAt` from
 * `added`, else `last_modified` (the newest episode). A film's or a series' `genre`, as the list
 * writes it, and its TMDB number are for the home server alone (US-64, CMP-06): no device's list or
 * cache grows by them.
 */
export function readItem(
  kind: CatalogueKind,
  entry: unknown,
  categoryId: string | undefined,
  secrets: readonly string[],
  role: SourceDeps['role'] = 'device',
): ItemSummary | undefined {
  const fields = fieldsOf(entry);
  const id = readId(fields?.[ID_FIELD[kind]]);
  const name = readText(fields?.['name']) ?? readText(fields?.['title']);
  if (fields === undefined || id === undefined || name === undefined) return undefined;
  const item: MutableItem = {
    kind,
    id,
    name,
    title: kind === 'live' ? channelTitleOf(name) : name,
    categoryIds: readCategoryIds(fields, categoryId),
  };
  const image = readImageUrl(fields[IMAGE_FIELD[kind]], secrets);
  if (image !== undefined) item.image = image;
  const added = kind === 'series' ? [fields['added'], fields['last_modified']] : [fields['added']];
  const addedAt = firstOf(readEpochMs, added);
  if (addedAt !== undefined) item.addedAt = addedAt;
  const adult = readFlag(fields['is_adult']);
  if (adult !== undefined) item.adult = adult;
  if (kind === 'live') {
    addLiveFields(item, fields);
  } else {
    addTitleFields(item, fields, role);
  }
  if (kind === 'movie') {
    const container = readContainer(fields['container_extension']);
    if (container !== undefined) item.container = container;
  }
  return item;
}
