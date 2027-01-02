// What the two looks of Movies and Series share (US-26, US-32, US-69; 05 §4.7, §4.14, §4.15): the TV's
// (./browse-screen.tsx) and the page of the phone, the Fold and the laptop (./page-browse.tsx). A poster,
// the words of a count and of what loads, the lines and panels in the grid's place, Sort ▾, and the rules
// that read the focus. The panels' and lines' own look is Live TV's (../live/live.module.css).
import type { GroupNote, LibraryBadge, ReadingState } from '@salon/core/app';
import type { ItemSummary, SortOrder } from '@salon/core/domain';
import { writable, type InputEvent, type ReadableStore } from '@salon/core/ports';
import { isArrow, type ActionResult } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { PosterCard } from '../../components/cards.tsx';
import { OptionsMenu, Select } from '../../components/choice.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { ChoiceRow } from '../../shell/stage/types.ts';
import { useCategoryChoices } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { TileProps } from '../../virtual/types.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { Foot } from '../live/foot.tsx';
import { AboutFailing, FromLine, useFailing } from '../live/from.tsx';
import { useCategoryName } from '../live/entries.ts';
import { useKeptPlace } from '../live/kept-place.ts';
import { isFavourites, LANGUAGES } from '../live/lists.ts';
import { OtherWay, SilentRail } from '../live/rail-panel.tsx';
import styles from '../live/live.module.css';
import { SalonFoot, useSalonLines } from '../live/salon-foot.tsx';
import type { BrowseModel, ListState, TitleNote } from './browse-view.ts';
import { markerOf } from './markers.ts';
import { sourceName, useSource } from './source.tsx';
import type { BrowseKind } from './types.ts';

export { useRailGone } from '../live/rail-panel.tsx';

const SORT_MENU = 'browse-sort';
const NO_READING: ReadableStore<ReadingState | null> = writable(null);
const NO_NOTES: ReadableStore<readonly GroupNote[]> = writable([]);
const ALWAYS: ReadableStore<boolean> = writable(true);

/** The words that name the kind: films (US-26), series (US-32). */
export const WORDS = {
  movie: {
    tab: 'header.tab.movies',
    categories: 'browse.movie.categories',
    count: 'browse.movie.count',
    none: 'browse.movie.none',
    failed: 'browse.movie.failed',
    noFavourites: 'browse.movie.favourites.empty',
    tooMany: 'browse.movie.many',
    over: 'browse.movie.over',
  },
  series: {
    tab: 'header.tab.series',
    categories: 'browse.series.categories',
    count: 'browse.series.count',
    none: 'browse.series.none',
    failed: 'browse.series.failed',
    noFavourites: 'browse.series.favourites.empty',
    tooMany: 'browse.series.many',
    over: 'browse.series.over',
  },
} as const satisfies Readonly<Record<BrowseKind, Readonly<Record<string, MessageKey>>>>;

/** The four orders and their names (US-26 AC3), in the menu's order. */
const ORDER_NAME = {
  provider: 'browse.sort.provider',
  added: 'browse.sort.added',
  'a-z': 'browse.sort.az',
  rating: 'browse.sort.rating',
} as const satisfies Readonly<Record<SortOrder, MessageKey>>;
const ORDERS = Object.keys(ORDER_NAME) as SortOrder[];

/**
 * A later visit's focus restore (05 §4.7), one per visit (a layout switch doesn't arm it again):
 * armed while the focus is still to go to the remembered poster.
 */
export interface Restore {
  current: boolean;
}

/**
 * The page zone's key watch: an arrow inside the screen before the remembered grid is there means
 * the household has moved on, so the restore is dropped (the key itself goes on as usual).
 */
export function arrowDrops(restore: Restore): (event: InputEvent) => ActionResult {
  return (event) => {
    if (isArrow(event.action) && event.phase !== 'up') restore.current = false;
    return undefined;
  };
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
export function posterTile(model: BrowseModel) {
  return function PosterTile({ item, control }: TileProps<ItemSummary>) {
    const marker = markerOf(useBadge(model, item));
    const chips = useStore(model.chips);
    return (
      <PosterCard
        control={control}
        title={item.title}
        {...(item.year === undefined ? {} : { year: String(item.year) })}
        {...(item.image === undefined ? {} : { art: item.image })}
        chips={chips.card(item)}
        {...marker}
        onSelect={() => model.open(item)}
      />
    );
  };
}

/**
 * The focus rules that read the engine (05 §4.7, §5.4): the rail's focus selects its category
 * after 350 ms, or `waitMs` (on the TV: shell/tv/rail.ts), and the grid's focus is remembered per category.
 */
export function useFocusFollow(model: BrowseModel, waitMs?: number): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(
    () =>
      engine.focused.subscribe((target) => {
        const index = target?.index;
        const rail = model.rail.get();
        if (target?.id === scoped('rail') && index !== undefined && rail.s === 'ready') {
          model.focusCategory(rail.shown[index]?.id ?? null, waitMs);
          return;
        }
        model.focusCategory(null);
        if (target?.id === scoped(model.gridId.get()) && index !== undefined) {
          model.remember(model.items.get()[index] ?? null);
        }
      }),
    [engine, scoped, model, waitMs],
  );
}

/** Whether Sort is there: not while an entry of Salon's own still gets cards (US-72). */
export const useCanSort = (model: BrowseModel): boolean => useStore(model.canSort ?? ALWAYS);

/** An order's name: the one that Salon's own entries come in isn't a provider's. */
const orderName = (model: BrowseModel, order: SortOrder) =>
  order === 'provider' && model.across?.salon !== undefined
    ? 'browse.salon.order'
    : ORDER_NAME[order];

/** The four orders by their names; `chosen` applies one, and says in a toast when it couldn't be saved. */
function useOrders(model: BrowseModel): {
  readonly names: readonly (readonly [SortOrder, string])[];
  readonly choose: (order: string) => void;
} {
  const { t } = useTranslator();
  const { overlays } = useApp();
  return {
    names: ORDERS.map((order) => [order, t(orderName(model, order))]),
    choose: (order) => {
      model.chooseOrder(order as SortOrder).catch(() => {
        overlays.showToast({ text: t('browse.sort.unsaved') });
      });
    },
  };
}

/** Sort ▾ on the laptop: its menu stands in the middle (05 §8.2 Select → OptionsMenu). */
export function SortSelect({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const order = useStore(model.order);
  const { names, choose } = useOrders(model);
  const [expanded, setExpanded] = useState(false);
  const open = (): void => {
    setExpanded(true);
    overlays.openDialog({
      labelledBy: `${SORT_MENU}-title`,
      onClose: () => setExpanded(false),
      render: (close) => (
        <OptionsMenu
          id={SORT_MENU}
          title={t('browse.sort.title')}
          options={names.map(([key, label]) => ({ key, label }))}
          chosen={model.order.get()}
          onChoose={(key) => {
            close();
            choose(key);
          }}
        />
      ),
    });
  };
  return (
    <Select
      id="sort"
      label={t('browse.sort')}
      value={t(orderName(model, order))}
      expanded={expanded}
      onOpen={open}
    />
  );
}

/** Nothing more comes to the grid: not while an entry of Salon's own is still read (US-72). */
export function isWhole({ across }: BrowseModel): boolean {
  const reading = across?.salon?.reading.get() ?? null;
  return (
    reading === null ||
    (reading.isWhole ?? (reading.rest === 'none' && reading.read === reading.lists))
  );
}

/** "1,240 films"; "1,240 films and more" while an entry of Salon's own isn't whole (US-72). */
export function countOf(
  t: ReturnType<typeof useTranslator>['t'],
  model: BrowseModel,
  count: number,
): string {
  const here = t(WORDS[model.section.kind].count, count);
  return isWhole(model) || count === 0 ? here : t('live.salon.count.more', here);
}

/** The number of titles, once the list is there. */
export function useCount(model: BrowseModel): string | null {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const items = useStore(model.items);
  useStore(model.across?.salon?.reading ?? NO_READING);
  return list.s === 'ready' ? countOf(t, model, items.length) : null;
}

/** The open category's name as a line of the interface shows it; the section's until one is open. */
export function useOpenName(model: BrowseModel): string {
  const { t } = useTranslator();
  const nameOf = useCategoryName();
  const category = useStore(model.selected);
  return category === null ? t(WORDS[model.section.kind].tab) : isolate(nameOf(category));
}

/**
 * From, Sort and Hide, headed by the category and its number of titles (J3): the TV's
 * accounts' sheet, and the title line's ⋯ on touch.
 */
export function useChoices(model: BrowseModel, on = true): void {
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const source = useSource(model);
  const heading = useOpenName(model);
  const count = useCount(model);
  const order = useStore(model.order);
  const { names, choose } = useOrders(model);
  const canSort = useCanSort(model);
  const rows: ChoiceRow[] = [];
  if (source !== null && source.choices.length > 0) {
    rows.push({
      id: 'from',
      label: t('browse.source'),
      value: sourceName(t, source),
      options: source.choices.map((each, i) => ({
        id: String(i),
        label: sourceName(t, each),
        chosen: each.shown,
      })),
      onChoose: (id) => {
        const chosen = source.choices[Number(id)];
        if (chosen !== undefined) model.across?.show(chosen);
      },
    });
  }
  if (canSort) {
    rows.push({
      id: 'sort',
      label: t('browse.sort.title'),
      value: names.find(([id]) => id === order)?.[1] ?? '',
      options: names.map(([id, label]) => ({ id, label, chosen: id === order })),
      onChoose: (id) => {
        if (id !== undefined) choose(id);
      },
    });
  }
  if (category !== null && model.canHide(category)) {
    rows.push({
      id: 'hide',
      label: t('languages.options.hide'),
      onChoose: () => model.hide(category),
    });
  }
  useCategoryChoices(
    on && category !== null ? { heading, ...(count === null ? {} : { note: count }), rows } : null,
  );
}

/**
 * "From: Backup", under the title on touch and at the end of the wall's line on the TV (05 §4.7): only when
 * the grid isn't the account in use's, or its source failed. It changes with the grid and never before: while another list loads, the last words stay.
 * `from`: All accounts with one alone taking part, for as long as the screen is open.
 */
export function useWhose(model: BrowseModel, from: string | null): string | null {
  const { t } = useTranslator();
  const source = useSource(model);
  const list = useStore(model.list);
  const said = useRef<string | null>(null);
  if (list.s !== 'loading' && list.s !== 'none') {
    said.current =
      source !== null && (source.other || list.s === 'failed')
        ? `${t('components.select.label', t('browse.source'))} ${isolate(sourceName(t, source))}`
        : null;
  }
  return from === null ? said.current : t('live.from', from);
}

/**
 * "Loading the categories…", "Loading Action…", "Loading Action from “Backup”…"; `beside` the category's name, on
 * the TV's wall, without it. Null when nothing loads.
 */
export function useLoadingWords(model: BrowseModel, beside = false): string | null {
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  const list = useStore(model.list);
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  const source = useSource(model);
  if (rail.s === 'loading') return t('browse.loading.categories');
  if (list.s !== 'loading' || category === null) return null;
  if (beside) {
    return source?.other === true
      ? t('browse.loading.here.from', sourceName(t, source))
      : t('browse.loading.here');
  }
  return source?.other === true
    ? t('browse.loading.from', nameOf(category), sourceName(t, source))
    : t('browse.loading', nameOf(category));
}

/**
 * The line above the grid: "Loading the categories…" or "Loading Action…" (the kit's line shows
 * itself after 500 ms), after 8 s "The provider is slow to answer." and Cancel (05 §4.15.1).
 * Nothing otherwise.
 */
export function StatusLine({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const loading = useLoadingWords(model);
  if (list.s === 'loading' && list.slow) {
    return (
      <FocusZone id="slow" layout="row" order={1} class={cx(styles.status, styles.slow)}>
        <p class={cx(styles.slowText, UTILITY_CLASSES.secondary)} role="status">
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
  if (loading === null) return null;
  return (
    <div class={styles.status}>
      <LoadingLine text={loading} />
    </div>
  );
}

interface PanelProps {
  readonly model: BrowseModel;
  readonly list: ListState;
  /** The byte guard's Back: the categories, or the screen's own where none stands beside the grid. */
  readonly toRail: () => void;
}

/** The panel in place of the grid (05 §4.14.1): the error table's words and actions, and Details. */
export function Panel(props: PanelProps) {
  return (
    <div class={styles.panelArea}>
      <PanelWords {...props} />
    </div>
  );
}

/** The empty state's Try again, when an account is missing from what came. */
const EMPTY_RETRY = 'retry';

/** An entry of Salon's own is without an account's titles: trying again may bring some. */
function useWithout(model: BrowseModel): boolean {
  const notes = useStore(model.across?.notes ?? NO_NOTES);
  return model.across?.salon !== undefined && notes.length > 0;
}

/** Nothing in an entry of Salon's own; a year is named. */
function SalonEmpty({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const id = useStore(model.selected)?.id ?? '';
  const isWithout = useWithout(model);
  // What the rail by language says of it changes with its answers.
  useStore(model.across?.salon?.reading ?? NO_READING);
  const year = /^movie\/[^/]+\/(\d{4})$/.exec(id)?.[1];
  const retry = { id: EMPTY_RETRY, label: t('browse.retry'), onPress: () => model.retry() };
  return (
    <EmptyState
      text={
        model.origins?.missing('empty') ??
        (year === undefined ? t('browse.salon.empty') : t('browse.salon.empty.year', year))
      }
      {...(isWithout ? { action: retry } : {})}
    />
  );
}

function PanelWords(props: PanelProps) {
  const { t } = useTranslator();
  const { model, list } = props;
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  const source = useSource(model);
  if (list.s === 'ready') {
    if (model.across?.salon !== undefined && !isFavourites(category)) {
      return <SalonEmpty model={model} />;
    }
    const words = WORDS[model.section.kind];
    return <EmptyState text={t(isFavourites(category) ? words.noFavourites : 'browse.empty')} />;
  }
  if (list.s !== 'failed' && list.s !== 'cancelled') return null;
  const name = category === null ? '' : nameOf(category);
  // Under All accounts, whose category it is.
  const title =
    source === null
      ? t('browse.failed', name)
      : t('browse.failed.from', name, sourceName(t, source));
  const retry = () => model.retry();
  // The home server alone makes some of Salon's own (US-72): the error table speaks of the search.
  const isAway =
    list.s === 'failed' &&
    list.error.code === 'COMPANION_UNAVAILABLE' &&
    model.across?.salon !== undefined;
  if (list.s === 'cancelled' || isAway) {
    // The user stopped a slow load (05 §4.15.1): not an error, so not the error table's.
    return (
      <ErrorPanel
        id="panel"
        icon="info"
        alert={isAway}
        title={title}
        sentence={
          (isAway ? model.origins?.missing('away') : undefined) ??
          t(isAway ? 'browse.salon.away' : 'browse.failed.cancelled')
        }
        actions={[{ id: 'retry', label: t('browse.retry'), onPress: retry }]}
      />
    );
  }
  // The error table's words (US-51a): "Couldn't load ‹Action›" where the condition lets the
  // category name itself; the byte guard's Back (US-26 AC5) goes to the categories, where another
  // one can be chosen; a page without them beside the grid gives the screen's own Back (05 §5.2 row 9:
  // Home).
  return (
    <AboutFailing across={model.across}>
      <AppErrorPanel
        id="panel"
        error={list.error}
        title={title}
        on={{ retry, back: props.toRail }}
      />
    </AboutFailing>
  );
}

/**
 * The grid's focus when its posters are there: on a later visit the remembered one (05 §4.7), unless the
 * focus has left the screen (a header tab) or an arrow has moved it (`arrowDrops`). The first list to
 * settle spends it: with no poster (an emptied Favourites, a failure, a cancel) there is nothing to go to,
 * and the next category's grid is not the one remembered. Back from the player on a film Next or Previous
 * film opened (US-70 AC10): on its poster.
 */
export function useGridFocus(model: BrowseModel, restore: Restore, shown: boolean): void {
  const { engine, scope, scoped } = useFocusEngine();
  const list = useStore(model.list);
  const gridId = useStore(model.gridId);
  const settledList = list.s !== 'loading' && list.s !== 'none';
  // Once the shell has given the screen its saved focus (its effect runs after this one).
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
    // The languages stand in the rail's place: somebody chooses there.
    if (at?.id === scoped(LANGUAGES)) return;
    if (at === null || at.id.startsWith(`${scope}/`)) engine.focus(scoped(gridId));
  }, [engine, scope, scoped, gridId, shown, settledList, restore]);
}

/** The panel in place of the whole screen, with the way to the other list when there are two (US-72). */
export function RailPanel({ model }: { readonly model: BrowseModel }) {
  return (
    <OtherWay model={model}>
      <RailWords model={model} />
    </OtherWay>
  );
}

/** The categories didn't load, their accounts are silent, or none is shown. */
function RailWords({ model }: { readonly model: BrowseModel }) {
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
  if (rail.s === 'loading') return <SilentRail model={model} />;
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

/** Where the focus enters the grid area: the grid, the panel, else nowhere yet. */
export function useMainEntry(model: BrowseModel): string | undefined {
  const list = useStore(model.list);
  const items = useStore(model.items);
  const gridId = useStore(model.gridId);
  const isWithout = useWithout(model);
  if (list.s === 'ready' && items.length > 0) return gridId;
  if (list.s === 'ready' && isWithout) return EMPTY_RETRY;
  if (list.s === 'failed' || list.s === 'cancelled') return 'panel';
  return undefined;
}

/** What the foot says of an entry of Salon's own (US-72), a line each; null: the other lists' foot. */
export function useGridLines(model: BrowseModel): readonly string[] | null {
  const count = useStore(model.items).length;
  const lines = useSalonLines(model.across, count, WORDS[model.section.kind].over);
  return model.across?.salon === undefined ? null : lines;
}

/** An entry of Salon's own can go to loading and back: the focus comes back to its poster. */
export function useGridPlace(model: BrowseModel, shown: boolean): void {
  const grid = useMemo(
    () => ({
      list: model.list,
      listId: model.gridId,
      channels: model.items,
      keyOf: (item: ItemSummary) => model.keyOf(item),
      entryIndex: () => model.entryIndex(),
    }),
    [model],
  );
  useKeptPlace(grid, shown);
}

/** The accounts still being read and the ones left out, under the grid (US-69; 05 §4.6, §4.7). */
export function GridFoot({ model }: { readonly model: BrowseModel }) {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const lines = useGridLines(model);
  const last = model.foot === undefined ? [] : [model.foot()];
  if (lines !== null || last.length > 0) {
    return <SalonFoot lines={[...(list.s === 'ready' ? (lines ?? []) : []), ...last]} />;
  }
  return (
    <Foot
      across={model.across}
      ready={list.s !== 'loading' && list.s !== 'none'}
      say={({ tooMany }: TitleNote, name) =>
        tooMany === true ? t(WORDS[model.section.kind].tooMany, name) : undefined
      }
    />
  );
}
