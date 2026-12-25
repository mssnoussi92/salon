// The options sheet of what is on screen (J6, J7; UI-18; 05 §4.11.1, §4.11.3): ⋯ More, and Right on a channel on
// the laptop. The favourite first, with the focus (an episode's is its series); a channel's sound and
// subtitles on the laptop (elsewhere they are keys of their own); Sources, a row that opens the list of the
// accounts, so that none is asked before it is opened; another app or the stream's link; then the
// channel's evening, or a failure's details, which take no focus. It closes with Back, and by itself 10 s
// after the last press.
import { chosenOf } from '@salon/core/app';
import { splitItemKey, type Programme } from '@salon/core/domain';
import { writable, type Unsubscribe } from '@salon/core/ports';
import { useEffect, useMemo } from 'preact/hooks';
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
import { useTrackMenu, type FileRows, type TrackKind } from '../tracks/track-menu.tsx';
import { openTrackSheet } from '../tracks/track-sheet.tsx';
import { readCategories } from '../movie-detail/categories.ts';
import { createFavourite, type FavouriteToggle } from '../movie-detail/favourite.ts';
import type { MoreOptions } from './controls.tsx';
import { openExternal } from './external.ts';
import styles from './options-sheet.module.css';
import type { MoreMenu } from './more.ts';
import type { PlayerModel } from './player-model.ts';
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
const eveningOf = (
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

/** The film's favourite, or its series' for an episode, once its details are read (05 §4.11.1). */
function useFavourite(app: AppContext, model: PlayerModel): FavouriteToggle | null {
  const on = useStore(model.onScreen);
  const season = useStore(model.season);
  const kind = model.episode ? 'series' : 'movie';
  // Read as the sheet opens, from the cache: what the record keeps of them, the adult flag too (US-39).
  const read = useMemo(
    () => (model.live ? null : readCategories(app.services.catalogue, kind)),
    [app, model, kind],
  );
  useEffect(() => () => read?.stop(), [read]);
  return useMemo(() => {
    const { item, itemKey, accountId } = on;
    // A copy that stands in for it isn't the one to star: the page's own is.
    if (chosenOf(on).itemKey !== itemKey) return null;
    const libraryKey = splitItemKey(itemKey)?.libraryKey;
    const starred = model.episode ? (season?.series ?? null) : item;
    if (read === null || !model.playable || starred === null || libraryKey === undefined)
      return null;
    return createFavourite(app, {
      kind,
      id: starred.id,
      active: writable({ id: accountId, libraryKey }),
      item: writable(starred),
      categories: read.categories,
    });
  }, [app, model, kind, read, on, season]);
}

function OptionsSheet(props: {
  readonly app: AppContext;
  readonly model: PlayerModel;
  readonly menu: MoreMenu;
  readonly files: FileRows | undefined;
  readonly details: string | null;
  readonly close: () => void;
}) {
  const { app, model, menu, files, details, close } = props;
  const { t } = useTranslator();
  const { guide, sources } = model;
  const channel = useStore(model.channel);
  const heading = useStore(model.heading);
  const starred = useStore(guide?.onAir ?? NEVER);
  const kinds = useStore(model.external);
  const several = useStore(sources?.several ?? NEVER);
  const source = useStore(sources?.source ?? NO_NAME);
  const audio = useTrackMenu({ kind: 'audio', tracks: model.tracks });
  const text = useTrackMenu({ kind: 'text', tracks: model.tracks, files });
  const own = useFavourite(app, model);
  const favourite = useStore(own?.on ?? NEVER);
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
  if (own?.available === true) {
    rows.push({
      id: 'favourite',
      icon: favourite ? 'star-filled' : 'star',
      label: t(favourite ? 'player.options.remove' : 'player.options.add'),
      onPress: then(() => void own.toggle()),
    });
  }
  const track = (kind: TrackKind, icon: 'audio' | 'subtitles', on: typeof audio): void => {
    // On touch they are keys at the top; a film has them among its own on the laptop.
    if (model.uiMode === 'touch' || !model.live || details !== null || !on.shown) return;
    rows.push({
      id: icon,
      icon,
      label: t(kind === 'text' ? 'tracks.subtitles' : 'tracks.audio'),
      value: on.value.text,
      onPress: then(() =>
        openTrackSheet(app.overlays, {
          kind,
          tracks: model.tracks,
          onChoose: (chosen) => model.chooseTrack(chosen),
        }),
      ),
    });
  };
  track('audio', 'audio', audio);
  track('text', 'subtitles', text);
  if (several && sources?.listable() === true) {
    rows.push({
      id: 'sources',
      icon: 'sources',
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
  if (details !== null) {
    groups.push({
      id: 'details',
      heading: t('components.details'),
      body: <p class={styles.details}>{details}</p>,
    });
  }
  const title = channel?.title ?? heading;
  return (
    <SideSheet
      id={SHEET_ID}
      titleId={TITLE_ID}
      title={title}
      {...(model.live
        ? {
            art: (
              <span class={styles.art}>
                <Plate name={title} logo={channel?.image} class={styles.plate} />
              </span>
            ),
          }
        : {})}
      groups={groups}
      onClose={close}
    />
  );
}

export function openOptions(
  app: AppContext,
  model: PlayerModel,
  menu: MoreMenu,
  { files, details }: MoreOptions,
): void {
  menu.shown(true);
  app.overlays.openDialog({
    labelledBy: TITLE_ID,
    onClose: () => menu.shown(false),
    render: (close) => <OptionsSheet {...{ app, model, menu, files, details, close }} />,
  });
}
