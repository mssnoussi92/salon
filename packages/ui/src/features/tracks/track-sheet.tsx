// "Audio and subtitles" on the phone, the Fold and the laptop (UI-18, J18; 05 §4.11.1, §4.18): one side sheet
// with a group for each, on a channel, a film and an episode. It stays open after a choice, so that the
// other one is a press away; each key opens it on its own group's choice. The choice the app made by itself
// carries "(automatic)" until the user picks something. Where the device has a file picker (PLY-07a), it
// ends with Load a subtitle file… and, while the file is on, its timing. Back or the ✕ closes it.
// The TV has its two menus still (./track-panel.tsx).
import { OUTSIDE_TEXT_ID } from '@salon/core/app';
import {
  writable,
  type PlaybackTrack,
  type PlaybackTracks,
  type ReadableStore,
} from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FileTiming } from './file-timing.tsx';
import { trackNames } from './names.ts';
import { hasMenu, MENU_TITLES, partsOf, type FileRows, type TrackKind } from './track-menu.tsx';

const SHEET_ID = 'tracks';
const TITLE_ID = `${SHEET_ID}-title`;
const NO_FILE = writable(null);
const KINDS: readonly TrackKind[] = ['audio', 'text'];

interface TrackSheetSpec {
  readonly tracks: ReadableStore<PlaybackTracks>;
  /** The key pressed: the focus starts on its choice. */
  readonly kind: TrackKind;
  readonly files?: FileRows | undefined;
  /** A track, or null for Subtitles: Off (US-44 AC7). */
  readonly onChoose: (track: PlaybackTrack | null) => void;
}

function TrackSheet({
  tracks,
  kind,
  files,
  onChoose,
  close,
}: TrackSheetSpec & { close: () => void }) {
  const words = useTranslator();
  const { t } = words;
  const now = useStore(tracks);
  const outside = useStore(files?.outside ?? NO_FILE);
  const shown = KINDS.some((one) => hasMenu(now, one, files));
  useEffect(() => {
    if (!shown) close();
  }, [shown, close]);
  const groups: SideSheetGroup[] = [];
  let start: string | undefined;
  for (const one of KINDS) {
    if (!hasMenu(now, one, files)) continue;
    const { list, id: on, by } = partsOf(now, one);
    const names = trackNames(list, words);
    const automatic = by === 'auto' ? { note: t('tracks.automatic') } : {};
    const rows: SideSheetRow[] = list.map((track, i) => {
      const { text, lang } = names[i] ?? { text: '' };
      const chosen = track.id === on;
      return {
        id: `${one}${String(i)}`,
        label: text,
        ...(lang === undefined ? {} : { lang }),
        ...(chosen ? automatic : {}),
        chosen,
        onPress: () => onChoose(track),
      };
    });
    if (one === 'text') {
      const off = !rows.some((row) => row.chosen);
      rows.unshift({
        id: 'text-off',
        label: t('tracks.off'),
        ...(off ? automatic : {}),
        chosen: off,
        onPress: () => onChoose(null),
      });
    }
    if (one === kind) start = rows.find((row) => row.chosen)?.id;
    groups.push({ id: one, heading: t(MENU_TITLES[one]), rows });
  }
  if (files !== undefined) {
    groups.push({
      id: 'file',
      rows: [{ id: 'load', label: t('tracks.file.load'), onPress: () => files.load() }],
    });
    // Its place is there from the start: the sheet doesn't change its shape when the file comes.
    const on = outside !== null && now.textId === OUTSIDE_TEXT_ID;
    groups.push({
      id: 'timing',
      body: on ? (
        <FileTiming id={SHEET_ID} files={files} offsetSec={outside.offsetSec} order={LAST} />
      ) : null,
    });
  }
  return (
    <SideSheet
      id={SHEET_ID}
      titleId={TITLE_ID}
      title={t('tracks.settings.title')}
      groups={groups}
      {...(start === undefined ? {} : { start })}
      onClose={close}
    />
  );
}

/** After every row, whose orders are their places. */
const LAST = 1000;

export function openTrackSheet(overlays: Overlays, spec: TrackSheetSpec): void {
  overlays.openDialog({
    labelledBy: TITLE_ID,
    render: (close) => <TrackSheet {...spec} close={close} />,
  });
}
