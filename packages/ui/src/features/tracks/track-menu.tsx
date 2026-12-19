// The audio and subtitle menus of the player (US-44a, US-44b; PRD US-44 AC1–AC3, AC7; 05 §4.11.1,
// §4.11.3, §4.11.4, §4.18, §8.2 Select / OptionsMenu). `useTrackMenu` gives a trigger what it shows
// and opens: the kit's OptionsMenu in the shell's overlay layer, a popover above the controls at
// the inline end on TV and the desktop, at the bottom of the screen on the phone. Subtitles start
// with **Off**; the choice the app made by itself carries "(automatic)" until the user picks
// something; a menu with nothing to choose is never shown (US-44 AC3: Subtitles needs one text
// track, Audio two audio tracks). Back, a click outside or a choice closes it, and the focus goes
// back to its trigger (05 §5.2 row 2). The tracks are the PlaybackController's store: names only,
// never a URL.
// Where the device has a file picker (PLY-07a; OD-09 §2), the Subtitles menu of a film or an
// episode is always offered, even with no text track (US-44 AC3 as OD-09 amended it): after its
// options, **Load a subtitle file…**, and while subtitles from a file are on, their timing
// (−0.5 s, the offset, +0.5 s). The file's subtitles are an option like the others, by its name.
import { OUTSIDE_TEXT_ID, type OutsideTextState } from '@salon/core/app';
import type { PlaybackTrack, PlaybackTracks, ReadableStore } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { OptionsMenu, Select, type MenuOption } from '../../components/choice.tsx';
import { cx, type FocusableProps } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { trackNames, type TrackName } from './names.ts';
import { SHIFT_STEP_SEC } from './subtitle-files.ts';
import styles from './tracks.module.css';

export type TrackKind = 'audio' | 'text';

/** Where the menu opens: above the controls at the inline end, or at the bottom (the phone). */
type MenuPlace = 'popover' | 'sheet';

const TITLE = {
  audio: 'tracks.audio',
  text: 'tracks.subtitles',
} as const satisfies Readonly<Record<TrackKind, MessageKey>>;

const OFF = 'off';
const keyOf = (index: number): string => `track${String(index)}`;

/** The menu's tracks, and which one is on now and who chose it. */
function partsOf(now: PlaybackTracks, kind: TrackKind) {
  return kind === 'text'
    ? { list: now.text, id: now.textId, by: now.textBy }
    : { list: now.audio, id: now.audioId, by: now.audioBy };
}

/**
 * The Subtitles menu's file rows (PLY-07a), on a film or an episode where the device has a file
 * picker: the player gives them, the menu shows them.
 */
export interface FileRows {
  /** The subtitles from a file now: the offset; null when there are none. */
  readonly outside: ReadableStore<OutsideTextState | null>;
  /** Load a subtitle file…: the device's file picker opens, within the press. */
  load(): void;
  /** −0.5 s or +0.5 s. */
  shift(deltaSec: number): void;
}

/**
 * US-44 AC1–AC3: Subtitles with one text track or more, or always with the file rows (OD-09);
 * Audio with more than one audio track.
 */
export function hasMenu(now: PlaybackTracks, kind: TrackKind, files?: FileRows): boolean {
  return kind === 'text' ? files !== undefined || now.text.length > 0 : now.audio.length > 1;
}

export interface TrackMenuOptions {
  readonly kind: TrackKind;
  readonly tracks: ReadableStore<PlaybackTracks>;
  /** A track, or null for Subtitles: Off. The player hands it to `chooseTrack` (US-44 AC7). */
  readonly onChoose: (track: PlaybackTrack | null) => void;
  readonly place: MenuPlace;
  /** The Subtitles menu's file rows (PLY-07a), where the player offers them. */
  readonly files?: FileRows | undefined;
}

export interface TrackMenu {
  /** The engine has something to choose from (US-44 AC3). */
  readonly shown: boolean;
  /** What is on now: "Off", "العربية", "Track 3". */
  readonly value: TrackName;
  /** Opens the menu over the player. */
  open(): void;
}

/** The current value of a menu: Off, or the chosen track's name. */
function valueOf(now: PlaybackTracks, kind: TrackKind, names: readonly TrackName[], off: string) {
  const { list, id } = partsOf(now, kind);
  const index = id === null ? -1 : list.findIndex((t) => t.id === id);
  return names[index] ?? { text: off };
}

/** A trigger's state and its `open`, for the player's controls (05 §4.11.1: "Subtitles: Off ▾"). */
export function useTrackMenu(options: TrackMenuOptions): TrackMenu {
  const { kind, tracks, onChoose, place } = options;
  const files = kind === 'text' ? options.files : undefined;
  const words = useTranslator();
  const { overlays } = useApp();
  const now = useStore(tracks);
  const names = trackNames(partsOf(now, kind).list, words);
  const menuId = `${kind === 'text' ? 'subtitles' : 'audio'}-menu`;
  return {
    shown: hasMenu(now, kind, files),
    value: valueOf(now, kind, names, words.t('tracks.off')),
    open() {
      overlays.openDialog({
        labelledBy: `${menuId}-title`,
        render: (close) => (
          <TrackMenuPanel
            id={menuId}
            kind={kind}
            tracks={tracks}
            place={place}
            close={close}
            onChoose={onChoose}
            files={files}
          />
        ),
      });
    },
  };
}

interface PanelProps {
  readonly id: string;
  readonly kind: TrackKind;
  readonly tracks: ReadableStore<PlaybackTracks>;
  readonly place: MenuPlace;
  readonly close: () => void;
  readonly onChoose: (track: PlaybackTrack | null) => void;
  readonly files: FileRows | undefined;
}

/**
 * The open menu: the kit's OptionsMenu, the focus on the chosen option. It follows the tracks while
 * open (live HLS adds tracks late) and closes itself when there is nothing left to choose.
 */
function TrackMenuPanel({ id, kind, tracks, place, close, onChoose, files }: PanelProps) {
  const words = useTranslator();
  const { t } = words;
  const now = useStore(tracks);
  const shown = hasMenu(now, kind, files);
  useEffect(() => {
    if (!shown) close();
  }, [shown, close]);
  const { list, id: on, by } = partsOf(now, kind);
  const names = trackNames(list, words);
  const index = on === null ? -1 : list.findIndex((track) => track.id === on);
  const chosen = index === -1 ? (kind === 'text' ? OFF : undefined) : keyOf(index);
  const note = by === 'auto' ? t('tracks.automatic') : undefined;
  const option = (key: string, name: TrackName): MenuOption => ({
    key,
    label: name.text,
    ...(name.lang === undefined ? {} : { lang: name.lang }),
    ...(key === chosen && note !== undefined ? { note } : {}),
  });
  const options: MenuOption[] = [
    ...(kind === 'text' ? [option(OFF, { text: t('tracks.off') })] : []),
    ...names.map((name, i) => option(keyOf(i), name)),
  ];
  const menu = (
    <OptionsMenu
      id={id}
      title={t(TITLE[kind])}
      options={options}
      {...(chosen === undefined ? {} : { chosen })}
      onChoose={(key) => {
        close();
        const track = key === OFF ? null : list.find((_, i) => keyOf(i) === key);
        if (track !== undefined) onChoose(track);
      }}
      // The phone: the kit's Sheet, as every menu there (UI-06a; 05 §8.2).
      {...(place === 'sheet' ? { sheet: { onClose: close } } : {})}
    >
      {files !== undefined && (
        <FileRowsView id={id} files={files} on={on === OUTSIDE_TEXT_ID} close={close} />
      )}
    </OptionsMenu>
  );
  if (place === 'sheet') return menu;
  return (
    <div
      class={cx(styles.layer, styles.popover)}
      onClick={(event) => {
        // A click or a tap outside the menu closes it, as Back does.
        if (event.target === event.currentTarget) close();
      }}
    >
      <div class={styles.panel}>{menu}</div>
    </div>
  );
}

/** The offset as the timing row shows it: "+1.5 s", "−0.5 s", "0 s". */
function useOffsetText(): (sec: number) => string {
  const { t, format } = useTranslator();
  return (sec) => {
    const sign = sec > 0 ? '+' : sec < 0 ? '\u2212' : '';
    return t('tracks.timing.value', `${sign}${format.number(Math.abs(sec))}`);
  };
}

interface FileRowsProps {
  readonly id: string;
  readonly files: FileRows;
  /** The file's subtitles are the ones on: their timing shows. */
  readonly on: boolean;
  readonly close: () => void;
}

/**
 * After the Subtitles menu's options (PLY-07a): Load a subtitle file…, which closes the menu as
 * the picker opens; and while the file's subtitles are on, their timing: −0.5 s, the offset (read
 * out as it changes), +0.5 s, with a line saying which way to press. Down from the last option
 * reaches them; Left and Right move along the timing row.
 */
function FileRowsView({ id, files, on, close }: FileRowsProps) {
  const { t } = useTranslator();
  const outside = useStore(files.outside);
  const offsetText = useOffsetText();
  const timingId = `${id}-timing-label`;
  return (
    <div class={styles.fileRows}>
      <Button
        id={`${id}.load`}
        variant="ghost"
        label={t('tracks.file.load')}
        class={styles.load}
        onPress={() => {
          // The picker first: it opens within this press (a browser asks for one).
          files.load();
          close();
        }}
      />
      {on && outside !== null && (
        <div class={styles.timing} role="group" aria-labelledby={timingId}>
          <span id={timingId} class={styles.timingLabel}>
            {t('tracks.timing')}
          </span>
          <FocusZone id={`${id}.timing`} layout="row" class={styles.timingRow}>
            <Button
              id={`${id}.earlier`}
              label={t('tracks.timing.earlier')}
              onPress={() => files.shift(-SHIFT_STEP_SEC)}
            />
            <span
              class={cx(styles.timingValue, UTILITY_CLASSES.tabularNums)}
              role="status"
              aria-live="polite"
            >
              {offsetText(outside.offsetSec)}
            </span>
            <Button
              id={`${id}.later`}
              label={t('tracks.timing.later')}
              onPress={() => files.shift(SHIFT_STEP_SEC)}
            />
          </FocusZone>
          <p class={styles.timingHint}>{t('tracks.timing.hint')}</p>
        </div>
      )}
    </div>
  );
}

export interface TrackSelectProps extends FocusableProps, TrackMenuOptions {}

/** The trigger on TV and the desktop: "Subtitles: Off ▾", hidden when there's nothing to choose. */
export function TrackSelect(props: TrackSelectProps) {
  const { t } = useTranslator();
  const menu = useTrackMenu(props);
  if (!menu.shown) return null;
  return (
    <Select
      id={props.id}
      label={t(TITLE[props.kind])}
      value={menu.value.text}
      // A track's or a file's name can run long (a release name with no space): one line, cut with
      // an ellipsis; the menu, the toast and the accessible name keep it whole (05 §3).
      truncate
      onOpen={() => menu.open()}
      {...(props.focus === undefined ? {} : { focus: props.focus })}
    />
  );
}
