// Series detail (S13; US-33; 05 §3.1–§3.5, §4.9, §4.14, §4.15, §5.4, §5.8). One page, two layout
// families (05 P1), the header over the season and episode lists:
// - Wide (TV, desktop, a tablet 900 px wide or more, 05 §3.5): ‹ Back; the poster beside the title,
//   the meta line, the main button and two lines of plot; the backdrop behind the page once
//   `get_series_info` returns one and its image has loaded (US-27's parts); then the season list
//   beside the episode list. TV keeps the page on its 1080 canvas: the lists fill what the header
//   leaves, and while they hold the focus the page slides up so they fill the screen, the header
//   shrunk to one line ("Series Title · Season 2"). Desktop scrolls the page as a whole, the season
//   list staying in view beside the episodes.
// - Compact (the phone, a narrow window): ‹ Back, the backdrop (or the poster, centred), the words,
//   a full-width main button, then **Season 2 ▾** (the season sheet) over the episode list.
// The lists are UI-04's VirtualList: on TV always in a box that fills the screen (≤ 1,500
// elements, US-33 AC4 for any length); off TV a season of up to FLOW_MAX episodes shows them all
// in the page's flow (the page scrolls), a longer one scrolls in its own box. Episode rows are the
// kit's, with CORE-11b's watched tick and progress bar (AC2). Panels and loading lines are 05
// §4.14's and §4.15's, in the lists' place: the header stays usable.
// ☆ Favourite (US-39) follows the main button: Right · OK from it (05 §5.9). When the main button
// resumes an episode, ↺ Start over follows (US-40 AC2), and ⋯ More's "Remove from Continue
// watching" shows while an episode is started (US-40 AC4); US-45 adds ⋯ More's other entries. The
// meta line ends with every language chip (US-29a, 05 §4.9 frame: "4 seasons   [ Sub ]") and the
// other tags the clean title took off (US-29 AC3: `MULTI`, `4K`), and the provider's raw name is under
// the plot (US-29b), as on the film page. A subtitled series whose next episode's container this
// device can't show subtitles for says so under the actions (US-44 AC9). Each episode row carries
// its playability badge (US-28: "MKV · May not play on this device"; on the phone the icon and
// "MKV"), and OK still plays it (AC4).
// Focus (05 §5.4): header actions · seasons · episodes; the main button first; Down → the next
// episode; Left from the episodes → the seasons on the selected one; Up from the first → header.
import type { Episode, ItemSummary, LanguageChip } from '@salon/core/domain';
import type { InputEvent, UiMode } from '@salon/core/ports';
import type { ActionResult, FocusSource, FocusTarget } from '@salon/focus';
import type { VNode } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LanguageChips, TagChip } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { Select } from '../../components/choice.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { CategoryRow, EpisodeRow, RowSkeleton } from '../../components/rows.tsx';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { accountScreen, useAccountName } from '../../shell/account-page.tsx';
import { TABLET_QUERY, useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import { CATEGORY_LIST } from '../../virtual/layouts.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { markerOf, progressFacts } from '../browse/markers.ts';
import { takenOff } from '../browse/raw-name.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { shownRating, shownText } from '../movie-detail/meta.ts';
import { FavouriteButton } from '../movie-detail/favourite-button.tsx';
import { MoreButton } from '../movie-detail/more-menu.tsx';
import {
  Backdrop,
  Hero,
  Poster,
  RawName,
  useWideFits,
} from '../movie-detail/movie-detail-screen.tsx';
import { badgeProps } from '../movie-detail/playability.ts';
import { clockOf } from '../player/time.ts';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { codeOf, episodeFacts, type MainAction, type Season } from './episodes.ts';
import {
  createSeriesDetailModel,
  type DetailState,
  type SeriesDetailModel,
} from './series-detail-model.ts';
import styles from './series-detail.module.css';
import { tvSeries } from './tv-half.ts';
import type { Handoff, SeriesDetailDeps } from './types.ts';

const { visuallyHidden } = UTILITY_CLASSES;

/**
 * Episode rows (05 §3.3): 152 tall on TV (still 224 × 126), 112 on the tablet and the desktop (the
 * kit's still, 16:9 at 3.5 control heights, needs it), 96 on the phone (`PHONE_EPISODES`). A gap
 * between rows, the ring room of UI-04's layouts.
 */
const EPISODE_LIST: Readonly<Record<UiMode, ListLayout>> = {
  tv: {
    kind: 'list',
    scroll: 'transform',
    axis: 'block',
    tileSize: 152,
    gap: 16,
    padding: { start: 16, end: 16, cross: 16 },
    anchor: LIST_ANCHOR,
  },
  touch: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 112,
    gap: 8,
    padding: { start: 0, end: 0, cross: 0 },
    anchor: LIST_ANCHOR,
  },
  desktop: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 112,
    gap: 8,
    padding: { start: 8, end: 8, cross: 8 },
    anchor: LIST_ANCHOR,
  },
};

/**
 * The phone's rows (05 §3.3): 96 tall, the still 128 × 72. The kit draws them so under the same
 * media query (rows.module.css): the title on up to two lines, then "46 min · plot…" on one.
 */
const PHONE_EPISODES: ListLayout = { ...EPISODE_LIST.touch, tileSize: 96 };

/**
 * The episode rows for this mode: on touch, the phone's or the tablet's (the tokens' tablet, 05
 * §3.1; rows.module.css has its negation), following a resize or a fold.
 */
function useEpisodeLayout(mode: UiMode): ListLayout {
  const tablet = useMediaQuery(mode === 'touch' ? TABLET_QUERY : null, true);
  return mode === 'touch' && !tablet ? PHONE_EPISODES : EPISODE_LIST[mode];
}

/**
 * Off TV, a season of up to this many episodes shows them all in the page's flow; a longer one
 * scrolls in its own box, a window of rows at a time (AC4 asks it from 200; earlier, so a long
 * season's stills don't all load).
 */
const FLOW_MAX = 40;

/** Rows shown while the episodes load, off TV. */
const LOADING_ROWS = 3;

const SEASON_SHEET = 'show-seasons';

const seasonKey = (season: Season): string => String(season.number);
const episodeKey = (episode: Episode): string => episode.id;
/** The episode list's focus ID: one list per season, each with its own place (UI-04 §5). */
const episodesIdOf = (season: number | null): string => `episodes-${String(season ?? 'none')}`;

/** A list's block size in rem when it holds `count` rows (design px: 16 = 1 rem in every mode). */
function listRem(count: number, layout: ListLayout): number {
  const rows = count * layout.tileSize + Math.max(0, count - 1) * layout.gap;
  return (layout.padding.start + rows + layout.padding.end) / 16;
}

/** "Season 2", "Specials". */
function useSeasonName(): (number: number) => string {
  const { t, format } = useTranslator();
  return (number) => (number === 0 ? t('show.specials') : t('show.season', format.number(number)));
}

/** The selected season's place in the list, for its entry (05 §5.4: "seasons (selected)"). */
function selectedSeasonIndex(model: SeriesDetailModel): number {
  const number = model.season.get();
  return Math.max(
    0,
    model.seasons.get().findIndex((season) => season.number === number),
  );
}

const detailOf = (state: DetailState) => (state.s === 'ready' ? state.detail : null);

function SeasonPlaceholder() {
  return <RowSkeleton />;
}

function EpisodePlaceholder() {
  return <RowSkeleton art="still" />;
}

/**
 * A season of the list, or of the phone's sheet (`then`: the sheet closes). The selected season is
 * the tile's own, not read from the store: a new season makes a new Tile, which the list renders
 * in its own pass, so it paints the focus ring again on the row under the focus (a row that turns
 * selected writes its `class` again, which drops the ring's class; UI-04 repaints after its render).
 */
function seasonTile(model: SeriesDetailModel, selected: number | null, then?: () => void) {
  return function SeasonTile({ item, control }: TileProps<Season>) {
    const nameOf = useSeasonName();
    return (
      <CategoryRow
        control={control}
        name={nameOf(item.number)}
        selected={selected === item.number}
        onSelect={() => {
          model.selectSeason(item.number);
          then?.();
        }}
      />
    );
  };
}

/**
 * A started episode's words (US-31 AC2; 05 §4.9): "12:30 of 44:00", or "In progress" when no
 * duration is known. Its record is read for the rows on screen only; the badge decides the state.
 */
function useProgressText(model: SeriesDetailModel, item: Episode, started: boolean) {
  const { t } = useTranslator();
  if (!started) return undefined;
  const record = model.progressOf(item);
  const facts = record === undefined ? undefined : progressFacts(record);
  if (facts?.durationSec === undefined) return t('components.inprogress');
  return t('show.episode.progress', clockOf(facts.atSec), clockOf(facts.durationSec));
}

/**
 * An episode (AC2): "4 · Title", its duration, two lines of plot, the still, and the library's
 * marker (US-31): "✓ Watched", or the bar and "12:30 of 44:00". After the duration, its
 * playability badge (US-28), `brief` on the phone's rows (the icon and "MKV").
 */
function episodeTile(model: SeriesDetailModel, brief: boolean) {
  return function EpisodeTile({ item, control }: TileProps<Episode>) {
    const { t, format } = useTranslator();
    const badges = useStore(model.badges);
    // A failure learned or forgotten (US-28 AC3) draws the rows on screen again.
    useStore(model.playability);
    const key = badges === null ? null : model.badgeKey(item);
    const badge = key === null ? undefined : badges?.get(key);
    const facts = episodeFacts(item);
    const number = format.number(item.number);
    const marker = markerOf(badge);
    const text = useProgressText(model, item, badge?.progress === 'inProgress');
    const playability = badgeProps(t, model.playable(item), brief);
    return (
      <EpisodeRow
        control={control}
        title={t('show.episode.title', number, facts.title ?? t('show.episode.untitled', number))}
        {...(facts.durationMs === undefined ? {} : { duration: format.duration(facts.durationMs) })}
        {...(facts.plot === undefined ? {} : { plot: facts.plot })}
        {...(item.image === undefined ? {} : { still: item.image })}
        {...marker}
        {...(text === undefined ? {} : { progressText: text })}
        {...(playability === null ? {} : { badge: playability })}
        onSelect={() => void model.play(item)}
      />
    );
  };
}

/**
 * The focus rules that read the engine (05 §4.9, §5.4): moving through the season list shows its
 * episodes at once (the data is already loaded); the episode list remembers its place per season;
 * `lists` says whether the lists hold the focus (the TV header shrinks then).
 */
function useFocusFollow(model: SeriesDetailModel, lists: (inside: boolean) => void): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(
    () =>
      engine.focused.subscribe((target) => {
        const id = target?.id;
        const index = target?.index;
        const inSeasons = id === scoped('seasons');
        const inEpisodes = id?.startsWith(scoped('episodes-')) === true;
        lists(inSeasons || inEpisodes);
        if (index === undefined) return;
        if (inSeasons) {
          const season = model.seasons.get()[index];
          if (season !== undefined) model.selectSeason(season.number);
        } else if (inEpisodes) {
          const episode = model.episodes.get()[index];
          if (episode !== undefined) model.remember(episode);
        }
      }),
    [engine, scoped, model, lists],
  );
}

/**
 * Off TV the page scrolls as a whole: a key move (or Back's restore) brings the focused control
 * into view; a pointer or a finger already shows what it touches (05 §5.6, §5.8). TV's canvas
 * doesn't scroll: its lists do, by themselves (UI-04).
 */
function usePageReveal(
  mode: UiMode,
  root: { readonly current: HTMLElement | null },
): (at: FocusTarget, source: FocusSource) => void {
  return useMemo(
    () => (at: FocusTarget, source: FocusSource) => {
      const page = root.current;
      if (mode === 'tv' || source === 'pointer' || page === null) return;
      const node = page.querySelector(`[data-focus-id="${at.id}"]`);
      if (node === null) return;
      const target =
        at.index === undefined
          ? node
          : (node.querySelector(`[data-focus-index="${String(at.index)}"]`) ?? node);
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' });
    },
    [mode, root],
  );
}

/**
 * TV: how far the page slides up when the lists hold the focus (05 §4.9): the lists' top, less the
 * one-line header's room (the stylesheet's `--compact-room`). Measured when the header's size
 * changes (the details arrive, the mode, the text size), never on a key press.
 */
function useFold(
  enabled: boolean,
  refs: {
    readonly slider: { readonly current: HTMLElement | null };
    readonly head: { readonly current: HTMLElement | null };
    readonly lists: { readonly current: HTMLElement | null };
  },
  layout: string,
): void {
  useLayoutEffect(() => {
    const slider = refs.slider.current;
    const head = refs.head.current;
    const lists = refs.lists.current;
    if (!enabled || slider === null || head === null || lists === null) return undefined;
    const measure = (): void => {
      slider.style.setProperty('--fold', `${String(lists.offsetTop)}px`);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    return () => observer.disconnect();
  }, [enabled, refs, layout]);
}

/** Where the focus goes when a panel replaces the lists or the page: there, unless a key moved it on. */
function usePanelFocus(shown: boolean): void {
  const { engine, scope, scoped } = useFocusEngine();
  useLayoutEffect(() => {
    if (!shown) return;
    const at = engine.focused.get();
    if (at === null || at.id.startsWith(`${scope}/`)) engine.focus(scoped('extra'));
  }, [engine, scope, scoped, shown]);
}

/**
 * ‹ Back at the top start, in every mode (05 §4.9 wireframes; §5.4: Up from the header); on the
 * phone layout ⋯ More at its end (`end`), as 05's phone wireframe draws it.
 */
function TopLine(props: { readonly model: SeriesDetailModel; readonly end?: VNode | false }) {
  const { t } = useTranslator();
  return (
    <FocusZone id="top" layout="row" order={0} defaultChild="back" class={styles.top}>
      <Button
        id="back"
        label={t('show.back')}
        icon="back"
        variant="ghost"
        onPress={() => props.model.back()}
      />
      {props.end}
    </FocusZone>
  );
}

/**
 * ⋯ More while an episode is started (05 §4.9): Remove from Continue watching takes every started
 * episode out of the row (US-40 AC4). Last in the action row; on the phone layout at the end of
 * ‹ Back's line (`ghost`), where 05 puts it.
 */
function SeriesMore(props: {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly ghost: boolean;
}) {
  const { model } = props;
  const started = useStore(model.started);
  if (started.length === 0) return null;
  return (
    <MoreButton
      menu="show-more"
      title={props.item?.title ?? ''}
      first="main"
      remove={() => model.removeFromContinue()}
      ghost={props.ghost}
    />
  );
}

/** The title, or its skeleton while nothing is known. */
function Title({ item }: { readonly item: ItemSummary | null }) {
  if (item === null) {
    return (
      <div class={styles.titleSkeleton}>
        <Skeleton shape="text" short class={styles.titleBar} />
      </div>
    );
  }
  return (
    <h1 class={styles.title} dir="auto">
      {item.title}
    </h1>
  );
}

/**
 * "2016 · ★ 8.1 · 4 seasons   [ Sub ]   4K" (05 §4.9): only the parts that are known, then after a
 * wider gap every language chip (US-29a, 05 §4.18), and after another the tags the clean title took
 * off, in tertiary words (US-29 AC3). On the meta line, as 05 §4.9's frame draws it, so the TV header
 * keeps the poster's height and the lists their room.
 */
function MetaLine({
  item,
  seasons,
  chips,
}: {
  readonly item: ItemSummary | null;
  readonly seasons: number;
  readonly chips: readonly LanguageChip[];
}) {
  const { t, format } = useTranslator();
  const parts: (readonly [string, VNode])[] = [];
  const year = item?.year;
  if (year !== undefined && Number.isInteger(year) && year > 0) {
    parts.push(['year', <span>{String(year)}</span>]);
  }
  const rating = shownRating(item?.rating);
  if (rating !== undefined) {
    const value = format.number(rating);
    parts.push([
      'rating',
      <span>
        <span aria-hidden="true">{t('show.rating', value)}</span>
        <span class={visuallyHidden}>{t('show.rating.name', value)}</span>
      </span>,
    ]);
  }
  if (seasons > 0) parts.push(['seasons', <span>{t('show.seasons.count', seasons)}</span>]);
  // 05 §4.9 (US-69): with two or more saved accounts, the account the page reads.
  const account = useAccountName();
  if (account !== null) parts.push(['account', <bdi dir="auto">{account}</bdi>]);
  const tags = item === null ? [] : takenOff(item).tags;
  const marked = chips.length > 0 || tags.length > 0;
  if (parts.length === 0 && !marked) return null;
  return (
    <p class={styles.meta}>
      {parts.map(([key, part], i) => (
        <span
          key={key}
          class={cx(styles.metaPart, marked && i === parts.length - 1 && styles.metaBeforeChips)}
        >
          {i > 0 && (
            <span class={styles.separator} aria-hidden="true">
              ·
            </span>
          )}
          {part}
        </span>
      ))}
      {chips.length > 0 && (
        <span class={cx(styles.metaChips, tags.length > 0 && styles.metaBeforeChips)}>
          <LanguageChips chips={chips} />
        </span>
      )}
      {tags.map((tag) => (
        <span key={`tag ${tag}`} class={styles.metaTag}>
          <TagChip text={tag} />
        </span>
      ))}
    </p>
  );
}

/** The main button's words (05 §4.9; US-34 AC1). */
function useMainLabel(action: MainAction | null): string {
  const { t } = useTranslator();
  if (action === null) return t('show.play');
  const code = codeOf(action.episode);
  if (action.kind === 'resume') return t('show.resume', code, clockOf(action.atSec));
  return action.kind === 'again' ? t('show.again', code) : t('show.play.episode', code);
}

/**
 * The action row (05 §4.9), first is focused: the main button · ☆ Favourite (US-39); when the main
 * button resumes an episode, ↺ Start over after them (US-40 AC2, as on the film page), and ⋯ More
 * while an episode is started (US-40 AC4; US-45 adds its other entries). The main button is absent
 * when there is nothing to play (the details failed, or no episode); ☆ Favourite stays. On the
 * phone the main button spans the page and the others take the line under it, ⋯ More going up to
 * ‹ Back's line (05 §4.9 phone).
 */
function Actions(props: {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly compact: boolean;
}) {
  const { t } = useTranslator();
  const { model, state, compact } = props;
  const main = useStore(model.main);
  const label = useMainLabel(main);
  const playable = state.s === 'loading' || (state.s === 'ready' && main !== null);
  const favourite = model.favourite.available;
  if (!playable && !favourite) return null;
  return (
    <FocusZone
      id="actions"
      layout="row"
      order={1}
      defaultChild={playable ? 'main' : 'favourite'}
      class={cx(styles.actions, compact && styles.actionsCompact)}
    >
      {playable && (
        <Button
          id="main"
          label={label}
          icon="play"
          variant="primary"
          // Until the episodes are known: the label stays, presses wait.
          loading={main === null}
          onPress={() => void model.playMain()}
          class={cx(styles.action, compact && styles.actionWide)}
        />
      )}
      {favourite && <FavouriteButton favourite={model.favourite} />}
      {main?.kind === 'resume' && (
        <Button
          id="startover"
          label={t('movie.startover')}
          icon="refresh"
          onPress={() => void model.startOver()}
        />
      )}
      {!compact && <SeriesMore model={model} item={props.item} ghost={false} />}
    </FocusZone>
  );
}

/** Two lines of plot (05 §4.9), a skeleton of the same height until the details arrive. */
function Plot({ state }: { readonly state: DetailState }) {
  if (state.s === 'loading') {
    return (
      <div class={styles.plotSkeleton} aria-hidden="true">
        <Skeleton shape="text" class={styles.plotLine} />
        <Skeleton shape="text" short class={styles.plotLine} />
      </div>
    );
  }
  const plot = shownText(detailOf(state)?.plot);
  if (plot === undefined) return null;
  return (
    <p class={styles.plot} dir="auto">
      {plot}
    </p>
  );
}

/**
 * The title, the meta line with the language chips and the tags, the actions, "Subtitles may not
 * show on this device" when it applies (US-44 AC9), the plot and the raw name, in both layouts.
 */
function Info(props: {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly seasons: number;
  readonly compact: boolean;
}) {
  const { model, item, state, compact } = props;
  const chips = useStore(model.chips);
  const notice = useStore(model.subtitleNotice);
  return (
    <div class={styles.info}>
      <Title item={item} />
      <MetaLine item={item} seasons={props.seasons} chips={chips} />
      <Actions model={model} item={item} state={state} compact={compact} />
      {notice && (
        <div class={styles.notice}>
          <SubtitleNotice />
        </div>
      )}
      <Plot state={state} />
      <RawName item={item} class={styles.rawName} />
    </div>
  );
}

/**
 * The details didn't load: a panel in place of the lists, the header usable (05 §4.14.1), in the
 * error table's words (US-51a).
 */
function ListsFailed(props: {
  readonly model: SeriesDetailModel;
  readonly state: Extract<DetailState, { s: 'failed' }>;
  readonly page: boolean;
}) {
  const { t } = useTranslator();
  const { model } = props;
  return (
    <FocusZone id="extra" layout="column" order={2} class={styles.panel}>
      <AppErrorPanel
        id="panel"
        error={props.state.error}
        title={t(props.page ? 'show.failed.page' : 'show.failed')}
        on={{ retry: () => model.retry(), back: () => model.back() }}
      />
    </FocusZone>
  );
}

/** 05 §4.15.2: "Series with no episodes", with Back. */
function NoEpisodes({ model }: { readonly model: SeriesDetailModel }) {
  const { t } = useTranslator();
  return (
    <FocusZone id="extra" layout="column" order={2} class={styles.panel}>
      <EmptyState
        text={t('show.empty')}
        action={{ id: 'empty-back', label: t('show.back'), onPress: () => model.back() }}
      />
    </FocusZone>
  );
}

/** The season list's OK: shows the season and moves into its episodes (05 §4.9). */
function useSeasonOk(model: SeriesDetailModel) {
  const { engine, scoped } = useFocusEngine();
  return (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    if (event.action !== 'ok') return undefined;
    const season = at.index === undefined ? undefined : model.seasons.get()[at.index];
    if (event.phase === 'down' && season !== undefined) {
      model.selectSeason(season.number);
      engine.focus(scoped(episodesIdOf(season.number)));
    }
    return true;
  };
}

/** The shown season's episode list: in a box of its own (TV, a long season) or in the page's flow. */
function EpisodeList(props: {
  readonly model: SeriesDetailModel;
  readonly mode: UiMode;
  readonly loading: boolean;
  readonly titleId: string;
}) {
  const { model, mode, loading, titleId } = props;
  const season = useStore(model.season);
  const episodes = useStore(model.episodes);
  const layout = useEpisodeLayout(mode);
  const brief = layout === PHONE_EPISODES;
  const Tile = useMemo(() => episodeTile(model, brief), [model, brief]);
  const { t, format } = useTranslator();
  const pillText = (position: number, total: number): string =>
    t('show.position', format.number(position), format.number(total));
  const id = episodesIdOf(season);
  const rows = loading ? LOADING_ROWS : episodes.length;
  // TV: the box fills the column. Elsewhere: as tall as the rows, or a screen for a long season.
  const size =
    mode === 'tv'
      ? undefined
      : rows > FLOW_MAX
        ? { blockSize: 'calc(100vh - 8rem)' }
        : { blockSize: `${String(listRem(rows, layout))}rem` };
  const isWhole = mode !== 'tv' && rows <= FLOW_MAX;
  return (
    <div class={cx(styles.box, isWhole && styles.whole)} style={size}>
      <div class={styles.fill}>
        <VirtualList
          key={id}
          id={id}
          order={1}
          items={episodes}
          loading={loading}
          itemKey={episodeKey}
          Tile={Tile}
          Placeholder={EpisodePlaceholder}
          label={{ labelledBy: titleId }}
          layout={layout}
          entryIndex={() => model.entryIndex()}
          pillText={pillText}
        />
      </div>
    </div>
  );
}

/** "Season 2 · 10 episodes", or the loading line in its place (05 §4.15.1). */
function EpisodesTitle(props: {
  readonly model: SeriesDetailModel;
  readonly titleId: string;
  readonly hidden?: boolean;
}) {
  const { model } = props;
  const { t } = useTranslator();
  const nameOf = useSeasonName();
  const season = useStore(model.season);
  const episodes = useStore(model.episodes);
  if (season === null) {
    return (
      <div class={cx(styles.listTitle, props.hidden === true && visuallyHidden)}>
        <LoadingLine text={t('show.loading')} />
      </div>
    );
  }
  return (
    <h2 id={props.titleId} class={cx(styles.listTitle, props.hidden === true && visuallyHidden)}>
      {nameOf(season)}
      <span class={styles.count}>{` · ${t('show.episodes.count', episodes.length)}`}</span>
    </h2>
  );
}

/** TV and desktop: the season list beside the episode list (05 §4.9). */
function WideLists(props: {
  readonly model: SeriesDetailModel;
  readonly mode: UiMode;
  readonly loading: boolean;
}) {
  const { model, mode, loading } = props;
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  const Tile = useMemo(() => seasonTile(model, season), [model, season]);
  const onAction = useSeasonOk(model);
  const seasonsTitle = scoped('seasons-title');
  const episodesTitle = scoped('episodes-title');
  const layout = CATEGORY_LIST[mode];
  const rows = loading ? LOADING_ROWS : seasons.length;
  // Off TV the season list stays in view beside the episodes, as tall as its rows, at most a screen.
  const size =
    mode === 'tv'
      ? undefined
      : { blockSize: `min(${String(listRem(rows, layout))}rem, calc(100vh - 6rem))` };
  return (
    <FocusZone
      id="lists"
      layout="row"
      order={2}
      rememberLast={false}
      defaultChild={episodesIdOf(season)}
      class={styles.lists}
    >
      <nav class={styles.seasonsCol} aria-labelledby={seasonsTitle}>
        <h2 id={seasonsTitle} class={styles.listTitle}>
          {t('show.seasons')}
        </h2>
        <div class={styles.box} style={size}>
          <div class={styles.fill}>
            <VirtualList
              id="seasons"
              order={0}
              items={seasons}
              loading={loading}
              itemKey={seasonKey}
              Tile={Tile}
              Placeholder={SeasonPlaceholder}
              label={{ labelledBy: seasonsTitle }}
              layout={layout}
              entryIndex={() => selectedSeasonIndex(model)}
              onAction={onAction}
            />
          </div>
        </div>
      </nav>
      <section class={styles.episodesCol} aria-labelledby={episodesTitle}>
        <EpisodesTitle model={model} titleId={episodesTitle} />
        <EpisodeList model={model} mode={mode} loading={loading} titleId={episodesTitle} />
      </section>
    </FocusZone>
  );
}

/** The phone's season sheet (05 §4.9): the seasons, the selected one first in focus. */
function SeasonSheet(props: {
  readonly model: SeriesDetailModel;
  readonly mode: UiMode;
  readonly close: () => void;
}) {
  const { model, mode, close } = props;
  const { t } = useTranslator();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  const Tile = useMemo(() => seasonTile(model, season, close), [model, season, close]);
  const layout = CATEGORY_LIST[mode];
  const title = t('show.seasons');
  return (
    <Sheet
      id={SEASON_SHEET}
      titleId={`${SEASON_SHEET}-title`}
      title={title}
      onClose={close}
      defaultChild={`${SEASON_SHEET}.list`}
    >
      {/* As tall as its rows, at most 60 % of the screen: the virtualiser needs a set size. */}
      <div
        class={styles.sheetList}
        style={{ blockSize: `min(60vh, ${String(listRem(seasons.length, layout))}rem)` }}
      >
        <div class={styles.fill}>
          <VirtualList
            id={`${SEASON_SHEET}.list`}
            items={seasons}
            itemKey={seasonKey}
            Tile={Tile}
            label={title}
            layout={layout}
            entryIndex={() => selectedSeasonIndex(model)}
          />
        </div>
      </div>
    </Sheet>
  );
}

/** Compact: **Season 2 ▾** and the count over the episode list (05 §4.9 phone). */
function CompactLists(props: {
  readonly model: SeriesDetailModel;
  readonly mode: UiMode;
  readonly loading: boolean;
}) {
  const { model, mode, loading } = props;
  const { t, format } = useTranslator();
  const { overlays } = useApp();
  const { scoped } = useFocusEngine();
  const nameOf = useSeasonName();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  const episodes = useStore(model.episodes);
  const [open, setOpen] = useState(false);
  const episodesTitle = scoped('episodes-title');
  const openSheet = (): void => {
    setOpen(true);
    overlays.openDialog({
      labelledBy: `${SEASON_SHEET}-title`,
      onClose: () => setOpen(false),
      render: (close) => <SeasonSheet model={model} mode={mode} close={close} />,
    });
  };
  return (
    <FocusZone
      id="lists"
      layout="column"
      order={2}
      rememberLast={false}
      defaultChild={episodesIdOf(season)}
    >
      {season !== null && (
        <div class={styles.seasonBar}>
          {seasons.length > 1 ? (
            <Select
              id="season"
              focus={{ order: 0 }}
              label={t('show.season.pick')}
              value={season === 0 ? t('show.specials') : format.number(season)}
              expanded={open}
              onOpen={openSheet}
            />
          ) : (
            <p class={styles.seasonName}>{nameOf(season)}</p>
          )}
          <p class={styles.seasonCount}>{t('show.episodes.count', episodes.length)}</p>
        </div>
      )}
      <EpisodesTitle model={model} titleId={episodesTitle} hidden={season !== null} />
      <EpisodeList model={model} mode={mode} loading={loading} titleId={episodesTitle} />
    </FocusZone>
  );
}

/** The page with nothing to show (05 §4.14): it didn't load, or the provider has no such series. */
function PagePanel(props: {
  readonly model: SeriesDetailModel;
  readonly mode: UiMode;
  readonly state: Extract<DetailState, { s: 'failed' | 'ready' }>;
}) {
  const { t } = useTranslator();
  const { model, state } = props;
  return (
    <div class={styles.page}>
      <FocusZone id="page" layout="column" defaultChild="extra">
        <TopLine model={model} />
        <div class={styles.pagePanel}>
          {state.s === 'failed' ? (
            <ListsFailed model={model} state={state} page />
          ) : (
            <FocusZone id="extra" layout="column" order={2}>
              <ErrorPanel
                id="panel"
                icon="info"
                title={t('show.removed')}
                sentence={t('show.removed.sentence')}
                actions={[
                  { id: 'removed-back', label: t('show.back'), onPress: () => model.back() },
                ]}
              />
            </FocusZone>
          )}
        </div>
      </FocusZone>
    </div>
  );
}

/** The TV's page is a chunk of its own (./tv-series.tsx), as the film's is. */
function SeriesDetailView({ model }: ScreenProps<SeriesDetailModel>) {
  const tv = useUiMode() === 'tv';
  const half = useStore(tvSeries.views);
  useEffect(() => {
    if (tv && half === null) tvSeries.load().catch(() => undefined);
  }, [tv, half]);
  if (!tv) return <PageView model={model} />;
  return half === null ? null : <half.TvSeries model={model} />;
}

function PageView({ model }: ScreenProps<SeriesDetailModel>) {
  // A switch (US-15) or a resize renders the other layout on the same model.
  const mode = useUiMode();
  const wideFits = useWideFits();
  const item = useStore(model.item);
  const state = useStore(model.detail);
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  const nameOf = useSeasonName();
  const tv = mode === 'tv';
  const compact = !tv && !wideFits;
  const [inLists, setInLists] = useState(false);
  useFocusFollow(model, setInLists);
  const root = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const listsRef = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => ({ slider, head, lists: listsRef }), [slider, head, listsRef]);
  const removed = item === null && state.s !== 'loading';
  const empty = state.s === 'ready' && seasons.length === 0;
  useFold(tv && !removed, refs, `${mode} ${state.s}`);
  const reveal = usePageReveal(mode, root);
  usePanelFocus(removed || state.s === 'failed' || empty);
  if (removed) return <PagePanel model={model} mode={mode} state={state} />;
  const backdrop = detailOf(state)?.backdrop;
  const loading = state.s === 'loading';
  const collapsed = tv && inLists;
  let lists: VNode;
  if (state.s === 'failed') {
    lists = <ListsFailed model={model} state={state} page={false} />;
  } else if (empty) {
    lists = <NoEpisodes model={model} />;
  } else if (compact) {
    lists = <CompactLists model={model} mode={mode} loading={loading} />;
  } else {
    lists = <WideLists model={model} mode={mode} loading={loading} />;
  }
  return (
    <div ref={root} class={styles.page}>
      {!compact && item !== null && backdrop !== undefined && (
        <Backdrop name={item.title} src={backdrop} />
      )}
      {tv && (
        // TV, the lists in focus: the header shrunk to one line (05 §4.9). The h1 stays the name.
        <p class={cx(styles.compactLine, collapsed && styles.shown)} aria-hidden="true">
          <bdi dir="auto">{item?.title ?? ''}</bdi>
          {season !== null && ` · ${nameOf(season)}`}
        </p>
      )}
      <div ref={refs.slider} class={cx(styles.slider, collapsed && styles.collapsed)}>
        <FocusZone
          id="page"
          layout="column"
          defaultChild="actions"
          reveal={reveal}
          class={styles.zone}
        >
          <div ref={refs.head} class={styles.head}>
            <TopLine
              model={model}
              end={compact && <SeriesMore model={model} item={item} ghost />}
            />
            {compact ? (
              <>
                <Hero item={item} {...(backdrop === undefined ? {} : { backdrop })} />
                <Info model={model} item={item} state={state} seasons={seasons.length} compact />
              </>
            ) : (
              <div class={styles.header}>
                <Poster item={item} class={styles.posterColumn} />
                <Info
                  model={model}
                  item={item}
                  state={state}
                  seasons={seasons.length}
                  compact={false}
                />
              </div>
            )}
          </div>
          <div ref={refs.lists} class={styles.listsArea}>
            {lists}
          </div>
        </FocusZone>
      </div>
    </div>
  );
}

/** S13 for one feature instance. */
export function seriesDetailScreen(deps: SeriesDetailDeps, handoff: Handoff): ScreenModule {
  return accountScreen({
    inUse: deps.session.active,
    createModel: (ctx, params, active) =>
      createSeriesDetailModel(ctx, { ...deps, session: { active } }, handoff, params),
    View: SeriesDetailView,
  });
}
