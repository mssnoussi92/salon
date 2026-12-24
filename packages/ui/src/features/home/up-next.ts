// Home's Up next row (US-34 AC2; 05 §4.5): one card per series, the episode its page's main button
// plays (US-34 AC1, `continueSeries`), next to Continue watching without repeating it.
// - Which series: the library's last episode per series (CORE-11b `lastEpisodes`), newest first,
//   at most UP_NEXT_LIMIT, the visibility rule applied. A series whose last episode is a Continue
//   watching card is left out at once: its next episode is that card (US-34 AC1 row 1).
// - Which episode: the series' details (one `seriesDetail` per series, the repository's 24 h cache,
//   in the background lane) and the library's records give the main button's action. A series is
//   left out when it has no episode, when every episode is watched ("Watch again" is the page's,
//   not Up next), or when its episode is already a Continue watching card: no episode shows twice
//   on Home. An episode in progress that Continue watching no longer holds (past its 20) shows here
//   with its bar.
// - The details are kept by the feature (UpNextMemory), so Back to Home draws the row at once; each
//   is read again when older than UP_NEXT_FRESH_MS, or when the repository says it changed. A read
//   that fails leaves the series out until the next visit, or keeps the copy already known.
// - Under All accounts (US-69 AC3; ADR-0020 §10.1) the records are every taking-part account's, and
//   each series' details come from the account its card plays from. Listening to another account
//   keeps its session open, so Home does so only once that account gave a copy older than 24 h,
//   which its repository then reads again behind.
import type { AccountsLibrary, CatalogueService } from '@salon/core/app';
import {
  itemKeyOf,
  progressShare,
  splitItemKey,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type Progress,
  type SeriesDetail,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type Clock,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
import { shownText } from '../movie-detail/meta.ts';
import { codeOf, continueSeries, episodeItem } from '../series-detail/episodes.ts';
import type { HomeRecord, UpNextCard, UpNextMemory } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** At most this many series (05 §4.5 caps Continue watching at 20; Up next follows it). */
export const UP_NEXT_LIMIT = 20;
/** A series' details known for this long are not read again for Up next. */
export const UP_NEXT_FRESH_MS = 10 * 60_000;

/** A series Up next looks at: its key, its provider ID and its episode played last. */
export interface UpNextSeries {
  readonly key: ItemKey;
  readonly seriesId: string;
  readonly last: HomeRecord<Progress>;
}

/**
 * The series Up next shows a card for, if their details allow it: newest first, at most
 * {@link UP_NEXT_LIMIT}, without those whose last episode is a Continue watching card.
 */
export function upNextSeries(
  lastEpisodes: readonly HomeRecord<Progress>[],
  continueWatching: readonly Progress[],
): readonly UpNextSeries[] {
  const shown = new Set(continueWatching.map((record) => record.itemKey));
  const series: UpNextSeries[] = [];
  for (const last of lastEpisodes) {
    if (series.length === UP_NEXT_LIMIT) break;
    const seriesId = last.seriesId ?? last.snapshot.seriesId;
    if (seriesId === undefined || seriesId === '' || shown.has(last.itemKey)) continue;
    series.push({ key: itemKeyOf(last.libraryKey, 'series', seriesId), seriesId, last });
  }
  return series;
}

/** Two lists name the same series with the same last episodes. */
function sameSeries(a: readonly UpNextSeries[], b: readonly UpNextSeries[]): boolean {
  return a.length === b.length && a.every((s, i) => s.key === b[i]?.key && s.last === b[i]?.last);
}

/**
 * The series' title: the details' own, else the episode record's ("Series Title · S02E04", as the
 * series page plays an episode) without its code.
 */
function seriesTitleOf(last: Progress, detail: SeriesDetail): string {
  const own = shownText(detail.summary?.title) ?? shownText(detail.summary?.name);
  if (own !== undefined) return own;
  const id = splitItemKey(last.itemKey)?.providerId;
  const played: Episode | undefined = detail.episodes.find((episode) => episode.id === id);
  const title = last.snapshot.title;
  if (played === undefined) return title;
  const code = ` · ${codeOf(played)}`;
  return title.endsWith(code) && title.length > code.length ? title.slice(0, -code.length) : title;
}

/**
 * The series as the player's episode needs it (`episodeItem`): the record's category facts first,
 * as its Continue watching card has them (the visibility rule and the chips), then the details'. The
 * year too: the record's is that of the list its series was opened from.
 */
function seriesItemOf(series: UpNextSeries, detail: SeriesDetail, title: string): ItemSummary {
  const { snapshot } = series.last;
  const summary = detail.summary;
  const item: Mutable<ItemSummary> = {
    kind: 'series',
    id: series.seriesId,
    name: title,
    title,
    categoryIds: snapshot.categoryIds ?? summary?.categoryIds ?? [],
  };
  const image = snapshot.image ?? summary?.image;
  if (image !== undefined) item.image = image;
  const year = snapshot.year ?? summary?.year;
  if (year !== undefined) item.year = year;
  if (snapshot.adult === true || summary?.adult === true) item.adult = true;
  return item;
}

/**
 * One series' card from its details, or null when Up next has nothing for it: no episode, every
 * episode watched, or its episode already a Continue watching card (`shown`).
 */
export function upNextCardOf(
  series: UpNextSeries,
  detail: SeriesDetail,
  shown: ReadonlySet<ItemKey>,
  progressOf: (itemKey: ItemKey) => Progress | undefined,
): UpNextCard | null {
  const { libraryKey } = series.last;
  const action = continueSeries(detail, libraryKey, progressOf);
  if (action === null || action.kind === 'again') return null;
  const episodeKey = itemKeyOf(libraryKey, 'episode', action.episode.id);
  if (shown.has(episodeKey)) return null;
  const title = seriesTitleOf(series.last, detail);
  const seriesItem = seriesItemOf(series, detail, title);
  const card: Mutable<UpNextCard> = {
    key: series.key,
    seriesId: series.seriesId,
    title,
    last: series.last,
    action,
    item: episodeItem(seriesItem, action.episode),
    episodeKey,
  };
  if (seriesItem.image !== undefined) card.image = seriesItem.image;
  if (action.kind === 'resume') {
    const record = progressOf(episodeKey);
    const share = progressShare(
      action.atSec,
      record?.durationSec ?? record?.snapshot.durationSec ?? action.episode.durationSec,
    );
    if (share !== undefined) card.share = share;
  }
  return card;
}

/** Two card lists draw the same: a badge that moved elsewhere renders nothing. */
function sameCards(a: readonly UpNextCard[], b: readonly UpNextCard[]): boolean {
  return (
    a.length === b.length &&
    a.every((card, i) => {
      const other = b[i];
      return (
        other !== undefined &&
        card.key === other.key &&
        card.episodeKey === other.episodeKey &&
        card.last === other.last &&
        card.title === other.title &&
        card.image === other.image &&
        card.action.kind === other.action.kind &&
        card.action.episode === other.action.episode &&
        card.share === other.share
      );
    })
  );
}

/** A catalogue as Up next reads it. */
type UpNextCatalogue = Pick<CatalogueService, 'seriesDetail' | 'onRevalidated'>;

/** The records Up next reads: a LibraryService's, or every taking-part account's (CORE-11c). */
type UpNextLibrary = Pick<AccountsLibrary, 'badges' | 'progressOf'> & {
  readonly [Row in 'lastEpisodes' | 'continueWatching']: ReadableStore<
    readonly HomeRecord<Progress>[]
  >;
};

export interface UpNextDeps {
  readonly library: UpNextLibrary;
  /**
   * The catalogue of the account a series' card plays from, the same object at each call; undefined
   * when there is none, and the series has no card.
   */
  readonly catalogueOf: (last: HomeRecord<Progress>) => UpNextCatalogue | undefined;
  /** Listened to from the start: the account in use's, whose session is open anyway. */
  readonly listenTo?: UpNextCatalogue | undefined;
  readonly clock: Pick<Clock, 'monotonic'>;
  readonly memory: UpNextMemory;
}

export interface UpNext {
  /** The cards, newest series first (05 §4.5); a new value only when one would draw differently. */
  readonly cards: ReadableStore<readonly UpNextCard[]>;
  /** Every series' details are known or failed: Home can draw its rows without Up next moving them. */
  readonly settled: ReadableStore<boolean>;
  dispose(): void;
}

const NO_CARDS: readonly UpNextCard[] = [];

/** Up next for Home's model: the cards, and the details read for them. */
export function createUpNext(deps: UpNextDeps): UpNext {
  const { library, catalogueOf, clock, memory } = deps;
  const series = derived(
    [library.lastEpisodes, library.continueWatching],
    ([last, continueWatching]) => upNextSeries(last, continueWatching),
    sameSeries,
  );
  /** Bumped when a read ends: the cards and `settled` look again. */
  const reads = writable(0);
  /** The series whose details failed with nothing known: left out until the next visit. */
  const failed = new Set<ItemKey>();
  const reading = new Set<ItemKey>();
  const stops: Unsubscribe[] = [];
  const heard = new Set<UpNextCatalogue>();
  let disposed = false;

  /** Reads a series again when its catalogue says its details changed. */
  function listen(catalogue: UpNextCatalogue): void {
    if (disposed || heard.has(catalogue)) return;
    heard.add(catalogue);
    stops.push(
      catalogue.onRevalidated(({ ref, changed }) => {
        if (!changed || ref.store !== 'series-detail') return;
        const one = series
          .get()
          .find((s) => s.seriesId === ref.id && catalogueOf(s.last) === catalogue);
        if (one !== undefined) read(one);
      }),
    );
  }

  function read(one: UpNextSeries): void {
    const catalogue = catalogueOf(one.last);
    if (catalogue === undefined || reading.has(one.key)) return;
    reading.add(one.key);
    const done = (): void => {
      reading.delete(one.key);
      if (!disposed) reads.update((n) => n + 1);
    };
    catalogue.seriesDetail(one.seriesId, { priority: 'background' }).then(
      (cached) => {
        memory.details.set(one.key, { detail: cached.data, readAt: clock.monotonic() });
        failed.delete(one.key);
        if (cached.stale) listen(catalogue);
        done();
      },
      () => {
        if (!memory.details.has(one.key)) failed.add(one.key);
        done();
      },
    );
  }

  /** Reads what isn't known, or known for too long; forgets what no series needs any more. */
  function refresh(list: readonly UpNextSeries[]): void {
    const now = clock.monotonic();
    for (const one of list) {
      const known = memory.details.get(one.key);
      const fresh = known !== undefined && now - known.readAt < UP_NEXT_FRESH_MS;
      if (!fresh && !failed.has(one.key)) read(one);
    }
    // Bounded: twice the row's series, so a series that leaves the row for a moment keeps its copy.
    if (memory.details.size > 2 * UP_NEXT_LIMIT) {
      const wanted = new Set(list.map((one) => one.key));
      for (const key of [...memory.details.keys()]) {
        if (!wanted.has(key)) memory.details.delete(key);
      }
    }
  }

  stops.push(series.subscribe(refresh));
  refresh(series.get());
  if (deps.listenTo !== undefined) listen(deps.listenTo);

  const cards = derived(
    [series, library.continueWatching, library.badges, reads],
    ([list, continueWatching]) => {
      if (list.length === 0) return NO_CARDS;
      const shown = new Set(continueWatching.map((record) => record.itemKey));
      const progressOf = (key: ItemKey): Progress | undefined => library.progressOf(key);
      const found: UpNextCard[] = [];
      for (const one of list) {
        const known = memory.details.get(one.key);
        const card =
          known === undefined ? null : upNextCardOf(one, known.detail, shown, progressOf);
        if (card !== null) found.push(card);
      }
      return found.length === 0 ? NO_CARDS : found;
    },
    sameCards,
  );

  const settled = derived([series, reads], ([list]) =>
    list.every(
      (one) =>
        memory.details.has(one.key) || failed.has(one.key) || catalogueOf(one.last) === undefined,
    ),
  );

  return {
    cards,
    settled,
    dispose() {
      disposed = true;
      for (const stop of stops.splice(0)) stop();
    },
  };
}
