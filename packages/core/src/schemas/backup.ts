// The export file (US-41, LIB-08; 03 §5.4; ADR-0007 §8): the format `salon-export`, version 1.
// One set of schemas for both directions: the export passes each stored record through the schema
// its import uses, so a file Salon wrote is never one Salon refuses.
// - What a record can't do without (its key, its kind, its dates, its position) is checked, and a
//   file where it is wrong is refused whole. What only dresses a record (a picture, a container, a
//   tag this build doesn't know) is dropped, as it is from a provider's list; texts are cut.
// - Every field is picked by name: an unknown one, `__proto__` included, goes nowhere.
// - A record marked deleted is left out: version 1 carries what the household has, not what it
//   removed. The number goes up only when an older reader would misread or lose something.
// - The settings stay unread here: their owners check their own values. So do the pictures' secrets
//   and the accounts' addresses (app/library/backup-*.ts).
import * as v from 'valibot';
import {
  CATALOGUE_KINDS,
  ITEM_KINDS,
  LANG_TAGS,
  SORT_ORDERS,
  SOURCE_TYPES,
  parseItemKey,
  parseLibraryKey,
  splitItemKey,
  type CatalogueKind,
  type CategoryPref,
  type Favourite,
  type ItemKey,
  type ItemKind,
  type ItemPrefs,
  type ItemSnapshot,
  type LangTag,
  type LibraryKey,
  type Progress,
  type ProgressKind,
  type SortOrder,
  type SourcePrefs,
  type TrackChoice,
} from '../domain/index.ts';
import { isProviderId } from '../sources/xtream/values.ts';
import { SourceSecretsSchema } from './companion.ts';

export const BACKUP_FORMAT = 'salon-export';
export const BACKUP_VERSION = 1;
/** 5 MB (03 §5.4): the largest file taken in, and the largest one written. */
export const BACKUP_MAX_BYTES = 5 * 1024 * 1024;
/** Records of one list. 5 MB holds fewer: a guard, like {@link BACKUP_MAX_ACCOUNTS}. */
export const BACKUP_MAX_RECORDS = 40_000;
export const BACKUP_MAX_ACCOUNTS = 100;

/** `xtream:` + the longest host name + the longest ID, with room. */
const MAX_KEY = 400;
/** A text a screen shows is cut here. */
const MAX_SHOWN = 500;
/** An image address longer than this is dropped (`readImageUrl`'s own limit). */
const MAX_ADDRESS = 2048;
const MAX_IDS = 50;
/** Seconds, seasons, channel numbers. */
const MAX_NUMBER = 1e9;
/** The last date JavaScript has. */
const MAX_TIME = 8.64e15;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Fields = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Math.abs(value) <= MAX_NUMBER;

/** At most {@link MAX_SHOWN} characters, never half of a pair. */
function cut(text: string): string {
  if (text.length <= MAX_SHOWN) return text;
  const last = text.charCodeAt(MAX_SHOWN - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_SHOWN - 1 : MAX_SHOWN);
}

const record = v.custom<Fields>(isRecord);
const time = v.pipe(v.number(), v.minValue(0), v.maxValue(MAX_TIME));
const shown = v.pipe(v.string(), v.transform(cut));
const libraryKey = v.custom<LibraryKey>(
  (raw) => typeof raw === 'string' && raw.length <= MAX_KEY && parseLibraryKey(raw) !== null,
);
const itemKey = v.custom<ItemKey>(
  (raw) =>
    typeof raw === 'string' &&
    raw.length <= MAX_KEY &&
    parseItemKey(raw) !== null &&
    // It ends a stream's address: what an Xtream ID is made of, and nothing else.
    isProviderId(splitItemKey(raw)?.providerId ?? ''),
);

/** A file extension, as the sources give it: it ends a stream's address. */
const CONTAINER = /^[a-z0-9]{1,10}$/;
/** An http(s) address with no user name in front of its host. */
const ADDRESS = /^https?:\/\/[^/?#@\\\s]+(?:[/?#]|$)/i;

/** A snapshot's known fields, each kept only when it is one; null without a title. */
function snapshotOf(raw: Fields): ItemSnapshot | null {
  const { title, name, image, backdrop, year, num, seriesId, durationSec, container } = raw;
  const { categoryIds, langTags, adult } = raw;
  if (typeof title !== 'string') return null;
  const isAddress = (value: unknown): value is string =>
    typeof value === 'string' && value.length <= MAX_ADDRESS && ADDRESS.test(value);
  const isId = (value: unknown): value is string => typeof value === 'string' && value.length <= 64;
  const out: Mutable<ItemSnapshot> = { title: cut(title) };
  if (typeof name === 'string') out.name = cut(name);
  if (isAddress(image)) out.image = image;
  if (isAddress(backdrop)) out.backdrop = backdrop;
  if (isNumber(year)) out.year = year;
  if (isNumber(num)) out.num = num;
  if (typeof seriesId === 'string' && isProviderId(seriesId)) out.seriesId = seriesId;
  if (isNumber(durationSec) && durationSec > 0) out.durationSec = durationSec;
  if (typeof container === 'string' && CONTAINER.test(container)) out.container = container;
  if (Array.isArray(categoryIds)) out.categoryIds = categoryIds.filter(isId).slice(0, MAX_IDS);
  if (Array.isArray(langTags)) {
    out.langTags = langTags
      .filter((tag): tag is LangTag => isOneOf(LANG_TAGS, tag))
      .slice(0, MAX_IDS);
  }
  if (typeof adult === 'boolean') out.adult = adult;
  return out;
}

const snapshot = v.pipe(
  record,
  v.rawTransform(({ dataset, addIssue, NEVER }): ItemSnapshot => {
    const clean = snapshotOf(dataset.value);
    if (clean !== null) return clean;
    addIssue({ message: 'no title' });
    return NEVER;
  }),
);

/** The key's library, when the key names `kind`; null otherwise. */
function libraryOf(key: ItemKey, kind: ItemKind): LibraryKey | null {
  const parts = splitItemKey(key);
  return parts?.kind === kind ? parts.libraryKey : null;
}

const BackupFavouriteSchema = v.pipe(
  v.object({
    itemKey,
    kind: v.picklist(ITEM_KINDS),
    addedAt: time,
    updatedAt: time,
    snapshot,
    deletedAt: v.exactOptional(v.unknown()),
  }),
  v.rawTransform(({ dataset, addIssue, NEVER }): Favourite | null => {
    const { deletedAt, ...rest } = dataset.value;
    const library = libraryOf(rest.itemKey, rest.kind);
    if (library === null) {
      addIssue({ message: 'the key names another kind' });
      return NEVER;
    }
    return deletedAt === undefined ? { ...rest, libraryKey: library } : null;
  }),
);

const PROGRESS_KINDS: readonly [ProgressKind, ProgressKind] = ['movie', 'episode'];

const BackupProgressSchema = v.pipe(
  v.object({
    itemKey,
    kind: v.picklist(PROGRESS_KINDS),
    positionSec: v.pipe(v.number(), v.minValue(0), v.maxValue(MAX_NUMBER)),
    watched: v.boolean(),
    updatedAt: time,
    snapshot,
    durationSec: v.exactOptional(v.unknown()),
    seriesId: v.exactOptional(v.unknown()),
    season: v.exactOptional(v.unknown()),
    episode: v.exactOptional(v.unknown()),
    deletedAt: v.exactOptional(v.unknown()),
  }),
  v.rawTransform(({ dataset, addIssue, NEVER }): Progress | null => {
    const { deletedAt, durationSec, seriesId, season, episode, ...rest } = dataset.value;
    const library = libraryOf(rest.itemKey, rest.kind);
    if (library === null) {
      addIssue({ message: 'the key names another kind' });
      return NEVER;
    }
    const out: Mutable<Progress> = { ...rest, libraryKey: library };
    if (isNumber(durationSec) && durationSec > 0) out.durationSec = durationSec;
    if (typeof seriesId === 'string' && isProviderId(seriesId)) out.seriesId = seriesId;
    if (isNumber(season)) out.season = season;
    if (isNumber(episode)) out.episode = episode;
    return deletedAt === undefined ? out : null;
  }),
);

const BackupCategoryPrefSchema = v.pipe(
  v.object({
    libraryKey,
    kind: v.picklist(CATALOGUE_KINDS),
    categoryId: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    visibility: v.picklist(['show', 'hide']),
    nameSnapshot: shown,
    updatedAt: time,
    deletedAt: v.exactOptional(v.unknown()),
  }),
  v.transform(({ deletedAt, ...rest }): CategoryPref | null =>
    deletedAt === undefined ? { ...rest, reason: 'user' } : null,
  ),
);

/** The sort of each section, an order this build doesn't know left out. */
function sortOf(raw: Fields): Partial<Record<CatalogueKind, SortOrder>> {
  const out: Partial<Record<CatalogueKind, SortOrder>> = {};
  for (const kind of CATALOGUE_KINDS) {
    const order = raw[kind];
    if (isOneOf(SORT_ORDERS, order)) out[kind] = order;
  }
  return out;
}

/** Without "Show adult categories": a file never opens them on another screen (US-49). */
export type BackupSourcePrefs = Omit<SourcePrefs, 'showAdult'>;

const BackupSourcePrefsSchema = v.pipe(
  v.object({
    libraryKey,
    contentLanguages: v.exactOptional(
      v.object({ fr: v.boolean(), ar: v.boolean(), en: v.boolean(), sub: v.boolean() }),
    ),
    sort: v.exactOptional(v.pipe(record, v.transform(sortOf)), {}),
    updatedAt: time,
    deletedAt: v.exactOptional(v.unknown()),
  }),
  v.transform(({ deletedAt, ...rest }): BackupSourcePrefs | null =>
    deletedAt === undefined ? rest : null,
  ),
);

const track = v.pipe(
  v.object({
    index: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_NUMBER)),
    lang: v.exactOptional(shown),
    label: v.exactOptional(shown),
  }),
  v.transform((choice): TrackChoice => choice),
);

const BackupItemPrefsSchema = v.pipe(
  v.object({
    itemKey,
    audioTrack: v.exactOptional(track),
    /** null: the person turned the subtitles off (US-44 AC1). */
    textTrack: v.exactOptional(v.nullable(track)),
    updatedAt: time,
    deletedAt: v.exactOptional(v.unknown()),
  }),
  v.transform(({ deletedAt, ...rest }): ItemPrefs | null =>
    deletedAt === undefined ? rest : null,
  ),
);

/** One setting: the value is its owner's to check. */
export const BackupSettingSchema = v.object({ value: v.unknown(), updatedAt: time });

/** The config and the secrets go through the login form's own checks after this. */
const BackupAccountSchema = v.object({
  sourceType: v.picklist(SOURCE_TYPES),
  nickname: shown,
  config: v.unknown(),
  secrets: SourceSecretsSchema,
  /** Another server's, when a replaced account kept its library (US-08). */
  libraryKey: v.exactOptional(libraryKey),
});

/** A list whose records are read one by one, each with its schema of {@link BACKUP_ROWS}. */
const rows = v.exactOptional(v.pipe(v.array(v.unknown()), v.maxLength(BACKUP_MAX_RECORDS)), []);

/** One record of each list: null for one marked deleted. */
export const BACKUP_ROWS = {
  favourites: BackupFavouriteSchema,
  progress: BackupProgressSchema,
  categoryPrefs: BackupCategoryPrefSchema,
  sourcePrefs: BackupSourcePrefsSchema,
  itemPrefs: BackupItemPrefsSchema,
};

/**
 * A file of version 1 but for its records, which are too many for one go on a TV. `app` (who wrote
 * it) is for a person to read. `settings` is as it came: only the settings this build knows are
 * looked up in it.
 */
export const BackupFileSchema = v.object({
  format: v.literal(BACKUP_FORMAT),
  schemaVersion: v.literal(BACKUP_VERSION),
  exportedAt: v.pipe(
    v.string(),
    v.isoTimestamp(),
    v.transform((text) => Date.parse(text)),
    time,
  ),
  favourites: rows,
  progress: rows,
  categoryPrefs: rows,
  sourcePrefs: rows,
  itemPrefs: rows,
  settings: v.exactOptional(record, {}),
  accounts: v.exactOptional(
    v.pipe(v.array(BackupAccountSchema), v.maxLength(BACKUP_MAX_ACCOUNTS)),
    [],
  ),
});

/** The file once its records are read too. */
export interface BackupFile extends Omit<
  v.InferOutput<typeof BackupFileSchema>,
  keyof typeof BACKUP_ROWS
> {
  readonly favourites: readonly Favourite[];
  readonly progress: readonly Progress[];
  readonly categoryPrefs: readonly CategoryPref[];
  readonly sourcePrefs: readonly BackupSourcePrefs[];
  readonly itemPrefs: readonly ItemPrefs[];
}
export type BackupAccount = v.InferOutput<typeof BackupAccountSchema>;
