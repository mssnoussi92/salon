// The open menu of sound or subtitles (US-44a, US-44b; PRD US-44 AC1–AC3, AC7; 05 §4.11.1, §4.18,
// §8.2 OptionsMenu): the kit's OptionsMenu in the shell's overlay layer, a popover above the
// controls at the inline end on TV and the desktop, at the bottom of the screen on the phone.
// Subtitles start with **Off**; the choice the app made by itself carries "(automatic)" until the
// user picks something. Back, a click outside or a choice closes it.
// Where the device has a file picker (PLY-07a; OD-09 §2), the Subtitles menu of a film or an
// episode ends with **Load a subtitle file…**, and while subtitles from a file are on, their timing
// (−0.5 s, the offset, +0.5 s). The file's subtitles are an option like the others, by its name.
// It loads after the picture, with the player's other sheets (../player/sheets.ts, CHORE-SIZE-18);
// its triggers are in ./track-menu.tsx.
import { OUTSIDE_TEXT_ID } from '@salon/core/app';
import type { PlaybackTrack } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { OptionsMenu, type MenuOption } from '../../components/choice.tsx';
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FileTiming } from './file-timing.tsx';
import { trackNames, type TrackName } from './names.ts';
import {
  hasMenu,
  MENU_TITLES,
  partsOf,
  type FileRows,
  type TrackMenuOptions,
} from './track-menu.tsx';
import styles from './tracks.module.css';

const OFF = 'off';
const keyOf = (index: number): string => `track${String(index)}`;

export interface TrackPanelSpec extends TrackMenuOptions {
  /** A track, or null for Subtitles: Off. The player hands it to `chooseTrack` (US-44 AC7). */
  readonly onChoose: (track: PlaybackTrack | null) => void;
}

/** Opens the menu over the player; the focus goes back to its trigger (05 §5.2 row 2). */
export function openTrackMenu(overlays: Overlays, spec: TrackPanelSpec): void {
  const id = `${spec.kind === 'text' ? 'subtitles' : 'audio'}-menu`;
  overlays.openDialog({
    labelledBy: `${id}-title`,
    render: (close) => <TrackMenuPanel {...spec} id={id} close={close} />,
  });
}

interface PanelProps extends TrackPanelSpec {
  readonly id: string;
  readonly close: () => void;
}

/**
 * The open menu: the kit's OptionsMenu, the focus on the chosen option. It follows the tracks while
 * open (live HLS adds tracks late) and closes itself when there is nothing left to choose.
 */
function TrackMenuPanel({ id, kind, tracks, close, onChoose, files }: PanelProps) {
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
      title={t(MENU_TITLES[kind])}
      options={options}
      {...(chosen === undefined ? {} : { chosen })}
      onChoose={(key) => {
        close();
        const track = key === OFF ? null : list.find((_, i) => keyOf(i) === key);
        if (track !== undefined) onChoose(track);
      }}
    >
      {files !== undefined && (
        <FileRowsView id={id} files={files} on={on === OUTSIDE_TEXT_ID} close={close} />
      )}
    </OptionsMenu>
  );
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
      {on && outside !== null && <FileTiming id={id} files={files} offsetSec={outside.offsetSec} />}
    </div>
  );
}
