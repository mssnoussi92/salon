// The player screen (US-42; 05 §4.11, screens S15 and S16): the one `<video>` full-bleed, mounted
// here while the screen is open (03 §3.4.10; AGENTS.md rule 4), the picture under it as the focus
// target while the controls are hidden, the controls over it, the state chip, and a panel when the
// playback fails or stops (05 §4.11.6). A failure's panel sits above the controls' bottom row and
// the controls stay (US-51c; OD-14 item 3): a dead channel zaps on from its own row, by keys, the
// mouse, the finger and its sideways swipe, and its list opens there, with no Back first; a failed
// film keeps ‹ Close, Full screen and Next episode. The panel takes the focus, on its first action;
// the live banner gives way to it (the top bar names the channel). A stopped channel's panel sits
// there too, over its row (BUG-PLY-13): after another app, a copied link or the page hidden it still
// zaps; a film's stop, and its end, show their panel in place of the picture. Keys come through the
// focus engine (US-11b), the
// mouse, the LG pointer and the finger through pointer and click events; each ends in one model
// method. Back hides a film's controls first, then leaves, and leaving stops the playback (the
// model). A live channel opened from a list zaps (US-20): its banner sits at the bottom, above the
// controls' row when they show. OK on a live picture, or the List button, opens the channel list
// over the video (US-21, ./guide.tsx): the controls and the banner make way for it, the picture
// plays on (on a phone held upright it moves up, the list under it), a tap beside it closes it,
// and the focus comes back to the picture when it closes.
// Left on a live picture, or "◄ Last channel" in the live row, goes back to the channel watched
// before (US-22, the model); the banner rises above that row whenever it shows.
// Where the device has a file picker (PLY-07a), a film's Subtitles menu loads a subtitle file: the
// screen holds the hidden `<input type="file">`, which the menu's row opens within its press.
// In touch mode the picture also reads the finger's gestures (US-42c, ./touch.ts): its touch
// pointers go to the model's recognizer, which seeks, sets the volume or zaps. A tap still shows the
// controls inside the browser's click, never at the finger's lift: Chrome picks the click's target
// after the lift, and a control shown under the finger would take it. The click after a lift the
// recognizer read itself (a side tap that waits, a double-tap) is not a second tap. The double-tap's
// "+10 s" on its side and the volume bar in the middle fade in and out over the picture, as the
// controls do. Controls fading out take no tap (the stylesheet), nor those a side tap has just
// shown while a slow double-tap may still come (`data-settling`, CHORE-PLAYER-12): those taps are
// the picture's.
// While a failure or a stop shows its panel, a tap on the picture does nothing, and the picture is
// out of the accessibility tree: its name no longer follows the hidden controls (CHORE-PLAYER-12).
// Other sources (US-65, ./sources.tsx), with two or more saved accounts: the failure panel's
// offers under its actions, in its card; the notice above the state chip, at the top.
// What comes next (US-35, US-70; ./next-card.tsx): the next episode's card near its end, the next
// film's once a film ended, at the bottom end of the picture, over the controls' row while it shows.
// It takes the focus when the controls are hidden or nothing plays, and stands in for the end's
// panel, under the top bar. Previous and Next film keep the focus from film to film (05 §4.11.8);
// at the end of the list the chip says so.
// A live channel on the phone, the Fold and the laptop (UI-18; ./live-layout.ts, ./live-table.tsx): the
// picture stands still at the place its layout gives it, the words and the keys are on the live table,
// which is the banner too, and on the upright Fold the table and the channel list are always there and
// dim after 8 s (J17): the first touch then only lights them, except a swipe on the picture, which
// zaps as ever.
// Full screen is the whole page's, not this screen's element: the shell draws the dialogs, the
// menus and the toasts beside it, and they must show there too (US-35 AC3).
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren, JSX } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { ErrorPanel } from '../../components/feedback.tsx';
import { Spinner } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { accountScreen } from '../../shell/account-page.tsx';
import type { PageAccount, ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { AboutAccount, AppErrorPanel } from '../errors/index.ts';
import { codeOf } from '../series-detail/episodes.ts';
import { appKindOf } from '../stream-link/kinds.ts';
import type { LinkWarning } from '../stream-link/link-warning.ts';
import { SUBTITLE_FILE_ACCEPT } from '../tracks/subtitle-files.ts';
import type { FileRows } from '../tracks/track-menu.tsx';
import { ChannelBannerBar } from './banner.tsx';
import {
  Controls,
  hasLiveActions,
  hasLiveRow,
  hasRowMore,
  useMore,
  type FullscreenControl,
} from './controls.tsx';
import type { GesturePoint } from './gestures.ts';
import type { GuidePanel } from './guide-model.ts';
import type { FilmEdge } from './films.ts';
import { STEP_IDS, useFilmsBeside } from './film-steps.tsx';
import { createKeyHintCount, type HintMemory } from './hint-count.ts';
import { trackNames } from '../tracks/names.ts';
import { KeyHint } from './key-hint.tsx';
import { useDim, useLiveLayout } from './live-layout.ts';
import { filmKey, handleKey, type KeyHost } from './keys.ts';
import { CARD_ZONE, NextCard, useNextCard } from './next-card.tsx';
import type { NextElsewhere } from './next-elsewhere.ts';
import type { PlayerParts } from './parts.ts';
import { createPlayerModel, panelUp, type PlayerModel, type PlayerView } from './player-model.ts';
import styles from './player.module.css';
import { SheetsContext, useNewSheets, useSheets } from './sheets.ts';
import { SourceNotice, SourceOffers, useSourceName } from './sources.tsx';
import { useStillWatching } from './still-watching.tsx';
import type { PlayerTouch, SeekFeedback, VolumeFeedback } from './touch.ts';
import type { Handoff, PlayerDeps, PlayerSources } from './types.ts';
import type { VolumeMemory } from './volume.ts';

const ignore = (): void => undefined;

/** A film's, or a channel without a catalogue: never a list over it. */
const NO_GUIDE = writable<GuidePanel>('closed');
/** An episode's, or a channel's: no films beside it. */
const NO_EDGE = writable<FilmEdge | null>(null);
/** One saved account: no next episode in another. */
const NOT_ELSEWHERE = writable<NextElsewhere | null>(null);
/** TV and the desktop: no gestures, so no slow double-tap to wait for. */
const NOT_SETTLING = writable(false);

/** Where the channel list comes from in each layout (UI-18; 05 §4.11.3, §4.11.4). */
const LIST_FROM = {
  laptop: 'start',
  side: 'end',
  turned: 'end',
  upright: 'foot',
  fold: 'page',
} as const;

/** The prompt after a muted start names the device's gesture (US-20b; 05 §4.11.4: a tap on touch). */
const SOUND_PROMPT = {
  tv: 'player.sound.tv',
  desktop: 'player.sound.desktop',
  touch: 'player.sound.touch',
} as const;

/**
 * The page's full-screen element, where the browser has the Fullscreen API: Chromium does, iOS
 * Safari 16 has neither of these two properties, so they are read the way html5-tracks reads
 * `audioTracks` (a feature check, not an assumption).
 */
const fullscreenEnabled = (): boolean => Reflect.get(document, 'fullscreenEnabled') === true;
function fullscreenElement(): Element | null {
  const element: unknown = Reflect.get(document, 'fullscreenElement');
  return element instanceof Element ? element : null;
}

/**
 * Landscape while the player is full screen (05 §3.5: "The player always fills the viewport in
 * landscape"; UI-06b), where the browser lets a page lock the screen's orientation: Chrome on
 * Android does in full screen. A desktop browser refuses, iOS Safari 16 has no `lock`: nothing
 * changes there. Screen Orientation is read as a feature (TypeScript's DOM types no longer list
 * `lock`); it is not a secure-context API. UNVERIFIED on the Fold 4.
 */
function lockLandscape(lock: boolean): void {
  const orientation: unknown =
    typeof screen === 'object' ? Reflect.get(screen, 'orientation') : null;
  if (typeof orientation !== 'object' || orientation === null) return;
  const method: unknown = Reflect.get(orientation, lock ? 'lock' : 'unlock');
  if (typeof method !== 'function') return;
  try {
    const result: unknown = Reflect.apply(method, orientation, lock ? ['landscape'] : []);
    if (result instanceof Promise) result.catch(ignore);
  } catch {
    // Refused at once (not full screen, no permission): the player stays as it is.
  }
}

/** The page is the full-screen element: what the player's button asks for. */
const pageIsFull = (): boolean => fullscreenElement() === document.documentElement;
function leaveFullscreen(): void {
  if (pageIsFull()) void document.exitFullscreen().catch(ignore);
}

/**
 * The Fullscreen API, where the browser has it: Chromium, not the iPhone (05 §4.11.4). The whole
 * page goes full screen, not the player's element: the browser then shows only what is inside that
 * element, and the shell draws dialogs, menus and toasts beside the screens. "Still watching?" stops
 * the playback when nobody answers, so it must be seen (US-35 AC3). The player covers the page in
 * both. Closing the screen leaves full screen.
 */
function useFullscreen(allowed: boolean): FullscreenControl {
  const enabled = allowed && fullscreenEnabled();
  const [on, setOn] = useState(false);
  const closed = useRef(false);
  useEffect(() => {
    if (!enabled) return undefined;
    closed.current = false;
    let locked = false;
    const follow = (): void => {
      const ours = pageIsFull();
      setOn(ours);
      // In full screen, landscape; out of it, the device's own orientation again.
      if (ours !== locked) lockLandscape(ours);
      locked = ours;
    };
    document.addEventListener('fullscreenchange', follow);
    return () => {
      document.removeEventListener('fullscreenchange', follow);
      closed.current = true;
      if (locked) lockLandscape(false);
      leaveFullscreen();
    };
  }, [enabled]);
  return {
    enabled,
    on,
    toggle() {
      // A refusal (no gesture, a policy) changes nothing; the button stays as it was.
      if (fullscreenElement() !== null) {
        void document.exitFullscreen().catch(ignore);
        return;
      }
      // Granted after the screen closed: the page under it doesn't stay full screen.
      const granted = (): void => {
        if (closed.current) leaveFullscreen();
      };
      void document.documentElement.requestFullscreen().then(granted).catch(ignore);
    },
  };
}

/** The one `<video>` lives in this screen while it is open, and leaves with it. */
function useVideo(stage: { readonly current: HTMLElement | null }): void {
  const { video } = useApp();
  useLayoutEffect(() => {
    const element = video.element;
    const host = stage.current;
    if (element === null || host === null) return undefined;
    element.classList.add(styles.video ?? '');
    host.append(element);
    return () => {
      element.remove();
      element.classList.remove(styles.video ?? '');
    };
  }, [video, stage]);
}

/**
 * The Subtitles menu's file rows and the hidden file input they open (PLY-07a): the input is in
 * the page while the screen offers files, out of the focus order and of the accessibility tree;
 * its own change and cancel events end the pick.
 */
function useSubtitlePicker(model: PlayerModel) {
  const input = useRef<HTMLInputElement>(null);
  const files = model.subtitleFiles;
  const rows = useMemo<FileRows | undefined>(
    () =>
      files === null
        ? undefined
        : {
            outside: files.outside,
            load() {
              files.picking();
              input.current?.click();
            },
            shift: (deltaSec) => files.shift(deltaSec),
          },
    [files],
  );
  useEffect(() => {
    const element = input.current;
    if (files === null || element === null) return undefined;
    // Closed with no file (Chromium 113, Safari 16.4); without the event, the next pick ends it.
    const cancel = (): void => files.picked(null);
    element.addEventListener('cancel', cancel);
    return () => element.removeEventListener('cancel', cancel);
  }, [files]);
  const field =
    files === null ? null : (
      <input
        ref={input}
        type="file"
        accept={SUBTITLE_FILE_ACCEPT}
        class={UTILITY_CLASSES.visuallyHidden}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const element = event.currentTarget;
          const file = element.files?.[0] ?? null;
          // Emptied, so the same file can be picked again (another try after a timing change).
          element.value = '';
          files.picked(file);
        }}
      />
    );
  return { rows, field };
}

/**
 * How far the subtitles rise while the controls are up (PLY-07a): the controls' bottom block
 * without its fading top, measured, so the cues sit just above the seek bar or the bottom row in
 * every mode. A custom property set through the CSSOM, as the series page's `--fold` (no style
 * attribute in the markup, 03 §7.3). `key` measures again when the controls or the state change.
 */
function useCueLift(root: { readonly current: HTMLElement | null }, key: string): void {
  useLayoutEffect(() => {
    const host = root.current;
    // A film's rows, or the live table where it covers the picture's foot.
    const bottom =
      host?.querySelector<HTMLElement>(`.${styles.bottom ?? ''}, [data-covers]`) ?? null;
    if (host === null || bottom === null) {
      host?.style.removeProperty('--cue-lift');
      return undefined;
    }
    const measure = (): void => {
      const fade = bottom.hasAttribute('data-covers')
        ? 0
        : parseFloat(getComputedStyle(bottom).paddingTop) || 0;
      host.style.setProperty('--cue-lift', `${String(Math.max(0, bottom.offsetHeight - fade))}px`);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(bottom);
    return () => observer.disconnect();
  }, [root, key]);
}

/** The words of the state chip, or none (05 §4.11.6, §8.2 StatusChip). */
function StatusChip(props: {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  /** The live table is on screen: its line says Starting… and Reconnecting… */
  readonly said: boolean;
}) {
  const { model, view, said } = props;
  const { t, format } = useTranslator();
  // A zap's banner says "Starting…" itself (05 §4.11.3).
  const banner = useStore(model.banner);
  const busy = useStore(model.busyRetry);
  // A sheet was pressed before its part came (./sheets.ts).
  const waiting = useStore(useSheets().waiting);
  // A refused start's one retry (US-51b; 03 §6.1): said at once, a channel's banner or not.
  if (busy && (view.s === 'starting' || view.s === 'playing')) {
    return (
      <p class={cx(styles.status, styles.statusWide)}>
        <Spinner size="inline" delayed={false} />
        <span>{t('player.busy.retry')}</span>
      </p>
    );
  }
  if (waiting || (view.s === 'starting' && banner === null && !said)) {
    return (
      <p class={cx(styles.status, styles.delayed)}>
        <Spinner size="inline" delayed={false} />
        <span>{t(waiting ? 'player.sheets.loading' : 'player.starting')}</span>
      </p>
    );
  }
  if (view.s === 'recovering' && !said) {
    return (
      <p class={styles.status}>
        <Spinner size="inline" delayed={false} />
        <span>{t('player.reconnecting', format.number(view.attempt), format.number(3))}</span>
      </p>
    );
  }
  if (view.s === 'playing' && view.muted) {
    return <p class={styles.status}>{t(SOUND_PROMPT[model.uiMode])}</p>;
  }
  return null;
}

/**
 * The passive line after an automatic choice, for 4 s (US-44a; 05 §4.18): "Subtitles: العربية ·
 * automatic". The track is named as its menu names it.
 */
function AutoLine({ model }: { readonly model: PlayerModel }) {
  const words = useTranslator();
  const choice = useStore(model.autoLine);
  if (choice === null) return null;
  const name = trackNames(choice.list, words)[choice.list.indexOf(choice.track)];
  if (name === undefined) return null;
  const text =
    choice.kind === 'text'
      ? words.t('tracks.auto.subtitles', name.text)
      : words.t('tracks.auto.audio', name.text);
  return (
    <p class={styles.status}>
      <bdi dir="auto">{text}</bdi>
    </p>
  );
}

/** Previous or Next film at an end of the list (US-70 AC7): it says so for 2 s, nothing stops. */
function EdgeChip({ model }: { readonly model: PlayerModel }) {
  const { t } = useTranslator();
  const edge = useStore(model.films?.edge ?? NO_EDGE);
  if (edge === null) return null;
  return (
    <p class={cx(styles.status, styles.statusWide)}>
      {t(edge === 'last' ? 'player.film.last' : 'player.film.first')}
    </p>
  );
}

/**
 * The panel when nothing plays any more (05 §4.14.1, §4.11.6). An episode with a next one offers it
 * (US-36): first, and named, once the episode ended; after Play again when it was stopped from
 * elsewhere (the page hidden), so OK never skips what is left. A film, or the last episode, that
 * played to its end says so (CHORE-UI-9), Back first: OK goes back to its page, never starts it all
 * again; Play again plays it from its start. Stopped from elsewhere: "Playback stopped". The next
 * episode's or film's card comes in its place while there is one (./next-card.tsx).
 * After the last episode of the account that plays, the next one that only another account has is
 * offered, with that account's name (CORE-20, ./next-elsewhere.ts): first, with the focus, when it
 * is known as the panel comes; last, the focus where it is, when it comes later, so OK never starts
 * what nobody has read.
 */
function StoppedPanel(props: { readonly model: PlayerModel; readonly ended: boolean }) {
  const { model, ended } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const { dialogOpen } = useApp().overlays;
  const next = useStore(model.next);
  const there = useStore(model.sources?.next ?? NOT_ELSEWHERE);
  const soon = next === null && there?.soon === true;
  const wasSoon = useRef(false);
  // The panel is a new one then, and again when that offer goes (the account has its own next one
  // after all): what had the focus went with the old one. It is entered on its first action, as the
  // screen enters every panel.
  useLayoutEffect(() => {
    if ((soon || wasSoon.current) && !dialogOpen.get()) engine.focus(scoped('panel'));
    wasSoon.current = soon;
  }, [soon, dialogOpen, engine, scoped]);
  const back = { id: 'back', label: t('player.back'), onPress: () => model.leave() };
  const again = { id: 'again', label: t('player.again'), onPress: () => model.retry() };
  const onward = { id: 'next', label: t('player.next'), onPress: () => model.playNext() };
  let title = t('player.stopped');
  let sentence = t('player.stopped.sentence');
  let actions = next === null ? [again, back] : [again, onward, back];
  if (ended && next !== null) {
    const code = codeOf(next.episode);
    title = t('player.next.title', code, next.ctx.item.name === code ? '' : next.ctx.item.name);
    sentence = t('player.ended.sentence');
    actions = [onward, again, back];
  } else if (there !== null) {
    const onwardThere = { ...onward, onPress: () => model.sources?.playNext() };
    title = t('player.next.elsewhere', there.code, there.nickname);
    sentence = t('player.ended.sentence');
    actions = soon ? [onwardThere, again, back] : [back, again, onwardThere];
  } else if (ended) {
    title = t(model.episode ? 'player.ended.episode' : 'player.ended.film');
    sentence = t('player.ended.released');
    actions = [back, again];
  }
  return (
    <ErrorPanel
      key={soon ? 'offer' : 'stop'}
      id="panel"
      icon="info"
      alert={false}
      title={title}
      sentence={sentence}
      actions={actions}
      // A channel's sits over its row, as a failure's does (BUG-PLY-13).
      compact={model.live}
    />
  );
}

/**
 * A failure's panel, above the controls' bottom row (US-51c; 05 §4.14.1, §4.14.2): the kit's
 * compact panel, so a phone held sideways keeps its rows in view.
 */
function FailurePanel(props: {
  readonly model: PlayerModel;
  readonly view: Extract<PlayerView, { readonly s: 'failed' }>;
}) {
  const { model, view } = props;
  const { t } = useTranslator();
  const app = useApp();
  const sheets = useSheets();
  const container = useStore(model.container);
  const leave = (): void => model.leave();
  // The error table's words and actions (US-51a): Try again when there is something to play, Back
  // always. "This video stopped" after a first frame (BUG-SEEK-1). Copy stream link where the
  // table offers another app (a format this device can't play) and the device has it (US-45a);
  // there, Try again reads "Try here anyway" (US-28 AC4) and the words name the container
  // (US-51b). The account's facts and the offline wait are the panel's (../errors). Next channel
  // (US-24 AC2; 05 §4.14.2 "Try again · Next channel · Back"): a channel opened from a list zaps on
  // from its panel, as ▲ in the row under it does. Open in another app in Copy stream link's place
  // on an Android phone or tablet (US-45d). VLC and the CHiQ's bridge (US-45b, c) and Switch
  // account (US-07) show once their items pass them here.
  const copyLink = view.external?.includes('copy-link') === true;
  const external = appKindOf(view.external) ?? (copyLink ? 'copy-link' : undefined);
  const nextChannel = model.canZap ? { 'next-channel': () => model.zap(1, 'button') } : {};
  const on = model.playable
    ? { retry: () => model.retry(), ...nextChannel, back: leave }
    : { back: leave };
  return (
    <AboutAccount id={model.elsewhere()}>
      <AppErrorPanel
        id="panel"
        compact
        error={view.error}
        context={{
          live: model.live,
          afterPlay: view.afterPlay === true,
          ...(container === undefined ? {} : { container }),
        }}
        on={
          external === undefined
            ? on
            : {
                ...on,
                'open-external': () =>
                  sheets.open((part) => part.openExternal(model, app, external)),
              }
        }
        labels={{ 'open-external': t(external === 'copy-link' ? 'link.copy' : 'link.app') }}
      />
    </AboutAccount>
  );
}

type PointerHandler = JSX.PointerEventHandler<HTMLButtonElement>;

/** A click's `pointerType` where it has one: Chrome 92 and later send clicks as pointer events. */
const pointerTypeOf = (event: MouseEvent): string | undefined =>
  'pointerType' in event && typeof event.pointerType === 'string' ? event.pointerType : undefined;

const pointOf = (event: PointerEvent): GesturePoint => ({
  id: event.pointerId,
  x: event.clientX,
  y: event.clientY,
});

/**
 * The picture's touch pointers, to the recognizer (US-42c); a mouse's and a pen's are not its. The
 * picture is `touch-action: none` (player.module.css), so the browser neither scrolls nor zooms
 * under a finger, and every move comes here.
 */
function touchHandlers(touch: PlayerTouch | null) {
  if (touch === null) return {};
  const { gestures } = touch;
  const down: PointerHandler = (event) => {
    if (event.pointerType !== 'touch') return;
    const box = event.currentTarget.getBoundingClientRect();
    gestures.down(pointOf(event), {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
    });
  };
  const move: PointerHandler = (event) => {
    if (event.pointerType === 'touch') gestures.move(pointOf(event));
  };
  const up: PointerHandler = (event) => {
    if (event.pointerType === 'touch') gestures.up(pointOf(event));
  };
  const cancel: PointerHandler = (event) => {
    if (event.pointerType === 'touch') gestures.cancel(pointOf(event));
  };
  return { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: cancel };
}

/** A third of the picture's width from the other side: the feedback sits in the side tapped. */
const THIRD = '66.667%';

/**
 * A layer over the picture that fades in and out as the controls do (`.overlay`), never a target
 * and hidden from screen readers: the buttons and the seek bar say the same.
 */
function FadeLayer(props: {
  readonly shown: boolean;
  readonly side?: 1 | -1;
  readonly children: ComponentChildren;
}) {
  const { side } = props;
  const place = side === undefined ? undefined : side < 0 ? { right: THIRD } : { left: THIRD };
  return (
    <div class={styles.overlay} data-shown={props.shown ? '' : undefined} aria-hidden="true">
      <div class={styles.centre} style={place}>
        {props.children}
      </div>
    </div>
  );
}

/**
 * The double-tap's "+20 s" on the side tapped (US-42c), after a plain arrow that points the way it
 * went (CHORE-PLAYER-13): the skip buttons' icon draws a 10, which a held "−4 s" or a run's "+30 s"
 * would contradict. The arrow is physical, as time runs left to right in both directions (05 §5.8).
 */
function SeekBubble({ feedback }: { readonly feedback: ReadableStore<SeekFeedback | null> }) {
  const { t, format } = useTranslator();
  const now = useStore(feedback);
  const back = now?.direction === -1;
  return (
    <FadeLayer shown={now?.shown === true} side={back ? -1 : 1}>
      {now !== null && (
        <p class={styles.status}>
          <span class={cx(styles.arrow, !back && styles.ahead)}>
            <Icon name="back" size="feature" />
          </span>
          <span class={UTILITY_CLASSES.tabularNums}>
            {t(back ? 'player.gesture.back' : 'player.gesture.forward', format.number(now.seconds))}
          </span>
        </p>
      )}
    </FadeLayer>
  );
}

/** The volume bar in the middle of the picture while a swipe sets it (US-42c). */
function VolumeBar({ feedback }: { readonly feedback: ReadableStore<VolumeFeedback | null> }) {
  const now = useStore(feedback);
  return (
    <FadeLayer shown={now?.shown === true}>
      {now !== null && (
        <p class={styles.status}>
          <Icon name="audio" size="feature" />
          <Thread at={now.level} size="card" class={styles.level} />
        </p>
      )}
    </FadeLayer>
  );
}

/**
 * What a tap or a click on the picture does now, as its accessible name. Null under a failure's or
 * a stop's panel (CHORE-PLAYER-12): the tap does nothing there, so the picture has no name to give
 * and leaves the accessibility tree; the panel and the controls say what can be done.
 */
function pictureLabel(view: PlayerView, shown: boolean, guide: boolean) {
  if (guide) return 'player.guide.close' as const;
  if (panelUp(view)) return null;
  if (view.s === 'playing' && view.muted) return 'player.picture.sound' as const;
  return shown ? ('player.picture.hide' as const) : ('player.picture.show' as const);
}

/** Whether the focus zone `zoneId` under `root` holds the DOM focus (the engine keeps them in step). */
function holdsFocus(root: HTMLElement | null, zoneId: string): boolean {
  const zone = root?.querySelector(`[data-focus-id="${zoneId}"]`);
  return zone?.contains(document.activeElement) === true;
}

/** Whether the item `id` is on screen under `root`. */
const isThere = (root: HTMLElement | null, id: string): boolean =>
  root?.querySelector(`[data-focus-id="${id}"]`) != null;

function PlayerScreenView({
  model,
  parts,
}: ScreenProps<PlayerModel> & { readonly parts: PlayerParts }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const view = useStore(model.view);
  const shown = useStore(model.controls);
  const Guide = parts.guide?.Guide;
  const LiveTable = parts.guide?.LiveTable;
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  useVideo(stage);
  const fullscreen = useFullscreen(model.uiMode !== 'tv');
  const placed = useLiveLayout(model, fullscreen.on);
  const layout = LiveTable === undefined ? null : placed;
  // The upright Fold's list is on the page (J17): no panel over the picture, whatever it shows.
  const docked = layout === 'fold';
  const panelOpen = useStore(model.guide?.panel ?? NO_GUIDE) !== 'closed';
  const guideOpen = panelOpen && !docked;
  useLayoutEffect(() => model.guide?.dock(docked), [model, docked]);
  const picker = useSubtitlePicker(model);
  const sheets = useNewSheets(model);
  // "Still watching?" after 4 h of live TV with no input (US-47 AC2), and after three episodes that
  // started by themselves (US-35 AC3).
  const leave = useCallback(() => model.leave(), [model]);
  useStillWatching(model.autoplay, leave);
  const film = !model.live;
  const phase = view.s;
  useCueLift(root, `${phase} ${String(shown)} ${String(layout)}`);
  const more = useMore(model, sheets, true);
  const options = useRef(more);
  options.current = more;
  const host = useMemo<KeyHost>(
    () => ({
      model,
      focusSeek() {
        const now = model.view.get().s;
        // The seek bar shows while a film stepped to starts too (US-70).
        if (film && (now === 'playing' || (now === 'starting' && model.stepped.get()))) {
          engine.focus(scoped('seek'));
        }
      },
      focusActions() {
        if (film || model.view.get().s !== 'playing') return;
        if (model.uiMode !== 'tv') {
          // Right opens the options sheet (J6).
          options.current?.open();
          return;
        }
        // The track menus, or ⋯ More alone (US-45d).
        if (hasLiveActions(model.tracks.get()) || hasRowMore(model)) {
          engine.focus(scoped('actions'));
        }
      },
    }),
    [model, film, engine, scoped],
  );

  // The focus follows the state (05 §4.11.6, §5.3 rule 6): a panel takes it; a film's controls,
  // once they show while it plays, put it on the seek bar; a live channel's leave it on the picture
  // unless Right moved it into their bottom row; hidden controls leave it on the picture. The
  // channel list holds it while open (a trap), and gives it back to the picture when it closes (to
  // the panel after a failure). Under a panel the controls' store no longer moves the focus: a key
  // in a failed channel's row shows them again, and the focus stays in that row (US-51c).
  // A dialog holds it while open too: ⋯ More's other app stops the playback under it (US-45d), and
  // the panel takes the focus once the dialog has gone (its opener went with the controls). Not
  // when the shell gave it back to the panel's action that opened a dialog: the stopped panel's,
  // or the failure's (Open in another app, Copy stream link), whose panel is in the controls now;
  // nor to ⋯ More under a failure (CHORE-PLAYER-13), which stays on screen with the panel.
  // "Still watching?" opens over the picture, which stays: when the controller stops at its
  // deadline, or a channel fails under it (the failure closes it), the dialog gives the focus back
  // to the picture after this effect has run (the shell's overlays render after the screen), so
  // the panel on screen takes it once that has happened (US-47).
  // A copy from another account that plays goes from the failure's panel straight into playing,
  // with no "starting" step between (US-65: the panel stays through the policy's tries): what had
  // the focus went with the panel, and the engine fell back to ‹ Close, which one OK would press.
  // So the first state after a panel puts it where a start would: a film's seek bar while its
  // controls show, else the picture; a live channel's picture, unless the focus is in its bottom
  // row, which stays (05 §4.11.6).
  // The next episode's or film's card (US-35, US-70) takes it as a panel does, on its first button,
  // but only while the controls are hidden or nothing plays: with them shown the focus stays in
  // them, and Down reaches the card. When the card goes (Cancel) the focus goes where the controls
  // or the picture have it. Previous and Next film (US-70) keep it from one film to the next, the
  // row of a failed film included, and give it to each other at the ends of the list (05 §4.11.8);
  // the film stepped to shows its controls while it starts, so the focus is theirs then too.
  const underPanel = panelUp(view);
  const controlsUp = underPanel ? null : shown;
  const card = useNextCard(model, view);
  const cardTakes = card !== null && (underPanel || !shown);
  const beside = useFilmsBeside(model);
  const rowUp = useStore(model.stepped) && phase === 'starting';
  // What has the focus before this render's changes: the engine moves it when its button goes.
  const held = engine.focused.get()?.id;
  const { overlays } = useApp();
  const covered = useStore(overlays.dialogOpen);
  const wasCovered = useRef(covered);
  const afterPanel = useRef(false);
  const panelBox = useRef<HTMLDivElement>(null);
  const dockBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const uncovered = wasCovered.current && !covered;
    wasCovered.current = covered;
    // Kept until a state after the panel is handled here (a dialog or the list may hold it first).
    if (underPanel) afterPanel.current = true;
    if (guideOpen || covered) return;
    const fromPanel = afterPanel.current && !underPanel;
    if (!underPanel) afterPanel.current = false;
    const at = engine.focused.get()?.id;
    const picture = scoped('picture');
    const row = scoped('live-row');
    const [next, previous] = [scoped(STEP_IDS.next), scoped(STEP_IDS.previous)];
    if (underPanel || cardTakes) {
      // The card, or the panel on screen: a stopped film's in place, or the one in the controls
      // (US-51c).
      const boxNow = (): HTMLElement | null =>
        card === null ? (panelBox.current ?? dockBox.current) : cardBox.current;
      const to = scoped(card === null ? 'panel' : CARD_ZONE);
      // Not when the shell gave it back to the panel's action that opened a dialog, nor to ⋯ More
      // under a failure (CHORE-PLAYER-13), which stays there with the panel.
      const stays = (): boolean =>
        boxNow()?.contains(document.activeElement) === true ||
        (uncovered && engine.focused.get()?.id === scoped('more'));
      if (!stays()) engine.focus(to);
      if (uncovered) {
        void Promise.resolve().then(() => {
          // null once the screen or its panel has gone
          if (boxNow() === null || overlays.dialogOpen.get()) return;
          if (!stays()) engine.focus(to);
        });
      }
    } else if (controlsUp === true && (phase === 'playing' || rowUp)) {
      const button = (held === next ? [next, previous] : [previous, next]).find((id) =>
        isThere(root.current, id),
      );
      if ((held === next || held === previous) && button !== undefined) {
        if (at !== button) engine.focus(button);
        return;
      }
      const fromCard = card === null && held?.startsWith(scoped('card-')) === true;
      const loose = fromPanel || fromCard || at === picture || at === undefined;
      if (film && loose) engine.focus(scoped('seek'));
      else if (!film && (at === undefined || (fromPanel && !holdsFocus(root.current, row)))) {
        engine.focus(picture);
      }
    } else if (at !== picture) engine.focus(picture);
    // `held` belongs to the render that changed one of these; alone it says nothing new.
  }, [
    engine,
    scoped,
    controlsUp,
    film,
    phase,
    rowUp,
    underPanel,
    card,
    cardTakes,
    beside,
    guideOpen,
    covered,
    overlays,
  ]);

  // The picture: OK on it plays or pauses (keys.ts); a click of the mouse or the LG pointer and a
  // tap show or hide the controls (05 §5.6, §5.8), or turn the sound on after a muted start.
  // Registered by the screen, beside the `player` zone and not in it: it answers Back itself.
  const picture = useFocusItem('picture', {
    onAction: (event) => handleKey(host, event, 'picture'),
    onBack: () => sheets.cancel() || model.onBack(),
  });
  const failed = view.s === 'failed' ? view : null;
  const stopped = view.s === 'stopped' ? view : null;
  const tracks = useStore(model.tracks);
  const last = useStore(model.lastWatched) !== null;
  const raised = !underPanel && shown && hasLiveRow(model, tracks, last, fullscreen);
  const banner = useStore(model.banner) !== null;
  // The live table: with the controls, by itself after a zap, always on the upright Fold.
  const tableOn = docked || (!guideOpen && (underPanel || shown || banner));
  const calm = view.s === 'playing' && !view.paused && !view.muted && view.buffering !== true;
  const { dim, light } = useDim(docked && calm && !covered && !panelOpen);
  /** The touch that lit the page: its click presses nothing. */
  const lit = useRef(false);
  const { touch } = model;
  const settling = useStore(touch?.settling ?? NOT_SETTLING);
  const name = pictureLabel(view, shown, guideOpen);
  const list = model.guide !== null && Guide !== undefined && (
    <Guide
      guide={model.guide}
      mode={model.uiMode}
      docked={docked}
      {...(layout === null ? {} : { place: LIST_FROM[layout] })}
      KeyHint={KeyHint}
      leave={() => model.leave()}
    />
  );
  // The title carries the account (US-65): on the phone a line of its own, the chips lower by it.
  const sourced = useSourceName(model) !== null;
  return (
    <SheetsContext.Provider value={sheets}>
      <section
        ref={root}
        class={styles.player}
        data-guide={guideOpen ? '' : undefined}
        data-controls={shown && !underPanel ? '' : undefined}
        data-settling={settling ? '' : undefined}
        data-card={card === null ? undefined : ''}
        data-source={sourced ? '' : undefined}
        data-live={layout ?? undefined}
        data-dim={dim ? '' : undefined}
        onPointerMove={(event) => {
          // A moving mouse or pointer shows the controls (05 §4.11.1); a finger taps instead.
          if (event.pointerType === 'touch') return;
          model.input();
          model.show();
        }}
        onPointerDownCapture={(event) => {
          model.input();
          const on = event.target;
          // The picture's touches are the recognizer's: a swipe zaps at once, dimmed or not.
          lit.current =
            light() && !(on instanceof Element && on.closest(`.${styles.picture ?? ''}`));
        }}
        onClickCapture={(event) => {
          if (!lit.current) return;
          lit.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <FocusZone
          id="player"
          layout="column"
          defaultChild="picture"
          onBack={() => sheets.cancel() || model.onBack()}
          onAction={(event) => {
            model.input();
            light();
            // Stop leaves from anywhere, a panel too (05 §6.2), and CH± goes on to another film from
            // the panel of a film that was stopped (US-70 AC1).
            if (event.action !== 'stop') return filmKey(model, event);
            if (event.phase === 'down') model.leave();
            return true;
          }}
        >
          <div ref={stage} class={styles.stage} />
          <button
            ref={picture}
            type="button"
            tabIndex={-1}
            class={styles.picture}
            aria-label={name === null ? undefined : t(name)}
            aria-hidden={name === null ? 'true' : undefined}
            onClick={(event) => {
              // After a finger's lift, the recognizer runs the taps it owes and says whether this
              // click is a tap of its own (US-42c).
              if (touch?.gestures.takeClick(pointerTypeOf(event)) !== true) model.tap();
            }}
            {...touchHandlers(touch)}
          />
          {/* Under the chips at the top: what Next film says at the list's end is read there too. */}
          {stopped !== null && film && card === null && (
            <div ref={panelBox} class={styles.panel}>
              <StoppedPanel model={model} ended={stopped.ended === true} />
            </div>
          )}
          {(stopped === null || !film || card !== null) && (
            <Controls
              model={model}
              view={view}
              // A failure keeps them shown, its panel in them (US-51c), and so does a stopped channel
              // (BUG-PLY-13); the channel list covers them.
              shown={underPanel ? !guideOpen : shown || docked}
              place={
                layout === null || LiveTable === undefined
                  ? null
                  : {
                      layout,
                      more: stopped === null ? more : null,
                      table: (
                        <LiveTable
                          model={model}
                          view={view}
                          layout={layout}
                          on={tableOn}
                          fullscreen={fullscreen}
                          more={stopped === null ? more : null}
                        >
                          {docked && list}
                        </LiveTable>
                      ),
                    }
              }
              host={host}
              fullscreen={fullscreen}
              files={picker.rows}
              ended={stopped !== null && card !== null}
              panel={
                !underPanel || card !== null ? undefined : (
                  <div ref={dockBox}>
                    {failed !== null ? (
                      <FailurePanel model={model} view={failed} />
                    ) : (
                      <StoppedPanel model={model} ended={false} />
                    )}
                    {failed !== null && model.sources !== null && (
                      <SourceOffers
                        sources={model.sources}
                        openSheet={() =>
                          sheets.open((part) => part.openSourcesSheet(overlays, model))
                        }
                      />
                    )}
                  </div>
                )
              }
            />
          )}
          <div class={styles.statusBar} role="status">
            {model.sources !== null && <SourceNotice sources={model.sources} />}
            <StatusChip model={model} view={view} said={layout !== null && tableOn} />
            <EdgeChip model={model} />
          </div>
          <div class={styles.autoBar} role="status">
            <AutoLine model={model} />
          </div>
          {touch !== null && !underPanel && <SeekBubble feedback={touch.seek} />}
          {touch !== null && !underPanel && <VolumeBar feedback={touch.volume} />}
          {card !== null && (
            <div ref={cardBox}>
              <NextCard kind={card} model={model} host={host} raised={shown && !underPanel} />
            </div>
          )}
          {model.live && layout === null && !guideOpen && !underPanel && (
            <ChannelBannerBar model={model} view={view} raised={raised} />
          )}
          {guideOpen && list}
          {picker.field}
        </FocusZone>
      </section>
    </SheetsContext.Provider>
  );
}

/** No session given (a test's shell). */
const NO_ACCOUNT: ReadableStore<PageAccount | null> = writable(null);

/**
 * The player screen of one player feature: over its route's account when it names one (US-69), so
 * the next episode, the channel list and an error's Replace details are that account's.
 */
export function playerScreen(
  deps: PlayerDeps,
  handoff: Handoff,
  hints: HintMemory,
  links: LinkWarning,
  volume: VolumeMemory = { level: null },
  /** Other sources (US-65): null with one saved account. */
  sources: PlayerSources | null = null,
  /** The parts that came with it (CHORE-SIZE-18). */
  parts: PlayerParts = {},
): ScreenModule {
  // One count for the feature, from the record it asked for as the app started (US-23a).
  const count = (hints.count ??= createKeyHintCount(deps.settings, hints.stored));
  return accountScreen({
    inUse: deps.session?.active ?? NO_ACCOUNT,
    createModel: (ctx, params) =>
      createPlayerModel(
        ctx,
        handoff,
        params,
        deps.uiMode,
        count,
        deps.subtitleFiles === true,
        links,
        deps.busyRetry,
        volume,
        sources,
        deps,
        parts,
      ),
    View: ({ model }: ScreenProps<PlayerModel>) => <PlayerScreenView model={model} parts={parts} />,
  });
}
