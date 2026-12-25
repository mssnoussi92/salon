// What a library record may hold (ADR-0007 §2; US-08 AC5; 03 §5.2). The repository stores a
// fresh copy of each record it is given, built field by field from the frozen shapes, so a field
// it doesn't know (a URL, a credential a caller passed by mistake) never reaches storage. An image
// URL the redactor would change (a stream path, a credential parameter, user info) is dropped:
// the source already drops credentialed images (03 §3.4.2), this is the second net.
import {
  CATALOGUE_KINDS,
  LANG_TAGS,
  SORT_ORDERS,
  type CatalogueKind,
  type ContentLanguageSelection,
  type ItemSnapshot,
  type Progress,
  type SortOrder,
  type TrackChoice,
} from '../../domain/index.ts';
import type { Redactor } from '../../ports/index.ts';
import { createRedactor } from '../diagnostics/redactor.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isText = (value: unknown): value is string => typeof value === 'string';

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** The pattern rules only (no exact secrets): stream paths, credential parameters, user info. */
let patterns: Redactor | undefined;

/** True when the redactor's pattern rules would leave `text` as it is. */
function isCredentialFree(text: string): boolean {
  // Made at first use: no call at module level, so a bundle that doesn't use it drops it.
  if (patterns === undefined) patterns = createRedactor();
  return patterns.redact(text) === text;
}

/** A copy of an item snapshot with only its known fields; null without a title. */
export function cleanSnapshot(value: unknown): ItemSnapshot | null {
  if (!isRecord(value) || !isText(value.title)) return null;
  const out: Mutable<ItemSnapshot> = { title: value.title };
  const { name, image, backdrop, year, num, seriesId, durationSec, container } = value;
  const { categoryIds, langTags, adult } = value;
  if (isText(name)) out.name = name;
  if (isText(image) && isCredentialFree(image)) out.image = image;
  if (isText(backdrop) && isCredentialFree(backdrop)) out.backdrop = backdrop;
  if (isFiniteNumber(year)) out.year = year;
  if (isFiniteNumber(num)) out.num = num;
  if (isText(seriesId)) out.seriesId = seriesId;
  if (isFiniteNumber(durationSec) && durationSec > 0) out.durationSec = durationSec;
  if (isText(container)) out.container = container;
  if (Array.isArray(categoryIds)) out.categoryIds = categoryIds.filter(isText);
  if (Array.isArray(langTags)) out.langTags = langTags.filter((tag) => isOneOf(LANG_TAGS, tag));
  if (typeof adult === 'boolean') out.adult = adult;
  return out;
}

/**
 * `next` with what the record it replaces knows and an item may not say: the backdrop, which only a
 * page has (CORE-11e), and the adult mark, which another account may have given before it went away
 * (ADR-0020 §10.3). The player saves a position every few seconds from an item that has neither.
 */
export const keepKnown = (
  next: ItemSnapshot,
  { backdrop, adult }: Partial<ItemSnapshot> = {},
): ItemSnapshot => ({
  ...(backdrop === undefined ? {} : { backdrop }),
  ...next,
  ...(adult === true ? { adult } : {}),
});

/**
 * `next` with the place of its episode from the record it replaces, when it doesn't say it: the
 * series' details could not be read this time (CORE-20), and one key is one episode.
 */
export const keepPlace = <T extends Pick<Progress, 'season' | 'episode'>>(
  next: T,
  before: Pick<Progress, 'season' | 'episode'> | undefined,
): T =>
  next.season !== undefined || before?.season === undefined || before.episode === undefined
    ? next
    : { ...next, season: before.season, episode: before.episode };

/** A track choice (ADR-0019 §6); null when it isn't one. */
export function cleanTrack(value: unknown): TrackChoice | null {
  if (!isRecord(value)) return null;
  const { index, lang, label } = value;
  if (!isFiniteNumber(index) || !Number.isInteger(index) || index < 0) return null;
  const out: Mutable<TrackChoice> = { index };
  if (isText(lang)) out.lang = lang;
  if (isText(label)) out.label = label;
  return out;
}

/** The four switches (ADR-0019 §3); null when one isn't a boolean. */
export function cleanLanguages(value: unknown): ContentLanguageSelection | null {
  if (!isRecord(value)) return null;
  const { fr, ar, en, sub } = value;
  if (
    typeof fr !== 'boolean' ||
    typeof ar !== 'boolean' ||
    typeof en !== 'boolean' ||
    typeof sub !== 'boolean'
  ) {
    return null;
  }
  return { fr, ar, en, sub };
}

/** The sort choice per kind (US-26 AC3); null when a key or a value is unknown. */
export function cleanSort(value: unknown): Partial<Record<CatalogueKind, SortOrder>> | null {
  if (!isRecord(value)) return null;
  const out: Partial<Record<CatalogueKind, SortOrder>> = {};
  for (const [kind, order] of Object.entries(value)) {
    if (!isOneOf(CATALOGUE_KINDS, kind) || !isOneOf(SORT_ORDERS, order)) return null;
    out[kind] = order;
  }
  return out;
}
