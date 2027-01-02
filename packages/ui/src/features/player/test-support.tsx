// Test support for the player's tests (US-42): the real shell, focus engine and player screen
// over a Home to come back to, a stand-in PlaybackController whose state and position each test
// writes, and a manual Clock (04 §6.2: tests never sleep). The stand-in zaps as the controller does
// (US-20; DESIGN.md §8): the banner within the press, the last press tuned 400 ms later; and goes
// back to the previous channel as it does (US-22; DESIGN.md §8.3), from the live channels that
// reached `starting`. Placeholders only: the server is provider.example, the items have made-up
// IDs and names. Imported by tests only. It takes subtitles from outside the stream as the controller does (PLY-07a): listed last,
// on as the user's pick, the offset in the `outsideText` store. A grid's films with their list, for
// Previous and Next film (US-70).
import {
  bannerOf,
  DEFAULT_SETTLE_MS,
  OUTSIDE_TEXT_ID,
  zapTarget,
  type BusyRefusal,
  type OutsideSubtitlesControl,
  type OutsideTextState,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemSummary,
} from '@salon/core/domain';
import {
  writable,
  type ChannelBanner,
  type Clock,
  type InputAction,
  type InputEvent,
  type PlaybackController,
  type PlaybackRoute,
  type PlaybackState,
  type PlaybackTracks,
  type PlayContext,
  type ReadableStore,
  type StillWatching,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { act } from 'preact/test-utils';
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { defineScreen } from '../../shell/screen.ts';
import { settle, warmUp } from '../../shell/test-support.tsx';
import type {
  AccountPages,
  AppServices,
  FeatureModule,
  PageAccount,
  VideoSlot,
} from '../../shell/types.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { loadRace } from '../../virtual/virtual-view.tsx';
import haltStyles from './halt.module.css';
import { filmPagePart } from './film-page-part.ts';
import { playerFeature, type PlayerFeature, type PlayerSources } from './index.ts';
import styles from './player.module.css';
import { episodesPart, sheetsPart } from './sheets.ts';

export { settle };

// The player's chunks, before the tests of every file that imports this support (CHORE-FLAKE-9).
warmUp(
  () => import('./player-screen.tsx'),
  () => import('./table-part.ts'),
  () => import('./guide-part.ts'),
  () => filmPagePart.load(),
  () => import('./touch.ts'),
  () => sheetsPart.load(),
  () => episodesPart.load(),
  loadRace,
);

/** Runs `fn` and flushes Preact's renders and effects. */
const sync = (fn: () => void): void => void act(fn);

/** A Clock whose timers run only when the test moves it on, in time order. */
export interface ManualClock extends Clock {
  /** Moves the time on by `ms`, running each timer due on the way at its own time. */
  advance(ms: number): void;
  /** Timers set and not yet run or cancelled. */
  pending(): number;
}

export function manualClock(): ManualClock {
  let now = 0;
  let seq = 0;
  let timers: { readonly at: number; readonly seq: number; readonly fn: () => void }[] = [];
  const next = (until: number) =>
    timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
  return {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      seq += 1;
      const timer = { at: now + Math.max(0, ms), seq, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      const until = now + ms;
      sync(() => {
        for (let timer = next(until); timer !== undefined; timer = next(until)) {
          const due = timer;
          timers = timers.filter((t) => t !== due);
          now = due.at;
          due.fn();
        }
        now = until;
      });
    },
    pending: () => timers.length,
  };
}

export const ROUTE: PlaybackRoute = { via: 'direct', engine: 'html5', confidence: 'expected' };

const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
const ACCOUNT_ID = accountIdFromBytes(new Array<number>(16).fill(3));

export const FILM: ItemSummary = {
  kind: 'movie',
  id: '92002',
  name: 'Film 92002',
  title: 'Film 92002',
  categoryIds: ['100'],
  container: 'mp4',
};

export const CHANNEL: ItemSummary = {
  kind: 'live',
  id: '501',
  name: 'Channel 501',
  title: 'Channel 501',
  categoryIds: ['200'],
  num: 7,
};

/** What a list hands the player for `item`. */
export const contextOf = (item: ItemSummary): PlayContext => ({
  accountId: ACCOUNT_ID,
  item,
  itemKey: itemKeyOf(LIBRARY, item.kind, item.id),
});

/** `count` channels numbered 11 and on, as a category lists them. */
export function liveChannels(count: number): ItemSummary[] {
  return Array.from({ length: count }, (_, i) => ({
    kind: 'live',
    id: String(601 + i),
    name: `Channel ${String(11 + i)}`,
    title: `Channel ${String(11 + i)}`,
    categoryIds: ['200'],
    num: 11 + i,
    image: `http://provider.example:8080/logos/${String(601 + i)}.png`,
  }));
}

/** What Live TV hands the player for entry `index` of `channels` (US-20: its zap list). */
export function zapContextOf(channels: readonly ItemSummary[], index: number): PlayContext {
  const entries = channels.map((item) => ({ item, itemKey: contextOf(item).itemKey }));
  const entry = entries[index];
  if (entry === undefined) throw new Error(`no channel ${String(index)}`);
  return {
    accountId: ACCOUNT_ID,
    item: entry.item,
    itemKey: entry.itemKey,
    zapList: { listId: 'category:200', entries, index },
  };
}

/** `count` films of category 100 as its grid lists them: "Film 1" (IDs from 701, years from 2001). */
export function filmList(count: number): ItemSummary[] {
  return Array.from({ length: count }, (_, i) => ({
    ...FILM,
    id: String(701 + i),
    name: `Film ${String(1 + i)}`,
    title: `Film ${String(1 + i)}`,
    year: 2001 + i,
  }));
}

/** What a film's page hands the player for entry `index` of its grid (US-70 AC2). */
export const filmContextOf = (films: readonly ItemSummary[], index: number): PlayContext => {
  const ctx = zapContextOf(films, index);
  const entries = ctx.zapList?.entries ?? [];
  return { ...ctx, zapList: { listId: 'category:100', entries, index } };
};

export interface FakePlayback extends PlaybackController, OutsideSubtitlesControl {
  readonly state: WritableStore<PlaybackState>;
  readonly position: WritableStore<{ readonly current: number; readonly duration?: number }>;
  /** The engine's tracks as the controller reports them (US-44a): each test writes its own. */
  readonly tracks: WritableStore<PlaybackTracks>;
  readonly selectAudio: Mock<PlaybackController['selectAudio']>;
  readonly selectText: Mock<PlaybackController['selectText']>;
  readonly play: Mock<PlaybackController['play']>;
  readonly stop: Mock<PlaybackController['stop']>;
  readonly unmute: Mock<PlaybackController['unmute']>;
  readonly togglePause: Mock<PlaybackController['togglePause']>;
  readonly seekTo: Mock<PlaybackController['seekTo']>;
  readonly seekBy: Mock<PlaybackController['seekBy']>;
  readonly banner: WritableStore<ChannelBanner | null>;
  readonly zap: Mock<PlaybackController['zap']>;
  readonly previousChannel: Mock<PlaybackController['previousChannel']>;
  /** "Still watching?" (US-47 AC2): the test asks; an answer closes it, as the controller does. */
  readonly stillWatching: WritableStore<StillWatching | null>;
  readonly confirmStillWatching: Mock<PlaybackController['confirmStillWatching']>;
  /** The external kinds offered (US-45): none unless the test gives some. */
  readonly externalOptions: Mock<PlaybackController['externalOptions']>;
  /**
   * PLY-13 and BUG-PLY-12 as the controller does them (`handOver`): `stop('external')` first, but
   * from that item's failure nothing, the failure stays; then `failed` unless the test answers
   * (Copy stream link's `show-link`, US-45a).
   */
  readonly openExternally: Mock<PlaybackController['openExternally']>;
  /** Subtitles from outside the stream (PLY-07a): a film's or an episode's, as the controller. */
  readonly outsideText: WritableStore<OutsideTextState | null>;
  readonly addSubtitles: Mock<OutsideSubtitlesControl['addSubtitles']>;
  readonly shiftSubtitles: Mock<OutsideSubtitlesControl['shiftSubtitles']>;
  /** The channels a settled zap started (US-20 AC3: one per burst). */
  readonly tuned: PlayContext[];
  /** What opened a stream, in turn: each `play` but one that the channel playing took, and each zap. */
  readonly started: PlayContext[];
  /** The context of the last `play`. */
  last(): PlayContext;
  /** The attempt under way plays now (a zap's, else the last `play`'s): paused or muted as given. */
  playing(flags?: { readonly paused?: boolean; readonly muted?: boolean }): void;
}

const ignore = (): void => undefined;

/** Nothing plays: no track (US-44 AC3: the menus hide). */
export const NO_TRACKS: PlaybackTracks = {
  audio: [],
  text: [],
  audioId: null,
  textId: null,
  audioBy: 'engine',
  textBy: 'engine',
};

/** The context the controller is on: its attempt's, whatever its state (DESIGN.md §8.1); null once stopped. */
const attemptOf = (state: PlaybackState): PlayContext | null =>
  state.s === 'idle' || state.s === 'releasing' ? null : state.ctx;

/**
 * What `openExternally(kind, ctx)` lets go first, as the controller (PLY-13, BUG-PLY-12): from the
 * failure of that item (the same account and key) nothing in-app is held, so the failure stays and
 * nothing is written; anything else is stopped, `stop('external')`.
 */
export function handOver(playback: FakePlayback, ctx?: PlayContext): Promise<void> {
  const state = playback.state.get();
  const item = ctx ?? attemptOf(state);
  const kept =
    state.s === 'failed' &&
    item !== null &&
    state.ctx.accountId === item.accountId &&
    state.ctx.itemKey === item.itemKey;
  return kept ? Promise.resolve() : playback.stop('external');
}

/**
 * A controller whose state the test writes: `play` goes to `starting`, `stop` to `idle`. With a
 * clock, `zap` and `previousChannel` work as the controller's (DESIGN.md §8.1, §8.3): the banner at
 * once, the last target started `DEFAULT_SETTLE_MS` after the last press, nothing when the burst
 * came back; the previous channel is the live one that reached `starting` before the one now.
 */
export function fakePlayback(clock?: Clock): FakePlayback {
  const state = writable<PlaybackState>({ s: 'idle' });
  const banner = writable<ChannelBanner | null>(null);
  const tracks = writable(NO_TRACKS);
  const outsideText = writable<OutsideTextState | null>(null);
  const stillWatching = writable<StillWatching | null>(null);
  const tuned: PlayContext[] = [];
  const started: PlayContext[] = [];
  let pending: PlayContext | null = null;
  let settle: (() => void) | null = null;
  // DESIGN.md §8.3: live contexts that reached `starting`, the one before and the one now.
  let previousCtx: PlayContext | null = null;
  // §8.1: the channel a stop left on the player's screen, until Back.
  let kept: PlayContext | null = null;
  let currentCtx: PlayContext | null = null;
  state.subscribe((st) => {
    if (st.s !== 'starting' || st.ctx.item.kind !== 'live') return;
    if (currentCtx === null || currentCtx.itemKey !== st.ctx.itemKey) previousCtx = currentCtx;
    currentCtx = st.ctx;
  });
  const base = (): PlayContext | null => pending ?? attemptOf(state.get()) ?? kept;
  /** The banner at once; `target` started after the settle delay, unless it is the attempt's. */
  const aim = (target: PlayContext, settleClock: Clock): void => {
    pending = target;
    banner.set(bannerOf(target));
    settle?.();
    settle = settleClock.after(DEFAULT_SETTLE_MS, () => {
      settle = null;
      pending = null;
      if (attemptOf(state.get())?.itemKey === target.itemKey) return;
      tuned.push(target);
      started.push(target);
      state.set({ s: 'starting', ctx: target, route: ROUTE, since: 0 });
    });
  };
  const last = (): PlayContext => {
    const now = state.get();
    const ctx = playback.play.mock.lastCall?.[0];
    if (ctx === undefined) throw new Error(`play was not called (${now.s})`);
    return ctx;
  };
  const playback: FakePlayback = {
    state,
    position: writable<{ readonly current: number; readonly duration?: number }>({ current: 0 }),
    banner,
    tuned,
    started,
    tracks,
    stillWatching,
    outsideText,
    addSubtitles: vi.fn<OutsideSubtitlesControl['addSubtitles']>((subtitles) => {
      const kind = playback.play.mock.lastCall?.[0].item.kind;
      if (kind !== 'movie' && kind !== 'episode') return false;
      const track = { id: OUTSIDE_TEXT_ID, kind: 'text' as const, label: subtitles.label };
      outsideText.set({ track, source: subtitles.source, offsetSec: 0 });
      const now = tracks.get();
      const text = [...now.text.filter((t) => t.id !== OUTSIDE_TEXT_ID), track];
      tracks.set({ ...now, text, textId: OUTSIDE_TEXT_ID, textBy: 'user' });
      return true;
    }),
    shiftSubtitles: vi.fn<OutsideSubtitlesControl['shiftSubtitles']>((deltaSec) => {
      const now = outsideText.get();
      if (now !== null) outsideText.set({ ...now, offsetSec: now.offsetSec + deltaSec });
    }),
    play: vi.fn<PlaybackController['play']>((ctx) => {
      settle?.();
      pending = null;
      banner.set(ctx.item.kind === 'live' ? bannerOf(ctx) : null);
      const now = state.get();
      const isOn = now.s === 'starting' || now.s === 'playing' || now.s === 'recovering';
      if (
        isOn &&
        ctx.item.kind === 'live' &&
        now.ctx.accountId === ctx.accountId &&
        now.ctx.itemKey === ctx.itemKey
      ) {
        // §8.5: the same channel takes the new context, with no new stream.
        currentCtx = ctx;
        state.set({ ...now, ctx });
        return Promise.resolve();
      }
      state.set({ s: 'starting', ctx, route: ROUTE, since: 0 });
      started.push(ctx);
      return Promise.resolve();
    }),
    zap: vi.fn<PlaybackController['zap']>((step) => {
      const from = base();
      const target = from === null ? null : zapTarget(from, step);
      if (target === null || clock === undefined) return;
      aim(target, clock);
    }),
    previousChannel: vi.fn<PlaybackController['previousChannel']>(() => {
      const from = base();
      if (from === null || from.item.kind !== 'live' || clock === undefined) return;
      const target =
        currentCtx !== null && currentCtx.itemKey === from.itemKey ? previousCtx : currentCtx;
      if (target !== null) aim(target, clock);
    }),
    togglePause: vi.fn<PlaybackController['togglePause']>(),
    unmute: vi.fn<PlaybackController['unmute']>(),
    seekBy: vi.fn<PlaybackController['seekBy']>(),
    seekTo: vi.fn<PlaybackController['seekTo']>(),
    selectAudio: vi.fn<PlaybackController['selectAudio']>(),
    selectText: vi.fn<PlaybackController['selectText']>(),
    confirmStillWatching: vi.fn<PlaybackController['confirmStillWatching']>(() => {
      stillWatching.set(null);
    }),
    externalOptions: vi.fn<PlaybackController['externalOptions']>(() => []),
    openExternally: vi.fn<PlaybackController['openExternally']>((_kind, ctx) =>
      handOver(playback, ctx).then(() => ({ result: 'failed' as const })),
    ),
    stop: vi.fn<PlaybackController['stop']>((reason) => {
      kept = reason === 'back' ? null : (attemptOf(state.get()) ?? kept);
      settle?.();
      settle = null;
      pending = null;
      banner.set(null);
      stillWatching.set(null);
      state.set({ s: 'idle' });
      return Promise.resolve();
    }),
    last,
    playing({ paused = false, muted = false } = {}) {
      // The attempt under way (a zap's), else the last `play`'s.
      const ctx = attemptOf(state.get()) ?? last();
      state.set({ s: 'playing', ctx, route: ROUTE, paused, muted });
    },
  };
  return playback;
}

export interface FakeFullscreen {
  /** What is in full screen now. */
  element(): Element | null;
  /** The elements asked for, in order. */
  readonly asked: Element[];
  /** Holds the next requests until `grant()`, as a browser that takes its time. */
  hold(): void;
  grant(): void;
  /** The browser leaves full screen by itself (Escape, Android's Back). */
  leave(): void;
  restore(): void;
}

/** The Fullscreen API, which happy-dom doesn't have: asked for, granted, left, with its event. */
export function fakeFullscreen(): FakeFullscreen {
  let element: Element | null = null;
  let held: (() => void)[] | null = null;
  const asked: Element[] = [];
  const show = (next: Element | null): void => {
    if (element === next) return;
    element = next;
    sync(() => void document.dispatchEvent(new Event('fullscreenchange')));
  };
  const define = (target: object, name: string, value: PropertyDescriptor): void =>
    void Object.defineProperty(target, name, { configurable: true, ...value });
  define(document, 'fullscreenEnabled', { value: true });
  define(document, 'fullscreenElement', { get: () => element });
  define(document, 'exitFullscreen', {
    value: () => {
      show(null);
      return Promise.resolve();
    },
  });
  define(HTMLElement.prototype, 'requestFullscreen', {
    value(this: Element) {
      asked.push(this);
      return new Promise<void>((resolve) => {
        const grant = (): void => {
          show(this);
          resolve();
        };
        if (held === null) grant();
        else held.push(grant);
      });
    },
  });
  return {
    element: () => element,
    asked,
    hold() {
      held = [];
    },
    grant() {
      for (const grant of held?.splice(0) ?? []) grant();
      held = null;
    },
    leave: () => show(null),
    restore() {
      for (const name of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
        Reflect.deleteProperty(document, name);
      }
      Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen');
    },
  };
}

/** The text Home shows, to know the player has gone. */
export const HOME_TITLE = 'Home';

const homeScreen = defineScreen({
  createModel: () => ({ dispose: ignore }),
  View: () => <h1>{HOME_TITLE}</h1>,
});

const home: FeatureModule = {
  id: 'home',
  routes: [{ pattern: '/home', topLevel: true, load: () => Promise.resolve(homeScreen) }],
};

export interface Player {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly playback: FakePlayback;
  readonly clock: ManualClock;
  readonly video: HTMLVideoElement;
  readonly feature: PlayerFeature;
  /** What the address bar was given, in order. */
  readonly writes: string[];
  /** Plays `item` from Home, as a list does, and waits for the player screen. */
  open(item: ItemSummary): Promise<PlayContext>;
  /** Plays a context as Live TV hands it over (US-20: with its zap list). */
  openContext(ctx: PlayContext): Promise<PlayContext>;
  /** The passive banner's words, or null when it doesn't show. */
  banner(): string | null;
  /** Runs `fn` (a store write, a click) and flushes the renders. */
  act(fn: () => void): void;
  /** One input event through the shell's pipeline (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase'], heldMs?: number): boolean;
  /** The button with this text or accessible name. */
  button(name: string): HTMLButtonElement;
  /** The picture: the focus target under the controls. */
  picture(): HTMLButtonElement;
  /** The film's seek bar, if it is in the page. */
  slider(): HTMLElement | null;
  /** The controls are shown. */
  shown(): boolean;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  text(): string;
  stop(): void;
}

const running: Player[] = [];

/** Unmounts every player the test started: `afterEach(stopPlayers)`. */
export function stopPlayers(): void {
  for (const player of running.splice(0)) player.stop();
  document.body.replaceChildren();
}

export interface PlayerOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** Under the staging origin: the shell's badge over the player (FND-07). Default: no. */
  readonly staging?: boolean;
  /** More services beside the stand-in controller: a catalogue, a library (US-36). */
  readonly services?: Omit<AppServices, 'playback'>;
  /** More pages beside Home and the player: a film's (US-70 AC10). */
  readonly pages?: readonly FeatureModule[];
  /** The saved accounts and the one in use (US-69): a play of another's names it in the route. */
  readonly accounts?: { readonly pages: AccountPages; readonly inUse: PageAccount };
  /** Settings → Autoplay next episode (US-35 AC2: `PlayerDeps.autoplay`). Default: on. */
  readonly autoplay?: ReadableStore<boolean>;
  /** The device has a file picker (PLY-07a: `PlayerDeps.subtitleFiles`). Default: no. */
  readonly subtitleFiles?: boolean;
  /** The starts the classifier found refused (US-51b: `PlayerDeps.busyRetry`). Default: none. */
  readonly busyRetry?: ReadableStore<BusyRefusal | null>;
  /**
   * Other sources (US-65: `PlayerDeps.sources`), made over the stand-in controller before the
   * player opens, as the root makes the policy. Default: none (one saved account).
   */
  readonly sources?: (playback: FakePlayback, clock: ManualClock) => PlayerSources | null;
  /** The Android app's picture under the page (AND-05a). Default: the web's `<video>`. */
  readonly slot?: VideoSlot;
}

/** The shell at `/home` with the player feature, the composition root's way. */
export async function startPlayer(options: PlayerOptions = {}): Promise<Player> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const clock = manualClock();
  const playback = fakePlayback(clock);
  const video = document.createElement('video');
  const writes: string[] = [];
  const host = document.createElement('div');
  document.body.append(host);
  const sources = options.sources?.(playback, clock) ?? null;
  const feature = playerFeature({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.subtitleFiles === undefined ? {} : { subtitleFiles: options.subtitleFiles }),
    ...(options.busyRetry === undefined ? {} : { busyRetry: options.busyRetry }),
    ...(sources === null ? {} : { sources: () => Promise.resolve(sources) }),
    ...(options.autoplay === undefined ? {} : { autoplay: options.autoplay }),
    ...(options.accounts === undefined
      ? {}
      : { session: { active: writable(options.accounts.inUse) } }),
  });
  const shell = createShell({
    env: { staging: options.staging === true },
    clock,
    i18n,
    features: [home, feature, ...(options.pages ?? [])],
    root: '/home',
    address: { read: () => '', write: (hash) => writes.push(hash) },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: { ...options.services, playback },
    video: options.slot ?? { element: video },
    ...(options.accounts === undefined
      ? {}
      : {
          accounts: options.accounts.pages,
          replaceActive: writable(options.accounts.pages.replace(options.accounts.inUse.id)),
        }),
    // The shell's mode is the player's, as the root makes them: the kit and the panel read it.
    ui: createUiMode({ detected: options.uiMode ?? 'desktop' }),
  });
  sync(() => shell.mount(host));
  await settle();
  const buttons = (): HTMLButtonElement[] => [...host.querySelectorAll('button')];
  const player: Player = {
    shell,
    engine,
    host,
    playback,
    clock,
    video,
    feature,
    writes,
    async open(item) {
      return player.openContext(contextOf(item));
    },
    async openContext(ctx) {
      sync(() => void feature.play(shell.context.navigation, ctx));
      await settle();
      return ctx;
    },
    banner() {
      const found = host.querySelector('[data-part="said"]');
      return found === null ? null : (found.textContent ?? '');
    },
    act: sync,
    press(action, phase = 'down', heldMs = 0) {
      let consumed = false;
      sync(() => {
        const event: InputEvent = { action, phase, heldMs, at: clock.monotonic(), source: 'keys' };
        consumed = shell.handle(event);
      });
      return consumed;
    },
    button(name) {
      const found = buttons().find(
        (button) => button.textContent === name || button.getAttribute('aria-label') === name,
      );
      if (found === undefined) throw new Error(`no "${name}" button`);
      return found;
    },
    picture() {
      const found = host.querySelector<HTMLButtonElement>(`.${styles.picture ?? 'none'}`);
      if (found === null) throw new Error('no picture');
      return found;
    },
    slider: () => host.querySelector<HTMLElement>('[role="slider"]'),
    // The controls' layer: the touch gestures' feedback fades in and out as they do (US-42c).
    shown: () => host.querySelector(`[data-shown] > .${styles.controls ?? 'none'}`) !== null,
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    text: () => host.textContent ?? '',
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(player);
  return player;
}

/**
 * The tracks offered now: the TV's open menu, or elsewhere the group `kind` of the open sheet "Audio and
 * subtitles" (UI-18). Null while neither is open.
 */
export function trackOptions(kind: 'audio' | 'text'): HTMLButtonElement[] | null {
  const menu = document.querySelector('[role="menu"]');
  if (menu !== null) return [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
  const group = document.querySelector(`[role="radiogroup"][aria-labelledby$="tracks-${kind}"]`);
  return group && [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

/** The keys of the sound and the subtitles with their words, in the page's order: "Audio:Français". */
export function trackKeys(p: { readonly host: HTMLElement }): HTMLButtonElement[] {
  const keys = p.host.querySelectorAll<HTMLButtonElement>(
    '[data-focus-id$="/audio"], [data-focus-id$="/subtitles"]',
  );
  return [...keys].filter((key) => wordsOf(key) !== '');
}

/** A key's word and its value: "Audio:Français". */
export const wordsOf = (key: Element): string =>
  key.getAttribute('aria-haspopup') === 'menu'
    ? (key.textContent ?? '')
    : [...key.children]
        .map((part) => part.textContent ?? '')
        .filter((part) => part !== '')
        .join(':');

/** What stands while nothing plays (UI-18, ./halt.tsx): its words, and its keys in order. */
export function haltOf(p: { readonly host: HTMLElement }): {
  readonly words: string;
  readonly keys: string[];
} | null {
  const row = p.host.querySelector(`.${haltStyles.row ?? 'none'}`);
  // A stop's and an end's words are read out more softly, as the channel's name is while it plays.
  const says =
    p.host.querySelector(`.${haltStyles.wall ?? 'none'} [role], p[role="alert"]`) ??
    (row && p.host.querySelector(`p.${UTILITY_CLASSES.visuallyHidden}[role="status"]`));
  if (says === null && row === null) return null;
  const parts = [...(says?.children ?? [])].filter((part) => part.tagName !== 'SPAN');
  return {
    words:
      parts.length === 0
        ? (says?.textContent ?? '')
        : parts.map((part) => part.textContent ?? '').join('. '),
    keys: [...(row?.querySelectorAll('button') ?? [])].map(
      (key) => key.getAttribute('aria-label') ?? '',
    ),
  };
}

/** What ⋯ More holds, open: the TV's menu, or elsewhere the options sheet's rows (UI-18), by their labels. */
export function moreRows(): string[] {
  const rows = [
    ...document.querySelectorAll(
      '[role="menuitem"], button[data-focus-id*="player-options."]:not([data-focus-id$=".close"])',
    ),
  ];
  return rows.map((row) => (row.querySelector('[dir="auto"]') ?? row).textContent ?? '');
}
