// The table of a film and an episode (UI-18; 05 §4.11.1, §4.11.4): the
// title, its line (the season and the episode, or the year, then the account), the seek bar with the time
// reached and the hour it ends, −10 s, play and +10 s, and the keys. Its box is the same in every state.
// - Upright, and on the Fold's first page: one under another, the keys sharing the last line.
// - Sideways: one line of words, the seek bar, one line of keys; −10 s, play and +10 s on the middle of
//   the picture (./table-controls.tsx).
// - The TV, the laptop and a tablet wider than tall: three lines and the keys. The first key is what Down
//   from the picture lands on (J7). The TV has −10 s, play and +10 s, and Previous film, for a pointer alone:
//   the arrows and OK do them on the seek bar, and Previous film is in ⋯ More.
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren, RefObject } from 'preact';
import { cx } from '../../components/control.ts';
import { EndsAt, minuteOf } from '../../components/ends-at.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { useTrackMenu, type FileRows, type TrackKind } from '../tracks/track-menu.tsx';
import { Transport, type FullscreenControl, type MoreMenuControl } from './controls.tsx';
import { FilmSeek } from './film-seek.tsx';
import { STEP_IDS, useFilmsBeside } from './film-steps.tsx';
import styles from './film-table.module.css';
import { filmWordsOf } from './film-words.ts';
import type { Halt } from './halt.tsx';
import type { KeyHost } from './keys.ts';
import type { PlayerModel, PlayerView } from './player-model.ts';
import { useSheets } from './sheets.ts';
import { SourceLine } from './sources.tsx';
import { TableFrame } from './table-frame.tsx';
import { FullKey, Key, MoreKey } from './table-keys.tsx';
import { isTall, isWide, type TableLayout } from './table-layout.ts';
import { clockOf } from './time.ts';

const { tabularNums, truncate } = UTILITY_CLASSES;
const NO_FILE: ReadableStore<null> = writable(null);

export interface FilmTableProps {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  readonly layout: TableLayout;
  readonly on: boolean;
  readonly fullscreen: FullscreenControl;
  readonly host: KeyHost;
  readonly files: FileRows | undefined;
  /** The options sheet: the laptop's key is here, the phone's at the top. */
  readonly more: MoreMenuControl | null;
  readonly halt: Halt | null;
  readonly box: RefObject<HTMLDivElement>;
  /** What a pointer needs is drawn as a key: everywhere but on the TV, and there while one is there. */
  readonly keys: boolean;
  /** The Fold's second page. */
  readonly children?: ComponentChildren;
}

/** It can be sought and paused now: it plays, or a film stepped to starts (US-70). */
function useRuns(model: PlayerModel, view: PlayerView) {
  const starting = useStore(model.stepped) && view.s === 'starting';
  const playing = view.s === 'playing' ? view : null;
  return {
    runs: playing !== null || starting,
    /** The keys in the middle. While it reconnects: play or pause alone, for how it will open. */
    hasTransport: playing !== null || starting || view.s === 'recovering',
    paused: playing?.paused === true,
    buffering: starting || playing?.buffering === true,
  };
}

/** The title, and its line: each cut at its own end, never the account. */
function Words({ model }: { readonly model: PlayerModel }) {
  const { t } = useTranslator();
  const heading = useStore(model.heading);
  const { item } = useStore(model.onScreen);
  const { title, code } = filmWordsOf(heading, model.episode, t);
  const year = item.year === undefined || heading.includes(String(item.year)) ? null : item.year;
  const line = model.episode ? code : year;
  return (
    <>
      <h1 class={styles.title}>
        <ProviderText text={title} class={truncate} />
      </h1>
      <p class={styles.line}>
        {line !== null && <span class={truncate}>{line}</span>}
        <SourceLine model={model} class={cx(styles.source, line === null && styles.alone)} />
      </p>
    </>
  );
}

function Hours({ model, paused }: { readonly model: PlayerModel; readonly paused: boolean }) {
  const { position, duration } = useStore(model.time);
  return duration > 0 ? <EndsAt leftMs={(duration - position) * 1000} paused={paused} /> : null;
}

/** The hour, where the window has no clock of its own: the laptop in full screen. */
function Clock() {
  const { clock } = useApp();
  const { format } = useTranslator();
  const now = useStore(minuteOf(clock));
  return (
    <span class={cx(styles.now, tabularNums)} aria-hidden="true">
      {format.time(now)}
    </span>
  );
}

function FilmWordsView(props: FilmTableProps) {
  const { model, view, layout, host } = props;
  const { t, format } = useTranslator();
  const { runs, hasTransport, paused, buffering } = useRuns(model, view);
  const { position, duration } = useStore(model.time);
  const reached = (
    <span class={cx(styles.time, tabularNums)} aria-hidden="true">
      {runs && clockOf(position)}
    </span>
  );
  const seek = (
    <div class={styles.seek}>{runs && <FilmSeek host={host} buffering={buffering} />}</div>
  );
  const ends = <p class={styles.ends}>{runs && <Hours model={model} paused={paused} />}</p>;
  if (isTall(layout)) {
    return (
      <div class={styles.words}>
        <Words model={model} />
        {seek}
        <div class={styles.hours}>
          {reached}
          {ends}
        </div>
        <FocusZone
          id="transport"
          layout="row"
          class={styles.transport}
          order={1}
          defaultChild="toggle"
        >
          {hasTransport && <Transport model={model} view={view} />}
        </FocusZone>
      </div>
    );
  }
  const tv = layout === 'tv';
  const minutes = Math.ceil((duration - position) / 60);
  let left: string | null = null;
  if (runs && duration > 0) {
    left = tv
      ? t('player.table.left', format.duration(minutes * 60_000))
      : `−${clockOf(duration - position)}`;
  }
  return (
    <div class={cx(styles.lines, layout === 'side' && styles.low, tv && styles.tv)}>
      <div class={cx(styles.head, isWide(layout) && styles.wide)}>
        <Words model={model} />
        {ends}
        {layout === 'laptop' && <Clock />}
      </div>
      <div class={styles.bar}>
        {reached}
        {seek}
        <span class={cx(styles.time, styles.left, tabularNums)} aria-hidden="true">
          {left}
        </span>
      </div>
    </div>
  );
}

/** Audio and Subtitles as keys with what is on (05 §4.11.1): the TV's and the laptop's; on touch they are round, at the top. */
function TrackKey(props: {
  readonly model: PlayerModel;
  readonly kind: TrackKind;
  readonly files: FileRows | undefined;
  readonly order: number;
}) {
  const { model, kind, files, order } = props;
  const { t } = useTranslator();
  const app = useApp();
  const sheets = useSheets();
  const text = kind === 'text';
  const rows = text ? files : undefined;
  const { shown, value } = useTrackMenu({ kind, tracks: model.tracks, files: rows });
  useStore(files?.outside ?? NO_FILE);
  if (!shown) return null;
  return (
    <Key
      id={text ? 'subtitles' : 'audio'}
      icon={text ? 'subtitles' : 'audio'}
      label={t(text ? 'tracks.subtitles.now' : 'tracks.audio.now', value.text)}
      word={t(text ? 'tracks.subtitles' : 'tracks.audio')}
      value={value.text}
      order={order}
      sheet={{}}
      onPress={() => sheets.open((part) => part.openTracks(app, model, kind, files))}
    />
  );
}

/** The seasons and the episodes (US-34b): in a sheet, where no second page lists them. */
function EpisodesKey({ model, order }: { readonly model: PlayerModel; readonly order: number }) {
  const { t } = useTranslator();
  const app = useApp();
  const sheets = useSheets();
  return (
    <Key
      id="episodes"
      icon="list"
      label={t('player.table.episodes')}
      word={t('player.table.episodes')}
      class={styles.worded}
      order={order}
      sheet={{}}
      onPress={() => sheets.openEpisodes((part) => part.openEpisodes(app, model))}
    />
  );
}

/** What goes on from here: the next episode, or the films beside this one in its list. */
function Onward(props: {
  readonly model: PlayerModel;
  readonly order: number;
  /** The phone's line, which three keys share. */
  readonly short?: boolean;
  /** Episodes stands after Next episode. */
  readonly listed?: boolean;
  /** Previous film is a key too: not for the remote, which has it in ⋯ More. */
  readonly back: boolean;
}) {
  const { model, order, short = false } = props;
  const { t } = useTranslator();
  const nextEpisode = useStore(model.next);
  const beside = useFilmsBeside(model);
  const { next } = beside;
  const previous = props.back ? beside.previous : null;
  const both = short && previous !== null && next !== null;
  return (
    <>
      {nextEpisode !== null && (
        <Key
          id="next-episode"
          icon="next-episode"
          label={t('player.next')}
          word={t('player.next')}
          ahead
          class={cx(props.listed === true && styles.worded)}
          order={order}
          onPress={() => model.playNext()}
        />
      )}
      {previous !== null && (
        <Key
          id={STEP_IDS.previous}
          icon="previous-film"
          label={t('player.film.previous.to', previous.item.title)}
          word={t(both ? 'player.table.film.previous.short' : 'player.table.film.previous')}
          class={styles.step}
          order={order}
          onPress={() => void model.stepFilm(-1)}
        />
      )}
      {next !== null && (
        <Key
          id={STEP_IDS.next}
          icon="next-episode"
          label={t('player.film.next.to', next.item.title)}
          word={t(both ? 'player.table.film.next.short' : 'player.table.film.next')}
          ahead
          class={styles.step}
          order={order + 1}
          onPress={() => void model.stepFilm(1)}
        />
      )}
    </>
  );
}

export function FilmTable(props: FilmTableProps) {
  const { model, view, layout, fullscreen, files, more, halt } = props;
  const { hasTransport } = useRuns(model, view);
  const wide = isWide(layout);
  const tv = layout === 'tv';
  const tall = isTall(layout);
  const beside = useFilmsBeside(model);
  const nextEpisode = useStore(model.next);
  const listed = useStore(model.season) !== null && layout !== 'fold';
  /** Previous film and Next film, or Next episode and Episodes, leave no room for a third word. */
  const both = model.episode
    ? nextEpisode !== null && listed
    : beside.previous !== null && beside.next !== null;
  const tracks = wide && halt === null && view.s !== 'stopped';
  return (
    <TableFrame
      id="film-row"
      model={model}
      view={view}
      layout={layout}
      on={props.on}
      halt={halt}
      box={props.box}
      pointer={wide && props.keys}
      words={<FilmWordsView {...props} />}
      keysClass={tall ? styles.share : cx(styles.film, layout === 'side' && styles.late)}
      entry={useFirstKey(model, files, wide, listed, props.keys)}
      keys={
        <>
          {!tall && layout !== 'side' && halt === null && props.keys && (
            <span class={styles.buttons}>
              {hasTransport && <Transport model={model} view={view} />}
            </span>
          )}
          {model.episode && <Onward model={model} order={1} listed={listed} back={props.keys} />}
          {model.episode && listed && <EpisodesKey model={model} order={2} />}
          {tracks && <TrackKey model={model} kind="audio" files={files} order={3} />}
          {tracks && <TrackKey model={model} kind="text" files={files} order={4} />}
          {!model.episode && <Onward model={model} order={5} short={tall} back={props.keys} />}
          {wide && more !== null && <MoreKey more={more} order={7} words={tv} />}
          {fullscreen.enabled && (
            <span class={cx(styles.full, both && styles.icon)}>
              <FullKey fullscreen={fullscreen} words={tall && !both} order={8} />
            </span>
          )}
        </>
      }
    >
      {props.children}
    </TableFrame>
  );
}

/** The first key after the transport (J7): Down from the bare picture lands there. */
function useFirstKey(
  model: PlayerModel,
  files: FileRows | undefined,
  wide: boolean,
  listed: boolean,
  keys: boolean,
): string {
  const nextEpisode = useStore(model.next);
  const { previous, next } = useFilmsBeside(model);
  const audio = useTrackMenu({ kind: 'audio', tracks: model.tracks });
  const text = useTrackMenu({ kind: 'text', tracks: model.tracks, files });
  if (nextEpisode !== null) return 'next-episode';
  if (listed) return 'episodes';
  if (wide && audio.shown) return 'audio';
  if (wide && text.shown) return 'subtitles';
  if (next !== null) return STEP_IDS.next;
  if (!keys) return 'more';
  return previous !== null ? STEP_IDS.previous : 'toggle';
}
