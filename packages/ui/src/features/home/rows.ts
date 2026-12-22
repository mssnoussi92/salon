// Home's rows and cards from the library's records (US-16; 05 §4.5, §4.18). Pure: the model builds
// the rows with them, the tiles word them. Everything comes from the saved details (name, poster,
// duration), so Home loads no category to draw its rows (US-16 AC4).
import { savedNameOf } from '@salon/core/app';
import {
  languageChips,
  progressShare,
  splitItemKey,
  type Favourite,
  type ItemSummary,
  type LanguageChip,
  type LibrarySnapshot,
  type Progress,
} from '@salon/core/domain';
import type { ZapEntry } from '@salon/core/ports';
import { codeOf } from '../series-detail/episodes.ts';
import type { HomeRow, UpNextCard } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The rows in 05 §4.5's order, the empty ones left out (US-16 AC2, 05 §4.15.2). The library's
 * lists are already filtered by the visibility rule (US-16 AC5) and hold the active host's records
 * only (AC4); Up next's cards come from them (up-next.ts).
 */
export function homeRows(
  continueWatching: readonly Progress[],
  upNext: readonly UpNextCard[],
  channels: readonly Favourite[],
  movies: readonly Favourite[],
  series: readonly Favourite[],
): readonly HomeRow[] {
  const rows: HomeRow[] = [];
  if (continueWatching.length > 0) rows.push({ id: 'continue', items: continueWatching });
  if (upNext.length > 0) rows.push({ id: 'upnext', items: upNext });
  if (channels.length > 0) rows.push({ id: 'channels', items: channels });
  if (movies.length > 0) rows.push({ id: 'movies', items: movies });
  if (series.length > 0) rows.push({ id: 'series', items: series });
  return rows;
}

/**
 * Two row lists show the same thing: the same rows, each with the same array. A library change
 * that leaves Home's rows alone (a badge, another kind's favourite) renders nothing.
 */
export function sameRows(a: readonly HomeRow[], b: readonly HomeRow[]): boolean {
  return (
    a.length === b.length && a.every((row, i) => row.id === b[i]?.id && row.items === b[i]?.items)
  );
}

/**
 * The ItemSummary a PlayContext (or a detail page) needs, from a record's saved details: the
 * provider ID is the last part of the ItemKey. Null for a key that isn't one (a damaged record),
 * which Home then can't open.
 */
export function summaryOf(record: LibrarySnapshot): ItemSummary | null {
  const parts = splitItemKey(record.itemKey);
  if (parts === null) return null;
  const { snapshot } = record;
  const item: Mutable<ItemSummary> = {
    kind: record.kind,
    id: parts.providerId,
    name: savedNameOf(snapshot),
    title: snapshot.title,
    categoryIds: snapshot.categoryIds ?? [],
  };
  if (snapshot.year !== undefined) item.year = snapshot.year;
  if (snapshot.image !== undefined) item.image = snapshot.image;
  if (snapshot.container !== undefined) item.container = snapshot.container;
  if (snapshot.num !== undefined) item.num = snapshot.num;
  if (snapshot.adult === true) item.adult = true;
  return item;
}

/** The chips at a card's top-start corner: all of a record's, since Home mixes categories (05 §4.18). */
export function chipsOf(record: LibrarySnapshot): readonly LanguageChip[] {
  return languageChips(record.snapshot.langTags ?? []);
}

/** What a Continue watching card shows besides its poster and title (05 §4.5): facts, worded by the tile. */
export interface ContinueFacts {
  /** The progress bar's width, 0–1, when the duration is known. */
  readonly share?: number;
  /** What is left to watch, in ms, when the duration is known: "32 min left". */
  readonly leftMs?: number;
  /** An episode's place: "S02E04". */
  readonly episode?: { readonly season: number; readonly episode: number };
}

export function continueFacts(record: Progress): ContinueFacts {
  const facts: Mutable<ContinueFacts> = {};
  const duration = record.durationSec ?? record.snapshot.durationSec;
  const share = progressShare(record.positionSec, duration);
  if (share !== undefined && duration !== undefined) {
    facts.share = share;
    facts.leftMs = Math.max(0, duration - record.positionSec) * 1000;
  }
  if (record.kind === 'episode' && record.season !== undefined && record.episode !== undefined) {
    facts.episode = { season: record.season, episode: record.episode };
  }
  return facts;
}

/** "S02E04": two digits at least, the same in every interface language (05 §4.5). */
export function episodeCode(place: { readonly season: number; readonly episode: number }): string {
  return codeOf({ season: place.season, number: place.episode });
}

/**
 * The favourite channels as a zap list (ports `ZapEntry`): what Up and Down walk through once
 * zapping exists (US-20), each with its own category hint, since favourites mix categories
 * (ADR-0019 §6). A record whose key isn't one is left out.
 */
export function zapEntriesOf(channels: readonly Favourite[]): readonly ZapEntry[] {
  const entries: ZapEntry[] = [];
  for (const record of channels) {
    const item = summaryOf(record);
    if (item === null) continue;
    const tags = record.snapshot.langTags;
    entries.push(
      tags === undefined
        ? { itemKey: record.itemKey, item }
        : { itemKey: record.itemKey, item, langHint: tags },
    );
  }
  return entries;
}
