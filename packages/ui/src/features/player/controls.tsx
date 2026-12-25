// The player's controls (US-42; 05 §4.11.1, §4.11.4, §8.2 PlayerControls): the top bar (‹ Close,
// the title, and on the desktop Full screen where the browser has it), and for a film the seek row
// (elapsed, the seek bar, remaining) and the transport (−10 s, play/pause, +10 s). Full screen is a
// round ⤢ button as the others (CHORE-UI-9): on the phone where 05 §4.11.4 draws it, at the end of
// a film's seek row and of a live channel's bottom row; never on TV. Live has no seek bar and
// no pause (05 §4.11.3): its overlay names the channel, and offers Play only after the platform
// paused it. Always in the page and faded by the stylesheet, so a hidden control can't take the
// focus or a tap (visibility), and the screen moves the focus out when they hide (05 §5.3 rule 6).
// The layout follows the device (`:root[data-ui]`): the transport sits in the centre on touch.
// The audio and subtitle menus (US-44a, US-44b; 05 §4.11.1, §4.11.3, §4.11.4): on TV and the
// desktop, "Audio: Français ▾" then "Subtitles: Off ▾" at the end of a film's button row, and on a
// live channel's bottom row, which Right on the picture reaches (UX-9's info panel, its track
// part); on the phone, an icon each in the top bar. Each shows only when the engine has something
// to choose: Audio with two audio tracks or more, Subtitles with one text track (US-44 AC1–AC3).
// A live channel opened from a list has ▲ ▼ at the start of that bottom row (US-20; 05 §4.11.4),
// in every mode: the mouse, the finger and the LG pointer zap with them, keys with Up/Down. The
// List button after them opens the channel list over the video (US-21 AC1; 05 §4.11.4, §5.6), as
// OK on the picture does. "◄ Last channel" follows once there is a channel to go back to (US-22;
// 05 §4.11.4 "◄ Previous", §5.6), as Left on the picture does; on touch it has an icon of its own
// (OD-19), and on a phone upright (under 600 px) that icon only, named for screen readers: its word
// pushed Full screen off a 412 px screen (BUG-PLY-14).
// An episode with a next one known has **Next episode** (US-36; 05 §4.11.1, §4.11.4): after the
// menus at the end of the button row on TV and the desktop, at the end of the seek row on the phone
// (its icon only under 600 px, for the same reason).
// By keys the end of that row goes as drawn, Audio, Subtitles, Next episode, ⋯, in whatever order
// they appear (CHORE-PLAYER-12: fixed places, `TRANSPORT_ORDER`).
// A film with a list has **Previous** and **Next** there too (US-70; 05 §4.11.8, ./film-steps.tsx),
// round buttons before Full screen on the phone; they stay while the film they opened starts, the
// bottom row with them, and in a failed film's row.
// Once a film or an episode ended and the card names what comes next (./next-card.tsx), only the
// top bar's ‹ Close and title stay (`ended`).
// Where the device has a file picker (PLY-07a), a film's or an episode's Subtitles menu is always
// there, with "Load a subtitle file…" and the file's timing (`files`, ../tracks/track-menu.tsx).
// ⋯ More (US-45d; 05 §4.11.1, §4.11.4) ends a film's button row and a live channel's row on TV and
// the desktop, and the phone's top bar: Open in another app (an Android phone or tablet), Copy
// stream link (the desktop), where the device offers them.
// When the playback fails, the controls stay (US-51c; OD-14 item 3): the failure's panel sits
// between the top bar and the bottom row, just above the row, never over it. A live channel keeps
// its row (▲ ▼, List, Last channel); a film or an episode keeps ‹ Close, Full screen and Next
// episode, in a row of its own. Nothing to seek, pause or choose once the stream is gone: the
// phone's Audio and Subtitles buttons go. ⋯ More stays (CHORE-PLAYER-13): another app or the link
// of the item that failed, whose panel stays through them (BUG-PLY-12), and Other sources; at the
// end of the failed film's row and of the live row on TV and the desktop, in the phone's top bar.
// By keys the column goes top bar, panel, row: Up and Down move between them, Down from the panel
// enters a live row at ▲ ▼, and Back from the row goes to the panel, whose Back leaves. A stopped
// channel's panel ("Playback stopped") sits there too, over the same row (BUG-PLY-13): the
// controller keeps the channel to zap from after another app or a copied link; nothing for ⋯ More
// to act on there, so it isn't.
// A live channel on the phone, the Fold and the laptop has the live table instead of that row
// (UI-18; ./live-table.tsx): its words and its keys are there, the top keeps the round keys alone, and
// ⋯ More opens the options sheet (J6). The TV keeps the row above.
// Other sources (US-65; 05 §4.11.7), with two or more saved accounts: the title carries the source
// line (" · ‹nickname›"), and ⋯ More ends with **Other sources**, the sheet, while something starts,
// plays or has failed (the panel has Other sources… too while the policy handles the failure).
import type { OtherSourcesState } from '@salon/core/app';
import {
  writable,
  type InputEvent,
  type PlaybackTracks,
  type ReadableStore,
} from '@salon/core/ports';
import type { ActionResult, FocusTarget } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { TagChip } from '../../components/badges.tsx';
import { cx } from '../../components/control.ts';
import { SeekBar } from '../../components/seek-bar.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import {
  FocusZone,
  useFocusEngine,
  useFocusItem,
  type FocusItemProps,
} from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import {
  hasMenu,
  TrackSelect,
  useTrackMenu,
  type FileRows,
  type TrackKind,
} from '../tracks/track-menu.tsx';
import { FilmSteps, useFilmsBeside, useWordsFit } from './film-steps.tsx';
import { handleKey, type KeyHost } from './keys.ts';
import type { LiveLayout } from './live-layout.ts';
import type { MoreMenu } from './more.ts';
import { panelUp, type PlayerModel, type PlayerView } from './player-model.ts';
import styles from './player.module.css';
import { SKIP_SEC } from './seek.ts';
import { useSheets, type Sheets } from './sheets.ts';
import { SOURCES_LAST, SourceLine, useSourceName } from './sources.tsx';
import { clockOf } from './time.ts';

interface PlayerButtonProps {
  readonly id: string;
  readonly icon: IconName;
  /** Its accessible name: the button shows its icon only (05 §2.10). */
  readonly label: string;
  readonly onPress: () => void;
  /** The centre buttons on touch: 64 pt (05 §4.11.4). */
  readonly big?: boolean;
  readonly focus?: FocusItemProps;
  /** A menu's trigger (⋯ More): whether its menu is open. */
  readonly expanded?: boolean;
  /** What it opens: a menu, or the options sheet of a channel. */
  readonly popup?: 'menu' | 'dialog';
}

/** A round icon button over the video, at the player's icon size (05 §2.10: 40 TV px). */
function PlayerButton(props: PlayerButtonProps) {
  const { id, icon, label, onPress, big = false, focus, expanded, popup = 'menu' } = props;
  const ref = useFocusItem(id, focus);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.button,
        big && styles.big,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-label={label}
      aria-haspopup={expanded === undefined ? undefined : popup}
      aria-expanded={expanded === undefined ? undefined : expanded ? 'true' : 'false'}
      onClick={onPress}
    >
      <Icon name={icon} size="feature" />
    </button>
  );
}

/** The page in full screen (the player covers it), where the browser offers it (not the iPhone). */
export interface FullscreenControl {
  readonly enabled: boolean;
  readonly on: boolean;
  toggle(): void;
}

/** ⋯ More's side of its menu or sheet: whether it is open, and what opens it. */
export interface MoreMenuControl {
  readonly popup: 'menu' | 'dialog';
  readonly expanded: boolean;
  open(): void;
}

/** The live table, on the phone, the Fold and the laptop (UI-18). */
interface TablePlace {
  readonly layout: LiveLayout;
  /** Its options sheet; null when it would be empty. */
  readonly more: MoreMenuControl | null;
  readonly table: ComponentChildren;
}

export interface ControlsProps {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  readonly shown: boolean;
  readonly host: KeyHost;
  readonly fullscreen: FullscreenControl;
  /** The Subtitles menu's file rows, on a film where the device has a file picker (PLY-07a). */
  readonly files?: FileRows | undefined;
  /**
   * The panel above the bottom row, a failure's (US-51c) or a stopped channel's (BUG-PLY-13); the
   * screen passes it while the playback has failed or stopped, and keeps the controls shown
   * meanwhile.
   */
  readonly panel?: ComponentChildren;
  /** The item ended and the card says what comes next (US-35, US-70): the top bar alone. */
  readonly ended?: boolean;
  readonly place?: TablePlace | null;
}

/**
 * The column's order by keys (US-51c): the top bar, the panel, then the bottom row. A
 * panel comes in after the rows did, so its place is set rather than left to registration order.
 */
const ORDER = { panel: 1, bottom: 2 } as const;

/**
 * The end of a film's transport row by keys, in the order drawn (CHORE-PLAYER-12): Audio,
 * Subtitles, Next episode (or Previous and Next film, 3 and 4: US-70), ⋯, after −10 s, play/pause
 * and +10 s (0). Each registers when it shows, the menus once the engine reports tracks and Next
 * episode once the series' details are read, in either order; the engine orders siblings by
 * `order`, then by registration.
 */
const TRANSPORT_ORDER = { audio: 1, subtitles: 2, next: 3, more: 5 } as const;

/**
 * Down in the last part of the controls under a panel (US-51c): the focus stays. Past it is the picture,
 * under the panel, where Up and Down would zap instead of coming back.
 */
const stayOnDown = (event: InputEvent): ActionResult =>
  event.action === 'down' ? true : undefined;

/**
 * The controls have a bottom row under the panel (the row's own rules, below); `stopped`: under a
 * stopped channel's panel, where ⋯ More isn't.
 */
function useRowBelow(model: PlayerModel, fullscreen: FullscreenControl, stopped: boolean): boolean {
  const tracks = useStore(model.tracks);
  const last = useStore(model.lastWatched) !== null;
  const next = useStore(model.next) !== null;
  const films = useFilmsBeside(model);
  const more = useRowMore(model, stopped);
  return model.live
    ? hasLiveRow(model, tracks, last, fullscreen, stopped)
    : next ||
        films.previous !== null ||
        films.next !== null ||
        more ||
        fullscreenBelow(model, fullscreen);
}

export function Controls(props: ControlsProps) {
  const { model, view, shown, host, fullscreen, files, panel, ended = false, place = null } = props;
  const { t } = useTranslator();
  const film = !model.live;
  const playing = view.s === 'playing' ? view : null;
  // A film another one's Next or Previous opened keeps the row while it starts (US-70).
  const starting = useStore(model.stepped) && view.s === 'starting';
  // Nothing to choose once the stream is gone (US-51c). ⋯ More stays under a failure
  // (CHORE-PLAYER-13), not under a stop's panel, where nothing is left to act on.
  const menus = model.uiMode === 'touch' && panel === undefined && !ended;
  const topMore =
    model.uiMode === 'touch' && !ended && (panel === undefined || view.s === 'failed');
  return (
    <div
      class={styles.overlay}
      data-shown={shown ? '' : undefined}
      data-live={place === null ? undefined : place.layout}
    >
      <FocusZone
        id="controls"
        layout="column"
        class={styles.controls}
        defaultChild={film ? 'seek' : 'top'}
        // Up from the top bar stays there: the picture below the controls is not a place to go.
        next={{ up: 'top' }}
        onAction={(event) => handleKey(host, event, 'control')}
      >
        <FocusZone id="top" layout="row" class={styles.top}>
          <PlayerButton
            id="close"
            icon="back"
            label={t('player.close')}
            onPress={() => model.leave()}
          />
          {place === null ? <Title model={model} /> : <span class={styles.topGap} />}
          {menus &&
            MENUS.map((kind) => <TrackButton key={kind} model={model} kind={kind} files={files} />)}
          {topMore &&
            (place === null ? (
              <MoreButton model={model} />
            ) : (
              place.more !== null && <MoreKey more={place.more} order={1} />
            ))}
          {model.uiMode !== 'touch' && place === null && (
            <FullscreenButton fullscreen={fullscreen} />
          )}
        </FocusZone>
        {panel !== undefined && (
          <PanelDock model={model} fullscreen={fullscreen} stopped={view.s === 'stopped'}>
            {panel}
          </PanelDock>
        )}
        {film && (playing !== null || starting) && (
          <FilmControls
            model={model}
            paused={playing?.paused === true}
            buffering={starting || playing?.buffering === true}
            host={host}
            files={files}
            fullscreen={fullscreen}
          />
        )}
        {!film && playing?.paused === true && (
          <Centre>
            <PlayerButton
              id="resume"
              icon="play"
              label={t('player.play')}
              onPress={() => model.play()}
              big
            />
          </Centre>
        )}
        {film && view.s === 'failed' && <FailedFilmRow model={model} fullscreen={fullscreen} />}
        {place?.table}
        {!film && place === null && (
          <LiveRow
            model={model}
            fullscreen={fullscreen}
            under={panelUp(view)}
            stopped={view.s === 'stopped'}
          />
        )}
      </FocusZone>
    </div>
  );
}

/**
 * Full screen (05 §4.11.4 "⤢"): a round button as ‹ Close and the phone's menus, named for what it
 * does now; where the browser has the Fullscreen API (not the iPhone, not TV mode).
 */
function FullscreenButton({ fullscreen }: { readonly fullscreen: FullscreenControl }) {
  const { t } = useTranslator();
  if (!fullscreen.enabled) return null;
  return (
    <PlayerButton
      id="fullscreen"
      icon={fullscreen.on ? 'fullscreen-exit' : 'fullscreen'}
      label={t(fullscreen.on ? 'player.fullscreen.exit' : 'player.fullscreen')}
      onPress={() => fullscreen.toggle()}
    />
  );
}

/** On the phone, Full screen ends a film's seek row and a live channel's bottom row (05 §4.11.4). */
const fullscreenBelow = (model: PlayerModel, fullscreen: FullscreenControl): boolean =>
  model.uiMode === 'touch' && fullscreen.enabled;

/** A live channel's actions row: the track menus on TV and the desktop (the phone's are on top). */
const hasRowActions = (model: PlayerModel, tracks: PlaybackTracks): boolean =>
  model.uiMode !== 'touch' && hasLiveActions(tracks);

/** The live row's buttons at its start: ▲ ▼, List, Last channel (`last`: one to go back to). */
const hasZapButtons = (model: PlayerModel, last: boolean): boolean =>
  model.canZap || model.guide !== null || last;

/** One saved account, or a screen with no item: no source line, no Other sources. */
const NOT_SEVERAL: ReadableStore<boolean> = writable(false);
const NO_RUN: ReadableStore<OtherSourcesState> = writable({ s: 'idle' });

/**
 * ⋯ More at the end of a bottom row, a live channel's or a failed film's (TV, desktop; the phone's
 * is in the top bar): the device offers another app or the link for the item (US-45d, US-45a), or
 * there are other sources (US-65). Under a failure too (CHORE-PLAYER-13), not under a stopped
 * channel's panel (`stopped`, BUG-PLY-13): nothing plays or failed there for it to act on.
 */
export const hasRowMore = (model: PlayerModel, stopped = false): boolean =>
  !stopped &&
  model.uiMode !== 'touch' &&
  (model.external.get().length > 0 || model.sources?.several.get() === true);

/** `hasRowMore`, followed: the row shows ⋯ when the device's kinds or the saved accounts change. */
function useRowMore(model: PlayerModel, stopped: boolean): boolean {
  useStore(model.external);
  useStore(model.sources?.several ?? NOT_SEVERAL);
  return hasRowMore(model, stopped);
}

/**
 * A live channel's controls have a bottom row: ▲ ▼, the List button, Last channel (`last`: there
 * is one to go back to), the track menus, ⋯ More (not under a stopped channel's panel: `stopped`),
 * or the phone's Full screen.
 */
export const hasLiveRow = (
  model: PlayerModel,
  tracks: PlaybackTracks,
  last: boolean,
  fullscreen: FullscreenControl,
  stopped = false,
): boolean =>
  model.live &&
  (hasZapButtons(model, last) ||
    hasRowActions(model, tracks) ||
    hasRowMore(model, stopped) ||
    fullscreenBelow(model, fullscreen));

/**
 * A live channel's bottom row (05 §4.11.3, §4.11.4): ▲ ▼ at the start when it has a list (US-20),
 * the List button (US-21) and Last channel (US-22), then, on TV and the desktop, the track menus at
 * the end, Audio first, which Right on the picture reaches (UX-9: the info panel with its actions);
 * the favourite joins it with the info panel (its item is to be named: US-23a's brief §11). Back
 * from it gives the focus back to the picture. Under a panel (`under`: a failure's, US-51c; a
 * stopped channel's, BUG-PLY-13), Down from the panel enters it at ▲ ▼, which zap on, Back goes to
 * the panel and Down stays; ⋯ More stays under a failure (CHORE-PLAYER-13), not under a stop
 * (`stopped`).
 */
function LiveRow(props: {
  readonly model: PlayerModel;
  readonly fullscreen: FullscreenControl;
  readonly under: boolean;
  readonly stopped: boolean;
}) {
  const { model, fullscreen, under, stopped } = props;
  const { engine, scoped } = useFocusEngine();
  const sheets = useSheets();
  const actions = hasRowActions(model, useStore(model.tracks));
  const last = useStore(model.lastWatched) !== null;
  const zap = hasZapButtons(model, last);
  const full = fullscreenBelow(model, fullscreen);
  const more = useRowMore(model, stopped);
  if (!zap && !actions && !more && !full) return null;
  // Right on the picture enters at the actions (UX-9); Down from a panel at ▲ ▼ (US-51c).
  const entry = zap && (under || (!actions && !more)) ? 'zap' : 'actions';
  return (
    <div class={styles.bottom}>
      <FocusZone
        id="live-row"
        layout="row"
        class={styles.liveRow}
        order={ORDER.bottom}
        defaultChild={entry}
        onAction={(event) => (panelUp(model.view.get()) ? stayOnDown(event) : undefined)}
        onBack={() => {
          // Back to the picture; to the panel while there is one (US-51c).
          if (!sheets.cancel()) {
            engine.focus(scoped(panelUp(model.view.get()) ? 'panel' : 'picture'));
          }
          return true;
        }}
      >
        {zap && <ZapButtons model={model} last={last} />}
        {(actions || more) && (
          <FocusZone id="actions" layout="row" class={styles.actions}>
            {actions && <TrackMenus model={model} />}
            {more && <MoreButton model={model} />}
          </FocusZone>
        )}
        {full && (
          <span class={styles.fullEnd}>
            <FullscreenButton fullscreen={fullscreen} />
          </span>
        )}
      </FocusZone>
    </div>
  );
}

/** The panel is longer than its room (a phone held sideways): a chevron says so, until its end. */
function ScrollHint() {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const hint = mark.current;
    const box = hint?.parentElement ?? null;
    if (hint === null || box === null) return undefined;
    const look = (): void => {
      const more = box.scrollHeight - box.clientHeight - box.scrollTop > 8;
      hint.toggleAttribute('data-more', more);
    };
    look();
    box.addEventListener('scroll', look, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null;
    for (const part of [box, ...box.children]) observer?.observe(part);
    return () => {
      box.removeEventListener('scroll', look);
      observer?.disconnect();
    };
  }, []);
  return (
    <span ref={mark} class={styles.scrollHint} aria-hidden="true">
      <Icon name="chevron-down" />
    </span>
  );
}

/** The panel in the controls' column (US-51c), above the bottom row when there is one. */
function PanelDock(props: {
  readonly model: PlayerModel;
  readonly fullscreen: FullscreenControl;
  /** A stopped channel's panel (BUG-PLY-13), not a failure's: no ⋯ More in the row under it. */
  readonly stopped: boolean;
  readonly children: ComponentChildren;
}) {
  const below = useRowBelow(props.model, props.fullscreen, props.stopped);
  const { scoped } = useFocusEngine();
  // Other sources' part under the panel (US-65) is its last part while it shows: Down goes from
  // the panel's actions to the offers, then to Other sources…, and stays there.
  const offers = useStore(props.model.sources?.run ?? NO_RUN).s !== 'idle';
  const last = scoped(SOURCES_LAST);
  const onAction = offers
    ? (event: InputEvent, at: FocusTarget): ActionResult =>
        at.id === last ? stayOnDown(event) : undefined
    : stayOnDown;
  return (
    <FocusZone
      id="failure"
      layout="column"
      order={ORDER.panel}
      class={styles.failure}
      {...(below ? {} : { onAction })}
    >
      {props.children}
      <ScrollHint />
    </FocusZone>
  );
}

/**
 * A failed film's or episode's bottom row (US-51c): Next episode when the episode after it is known
 * (US-36), Previous and Next film with a list (US-70 AC9), and on the phone Full screen, at the
 * inline end where the seek row has them, then on TV and the desktop ⋯ More, last as in the
 * transport (CHORE-PLAYER-13; the phone's is in the top bar); nothing to seek or pause once the
 * stream is gone. None when it would be empty. Back from it goes to the panel above.
 */
function FailedFilmRow(props: {
  readonly model: PlayerModel;
  readonly fullscreen: FullscreenControl;
}) {
  const { model, fullscreen } = props;
  const { engine, scoped } = useFocusEngine();
  const sheets = useSheets();
  const full = fullscreenBelow(model, fullscreen);
  if (!useRowBelow(model, fullscreen, false)) return null;
  return (
    <div class={styles.bottom}>
      <FocusZone
        id="failed-row"
        layout="row"
        class={styles.liveRow}
        order={ORDER.bottom}
        onAction={stayOnDown}
        onBack={() => {
          if (!sheets.cancel()) engine.focus(scoped('panel'));
          return true;
        }}
      >
        <span class={styles.fullEnd}>
          <NextEpisode model={model} />
          <FilmSteps model={model} />
          {full && <FullscreenButton fullscreen={fullscreen} />}
          {model.uiMode !== 'touch' && <MoreButton model={model} order={TRANSPORT_ORDER.more} />}
        </span>
      </FocusZone>
    </div>
  );
}

/**
 * ▲ next channel, ▼ previous channel (05 §4.11.4): each press as Up or Down on the picture; then
 * List, the channel list over the video, as OK on the picture (US-21); then Last channel, as Left
 * on the picture (US-22). Keys come in from the track menus at its end (Right on the picture
 * reaches them, then Left), so it is entered at its last button, the nearest one.
 */
function ZapButtons({ model, last }: { readonly model: PlayerModel; readonly last: boolean }) {
  const { t } = useTranslator();
  const nearest = last ? 'last-channel' : model.guide !== null ? 'guide-open' : 'channel-down';
  return (
    <FocusZone id="zap" layout="row" class={styles.zap} defaultChild={nearest}>
      {model.canZap && (
        <PlayerButton
          id="channel-up"
          icon="chevron-up"
          label={t('player.channel.up')}
          onPress={() => model.zap(1, 'button')}
        />
      )}
      {model.canZap && (
        <PlayerButton
          id="channel-down"
          icon="chevron-down"
          label={t('player.channel.down')}
          onPress={() => model.zap(-1, 'button')}
        />
      )}
      {model.guide !== null && (
        <PlayerButton
          id="guide-open"
          icon="list"
          label={t('player.guide.open')}
          onPress={() => model.openGuide()}
        />
      )}
      <LastChannel model={model} />
    </FocusZone>
  );
}

/**
 * Last channel (US-22; 05 §4.11.3 "Previous channel", §4.11.4, §5.6): there only while there is a
 * channel to go back to, so it never leads nowhere. On TV and the desktop, the arrow of the Left key
 * that does it, always with its word. On touch, an icon of its own (OD-19, 05 §2.10): two arrows,
 * there and back again, which a phone held upright shows without the word (player.module.css). Its
 * accessible name names the channel it goes to (the visible words first, WCAG 2.5.3).
 */
function LastChannel({ model }: { readonly model: PlayerModel }) {
  const last = useStore(model.lastWatched);
  if (last === null) return null;
  return <LastChannelButton model={model} title={last.title} />;
}

function LastChannelButton(props: { readonly model: PlayerModel; readonly title: string }) {
  const { t } = useTranslator();
  const ref = useFocusItem('last-channel');
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.button,
        styles.pill,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-label={t('player.channel.last.to', props.title)}
      onClick={() => props.model.zapBack('button')}
    >
      <Icon
        name={props.model.uiMode === 'touch' ? 'last-channel' : 'chevron-start'}
        size="feature"
      />
      <span class={styles.pillWord}>{t('player.channel.last')}</span>
    </button>
  );
}

/**
 * The track menus the player offers, in the button row's order (05 §4.11.1: Audio ▾, then
 * Subtitles ▾; US-44b, US-44a). The same order in the phone's top bar.
 */
const MENUS: readonly TrackKind[] = ['audio', 'text'];

/** A live channel's bottom row has a menu to offer (US-44 AC3: never an empty row). */
export const hasLiveActions = (tracks: PlaybackTracks): boolean =>
  MENUS.some((kind) => hasMenu(tracks, kind));

interface TrackMenusProps {
  readonly model: PlayerModel;
  /** The Subtitles menu's file rows (PLY-07a): a film's, where the device has a file picker. */
  readonly files?: FileRows | undefined;
}

/**
 * The menus as "Audio: Français ▾" and "Subtitles: Off ▾" triggers (TV, desktop). `ordered`: in a
 * film's transport, at their fixed places (`TRANSPORT_ORDER`).
 */
function TrackMenus(props: TrackMenusProps & { readonly ordered?: boolean }) {
  const { model, files, ordered = false } = props;
  const app = useApp();
  const sheets = useSheets();
  return (
    <>
      {MENUS.map((kind) => {
        const id = kind === 'text' ? 'subtitles' : 'audio';
        const rows = kind === 'text' ? files : undefined;
        return (
          <TrackSelect
            key={kind}
            id={id}
            kind={kind}
            tracks={model.tracks}
            files={rows}
            onOpen={() => sheets.open((part) => part.openTracks(app, model, kind, rows))}
            {...(ordered ? { focus: { order: TRANSPORT_ORDER[id] } } : {})}
          />
        );
      })}
    </>
  );
}

/** A menu's trigger in the phone's top bar: an icon named with what is on now (05 §4.11.4). */
function TrackButton({ model, kind, files }: TrackMenusProps & { readonly kind: TrackKind }) {
  const { t } = useTranslator();
  const app = useApp();
  const sheets = useSheets();
  const rows = kind === 'text' ? files : undefined;
  const menu = useTrackMenu({ kind, tracks: model.tracks, files: rows });
  if (!menu.shown) return null;
  return (
    <PlayerButton
      id={kind === 'text' ? 'subtitles' : 'audio'}
      icon={kind === 'text' ? 'subtitles' : 'audio'}
      label={t(kind === 'text' ? 'tracks.subtitles.now' : 'tracks.audio.now', menu.value.text)}
      onPress={() => sheets.open((part) => part.openTracks(app, model, kind, rows))}
    />
  );
}

function Centre({ children }: { readonly children: ComponentChildren }) {
  return <div class={styles.centre}>{children}</div>;
}

/**
 * The film's or episode's title; a channel's number, name and the Live chip, following each zap
 * at once (US-20 AC3).
 */
function Title({ model }: { readonly model: PlayerModel }) {
  const { t } = useTranslator();
  const channel = useStore(model.channel);
  const heading = useStore(model.heading);
  // The source line (US-65): the name and " · ‹nickname›" read as one title.
  const source = useSourceName(model) !== null;
  const number = channel === null ? model.channelNumber : channel.num;
  return (
    <h1 class={styles.title}>
      {number !== undefined && (
        <span class={cx(styles.number, UTILITY_CLASSES.tabularNums)}>{number}</span>
      )}
      <ProviderText
        text={channel?.title ?? heading}
        class={cx(styles.name, source && styles.nameTight, UTILITY_CLASSES.truncate)}
      />
      <SourceLine model={model} class={styles.titleSource} />
      {model.live && <TagChip text={t('player.live')} />}
    </h1>
  );
}

interface FilmControlsProps {
  readonly model: PlayerModel;
  readonly paused: boolean;
  /** The stream opens again at a place (BUG-SEEK-1): the seek bar's Loading marker. */
  readonly buffering: boolean;
  readonly host: KeyHost;
  readonly files: FileRows | undefined;
  readonly fullscreen: FullscreenControl;
}

function FilmControls(props: FilmControlsProps) {
  const { model, paused, buffering, host, files } = props;
  const { t, format } = useTranslator();
  const time = useStore(model.time);
  const remaining = time.duration > 0 ? `−${clockOf(time.duration - time.position)}` : '';
  const end = useRef<HTMLDivElement>(null);
  useWordsFit(model, end);
  return (
    <div class={styles.bottom}>
      <div class={styles.seekRow}>
        <span class={cx(styles.clock, UTILITY_CLASSES.tabularNums)} aria-hidden="true">
          {clockOf(time.position)}
        </span>
        <div class={styles.seekBar}>
          <SeekBar
            id="seek"
            label={t('player.seek')}
            position={time.position}
            duration={time.duration}
            buffered={time.buffered}
            valueText={t(
              'player.seek.value',
              format.duration(time.position * 1000),
              format.duration(time.duration * 1000),
            )}
            timeLabel={clockOf(time.position)}
            buffering={buffering}
            onScrub={(sec, phase) => model.scrub(sec, phase)}
            focus={{ onAction: (event) => handleKey(host, event, 'seek') }}
          />
        </div>
        <span
          class={cx(styles.clock, styles.remaining, UTILITY_CLASSES.tabularNums)}
          aria-hidden="true"
        >
          {remaining}
        </span>
        {model.uiMode === 'touch' && <NextEpisode model={model} />}
        {model.uiMode === 'touch' && <FilmSteps model={model} />}
        {fullscreenBelow(model, props.fullscreen) && (
          <FullscreenButton fullscreen={props.fullscreen} />
        )}
      </div>
      <FocusZone id="transport" layout="row" class={styles.transport} defaultChild="toggle">
        {/* The transport stays in the middle; the menus sit at the end of the row (TV, desktop). */}
        <div class={styles.side} />
        <div class={styles.buttons}>
          <PlayerButton
            id="back10"
            icon="skip-back-10"
            label={t('player.back10')}
            onPress={() => model.skip(-SKIP_SEC)}
            big
          />
          <PlayerButton
            id="toggle"
            icon={paused ? 'play' : 'pause'}
            label={t(paused ? 'player.play' : 'player.pause')}
            onPress={() => model.togglePause()}
            big
          />
          <PlayerButton
            id="forward10"
            icon="skip-forward-10"
            label={t('player.forward10')}
            onPress={() => model.skip(SKIP_SEC)}
            big
          />
        </div>
        <div ref={end} class={cx(styles.side, styles.end)}>
          {model.uiMode !== 'touch' && <TrackMenus model={model} files={files} ordered />}
          {model.uiMode !== 'touch' && <NextEpisode model={model} order={TRANSPORT_ORDER.next} />}
          {model.uiMode !== 'touch' && <FilmSteps model={model} order={TRANSPORT_ORDER.next} />}
          {model.uiMode !== 'touch' && <MoreButton model={model} order={TRANSPORT_ORDER.more} />}
        </div>
      </FocusZone>
    </div>
  );
}

/**
 * ⋯ More (US-45d; 05 §4.11.1 "⋯ More (Open in another app, Copy link, where offered; Other sources
 * with two or more saved accounts)", §4.11.4 "Audio ⋯"): what this device offers for the item
 * besides playing it here, Open in another app on an Android phone or tablet and Copy stream link
 * on the desktop, and Other sources (US-65), in a menu (the panel on TV and the desktop, the Sheet
 * on the phone). Only when it holds something. An entry opens its dialog once the menu has gone,
 * within the press (the other app opens from the user's tap only), so ⋯ is the dialog's opener;
 * for another app the stream stops first and "Playback stopped" follows, with Play again (the
 * screen gives the panel the focus once the last dialog has closed). Under a failure
 * (CHORE-PLAYER-13) the entries act on the item that failed, and its panel stays; Other sources is
 * there while the policy has something to list (`listable`).
 */
function MoreButton({
  model,
  order = 1,
}: {
  readonly model: PlayerModel;
  readonly order?: number;
}) {
  const more = useMore(model, useSheets());
  return more === null ? null : <MoreKey more={more} order={order} />;
}

/**
 * ⋯ More's menu, or the options sheet of a live channel (J6; UI-18) on touch and the laptop: null when
 * it would hold nothing.
 */
export function useMore(
  model: PlayerModel,
  sheets: Sheets,
  options = false,
): MoreMenuControl | null {
  const app = useApp();
  const kinds = useStore(model.external);
  const several = useStore(model.sources?.several ?? NOT_SEVERAL);
  const tracks = useStore(model.tracks);
  const [expanded, setExpanded] = useState(false);
  const after = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (expanded) return;
    const act = after.current;
    after.current = null;
    act?.();
  }, [expanded]);
  const own = options && (model.guide?.stars === true || hasLiveActions(tracks));
  if (kinds.length === 0 && !several && !own) return null;
  const menu: MoreMenu = {
    shown: setExpanded,
    chosen(act) {
      after.current = act;
    },
  };
  return {
    expanded,
    popup: options ? 'dialog' : 'menu',
    open: () =>
      sheets.open((part) => (options ? part.openOptions : part.openMore)(app, model, menu)),
  };
}

/**
 * The round ⋯. Last in its row for keys, as drawn: it is there from the start, but the track menus and
 * Next episode before it register later, once the engine reports tracks or the next episode is known;
 * the engine orders siblings by `order` (omitted: 0), then by registration.
 */
function MoreKey({ more, order }: { readonly more: MoreMenuControl; readonly order: number }) {
  const { t } = useTranslator();
  return (
    <PlayerButton
      id="more"
      icon="more"
      label={t('player.more')}
      onPress={() => more.open()}
      expanded={more.expanded}
      popup={more.popup}
      focus={{ order }}
    />
  );
}

/**
 * Next episode (US-36; 05 §4.11.1 "Next episode ›", §4.11.4): shown once the episode after this one
 * is known from the series' details, so it never leads nowhere. It plays that episode, the details
 * read again first. A phone held upright shows its icon alone (player.module.css); the word stays
 * its accessible name. `order`: its place by keys in a film's transport (`TRANSPORT_ORDER`).
 */
function NextEpisode({ model, order }: { readonly model: PlayerModel; readonly order?: number }) {
  const { t } = useTranslator();
  const next = useStore(model.next);
  if (next === null) return null;
  return (
    <Button
      id="next-episode"
      icon="next-episode"
      label={t('player.next')}
      onPress={() => model.playNext()}
      class={cx(styles.hit, styles.next)}
      {...(order === undefined ? {} : { focus: { order } })}
    />
  );
}
