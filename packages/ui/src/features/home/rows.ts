// Home's rows and cards from the library's records (US-16; 05 §4.5, §4.18). Pure: the model builds
// the rows with them, the tiles word them. Everything comes from the saved details (name, poster,
// duration), so Home loads no category to draw its rows (US-16 AC4).
import { savedNameOf, type GroupedChannel } from '@salon/core/app';
import {
  languageChips,
  progressShare,
  splitItemKey,
  type AccountId,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LanguageChip,
  type LibrarySnapshot,
  type Progress,
} from '@salon/core/domain';
import type { ZapEntry } from '@salon/core/ports';
import { codeOf } from '../series-detail/episodes.ts';
import type { HomeChannel, HomeRecord, HomeRow, UpNextCard } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The rows in 05 §4.5's order, the empty ones left out (US-16 AC2, 05 §4.15.2). The library's
 * lists are already filtered by the visibility rule (US-16 AC5) and hold the active host's records
 * only (AC4), or every taking-part account's under All accounts (US-69 AC3); Up next's cards come
 * from them (up-next.ts).
 */
export function homeRows(
  continueWatching: readonly HomeRecord<Progress>[],
  upNext: readonly UpNextCard[],
  channels: readonly HomeChannel[],
  movies: readonly HomeRecord<Favourite>[],
  series: readonly HomeRecord<Favourite>[],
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

/** A favourite channel of several accounts, from its sources (All accounts), not a record. */
export const isGrouped = (channel: HomeChannel): channel is GroupedChannel => 'sources' in channel;

/** A card of any row. */
export type HomeItem = HomeRow['items'][number];

/** A card's key in its rail: its record's; Up next's is its series', a channel's its first source's. */
export function cardKey(item: HomeItem): ItemKey {
  if ('sources' in item) return item.sources[0].itemKey;
  return 'key' in item ? item.key : item.itemKey;
}

/** The account a card opens or plays from under All accounts; undefined with one account's Home. */
export function accountOf(item: HomeItem): AccountId | undefined {
  if ('sources' in item) return item.sources[0].accountId;
  return 'last' in item ? item.last.accountId : item.accountId;
}

/** The title a card shows. */
function titleOf(item: HomeItem): string {
  if ('sources' in item) return item.sources[0].item.title;
  return 'last' in item ? item.title : item.snapshot.title;
}

const NO_CARDS: ReadonlySet<ItemKey> = new Set();

/**
 * The cards of a row whose title another account's card of the row has too (05 §4.5): each names
 * its account on its second line, so two servers' copies of one film can be told apart. Two cards
 * of one account are left as they are: its name would tell nothing. None with one account's Home.
 */
export function twinsOf(items: readonly HomeItem[]): ReadonlySet<ItemKey> {
  /** Each title's first account, null once a second one has it. */
  const accounts = new Map<string, AccountId | null>();
  let twins = false;
  const wordsOf = (item: HomeItem): string => titleOf(item).trim().toLocaleLowerCase();
  for (const item of items) {
    const account = accountOf(item);
    if (account === undefined) return NO_CARDS;
    const words = wordsOf(item);
    const first = accounts.get(words);
    if (first === undefined) accounts.set(words, account);
    else if (first !== account) {
      accounts.set(words, null);
      twins = true;
    }
  }
  if (!twins) return NO_CARDS;
  return new Set(items.filter((item) => accounts.get(wordsOf(item)) === null).map(cardKey));
}
