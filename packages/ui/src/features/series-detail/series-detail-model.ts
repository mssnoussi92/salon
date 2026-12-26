// The S13 page's state (US-33; 05 §4.9, §4.14, §4.15; 03 §3.5): framework-free, so its rules are
// tested without a view.
// - The series: what the list knew, handed over in memory, shown at once; a page opened by its
//   path alone (Home's favourites, a reload) shows the detail's own summary when it arrives. The
//   list's fields win, the detail fills what the list lacked, and the title goes with the year (as
//   US-27's film page: `completed`).
// - The details: one `seriesDetail` call through the CatalogueService (cached 24 h by the
//   repository), aborted when the page closes (03 §4.3); a failure is a panel in place of the lists
//   (05 §4.14.1), with Try again. A revalidation that changed the detail swaps it in quietly.
// - The seasons and their episodes come from the detail (AC1). The season shown is the one the
//   user picked, else the season of the next episode to watch (AC3: US-34's `continueSeries`, the
//   CORE-09a rule over the library's progress, CORE-11b), which the main button plays (US-34 AC1)
//   and Home's Up next card too (AC2).
// - An episode plays through the player's launcher (US-42), which takes the stream lease
//   (AGENTS.md rule 4), from its resume point when the library has one. When the main button
//   resumes an episode, Start over plays it from its start (US-40 AC2).
// - ☆ Favourite (US-39 AC1): the series in the library's Favourites (CORE-11b), US-27's switch.
// - ⋯ More's "Remove from Continue watching" (US-40 AC4; 05 §4.5: on TV an episode leaves the row
//   from its series' page): every started episode of the series, from the badge index.
// - Each episode's playability on this device (US-28): US-43's answer for its container and
//   codecs, the badge on its row; read for the rows on screen, again when a failure is learned.
// - Its language chips (US-29a, US-29b; 05 §4.18), all of them, from its own name and from the
//   section's categories, read once in the background (US-27's categories.ts); with a Sub chip and a main episode whose container's
//   subtitles this device can't show, "Subtitles may not show on this device" (US-44 AC9).
import type { BadgeIndex, CatalogueService, OneLibrary } from '@salon/core/app';
import {
  itemKeyOf,
  toAppError,
  type AppError,
  type Episode,
  type ItemKey,
  type ItemSummary,
  type LanguageChip,
  type Progress,
  type SeriesDetail,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type ReadableStore,
  type Unsubscribe,
  type WritableStore,
} from '@salon/core/ports';
import { ACCOUNT_PARAM, accountPath } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { itemLanguages, readCategories } from '../movie-detail/categories.ts';
import { createFavourite, type FavouriteToggle } from '../movie-detail/favourite.ts';
import { completed, takeHandoff } from '../movie-detail/handoff.ts';
import { playabilityReader, type Playable } from '../movie-detail/playability.ts';
import { removeFromContinue, sayRemoved } from '../movie-detail/resume.ts';
import { pageSources, type PageSources } from '../movie-detail/page-sources.ts';
import { pageTitle } from '../movie-detail/title.ts';
import {
  continueSeries,
  episodeItem,
  seasonIndexOf,
  type MainAction,
  type Season,
} from './episodes.ts';
import type { Handoff, SeriesDetailDeps } from './types.ts';

export type DetailState =
  | { readonly s: 'loading' }
  | { readonly s: 'ready'; readonly detail: SeriesDetail }
  | { readonly s: 'failed'; readonly error: AppError };

export interface SeriesDetailModel extends ScreenModel {
  /** The series' provider ID, from the route. */
  readonly id: string;
  /** The series as far as it is known: null until the list's item or the detail's summary. */
  readonly item: ReadableStore<ItemSummary | null>;
  readonly detail: ReadableStore<DetailState>;
  /** The seasons that have episodes, by number (AC1); empty until the detail is there. */
  readonly seasons: ReadableStore<readonly Season[]>;
  /** The season shown: the one picked, else the next episode's (AC3); null with no episodes. */
  readonly season: ReadableStore<number | null>;
  /** The shown season's episodes: one array per season, so the list keeps its identity. */
  readonly episodes: ReadableStore<readonly Episode[]>;
  /** The main button (US-34 AC1); null until the episodes are known, or when there are none. */
  readonly main: ReadableStore<MainAction | null>;
  /** The library's badges (CORE-11b): the episodes' watched tick and progress bar (AC2). */
  readonly badges: ReadableStore<BadgeIndex | null>;
  /** ☆ Favourite (US-39): the series in the library's Favourites, or not. */
  readonly favourite: FavouriteToggle;
  /** Every language chip of the series (US-29a, US-29b; 05 §4.18): its name's, then its categories'. */
  readonly chips: ReadableStore<readonly LanguageChip[]>;
  /**
   * "Subtitles may not show on this device" (US-44 AC9; 05 §4.18): a Sub chip, and the main
   * button's episode in a container whose subtitle tracks this device's engine can't show.
   */
  readonly subtitleNotice: ReadableStore<boolean>;
  /**
   * The series' episodes in progress on the active host (US-40): ⋯ More's "Remove from Continue
   * watching" shows while there is one. Empty until the details and the library are read.
   */
  readonly started: ReadableStore<readonly ItemKey[]>;
  /** Shows a season's episodes (the picker, the focus moving through the season list). */
  selectSeason(number: number): void;
  /** Plays an episode from its resume point, if any; false with no account. */
  play(episode: Episode): boolean;
  /** The main button. */
  playMain(): boolean;
  /** The title's copies in the household's accounts (US-71 AC6); null with one account. */
  readonly sources: PageSources | null;
  /** From the start (US-40 AC2): `episode`, else the main button's; false with nothing to play. */
  startOver(episode?: Episode): boolean;
  /** ⋯ More → "Remove from Continue watching" (AC4): resolves with whether the records went. */
  removeFromContinue(): Promise<boolean>;
  /** The episode's key in the active host's library; null with no active account. */
  badgeKey(episode: Episode): ItemKey | null;
  /**
   * The episode's progress record: the words of a started row ("12:30 of 44:00", US-31 AC2), read
   * for the rows on screen only. Undefined without a library, an account or a record.
   */
  progressOf(episode: Episode): Progress | undefined;
  /**
   * Bumped when the learned failures load or change (US-28 AC3): the rows read `playable` again.
   */
  readonly playability: ReadableStore<number>;
  /**
   * Whether the episode plays on this device (US-28): its row's badge. Read for the rows on screen
   * only; null when the app has no answer.
   */
  playable(episode: Episode): Playable | null;
  /** The episode the focus last held in a season, for the list's entry (05 §5.5). */
  remember(episode: Episode): void;
  /** Where the episode list is entered: the remembered episode, else the next one, else the first. */
  entryIndex(): number;
  /** Loads the details again after a failure. */
  retry(): void;
  /** ‹ Back and the panels' Back: the shell's Back (05 §5.2 row 8). */
  back(): void;
}

/** What Back brings back: the series the list handed over, and the season shown. */
interface Saved {
  readonly item: ItemSummary | null;
  readonly season: number | null;
}

const isSaved = (value: unknown): value is Saved =>
  typeof value === 'object' && value !== null && 'item' in value && 'season' in value;

const NO_SEASONS: readonly Season[] = [];
const NO_EPISODES: readonly Episode[] = [];
const NO_KEYS: readonly ItemKey[] = [];

/** Two key lists name the same episodes in the same order. */
const sameKeys = (a: readonly ItemKey[], b: readonly ItemKey[]): boolean =>
  a.length === b.length && a.every((key, i) => key === b[i]);
const NO_INDEX = { seasons: NO_SEASONS, episodes: new Map<number, readonly Episode[]>() };

function catalogueOf(ctx: AppContext): CatalogueService {
  const { catalogue } = ctx.services;
  if (catalogue === undefined) throw new Error('the composition root gave no CatalogueService');
  return catalogue;
}

/** The library's stores the page reads, or still ones without a library (the page session). */
function libraryStores(library: OneLibrary | undefined): {
  readonly badges: ReadableStore<BadgeIndex | null>;
  readonly loaded: ReadableStore<boolean>;
} {
  if (library === undefined) return { badges: writable(null), loaded: writable(true) };
  return {
    badges: library.badges,
    loaded: derived([library.state], ([state]) => state.loaded),
  };
}

export function createSeriesDetailModel(
  ctx: AppContext,
  deps: SeriesDetailDeps,
  handoff: Handoff,
  params: RouteParams,
): SeriesDetailModel {
  const catalogue = catalogueOf(ctx);
  const { library } = ctx.services;
  const id = params['id'] ?? '';
  const given = writable<ItemSummary | null>(
    takeHandoff(handoff, 'series', id, deps.session.active.get()),
  );
  const detail = writable<DetailState>({ s: 'loading' });
  const item = derived([given, detail], ([list, state]) =>
    completed(list, state.s === 'ready' ? state.detail.summary : undefined),
  );
  const index = derived([detail], ([state]) =>
    state.s === 'ready' ? seasonIndexOf(state.detail) : NO_INDEX,
  );
  const seasons = derived([index], ([known]) => known.seasons);
  const { badges, loaded } = libraryStores(library);

  const keyOf = (episode: Episode): ItemKey | null => {
    const active = deps.session.active.get();
    return active === null ? null : itemKeyOf(active.libraryKey, 'episode', episode.id);
  };
  // The next episode to watch (US-34, the rule Home's Up next shares), worked out again when a
  // badge changes (an episode watched, one started) or once the host's library is read: never per
  // position saved.
  const main = derived([detail, badges, loaded], ([state]) => {
    if (state.s !== 'ready') return null;
    const host = deps.session.active.get()?.libraryKey ?? null;
    return continueSeries(state.detail, host, (key) => library?.progressOf(key));
  });

  // The user's pick (or the one Back brings back); null follows the next episode's season.
  const chosen: WritableStore<number | null> = writable<number | null>(null);
  const season = derived([chosen, index, main], ([pick, known, action]) => {
    if (pick !== null && known.episodes.has(pick)) return pick;
    if (action !== null) return action.episode.season;
    return known.seasons[0]?.number ?? null;
  });
  const episodes = derived([season, index], ([number, known]) =>
    number === null ? NO_EPISODES : (known.episodes.get(number) ?? NO_EPISODES),
  );
  // Per season, the episode the focus last held (its ID): the list is entered there again.
  const lastFocused = new Map<number, string>();

  let running: AbortController | undefined;
  let disposed = false;
  const stops: Unsubscribe[] = [];

  /**
   * `quiet`: a revalidation, which keeps what is shown when it fails. One that comes while a
   * shown load still runs leaves that load to answer (US-27's rule).
   */
  function load(quiet: boolean): void {
    if (quiet && detail.get().s === 'loading') return;
    running?.abort();
    const current = new AbortController();
    running = current;
    if (!quiet) detail.set({ s: 'loading' });
    catalogue.seriesDetail(id, { priority: 'user', signal: current.signal }).then(
      (cached) => {
        if (!current.signal.aborted && !disposed) detail.set({ s: 'ready', detail: cached.data });
      },
      (caught: unknown) => {
        if (current.signal.aborted || disposed || quiet) return;
        detail.set({ s: 'failed', error: toAppError(caught, 'load-detail') });
      },
    );
  }

  stops.push(
    catalogue.onRevalidated(({ ref, changed }) => {
      if (changed && ref.store === 'series-detail' && ref.id === id) load(true);
    }),
  );
  load(false);

  const read = readCategories(catalogue, 'series');
  const languages = itemLanguages(read.categories, item);
  const { tracks } = ctx.services;
  const subtitleNotice = derived(
    [main, languages.tags],
    ([action, tags]) =>
      action !== null && tracks?.subtitlesMayNotShow(action.episode, tags) === true,
  );
  /**
   * The series whichever accounts have it (US-71): one star, and its last episode, played on another
   * account, comes to this one's library once the episodes are read.
   */
  const title = pageTitle(ctx, { kind: 'series', id, active: deps.session.active, item });
  if (title !== null) {
    const episodesRead = (state: DetailState): void => {
      if (state.s === 'ready') title.read(state.detail);
    };
    stops.push(detail.subscribe(episodesRead));
    episodesRead(detail.get());
  }
  const favourite = createFavourite(ctx, {
    kind: 'series',
    id,
    active: deps.session.active,
    item,
    title,
    categories: read.categories,
    extras: () => {
      const state = detail.get();
      const backdrop = state.s === 'ready' ? state.detail.backdrop : undefined;
      // Home's window and wide cards (UI-14, CORE-11e).
      return backdrop === undefined ? {} : { backdrop };
    },
  });
  const reader = playabilityReader(ctx.services, deps.session.active);

  // The started episodes, from the badge index (one O(1) lookup per episode, per badge change).
  const started = derived(
    [detail, badges, loaded, deps.session.active],
    ([state, index]) => {
      if (state.s !== 'ready' || index === null) return NO_KEYS;
      const keys: ItemKey[] = [];
      for (const episode of state.detail.episodes) {
        const key = keyOf(episode);
        if (key !== null && index.get(key).progress === 'inProgress') keys.push(key);
      }
      return keys.length === 0 ? NO_KEYS : keys;
    },
    sameKeys,
  );

  /** Hands an episode to the player (US-42), with the series' ID and where to start. */
  function play(episode: Episode, startAtSec: number | undefined): boolean {
    const active = deps.session.active.get();
    if (active === null) return false;
    const start = startAtSec !== undefined && startAtSec > 0 ? { startAtSec } : {};
    return deps.player.play(ctx.navigation, {
      accountId: active.id,
      item: episodeItem(item.get(), episode),
      itemKey: itemKeyOf(active.libraryKey, 'episode', episode.id),
      seriesId: id,
      ...start,
    });
  }

  /** One chosen in Sources: its page in this one's place, with its own account's seasons (05 §4.9). */
  const sources = pageSources(title, deps.sources, ({ accountId, item: series }) => {
    handoff.item = series;
    handoff.account = accountId;
    const own = accountId === deps.session.active.get()?.id;
    const acc = own ? params[ACCOUNT_PARAM] : accountId;
    const path = accountPath(`/show/${encodeURIComponent(series.id)}`, acc, '');
    ctx.navigation.navigate(path, { replace: true });
  });

  return {
    id,
    sources,
    item,
    detail,
    seasons,
    season,
    episodes,
    main,
    badges,
    favourite,
    chips: languages.chips,
    subtitleNotice,
    started,

    selectSeason(number) {
      if (index.get().episodes.has(number)) chosen.set(number);
    },

    play(episode) {
      const key = keyOf(episode);
      return play(episode, key === null ? undefined : library?.resumeAt(key));
    },

    playMain() {
      const action = main.get();
      if (action === null) return false;
      return play(action.episode, action.kind === 'resume' ? action.atSec : undefined);
    },

    startOver(episode = main.get()?.episode) {
      return episode === undefined ? false : play(episode, undefined);
    },

    removeFromContinue() {
      const removed = started.get().length === 0 ? null : title?.removeMinutes(started.get());
      if (removed != null) return sayRemoved(ctx, removed);
      return removeFromContinue(ctx, started.get());
    },

    badgeKey: keyOf,

    progressOf(episode) {
      const key = keyOf(episode);
      return key === null ? undefined : library?.progressOf(key);
    },

    playability: reader.changes,

    playable(episode) {
      // The episode as the player gets it (its container), and its own codecs (an Episode is
      // the selector's PlayabilityFacts).
      return reader.of(episodeItem(item.get(), episode), episode);
    },

    remember(episode) {
      lastFocused.set(episode.season, episode.id);
    },

    entryIndex() {
      const list = episodes.get();
      const number = season.get();
      const last = number === null ? undefined : lastFocused.get(number);
      const remembered = last === undefined ? -1 : list.findIndex((e) => e.id === last);
      if (remembered !== -1) return remembered;
      const next = main.get()?.episode;
      const at = next === undefined ? -1 : list.indexOf(next);
      return at === -1 ? 0 : at;
    },

    retry() {
      if (detail.get().s === 'failed') load(false);
    },

    back() {
      ctx.navigation.back();
    },

    snapshot(): Saved {
      return { item: given.get(), season: season.get() };
    },

    restore(saved) {
      if (!isSaved(saved)) return;
      if (saved.season !== null) chosen.set(saved.season);
      if (saved.item !== null && given.get() === null && saved.item.id === id) {
        given.set(saved.item);
      }
    },

    dispose() {
      disposed = true;
      running?.abort();
      read.stop();
      sources?.dispose();
      title?.dispose();
      for (const stop of stops.splice(0)) stop();
    },
  };
}
