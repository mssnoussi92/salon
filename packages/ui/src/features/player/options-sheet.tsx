// The options sheet of what is on screen (J6, J7; UI-18; 05 §4.11.1, §4.11.3): ⋯ More, and Right on a channel
// with the remote or on the laptop. The favourite first, with the focus (an episode's is its series); on the TV
// the film before this one, where Next film alone is a key; a channel's sound and subtitles on the laptop and,
// in one row, on the TV (elsewhere they are keys of their own); Sources, a row that opens the list of the
// accounts, so that none is asked before it is opened, or on the TV a heading over a row for each
// (./options-sources.tsx); another app or the stream's link; then the channel's evening, or a failure's details,
// which take no focus. It closes with Back, and by itself 10 s after the last press. On the TV CH± go on to
// another channel or film while it is open: it is then that one's.
import { chosenOf } from '@salon/core/app';
import { splitItemKey } from '@salon/core/domain';
import { writable, type Unsubscribe } from '@salon/core/ports';
import { useEffect, useMemo } from 'preact/hooks';
import { Plate } from '../../components/plate.tsx';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { AppContext } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { Evening, TV_LINES } from '../live/channel-sheet.tsx';
import { eveningOf, isTonight } from '../live/evening.ts';
import { useTrackMenu, type FileRows, type TrackKind } from '../tracks/track-menu.tsx';
import { openTrackSheet } from '../tracks/track-sheet.tsx';
import { readCategories } from '../movie-detail/categories.ts';
import { createFavourite, type FavouriteToggle } from '../movie-detail/favourite.ts';
import { openExternal } from './external.ts';
import { useFilmsBeside } from './film-steps.tsx';
import styles from './options-sheet.module.css';
import type { MoreMenu, MoreOptions } from './more.ts';
import type { PlayerModel } from './player-model.ts';
import { filmKey, zapKey } from './keys.ts';
import { useSourceRows } from './options-sources.tsx';
import { openSourcesSheet } from './sources-sheet.tsx';

const SHEET_ID = 'player-options';
const TITLE_ID = `${SHEET_ID}-title`;
/** As the channel list (US-21 AC4). */
const IDLE_MS = 10_000;
/**
 * The TV's sheet in design px (05 §2.16, §2.17): the height under its title, a row with the space after it, the
 * space and the heading over a group, the space over one without, the evening's first line and the others.
 */
const TV = { room: 870, row: 104, heading: 74, space: 32, first: 74, line: 42 };

/** How many lines of the evening stand whole under `groups`: it takes no focus, so nothing scrolls to one. */
function linesUnder(groups: readonly SideSheetGroup[]): number {
  const taken = groups.reduce(
    (sum, { rows = [], heading }) =>
      sum + rows.length * TV.row - 12 + (heading === undefined ? TV.space : TV.heading),
    -TV.space,
  );
  const left = TV.room - taken - TV.heading - TV.first;
  return left < 0 ? 0 : Math.min(TV_LINES, 1 + Math.floor(left / TV.line));
}

const NEVER = writable(false);
const NO_NAME = writable<string | null>(null);

/** Closes the sheet 10 s after the last press, finger or move of the mouse. */
export function useIdleClose(close: () => void): void {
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
  const { previous } = useFilmsBeside(model);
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
  /** The sheet goes, then `act` opens what the row leads to. */
  const then = (act: () => void) => () => {
    menu.chosen(act);
    close();
  };

  const tv = model.uiMode === 'tv';
  const listed = several && sources?.listable() === true;
  const accounts = useSourceRows(SHEET_ID, model, listed && tv ? sources : null, then);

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
  if (tv && previous !== null) {
    rows.push({
      id: 'previous-film',
      icon: 'previous-film',
      label: t('player.table.film.previous'),
      line: isolate(previous.item.title),
      onPress: then(() => void model.stepFilm(-1)),
    });
  }
  if (tv && model.live && details === null && (audio.shown || text.shown)) {
    rows.push({
      id: 'tracks',
      icon: 'audio',
      label: t('tracks.settings.title'),
      value: (audio.shown ? audio : text).value.text,
      onPress: then(() =>
        openTrackSheet(app.overlays, {
          kind: audio.shown ? 'audio' : 'text',
          tracks: model.tracks,
          onChoose: (chosen) => model.chooseTrack(chosen),
        }),
      ),
    });
  }
  const track = (kind: TrackKind, icon: 'audio' | 'subtitles', on: typeof audio): void => {
    // On touch they are keys at the top; a film has them among its own on the laptop.
    if (model.uiMode !== 'desktop' || !model.live || details !== null || !on.shown) return;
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
  if (listed && !tv) {
    rows.push({
      id: 'sources',
      icon: 'sources',
      label: t('player.options.sources'),
      ...(source === null ? {} : { value: source }),
      onPress: then(() => openSourcesSheet(app.overlays, model)),
    });
  }
  const ways: SideSheetRow[] = [];
  for (const kind of kinds) {
    const link = kind === 'copy-link';
    ways.push({
      id: link ? 'link' : 'app',
      icon: link ? 'copy' : 'external-app',
      label: t(link ? 'link.copy' : 'link.app'),
      onPress: then(() => openExternal(model, app, kind)),
    });
  }
  const groups: SideSheetGroup[] = [{ id: 'rows', rows: listed && tv ? rows : [...rows, ...ways] }];
  if (listed && tv) {
    groups.push({ id: 'sources', heading: t('player.options.sources'), rows: accounts });
    if (ways.length > 0) groups.push({ id: 'ways', rows: ways });
  }
  const evening = eveningOf(channel?.nowNext, now, tv ? linesUnder(groups) : undefined);
  groups.push(
    // With words in it, the kit makes it a side sheet, never a popover over the picture.
    evening.length === 0
      ? { id: 'evening', body: null }
      : {
          id: 'evening',
          heading: t(isTonight(now) ? 'player.options.tonight' : 'player.options.today'),
          body: <Evening lines={evening} tv={tv} />,
        },
  );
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
      onAction={(event) =>
        tv ? (zapKey(model, event, false) ?? filmKey(model, event)) : undefined
      }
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
