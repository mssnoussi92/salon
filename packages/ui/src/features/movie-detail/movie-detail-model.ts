// The S12 page's state (US-27; 05 §4.8, §4.14, §4.15; 03 §3.5): framework-free, so its rules are
// tested without a view.
// - The film: what the list knew, handed over in memory, shown at once (AC1); a page opened by its
//   path alone (Home's favourites, a reload) shows the detail's own summary when it arrives. When
//   both are there, the list's fields win (its poster is already in the browser's cache), the detail
//   fills what the list lacked, and the title goes with the year (`completed`, handoff.ts).
// - The details: one `movieDetail` call through the CatalogueService (cached 24 h by the
//   repository, AC1), aborted when the page closes (03 §4.3); a failure is a panel in place of the
//   plot (05 §4.14.1), with Try again. A revalidation that changed the detail swaps it in quietly.
// - Play hands the film to the player's launcher (US-42), which takes the stream lease
//   (AGENTS.md rule 4). With a resume point (US-40 AC2: more than 60 s, under 95 %) the same
//   button resumes there (`startAtSec`, AC3) and Start over plays from the start; ⋯ More removes
//   the film from Continue watching (AC4). The point follows the library (resume.ts).
// - The grid the film was chosen in goes with it to the player (US-70 AC2), whose Previous film and
//   Next film walk it. Back from the player on another film opens that film's page in this one's
//   place (AC10), with the same list, and the grid then lands on it.
// - Across the accounts the star and the point are the title's, whichever copy is open (US-71 AC7, AC8;
//   title.ts). Sources lists its copies (AC6, page-sources.ts): one chosen there plays from the title's
//   minute as its own film, and once it has been begun Back shows its page in this one's place. So does the
//   version that Play has instead of a copy that this device is known not to play (OD-26, `instead`).
// - ☆ Favourite (US-39 AC1): the film in the library's Favourites (CORE-11b), with its duration
//   once the details give it (Continue watching words it, 05 §4.5).
// - Its playability on this device (US-28): US-43's answer for the film, its container and the
//   codecs the details fill, read again when a failure is learned or forgotten (playability.ts).
// - "Copy stream link" where the device offers it (US-45a, the desktop): the link is asked for at
//   each press through `openExternally`, which lets any stream go first (PLY-13); the dialog holds
//   it while it is open (../stream-link). "Open in another app" the same way where the device
//   offers it (US-45d, an Android phone or tablet).
// - Its language chips (US-29a, US-29b; 05 §4.18), all of them, from its own name and from the
//   section's categories, read once in the background (categories.ts); with a Sub chip and a
//   container whose subtitles this device can't show, "Subtitles may not show on this device" (US-44
//   AC9, TrackService's rule).
import type { AccountItem, CatalogueService } from '@salon/core/app';
import {
  itemKeyOf,
  toAppError,
  type AppError,
  type ItemKey,
  type ItemSummary,
  type LanguageChip,
  type MovieDetail,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type ExternalKind,
  type ExternalOutcome,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
import { ACCOUNT_PARAM, accountPath } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import type { FilmList } from '../browse/types.ts';
import { createLinkWarning, type LinkWarning } from '../stream-link/link-warning.ts';
import { itemLanguages, readCategories } from './categories.ts';
import { createFavourite, type FavouriteToggle } from './favourite.ts';
import { completed, takeHandoff } from './handoff.ts';
import { moviePath } from './path.ts';
import { playabilityReader, type Playable } from './playability.ts';
import { removeFromContinue, resumePoint, sayRemoved, type ResumePoint } from './resume.ts';
import { pageSources, type PageSources, type VersionInstead } from './page-sources.ts';
import { pageTitle } from './title.ts';
import type { Handoff, MovieDetailDeps, SourceLists } from './types.ts';

export type DetailState =
  | { readonly s: 'loading' }
  | { readonly s: 'ready'; readonly detail: MovieDetail }
  | { readonly s: 'failed'; readonly error: AppError };

export interface MovieDetailModel extends ScreenModel {
  /** The film's provider ID, from the route. */
  readonly id: string;
  /** The film as far as it is known: null until the list's item or the detail's summary. */
  readonly item: ReadableStore<ItemSummary | null>;
  readonly detail: ReadableStore<DetailState>;
  /** ☆ Favourite (US-39): the film in the library's Favourites, or not. */
  readonly favourite: FavouriteToggle;
  /**
   * The film's resume point (US-40 AC2): "Resume from 42:10", Start over, the progress line and
   * ⋯ More's "Remove from Continue watching"; null when it has none (Play alone).
   */
  readonly resume: ReadableStore<ResumePoint | null>;
  /**
   * Whether the film plays on this device (US-28): the badge, and "Try here anyway" in place of
   * Play; null until the film is known, or when the app has no answer.
   */
  readonly playable: ReadableStore<Playable | null>;
  /** Every language chip of the film (US-29a, US-29b; 05 §4.18): its name's, then its categories'. */
  readonly chips: ReadableStore<readonly LanguageChip[]>;
  /**
   * "Subtitles may not show on this device" (US-44 AC9; 05 §4.18): a Sub chip, and a container whose
   * subtitle tracks this device's engine can't show (TrackService, capability data).
   */
  readonly subtitleNotice: ReadableStore<boolean>;
  /**
   * The first action: hands the film to the player (US-42), from its resume point when it has one
   * (AC3); false with no film or no active account. "Try here anyway" does the same (US-28 AC4).
   */
  play(): boolean;
  /**
   * This device is known not to play the page's copy, and its account has another version (OD-26; 05 §4.8):
   * Play starts that one (`byItself`), or it is offered first. Null else.
   */
  readonly instead: ReadableStore<VersionInstead | null>;
  /** "Play another version", while `instead` offers one. */
  playAnother(): boolean;
  /** ↺ Start over: the film from its start, its resume point kept until a new one is saved. */
  startOver(): boolean;
  /** ⋯ More → "Remove from Continue watching" (AC4): resolves with whether the record went. */
  removeFromContinue(): Promise<boolean>;
  /**
   * "In the same category" (05 §4.8): the grid the film was chosen in, as it stood; null from
   * anywhere else. It asks the provider for nothing.
   */
  readonly category: ReadableStore<FilmList | null>;
  /** Opens the page of another film of that grid, over this one. */
  openFilm(entry: FilmList['entries'][number]): void;
  /** The title's copies in the household's accounts (US-71 AC6); null with one account. */
  readonly sources: PageSources | null;
  /** The app's stream-link warning (US-45a): shown before the link until "Don't show this again". */
  readonly linkWarning: LinkWarning;
  /**
   * "Copy stream link" (US-45a): the film's link, asked for now through the controller (never kept
   * here: the dialog holds it while it is open). `failed` with no film, account or controller.
   */
  resolveLink(): Promise<ExternalOutcome>;
  /**
   * "Open in another app" (US-45d, an Android phone or tablet): hands the film to that app now
   * through the controller, which lets any stream go first (PLY-13). `failed` with no film,
   * account or controller.
   */
  openApp(kind: ExternalKind): Promise<ExternalOutcome>;
  /** Loads the details again after a failure. */
  retry(): void;
  /** ‹ Back and the panels' Back: the shell's Back (05 §5.2 row 8). */
  back(): void;
}

/** A copy as Play takes it. */
type Copy = Pick<AccountItem, 'accountId' | 'item' | 'itemKey' | 'langHint'>;

interface ChosenCopy {
  readonly copy: Copy;
  readonly list: FilmList | null;
}

/** What Back brings back: the film the list handed over (the hand-over may hold another by then). */
interface Saved {
  readonly item: ItemSummary | null;
  /** The grid it was chosen in (US-70 AC2). */
  readonly list?: FilmList | null;
  /** The copy chosen in Sources, which the player was given, and the grid with it in it (US-71). */
  readonly chosen?: ChosenCopy | null;
}

const isSaved = (value: unknown): value is Saved =>
  typeof value === 'object' && value !== null && 'item' in value;

function catalogueOf(ctx: AppContext): CatalogueService {
  const { catalogue } = ctx.services;
  if (catalogue === undefined) throw new Error('the composition root gave no CatalogueService');
  return catalogue;
}

export function createMovieDetailModel(
  ctx: AppContext,
  deps: MovieDetailDeps,
  handoff: Handoff,
  params: RouteParams,
): MovieDetailModel {
  const catalogue = catalogueOf(ctx);
  const id = params['id'] ?? '';
  const page = deps.session.active.get();
  // Back from the player on another film (US-70 AC10): that film, when this page is its own.
  const left = handoff.item === null ? (deps.player.lastFilm?.() ?? null) : null;
  const here = left?.item.id === id && left.accountId === page?.id ? left : null;
  const chosenIn = handoff.list ?? null;
  handoff.list = null;
  const chosen = takeHandoff(handoff, 'movie', id, page);
  const given = writable<ItemSummary | null>(chosen ?? here?.item ?? null);
  /** The grid the film was chosen in; null from anywhere else. */
  const category = writable<FilmList | null>(here?.zapList ?? (chosen === null ? null : chosenIn));
  const detail = writable<DetailState>({ s: 'loading' });
  const item = derived([given, detail], ([list, state]) =>
    completed(list, state.s === 'ready' ? state.detail.summary : undefined),
  );
  let running: AbortController | undefined;
  let disposed = false;
  const stops: Unsubscribe[] = [];

  /**
   * `quiet`: a revalidation, which keeps what is shown when it fails. One that comes while a
   * shown load still runs leaves that load to answer: aborting it would leave the skeleton for
   * good if the quiet one failed.
   */
  function load(quiet: boolean): void {
    if (quiet && detail.get().s === 'loading') return;
    running?.abort();
    const current = new AbortController();
    running = current;
    if (!quiet) detail.set({ s: 'loading' });
    catalogue.movieDetail(id, { priority: 'user', signal: current.signal }).then(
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
      if (changed && ref.store === 'movie-detail' && ref.id === id) load(true);
    }),
  );
  load(false);

  const keyOf = (): ItemKey | null => {
    const active = deps.session.active.get();
    return active === null ? null : itemKeyOf(active.libraryKey, 'movie', id);
  };
  /** The film whichever accounts have it (US-71): its star and its minute are one. */
  const title = pageTitle(ctx, { kind: 'movie', id, active: deps.session.active, item });
  const resume =
    title === null
      ? resumePoint(ctx.services.library, [deps.session.active], keyOf)
      : title.resume(
          derived([detail], ([state]) =>
            state.s === 'ready' ? state.detail.durationSec : undefined,
          ),
        );
  const reader = playabilityReader(ctx.services, deps.session.active);

  /** The film as the controller takes it; null until it is known, or with no active account. */
  function contextOf(startAtSec?: number): PlayContext | null {
    const film = item.get();
    const active = deps.session.active.get();
    if (film === null || active === null) return null;
    const itemKey = itemKeyOf(active.libraryKey, film.kind, film.id);
    const list = category.get();
    // Its place in the grid it came from, with that category's language hint, as Live TV's.
    const index = list?.entries.findIndex((entry) => entry.itemKey === itemKey) ?? -1;
    const hint = list?.entries[index]?.langHint;
    return {
      accountId: active.id,
      item: film,
      itemKey,
      ...(startAtSec === undefined ? {} : { startAtSec }),
      ...(list === null || index < 0 ? {} : { zapList: { ...list, index } }),
      ...(hint === undefined ? {} : { langHint: hint }),
    };
  }

  /** Hands the film to the player, at `startAtSec` when given. */
  function start(startAtSec: number | undefined): boolean {
    const film = contextOf(startAtSec);
    return film !== null && deps.player.play(ctx.navigation, film);
  }

  /** Copy stream link or another app (US-45a, US-45d): the controller lets any stream go first. */
  function handOver(kind: ExternalKind): Promise<ExternalOutcome> {
    const film = contextOf();
    const { playback } = ctx.services;
    if (film === null || playback === undefined) return Promise.resolve({ result: 'failed' });
    return playback.openExternally(kind, film);
  }

  let copyChosen: ChosenCopy | null = null;
  const sources = pageSources(title, deps.sources, playCopy, () => {
    start(resume.get()?.atSec);
  });
  const instead: ReadableStore<VersionInstead | null> =
    sources?.instead(
      derived([detail], ([state]) => (state.s === 'ready' ? state.detail.codecs : undefined)),
    ) ?? writable(null);
  const playable = derived(
    [
      item,
      detail,
      deps.session.active,
      instead,
      sources?.played ?? writable(false),
      reader.changes,
    ],
    ([film, state, , other, played]) => {
      if (film === null) return null;
      const own = reader.of(film, state.s === 'ready' ? state.detail : undefined);
      // It has played here: no rule stands against it, nor another app before it.
      if (played && own !== null) return { ...own, badge: null, tryHere: false, lead: null };
      if (other?.byItself !== true || own === null) return own;
      // What Play starts has the badge. Another app, or the link, is still of the page's own copy.
      const next = reader.of(other.copy.item);
      return next === null ? own : { ...next, external: own.external, lead: null };
    },
  );

  /**
   * A copy of the card is what the person chose, with its own record; one that the finder found
   * stands for the film on the page (DESIGN.md §7's table).
   */
  function playCopy(candidate: Copy, lists: SourceLists, fromStart = false): boolean {
    const now = title?.shown.get() ?? null;
    const base = contextOf();
    if (now === null || base === null) return false;
    const { accountId, item: film, itemKey, langHint } = candidate;
    const onCard = now.card.sources.some((copy) => copy.itemKey === itemKey);
    const minute = onCard
      ? ctx.services.across?.loaded()?.minuteOf(now.card, itemKey, undefined)?.positionSec
      : resume.get()?.atSec;
    const startAtSec = fromStart ? undefined : minute;
    const zapList =
      base.zapList !== undefined && onCard
        ? lists.listWith(base.zapList, candidate, base.accountId)
        : base.zapList;
    copyChosen = onCard ? { copy: candidate, list: zapList ?? null } : null;
    return deps.player.play(ctx.navigation, {
      accountId,
      item: film,
      itemKey,
      langHint,
      ...(startAtSec === undefined ? {} : { startAtSec }),
      ...(onCard ? {} : { origin: now.copy }),
      ...(zapList === undefined ? {} : { zapList }),
    });
  }

  /**
   * Plays the version that stands for this copy; false when there is none, or when Play only comes after
   * it (Ask me). From the start goes with the first key.
   */
  function playInstead(fromStart: boolean): boolean {
    const other = instead.get();
    const lists = sources?.loaded() ?? null;
    if (other === null || lists === null) return false;
    return (other.byItself || fromStart) && playCopy(other.copy, lists, fromStart);
  }

  const read = readCategories(catalogue, 'movie');
  const languages = itemLanguages(read.categories, item);
  const { tracks } = ctx.services;
  const subtitleNotice = derived(
    [item, languages.tags],
    ([film, tags]) => film !== null && tracks?.subtitlesMayNotShow(film, tags) === true,
  );

  /** Back from a copy chosen in Sources: once it was begun the film is that copy's, and so is its page. */
  function backOn({ copy: { accountId, item: film, itemKey }, list }: ChosenCopy): boolean {
    const across = ctx.services.across?.loaded() ?? null;
    const card = across?.cardMemory.of(itemKey);
    if (across === null || card === undefined) return false;
    if (across.cards.begun(card)?.copy?.itemKey !== itemKey) return false;
    handoff.item = film;
    handoff.account = accountId;
    handoff.list = list;
    handoff.shown = null;
    const acc = accountId === page?.id ? params[ACCOUNT_PARAM] : accountId;
    ctx.navigation.navigate(accountPath(moviePath(film.id), acc, ''), { replace: true });
    return true;
  }

  const favourite = createFavourite(ctx, {
    kind: 'movie',
    id,
    active: deps.session.active,
    item,
    title,
    categories: read.categories,
    extras: () => {
      const state = detail.get();
      if (state.s !== 'ready') return {};
      const { durationSec: seconds, backdrop } = state.detail;
      return {
        ...(seconds !== undefined && seconds > 0 ? { durationSec: seconds } : {}),
        // Home's window and wide cards (UI-14, CORE-11e).
        ...(backdrop === undefined ? {} : { backdrop }),
      };
    },
  });

  return {
    id,
    item,
    detail,
    favourite,
    resume,
    playable,
    chips: languages.chips,
    subtitleNotice,

    instead,

    play() {
      return playInstead(false) || start(resume.get()?.atSec);
    },

    playAnother() {
      const other = instead.get();
      const lists = sources?.loaded() ?? null;
      return other !== null && lists !== null && playCopy(other.copy, lists);
    },

    startOver() {
      return playInstead(true) || start(undefined);
    },

    removeFromContinue() {
      if (title !== null) {
        const removed = resume.get() === null ? null : title.removeMinutes();
        return removed === null ? Promise.resolve(false) : sayRemoved(ctx, removed);
      }
      const key = keyOf();
      return removeFromContinue(ctx, key === null || resume.get() === null ? [] : [key]);
    },

    category,

    openFilm(entry) {
      const from = category.get();
      const its = entry.accountId ?? page?.id;
      handoff.item = entry.item;
      handoff.account = its;
      handoff.list = from;
      handoff.shown = null;
      const acc = its === page?.id ? params[ACCOUNT_PARAM] : its;
      ctx.navigation.navigate(accountPath(moviePath(entry.item.id), acc, ''));
    },

    sources,

    linkWarning: deps.links ?? createLinkWarning(),

    resolveLink() {
      return handOver('copy-link');
    },

    openApp(kind) {
      return handOver(kind);
    },

    retry() {
      if (detail.get().s === 'failed') load(false);
    },

    back() {
      ctx.navigation.back();
    },

    snapshot(): Saved {
      return { item: given.get(), list: category.get(), chosen: copyChosen };
    },

    restore(saved) {
      if (left !== null && here === null) {
        // The player closed on another film: its page, in place of this one (US-70 AC10).
        handoff.item = left.item;
        handoff.list = left.zapList ?? null;
        handoff.shown = {
          id: left.item.id,
          listId: left.zapList?.listId ?? '',
          itemKey: left.itemKey,
        };
        // Another account's when a copy was chosen there (CORE-20).
        const its = left.accountId === page?.id ? params[ACCOUNT_PARAM] : left.accountId;
        const path = accountPath(moviePath(left.item.id), its, '');
        ctx.navigation.navigate(path, { replace: true });
        return;
      }
      if (isSaved(saved) && saved.chosen != null && backOn(saved.chosen)) return;
      if (!isSaved(saved) || saved.item === null || given.get() !== null) return;
      if (saved.item.id !== id) return;
      given.set(saved.item);
      category.set(saved.list ?? null);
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
