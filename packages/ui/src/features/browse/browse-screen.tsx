// Movies and Series on the TV (S11; US-26, US-32; 05 §3.2, §4.7, §5.4): the look of the screen with the
// remote. The phone, the Fold and the laptop have ./page-browse.tsx; the models, the rules of the focus,
// the lines and the panels are the same (./rules.tsx).
// - The category rail at the inline start; the wall's words, with Sort ▾ and ⋯ at their end, and the poster
//   grid beside it. The rail selects on focus once the key is up; Right or OK moves into the grid; toward
//   the inline start from column 1 returns to the rail on the selected category; Up from the grid's first
//   row reaches the choices, then the tabs. Its painted posters, its rail's rest and the wall that says the
//   title in focus are ./tv-browse.tsx's (UI-21).
// - Panels and loading lines are 05 §4.14's and §4.15's, inside the grid area: the rail stays usable the
//   whole time. ★ Favourites (US-39) heads the rail while it has items.
// - Under All accounts (US-69; ADR-0020 §11) the rail is every account's: whose list the grid shows, and
//   the switch to another's, stand before Sort ▾ (./source.tsx).
// The choices move to the accounts' side sheet later (J3; docs/briefs/UI-15.md).
import type { ItemSummary } from '@salon/core/domain';
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useMemo, useRef } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { CategoryRow, RowSkeleton } from '../../components/rows.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useImagePipeline } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualGrid } from '../../virtual/virtual-grid.tsx';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import {
  CategoryOptionsButton,
  useCategoryOptions,
  useCategoryPress,
} from '../languages/category-options.tsx';
import { FromLine } from '../live/from.tsx';
import { isFavourites } from '../live/lists.ts';
import { entryKey, selectedIn, useCategoryName } from '../live/entries.ts';
import { useSwitched, useSwitchedFocus } from '../live/switched.ts';
import type { BrowseHost } from './browse-host.ts';
import type { BrowseEntry, BrowseModel } from './browse-view.ts';
import styles from './browse.module.css';
import {
  arrowDrops,
  GridFoot,
  Panel,
  posterTile,
  RailPanel,
  SortSelect,
  StatusLine,
  useCanSort,
  useCount,
  useFocusFollow,
  useGridFocus,
  useGridPlace,
  useMainEntry,
  useOpenName,
  useRailGone,
  WORDS,
  type Restore,
} from './rules.tsx';
import { Source, useSource } from './source.tsx';
import { useStill } from './still.ts';
import {
  BrowseWall,
  posters,
  RAIL_STEP_MS,
  railKey,
  TV_CATEGORIES,
  TV_PLACES,
  TV_WALL,
  WallPlaceholder,
} from './tv-browse.tsx';

const NO_CATEGORIES: readonly BrowseEntry[] = [];
const NO_ITEMS: readonly ItemSummary[] = [];

function RowPlaceholder() {
  return <RowSkeleton />;
}

/** A category of the rail. */
function categoryTile(model: BrowseModel) {
  return function CategoryTile({ item, control }: TileProps<BrowseEntry>) {
    const selected = useStore(model.selected);
    const nameOf = useCategoryName(true);
    return (
      <CategoryRow
        control={control}
        name={nameOf(item)}
        {...(isFavourites(item) ? { icon: 'star-filled' as const } : {})}
        selected={selected?.id === item.id}
        under={item.salon?.isUnder === true}
        onSelect={() => model.select(item.id)}
      />
    );
  };
}

/**
 * The grid area: the grid (placeholders while it loads), or the panel. The grid is keyed by its
 * focus ID, one per category and order, so each starts at its own place (UI-04 DESIGN.md §5).
 */
function GridArea(props: {
  readonly model: BrowseModel;
  readonly titleId: string;
  readonly toRail: () => void;
  readonly restore: Restore;
}) {
  const { model, titleId, restore } = props;
  const app = useApp();
  const images = useImagePipeline();
  const translator = useTranslator();
  const list = useStore(model.list);
  const items = useStore(model.items);
  const gridId = useStore(model.gridId);
  const Tile = useMemo(() => posterTile(model), [model]);
  const painted = useMemo(
    () => posters(model, { app, images, translator }),
    [model, app, images, translator],
  );
  const shown = list.s === 'ready' && items.length > 0;
  useGridFocus(model, restore, shown);
  useGridPlace(model, shown);
  const still = useStill(model, items, gridId, true);
  const pillText = usePillText();
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) return <Panel model={model} list={list} toRail={props.toRail} />;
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
          Placeholder={WallPlaceholder}
          label={{ labelledBy: titleId }}
          layout={TV_WALL}
          painted={painted}
          entryIndex={() => model.entryIndex()}
          {...still.grid}
          brisk
          byHand
          pillText={pillText}
        />
      </div>
    </div>
  );
}

/** "412 of 2,000" (05 §4.7), where a held arrow races: the race needs it (virtual/DESIGN.md §17). */
function usePillText(): (position: number, total: number) => string {
  const { t, format } = useTranslator();
  return useMemo(
    () => (position, total) => t('browse.position', format.number(position), format.number(total)),
    [t, format],
  );
}

/** The rail: the visible categories, the selected one marked (05 §4.7). */
function Rail({ model }: { readonly model: BrowseModel }) {
  const { t, dir } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const rail = useStore(model.rail);
  const shown = rail.s === 'ready' ? rail.shown : NO_CATEGORIES;
  const Tile = useMemo(() => categoryTile(model), [model]);
  const label = t(WORDS[model.section.kind].categories);
  // Several accounts together have many hundreds of categories: a held arrow crosses them too (UI-21).
  const pillText = usePillText();
  const options = useCategoryOptions<BrowseEntry>(
    (category) => model.hide(category),
    useCategoryName(),
  );
  const press = useCategoryPress(
    (index) => {
      const category = shown[index];
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => options(category),
  );
  // OK selects at once and moves into the grid; its focus waits for the first poster, so the
  // focus stays on the rail while the category loads (05 §4.15.1).
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    const category = at.index === undefined ? undefined : shown[at.index];
    // Right on the way to the other list goes into the posters that are there.
    const isWay = category?.salon?.isWay === true;
    const enters = category !== undefined && !isWay && railKey(model, category, event, dir);
    if (event.action !== 'ok' && !enters) return undefined;
    if (event.phase === 'down' && category !== undefined) {
      model.select(category.id);
      // Another list is another screen, which takes the focus itself (../live/switched.ts).
      if (!isWay) engine.focus(scoped(model.gridId.get()));
    }
    return true;
  };
  return (
    <nav class={cx(TV_PLACES.rail, TV_PLACES.inGrid)} aria-label={label} {...press}>
      <div class={styles.fill}>
        <VirtualList
          id="rail"
          order={0}
          items={shown}
          loading={rail.s === 'loading'}
          itemKey={entryKey}
          Tile={Tile}
          Placeholder={RowPlaceholder}
          label={label}
          layout={TV_CATEGORIES}
          entryIndex={() => selectedIn(model, shown)}
          onAction={onAction}
          brisk
          byHand
          pillText={pillText}
        />
      </div>
    </nav>
  );
}

/** The wall's line (05 §4.7): its words, then whose films these are, Sort ▾ and ⋯. */
function Toolbar(props: { readonly model: BrowseModel; readonly titleId: string }) {
  const { model, titleId } = props;
  const category = useStore(model.selected);
  const source = useSource(model);
  const name = useOpenName(model);
  const count = useCount(model);
  const canSort = useCanSort(model);
  const nameOf = useCategoryName();
  return (
    <div class={TV_PLACES.tools}>
      <h1 id={titleId} class={UTILITY_CLASSES.visuallyHidden}>
        {count === null ? name : `${name} · ${count}`}
      </h1>
      <BrowseWall model={model} />
      {category !== null && (
        <FocusZone id="toolbar" layout="row" order={0} class={cx(styles.tools, TV_PLACES.choices)}>
          {source !== null && <Source model={model} source={source} />}
          {canSort && <SortSelect model={model} />}
          {model.canHide(category) && (
            <CategoryOptionsButton
              category={category}
              hide={(c) => model.hide(c)}
              nameOf={nameOf}
            />
          )}
        </FocusZone>
      )}
    </div>
  );
}

function Paned(props: {
  readonly model: BrowseModel;
  /** All accounts with one alone taking part: whose films these are (05 §4.7); null: no line. */
  readonly from: string | null;
  readonly switched: boolean;
}) {
  const { model, from } = props;
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const list = useStore(model.list);
  const restore = useRef(model.start === 'grid');
  // The slow line's Cancel, while it is all the column has to offer (05 §4.15.1).
  const into = entry ?? (list.s === 'loading' && list.slow ? 'slow' : undefined);
  useFocusFollow(model, RAIL_STEP_MS);
  useSwitchedFocus(props.switched, entry, gone);
  useStage(gone ? null : { tableTop: 270 });
  if (gone) {
    return (
      <div class={styles.page}>
        <FromLine name={from} />
        <RailPanel model={model} />
      </div>
    );
  }
  return (
    <div class={TV_PLACES.page}>
      <FocusZone
        id="page"
        layout="row"
        defaultChild={model.start === 'grid' && entry !== undefined ? 'main' : 'rail'}
        onAction={arrowDrops(restore)}
      >
        <Rail model={model} />
        <section class={cx(TV_PLACES.main, TV_PLACES.inGrid)} aria-labelledby={titleId}>
          <FocusZone
            id="main"
            layout="column"
            rememberLast={false}
            {...(into === undefined ? {} : { defaultChild: into })}
            class={styles.mainZone}
          >
            <FromLine name={from} />
            <Toolbar model={model} titleId={titleId} />
            <StatusLine model={model} />
            <GridArea
              model={model}
              titleId={titleId}
              toRail={() => engine.focus(scoped('rail'))}
              restore={restore}
            />
            <div class={styles.under}>
              <GridFoot model={model} />
            </div>
          </FocusZone>
        </section>
      </FocusZone>
    </div>
  );
}

/** Salon's own, the accounts together, or the account in use's: another list is another screen (US-72). */
export function TvBrowse({ host }: { readonly host: BrowseHost }) {
  const model = useStore(host.browse);
  const from = useStore(host.from);
  const { screen = '' } = model;
  const switched = useSwitched(screen);
  return <Paned key={screen} model={model} from={from} switched={switched} />;
}

export { browseScreen } from './browse-root.tsx';
