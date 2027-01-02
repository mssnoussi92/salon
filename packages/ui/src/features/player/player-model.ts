// The player's model (US-42; 05 §4.11): plays the handed-over item through the one
// PlaybackController (PLY-01a; AGENTS.md rule 4) and holds what the controls show: the state, whether
// the controls are shown (they hide after 5 s without input, never while paused or starting), and
// the seek head, which moves at once while the seek itself waits 500 ms after the last press (05
// §4.11.1, §6.3). It reads the controller's stores only, never a stream URL (AGENTS.md rule 12), and
// logs nothing. Leaving the screen stops the playback, so Back releases the lease (US-47 AC3).
// While the stream opens again at a place after it played (BUG-SEEK-1: a far seek, or an error just
// after a seek; the long-pause reload too), the film's controls stay with the seek bar's Loading
// marker, never "Starting…"; a failure after the first frame has its own words, and Try again goes
// on from where the viewer was, or was seeking to. Play/Pause meanwhile sets the state the reopen
// ends in, and the button shows it at once (CHORE-UI-9).
// The audio and subtitle menus (US-44a) read the controller's tracks and pick through
// `chooseTrack`; while a menu or another dialog covers the player, its controls don't hide.
// A live channel opened from a list zaps (US-20, ./zapping.ts): Up/Down, CH± and ▲ ▼ step through
// it, the top bar and the passive banner follow each press at once, and the view stays "starting"
// while the controller settles and tunes the last press's channel.
// The banner (US-23a) shows each time a channel starts (the screen opens, Try again, Play again), not
// only on a zap, and Play/Pause, Play and Pause on live show it, as live has no pause (05 §4.11.3,
// §6.2). A channel starts with its banner alone, the controls on demand (05 §4.11.6).
// OK on a live picture (or the List button) opens the channel list over the video (US-21,
// ./guide-model.ts): the controls hide while it is open, and a channel chosen there plays through
// the same zap path.
// Last channel (US-22): Left on a live picture, or the button, goes back to the channel watched
// before this one, and again to this one, through the zap's path (the controller's
// `previousChannel()`): the banner within the press, the stream 400 ms after the last press.
// An episode knows the one after it (US-36, ./next-episode.ts), from the series details already
// loaded: Next episode plays it, from the controls or from the panel once the episode ended. The
// details are read again first (fetched when older than 6 h), and the next episode plays through
// the controller, whose lease lets the one on screen go before its stream is asked for. The screen
// moves to it at once (its title, "Starting…"), and stays on it: Try again and Play again start it.
// At an episode's end the next one starts by itself after a countdown (US-35, ./autoplay.ts), unless
// Settings says no; after three in a row with no input it asks "Still watching?" first.
// After the last one, what only another account has is offered on the end screen, never started by
// itself (CORE-20, ./next-elsewhere.ts); a press plays it there, and the series goes on there.
// Previous and next film (US-70, ./films.ts): the buttons, CH± and the sideways swipe step through
// the list the film came from. The screen moves to the film pressed at once (its title, where it was
// left, "Starting…"), and only the last press's film is played, 400 ms after it; until then the one
// that plays goes on, and coming back to it changes nothing. Through `play()`, whose lease lets the
// one before go first, its position saved. Back then opens the page of the film on screen.
// A subtitle file from the device (PLY-07a): on a film or an episode, where the device has a file
// picker, the Subtitles menu reads the picked file (../tracks/subtitle-files.ts) and the controller
// shows it, kept for the item. A phone's picker may hide the page, which stops the film (US-47
// AC1): once the picker gave a file or closed, the film plays on from where it was.
// Copy stream link (US-45a): a failure's panel offers it where the device does (the route list's
// external kinds, `failed.external`). The controller lets the playback go first (PLY-13) and
// resolves the link at the moment of the action; the panel stays meanwhile, never "Playback
// stopped", until something starts again. The link goes to the dialog only, never to a store.
// Open in another app (US-45d, an Android phone or tablet) goes the same way, and ⋯ More offers
// both for the item on screen (`external`): while it plays the stream stops first and "Playback
// stopped" follows, with Play again for when the other app is done; under a failure (CHORE-PLAYER-13)
// for the item that failed, whose panel stays. The controller keeps a failure through both
// (BUG-PLY-12); the screen keeps it itself only where the controller is on another stream, a copy
// that other sources tried (`kept`).
// A refused start (US-51b; 03 §6.1 ACCOUNT_BUSY): the controller waits 3 s, then tries once more;
// the classifier's watch names the item meanwhile, so the screen says the account may be in use
// elsewhere and that it tries again, until that try plays or fails. A failure's words take the
// item's container ("This video is MKV").
// Touch gestures (US-42c; OD-14 item 2), in touch mode only (./touch.ts): a double-tap on a side
// of a film moves the head 10 s through the skip buttons' path, the controls hidden; a vertical
// swipe on the right half sets the volume where the page can (the level kept for the session, the
// sound of a muted start on at the finger's lift); a sideways swipe on a live channel zaps.
// When the playback fails, the controls stay (US-51c; OD-14 item 3): a failed channel still zaps,
// by the swipe too, and a failed episode still goes on to the next one. So does a channel that was
// stopped (BUG-PLY-13): another app opened or its link copied while it played, the page hidden,
// "Still watching?"; the controller keeps it as the one to step from (DESIGN.md §8.1).
// Other sources (US-65; 05 §4.11.7), with two or more saved accounts (`sources`, PLY-28's policy):
// while the policy handles a failure of this screen's item, the panel keeps that failure's words
// through every try (a copy's own failure, its release and its start included), and Try again
// plays the first source from its own account. A copy that plays is this screen's item (its
// origin's), so the screen moves on as if it played. A zap pressed during the policy's offers
// leaves them at once. The source line names the account in use.
import {
  chooseTrack as pickTrack,
  chosenOf,
  DEFAULT_SETTLE_MS,
  sameChosen,
  outsideSubtitlesOf,
  type BusyRefusal,
  type FailedPlay,
  type NextUp,
  type OtherSourcesState,
  type OutsideTextState,
} from '@salon/core/app';
import {
  appError,
  type AccountId,
  type AppError,
  type Episode,
  type ItemKey,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type ChannelBanner,
  type ExternalKind,
  type ExternalOutcome,
  type InputEvent,
  type PlaybackController,
  type PlaybackState,
  type PlaybackTrack,
  type PlaybackTracks,
  type PlayContext,
  type ReadableStore,
  type UiMode,
  type Unsubscribe,
} from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import { servicesOf } from '../../shell/account-page.tsx';
import { ACCOUNT_PARAM, accountPath } from '../../shell/account-routes.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { moviePath } from '../movie-detail/path.ts';
import { opensApp } from '../stream-link/kinds.ts';
import { createLinkWarning, type LinkWarning } from '../stream-link/link-warning.ts';
import { watchAutoChoice, type AutoChoice } from '../tracks/auto-line.ts';
import {
  createSubtitleFiles,
  type PickedFile,
  type SubtitleFileNews,
} from '../tracks/subtitle-files.ts';
import { createListBehind } from './list-behind.ts';
import { createAutoplay, type Autoplay } from './autoplay.ts';
import { createFilms, type Films } from './films.ts';
import type { GestureOffers } from './gestures.ts';
import type { ChannelGuide } from './guide-model.ts';
import { watchNextElsewhere, type NextElsewhere } from './next-elsewhere.ts';
import { createEpisodeNext } from './next-episode.ts';
import type { PlayerParts } from './parts.ts';
import { createSeasonFollower, type SeasonNow } from './season-now.ts';
import { clampTo, CONTROLS_HIDE_MS, SEEK_COMMIT_MS, SKIP_SEC, stepFor } from './seek.ts';
import { bufferedEnd } from './time.ts';
import {
  contextOf,
  isOurs,
  nicknameOf,
  ownRun,
  pressAccount,
  stopsFollower,
  type PlayerSourcesModel,
  type SourcesRun,
} from './sources-model.ts';
import type { PlayerTouch } from './touch.ts';
import type { Handoff, PlayerDeps, PlayerSources } from './types.ts';
import { settableVolume, type VolumeMemory } from './volume.ts';
import { createZapping, type Beside } from './zapping.ts';

/** What the screen shows, from the controller's state as this screen's item sees it. */
export type PlayerView =
  | { readonly s: 'starting' }
  | {
      readonly s: 'playing';
      readonly muted: boolean;
      readonly paused: boolean;
      /**
       * The stream opens again at a place after it played (BUG-SEEK-1): the controls stay, the seek
       * bar shows its Loading marker (05 §8.1). Absent otherwise.
       */
      readonly buffering?: true;
    }
  | {
      readonly s: 'recovering';
      readonly attempt: 1 | 2 | 3;
      /**
       * It was paused as its line broke: whether it opens paused again, as asked last (AND-04).
       * Absent: it played, and nobody pressed Pause since.
       */
      readonly paused?: boolean;
    }
  | {
      readonly s: 'failed';
      readonly error: AppError;
      /** It failed after its first frame (BUG-SEEK-1): "it stopped", not "it didn't start". */
      readonly afterPlay?: true;
      /** The external kinds the device offers for it (`failed.external`, US-45); absent: none. */
      readonly external?: readonly ExternalKind[];
    }
  /**
   * The playback ended or was stopped from elsewhere (the page hidden, the idle timeout). `ended`:
   * this item played to its end (an episode's panel then offers the next one first, US-36).
   */
  | { readonly s: 'stopped'; readonly ended?: true };

/**
 * A subtitle file from the device (PLY-07a): the Subtitles menu's file rows and the screen's
 * picker go through it.
 */
interface PlayerSubtitleFiles {
  /** The subtitles from a file now: the menu's entry, the offset; null when there are none. */
  readonly outside: ReadableStore<OutsideTextState | null>;
  /** Load a subtitle file… was pressed: the screen's picker opens now. */
  picking(): void;
  /**
   * The picker gave a file, or closed without one (null): the file is read and shown, or a toast
   * says why not. A film the page's hiding stopped while the picker was open (a phone's picker
   * may hide the page, US-47 AC1) plays on from where it was.
   */
  picked(file: PickedFile | null): void;
  /** −0.5 s or +0.5 s. */
  shift(deltaSec: number): void;
}

/** The seek bar's numbers, in seconds. */
export interface PlayerTime {
  /** The head: the chosen position while a seek waits or a finger drags, else the playback's. */
  readonly position: number;
  /** 0 while unknown, and always on live. */
  readonly duration: number;
  /** The end of the buffered range around the playback position (the position when none). */
  readonly buffered: number;
  /** A seek is being chosen: the head shows where it will land. */
  readonly seeking: boolean;
}

export interface PlayerModel extends ScreenModel {
  /** False when the screen opened with no item to play: its panel offers Back only. */
  readonly playable: boolean;
  /** A live channel: no seek bar, no pause (05 §4.11.3; LIVE-20 is Later). */
  readonly live: boolean;
  /** An episode (each next one is too): its end is "This episode has ended" (CHORE-UI-9). */
  readonly episode: boolean;
  /** The item's title (provider text); '' when the screen opened without an item. */
  readonly title: string;
  /**
   * The film's or episode's title as the top bar shows it: the handed-over item's, then each next
   * episode's (US-36). A channel's top bar follows `channel` instead.
   */
  readonly heading: ReadableStore<string>;
  /** A live channel's number, when the provider gives one. */
  readonly channelNumber: number | undefined;
  /**
   * A live channel as the top bar names it, following each zap at once (US-20 AC3); `title` and
   * `channelNumber` stay the handed-over item's. Null for a film.
   */
  readonly channel: ReadableStore<ChannelBanner | null>;
  /**
   * The passive banner (05 §4.11.3): number, logo, name, for 4 s each time a channel starts or a zap
   * is pressed (US-23 AC1); null while hidden.
   */
  readonly banner: ReadableStore<ChannelBanner | null>;
  /**
   * A live channel opened from a list of two or more, or resumed, whose list is found while it plays:
   * Up/Down, CH± and ▲ ▼ zap (US-20).
   */
  readonly canZap: boolean;
  /**
   * The channel Last channel goes to now (US-22): the one watched before the channel on screen,
   * whatever its list; null for a film and until a second channel was tuned here.
   */
  readonly lastWatched: ReadableStore<ChannelBanner | null>;
  /** The channels Up and Down lead to (UI-18; ./zapping.ts); none for a film. */
  readonly beside: ReadableStore<Beside>;
  /**
   * The channel list and the categories over a live channel (US-21), when the app has a
   * catalogue; null for a film.
   */
  readonly guide: ChannelGuide | null;
  readonly uiMode: UiMode;
  readonly view: ReadableStore<PlayerView>;
  /**
   * A refused start of this screen's item waits for its one automatic retry, or makes it (US-51b;
   * 03 §6.1): "This account may be in use on another device. Trying again…" until it plays or fails.
   */
  readonly busyRetry: ReadableStore<boolean>;
  /**
   * The container (`mkv`) of the film or episode that failed, for its words: a copy chosen in another
   * account may be another file than the film on screen. None for live.
   */
  readonly container: ReadableStore<string | undefined>;
  /** The account a failure is about, when the copy that failed is another one's; else null. */
  elsewhere(): AccountId | null;
  /** The controls (or live's overlay) are shown. */
  readonly controls: ReadableStore<boolean>;
  readonly time: ReadableStore<PlayerTime>;
  /** The audio and subtitle tracks the engine reports (US-44 AC1–AC3): the menus' read side. */
  readonly tracks: ReadableStore<PlaybackTracks>;
  /** The passive 4-s line after an automatic choice (05 §4.18), or null. */
  readonly autoLine: ReadableStore<AutoChoice | null>;
  /**
   * A subtitle file from the device (PLY-07a): a film or an episode, where the device has a file
   * picker (capability data) and the controller takes them; null otherwise (live, the TVs).
   */
  readonly subtitleFiles: PlayerSubtitleFiles | null;
  /**
   * The finger's gestures on the picture (US-42c): double-tap to seek, swipe for the volume, swipe
   * to zap, and their feedback. Touch mode only: null on TV and the desktop.
   */
  readonly touch: PlayerTouch | null;
  /**
   * A track from a menu, or null for Subtitles: Off: applied on the same stream, it ends the
   * automatic choice for this playback and is remembered for the item (US-44 AC1, AC2, AC7).
   */
  chooseTrack(track: PlaybackTrack | null): void;
  /**
   * OK on the picture or the seek bar: the sound after a muted start (US-20b), else play or pause
   * (a film) or resume a pause the platform made (live), showing the controls; else, on a live
   * channel, the channel list over the video (US-21 AC1; 05 §4.11.3 UX-9).
   */
  press(): void;
  /**
   * The channel list over the video (US-21): OK on the picture, the List button, and later the
   * info panel's Channel list (UX-9). The controls hide while it is open. Nothing for a film.
   */
  openGuide(): void;
  /**
   * A tap on the picture, or a click of the mouse or the LG pointer: the sound after a muted start,
   * else show or hide the controls (US-42 AC3; 05 §5.6, §5.8). With the channel list open, beside
   * it: the list closes. Nothing else while a failure or a stop shows its panel.
   */
  tap(): void;
  /**
   * Play/Pause (and Space on the laptop): as labelled. Live has no pause (05 §4.11.3, §6.2): it
   * shows the banner, or resumes a pause the platform made.
   */
  togglePause(): void;
  /** Play: a paused film or a platform pause plays; on live otherwise, the banner. */
  play(): void;
  /** Pause: a film pauses; on live, the banner. */
  pause(): void;
  /**
   * Left or Right on the picture or the seek bar: the head moves 10 s, 30 s after 1 s held, 60 s
   * after 3 s; the seek happens 500 ms after the last press or the release (US-42 AC2).
   */
  seekKey(direction: 1 | -1, event: Pick<InputEvent, 'phase' | 'heldMs'>): void;
  /** −10 s and +10 s (the buttons), FF and RW (±30 s): the head moves, the seek waits 500 ms. */
  skip(deltaSec: number): void;
  /**
   * A finger or a mouse on the seek bar: the head follows while it moves, the seek is at `end`. At `cancel`
   * (the system took the finger), or at an `end` that nothing can seek to (the line is coming back), the head
   * goes back to the film's own time, and nothing is asked for.
   */
  scrub(sec: number, phase: 'move' | 'end' | 'cancel'): void;
  /** The time is held: on the bar, or by a drag in the low part of the picture. */
  readonly scrubbing: ReadableStore<boolean>;
  /**
   * The next (1) or previous (−1) channel of the list it was opened from, wrapping (US-20 AC1): the
   * banner at once, the stream 400 ms after the last press (the controller). A key leaves the
   * controls as they are; a button (the mouse, a finger) keeps them shown for the next press.
   */
  zap(step: 1 | -1, by: 'key' | 'button'): void;
  /**
   * Last channel (US-22 AC1, AC2; 05 §4.11.3 Left): to `lastWatched`, with its own list, through
   * the zap's path (the banner at once, the stream 400 ms after the last press). A key leaves the
   * controls as they are; a button keeps them shown. False when there is no channel to go back to.
   */
  zapBack(by: 'key' | 'button'): boolean;
  /** Any input: shows the controls and starts the 5-s count again. */
  show(): void;
  /**
   * Back: the next episode's card goes (US-35 AC1), else a film's controls hide when they show (05
   * §5.2 row 4), else the page of a film reached with Next or Previous opens (US-70 AC10). False:
   * Back leaves (row 5).
   */
  onBack(): boolean;
  /** Close, Stop, Back from a panel: leaves the screen, which stops the playback. */
  leave(): void;
  /**
   * Try again after a failure; Play again after a stop (a film from where it was, or from its start
   * once it played to its end or near it, whatever place it was opened at).
   */
  retry(): void;
  /**
   * The episode after the one on screen (US-36 AC1), worked out from the series details already
   * loaded: what Next episode plays, and what US-35's card will name. Null for a film or a
   * channel, after the last episode, or while it isn't known.
   */
  readonly next: ReadableStore<NextUp | null>;
  /**
   * The next episode's card and "Still watching?" (US-35): the countdown and the answers. Null for
   * a film or a channel.
   */
  readonly autoplay: Autoplay | null;
  /**
   * Previous and next film (US-70): the films beside the one on screen in its list, what a press at
   * an end says, and what the library knows of a film. Null for an episode or a channel.
   */
  readonly films: Pick<Films, 'beside' | 'edge' | 'factsOf' | 'list'> | null;
  /** A film of the list, tapped on the Fold's second page (J17): as Next film, at once. */
  playFilm(index: number): void;
  /** An episode's seasons, as its series' page lists them; null elsewhere, and while they aren't known. */
  readonly season: ReadableStore<SeasonNow | null>;
  /** An episode of them, chosen in their sheet or on the Fold's second page (US-34b). */
  playEpisode(episode: Episode): void;
  /** The film, the episode or the channel on screen, as a favourite is made of it. */
  readonly onScreen: ReadableStore<PlayContext>;
  /** Where Try again and Play again go on from, in seconds (05 §4.14: "Your place is kept"); 0: the start. */
  keptAt(): number;
  /**
   * Another film was asked for here (US-70): its controls' bottom row shows while it starts, so the
   * button pressed stays under the focus, and the next press goes on from it.
   */
  readonly stepped: ReadableStore<boolean>;
  /**
   * Next film (1) or Previous film (−1), from a button, CH± or a swipe (US-70 AC1, AC3, AC5): the
   * screen moves to it at once, and the last press's film plays 400 ms later. At an end of the list
   * nothing moves and the screen says so. False when there is no list: the press does nothing.
   */
  stepFilm(step: 1 | -1): boolean;
  /** Someone is there: a key, a finger, the mouse (US-35 AC3 counts the episodes since). */
  input(): void;
  /** The first-use link warning (US-45a; SEC-04): one per app, its "Don't show this again" kept. */
  readonly linkWarning: LinkWarning;
  /**
   * What ⋯ More offers for the item on screen (US-45d; 05 §4.11.1 "Open in another app, Copy
   * link, where offered"): the device's external kinds a screen draws, in the route's order; empty
   * on the LG and the iPhone for now. A live channel's are its mode's (every channel the same).
   */
  readonly external: ReadableStore<readonly ExternalKind[]>;
  /**
   * Copy stream link (US-45a) or Open in another app (US-45d): the controller lets the playback go
   * (PLY-13), then resolves the link of the item that failed here (the panel's, and ⋯ More's under
   * a failure: the failure's panel stays) or of the item playing (⋯ More: "Playback stopped"
   * follows), each call. `failed` when there is none or the screen has gone.
   */
  openExternal(kind: ExternalKind): Promise<ExternalOutcome>;
  /**
   * Next episode (US-36): the screen moves to it at once; the series details are read again,
   * fetched first when older than 6 h (AC2), the next episode is worked out from them and played
   * through the controller, whose lease lets the one on screen go first (AGENTS.md rule 4). When
   * the details no longer have one, the screen goes back. Nothing while none is known, while one is
   * on its way, or unless the episode plays, has stopped or has failed (US-51c).
   */
  playNext(): void;
  /**
   * Other sources (US-65; 05 §4.11.7): the failure panel's offers, the sheet, the notice and the
   * source line. Null with one saved account (nothing new shows), and on a screen with no item.
   */
  readonly sources: PlayerSourcesModel | null;
}

const STARTING: PlayerView = { s: 'starting' };
const NO_TRACKS: PlaybackTracks = {
  audio: [],
  text: [],
  audioId: null,
  textId: null,
  audioBy: 'engine',
  textBy: 'engine',
};
const STOPPED: PlayerView = { s: 'stopped' };
const ENDED: PlayerView = { s: 'stopped', ended: true };

/** A panel is on screen, a failure's or a stop's: nothing plays, nothing is on its way. */
export const panelUp = (view: PlayerView): boolean => view.s === 'failed' || view.s === 'stopped';

/** It is paused, or opens so once it has reconnected. */
export const isPaused = (view: PlayerView): boolean =>
  (view.s === 'playing' || view.s === 'recovering') && view.paused === true;

/**
 * The controller keeps `failed` through another app or a copied link (BUG-PLY-12; its
 * `openExternally`): its state is that item's failure, the same account and key. Otherwise (a copy
 * that other sources tried, US-65) it stops first.
 */
const keepsFailure = (state: PlaybackState, failed: PlayContext): boolean =>
  state.s === 'failed' &&
  state.ctx.accountId === failed.accountId &&
  state.ctx.itemKey === failed.itemKey;

/**
 * The first source of a failed play, from its own account and with no origin (05 §4.11.7: Try
 * again always plays it again): a copy's origin, with the copy's list; else the play itself.
 */
const firstSource = (failed: PlayContext): PlayContext => {
  const { origin, ...own } = failed;
  if (origin === undefined) return own;
  const { accountId, itemKey, item, seriesId, langHint } = origin;
  return {
    accountId,
    item,
    itemKey,
    ...(seriesId === undefined ? {} : { seriesId }),
    ...(langHint === undefined ? {} : { langHint }),
    ...(failed.zapList === undefined ? {} : { zapList: failed.zapList }),
  };
};

/** This screen's item showed a frame since its last start: it plays, or recovery tries again. */
const playedBefore = (view: PlayerView): boolean =>
  view.s === 'playing' ||
  view.s === 'recovering' ||
  (view.s === 'failed' && view.afterPlay === true);

const reconnecting = (attempt: 1 | 2 | 3, paused: boolean | undefined): PlayerView =>
  paused === undefined ? { s: 'recovering', attempt } : { s: 'recovering', attempt, paused };

/** The pause that a stream whose line broke opens with again. */
const pauseKept = (before: PlayerView): boolean | undefined => {
  if (before.s === 'recovering') return before.paused;
  return before.s === 'playing' && before.paused ? true : undefined;
};

/**
 * The controller's state as this screen's item sees it: another item's state is still "starting".
 * A copy from another account (`ctx.origin`, US-65) is its origin's item.
 * `before` is the view shown until now: after the first frame, `starting` for this item is the
 * stream opening again at a place (BUG-SEEK-1, the long-pause reload), shown as the film still
 * there, buffering; a failure's release keeps the view until `failed` comes, and `failed` says
 * whether it came after the first frame.
 */
export function viewOf(
  state: PlaybackState,
  mine: ItemKey,
  settled: boolean,
  before: PlayerView = STARTING,
): PlayerView {
  switch (state.s) {
    case 'playing':
      return isOurs(state.ctx, mine)
        ? { s: 'playing', muted: state.muted, paused: state.paused }
        : STARTING;
    case 'starting':
      if (!isOurs(state.ctx, mine) || before.s !== 'playing') return STARTING;
      return before.buffering === true ? before : { ...before, buffering: true };
    case 'recovering':
      return isOurs(state.ctx, mine) ? reconnecting(state.attempt, pauseKept(before)) : STARTING;
    case 'failed': {
      if (!isOurs(state.ctx, mine)) return STARTING;
      const external = state.external.length === 0 ? {} : { external: state.external };
      return playedBefore(before)
        ? { s: 'failed', error: state.error, afterPlay: true, ...external }
        : { s: 'failed', error: state.error, ...external };
    }
    case 'releasing':
      // A failure lets the stream go before `failed`: no "Playback stopped" meanwhile.
      if (state.reason === 'error' && (before.s === 'playing' || before.s === 'recovering')) {
        return before;
      }
      // This item played to its end (the controller releases a film or an episode with `ended`).
      if (state.reason === 'ended' && settled && before.s === 'playing') return ENDED;
      return settled ? STOPPED : STARTING;
    case 'idle':
      if (!settled) return STARTING;
      return before.s === 'stopped' ? before : STOPPED;
    default:
      return STARTING;
  }
}

/**
 * The panel while the policy handles a failure of this screen's item (US-65; ADR-0020 §3.3 item
 * 6): that failure's words and external kinds, whatever each try's state; "it stopped" once it
 * had played (BUG-SEEK-1), as the view before it says.
 */
function runView(failure: FailedPlay, before: PlayerView): PlayerView {
  const external = failure.external.length === 0 ? {} : { external: failure.external };
  const afterPlay = before.s === 'failed' ? before.afterPlay === true : playedBefore(before);
  return afterPlay
    ? { s: 'failed', error: failure.error, afterPlay: true, ...external }
    : { s: 'failed', error: failure.error, ...external };
}

/** Equal views notify nobody: a position or track change rewrites the state, not the view. */
export function sameView(a: PlayerView, b: PlayerView): boolean {
  switch (a.s) {
    case 'playing':
      return (
        b.s === 'playing' &&
        a.muted === b.muted &&
        a.paused === b.paused &&
        a.buffering === b.buffering
      );
    case 'recovering':
      return b.s === 'recovering' && a.attempt === b.attempt && a.paused === b.paused;
    case 'failed':
      return b.s === 'failed' && a.error === b.error && a.afterPlay === b.afterPlay;
    case 'stopped':
      return b.s === 'stopped' && a.ended === b.ended;
    default:
      return a.s === b.s;
  }
}

/** A toast's words for each outcome of a subtitle file (PLY-07a). */
const FILE_NEWS = {
  'too-large': 'tracks.file.large',
  'no-cues': 'tracks.file.empty',
  unreadable: 'tracks.file.unreadable',
  'not-loaded': 'tracks.file.unloaded',
  'not-shown': 'tracks.file.unsupported',
} as const satisfies Readonly<Record<Exclude<SubtitleFileNews['kind'], 'added'>, MessageKey>>;
/** That one is two sentences with something to do: longer than a toast's 3 s. */
const NOT_LOADED_MS = 8000;

/** A stopped film starts again where it was, unless it was near its end (then from the start). */
const RESUME_BEFORE_END_SEC = 10;

function playbackOf(ctx: AppContext): PlaybackController {
  const { playback } = ctx.services;
  if (playback === undefined) throw new Error('the composition root gave no PlaybackController');
  return playback;
}

const ignore = (): void => undefined;
/** The context of a screen with nothing to play. */
const NOTHING: PlayContext = {
  accountId: '' as AccountId,
  item: { kind: 'movie', id: '', name: '', title: '', categoryIds: [] },
  itemKey: '' as ItemKey,
};
const NO_LINK = (): Promise<ExternalOutcome> => Promise.resolve({ result: 'failed' });
/** No classifier watched (a test's root): no refusal is ever told, "Starting…" meanwhile. */
const NO_REFUSAL: ReadableStore<BusyRefusal | null> = writable(null);
/** One saved account, or no policy: never a run. */
const IDLE: OtherSourcesState = { s: 'idle' };
const NO_RUN: ReadableStore<OtherSourcesState> = writable(IDLE);
/** A film, a channel: no next episode in another account. */
const NOT_ELSEWHERE: ReadableStore<NextElsewhere | null> = writable(null);
/** Autoplay next episode is on by default (US-35 AC2): a root without the setting. */
const AUTOPLAY_ON: ReadableStore<boolean> = writable(true);

/** The controller's wait or try after a refused start: `releasing('error')`, then `starting`. */
const retryingAfterRefusal = (state: PlaybackState): boolean =>
  state.s === 'starting' || (state.s === 'releasing' && state.reason === 'error');

/** The screen opened with no item, or another one (a reload, a stale hand-over): nothing plays. */
function unplayable(uiMode: UiMode, leave: () => void, links: LinkWarning): PlayerModel {
  return {
    playable: false,
    live: false,
    episode: false,
    title: '',
    heading: writable(''),
    channelNumber: undefined,
    channel: writable<ChannelBanner | null>(null),
    banner: writable<ChannelBanner | null>(null),
    canZap: false,
    lastWatched: writable<ChannelBanner | null>(null),
    beside: writable<Beside>({ up: null, down: null }),
    guide: null,
    uiMode,
    view: writable<PlayerView>({ s: 'failed', error: appError('UNKNOWN', 'play') }),
    busyRetry: writable(false),
    container: writable<string | undefined>(undefined),
    elsewhere: () => null,
    controls: writable(false),
    time: writable<PlayerTime>({ position: 0, duration: 0, buffered: 0, seeking: false }),
    tracks: writable(NO_TRACKS),
    autoLine: writable<AutoChoice | null>(null),
    subtitleFiles: null,
    touch: null,
    chooseTrack: ignore,
    press: ignore,
    openGuide: ignore,
    tap: ignore,
    togglePause: ignore,
    play: ignore,
    pause: ignore,
    seekKey: ignore,
    skip: ignore,
    scrub: ignore,
    scrubbing: writable(false),
    zap: ignore,
    zapBack: () => false,
    show: ignore,
    onBack: () => false,
    leave,
    retry: leave,
    next: writable<NextUp | null>(null),
    autoplay: null,
    films: null,
    playFilm: ignore,
    season: writable<SeasonNow | null>(null),
    playEpisode: ignore,
    onScreen: writable(NOTHING),
    keptAt: () => 0,
    stepped: writable(false),
    stepFilm: () => false,
    input: ignore,
    linkWarning: links,
    external: writable<readonly ExternalKind[]>([]),
    openExternal: NO_LINK,
    playNext: ignore,
    sources: null,
    dispose: ignore,
  };
}

export function createPlayerModel(
  ctx: AppContext,
  handoff: Handoff,
  params: RouteParams,
  uiMode: UiMode,
  /** The device has a file picker (PLY-07a; `PlayerDeps.subtitleFiles`). */
  filePicker = false,
  /** The first-use link warning (US-45a; `PlayerDeps.links`, shared with the film page). */
  links: LinkWarning = createLinkWarning(),
  /** The starts found refused (US-51b; `PlayerDeps.busyRetry`). */
  refused: ReadableStore<BusyRefusal | null> = NO_REFUSAL,
  /** The volume a touch swipe chose, kept for the page's session (US-42c; the feature's). */
  volumeMemory: VolumeMemory = { level: null },
  /** Other sources (US-65; `PlayerDeps.sources`): null with one saved account. */
  sources: PlayerSources | null = null,
  /** Autoplay next episode (US-35); grouped Live TV's lists for the list over the video (US-67b). */
  more: Pick<PlayerDeps, 'autoplay' | 'grouped'> = {},
  /** The parts that came with the screen (CHORE-SIZE-18). */
  parts: PlayerParts = {},
): PlayerModel {
  const playback = playbackOf(ctx);
  const { clock } = ctx;
  const back = (): void => void ctx.navigation.back();
  const handed = handoff.ctx;
  // The route holds IDs only (03 §3.6): the item comes from the launcher, for this route only.
  if (handed === null || handed.item.kind !== params['kind'] || handed.item.id !== params['id']) {
    return unplayable(uiMode, back, links);
  }
  // Another account's item may have the same ID (US-69): a route that names its account wants that one.
  const account = params[ACCOUNT_PARAM];
  if (account !== undefined && account !== handed.accountId) {
    return unplayable(uiMode, back, links);
  }
  const item: PlayContext = handed;
  const live = item.item.kind === 'live';
  const { catalogue, languages } = ctx.services;
  const from = handoff.from ?? {};
  /** A channel resumed without its list (US-16): the list is looked for once the picture is there. */
  const behind =
    live && item.zapList === undefined && catalogue !== undefined
      ? createListBehind({
          clock,
          find: async (signal) => {
            const { findList } = await import('./find-list.ts');
            const { grouped } = more;
            return findList({ clock, catalogue, languages, grouped }, item, from, signal);
          },
          say: (what) =>
            ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(`player.list.${what}`) }),
        })
      : null;
  const stopBehind = playback.state.subscribe(({ s }) => {
    if (s === 'playing' || s === 'failed') behind?.start();
  });
  const zapping = createZapping({
    playback,
    clock,
    item,
    handoff,
    behind,
    onLeave: () => leaveRun(),
  });

  const settled = writable(false);
  // The film or episode on screen: the handed-over one, then each next episode (US-36).
  const onScreen = writable<PlayContext>(item);
  // ⋯ More's kinds (US-45d): Copy stream link and Open in another app, where the device offers them.
  const external = derived([onScreen], ([film]) =>
    playback.externalOptions(film).filter((kind) => kind === 'copy-link' || opensApp(kind)),
  );
  // A copy of the card chosen here (CORE-20) plays as what the person chose, with no origin: it is
  // this screen's too, though the film on screen stays the one before it until it plays. So is the
  // account's next copy, which follows one that doesn't start.
  let picked: ItemKey | null = null;
  // Other sources (US-65): the policy's run while it is this screen's. A zap press leaves the run's
  // failure behind at once (`leftRun`), before the policy sees the zap settle.
  let leftRun: FailedPlay | null = null;
  /** The item the screen is on: a film's own; a channel's tuned now, else the last tuned. */
  const screenCtx = (
    state: PlaybackState,
    banner: ChannelBanner | null,
    film: PlayContext,
  ): PlayContext => {
    if (!live) return film;
    const tunedNow = contextOf(state);
    return tunedNow !== null && tunedNow.itemKey === zapping.mine(banner)
      ? tunedNow
      : zapping.current();
  };
  const ownedRun = derived(
    [sources?.state ?? NO_RUN, playback.state, playback.banner, onScreen],
    ([run, state, banner, film]): SourcesRun | null =>
      ownRun(run, leftRun, screenCtx(state, banner, film), picked),
  );
  /** A zap is pressed (a key, ▲ ▼, Last channel, the list, a swipe): the run stays behind. */
  const leaveRun = (): void => {
    kept = null;
    const run = ownedRun.get();
    if (run !== null) leftRun = run.failure;
  };
  // The view before the state's change: `viewOf` reads it (a reopen, a failure after play). The
  // model listens to `view` for as long as it lives, so this sees every state.
  let shown: PlayerView = STARTING;
  // A failure keeps its words through another app and a copied link: the controller stays `failed`
  // on that item (BUG-PLY-12), so the view follows it as ever. Not once other sources tried a copy
  // (US-65): the controller is on the copy then, while the panel words the first source's failure,
  // whose link or app is asked for, so it stops, and the policy's run ends with it. The panel stays
  // as it was (`kept`), without the run's offers, until something starts here: Try again, a zap,
  // another film or episode.
  let kept: PlayerView | null = null;
  /** The key of what this screen plays: a channel tuned now, a film's own, a copy chosen here. */
  const mineIn = (
    state: PlaybackState,
    banner: ChannelBanner | null,
    film: PlayContext,
  ): ItemKey => {
    if (live) return zapping.mine(banner);
    const on = contextOf(state);
    return picked === null || (on !== null && chosenOf(on).itemKey !== picked)
      ? film.itemKey
      : picked;
  };
  // The item that failed here: Copy stream link resolves its link, again on the dialog's Try again.
  let failedOn: PlayContext | null = null;
  // Play/Pause on a film asks for a state the controller's may not show yet (CHORE-UI-9): while the
  // stream opens again at a place (a far seek, the long pause), its `starting` has no pause, nor has
  // `recovering`, and it ends paused or playing as asked last. The button shows the ask at once; the
  // ask ends once the controller's state shows it, at a seek, and at a start.
  let asked: boolean | null = null;
  const asking = writable(0);
  // The item this screen is on is the last zap's target; while the controller's banner names one,
  // a release or an idle state is a zap on its way, never "stopped" (DESIGN.md §8.2, §8.4).
  const view = derived(
    [playback.state, settled, playback.banner, onScreen, asking, ownedRun],
    ([state, done, banner, film, , run]) => {
      const mine = mineIn(state, banner, film);
      if (kept !== null) {
        shown = kept;
        return shown;
      }
      // The policy handles this screen's failure: its panel stays through every try (US-65).
      if (run !== null) {
        if (!live && run.s === 'trying' && state.s === 'starting' && !state.ctx.origin) {
          picked = state.ctx.itemKey;
        }
        shown = runView(run.failure, shown);
        asked = null;
        failedOn = run.failure.ctx;
        return shown;
      }
      shown = viewOf(state, mine, done && !zapping.aiming(banner), shown);
      if (shown.s === 'recovering' && asked !== null) shown = reconnecting(shown.attempt, asked);
      if (shown.s !== 'playing' || shown.paused === asked) asked = null;
      else if (asked !== null && shown.buffering === true) shown = { ...shown, paused: asked };
      failedOn = shown.s === 'failed' && state.s === 'failed' ? state.ctx : null;
      return shown;
    },
    sameView,
  );
  /** Play/Pause on what `pausable` says: the controller's, and the ask shown at once. */
  const togglePlayback = (now: { readonly paused: boolean }): void => {
    playback.togglePause();
    if (live && view.get().s !== 'recovering') return;
    asked = !now.paused;
    asking.set(asking.get() + 1);
  };
  const forgetAsk = (): void => {
    asked = null;
  };
  // Previous and next film (US-70): a film's list, its own category's once it plays.
  /** What an item is read from: the page's own, another account's for a copy chosen there. */
  const servicesAt = servicesOf(ctx, item.accountId);
  const films =
    item.item.kind === 'movie'
      ? createFilms({
          clock,
          film: onScreen,
          catalogue,
          languages,
          libraryOf: (film) => servicesAt(film.accountId).library,
          listWith: sources?.listWith,
        })
      : null;
  const stepped = writable(false);
  const elsewhere = (accountId = onScreen.get().accountId): AccountId | null =>
    accountId === item.accountId ? null : accountId;
  /** Another film than the one handed over is on screen: Back opens its page (AC10). */
  const movedTo = (): PlayContext | null => {
    const film = onScreen.get();
    return films !== null && film.itemKey !== item.itemKey ? film : null;
  };
  /**
   * The page of the film stepped to, in the player's place (AC10). Not over the page of the film the
   * player was opened from: Back comes back to that one, which then shows this film (movie-detail).
   */
  const openFilmPage = (): boolean => {
    const film = movedTo();
    if (film === null || handoff.onPage === true) return false;
    // The page of its account (US-69): the route named this screen's unless it was the one in use.
    const its = elsewhere() ?? account;
    return ctx.navigation.navigate(accountPath(moviePath(film.item.id), its, ''), {
      replace: true,
    });
  };
  const leave = (): void => {
    if (!openFilmPage()) back();
  };
  const heading = derived([onScreen], ([film]) => film.item.title);
  // `failedOn` moves with `view`: each failure has an error of its own.
  const container = derived([view, onScreen], ([, film]) =>
    live ? undefined : (failedOn ?? film).item.container,
  );
  // The busy start's retry (US-51b): a refusal told while the controller releases for it names the
  // item that waits; it stays named through the try's `starting`, and goes with anything else
  // (playing, failed, a zap's release). A refusal told before this screen opened is not this one's.
  let told = refused.get();
  let waiting: ItemKey | null = null;
  const busyRetry = derived(
    [refused, playback.state, playback.banner, onScreen],
    ([refusal, state, banner, film]) => {
      if (refusal !== told) {
        told = refusal;
        if (refusal !== null && state.s === 'releasing') waiting = refusal.itemKey;
      }
      if (!retryingAfterRefusal(state)) waiting = null;
      return waiting === mineIn(state, banner, film);
    },
  );
  const controls = writable(true);
  const preview = writable<number | null>(null);
  const time = derived(
    [playback.position, preview, view, stepped, onScreen],
    ([position, head, now, moved, film]): PlayerTime => {
      // A film stepped to and not playing yet: where it starts, not where the one before is.
      if (moved && now.s === 'starting' && films !== null) {
        const facts = films.factsOf(film);
        const start = film.startAtSec ?? 0;
        return {
          position: start,
          duration: facts.durationSec ?? 0,
          buffered: start,
          seeking: false,
        };
      }
      return {
        position: head ?? position.current,
        duration: live ? 0 : (position.duration ?? 0),
        // Read from the one <video>, or from the app's picture, as the position moves (at most 4 times a
        // second): the controller's position has no buffered range (a contract field to add later, see the PR).
        buffered: live
          ? 0
          : bufferedEnd((ctx.video.element ?? ctx.video.under)?.buffered, position.current),
        seeking: head !== null,
      };
    },
  );

  let left = false;
  /** A finger or the mouse holds the time. */
  const scrubbing = writable(false);
  /** An episode's next one (US-36): with a catalogue to read the series' details from. */
  const episodes =
    item.item.kind === 'episode' && catalogue !== undefined
      ? createEpisodeNext({ account: item.accountId, catalogue }, servicesAt)
      : null;
  episodes?.follow(item);
  const stopFollowing = onScreen.subscribe((film) => episodes?.follow(film));
  /** The seasons and episodes to choose from (US-34b): of the account that plays. */
  const seasons = episodes === null ? null : createSeasonFollower(servicesAt);
  let standIn: PlayContext | null = null;
  const followSeasons = (): void => {
    const film = onScreen.get();
    // Between two states the copy is still the one that played last.
    const on = contextOf(playback.state.get()) ?? standIn;
    standIn = on?.origin !== undefined && isOurs(on, film.itemKey) ? on : null;
    seasons?.follow(film, standIn);
  };
  followSeasons();
  const stopSeasons =
    seasons === null
      ? []
      : [playback.state.subscribe(followSeasons), onScreen.subscribe(followSeasons)];
  /**
   * The channel list over the video (US-21): live, with a catalogue to read the categories from. Its
   * part is there before a channel's screen is (./index.ts).
   */
  const list = parts.guide;
  const makeGuide =
    live && catalogue !== undefined && list !== undefined
      ? (channel: PlayContext) =>
          list.createChannelGuide({
            ctx,
            catalogue,
            item: channel,
            ...list.groupedGuide(more.grouped),
            channel: zapping.channel,
            // A channel chosen there is a zap's target: the banner names it, the controls stay hidden.
            tune(next) {
              if (left) return;
              if (next.item.kind === 'live') leaveRun();
              zapping.tune(next);
              // The channel already there takes `next` and stays as it is: one that the platform paused
              // (a call, another app's sound) plays, since it was chosen (AND-04).
              const now = pausable();
              const there = playback.state.get();
              if (now?.paused === true && 'ctx' in there && there.ctx === next) togglePlayback(now);
            },
            relist: (next, from) => !left && zapping.relist(next, from),
          })
      : null;
  const lateGuide =
    behind === null || makeGuide === null ? undefined : list?.createLateGuide(makeGuide, item);
  const guide = lateGuide ?? makeGuide?.(item) ?? null;
  const stopFound = behind?.list.subscribe((zapList) => {
    // Another channel was chosen meanwhile, in a list of its own.
    if (zapList !== null && sameChosen(zapping.current(), item)) {
      lateGuide?.take({ ...item, zapList });
    }
  });
  /** The channel list is open: the controls stay hidden under it. */
  const guideOpen = (): boolean => guide !== null && guide.panel.get() !== 'closed';

  // The 5-s count (US-42 AC2): one timer, re-armed for the rest when input came since, so a mouse
  // moving over the picture doesn't make a timer per event.
  let lastInput = 0;
  let hideTimer: Unsubscribe | undefined;
  const cancelHide = (): void => {
    hideTimer?.();
    hideTimer = undefined;
  };
  /**
   * Only while a film or a channel plays: not starting, paused, dragging, failed or stopped, and
   * not under a menu or a dialog (its trigger keeps the focus to come back to).
   */
  const covered = ctx.overlays.dialogOpen;
  const mayHide = (): boolean => {
    const now = view.get();
    return (
      !left &&
      controls.get() &&
      now.s === 'playing' &&
      !now.paused &&
      now.buffering !== true &&
      !scrubbing.get() &&
      !covered.get()
    );
  };
  const due = (): void => {
    hideTimer = undefined;
    if (!mayHide()) return;
    const rest = lastInput + CONTROLS_HIDE_MS - clock.monotonic();
    if (rest > 0) hideTimer = clock.after(rest, due);
    else controls.set(false);
  };
  const arm = (): void => {
    lastInput = clock.monotonic();
    if (!mayHide()) cancelHide();
    else if (hideTimer === undefined) hideTimer = clock.after(CONTROLS_HIDE_MS, due);
  };
  const show = (): void => {
    // Under the channel list a mouse moving, or any input, is the list's: its 10-s count.
    if (guide !== null && guideOpen()) {
      guide.input();
      return;
    }
    controls.set(true);
    arm();
  };
  const hide = (): void => {
    cancelHide();
    controls.set(false);
  };

  // The seek head and its commit, 500 ms after the last press (05 §4.11.1).
  let commitTimer: Unsubscribe | undefined;
  const cancelCommit = (): void => {
    commitTimer?.();
    commitTimer = undefined;
  };
  const dropHead = (): void => {
    cancelCommit();
    scrubbing.set(false);
    preview.set(null);
  };
  const commit = (): void => {
    cancelCommit();
    const target = preview.get();
    if (target === null) return;
    // A seek's reopen ends as the film was when it began: no older ask stands for it.
    forgetAsk();
    // The controller samples the position at once, so the head doesn't jump back.
    playback.seekTo(target);
    preview.set(null);
  };
  const commitLater = (): void => {
    cancelCommit();
    commitTimer = clock.after(SEEK_COMMIT_MS, commit);
  };
  const seekable = (): boolean => !live && view.get().s === 'playing';
  /**
   * The head moves; the controls show with it, or hide for a double-tap's feedback (US-42c). The
   * seconds it really moved, held at the film's start and end (CHORE-PLAYER-12: the feedback says
   * so); null when nothing can seek now.
   */
  const moveHead = (deltaSec: number, reveal = true): number | null => {
    if (!seekable()) return null;
    const { current, duration } = playback.position.get();
    const from = preview.get() ?? current;
    const to = clampTo(from + deltaSec, duration);
    preview.set(to);
    if (reveal) show();
    else hide();
    commitLater();
    return to - from;
  };
  /** The controls were on the screen when the time was taken hold of. */
  let shownBefore = true;
  const scrub = (sec: number, phase: 'move' | 'end' | 'cancel'): void => {
    const { duration = 0 } = playback.position.get();
    const can = seekable() && duration > 0;
    if (phase === 'cancel' || (phase === 'end' && !can)) {
      const held = scrubbing.get();
      dropHead();
      // All as it was: a Back that comes next leaves the film, and doesn't only hide what the finger brought.
      if (held) (shownBefore ? show : hide)();
      return;
    }
    if (!can) return;
    if (!scrubbing.get()) shownBefore = controls.get();
    cancelCommit();
    preview.set(clampTo(sec, duration));
    scrubbing.set(phase === 'move');
    if (phase === 'end') commit();
    // While the finger is down the controls stay (mayHide).
    show();
  };

  // Where a stopped or failed film starts again (US-40 saves it for good with PLY-01b): where it
  // played, or the place a reopen goes to (BUG-SEEK-1); never a release's reset to 0.
  let lastPosition: { readonly current: number; readonly duration?: number } = { current: 0 };
  const keepPosition = (position: typeof lastPosition): void => {
    const state = playback.state.get().s;
    if (view.get().s === 'playing' && (state === 'playing' || state === 'starting')) {
      lastPosition = position;
    }
  };
  const stopPositions = playback.position.subscribe(keepPosition);
  // Undefined before a first frame here (the hand-over's place, a Resume's); 0, from the start, at
  // or near its end (CHORE-UI-9: Play again once it ended, even when it was opened at a place).
  const resumeAt = (): number | undefined => {
    const { current, duration } = lastPosition;
    if (current <= 0) return undefined;
    if (duration !== undefined && current >= duration - RESUME_BEFORE_END_SEC) return 0;
    return Math.floor(current);
  };

  // A menu or a dialog closed: the 5-s count starts again from now.
  const stopCovered = covered.subscribe((open) => {
    if (open) cancelHide();
    else arm();
  });
  const autoLine = watchAutoChoice(playback.tracks, clock);

  // A subtitle file (PLY-07a): a film or an episode, where the device has a picker and the
  // controller takes them. While the picker is open, a stop (the page hidden) is remembered.
  const outside = filePicker && !live ? outsideSubtitlesOf(playback) : null;
  const files =
    outside === null
      ? null
      : createSubtitleFiles({
          control: outside,
          item: () => onScreen.get().itemKey,
          // A step's film or episode is on screen before the controller lets the last one go.
          away: () => left || moving !== null || settleFilm !== undefined,
          tell(news) {
            const { t } = ctx.i18n.translator.get();
            const text =
              news.kind === 'added' ? t('tracks.file.added', news.name) : t(FILE_NEWS[news.kind]);
            ctx.overlays.showToast(
              news.kind === 'not-loaded' ? { text, durationMs: NOT_LOADED_MS } : { text },
            );
          },
        });
  let picking = false;
  let stoppedWhilePicking = false;

  // The next copy of the account, which followed by itself, failed too (CORE-20): unless the film on
  // screen had played, it has taken its place, so its words, Try again and Next film are its own.
  const stopTaking = ownedRun.subscribe((run) => {
    const failed = run?.failure.ctx;
    if (failed?.itemKey !== picked || failed?.origin !== undefined) return;
    if (failed.itemKey !== onScreen.get().itemKey) onScreen.set(failed);
  });

  let was = view.get();
  const stopWatching = view.subscribe((now) => {
    const before = was.s;
    if (picking && now.s === 'stopped') stoppedWhilePicking = true;
    const reopening = now.s === 'playing' && now.buffering === true;
    const wasReopening = was.s === 'playing' && was.buffering === true;
    was = now;
    zapping.follow(now.s);
    if (now.s === 'playing') {
      keepPosition(playback.position.get());
      // The copy of the card chosen plays: it is the film on screen from now on, as after Next film.
      // Not one that keeps its origin (on one server it has the same key), nor a channel.
      const on = playback.state.get();
      if (!live && on.s === 'playing' && on.ctx.origin === undefined && on.ctx.itemKey === picked) {
        onScreen.set(on.ctx);
      }
      // A film with no list plays: its own category is read now (US-70 AC2), never before.
      films?.read();
    }
    // A channel, opened or zapped to, keeps the controls as they were: the banner names it (05
    // §4.11.3, §4.11.6); a pause the platform made shows them, with Play. The film opening again at
    // a place shows its controls, with the seek bar's Loading marker.
    if (now.s === 'playing' && before !== 'playing') {
      if (live && !now.paused) arm();
      else show();
    } else if (reopening && !wasReopening) show();
    else if (now.s === 'failed' || now.s === 'stopped') {
      dropHead();
      hide();
      // Its panel takes the focus: the list over the video goes.
      guide?.close();
    } else arm();
  });

  // Each start's turn: a play() that a newer one replaced settles, and says nothing of the newer.
  let plays = 0;
  /** A start of this screen's item: `play` asks the controller, or the policy (US-65). */
  const begin = (play: () => Promise<void>): void => {
    kept = null;
    picked = null;
    forgetAsk();
    settled.set(false);
    dropHead();
    cancelHide();
    // The title shows at once while a film starts; a channel's banner names it instead, the
    // controls on demand (05 §4.11.6: "Banner (live) or title (VOD) at once"; US-23 AC1).
    controls.set(!live);
    zapping.show();
    plays += 1;
    const turn = plays;
    // `play()` never rejects: a failure is the `failed` state (PlaybackController).
    void play().then(() => {
      if (!left && turn === plays) settled.set(true);
    });
  };
  const start = (
    startAtSec?: number,
    // After a zap, the channel zapped to; after Next episode, that episode: Try again and Play
    // again start it (US-20, US-36).
    ctxNow: PlayContext = live ? zapping.current() : onScreen.get(),
  ): void => {
    const request = startAtSec === undefined ? ctxNow : { ...ctxNow, startAtSec };
    begin(() => playback.play(request));
  };
  start();

  /** The screen moves to another episode: its title at once, "Starting…" until it plays. */
  const moveTo = (film: PlayContext): void => {
    kept = null;
    picked = null;
    settled.set(false);
    shown = STARTING;
    lastPosition = { current: 0 };
    dropHead();
    cancelHide();
    controls.set(true);
    onScreen.set(film);
  };
  // Next episode, while it reads the details again; an episode chosen meanwhile takes its place.
  let moving: object | null = null;
  const playNext = (): void => {
    const known = episodes?.next.get() ?? null;
    const phase = view.get().s;
    if (left || moving !== null || episodes === null || known === null) return;
    // A failed episode too (US-51c): its bottom row keeps Next episode.
    if (phase !== 'playing' && phase !== 'stopped' && phase !== 'failed') return;
    const from = onScreen.get();
    const before = { view: view.get(), position: lastPosition };
    const turn = (moving = {});
    // Just in time (AC2): the details again, fetched first when older than 6 h. The episode on
    // screen plays on meanwhile; `play()` lets it go before the next one's stream is asked for.
    const resolving = episodes.resolve(from);
    moveTo(known.ctx);
    void resolving.then((found) => {
      if (left || moving !== turn) return;
      moving = null;
      if (found === null) {
        // The fresh details end here: back to the episode that was on screen, as it was.
        settled.set(true);
        shown = before.view;
        lastPosition = before.position;
        onScreen.set(from);
        return;
      }
      onScreen.set(found.ctx);
      start();
    });
  };

  // Previous and next film (US-70 AC5): the film the presses aim at plays 400 ms after the last one;
  // until then the one on screen before them goes on, and is where a run of presses may come back.
  let settleFilm: Unsubscribe | undefined;
  let leaving: {
    readonly film: PlayContext;
    readonly picked: ItemKey | null;
    readonly leftRun: FailedPlay | null;
    readonly view: PlayerView;
    readonly position: typeof lastPosition;
  } | null = null;
  const stepFilm = (step: 1 | -1): boolean => {
    if (left || films?.listed() !== true) return false;
    const target = films.step(step);
    if (target !== null) aimAt(films, target); // null: the list's end, which the screen says
    return true;
  };
  /** The screen is on `target` at once; it plays 400 ms after the last such press. */
  const aimAt = (films: Films, target: PlayContext): void => {
    settleFilm?.();
    settleFilm = undefined;
    leaving ??= {
      film: onScreen.get(),
      picked,
      leftRun,
      view: view.get(),
      position: lastPosition,
    };
    leaveRun();
    if (leaving.film.itemKey === target.itemKey) {
      // Back on the film that plays (or failed, or ended): as it was, never asked for again.
      const was = leaving;
      leaving = null;
      if (was.view.s !== 'starting') settled.set(true);
      shown = was.view;
      lastPosition = was.position;
      // A copy chosen there may still be starting, or the account's next one play by now: it is this
      // screen's again, and so is the run of a failure, with its offers.
      const on = contextOf(playback.state.get());
      const now = on === null ? null : chosenOf(on).itemKey;
      picked = now === null || now === was.film.itemKey ? was.picked : now;
      leftRun = was.leftRun;
      onScreen.set(was.film);
      return;
    }
    stepped.set(true);
    moveTo(films.resumed(target));
    settleFilm = clock.after(DEFAULT_SETTLE_MS, () => {
      settleFilm = undefined;
      leaving = null;
      if (left) return;
      // Read again: the film left just before may be this one (AC4).
      onScreen.set(films.resumed(target));
      start();
    });
  };

  const autoplay =
    episodes === null
      ? null
      : createAutoplay({
          clock,
          view,
          time,
          next: episodes.next,
          enabled: more.autoplay ?? AUTOPLAY_ON,
          episode: () => onScreen.get().itemKey,
          playNext,
          stop() {
            // Once the episode ended its stream is let go already (US-35 AC3).
            if (!left && view.get().s !== 'stopped') void playback.stop('idle-timeout');
          },
        });

  // The next episode that only another account has (CORE-20): the end screen's offer, on a press.
  const nextThere =
    episodes === null || sources === null
      ? null
      : watchNextElsewhere({
          find: (episode, signal) => sources.nextElsewhere(episode, signal),
          view,
          own: episodes.next,
          episode: () => onScreen.get(),
          nicknameOf: (id) => nicknameOf(sources.accounts.get(), id),
          servicesOf: servicesAt,
          clock,
        });

  const retry = (): void => {
    // Try again plays the first source from its own account (US-65; 05 §4.11.7), after the
    // policy's run or a copy's failure; the policy goes on from where the failed play was. Not once
    // another app ended the run (`kept`): the policy has nothing to go on from.
    if (
      sources !== null &&
      kept === null &&
      failedOn !== null &&
      (ownedRun.get() !== null || failedOn.origin !== undefined)
    ) {
      begin(() => sources.retryOrigin());
      return;
    }
    // A film goes on from where it was, or was seeking to (BUG-SEEK-1): after a stop, and after
    // a failure, whether it came before the first frame of a retry or after a frame. Once it
    // played to its end, Play again plays it from its start (CHORE-UI-9). A film's screen item is
    // its first source: a copy never takes its place.
    const now = view.get();
    if (!live) start(now.s === 'stopped' && now.ended === true ? 0 : resumeAt());
    // A channel's last tuned context is the copy other sources tried: once a copied link or
    // another app ended their run (`kept`), Try again plays the first source of the failure the
    // panel words, from its own account, as a plain start (F2; 05 §4.11.7).
    else if (kept !== null && failedOn !== null) start(undefined, firstSource(failedOn));
    else start();
  };

  const subtitleFiles: PlayerSubtitleFiles | null =
    files === null
      ? null
      : {
          outside: files.outside,
          picking() {
            picking = true;
            stoppedWhilePicking = false;
          },
          picked(file) {
            const resume = picking && stoppedWhilePicking;
            picking = false;
            stoppedWhilePicking = false;
            if (left) return;
            if (file !== null) void files.load(file);
            // The film never waits for the file, nor for what reads it (CHORE-SIZE-17).
            if (resume && view.get().s === 'stopped') retry();
          },
          shift(deltaSec) {
            show();
            files.shift(deltaSec);
          },
        };

  const playingNow = (): { readonly muted: boolean; readonly paused: boolean } | null => {
    const now = view.get();
    return now.s === 'playing' ? now : null;
  };
  /**
   * What Play and Pause act on, or null: what plays, or reconnects. A person can't pause a channel
   * (LIVE-20 is Later): there, it is the platform's pause alone, which Play takes away, and which
   * Pause gives back while the channel still reconnects.
   */
  const pausable = (): { readonly paused: boolean } | null => {
    const now = view.get();
    if (now.s === 'recovering') {
      return live && now.paused === undefined ? null : { paused: now.paused === true };
    }
    return now.s === 'playing' && (!live || now.paused) ? now : null;
  };
  const openGuide = (): void => {
    if (guide === null || left) return;
    const open = (): void => {
      hide();
      guide.open();
    };
    // Without its list, it opens on the categories: one can be chosen there when none was found.
    if (behind !== null && zapping.current().zapList === undefined) behind.whenThere(open, open);
    else open();
  };
  const tap = (): void => {
    if (guide !== null && guideOpen()) {
      guide.close();
      return;
    }
    // A failure keeps its controls up and a stop its panel (US-51c): a tap beside them changes
    // nothing, nor the hidden controls' store (CHORE-PLAYER-12).
    if (panelUp(view.get())) return;
    const now = playingNow();
    if (now?.muted === true) {
      playback.unmute();
      show();
    } else if (controls.get()) hide();
    else show();
  };

  // The finger's gestures (US-42c), touch mode only. The volume where the page can set it (not
  // iOS Safari): the session's level goes back on the one <video> as the screen opens.
  const element = ctx.video.element;
  const sound = uiMode === 'touch' && element !== null && settableVolume(element) ? element : null;
  if (sound !== null && volumeMemory.level !== null) sound.volume = volumeMemory.level;
  /**
   * Nothing over the picture (the channel list, a menu, a dialog) and something on it; a failed or
   * a stopped channel still zaps (US-51c, BUG-PLY-13: its panel sits above the row, the picture
   * around it).
   */
  const offers = (): GestureOffers => {
    const now = view.get();
    const channel = () => (zapping.canZap ? 'channel' : null);
    // With a list to step through (US-70 AC3), and never while its keys are there: Next film is one of them.
    const film = () =>
      films?.listed() === true && !controls.get() && !panelUp(now) ? 'film' : null;
    const open = !left && !guideOpen() && !covered.get();
    const clear = open && !panelUp(now);
    return {
      // Not while muted: a tap there turns the sound on at once, inside its gesture.
      seek: clear && !live && now.s === 'playing' && !now.muted,
      volume: clear && sound !== null ? sound.volume : null,
      zap: !open ? null : live ? channel() : film(),
      scrub: clear && !live && now.s === 'playing' && (playback.position.get().duration ?? 0) > 0,
    };
  };
  /** The time when a drag in the low part began; null for one that found the time held already. */
  let grip: number | null = null;
  const touch =
    uiMode === 'touch' && parts.touch !== undefined
      ? parts.touch.createPlayerTouch({
          clock,
          offers,
          tap,
          nudge: (direction) => moveHead(direction * SKIP_SEC, false),
          setVolume(level, done) {
            if (sound === null || left) return;
            sound.volume = level;
            volumeMemory.level = level;
            // The finger's lift is a user gesture: the sound of a muted start may come on now.
            if (done && level > 0 && playingNow()?.muted === true) playback.unmute();
          },
          hideControls: hide,
          drag(share, phase) {
            const { current, duration = 0 } = playback.position.get();
            if (phase === 'start') grip = scrubbing.get() ? null : (preview.get() ?? current);
            // Held by another finger, on the bar; or let go of meanwhile (the film failed).
            else if (!scrubbing.get()) grip = null;
            if (grip === null) return;
            scrub(grip + share * duration, phase === 'start' ? 'move' : phase);
          },
          zap(step) {
            if (left || stepFilm(step)) return;
            zapping.zap(step);
          },
        })
      : null;

  // The source line (US-65; 05 §4.11.3, §4.11.4): the account in use. While a run lasts, the
  // failure's; while the controller plays this screen's item (or a copy of it), its own; while a
  // zap waits, its target's; between two states, the last one named.
  let sourceNow: AccountId = item.accountId;
  const sourceId = derived(
    [playback.state, playback.banner, onScreen, ownedRun],
    ([state, banner, film, run]) => {
      const mine = mineIn(state, banner, film);
      const tunedNow = contextOf(state);
      if (run !== null) sourceNow = run.failure.ctx.accountId;
      else if (tunedNow !== null && isOurs(tunedNow, mine)) sourceNow = tunedNow.accountId;
      else if (!live) sourceNow = film.accountId;
      else if (banner !== null) sourceNow = pressAccount(banner, zapping.current()) ?? sourceNow;
      return sourceNow;
    },
  );
  // Followed for as long as the screen lives, so no state goes unseen.
  const stopSource = sources === null ? ignore : sourceId.subscribe(ignore);
  const nextStops = stopsFollower();
  const stops = derived([playback.state, ownedRun], ([state, run]) => nextStops(state, run));
  const stopStops = sources === null ? ignore : stops.subscribe(ignore);
  const sourcesModel: PlayerSourcesModel | null =
    sources === null
      ? null
      : {
          several: derived([sources.accounts], ([views]) => views.length >= 2),
          run: derived([ownedRun], ([run]) => run ?? IDLE),
          stops,
          source: derived([sourceId, sources.accounts], ([id, views]) =>
            views.length >= 2 ? nicknameOf(views, id) || null : null,
          ),
          on: derived(
            [sourceId, playback.state, playback.banner, onScreen],
            ([id, state, banner, film]) => {
              const now = contextOf(state);
              const mine = now !== null && isOurs(now, mineIn(state, banner, film));
              return { playing: id, origin: mine ? chosenOf(now).accountId : id };
            },
          ),
          notice: derived([sources.notice, sources.accounts], ([id, views]) => {
            if (id === 'version') return '';
            return id === null ? null : nicknameOf(views, id) || null;
          }),
          accounts: sources.accounts,
          lineOf: sources.lineOf,
          listable: () => kept === null,
          list: (signal) => (left ? null : sources.list(signal)),
          choose(candidate) {
            if (left) return;
            begin(() => {
              picked = candidate.itemKey;
              return sources.choose(candidate);
            });
          },
          retry() {
            if (!left) begin(() => sources.retryOrigin());
          },
          next: nextThere?.offer ?? NOT_ELSEWHERE,
          playNext() {
            const found = nextThere?.offer.get() ?? null;
            if (left || found === null) return;
            moveTo(found.ctx);
            start();
          },
        };

  return {
    playable: true,
    live,
    episode: item.item.kind === 'episode',
    title: item.item.title,
    heading,
    channelNumber: live ? item.item.num : undefined,
    channel: zapping.channel,
    banner: zapping.banner,
    canZap: zapping.canZap,
    lastWatched: zapping.last,
    beside: zapping.beside,
    guide,
    uiMode,
    view,
    busyRetry,
    container,
    // The account of the copy that failed, a channel's too: not the page's, nor that of the film on
    // screen (a copy that shows no picture never becomes it).
    elsewhere: () => elsewhere(failedOn?.accountId),
    controls,
    time,
    tracks: playback.tracks,
    autoLine: autoLine.line,
    subtitleFiles,
    touch,
    chooseTrack(track) {
      show();
      pickTrack(playback, track);
    },
    press() {
      const isMuted = playingNow()?.muted === true;
      const now = pausable();
      // A live channel playing, or on its way: the list over it (a muted start or a platform pause
      // takes OK first, as before).
      if (guide !== null && !panelUp(view.get()) && !isMuted && now?.paused !== true) {
        openGuide();
        return;
      }
      show();
      // Inside the press's user gesture, as the browser asks for sound (US-20b).
      if (isMuted) playback.unmute();
      else if (now !== null && (!live || now.paused)) togglePlayback(now);
    },
    tap,
    togglePause() {
      const now = pausable();
      if (live && now === null) {
        zapping.show();
        return;
      }
      show();
      if (now !== null) togglePlayback(now);
    },
    play() {
      const now = pausable();
      if (live && now?.paused !== true) {
        zapping.show();
        return;
      }
      show();
      if (now?.paused === true) togglePlayback(now);
    },
    pause() {
      const now = pausable();
      if (live && now?.paused !== false) {
        zapping.show();
        return;
      }
      show();
      if (now?.paused === false) togglePlayback(now);
    },
    seekKey(direction, event) {
      if (event.phase !== 'up') moveHead(direction * stepFor(event));
      // One seek, 500 ms after the release (05 §6.3).
      else if (preview.get() !== null) commitLater();
    },
    skip(deltaSec) {
      moveHead(deltaSec);
    },
    zap(step, by) {
      if (left) return;
      if (!zapping.zap(step)) return;
      if (by === 'button') show();
    },
    zapBack(by) {
      if (left) return false;
      if (zapping.last.get() !== null) leaveRun();
      if (!zapping.back()) return false;
      if (by === 'button') show();
      return true;
    },
    scrub,
    scrubbing,
    show,
    openGuide,
    onBack() {
      autoplay?.input();
      if (autoplay?.cancel() === true) return true;
      if (live || !controls.get() || view.get().s !== 'playing') return openFilmPage();
      hide();
      return true;
    },
    leave,
    next: episodes?.next ?? writable<NextUp | null>(null),
    autoplay,
    films,
    playFilm(index) {
      const target = films?.at(index) ?? null;
      if (left || films === null || target === null) return;
      if (target.itemKey !== onScreen.get().itemKey) aimAt(films, target);
    },
    season: seasons?.season ?? writable<SeasonNow | null>(null),
    playEpisode(episode) {
      const season = seasons?.season.get() ?? null;
      if (left || season === null || episode.id === season.playing) return;
      moving = null;
      const next = season.contextOf(episode);
      leaveRun();
      moveTo(next);
      start(next.startAtSec);
    },
    onScreen,
    keptAt: () => (live ? 0 : (resumeAt() ?? onScreen.get().startAtSec ?? 0)),
    stepped,
    stepFilm,
    input() {
      autoplay?.input();
    },
    playNext,
    retry,
    linkWarning: links,
    external,
    openExternal(kind) {
      if (left) return NO_LINK();
      const failed = failedOn;
      if (failed !== null) {
        if (!keepsFailure(playback.state.get(), failed)) kept = shown;
        return playback.openExternally(kind, failed);
      }
      // ⋯ More: the item the controller shows (after a zap, the channel tuned now); between two
      // states, a film's or episode's own (a channel's would be a guess).
      const state = playback.state.get();
      if (state.s !== 'idle' && state.s !== 'releasing') return playback.openExternally(kind);
      return live ? NO_LINK() : playback.openExternally(kind, onScreen.get());
    },
    sources: sourcesModel,
    dispose() {
      left = true;
      // The page under the player shows the film stepped to (US-70 AC10), and the grid its poster.
      handoff.film = movedTo();
      settleFilm?.();
      films?.dispose();
      autoplay?.dispose();
      cancelHide();
      cancelCommit();
      stopWatching();
      stopSource();
      stopStops();
      stopTaking();
      stopPositions();
      stopCovered();
      stopFollowing();
      for (const stop of stopSeasons) stop();
      nextThere?.dispose();
      episodes?.dispose();
      seasons?.dispose();
      autoLine.dispose();
      stopFound?.();
      stopBehind();
      behind?.dispose();
      guide?.dispose();
      touch?.dispose();
      zapping.dispose();
      sources?.leave();
      // Back, Close, Stop or any other way off the screen: the lease is released (US-47 AC3).
      void playback.stop('back');
    },
  };
}
