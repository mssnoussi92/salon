// The series' page on the TV with its remote (UI-16; US-33, US-34, US-39, US-40; 05 §3.2, §4.9), a chunk of
// its own (./tv-half.ts). The wall says the series, and on a line of its own the episode the remote is on; it
// has two keys, Favourite and More. On the table (660) lie the episodes of one season as a row of cards, and
// under it the seasons in one line, the open one with its dot.
// - J8 (OD-22): the page arrives on the next episode to watch, and OK plays it from where it was left, so
//   v2's main button is gone here. Until the details are there nothing has the focus, unless a key asks for
//   the wall's; then it stays there.
// - Moving through the seasons shows their episodes at once (the data is loaded); OK goes into them.
// - The details fail, or there is no episode: the panel lies in the row's place (05 §4.14.1, §4.15.2).
import type { Episode, ItemSummary } from '@salon/core/domain';
import { useMemo, useRef } from 'preact/hooks';
import { EpisodeCard } from '../../components/cards.tsx';
import { Tab } from '../../components/choice.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState } from '../../components/feedback.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { WallSays } from '../../shell/stage/types.ts';
import { useStage, useWall } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { markerOf } from '../browse/markers.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { FavouriteButton } from '../movie-detail/favourite-button.tsx';
import { useFocusLine } from '../movie-detail/focus-line.ts';
import { shownText } from '../movie-detail/meta.ts';
import { MoreKey } from '../movie-detail/more-sheet.tsx';
import { badgeProps } from '../movie-detail/playability.ts';
import styles from '../movie-detail/tv-page.module.css';
import { knownFacts, lineOf, pictureOf, WallChips } from '../movie-detail/wall-words.tsx';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { codeOf, episodeFacts } from './episodes.ts';
import type { DetailState, SeriesDetailModel } from './series-detail-model.ts';
import {
  detailOf,
  episodeKey,
  Gone,
  LIST,
  listIdOf,
  seasonIdOf,
  useAbout,
  useEpisodeLine,
  useMoreRows,
  usePanelFocus,
  useSeasonFollow,
  useSeasonName,
} from './series-parts.tsx';
import { tabReveal } from './tab-reveal.ts';

/** The cards, in TV px (05 §4.9): 400 × 225, the one before the focused one still in sight. */
const RING = 24;
const EPISODES: ListLayout = {
  kind: 'list',
  scroll: 'transform',
  axis: 'inline',
  tileSize: 400,
  tileCross: 225,
  gap: 44,
  padding: { start: RING, end: 96 + RING, cross: RING },
  anchor: { linesBefore: 1, peek: 0, stillLines: 0 },
};

function episodeTile(model: SeriesDetailModel) {
  return function EpisodeTile({ item, control }: TileProps<Episode>) {
    const { t, format } = useTranslator();
    const badges = useStore(model.badges);
    // A failure learned or forgotten (US-28 AC3) draws the cards on screen again.
    useStore(model.playability);
    const backdrop = detailOf(useStore(model.detail))?.backdrop;
    const key = badges === null ? null : model.badgeKey(item);
    const { watched, progress } = markerOf(key === null ? undefined : badges?.get(key));
    const { title, durationMs } = episodeFacts(item);
    const number = format.number(item.number);
    return (
      <EpisodeCard
        control={control}
        name={lineOf(
          t('show.episode.untitled', number),
          title === undefined ? undefined : isolate(title),
          durationMs === undefined ? undefined : format.duration(durationMs),
        )}
        code={t('show.episode.code', number)}
        seed={`${model.item.get()?.title ?? ''} ${codeOf(item)}`}
        art={item.image ?? backdrop}
        watched={watched}
        progress={progress}
        badge={badgeProps(t, model.playable(item), true)}
        onSelect={() => void model.play(item)}
      />
    );
  };
}

function EpisodePlaceholder() {
  return <Skeleton class={styles.waiting} />;
}

/** The wall's keys (05 §4.9). They stand outside this screen's own focus scope, in the frame's. */
function WallKeys(props: {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly current: Episode | undefined;
  readonly about: ReturnType<typeof useAbout>;
}) {
  const rows = useMoreRows(props);
  return (
    <>
      <FavouriteButton favourite={props.model.favourite} />
      <MoreKey
        sheet="show-more"
        title={props.item?.title ?? ''}
        rows={rows}
        sources={props.model.sources}
      />
    </>
  );
}

function useSeriesWall(props: {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly current: Episode | undefined;
}): WallSays {
  const { model, item, state, current } = props;
  const translator = useTranslator();
  const { t } = translator;
  const account = useAccountName();
  const chips = useStore(model.chips);
  const about = useAbout(model);
  const line = useEpisodeLine(model, current);
  const { year, rating } = knownFacts(item, translator);
  const known = lineOf(year, rating, account === null ? undefined : isolate(account));
  const waits = state.s === 'loading';
  const facts = [known, line ?? (waits ? t('show.loading') : '')].filter((each) => each !== '');
  const detail = detailOf(state);
  return {
    title: item === null ? t('show.loading') : isolate(item.title),
    size: item === null ? 2 : 1,
    ...(facts.length === 0 || item === null ? {} : { facts }),
    ...(chips.length === 0 ? {} : { chips: <WallChips chips={chips} /> }),
    plot: {
      text: shownText(detail?.plot) ?? t('show.about'),
      lines: 2,
      onOpen: about.series,
      waiting: waits,
    },
    keys: <WallKeys model={model} item={item} current={current} about={about} />,
    ...(item === null ? {} : { window: pictureOf(item, detail?.backdrop) }),
  };
}

/**
 * The seasons in one line: the focus on one shows it, OK or Up goes into its episodes. More of them than the
 * line holds move under the focus.
 */
function Seasons({ model }: { readonly model: SeriesDetailModel }) {
  const { t } = useTranslator();
  const nameOf = useSeasonName();
  const { engine, scoped } = useFocusEngine();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  useSeasonFollow(model);
  return (
    <FocusZone
      id="seasons"
      layout="row"
      order={1}
      rememberLast={false}
      {...(season === null ? {} : { defaultChild: seasonIdOf(season) })}
      reveal={tabReveal}
      class={styles.seasons}
    >
      <div
        class={cx(styles.tabs, UTILITY_CLASSES.strip)}
        role="tablist"
        aria-label={t('show.seasons')}
      >
        {seasons.map(({ number }, index) => (
          <Tab
            key={number}
            id={seasonIdOf(number)}
            kind="tab"
            label={nameOf(number)}
            selected={number === season}
            onSelect={() => {
              model.selectSeason(number);
              engine.focus(scoped(listIdOf(number)));
            }}
            focus={{ order: index }}
          />
        ))}
      </div>
    </FocusZone>
  );
}

function Lists({ model, waits }: { readonly model: SeriesDetailModel; readonly waits: boolean }) {
  const { t, format } = useTranslator();
  const nameOf = useSeasonName();
  const season = useStore(model.season);
  const episodes = useStore(model.episodes);
  const notice = useStore(model.subtitleNotice);
  const Tile = useMemo(() => episodeTile(model), [model]);
  const id = listIdOf(season);
  return (
    <FocusZone id="lists" layout="column" defaultChild={id} rememberLast={false}>
      <div class={styles.cards}>
        <VirtualList<Episode>
          key={id}
          id={id}
          order={0}
          items={episodes}
          loading={waits}
          itemKey={episodeKey}
          Tile={Tile}
          Placeholder={EpisodePlaceholder}
          label={
            season === null
              ? t('show.loading')
              : `${nameOf(season)}, ${t('show.episodes.count', episodes.length)}`
          }
          layout={EPISODES}
          entryIndex={() => model.entryIndex()}
          pillText={(position, total) =>
            t('show.position', format.number(position), format.number(total))
          }
        />
      </div>
      <div class={styles.foot}>
        {!waits && <Seasons model={model} />}
        {notice && (
          <div class={styles.aside}>
            <SubtitleNotice />
          </div>
        )}
      </div>
    </FocusZone>
  );
}

/** The episode the wall speaks of: the one the remote is on, or was on when it went to the wall. */
function useCurrent(model: SeriesDetailModel): Episode | undefined {
  const line = useFocusLine(LIST);
  const episodes = useStore(model.episodes);
  useStore(model.main);
  const last = useRef<Episode | undefined>(undefined);
  const on = line === null ? undefined : episodes[line];
  if (on !== undefined) {
    last.current = on;
    model.remember(on);
  }
  if (on !== undefined) return on;
  return last.current !== undefined && episodes.includes(last.current)
    ? last.current
    : episodes[model.entryIndex()];
}

function Series({ model }: { readonly model: SeriesDetailModel }) {
  const { t } = useTranslator();
  const item = useStore(model.item);
  const state = useStore(model.detail);
  const seasons = useStore(model.seasons);
  const current = useCurrent(model);
  const empty = state.s === 'ready' && seasons.length === 0;
  useStage({ tableTop: 660, light: 'series' });
  useWall(useSeriesWall({ model, item, state, current }));
  usePanelFocus(state.s === 'failed' || empty);
  if (state.s === 'failed') {
    return (
      <FocusZone id="extra" layout="column" class={styles.extra}>
        <AppErrorPanel
          id="panel"
          error={state.error}
          title={t('show.failed')}
          on={{ retry: () => model.retry(), back: () => model.back() }}
        />
      </FocusZone>
    );
  }
  if (empty) {
    return (
      <FocusZone id="extra" layout="column" class={styles.extra}>
        <EmptyState
          text={t('show.empty')}
          action={{ id: 'empty-back', label: t('show.back'), onPress: () => model.back() }}
        />
      </FocusZone>
    );
  }
  return (
    <div class={styles.series}>
      <Lists model={model} waits={state.s === 'loading'} />
    </div>
  );
}

/** S13 on the TV. */
export function TvSeries({ model }: { readonly model: SeriesDetailModel }) {
  const item = useStore(model.item);
  const state = useStore(model.detail);
  if (item === null && state.s !== 'loading')
    return <Gone model={model} state={state} class={styles.gone} />;
  return <Series model={model} />;
}
