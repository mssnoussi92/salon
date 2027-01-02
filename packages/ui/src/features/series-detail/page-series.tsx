// The series' page on the phone, the Fold and the laptop (UI-16 b; US-33, US-34, US-39, US-40; 05 §4.9), a
// chunk of its own (./views.ts). The TV's is ./tv-series.tsx, and both are made of ./series-parts.tsx.
// - The phone: the window, the title, one line with the chips and the facts, the plot's two lines, the
//   seasons as chips and the episodes as rows; in the slot the main key and Favourite. ⋯ at the top is More.
// - The Fold opened: the window and its words on page one, which stays while page two's episodes go by.
// - The laptop: the wall says the series and has the keys; the seasons and the episodes lie on the table.
import type { Episode, ItemSummary } from '@salon/core/domain';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EmptyState } from '../../components/feedback.tsx';
import { SideSheet } from '../../components/side-sheet.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { ENTER_ATTRIBUTE } from '../../shell/focus-keeper.ts';
import { useTableSlot, useTitleLine, useWall } from '../../shell/stage/use-stage.ts';
import type { TouchLayout } from '../../shell/touch-layout.ts';
import { Window } from '../../shell/touch/window.tsx';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { markerOf } from '../browse/markers.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { FavouriteButton } from '../movie-detail/favourite-button.tsx';
import { metaOf, shownText } from '../movie-detail/meta.ts';
import { MoreKey, useMore } from '../movie-detail/more-sheet.tsx';
import {
  Facts,
  Halves,
  PageTitle,
  Plot,
  usePageLayout,
  usePageLine,
} from '../movie-detail/page-parts.tsx';
import parts from '../movie-detail/page-parts.module.css';
import { badgeProps } from '../movie-detail/playability.ts';
import { knownFacts, lineOf, pictureOf, WallChips } from '../movie-detail/wall-words.tsx';
import { clockOf } from '../player/time.ts';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { minuteOf } from '../../components/ends-at.tsx';
import { EpisodeRow, EpisodeWaits } from './episode-row.tsx';
import { codeOf, episodeFacts, type MainAction } from './episodes.ts';
import styles from './page-series.module.css';
import type { DetailState, SeriesDetailModel } from './series-detail-model.ts';
import {
  detailOf,
  episodeKey,
  Gone,
  leftOf,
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

interface SeriesProps {
  readonly model: SeriesDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
}

// ---- The main key (05 §4.9; US-34 AC1) ----

/** "Resume S2 E4", and what a reader hears of it: "Resume S2 E4 at 12:30". */
function useMainWords(action: MainAction | null): {
  readonly label: string;
  readonly name?: string;
} {
  const { t, format } = useTranslator();
  if (action === null) return { label: t('show.play') };
  const { season, number } = action.episode;
  const code = t('show.code', format.number(season), format.number(number));
  if (action.kind === 'resume') {
    return {
      label: t('show.resume', code),
      name: t('show.resume.at', code, clockOf(action.atSec)),
    };
  }
  return { label: t(action.kind === 'again' ? 'show.again' : 'show.play.episode', code) };
}

/** The hour the main key's episode ends, and how far it has been watched. */
function useMainEnd(model: SeriesDetailModel, action: MainAction | null) {
  const now = useStore(minuteOf(useApp().clock));
  const badges = useStore(model.badges);
  if (action === null) return {};
  const left = leftOf(model, action.episode);
  const key = model.badgeKey(action.episode);
  const { progress } = markerOf(key === null ? undefined : badges?.get(key));
  return {
    ...(left === undefined ? {} : { end: now + left }),
    ...(action.kind !== 'resume' || progress === undefined ? {} : { share: progress }),
  };
}

/** Nothing to play: the details failed, or there is no episode. */
const playable = (state: DetailState, main: MainAction | null): boolean =>
  state.s === 'loading' || (state.s === 'ready' && main !== null);

// ---- The seasons and the episodes ----

/** Past this many, one key opens them in a sheet (05 §4.9). */
const CHIPS_MAX = 6;
const SEASON_SHEET = 'show-seasons';

function SeasonChip(props: {
  readonly id: string;
  readonly order: number;
  readonly label: string;
  readonly open: boolean;
  readonly onPress: () => void;
}) {
  const ref = useControl(props.id, { order: props.order });
  return (
    <button
      ref={ref}
      type="button"
      role="tab"
      class={cx(
        styles.season,
        props.open && styles.open,
        FOCUS_RING_CLASSES.ring,
        INTERACTION_CLASSES.control,
      )}
      aria-selected={props.open ? 'true' : 'false'}
      onClick={props.onPress}
    >
      {props.label}
    </button>
  );
}

function SeasonSheet({ model, close }: { model: SeriesDetailModel; close: () => void }) {
  const { t } = useTranslator();
  const nameOf = useSeasonName();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  return (
    <SideSheet
      id={SEASON_SHEET}
      titleId={`${SEASON_SHEET}-title`}
      title={t('show.seasons')}
      groups={[
        {
          id: 'seasons',
          rows: seasons.map(({ number }) => ({
            id: String(number),
            label: nameOf(number),
            chosen: number === season,
            onPress: () => {
              model.selectSeason(number);
              close();
            },
          })),
        },
      ]}
      onClose={close}
    />
  );
}

function Seasons({ model }: { readonly model: SeriesDetailModel }) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const nameOf = useSeasonName();
  const { scoped } = useFocusEngine();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  useSeasonFollow(model);
  const line = season === null ? null : scoped(seasonIdOf(season));
  // The open one stands in view when the page comes, and after a choice.
  useLayoutEffect(() => {
    if (line !== null) tabReveal({ id: line });
  }, [line]);
  if (season === null) return null;
  if (seasons.length === 1) return <p class={styles.only}>{nameOf(season)}</p>;
  if (seasons.length > CHIPS_MAX) {
    const open = (): void => {
      overlays.openDialog({
        labelledBy: `${SEASON_SHEET}-title`,
        render: (close) => <SeasonSheet model={model} close={close} />,
      });
    };
    return (
      <div class={styles.pick}>
        <Button
          id="season"
          label={nameOf(season)}
          icon="chevron-down"
          haspopup="dialog"
          focus={{ order: 0 }}
          onPress={open}
        />
      </div>
    );
  }
  return (
    <FocusZone
      id="seasons"
      layout="row"
      order={0}
      rememberLast={false}
      defaultChild={seasonIdOf(season)}
      reveal={tabReveal}
    >
      <div
        class={cx(styles.seasons, UTILITY_CLASSES.strip)}
        role="tablist"
        aria-label={t('show.seasons')}
      >
        {seasons.map(({ number }, index) => (
          <SeasonChip
            key={number}
            id={seasonIdOf(number)}
            order={index}
            label={nameOf(number)}
            open={number === season}
            onPress={() => model.selectSeason(number)}
          />
        ))}
      </div>
    </FocusZone>
  );
}

/** The rows (05 §4.9): 112 from one to the next. On the laptop with their ring's room. */
const rowsOf = (room: number): ListLayout => ({
  kind: 'list',
  scroll: 'native',
  axis: 'block',
  tileSize: 97,
  gap: 15,
  padding: { start: room, end: room, cross: room },
  anchor: LIST_ANCHOR,
});
const TOUCH_ROWS = rowsOf(0);
const LAPTOP_ROWS = rowsOf(8);

/**
 * A season of up to this many episodes shows them all in the page's flow; a longer one scrolls in its own
 * box, a window of rows at a time (AC4 asks it from 200; earlier, so a long season's stills don't all load).
 */
const FLOW_MAX = 40;
/** Rows shown while the episodes load. */
const LOADING_ROWS = 3;

/** A list's block size in rem when it holds `count` rows. */
function listRem(count: number, { tileSize, gap, padding }: ListLayout): number {
  return (padding.start + count * tileSize + Math.max(0, count - 1) * gap + padding.end) / 16;
}

function episodeTile(model: SeriesDetailModel) {
  return function EpisodeTile({ item, control }: TileProps<Episode>) {
    const { t, format } = useTranslator();
    // A phone's line has no room for the badge's words; a reader hears them.
    const brief = useUiMode() === 'touch';
    const now = useStore(minuteOf(useApp().clock));
    const badges = useStore(model.badges);
    // A failure learned or forgotten (US-28 AC3) draws the rows on screen again.
    useStore(model.playability);
    const backdrop = detailOf(useStore(model.detail))?.backdrop;
    const key = badges === null ? null : model.badgeKey(item);
    const badge = key === null ? undefined : badges?.get(key);
    const { watched = false, progress } = markerOf(badge);
    const { title, durationMs, plot } = episodeFacts(item);
    const number = format.number(item.number);
    const left = badge?.progress === 'inProgress' ? leftOf(model, item) : undefined;
    return (
      <EpisodeRow
        control={control}
        code={t(title === undefined ? 'show.episode.untitled' : 'show.episode.code', number)}
        title={title}
        line={
          left !== undefined
            ? t('home.ends', format.time(now + left))
            : durationMs === undefined
              ? undefined
              : format.duration(durationMs)
        }
        plot={plot}
        art={item.image ?? backdrop}
        seed={`${model.item.get()?.title ?? ''} ${codeOf(item)}`}
        watched={watched}
        progress={progress}
        badge={badgeProps(t, model.playable(item), brief)}
        onSelect={() => void model.play(item)}
      />
    );
  };
}

function Episodes({
  model,
  waits,
}: {
  readonly model: SeriesDetailModel;
  readonly waits: boolean;
}) {
  const { t, format } = useTranslator();
  const nameOf = useSeasonName();
  const season = useStore(model.season);
  const episodes = useStore(model.episodes);
  const Tile = useMemo(() => episodeTile(model), [model]);
  const layout = useUiMode() === 'desktop' ? LAPTOP_ROWS : TOUCH_ROWS;
  const count = waits ? LOADING_ROWS : episodes.length;
  const whole = count <= FLOW_MAX;
  const id = listIdOf(season);
  return (
    <div
      class={cx(styles.box, whole && styles.whole)}
      style={{ blockSize: whole ? `${String(listRem(count, layout))}rem` : 'calc(100vh - 12rem)' }}
    >
      <div class={cx(styles.fill, UTILITY_CLASSES.cover)}>
        <VirtualList<Episode>
          key={id}
          id={id}
          order={1}
          items={episodes}
          loading={waits}
          itemKey={episodeKey}
          Tile={Tile}
          Placeholder={EpisodeWaits}
          label={
            season === null
              ? t('show.loading')
              : `${nameOf(season)}, ${t('show.episodes.count', episodes.length)}`
          }
          layout={layout}
          entryIndex={() => model.entryIndex()}
          pillText={(position, total) =>
            t('show.position', format.number(position), format.number(total))
          }
        />
      </div>
    </div>
  );
}

/** Each season keeps the place the focus had in it (05 §5.5). */
function useRemembered(model: SeriesDetailModel): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(
    () =>
      engine.focused.subscribe((at) => {
        if (at?.index === undefined || !at.id.startsWith(scoped(LIST))) return;
        const episode = model.episodes.get()[at.index];
        if (episode !== undefined) model.remember(episode);
      }),
    [engine, scoped, model],
  );
}

/** The seasons over the episodes; in their place, the panel of a failure or of a series without any. */
function Lists({ model, state }: Pick<SeriesProps, 'model' | 'state'>) {
  const { t } = useTranslator();
  const seasons = useStore(model.seasons);
  const season = useStore(model.season);
  const empty = state.s === 'ready' && seasons.length === 0;
  useRemembered(model);
  usePanelFocus(state.s === 'failed' || empty);
  if (state.s === 'failed' || empty) {
    return (
      <FocusZone id="extra" layout="column" order={2} class={parts.panel}>
        {state.s === 'failed' ? (
          <AppErrorPanel
            id="panel"
            error={state.error}
            title={t('show.failed')}
            on={{ retry: () => model.retry(), back: () => model.back() }}
          />
        ) : (
          <EmptyState
            text={t('show.empty')}
            action={{ id: 'empty-back', label: t('show.back'), onPress: () => model.back() }}
          />
        )}
      </FocusZone>
    );
  }
  const waits = state.s === 'loading';
  return (
    <FocusZone
      id="lists"
      layout="column"
      order={2}
      rememberLast={false}
      defaultChild={listIdOf(season)}
      class={styles.lists}
    >
      {waits ? <LoadingLine text={t('show.loading')} /> : <Seasons model={model} />}
      <Episodes model={model} waits={waits} />
    </FocusZone>
  );
}

/**
 * The page scrolls as a whole: a key, or Back that brings the page's place again, shows the focused row
 * (05 §5.3 rule 4). A pointer or a finger already shows what it touches, and the page opens at its top: its
 * first focus, the episode to watch, doesn't scroll it.
 */
function rowReveal(at: FocusTarget, source: FocusSource): void {
  if (source === 'pointer' || source === 'program') return;
  const control = document.querySelector(`[data-focus-id="${at.id}"]`);
  const row =
    at.index === undefined
      ? null
      : control?.querySelector(`[data-focus-index="${String(at.index)}"]`);
  (row ?? control)?.scrollIntoView?.({ block: 'nearest' });
}

function Notice({ model }: { readonly model: SeriesDetailModel }) {
  if (!useStore(model.subtitleNotice)) return null;
  return (
    <div class={parts.notice}>
      <SubtitleNotice />
    </div>
  );
}

// ---- Touch ----

function TouchSeries(
  props: SeriesProps & { readonly touch: TouchLayout; readonly pages: boolean },
) {
  const { t, format } = useTranslator();
  const { model, item, state, touch, pages } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const main = useStore(model.main);
  const chips = useStore(model.chips);
  const about = useAbout(model);
  const rows = useMoreRows({ model, current: main?.episode, about });
  const { onOpen } = useMore({
    sheet: 'show-more',
    title: item?.title ?? '',
    rows,
    sources: model.sources,
  });
  const words = useMainWords(main);
  const { end, share } = useMainEnd(model, main);
  const key = playable(state, main);
  const side = touch === 'landscape';
  const favourite = model.favourite.available;
  usePageLine({ title: item?.title, touch, heading, onMore: onOpen });
  useTableSlot({
    ...(key
      ? {
          main: {
            id: 'main',
            icon: 'play' as const,
            ...words,
            ...(end === undefined ? {} : { note: t('home.ends', format.time(end)) }),
            ...(share === undefined ? {} : { progress: share }),
            // Until the episodes are known: the label stays, presses wait.
            onPress: () => void model.playMain(),
          },
        }
      : {}),
    ...(favourite ? { others: <FavouriteButton favourite={model.favourite} /> } : {}),
  });
  const detail = detailOf(state);
  return (
    <FocusZone
      id="page"
      layout="column"
      defaultChild="lists"
      reveal={rowReveal}
      class={cx(parts.page, touch === 'phone' && parts.rises)}
    >
      <Halves
        pages={pages}
        still
        first={
          <>
            <Window
              picture={
                item === null ? { kind: 'ornament', seed: '' } : pictureOf(item, detail?.backdrop)
              }
              size="series"
            />
            <PageTitle text={item?.title} heading={heading} />
            <Facts meta={metaOf(item, null)} chips={chips} chipsFirst />
            {state.s !== 'failed' && (
              <Plot
                text={shownText(detail?.plot) ?? t('show.about')}
                lines={2}
                waits={state.s === 'loading'}
                onOpen={about.series}
              />
            )}
            <Notice model={model} />
            {side && favourite && (
              <FocusZone id="actions" layout="row" order={1} class={parts.keys}>
                <FavouriteButton favourite={model.favourite} />
              </FocusZone>
            )}
          </>
        }
        second={<Lists model={model} state={state} />}
      />
    </FocusZone>
  );
}

// ---- The laptop ----

/** The main key first, then ☆ Favourite and More, and ‹ Back for the mouse. */
function WallKeys({ model, item, state }: SeriesProps) {
  const { t } = useTranslator();
  const main = useStore(model.main);
  const about = useAbout(model);
  const rows = useMoreRows({ model, current: main?.episode, about });
  const words = useMainWords(main);
  return (
    <>
      {playable(state, main) && (
        <Button
          id="main"
          {...words}
          icon="play"
          variant="primary"
          loading={main === null}
          onPress={() => void model.playMain()}
        />
      )}
      <FavouriteButton favourite={model.favourite} />
      <MoreKey sheet="show-more" title={item?.title ?? ''} rows={rows} sources={model.sources} />
      <Button
        id="back"
        label={t('show.back')}
        icon="back"
        iconOnly
        variant="ghost"
        onPress={() => model.back()}
      />
    </>
  );
}

function LaptopSeries(props: SeriesProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { model, item, state } = props;
  const account = useAccountName();
  const chips = useStore(model.chips);
  const about = useAbout(model);
  const main = useStore(model.main);
  // What the main key plays, as the TV's wall says the episode the remote is on.
  const line = useEpisodeLine(model, main?.episode);
  const { share } = useMainEnd(model, main);
  const { year, rating } = knownFacts(item, translator);
  const known = lineOf(year, rating, account === null ? undefined : isolate(account));
  const waits = state.s === 'loading';
  const facts = [known, line ?? (waits ? t('show.loading') : '')].filter((each) => each !== '');
  const detail = detailOf(state);
  useWall({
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
    ...(share === undefined ? {} : { progress: { at: share } }),
    keys: <WallKeys {...props} />,
    ...(item === null ? {} : { window: pictureOf(item, detail?.backdrop) }),
  });
  return (
    <div {...{ [ENTER_ATTRIBUTE]: playable(state, main) ? 'wall/keys' : 'extra' }}>
      <FocusZone id="page" layout="column" reveal={rowReveal} class={cx(parts.page, styles.table)}>
        <Notice model={model} />
        <Lists model={model} state={state} />
      </FocusZone>
    </div>
  );
}

/** Nothing to show: ‹ Back and an empty title over the panel. */
function GonePage(props: {
  readonly model: SeriesDetailModel;
  readonly state: Exclude<DetailState, { s: 'loading' }>;
}) {
  useTitleLine({ title: '' });
  return <Gone {...props} class={cx(parts.page, parts.panel)} />;
}

/** S13 on the phone, the Fold and the laptop. */
export function PageSeries({ model }: { readonly model: SeriesDetailModel }) {
  const item = useStore(model.item);
  const state = useStore(model.detail);
  const { touch, pages } = usePageLayout();
  if (item === null && state.s !== 'loading') return <GonePage model={model} state={state} />;
  const series = { model, item, state };
  return touch === null ? (
    <LaptopSeries {...series} />
  ) : (
    <TouchSeries {...series} touch={touch} pages={pages} />
  );
}
