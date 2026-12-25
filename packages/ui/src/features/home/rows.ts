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
import type {
  ContinueItem,
  EveningChannel,
  HomeChannel,
  HomeLastChannel,
  HomeRecord,
  HomeRow,
  UpNextCard,
} from './types.ts';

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

/** The row "Continue" holds this many cards at most (US-40 AC4). */
const CONTINUE_LIMIT = 20;

/** The next episode of a series, not something begun. */
export const isNext = (item: ContinueItem): item is UpNextCard => 'last' in item;

/** When a card's film or series was watched last: a next episode has its series' date (J1). */
const watchedAt = (item: ContinueItem): number =>
  isNext(item) ? item.last.updatedAt : item.updatedAt;

/** What Home had when it drew its rows for this visit. */
export interface Drawn {
  /** The card that stood first. */
  readonly first: ItemKey | undefined;
  /** The next episodes known by then. */
  readonly next: ReadonlySet<ItemKey>;
}

/**
 * The row "Continue" (J1; 05 §4.5 item 1): one list by date, the last thing watched first, 20 cards at
 * most. A next episode known only after Home drew its rows comes after the first card until the next
 * visit, wherever its date would put it: nothing moves under a finger, and it isn't hidden before the
 * row's start.
 */
export function continueList(
  begun: readonly HomeRecord<Progress>[],
  next: readonly UpNextCard[],
  drawn: Drawn | null = null,
): readonly ContinueItem[] {
  const list = [...begun, ...next]
    .sort((a, b) => watchedAt(b) - watchedAt(a))
    .slice(0, CONTINUE_LIMIT);
  if (drawn === null) return list;
  const late = (item: ContinueItem): boolean => isNext(item) && !drawn.next.has(item.key);
  const first = list.findIndex((item) => cardKey(item) === drawn.first);
  const before = list.slice(0, Math.max(0, first));
  if (!before.some(late)) return list;
  return [
    ...before.filter((item) => !late(item)),
    ...list.slice(first, first + 1),
    ...before.filter(late),
    ...list.slice(first + 1),
  ];
}

/** The items of one of Home's rows; none when Home hasn't the row. */
export function itemsIn<Id extends HomeRow['id']>(
  rows: readonly HomeRow[],
  id: Id,
): Extract<HomeRow, { readonly id: Id }>['items'] {
  type Row = Extract<HomeRow, { readonly id: Id }>;
  const row = rows.find((each): each is Row => each.id === id);
  // Both sides are this row's: the compiler can't follow the union of rows by its ID.
  return (row?.items ?? NO_ITEMS) as Row['items'];
}

const NO_ITEMS: readonly never[] = [];

/** A channel as its programmes are asked for: its first source's. Null for a damaged record. */
export function eveningChannel(channel: HomeChannel | HomeLastChannel): EveningChannel | null {
  if ('sources' in channel) {
    const { itemKey, item, accountId } = channel.sources[0];
    return { key: itemKey, item, accountId };
  }
  const item = summaryOf(channel);
  if (item === null) return null;
  const { itemKey: key, accountId } = channel;
  return accountId === undefined ? { key, item } : { key, item, accountId };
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

/** What a card of the row "Continue" says and shows (UI-14; 05 §2.16, §4.5): facts, worded by the card. */
export interface CardFacts {
  /** The film's or the series' name: an episode's place is said beside it. */
  readonly title: string;
  readonly place?: { readonly season: number; readonly episode: number };
  /** How far something begun has got, 0–1, when its length is known. */
  readonly share?: number;
  /** What is left of it, or of a next episode the whole, in ms: "ends at 22:06". */
  readonly leftMs?: number;
  readonly durationMs?: number;
  readonly year?: number;
  /** 05 §2.14's order: the backdrop, else the poster, else the ornament. */
  readonly backdrop?: string;
  readonly poster?: string;
}

export function cardFacts(item: ContinueItem): CardFacts {
  const facts: Mutable<CardFacts> = { title: '' };
  if (isNext(item)) {
    const { season, number, durationSec } = item.action.episode;
    facts.title = item.title;
    facts.place = { season, episode: number };
    if (item.share !== undefined) facts.share = item.share;
    if (durationSec !== undefined && durationSec > 0) {
      facts.leftMs = durationSec * 1000 * (1 - (item.share ?? 0));
    }
    if (item.last.snapshot.backdrop !== undefined) facts.backdrop = item.last.snapshot.backdrop;
    if (item.image !== undefined) facts.poster = item.image;
    return facts;
  }
  const { share, leftMs } = continueFacts(item);
  facts.title = titleOf(item);
  if (item.season !== undefined && item.episode !== undefined) {
    facts.place = { season: item.season, episode: item.episode };
    // "Series Title · S02E04", as the player saves an episode: its place is said apart.
    const code = ` · ${episodeCode(facts.place)}`;
    if (facts.title.endsWith(code)) facts.title = facts.title.slice(0, -code.length);
  }
  if (share !== undefined) facts.share = share;
  if (leftMs !== undefined && share !== undefined) {
    facts.leftMs = leftMs;
    facts.durationMs = item.positionSec * 1000 + leftMs;
  }
  const year = item.kind === 'movie' ? summaryOf(item)?.year : undefined;
  if (year !== undefined) facts.year = year;
  if (item.snapshot.backdrop !== undefined) facts.backdrop = item.snapshot.backdrop;
  if (item.snapshot.image !== undefined) facts.poster = item.snapshot.image;
  return facts;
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
 * `nameOf`: the title a card shows, when it isn't the record's own.
 */
export function twinsOf<Item extends HomeItem>(
  items: readonly Item[],
  nameOf: (item: Item) => string = cardTitle,
): ReadonlySet<ItemKey> {
  /** Each title's first account, null once a second one has it. */
  const accounts = new Map<string, AccountId | null>();
  let twins = false;
  const wordsOf = (item: Item): string => nameOf(item).trim().toLocaleLowerCase();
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
