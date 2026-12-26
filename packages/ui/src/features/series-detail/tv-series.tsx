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
import { derived } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { EpisodeCard } from '../../components/cards.tsx';
import { Tab } from '../../components/choice.tsx';
import { minuteOf } from '../../components/ends-at.tsx';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import type { SideSheetRow } from '../../components/side-sheet.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { WallSays, YieldingLine } from '../../shell/stage/types.ts';
import { useStage, useWall } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { markerOf, progressFacts } from '../browse/markers.ts';
import { takenOff } from '../browse/raw-name.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { openAbout, type AboutFacts } from '../movie-detail/about.tsx';
import { FavouriteButton } from '../movie-detail/favourite-button.tsx';
import { useFocusLine } from '../movie-detail/focus-line.ts';
import { rawNameOf, shownText, tagsOf } from '../movie-detail/meta.ts';
import { badgeProps } from '../movie-detail/playability.ts';
import { MoreKey } from '../movie-detail/tv-more.tsx';
import {
  knownFacts,
  lineOf,
  pictureOf,
  WallChips,
  yieldingLine,
} from '../movie-detail/wall-words.tsx';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { codeOf, episodeFacts } from './episodes.ts';
import type { DetailState, SeriesDetailModel } from './series-detail-model.ts';
import styles from './tv-series.module.css';

const detailOf = (state: DetailState) => (state.s === 'ready' ? state.detail : null);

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

const LIST = 'episodes-';
/** One list a season, each with its own place (UI-04 §5). */
const listIdOf = (season: number | null): string => `${LIST}${String(season ?? 'none')}`;
const seasonIdOf = (season: number): string => `season-${String(season)}`;
const episodeKey = (episode: Episode): string => episode.id;

/** What is left of an episode in ms: of a started one from its place, else all of it; undefined: unknown. */
function leftOf(model: SeriesDetailModel, episode: Episode): number | undefined {
  const record = model.progressOf(episode);
  const key = model.badgeKey(episode);
  const started = key !== null && model.badges.get()?.get(key).progress === 'inProgress';
  const left = started && record !== undefined ? progressFacts(record).leftMs : undefined;
  return left ?? episodeFacts(episode).durationMs;
}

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

/** The two sheets of More: the series', and the episode's the remote is on. */
function useAbout(model: SeriesDetailModel) {
  const { t, format } = useTranslator();
  const { overlays } = useApp();
  const account = useAccountName();
  return {
    series: () =>
      openAbout(
        overlays,
        derived(
          [model.item, model.detail, model.chips],
          ([item, state, languages]): AboutFacts => ({
            title: item?.title ?? '',
            plot: shownText(detailOf(state)?.plot),
            languages,
            tags: tagsOf(item === null ? [] : takenOff(item).tags, null),
            rawName: rawNameOf(item),
            account,
          }),
        ),
      ),
    episode: (episode: Episode) => {
      const { title, plot } = episodeFacts(episode);
      const name = t('show.episode.untitled', format.number(episode.number));
      openAbout(
        overlays,
        derived([model.item], (): AboutFacts => ({
          title: lineOf(name, title === undefined ? undefined : isolate(title)),
          plot,
        })),
      );
    },
  };
}

/** The wall's keys (05 §4.9). They stand outside this screen's own focus scope, in the frame's. */
function WallKeys(props: {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly current: Episode | undefined;
  readonly about: ReturnType<typeof useAbout>;
}) {
  const { t } = useTranslator();
  const { model, current, about } = props;
  const started = useStore(model.started);
  const key = current === undefined ? null : model.badgeKey(current);
  const rows: SideSheetRow[] = [];
  if (current !== undefined && episodeFacts(current).plot !== undefined) {
    rows.push({
      id: 'episode',
      label: t('show.about.episode'),
      icon: 'info',
      onPress: () => about.episode(current),
    });
  }
  rows.push({ id: 'about', label: t('show.about'), icon: 'series', onPress: about.series });
  if (current !== undefined && key !== null && started.includes(key)) {
    rows.push({
      id: 'startover',
      label: t('movie.fromstart'),
      icon: 'refresh',
      onPress: () => void model.startOver(current),
    });
  }
  if (started.length > 0) {
    rows.push({
      id: 'remove',
      label: t('movie.continue.remove'),
      icon: 'close',
      onPress: () => void model.removeFromContinue(),
    });
  }
  return (
    <>
      <FavouriteButton favourite={model.favourite} />
      <MoreKey sheet="show-more" title={props.item?.title ?? ''} rows={rows} />
    </>
  );
}

/** "Episode 4, The Fourth Episode, ends at 21:32" (05 §4.9); no hour for an unknown length. */
function useEpisodeLine(
  model: SeriesDetailModel,
  current: Episode | undefined,
): string | YieldingLine | undefined {
  const { t, format } = useTranslator();
  const now = useStore(minuteOf(useApp().clock));
  useStore(model.badges);
  if (current === undefined) return undefined;
  const { title } = episodeFacts(current);
  const left = leftOf(model, current);
  // The name shortens, never the hour.
  return yieldingLine(
    [t('show.episode.untitled', format.number(current.number))],
    title === undefined ? undefined : isolate(title),
    [left === undefined ? undefined : t('home.ends', format.time(now + left))],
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

/** "Season 2", "Specials". */
function useSeasonName(): (number: number) => string {
  const { t, format } = useTranslator();
  return (number) => (number === 0 ? t('show.specials') : t('show.season', format.number(number)));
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
  useLayoutEffect(
    () =>
      engine.focused.subscribe((at) => {
        const on = model.seasons.get().find(({ number }) => at?.id === scoped(seasonIdOf(number)));
        if (on !== undefined) model.selectSeason(on.number);
      }),
    [engine, scoped, model],
  );
  const reveal = (at: FocusTarget): void => {
    const tab = document.querySelector(`[data-focus-id="${at.id}"]`);
    const line = tab?.parentElement;
    if (tab == null || line == null) return;
    const [to, box] = [tab.getBoundingClientRect(), line.getBoundingClientRect()];
    // The ring keeps its room.
    const room = to.height / 2;
    if (to.left - room < box.left) line.scrollLeft += to.left - room - box.left;
    else if (to.right + room > box.right) line.scrollLeft += to.right + room - box.right;
  };
  return (
    <FocusZone
      id="seasons"
      layout="row"
      order={1}
      rememberLast={false}
      {...(season === null ? {} : { defaultChild: seasonIdOf(season) })}
      reveal={reveal}
      class={styles.seasons}
    >
      <div class={styles.tabs} role="tablist" aria-label={t('show.seasons')}>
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
      <div class={styles.rail}>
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
          <div class={styles.notice}>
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

/**
 * The focus goes to a panel that takes the row's place, unless a key took it to the wall; and back to the row
 * when Try again takes the panel away, where it waits for the episodes.
 */
function usePanelFocus(shown: boolean): void {
  const { engine, scope, scoped } = useFocusEngine();
  const was = useRef(false);
  useLayoutEffect(() => {
    if (!shown) {
      if (was.current) engine.focus(scoped('lists'));
      was.current = false;
      return;
    }
    was.current = true;
    const at = engine.focused.get();
    if (at === null || !at.id.startsWith(`${scope}/wall/`)) engine.focus(scoped('extra'));
  }, [engine, scope, scoped, shown]);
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
      <FocusZone id="extra" layout="column" class={styles.panel}>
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
      <FocusZone id="extra" layout="column" class={styles.panel}>
        <EmptyState
          text={t('show.empty')}
          action={{ id: 'empty-back', label: t('show.back'), onPress: () => model.back() }}
        />
      </FocusZone>
    );
  }
  return (
    <div class={styles.page}>
      <Lists model={model} waits={state.s === 'loading'} />
    </div>
  );
}

/** Nothing to show (05 §4.14): the page didn't load, or the provider has no such series. */
function Gone(props: {
  readonly model: SeriesDetailModel;
  readonly state: Exclude<DetailState, { s: 'loading' }>;
}) {
  const { t } = useTranslator();
  const { model, state } = props;
  useStage({ tableTop: 134, light: 'series' });
  usePanelFocus(true);
  return (
    <FocusZone id="extra" layout="column" class={styles.gone}>
      {state.s === 'failed' ? (
        <AppErrorPanel
          id="panel"
          error={state.error}
          title={t('show.failed.page')}
          on={{ retry: () => model.retry(), back: () => model.back() }}
        />
      ) : (
        <ErrorPanel
          id="panel"
          icon="info"
          title={t('show.removed')}
          sentence={t('show.removed.sentence')}
          actions={[{ id: 'removed-back', label: t('show.back'), onPress: () => model.back() }]}
        />
      )}
    </FocusZone>
  );
}

/** S13 on the TV. */
export function TvSeries({ model }: { readonly model: SeriesDetailModel }) {
  const item = useStore(model.item);
  const state = useStore(model.detail);
  if (item === null && state.s !== 'loading') return <Gone model={model} state={state} />;
  return <Series model={model} />;
}
