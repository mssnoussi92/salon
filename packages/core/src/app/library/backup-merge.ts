// An import's merge (US-41 AC2; docs/briefs/US-41.md §3): the file fills what is missing, the newest
// date wins, nothing is ever removed. Pure: each function answers the record to store, or null when
// what is there stays, so the same file twice stores nothing the second time.
import {
  CATALOGUE_KINDS,
  DEFAULT_CONTENT_LANGUAGES,
  type CatalogueKind,
  type CategoryPref,
  type ContentLanguageSelection,
  type Favourite,
  type ItemPrefs,
  type ItemSnapshot,
  type Progress,
  type SortOrder,
  type SourcePrefs,
  type Tombstoned,
} from '../../domain/index.ts';
import type { BackupSourcePrefs } from '../../schemas/index.ts';
import { keepPlace } from './records.ts';

/** Two devices' clocks agree when they are this close. */
export const CLOCK_TOLERANCE_MS = 10 * 60 * 1000;

/** The file's dates, by this device's clock. */
export interface FileDates {
  /** The file is from this device's future: its dates compare with none here. */
  readonly apart: boolean;
  /** `date` as it is stored for a record that had none here: never in the future. */
  readonly at: (date: number) => number;
  /** The file's `date` is newer than the one here, and can be believed. */
  readonly beats: (date: number, here: number) => boolean;
}

/**
 * A date after the file's own `exportedAt`, or after now, comes from a clock that was wrong: it
 * fills a gap and wins over nothing. When the whole file is from the future, every date is moved
 * back by the difference, so the records keep their order.
 */
export function fileDates(exportedAt: number, now: number): FileDates {
  const ahead = exportedAt - now;
  const apart = ahead > CLOCK_TOLERANCE_MS;
  const latest = Math.min(exportedAt, now);
  return {
    apart,
    at: (date) => Math.max(0, apart ? Math.min(date, exportedAt) - ahead : Math.min(date, latest)),
    beats: (date, here) => !apart && date <= latest && date > here,
  };
}

const isLive = (record: Tombstoned | undefined): boolean =>
  record !== undefined && record.deletedAt === undefined;

export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** Joined: one that is here stays as it is; one removed here comes back in its old place. */
export function mergeFavourite(
  here: Favourite | undefined,
  file: Favourite,
  dates: FileDates,
): Favourite | null {
  if (isLive(here)) return null;
  return { ...file, addedAt: dates.at(file.addedAt), updatedAt: dates.at(file.updatedAt) };
}

/**
 * `file` with what only this device knows: the pictures (an export may have left them out), the year
 * (a file made before CORE-20 has none for an episode) and the adult mark, as at any other write.
 */
function keepKnown(file: ItemSnapshot, here: ItemSnapshot): ItemSnapshot {
  const { image, backdrop, year, adult } = here;
  return {
    ...(image === undefined ? {} : { image }),
    ...(backdrop === undefined ? {} : { backdrop }),
    ...(year === undefined ? {} : { year }),
    ...file,
    ...(adult === true ? { adult } : {}),
  };
}

/** The newest position; one removed here comes back. */
export function mergeProgress(
  here: Progress | undefined,
  file: Progress,
  dates: FileDates,
): Progress | null {
  if (here === undefined || !isLive(here)) {
    return { ...file, updatedAt: dates.at(file.updatedAt) };
  }
  if (!dates.beats(file.updatedAt, here.updatedAt)) return null;
  const same =
    file.positionSec === here.positionSec &&
    file.durationSec === here.durationSec &&
    file.watched === here.watched;
  if (same) return null;
  return keepPlace({ ...file, snapshot: keepKnown(file.snapshot, here.snapshot) }, here);
}

/** The newest choice, a tick taken back here included: that is a choice too. */
export function mergeCategoryPref(
  here: CategoryPref | undefined,
  file: CategoryPref,
  dates: FileDates,
): CategoryPref | null {
  if (here === undefined) return { ...file, updatedAt: dates.at(file.updatedAt) };
  if (!dates.beats(file.updatedAt, here.updatedAt)) return null;
  return isLive(here) && here.visibility === file.visibility ? null : file;
}

/** The newest choice of the sound and of the subtitles of one item. */
export function mergeItemPrefs(
  here: ItemPrefs | undefined,
  file: ItemPrefs,
  dates: FileDates,
): ItemPrefs | null {
  if (here === undefined) return { ...file, updatedAt: dates.at(file.updatedAt) };
  if (!dates.beats(file.updatedAt, here.updatedAt)) return null;
  const choices = ({ audioTrack, textTrack }: ItemPrefs): unknown => [
    audioTrack ?? 0,
    textTrack === undefined ? 0 : textTrack,
  ];
  return isLive(here) && sameValue(choices(here), choices(file)) ? null : file;
}

/** A choice narrower than the four switches on, which the first step saves untouched. */
const narrower = (
  languages: ContentLanguageSelection | undefined,
): ContentLanguageSelection | undefined =>
  languages === undefined || sameValue(languages, ordered(DEFAULT_CONTENT_LANGUAGES))
    ? undefined
    : languages;

const ordered = ({ fr, ar, en, sub }: ContentLanguageSelection): ContentLanguageSelection => ({
  fr,
  ar,
  en,
  sub,
});

/**
 * The server's languages and sorts, each on its own. Four languages on is what nobody chose, or what
 * nobody can tell from it, so it gives way to a narrower choice whatever the dates. "Show adult
 * categories" stays this device's: off on a server it didn't know.
 */
export function mergeSourcePrefs(
  stored: SourcePrefs | undefined,
  file: BackupSourcePrefs,
  dates: FileDates,
): SourcePrefs | null {
  const here = isLive(stored) ? stored : undefined;
  const newer = here === undefined || dates.beats(file.updatedAt, here.updatedAt);
  const pick = <T>(mine: T | undefined, theirs: T | undefined): T | undefined =>
    mine === undefined || (newer && theirs !== undefined) ? (theirs ?? mine) : mine;

  const mine = here?.contentLanguages === undefined ? undefined : ordered(here.contentLanguages);
  const theirs = file.contentLanguages === undefined ? undefined : ordered(file.contentLanguages);
  const contentLanguages = pick(narrower(mine), narrower(theirs)) ?? mine ?? theirs;
  const sort: Partial<Record<CatalogueKind, SortOrder>> = {};
  for (const kind of CATALOGUE_KINDS) {
    const order = pick(here?.sort[kind], file.sort[kind]);
    if (order !== undefined) sort[kind] = order;
  }
  const sortHere = CATALOGUE_KINDS.map((kind) => here?.sort[kind]);
  const sortNow = CATALOGUE_KINDS.map((kind) => sort[kind]);
  if (here !== undefined && sameValue(mine, contentLanguages) && sameValue(sortHere, sortNow)) {
    return null;
  }
  return {
    libraryKey: file.libraryKey,
    ...(contentLanguages === undefined ? {} : { contentLanguages }),
    sort,
    showAdult: here?.showAdult ?? false,
    updatedAt: Math.max(here?.updatedAt ?? 0, dates.at(file.updatedAt)),
  };
}
