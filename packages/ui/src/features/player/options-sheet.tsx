// The options sheet of the channel on screen (J6; UI-18; 05 §4.11.3): Right on the laptop, ⋯ on touch.
// The favourite first, with the focus; the sound and the subtitles on the laptop (on touch they are keys
// of their own); Sources, a row that opens the list of the accounts, so that none is asked before it is
// opened; another app or the stream's link; then the channel's evening, which takes no focus. It closes
// with Back, and by itself 10 s after the last press.
import type { Programme } from '@salon/core/domain';
import { writable, type Unsubscribe } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { Plate } from '../../components/plate.tsx';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { AppContext } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { useTrackMenu, type TrackKind } from '../tracks/track-menu.tsx';
import { openTrackMenu } from '../tracks/track-panel.tsx';
import { openExternal } from './external.ts';
import styles from './options-sheet.module.css';
import type { PlayerModel } from './player-model.ts';
import type { MoreMenu } from './sheets-part.tsx';
import { openSourcesSheet } from './sources-sheet.tsx';

const SHEET_ID = 'player-options';
const TITLE_ID = `${SHEET_ID}-title`;
/** As the channel list (US-21 AC4). */
const IDLE_MS = 10_000;
/** The evening's lines at most (05 §4.6). */
const LINES = 8;
/** "Tonight" from this hour, "Today" before (05 §2.17). */
const TONIGHT_HOUR = 18;

const NEVER = writable(false);
const NO_NAME = writable<string | null>(null);

/** What is on now and after, in order. */
export const eveningOf = (
  programmes: readonly Programme[] | undefined,
  now: number,
): readonly Programme[] =>
  (programmes ?? [])
    .filter(({ start, end }) => end > start && end > now)
    .sort((a, b) => a.start - b.start)
    .slice(0, LINES);

function Evening(props: { readonly lines: readonly Programme[]; readonly now: number }) {
  const { t, format } = useTranslator();
  return (
    <ul class={styles.evening}>
      {props.lines.map(({ title, start, end }) => (
        <li key={start} class={cx(styles.line, start <= props.now && styles.now)}>
          <span class={cx(styles.hours, UTILITY_CLASSES.tabularNums)}>
            {t('live.span', format.time(start), format.time(end))}
          </span>
          <ProviderText as="span" text={title} class={styles.programme} />
        </li>
      ))}
    </ul>
  );
}

/** Closes the sheet 10 s after the last press, finger or move of the mouse. */
function useIdleClose(close: () => void): void {
  const { clock } = useApp();
  const { engine } = useFocusEngine();
  useEffect(() => {
    let stop: Unsubscribe | undefined;
    const again = (): void => {
      stop?.();
      stop = clock.after(IDLE_MS, close);
    };
    const events = ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const;
    for (const name of events) window.addEventListener(name, again, true);
    const unfocus = engine.focused.subscribe(again);
    again();
    return () => {
      for (const name of events) window.removeEventListener(name, again, true);
      unfocus();
      stop?.();
    };
  }, [clock, engine, close]);
}

function OptionsSheet(props: {
  readonly app: AppContext;
  readonly model: PlayerModel;
  readonly menu: MoreMenu;
  readonly close: () => void;
}) {
  const { app, model, menu, close } = props;
  const { t } = useTranslator();
  const { guide, sources } = model;
  const channel = useStore(model.channel);
  const starred = useStore(guide?.onAir ?? NEVER);
  const kinds = useStore(model.external);
  const several = useStore(sources?.several ?? NEVER);
  const source = useStore(sources?.source ?? NO_NAME);
  const audio = useTrackMenu({ kind: 'audio', tracks: model.tracks });
  const text = useTrackMenu({ kind: 'text', tracks: model.tracks });
  useIdleClose(close);
  const now = app.clock.now();
  const evening = eveningOf(channel?.nowNext, now);
  /** The sheet goes, then `act` opens what the row leads to. */
  const then = (act: () => void) => () => {
    menu.chosen(act);
    close();
  };

  const rows: SideSheetRow[] = [];
  if (guide?.stars === true) {
    rows.push({
      id: 'favourite',
      icon: starred ? 'star-filled' : 'star',
      label: t(starred ? 'player.options.remove' : 'player.options.add'),
      onPress: then(() => guide.toggleOnAir()),
    });
  }
  const track = (kind: TrackKind, icon: 'audio' | 'subtitles', on: typeof audio): void => {
    if (model.uiMode === 'touch' || !on.shown) return;
    rows.push({
      id: icon,
      icon,
      label: t(kind === 'text' ? 'tracks.subtitles' : 'tracks.audio'),
      value: on.value.text,
      onPress: then(() =>
        openTrackMenu(app.overlays, {
          kind,
          tracks: model.tracks,
          files: undefined,
          onChoose: (chosen) => model.chooseTrack(chosen),
          place: 'popover',
        }),
      ),
    });
  };
  track('audio', 'audio', audio);
  track('text', 'subtitles', text);
  if (several && sources?.listable() === true) {
    rows.push({
      id: 'sources',
      icon: 'server',
      label: t('player.options.sources'),
      ...(source === null ? {} : { value: source }),
      onPress: then(() => openSourcesSheet(app.overlays, model)),
    });
  }
  for (const kind of kinds) {
    const link = kind === 'copy-link';
    rows.push({
      id: link ? 'link' : 'app',
      icon: link ? 'copy' : 'external-app',
      label: t(link ? 'link.copy' : 'link.app'),
      onPress: then(() => openExternal(model, app, kind)),
    });
  }
  const tonight = new Date(now).getHours() >= TONIGHT_HOUR;
  const groups: SideSheetGroup[] = [
    { id: 'rows', rows },
    // With words in it, the kit makes it a side sheet, never a popover over the picture.
    evening.length === 0
      ? { id: 'evening', body: null }
      : {
          id: 'evening',
          heading: t(tonight ? 'player.options.tonight' : 'player.options.today'),
          body: <Evening lines={evening} now={now} />,
        },
  ];
  const title = channel?.title ?? model.title;
  return (
    <SideSheet
      id={SHEET_ID}
      titleId={TITLE_ID}
      title={title}
      art={
        <span class={styles.art}>
          <Plate name={title} logo={channel?.image} class={styles.plate} />
        </span>
      }
      groups={groups}
      onClose={close}
    />
  );
}

export function openOptions(app: AppContext, model: PlayerModel, menu: MoreMenu): void {
  menu.shown(true);
  app.overlays.openDialog({
    labelledBy: TITLE_ID,
    onClose: () => menu.shown(false),
    render: (close) => <OptionsSheet app={app} model={model} menu={menu} close={close} />,
  });
}
