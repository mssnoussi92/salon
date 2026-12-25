// Movies and Series browse (S11; US-26, US-32; 05 §3.1–§3.3, §4.7, §4.14, §4.15, §5.4, §5.8). One
// screen, two layout families (05 P1):
// - TV and desktop: the category rail at the inline start; the toolbar ("Action · 1,240 films",
//   Sort ▾), the TV focus info line and the poster grid beside it. The rail selects on focus after
//   350 ms; Right or OK moves into the grid; toward the inline start from column 1 returns to the
//   rail on the selected category; Up from the grid's first row reaches the toolbar, then the tabs.
// - Touch, and desktop in a window too narrow for the rail: Category ▾ (the category sheet) and
//   Sort ▾ above a grid of 3 columns on the phone (more on a tablet), two title lines per poster.
// Lists are UI-04's VirtualList and VirtualGrid, posters the kit's PosterCard through US-30's
// pipeline, with CORE-11b's watched and progress markers. Panels and loading lines are 05 §4.14's
// and §4.15's, inside the grid area: the rail stays usable the whole time. ★ Favourites (US-39)
// heads the rail and the phone's sheet while it has items: its name in the interface language.
// Category options (US-48 through US-63b; 05 §4.7, §4.16, §5.8): ⋯ after Sort ▾ in the toolbar,
// at the end of the Category ▾ line on the phone, a right click on a category of the rail or the
// sheet, a long press there on touch: Hide this category. With every category hidden, Content
// languages (05 §4.15.2).
// Under All accounts (US-69; ADR-0020 §11; 05 §4.7) the same screen has the rail of every account and
// one account's grid: whose it is, and the switch to another's, in the toolbar (./source.tsx), and
// the accounts still being read or left out at the grid's foot, as Live TV's (../live/foot.tsx).
import type { LibraryBadge } from '@salon/core/app';
import type { ItemSummary, SortOrder } from '@salon/core/domain';
import type { InputEvent, UiMode } from '@salon/core/ports';
import { isArrow, type ActionResult } from '@salon/focus';
import type { VNode } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LanguageChips, WatchedBadge } from '../../components/badges.tsx';
import { Button } from '../../components/button.tsx';
import { PosterCard, PosterCardSkeleton } from '../../components/cards.tsx';
import { cx } from '../../components/control.ts';
import { OptionsMenu, Select, type MenuOption } from '../../components/choice.tsx';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { CategoryRow, RowSkeleton } from '../../components/rows.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import type { MessageKey } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useImagePipeline, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';
import { defineScreen } from '../../shell/screen.ts';
import { useMediaQuery, useTouchLayout, type TouchLayout } from '../../shell/touch-layout.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { CATEGORY_LIST, POSTER_GRID } from '../../virtual/layouts.ts';
import type { GridLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualGrid } from '../../virtual/virtual-grid.tsx';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { AppErrorPanel } from '../errors/index.ts';
import {
  CategoryOptionsButton,
  useCategoryOptions,
  useCategoryPress,
} from '../languages/category-options.tsx';
import { Foot } from '../live/foot.tsx';
import { AboutFailing, FromLine, useFailing } from '../live/from.tsx';
import { isFavourites } from '../live/lists.ts';
import { createBrowseHost, type BrowseHost } from './browse-host.ts';
import type { BrowseEntry, BrowseModel, ListState } from './browse-view.ts';
import styles from './browse.module.css';
import { markerOf, progressFacts } from './markers.ts';
import { CATEGORY_ORDER, Source, useSource, useSourceLine } from './source.tsx';
import type { BrowseKind, BrowseSection, BrowseShared } from './types.ts';

const { visuallyHidden } = UTILITY_CLASSES;

/** The words that name the kind: films (US-26), series (US-32). */
const WORDS = {
  movie: {
    tab: 'header.tab.movies',
    categories: 'browse.movie.categories',
    count: 'browse.movie.count',
    none: 'browse.movie.none',
    failed: 'browse.movie.failed',
    noFavourites: 'browse.movie.favourites.empty',
  },
  series: {
    tab: 'header.tab.series',
    categories: 'browse.series.categories',
    count: 'browse.series.count',
    none: 'browse.series.none',
    failed: 'browse.series.failed',
    noFavourites: 'browse.series.favourites.empty',
  },
} as const satisfies Readonly<Record<BrowseKind, Readonly<Record<string, MessageKey>>>>;

/** The four orders and their names (US-26 AC3), in the menu's order. */
const ORDER_NAME = {
  provider: 'browse.sort.provider',
  added: 'browse.sort.added',
  'a-z': 'browse.sort.az',
  rating: 'browse.sort.rating',
} as const satisfies Readonly<Record<SortOrder, MessageKey>>;

const NO_CATEGORIES: readonly BrowseEntry[] = [];
const NO_ITEMS: readonly ItemSummary[] = [];
const SORT_MENU = 'browse-sort';
const CATEGORY_SHEET = 'browse-categories';

/**
 * The rail needs about 900 px: 240 for the rail, the gap, and a grid of 4 posters. A narrower
 * window in Desktop mode (a phone switched to Desktop, a narrow laptop window) gets the touch
 * layout's Category ▾ instead. TV scales its whole page with the width (UX-2), so it keeps the rail.
 */
const RAIL_QUERY = '(min-width: 900px)';

/**
 * Under All accounts the toolbar has the source too (US-69). Its line needs about 920 px beside the
 * rail for both names to be read; a narrower desktop window has it on two (`TwoLineToolbar`).
 */
const ONE_LINE_QUERY = '(min-width: 1280px)';

/**
 * The touch family's poster grids (05 §3.1, PRD §5.3; UI-06b): **3** columns on a phone held
 * upright, stretched to its width (about 99 px at 344, the Fold's cover screen; 112 at 390); 5–6 on
 * its side (at least 112 each); 4–6 on a tablet or the Fold opened (at least 140 each). Constants:
 * a new layout object makes the grid measure again.
 */
const TOUCH_GRIDS: Readonly<Record<TouchLayout, GridLayout>> = {
  phone: { ...POSTER_GRID.touch, columns: { count: 3 } },
  landscape: POSTER_GRID.touch,
  tablet: { ...POSTER_GRID.touch, columns: { minTileInline: 140 } },
};

const categoryKey = (category: BrowseEntry): string => category.id;

/** A category's name: the provider's, or "Favourites" in the interface language. */
function useCategoryName(): (category: BrowseEntry) => string {
  const { t } = useTranslator();
  return (category) => (isFavourites(category) ? t('browse.favourites') : category.name);
}

function RowPlaceholder() {
  return <RowSkeleton />;
}

function PosterPlaceholder() {
  return <PosterCardSkeleton />;
}

/**
 * A later visit's focus restore (05 §4.7), one per visit (a layout switch doesn't arm it again):
 * armed while the focus is still to go to the remembered poster.
 */
interface Restore {
  current: boolean;
}

/**
 * The page zone's key watch: an arrow inside the screen before the remembered grid is there means
 * the household has moved on, so the restore is dropped (the key itself goes on as usual).
 */
function arrowDrops(restore: Restore): (event: InputEvent) => ActionResult {
  return (event) => {
    if (isArrow(event.action) && event.phase !== 'up') restore.current = false;
    return undefined;
  };
}

/** The selected category's position in the rail, for the rail's entry (05 §5.4). */
function selectedIndex(model: BrowseModel): number {
  const rail = model.rail.get();
  const current = model.selected.get();
  if (rail.s !== 'ready' || current === null) return 0;
  return Math.max(
    0,
    rail.shown.findIndex(({ id }) => id === current.id),
  );
}

/** The item's badge in the library's index (CORE-11b): one O(1) lookup, none without a library. */
function useBadge(model: BrowseModel, item: ItemSummary): LibraryBadge | undefined {
  const badges = useStore(model.badges);
  const key = badges === null ? null : model.badgeKey(item);
  return key === null ? undefined : badges?.get(key);
}

/**
 * A poster: the clean title, the year, its language chips without what the category says
 * (US-29a), and the library's watched tick or progress bar (US-31).
 */
function posterTile(model: BrowseModel) {
  return function PosterTile({ item, control, passing = false }: TileProps<ItemSummary>) {
    const marker = markerOf(useBadge(model, item));
    const chips = useStore(model.chips);
    return (
      <PosterCard
        control={control}
        title={item.title}
        {...(item.year === undefined ? {} : { year: String(item.year) })}
        {...(item.image === undefined ? {} : { art: item.image })}
        {...(passing ? { passing } : { chips: chips.card(item), ...marker })}
        onSelect={() => model.open(item)}
      />
    );
  };
}

/** A category of the rail, or of the phone's sheet (`then`: the sheet closes). */
function categoryTile(model: BrowseModel, then?: () => void) {
  return function CategoryTile({ item, control }: TileProps<BrowseEntry>) {
    const selected = useStore(model.selected);
    const nameOf = useCategoryName();
    return (
      <CategoryRow
        control={control}
        name={nameOf(item)}
        {...(isFavourites(item) ? { icon: 'star-filled' as const } : {})}
        selected={selected?.id === item.id}
        onSelect={() => {
          model.select(item.id);
          then?.();
        }}
      />
    );
  };
}

/**
 * The focus rules that read the engine (05 §4.7, §5.4): the rail's focus selects its category
 * after 350 ms (on the TV's stage: shell/tv/rail.ts), and the grid's focus is remembered per category.
 */
function useFocusFollow(model: BrowseModel, tv: TvBrowse | null): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(
    () =>
      engine.focused.subscribe((target) => {
        const index = target?.index;
        const rail = model.rail.get();
        if (target?.id === scoped('rail') && index !== undefined && rail.s === 'ready') {
          model.focusCategory(rail.shown[index]?.id ?? null, tv?.RAIL_STEP_MS);
          return;
        }
        model.focusCategory(null);
        if (target?.id === scoped(model.gridId.get()) && index !== undefined) {
          model.remember(model.items.get()[index] ?? null);
        }
      }),
    [engine, scoped, model, tv],
  );
}

/**
 * Opens the Sort menu (05 §8.2 Select → OptionsMenu: in the middle on TV and desktop, a Sheet on
 * the phone); a failed save is said in a toast.
 */
function useSortMenu(model: BrowseModel): {
  readonly open: () => void;
  readonly expanded: boolean;
} {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  const [expanded, setExpanded] = useState(false);
  const open = (): void => {
    const options = (Object.keys(ORDER_NAME) as SortOrder[]).map((key): MenuOption => ({
      key,
      label: t(ORDER_NAME[key]),
    }));
    setExpanded(true);
    overlays.openDialog({
      labelledBy: `${SORT_MENU}-title`,
      onClose: () => setExpanded(false),
      render: (close) => (
        <OptionsMenu
          id={SORT_MENU}
          title={t('browse.sort.title')}
          options={options}
          chosen={model.order.get()}
          onChoose={(key) => {
            close();
            model.chooseOrder(key as SortOrder).catch(() => {
              overlays.showToast({ text: t('browse.sort.unsaved') });
            });
          }}
          {...(mode === 'touch' ? { sheet: { onClose: close } } : {})}
        />
      ),
    });
  };
  return { open, expanded };
}

function SortSelect({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const order = useStore(model.order);
  const menu = useSortMenu(model);
  return (
    <Select
      id="sort"
      label={t('browse.sort')}
      value={t(ORDER_NAME[order])}
      expanded={menu.expanded}
      onOpen={menu.open}
    />
  );
}

/** "1,240 films" once the list is there. */
function useCount(model: BrowseModel): string | null {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const items = useStore(model.items);
  return list.s === 'ready' ? t(WORDS[model.section.kind].count, items.length) : null;
}

/** The toolbar's title: "Action · 1,240 films" (05 §4.7), the grid's name. */
function Title(props: {
  readonly model: BrowseModel;
  readonly titleId: string;
  readonly hidden?: boolean;
}) {
  const { model, titleId, hidden = false } = props;
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const count = useCount(model);
  let name: VNode;
  if (category === null) {
    name = <span class={styles.name}>{t(WORDS[model.section.kind].tab)}</span>;
  } else if (isFavourites(category)) {
    name = <span class={styles.name}>{t('browse.favourites')}</span>;
  } else {
    name = <ProviderText text={category.name} as="span" class={styles.name} />;
  }
  return (
    <h1 id={titleId} class={hidden ? visuallyHidden : styles.title}>
      {name}
      {count !== null && <span class={styles.count}>{` · ${count}`}</span>}
    </h1>
  );
}

/**
 * The focused poster's marker in words, where the info line has room (05 §2.3): "✓ Watched", or
 * "52 min left" ("In progress" without a duration). Its record is read for this one poster only.
 */
function InfoMarker({ model, item }: { readonly model: BrowseModel; readonly item: ItemSummary }) {
  const { t, format } = useTranslator();
  const badge = useBadge(model, item);
  if (badge === undefined || badge.progress === 'none') return null;
  if (badge.progress === 'watched') return <WatchedBadge word class={styles.infoMeta} />;
  const record = model.progressOf(item);
  const left = record === undefined ? undefined : progressFacts(record).leftMs;
  return (
    <span class={styles.infoMeta}>
      {left === undefined ? t('components.inprogress') : t('browse.left', format.duration(left))}
    </span>
  );
}

/**
 * The TV focus info line (05 §4.7): the focused poster's full title, its year and rating, all its
 * language chips (US-29a, the ones its card leaves off too), and its watched or progress marker in
 * words (US-31).
 */
function InfoLine({ model }: { readonly model: BrowseModel }) {
  const { t, format } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const focused = useStore(engine.focused);
  const items = useStore(model.items);
  const gridId = useStore(model.gridId);
  const chips = useStore(model.chips);
  const item =
    focused?.id === scoped(gridId) && focused.index !== undefined
      ? items[focused.index]
      : undefined;
  if (item === undefined) return <p class={styles.info} aria-hidden="true" />;
  const rating = item.rating !== undefined && item.rating > 0 ? item.rating : undefined;
  const languages = chips.all(item);
  return (
    <p class={styles.info} aria-hidden="true">
      <ProviderText text={item.title} as="span" class={styles.infoTitle} />
      {item.year !== undefined && <span class={styles.infoMeta}>{String(item.year)}</span>}
      {rating !== undefined && (
        <span class={styles.infoMeta}>
          {t('browse.rating', format.number(Math.round(rating * 10) / 10))}
        </span>
      )}
      {languages.length > 0 && (
        <span class={styles.infoChips}>
          <LanguageChips chips={languages} spoken={false} />
        </span>
      )}
      <InfoMarker model={model} item={item} />
    </p>
  );
}

/**
 * The line above the grid: "Loading the categories…" or "Loading Action…" (the kit's line shows
 * itself after 500 ms), after 8 s "The provider is slow to answer." and Cancel (05 §4.15.1); on
 * TV, otherwise, the focus info line.
 */
function StatusLine(props: { readonly model: BrowseModel; readonly info: boolean }) {
  const { model, info } = props;
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  const list = useStore(model.list);
  const category = useStore(model.selected);
  const source = useSource(model);
  if (list.s === 'loading' && list.slow) {
    return (
      <FocusZone id="slow" layout="row" order={1} class={cx(styles.status, styles.slow)}>
        <p class={styles.slowText} role="status">
          {t('browse.slow')}
        </p>
        <Button
          id="cancel"
          label={t('browse.cancel')}
          variant="ghost"
          onPress={() => model.cancel()}
        />
      </FocusZone>
    );
  }
  const loading =
    rail.s === 'loading'
      ? t('browse.loading.categories')
      : list.s === 'loading' && category !== null
        ? source?.other === true
          ? t('browse.loading.from', category.name, source.nickname)
          : t('browse.loading', category.name)
        : null;
  if (loading !== null) {
    return (
      <div class={styles.status}>
        <LoadingLine text={loading} />
      </div>
    );
  }
  return info ? <InfoLine model={model} /> : null;
}

/** The panel in place of the grid (05 §4.14.1): the error table's words and actions, and Details. */
function Panel(props: {
  readonly model: BrowseModel;
  readonly mode: UiMode;
  readonly list: ListState;
  readonly toRail: () => void;
}) {
  const { t } = useTranslator();
  const { model, mode, list } = props;
  const category = useStore(model.selected);
  const source = useSource(model);
  if (list.s === 'ready') {
    const words = WORDS[model.section.kind];
    return <EmptyState text={t(isFavourites(category) ? words.noFavourites : 'browse.empty')} />;
  }
  if (list.s !== 'failed' && list.s !== 'cancelled') return null;
  const name = category?.name ?? '';
  // Under All accounts, whose category it is.
  const title =
    source === null ? t('browse.failed', name) : t('browse.failed.from', name, source.nickname);
  const retry = () => model.retry();
  if (list.s === 'cancelled') {
    // The user stopped a slow load (05 §4.15.1): not an error, so not the error table's.
    return (
      <ErrorPanel
        id="panel"
        icon="info"
        alert={false}
        title={title}
        sentence={t('browse.failed.cancelled')}
        actions={[{ id: 'retry', label: t('browse.retry'), onPress: retry }]}
      />
    );
  }
  // The error table's words (US-51a): "Couldn't load ‹Action›" where the condition lets the
  // category name itself; the byte guard's Back (US-26 AC5) goes to the categories, where another
  // one can be chosen; the phone has no rail beside the grid, so its Back is the screen's (05 §5.2
  // row 9: Home).
  return (
    <AboutFailing across={model.across}>
      <AppErrorPanel
        id="panel"
        error={list.error}
        title={title}
        on={{ retry, back: mode === 'touch' ? () => model.back() : props.toRail }}
      />
    </AboutFailing>
  );
}

/** The TV's half of the screen (UI-21): its chunk, or null in the other modes and without it. */
type TvBrowse = typeof import('./tv-browse.tsx');

const NO_SLIDE = (): void => undefined;

/** The TV's painter of these posters (UI-21), once its half of the screen is there. */
function usePaintedWall(model: BrowseModel, tv: TvBrowse | null) {
  const app = useApp();
  const images = useImagePipeline();
  const translator = useTranslator();
  return useMemo(
    () => tv?.posters(model, { app, images, translator }),
    [model, tv, app, images, translator],
  );
}

/**
 * The grid area: the grid (placeholders while it loads), or the panel. The grid is keyed by its
 * focus ID, one per category and order, so each starts at its own place (UI-04 DESIGN.md §5).
 */
function GridArea(props: {
  readonly model: BrowseModel;
  readonly mode: UiMode;
  readonly tv?: TvBrowse | null;
  readonly titleId: string;
  readonly toRail: () => void;
  readonly restore: Restore;
}) {
  const { model, mode, tv = null, titleId, restore } = props;
  const { engine, scope, scoped } = useFocusEngine();
  const list = useStore(model.list);
  const items = useStore(model.items);
  const gridId = useStore(model.gridId);
  const Tile = useMemo(() => posterTile(model), [model]);
  const touchLayout = useTouchLayout(mode);
  const painted = usePaintedWall(model, tv);
  const headerSlides = useHeaderSlide();
  // Over the TV's stage the top line stays (UI-21; 05 §3.2).
  const slide = tv === null ? headerSlides : NO_SLIDE;
  // The TV header follows the grid on screen: a new grid starts at its top (05 §3.2).
  const reported = useRef<{ id: string; scrolled: boolean } | null>(null);
  const onScrolled = useMemo(
    () => (scrolled: boolean) => {
      reported.current = { id: model.gridId.get(), scrolled };
      slide(scrolled);
    },
    [model, slide],
  );
  const shown = list.s === 'ready' && items.length > 0;
  useLayoutEffect(() => {
    if (reported.current?.id !== gridId && reported.current?.scrolled === true) {
      reported.current = null;
      slide(false);
    }
  }, [gridId, shown, slide]);
  // A later visit (05 §4.7): the focus goes to the remembered poster once the grid is there,
  // unless it has left the screen (a header tab) or an arrow has moved it (`arrowDrops`). The
  // first list to settle spends it: with no poster (an emptied Favourites, a failure, a cancel)
  // there is nothing to go to, and the next category's grid is not the one remembered.
  const settledList = list.s !== 'loading' && list.s !== 'none';
  // Back from the player on a film Next or Previous film opened (US-70 AC10): the grid lands on its
  // poster, once the shell has given the screen its saved focus (its effect runs after this one).
  useLayoutEffect(() => {
    if (!shown) return;
    const land = model.landing();
    if (land === null) return;
    void Promise.resolve().then(() => {
      const at = engine.focused.get();
      if (at !== null && !at.id.startsWith(`${scope}/`)) return;
      engine.focus(scoped(model.gridId.get()), { index: land });
    });
  }, [engine, scope, scoped, shown, model]);
  useLayoutEffect(() => {
    if (!restore.current || !settledList) return;
    restore.current = false;
    if (!shown) return;
    const at = engine.focused.get();
    if (at === null || at.id.startsWith(`${scope}/`)) engine.focus(scoped(gridId));
  }, [engine, scope, scoped, gridId, shown, settledList, restore]);
  const pillText = usePillText(mode === 'tv');
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) {
    return (
      <div class={styles.panelArea}>
        <Panel model={model} mode={mode} list={list} toRail={props.toRail} />
      </div>
    );
  }
  return (
    <div class={styles.gridArea}>
      <div class={styles.fill}>
        <VirtualGrid
          key={gridId}
          id={gridId}
          order={2}
          items={shown ? items : NO_ITEMS}
          loading={loading}
          itemKey={model.keyOf}
          Tile={Tile}
          Placeholder={PosterPlaceholder}
          label={{ labelledBy: titleId }}
          layout={
            tv?.TV_WALL ?? (touchLayout === null ? POSTER_GRID[mode] : TOUCH_GRIDS[touchLayout])
          }
          {...(painted === undefined ? {} : { painted })}
          entryIndex={() => model.entryIndex()}
          onScrolled={onScrolled}
          brisk={tv !== null}
          byHand={tv !== null}
          {...(pillText === undefined ? {} : { pillText })}
        />
      </div>
    </div>
  );
}

/** "412 of 2,000" (05 §4.7), where a held arrow races: the race needs it (virtual/DESIGN.md §17). */
function usePillText(wanted: boolean): ((position: number, total: number) => string) | undefined {
  const { t, format } = useTranslator();
  return useMemo(
    () =>
      wanted
        ? (position, total) => t('browse.position', format.number(position), format.number(total))
        : undefined,
    [wanted, t, format],
  );
}

/** The rail (TV, desktop): the visible categories, the selected one marked (05 §4.7). */
function Rail(props: {
  readonly model: BrowseModel;
  readonly mode: UiMode;
  readonly tv: TvBrowse | null;
}) {
  const { model, mode, tv } = props;
  const { t, dir } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const rail = useStore(model.rail);
  const Tile = useMemo(() => categoryTile(model), [model]);
  const label = t(WORDS[model.section.kind].categories);
  // Several accounts together have many hundreds of categories: a held arrow crosses them too (UI-21).
  const pillText = usePillText(tv !== null);
  const options = useCategoryOptions<BrowseEntry>((category) => model.hide(category));
  const press = useCategoryPress(
    (index) => {
      const category = rail.s === 'ready' ? rail.shown[index] : undefined;
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => options(category),
  );
  // OK selects at once and moves into the grid; its focus waits for the first poster, so the
  // focus stays on the rail while the category loads (05 §4.15.1).
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    const category =
      rail.s === 'ready' && at.index !== undefined ? rail.shown[at.index] : undefined;
    const enters = category !== undefined && tv?.railKey(model, category, event, dir) === true;
    if (event.action !== 'ok' && !enters) return undefined;
    if (event.phase === 'down' && category !== undefined) {
      model.select(category.id);
      engine.focus(scoped(model.gridId.get()));
    }
    return true;
  };
  return (
    <nav
      class={tv === null ? styles.rail : cx(tv.TV_PLACES.rail, tv.TV_PLACES.inGrid)}
      aria-label={label}
      {...press}
    >
      <div class={styles.fill}>
        <VirtualList
          id="rail"
          order={0}
          items={rail.s === 'ready' ? rail.shown : NO_CATEGORIES}
          loading={rail.s === 'loading'}
          itemKey={categoryKey}
          Tile={Tile}
          Placeholder={RowPlaceholder}
          label={label}
          layout={tv === null ? CATEGORY_LIST[mode] : tv.TV_CATEGORIES}
          entryIndex={() => selectedIndex(model)}
          onAction={onAction}
          brisk={tv !== null}
          byHand={tv !== null}
          {...(pillText === undefined ? {} : { pillText })}
        />
      </div>
    </nav>
  );
}

/** The panel in place of the whole screen: the categories didn't load, or none is shown. */
function RailPanel({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  const failing = useFailing(model.across);
  const words = WORDS[model.section.kind];
  if (rail.s === 'failed') {
    return (
      <div class={styles.panelArea}>
        <FromLine name={failing} />
        <AboutFailing across={model.across}>
          <AppErrorPanel
            id="panel"
            error={rail.error}
            title={t(words.failed)}
            on={{ retry: () => model.retry() }}
          />
        </AboutFailing>
      </div>
    );
  }
  if (rail.s === 'ready' && rail.shown.length === 0) {
    // Every category hidden (05 §4.15.2): the one action is Content languages.
    return (
      <div class={styles.panelArea}>
        {rail.total === 0 ? (
          <EmptyState text={t(words.none)} />
        ) : (
          <EmptyState
            text={t('browse.hidden')}
            action={{
              id: 'languages',
              label: t('browse.hidden.action'),
              icon: 'language',
              onPress: () => model.openLanguages(),
            }}
          />
        )}
      </div>
    );
  }
  return null;
}

/** Whether the rail can't be shown: it failed, or no category is left to show. */
function useRailGone(model: BrowseModel): boolean {
  const rail = useStore(model.rail);
  return rail.s === 'failed' || (rail.s === 'ready' && rail.shown.length === 0);
}

/** Where the focus enters the grid area: the grid, the panel, else the toolbar. */
function useMainEntry(model: BrowseModel): string | undefined {
  const list = useStore(model.list);
  const items = useStore(model.items);
  const gridId = useStore(model.gridId);
  if (list.s === 'ready' && items.length > 0) return gridId;
  if (list.s === 'failed' || list.s === 'cancelled') return 'panel';
  return undefined;
}

interface LayoutProps {
  readonly model: BrowseModel;
  readonly mode: UiMode;
  readonly restore: Restore;
  readonly tv: TvBrowse | null;
  /** All accounts with one alone taking part: whose films these are (05 §4.7); null: no line. */
  readonly from: string | null;
}

/** The accounts still being read and the ones left out, under the grid (US-69; 05 §4.6, §4.7). */
function GridFoot({ model }: { readonly model: BrowseModel }) {
  const list = useStore(model.list);
  return <Foot across={model.across} ready={list.s !== 'loading' && list.s !== 'none'} />;
}

interface ToolbarProps {
  readonly model: BrowseModel;
  readonly titleId: string;
  /** The TV's stage (UI-21): the wall's words stand in the title's place, and end before the choices. */
  readonly tv?: TvBrowse | null;
}

/** The toolbar on one line (05 §4.7): the title, whose films these are, Sort ▾ and ⋯. */
function Toolbar({ model, titleId, tv = null }: ToolbarProps) {
  const category = useStore(model.selected);
  const source = useSource(model);
  const plain = cx(styles.toolbar, model.across !== undefined && styles.shared);
  return (
    <div class={tv === null ? plain : tv.TV_PLACES.tools}>
      <Title model={model} titleId={titleId} hidden={tv !== null} />
      {tv !== null && <tv.BrowseWall model={model} />}
      {category !== null && (
        <FocusZone
          id="toolbar"
          layout="row"
          order={0}
          class={cx(styles.tools, tv?.TV_PLACES.choices)}
        >
          {source?.named === true && (
            <div class={styles.sourceCell}>
              <Source model={model} source={source} />
            </div>
          )}
          <SortSelect model={model} />
          {model.canHide(category) && (
            <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
          )}
        </FocusZone>
      )}
    </div>
  );
}

/**
 * Under All accounts in a desktop window too narrow for one line: the title and ⋯, then the source
 * and Sort ▾. Both lines are there for every entry, so the grid stays in place along the rail. Up
 * from the grid is the second line, then ⋯.
 */
function TwoLineToolbar({ model, titleId }: ToolbarProps) {
  const category = useStore(model.selected);
  const source = useSourceLine(model);
  return (
    <FocusZone
      id="toolbar"
      layout="column"
      order={0}
      defaultChild="choices"
      class={styles.twoLines}
    >
      <div class={cx(styles.titleLine, styles.shared)}>
        <Title model={model} titleId={titleId} />
        <FocusZone id="head" layout="row" order={0} class={styles.moreSlot}>
          {model.canHide(category) && category !== null && (
            <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
          )}
        </FocusZone>
      </div>
      <FocusZone id="choices" layout="row" order={1} class={styles.choicesLine}>
        {source !== null && (
          <div class={styles.sourceCell}>
            <Source model={model} source={source} />
          </div>
        )}
        {category !== null && (
          <div class={styles.sortSlot}>
            <SortSelect model={model} />
          </div>
        )}
      </FocusZone>
    </FocusZone>
  );
}

/** TV and desktop: the rail beside the toolbar, the info line (TV) and the grid. */
function PanedBrowse({ model, mode, restore, tv, from }: LayoutProps) {
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const oneLine = useMediaQuery(mode === 'desktop' ? ONE_LINE_QUERY : null, true);
  const Bar = oneLine || model.across === undefined ? Toolbar : TwoLineToolbar;
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const toRail = (): void => engine.focus(scoped('rail'));
  useStage(tv === null || gone ? null : { tableTop: 270 });
  if (gone) {
    return (
      <div class={styles.page}>
        <FromLine name={from} />
        <RailPanel model={model} />
      </div>
    );
  }
  const place = tv?.TV_PLACES;
  return (
    <div class={place === undefined ? styles.page : place.page}>
      {tv !== null && <tv.BrowseStage model={model} />}
      <FocusZone
        id="page"
        layout="row"
        defaultChild={model.start === 'grid' && entry !== undefined ? 'main' : 'rail'}
        onAction={arrowDrops(restore)}
        class={place === undefined ? styles.panes : undefined}
      >
        <Rail model={model} mode={mode} tv={tv} />
        <section
          class={place === undefined ? styles.main : cx(place.main, place.inGrid)}
          aria-labelledby={titleId}
        >
          <FocusZone
            id="main"
            layout="column"
            rememberLast={false}
            {...(entry === undefined ? {} : { defaultChild: entry })}
            class={styles.mainZone}
          >
            <FromLine name={from} />
            <Bar model={model} titleId={titleId} tv={tv} />
            <StatusLine model={model} info={mode === 'tv' && tv === null} />
            <GridArea
              model={model}
              mode={mode}
              tv={tv}
              titleId={titleId}
              toRail={toRail}
              restore={restore}
            />
            <GridFoot model={model} />
          </FocusZone>
        </section>
      </FocusZone>
    </div>
  );
}

/** The phone's category sheet (05 §4.7): the categories, the selected one first in focus. */
function CategorySheet(props: {
  readonly model: BrowseModel;
  readonly mode: UiMode;
  readonly close: () => void;
}) {
  const { model, mode, close } = props;
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  const Tile = useMemo(() => categoryTile(model, close), [model, close]);
  const shown = rail.s === 'ready' ? rail.shown : NO_CATEGORIES;
  const title = t(WORDS[model.section.kind].categories);
  // A category's options (05 §5.8): the sheet closes first, so the menu has the screen to itself.
  const options = useCategoryOptions<BrowseEntry>((category) => model.hide(category));
  const press = useCategoryPress(
    (index) => {
      const category = shown[index];
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => {
      close();
      options(category);
    },
  );
  // As tall as its rows, at most 60% of the screen: the virtualiser needs a set size.
  const layout = CATEGORY_LIST[mode];
  const rows = shown.length * (layout.tileSize + layout.gap) - layout.gap;
  const tall = Math.max(0, rows) + layout.padding.start + layout.padding.end;
  return (
    <Sheet
      id={CATEGORY_SHEET}
      titleId={`${CATEGORY_SHEET}-title`}
      title={title}
      onClose={close}
      defaultChild={`${CATEGORY_SHEET}.list`}
    >
      <div
        class={styles.sheetList}
        style={{ blockSize: `min(60vh, ${String(tall / 16)}rem)` }}
        {...press}
      >
        <div class={styles.fill}>
          <VirtualList
            id={`${CATEGORY_SHEET}.list`}
            items={shown}
            itemKey={categoryKey}
            Tile={Tile}
            label={title}
            layout={layout}
            entryIndex={() => selectedIndex(model)}
          />
        </div>
      </div>
    </Sheet>
  );
}

/** Touch, and narrow desktop windows: Category ▾ and Sort ▾ over the grid (05 §4.7 phone). */
function CompactBrowse({ model, mode, restore, from }: Omit<LayoutProps, 'tv'>) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const { scoped } = useFocusEngine();
  const titleId = scoped('title');
  const category = useStore(model.selected);
  const source = useSourceLine(model);
  const nameOf = useCategoryName();
  const count = useCount(model);
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The phone's Category ▾ shows the category alone (05 §4.7 phone: "[ Action ▾ ]"); its name
  // still says "Category: Action".
  const phone = useTouchLayout(mode) === 'phone';
  if (gone) {
    return (
      <div class={styles.page}>
        <FromLine name={from} />
        <RailPanel model={model} />
      </div>
    );
  }
  const openSheet = (): void => {
    setSheetOpen(true);
    overlays.openDialog({
      labelledBy: `${CATEGORY_SHEET}-title`,
      onClose: () => setSheetOpen(false),
      render: (close) => <CategorySheet model={model} mode={mode} close={close} />,
    });
  };
  return (
    <div class={styles.page}>
      <FocusZone
        id="page"
        layout="column"
        {...(model.start === 'grid' && entry !== undefined ? { defaultChild: entry } : {})}
        onAction={arrowDrops(restore)}
        class={styles.mainZone}
      >
        <h1 id={titleId} class={visuallyHidden}>
          {category === null ? t(WORDS[model.section.kind].tab) : nameOf(category)}
          {count !== null && ` · ${count}`}
        </h1>
        <FromLine name={from} />
        {category !== null && (
          <FocusZone id="toolbar" layout="column" order={0} class={styles.compactBar}>
            {/* ⋯ ends the Category ▾ line (05 §4.6, §4.7 phone frames), so the count and Sort ▾
                keep their line's room; the provider's name is cut when that line runs short
                (US-63b review). */}
            <FocusZone id="head" layout="row" order={CATEGORY_ORDER} class={styles.categorySlot}>
              <Select
                id="category"
                label={t('browse.category')}
                value={nameOf(category)}
                expanded={sheetOpen}
                onOpen={openSheet}
                truncate
                labelHidden={phone}
              />
              {model.canHide(category) && (
                <div class={styles.moreSlot}>
                  <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
                </div>
              )}
            </FocusZone>
            <div class={cx(styles.countRow, source !== null && styles.withSource)}>
              {source !== null && (
                <div class={styles.sourceSlot}>
                  <Source model={model} source={source} />
                </div>
              )}
              <p class={styles.countLine}>{count}</p>
              <div class={styles.sortSlot}>
                <SortSelect model={model} />
              </div>
            </div>
          </FocusZone>
        )}
        <StatusLine model={model} info={false} />
        <GridArea
          model={model}
          mode={mode}
          titleId={titleId}
          toRail={() => model.back()}
          restore={restore}
        />
        <GridFoot model={model} />
      </FocusZone>
    </div>
  );
}

/** One model's screen. */
function BrowseBody(props: Pick<LayoutProps, 'model' | 'from' | 'tv'>): VNode {
  const { model, from } = props;
  // A switch (US-15) or a resize renders the other layout on the same model: the category, the
  // order and the list stay.
  const mode = useUiMode();
  const tv = mode === 'tv' ? props.tv : null;
  const railFits = useMediaQuery(RAIL_QUERY, true);
  useFocusFollow(model, tv);
  const restore = useRef(model.start === 'grid');
  const compact = mode === 'touch' || (mode === 'desktop' && !railFits);
  return compact ? (
    <CompactBrowse model={model} mode={mode} restore={restore} from={from} />
  ) : (
    <PanedBrowse model={model} mode={mode} restore={restore} tv={tv} from={from} />
  );
}

/** The accounts together, or the account in use's: another model is another screen (US-69). */
function BrowseView({
  model,
  tv,
}: ScreenProps<BrowseHost> & { readonly tv: TvBrowse | null }): VNode {
  const browse = useStore(model.browse);
  const from = useStore(model.from);
  const key = browse.across === undefined ? 'one' : 'together';
  return <BrowseBody key={key} model={browse} from={from} tv={tv} />;
}

/** S11 for one section of one feature instance. `tv`: the TV's half (./tv-screen.ts), where it was asked for. */
export function browseScreen(
  shared: BrowseShared,
  section: BrowseSection,
  tv: TvBrowse | null = null,
): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createBrowseHost(ctx, shared, section, params),
    View: (props) => <BrowseView {...props} tv={tv} />,
  });
}
