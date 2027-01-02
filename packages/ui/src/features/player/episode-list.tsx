// The seasons and the episodes of what plays (US-34b; 05 §4.11.1, §4.11.4): in the sheet that the key
// Episodes opens (./episodes-sheet.tsx), and on the Fold's second page (./film-page.tsx). The seasons are one
// line over the rows, where there are two or more; the focus or a tap on one shows its episodes at once, and
// Left and Right on a row open the one before and the one after, the focus staying in the rows. A row has the
// number and the title, then the length, with the thread of one begun or the check of one watched. The one
// that plays says so, and the list opens on it. The rows are UI-04's: several hundred of them are a window of
// a few in the page.
import type { Episode } from '@salon/core/domain';
import { writable, type InputEvent, type UiMode } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { WatchedBadge } from '../../components/badges.tsx';
import { Tab } from '../../components/choice.tsx';
import choice from '../../components/choice.module.css';
import { cx } from '../../components/control.ts';
import side from '../../components/side-sheet.module.css';
import { Thread } from '../../components/thread.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { markerOf } from '../browse/markers.ts';
import { episodeFacts } from '../series-detail/episodes.ts';
import { tabReveal } from '../series-detail/tab-reveal.ts';
import styles from './episode-list.module.css';
import type { PlayerModel } from './player-model.ts';
import type { SeasonNow } from './season-now.ts';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const NO_BADGES = writable(null);

const rows = (
  scroll: ListLayout['scroll'],
  tileSize: number,
  gap: number,
  room: number,
  end = room,
): ListLayout => ({
  kind: 'list',
  scroll,
  axis: 'block',
  tileSize,
  gap,
  padding: { start: room, end, cross: room },
  anchor: LIST_ANCHOR,
});
/** A sheet's option with a second line (05 §2.16): 112 on the TV, where the last one ends in the safe area. */
const ROWS: Readonly<Record<UiMode, ListLayout>> = {
  tv: rows('transform', 112, 12, 16, 54),
  touch: rows('native', 64, 4, 0),
  desktop: rows('native', 60, 4, 8),
};

const episodeKey = (episode: Episode): string => episode.id;

/** The line of seasons on touch: its keys of 48 and the space under them. */
const SEASONS = 56;

/** How high all of it is, in rem, by the longest season: another season doesn't move the sheet. */
export function listRem({ seasons }: SeasonNow, mode: UiMode): number {
  const { tileSize, gap } = ROWS[mode];
  const count = Math.max(0, ...seasons.map((season) => season.count));
  return ((seasons.length > 1 ? SEASONS : 0) + count * (tileSize + gap)) / 16;
}

function episodeTile(model: PlayerModel, onChoose: (episode: Episode) => void) {
  return function EpisodeTile({ item: episode, control }: TileProps<Episode>) {
    const { t, format } = useTranslator();
    const season = useStore(model.season);
    const badges = useStore(season?.badges ?? NO_BADGES);
    const { watched, progress } = markerOf(
      season === null ? undefined : badges?.get(season.keyOf(episode)),
    );
    const { title, durationMs } = episodeFacts(episode);
    const number = format.number(episode.number);
    const { s: now } = useStore(model.view);
    /** The one on screen: it plays, or it failed or was stopped. */
    const chosen = episode.id === season?.playing;
    const playing = chosen && now !== 'failed' && now !== 'stopped';
    const facts = [
      playing ? t('player.sources.playing') : '',
      durationMs === undefined ? '' : format.duration(durationMs),
    ]
      .filter((each) => each !== '')
      .join(' · ');
    return (
      <button
        {...control}
        type="button"
        class={cx(choice.option, side.row, styles.row, chosen && choice.chosen, ...CONTROL)}
        aria-current={chosen ? 'true' : undefined}
        onClick={() => onChoose(episode)}
      >
        <span class={cx(side.words, styles.words)}>
          <span class={UTILITY_CLASSES.truncate}>
            {title === undefined ? (
              t('show.episode.untitled', number)
            ) : (
              <>
                {number}. <bdi dir="auto">{title}</bdi>
              </>
            )}
          </span>
          <span class={cx(side.line, styles.line)}>
            {facts !== '' && <span>{facts}</span>}
            {progress !== undefined && (
              <>
                <span class={UTILITY_CLASSES.visuallyHidden}>{t('components.inprogress')}</span>
                <Thread at={progress} size="small" class={styles.thread} />
              </>
            )}
          </span>
        </span>
        {(playing || watched) && (
          <span class={side.end}>{playing ? <Icon name="play" /> : <WatchedBadge />}</span>
        )}
      </button>
    );
  };
}

export interface EpisodeListProps {
  readonly model: PlayerModel;
  readonly season: SeasonNow;
  /** The focus IDs: the seasons are `<id>.seasons`, the rows `listIdOf(id, season)`. */
  readonly id: string;
  readonly onChoose: (episode: Episode) => void;
}

/** The rows of `number`, one list a season. */
export const listIdOf = (id: string, number: number): string => `${id}.list-${String(number)}`;

export function EpisodeList({ model, season, id, onChoose }: EpisodeListProps) {
  const { t, format, dir } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const mode = useUiMode();
  const { seasons } = season;
  const [shown, setShown] = useState(season.number);
  // Another episode plays now: its season is shown.
  useLayoutEffect(() => setShown(season.number), [season.number]);
  const open = season.episodes.has(shown) ? shown : season.number;
  const episodes = season.episodes.get(open) ?? [];
  const Tile = useMemo(() => episodeTile(model, onChoose), [model, onChoose]);
  const tabOf = (number: number): string => `${id}.season-${String(number)}`;
  const nameOf = (number: number): string =>
    number === 0 ? t('player.table.specials') : t('player.table.season', format.number(number));

  // Moving through the seasons by the keys shows their episodes at once, as on the series' page (05 §4.9).
  useLayoutEffect(
    () =>
      engine.focused.subscribe((at) => {
        const on = seasons.find(({ number }) => at?.id === scoped(tabOf(number)));
        if (on !== undefined) setShown(on.number);
      }),
    [engine, scoped, seasons],
  );
  // The open one stands in view in its line.
  useLayoutEffect(() => tabReveal({ id: scoped(tabOf(open)) }), [scoped, open]);

  /** Left and Right on a row: the season before or after, its rows with the focus. */
  const turn = (event: InputEvent): ActionResult => {
    const { action, phase } = event;
    if ((action !== 'left' && action !== 'right') || seasons.length < 2) return undefined;
    const step = (action === 'right') === (dir === 'ltr') ? 1 : -1;
    const to = seasons[seasons.findIndex(({ number }) => number === open) + step];
    if (phase !== 'down' || to === undefined) return true;
    setShown(to.number);
    engine.focus(scoped(listIdOf(id, to.number)));
    return true;
  };

  return (
    <>
      {seasons.length > 1 && (
        <FocusZone
          id={`${id}.seasons`}
          layout="row"
          order={0}
          rememberLast={false}
          defaultChild={tabOf(open)}
          reveal={tabReveal}
        >
          <div
            class={cx(styles.seasons, UTILITY_CLASSES.strip)}
            role="tablist"
            aria-label={t('show.seasons')}
          >
            {seasons.map(({ number }, index) => (
              <Tab
                key={number}
                id={tabOf(number)}
                kind="tab"
                label={nameOf(number)}
                selected={number === open}
                onSelect={() => {
                  setShown(number);
                  if (mode === 'tv') engine.focus(scoped(listIdOf(id, number)));
                }}
                focus={{ order: index }}
              />
            ))}
          </div>
        </FocusZone>
      )}
      <div class={styles.list}>
        <VirtualList<Episode>
          key={open}
          id={listIdOf(id, open)}
          order={1}
          items={episodes}
          itemKey={episodeKey}
          Tile={Tile}
          layout={ROWS[mode]}
          label={`${nameOf(open)}, ${t('show.episodes.count', episodes.length)}`}
          entryIndex={() =>
            Math.max(
              0,
              episodes.findIndex(({ id: one }) => one === season.playing),
            )
          }
          onAction={turn}
          pillText={(position, total) =>
            t('show.position', format.number(position), format.number(total))
          }
        />
      </div>
    </>
  );
}
