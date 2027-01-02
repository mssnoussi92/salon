// Movies and Series on the TV (S11; UI-15; US-26, US-32; 05 §3.2, §4.7, §5.4): the look of the screen with
// the remote. The phone, the Fold and the laptop have ./page-browse.tsx; the models, the rules of the focus,
// the lines and the panels are the same (./rules.tsx).
// - The categories at the inline start and the posters beside them, where the focus starts, on the one left
//   there. The rail selects on focus once the key is up; Right or OK moves into the grid; toward the inline
//   start from column 1 returns to the rail on the selected category; Up from the first row reaches the
//   tabs. The painted posters and the wall, which says the title in focus, are ./tv-browse.tsx's (UI-21).
// - No toolbar (J3): From, Sort and Hide this category are in the accounts' sheet, under the category's name
//   and its number of titles. A right click on a category offers Hide too.
// - Panels stand in the grid's place (05 §4.14, §4.15): the rail stays usable the whole time. What loads is
//   said on the wall, whose line also ends with the account when the films aren't the one in use's.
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
import { useCategoryOptions, useCategoryPress } from '../languages/category-options.tsx';
import { isFavourites } from '../live/lists.ts';
import { entryKey, selectedIn, useCategoryName, useRowWords } from '../live/entries.ts';
import type { LanguageRow } from '../live/languages.tsx';
import { useLateWords } from '../live/late-words.ts';
import table from '../live/live.module.css';
import type { RailList } from '../live/rail-list.tsx';
import { useSwitched, useSwitchedFocus } from '../live/switched.ts';
import type { BrowseHost } from './browse-host.ts';
import type { BrowseEntry, BrowseModel } from './browse-view.ts';
import {
  arrowDrops,
  GridFoot,
  Panel,
  posterTile,
  RailPanel,
  StatusLine,
  useChoices,
  useCount,
  useFocusFollow,
  useGridFocus,
  useGridPlace,
  useLoadingWords,
  useMainEntry,
  useOpenName,
  useRailGone,
  useWhose,
  isWhole,
  WORDS,
  type Restore,
} from './rules.tsx';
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
const STAGE = { tableTop: 270 } as const;
/** The provider's categories have no list of languages. */
const NO_LANGUAGES: RailList<BrowseEntry> = { list: null, open: null, onKey: () => false };
const noLanguages = () => NO_LANGUAGES;

function RowPlaceholder() {
  return <RowSkeleton />;
}

/** A category of the rail. */
function categoryTile(model: BrowseModel) {
  return function CategoryTile({ item, control }: TileProps<BrowseEntry>) {
    const { t } = useTranslator();
    const isOpen = useStore(model.selected)?.id === item.id;
    const words = useRowWords(item);
    return (
      <CategoryRow
        control={control}
        {...words}
        {...(isOpen ? item.salon?.whileOpen?.(t) : undefined)}
        {...(isFavourites(item) ? { icon: 'star-filled' as const } : {})}
        sign={item.salon?.sign}
        selected={isOpen}
        under={item.salon?.isUnder === true}
        onSelect={() => model.select(item.id)}
      />
    );
  };
}

/** One of the languages, in the rail's place (US-72). */
function LanguageTile({ open, ...row }: LanguageRow) {
  return <CategoryRow {...row} selected={open} />;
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
  const pillText = usePillText(model);
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) return <Panel model={model} list={list} toRail={props.toRail} />;
  return (
    <div class={table.listArea}>
      <div class={UTILITY_CLASSES.cover}>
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

/**
 * "412 of 2,000" (05 §4.7), where a held arrow races: the race needs it (virtual/DESIGN.md §17). In the grid of
 * `model`, "412 of 640 and more" until an entry of Salon's own is whole.
 */
function usePillText(model?: BrowseModel): (position: number, total: number) => string {
  const { t, format } = useTranslator();
  return useMemo(
    () => (position, total) => {
      const all = format.number(total);
      return t(
        'browse.position',
        format.number(position),
        model === undefined || isWhole(model) ? all : t('live.salon.count.more', all),
      );
    },
    [t, format, model],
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
  const useList = model.useLanguages ?? noLanguages;
  const languages = useList({ model, shown, layout: TV_CATEGORIES, Row: LanguageTile });
  const press = useCategoryPress(
    (index) => {
      const category = languages.list === null ? shown[index] : undefined;
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => options(category),
  );
  // OK selects at once and moves into the grid; its focus waits for the first poster, so the
  // focus stays on the rail while the category loads (05 §4.15.1).
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    if (languages.onKey(event, at.index)) return true;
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
      <div class={cx(UTILITY_CLASSES.cover, languages.list !== null && table.behind)}>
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
          {...(model.origins && {
            onHold: ({ index = -1 }) => model.origins?.hold(shown[index]?.id ?? '') === true,
          })}
          brisk
          byHand
          pillText={pillText}
        />
      </div>
      {languages.list !== null && <div class={UTILITY_CLASSES.cover}>{languages.list}</div>}
    </nav>
  );
}

/** "Action · 1,240 films", the grid's name for screen readers: on the TV the wall says it. */
function Title({ model, titleId }: { readonly model: BrowseModel; readonly titleId: string }) {
  const name = useOpenName(model);
  const count = useCount(model);
  return (
    <h1 id={titleId} class={UTILITY_CLASSES.visuallyHidden}>
      {count === null ? name : `${name} · ${count}`}
    </h1>
  );
}

/** The wall, and on the table the rail and the grid; or the panel alone, without a rail to show. */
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
  // One arrives among the posters (05 §4.7): on the first one, or on the one left there.
  const restore = useRef(true);
  const whose = useWhose(model, from);
  const loading = useLateWords(useLoadingWords(model, true));
  // The slow line's Cancel, while it is all the column has to offer (05 §4.15.1).
  const into = entry ?? (list.s === 'loading' && list.slow ? 'slow' : undefined);
  useFocusFollow(model, RAIL_STEP_MS);
  useSwitchedFocus(props.switched, entry, gone);
  useChoices(model);
  // The TV takes the table's edge from its screens, not from their routes (stage/DESIGN.md §3).
  useStage(STAGE);
  return (
    <div class={TV_PLACES.page}>
      {gone ? (
        <section class={cx(table.whole, TV_PLACES.inGrid)} aria-labelledby={titleId}>
          <Title model={model} titleId={titleId} />
          <RailPanel model={model} />
        </section>
      ) : (
        <FocusZone
          id="page"
          layout="row"
          defaultChild={entry === undefined ? 'rail' : 'main'}
          onAction={arrowDrops(restore)}
        >
          <Rail model={model} />
          <section class={cx(TV_PLACES.main, TV_PLACES.inGrid)} aria-labelledby={titleId}>
            <FocusZone
              id="main"
              layout="column"
              rememberLast={false}
              {...(into === undefined ? {} : { defaultChild: into })}
              class={table.mainZone}
            >
              <Title model={model} titleId={titleId} />
              {/* The wall says what loads, this line only to a screen reader; Cancel, once it is slow, to all. */}
              <div
                class={cx(!(list.s === 'loading' && list.slow) && UTILITY_CLASSES.visuallyHidden)}
              >
                <StatusLine model={model} />
              </div>
              <GridArea
                model={model}
                titleId={titleId}
                toRail={() => engine.focus(scoped('rail'))}
                restore={restore}
              />
              <div class={table.under}>
                <GridFoot model={model} />
              </div>
            </FocusZone>
          </section>
        </FocusZone>
      )}
      {/* Last: over the light of a poster of the first row. */}
      <BrowseWall model={model} loading={loading} whose={whose} />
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
