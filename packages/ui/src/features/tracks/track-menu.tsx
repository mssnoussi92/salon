// The audio and subtitle menus of the player (US-44a, US-44b; PRD US-44 AC1–AC3, AC7; 05 §4.11.1,
// §4.11.3, §4.11.4, §4.18, §8.2 Select / OptionsMenu): their triggers, and what each shows. The
// menu a press opens is a part of its own (./track-panel.tsx, CHORE-SIZE-18): the player opens it.
// A menu with nothing to choose is never shown (US-44 AC3: Subtitles needs one text track, Audio
// two audio tracks). The tracks are the PlaybackController's store: names only, never a URL.
// Where the device has a file picker (PLY-07a; OD-09 §2), the Subtitles menu of a film or an
// episode is always offered, even with no text track (US-44 AC3 as OD-09 amended it).
import type { OutsideTextState } from '@salon/core/app';
import type { PlaybackTracks, ReadableStore } from '@salon/core/ports';
import { Select } from '../../components/choice.tsx';
import type { FocusableProps } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { trackNames, type TrackName } from './names.ts';

export type TrackKind = 'audio' | 'text';

export const MENU_TITLES = {
  audio: 'tracks.audio',
  text: 'tracks.subtitles',
} as const satisfies Readonly<Record<TrackKind, MessageKey>>;

/** The menu's tracks, and which one is on now and who chose it. */
export function partsOf(now: PlaybackTracks, kind: TrackKind) {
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
  /** The Subtitles menu's file rows (PLY-07a), where the player offers them. */
  readonly files?: FileRows | undefined;
}

export interface TrackMenu {
  /** The engine has something to choose from (US-44 AC3). */
  readonly shown: boolean;
  /** What is on now: "Off", "العربية", "Track 3". */
  readonly value: TrackName;
}

/** The current value of a menu: Off, or the chosen track's name. */
function valueOf(now: PlaybackTracks, kind: TrackKind, names: readonly TrackName[], off: string) {
  const { list, id } = partsOf(now, kind);
  const index = id === null ? -1 : list.findIndex((t) => t.id === id);
  return names[index] ?? { text: off };
}

/** What a trigger shows, for the player's controls (05 §4.11.1: "Subtitles: Off ▾"). */
export function useTrackMenu({ kind, tracks, files }: TrackMenuOptions): TrackMenu {
  const words = useTranslator();
  const now = useStore(tracks);
  const names = trackNames(partsOf(now, kind).list, words);
  return {
    shown: hasMenu(now, kind, files),
    value: valueOf(now, kind, names, words.t('tracks.off')),
  };
}

export interface TrackSelectProps extends FocusableProps, TrackMenuOptions {
  readonly onOpen: () => void;
}

/** The trigger on TV and the desktop: "Subtitles: Off ▾", hidden when there's nothing to choose. */
export function TrackSelect(props: TrackSelectProps) {
  const { t } = useTranslator();
  const menu = useTrackMenu(props);
  if (!menu.shown) return null;
  return (
    <Select
      id={props.id}
      label={t(MENU_TITLES[props.kind])}
      value={menu.value.text}
      // A track's or a file's name can run long (a release name with no space): one line, cut with
      // an ellipsis; the menu, the toast and the accessible name keep it whole (05 §3).
      truncate
      onOpen={props.onOpen}
      {...(props.focus === undefined ? {} : { focus: props.focus })}
    />
  );
}
