// The player's controls on their table (UI-18; 05 §4.11.3, §4.11.4, §4.14): the round keys at the
// top, what stands on the middle of the picture, and the table with the words and the keys (./live-table.tsx,
// ./film-table.tsx). When nothing plays, the wall's words are here on touch, and the table says and offers
// the rest over the same keys (./halt.tsx). On the TV, a channel that plays: the table alone. Its films, and
// what it says when nothing plays, are still ./controls.tsx's.
import type { ComponentChildren, RefObject } from 'preact';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { useTrackMenu, type FileRows, type TrackKind } from '../tracks/track-menu.tsx';
import {
  MoreKey,
  PlayerButton,
  Resume,
  Transport,
  useMore,
  type FullscreenControl,
  type MoreMenuControl,
} from './controls.tsx';
import { FilmTable } from './film-table.tsx';
import { HaltWords, useHalt } from './halt.tsx';
import { handleKey, type KeyHost } from './keys.ts';
import { LiveTable } from './live-table.tsx';
import type { PlayerModel, PlayerView } from './player-model.ts';
import styles from './player.module.css';
import { useSheets } from './sheets.ts';
import type { TableLayout } from './table-layout.ts';

export interface TableControlsProps {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  readonly layout: TableLayout;
  /** The round keys at the top are on screen. */
  readonly shown: boolean;
  /** The table is: with them, by itself after a zap, always on the upright Fold. */
  readonly on: boolean;
  /** Nothing plays, and no card says what comes next. */
  readonly halted: boolean;
  /** Where the focus goes then. */
  readonly box: RefObject<HTMLDivElement>;
  readonly host: KeyHost;
  readonly fullscreen: FullscreenControl;
  /** A pointer is on the TV's picture: the table's parts are keys. */
  readonly pointed: boolean;
  readonly files: FileRows | undefined;
  /** The options sheet, for Right on a channel's picture (J6). */
  readonly options: { current: MoreMenuControl | null };
  /** The Fold's second page. */
  readonly children?: ComponentChildren;
}

/** Audio and Subtitles as round keys at the top (05 §4.11.4): an icon, named with what is on now. */
function TrackButton(props: {
  readonly model: PlayerModel;
  readonly kind: TrackKind;
  readonly files: FileRows | undefined;
}) {
  const { model, kind, files } = props;
  const { t } = useTranslator();
  const app = useApp();
  const sheets = useSheets();
  const text = kind === 'text';
  const menu = useTrackMenu({ kind, tracks: model.tracks, files: text ? files : undefined });
  if (!menu.shown) return null;
  return (
    <PlayerButton
      id={text ? 'subtitles' : 'audio'}
      icon={text ? 'subtitles' : 'audio'}
      label={t(text ? 'tracks.subtitles.now' : 'tracks.audio.now', menu.value.text)}
      onPress={() => sheets.open((part) => part.openTracks(app, model, kind, files))}
    />
  );
}

export function TableControls(props: TableControlsProps) {
  const { model, view, layout, halted, host, files, options, shown, on, box, fullscreen } = props;
  const { t } = useTranslator();
  const film = !model.live;
  const touch = model.uiMode === 'touch';
  const tv = layout === 'tv';
  const halt = useHalt(model, view, halted);
  const sheet = useMore(model, useSheets(), { details: halt?.details ?? null, files });
  // Nothing is left to act on after a stop.
  const more = view.s === 'stopped' ? null : sheet;
  options.current = more;
  const playing = view.s === 'playing' ? view : null;
  const starting = useStore(model.stepped) && view.s === 'starting';
  const keys = !tv || props.pointed;
  const table = { model, view, layout, on, fullscreen, keys, more, halt, box };
  // The laptop's wall has its own line at the top: Back is a key of the table then.
  const top = !tv && (touch || halt === null);
  return (
    <div class={styles.overlay} data-shown={shown ? '' : undefined} data-layout={layout}>
      <FocusZone
        id="controls"
        layout="column"
        class={styles.controls}
        defaultChild={film ? 'seek' : tv ? 'live-row' : 'top'}
        // Up from the top bar stays there: the picture below the controls is not a place to go.
        {...(tv ? {} : { next: { up: 'top' } })}
        onAction={(event) => handleKey(host, event, 'control')}
      >
        {top && (
          <FocusZone id="top" layout="row" class={styles.top}>
            <PlayerButton
              id="close"
              icon="back"
              label={t('player.close')}
              onPress={() => model.leave()}
            />
            <span class={styles.topGap} />
            {touch && halt === null && view.s !== 'stopped' && (
              <>
                <TrackButton model={model} kind="audio" files={undefined} />
                <TrackButton model={model} kind="text" files={files} />
              </>
            )}
            {touch && more !== null && <MoreKey more={more} order={1} />}
          </FocusZone>
        )}
        {halt !== null && <HaltWords halt={halt} layout={layout} />}
        {!film && playing?.paused === true && <Resume model={model} />}
        {film && layout === 'side' && (playing !== null || starting) && (
          <FocusZone
            id="transport"
            layout="row"
            class={styles.centre}
            order={1}
            defaultChild="toggle"
          >
            <Transport model={model} paused={playing?.paused === true} />
          </FocusZone>
        )}
        {film ? (
          <FilmTable {...table} host={host} files={files}>
            {props.children}
          </FilmTable>
        ) : (
          <LiveTable {...table}>{props.children}</LiveTable>
        )}
      </FocusZone>
    </div>
  );
}
