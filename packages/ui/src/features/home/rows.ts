// Home's rows and cards from the library's records (US-16; 05 §4.5, §4.18). Pure: the model builds
// the rows with them, the tiles word them. Everything comes from the saved details (name, poster,
// duration), so Home loads no category to draw its rows (US-16 AC4). What a card says of a record goes
// through `summaryOf`: a film or a series saved before clean titles is cleaned there (US-29b). Its
// rules weigh 5.5 KB, so the player and Live TV take nothing from this file.
import { itemOfRecord, type GroupedChannel } from '@salon/core/app';
import {
  languageChips,
  progressShare,
  type AccountId,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type LanguageChip,
  type LibrarySnapshot,
  type Progress,
} from '@salon/core/domain';
import { cleanSaved, takenOff } from '../browse/raw-name.ts';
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

/** Each record's item, read once: a record is never changed, a new one takes its place. */
const items = new WeakMap<LibrarySnapshot, ItemSummary | null>();

/**
 * The ItemSummary a card, a PlayContext or a detail page needs, from a record's saved details: the
 * provider ID is the last part of the ItemKey. A film or a series saved before clean titles has its
 * title cleaned here, not in the library ({@link cleanSaved}). Null for a key that isn't one (a
 * damaged record), which Home then can't open.
 */
export function summaryOf(record: LibrarySnapshot): ItemSummary | null {
  let item = items.get(record);
  if (item === undefined) {
    const saved = itemOfRecord(record);
    item = saved === null ? null : cleanSaved(saved);
    items.set(record, item);
  }
  return item;
}

/** The title a record's card shows; a damaged record's as it was saved. */
export const titleOf = (record: LibrarySnapshot): string =>
  summaryOf(record)?.title ?? record.snapshot.title;

/**
 * The chips at a card's top-start corner: all of a record's, since Home mixes categories (05 §4.18),
 * with the marks of its own name, which a record saved before them doesn't have among its tags.
 */
export function chipsOf(record: LibrarySnapshot): readonly LanguageChip[] {
  const item = summaryOf(record);
  const marks = item === null ? [] : takenOff(item).langTags;
  return languageChips([...(record.snapshot.langTags ?? []), ...marks]);
}

/** What a Continue watching card shows besides its poster and title (05 §4.5): facts, worded by the tile. */
export interface ContinueFacts {
  /** The progress bar's width, 0–1, when the duration is known. */
  readonly share?: number;
  /** What is left to watch, in ms, when the duration is known: "32 min left". */
  readonly leftMs?: number;
  /** An episode's place, "S02E04", when its title doesn't end in it: the player's does. */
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
    const place = { season: record.season, episode: record.episode };
    if (!record.snapshot.title.endsWith(episodeCode(place))) facts.episode = place;
  }
  return facts;
}

/** "S02E04": two digits at least, the same in every interface language (05 §4.5). */
export function episodeCode(place: { readonly season: number; readonly episode: number }): string {
  return codeOf({ season: place.season, number: place.episode });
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

/** The title any card shows. */
function cardTitle(item: HomeItem): string {
  if ('sources' in item) return item.sources[0].item.title;
  return 'last' in item ? item.title : titleOf(item);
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
  const wordsOf = (item: HomeItem): string => cardTitle(item).trim().toLocaleLowerCase();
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
