// Movies and Series on the phone, the Fold and the laptop (UI-15; S11; 05 §4.7). The TV has
// ./browse-screen.tsx; the models, the focus rules, the lines and the panels are the same (./rules.tsx),
// and the categories are Live TV's own component (../live/categories.tsx, ../live/chips.tsx).
// - The phone: three posters a row, and the categories as chips in the table's slot. Held sideways, the
//   slot's key opens their list; on the Fold opened that key has the open one's name.
// - From, Sort and Hide are behind the title line's ⋯ on touch (J3), under the number of titles; on the
//   laptop they are keys at the end of the wall's line, which says the category and that number.
// - The laptop: the categories and the grid on the table. A window too narrow for both has a key for them.
// - No later answer moves a grid that is on the screen: what loads is said over the shapes of the posters,
//   and whose list it is changes only with the list.
import type { ItemSummary } from '@salon/core/domain';
import { useMemo, useRef } from 'preact/hooks';
import { PosterCardSkeleton } from '../../components/cards.tsx';
import { cx } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { ChoiceRow } from '../../shell/stage/types.ts';
import { useCategoryChoices, useWall } from '../../shell/stage/use-stage.ts';
import { useMediaQuery, useTouchLayout } from '../../shell/touch-layout.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { VirtualGrid } from '../../virtual/virtual-grid.tsx';
import { CategoryOptionsButton } from '../languages/category-options.tsx';
import { CategoryRail } from '../live/categories.tsx';
import { useCategoryName } from '../live/entries.ts';
import frame from '../live/frame.module.css';
import { CategorySelect, CategorySlot, useFooted, useLateWords } from '../live/page-parts.tsx';
import { useSwitched, useSwitchedFocus } from '../live/switched.ts';
import type { BrowseHost } from './browse-host.ts';
import type { BrowseModel } from './browse-view.ts';
import { LAPTOP_GRID, TOUCH_GRIDS } from './page-layouts.ts';
import styles from './page.module.css';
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
  useGridLines,
  useGridPlace,
  useLoadingWords,
  useMainEntry,
  useOpenName,
  useOrders,
  useRailGone,
  WORDS,
  type Restore,
} from './rules.tsx';
import { Source, sourceName, useSource } from './source.tsx';
import { useStill } from './still.ts';

/** Two columns on the laptop's table: 240 for the categories, and two posters at least. */
const COLUMNS_QUERY = '(min-width: 800px)';

const NO_ITEMS: readonly ItemSummary[] = [];

interface ModelProps {
  readonly model: BrowseModel;
}

/** From, Sort and Hide, headed by the category and its number of titles: the title line's ⋯ (J3). */
function useChoices(model: BrowseModel, touch: boolean): void {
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
    touch && category !== null
      ? { heading, ...(count === null ? {} : { note: count }), rows }
      : null,
  );
}

/**
 * "From: Backup" under the title on touch (05 §4.7): only when the grid isn't the account in use's, or its
 * source failed. It changes with the grid and never before: while another list loads, the last words stay.
 * `from`: All accounts with one alone taking part, for as long as the screen is open.
 */
function useWhose(model: BrowseModel, from: string | null): string | null {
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

/** The laptop's wall (05 §4.7): the category, its number of titles or what loads, then the three keys. */
function LaptopWall({ model, from }: ModelProps & { readonly from: string | null }) {
  const { t } = useTranslator();
  const title = useOpenName(model);
  const count = useCount(model);
  const loading = useLateWords(useLoadingWords(model));
  const category = useStore(model.selected);
  const source = useSource(model);
  const canSort = useCanSort(model);
  const nameOf = useCategoryName();
  const facts = [count ?? loading, from === null ? null : t('live.from', from)]
    .filter((part) => part !== null)
    .join(' · ');
  const keys = useMemo(
    () =>
      category === null ? null : (
        <>
          {source !== null && <Source model={model} source={source} />}
          {canSort && <SortSelect model={model} />}
          {model.canHide(category) && (
            <CategoryOptionsButton
              category={category}
              hide={(c) => model.hide(c)}
              nameOf={nameOf}
            />
          )}
        </>
      ),
    [model, category, source, canSort, nameOf],
  );
  useWall({
    size: 2,
    title,
    ...(facts === '' ? {} : { facts }),
    ...(keys === null ? {} : { keys }),
  });
  return null;
}

function PosterPlaceholder() {
  return <PosterCardSkeleton />;
}

/**
 * What loads, over the shapes of the posters: it takes no room, so the posters come in their place. The
 * laptop's wall says it already, so there it is for a screen reader, and Cancel, once it is slow, for all.
 */
function Loading({ model, touch }: ModelProps & { readonly touch: boolean }) {
  const list = useStore(model.list);
  const late = useLateWords(useLoadingWords(model)) !== null;
  const seen = (list.s === 'loading' && list.slow) || (touch && late);
  return (
    <div class={seen ? styles.loading : UTILITY_CLASSES.visuallyHidden}>
      <div class={cx(seen && styles.loadingWords)}>
        <StatusLine model={model} />
      </div>
    </div>
  );
}

/** The posters, their shapes while they load, or the panel in their place. */
function Posters(
  props: ModelProps & {
    readonly touch: boolean;
    readonly titleId: string;
    readonly toRail: () => void;
    readonly restore: Restore;
    /** Something stands under the grid: it ends over that, not under the table. */
    readonly footed: boolean;
  },
) {
  const { model, touch, titleId, restore } = props;
  const list = useStore(model.list);
  const items = useStore(model.items);
  const gridId = useStore(model.gridId);
  const layout = useTouchLayout(touch ? 'touch' : 'desktop');
  const Tile = useMemo(() => posterTile(model), [model]);
  const shown = list.s === 'ready' && items.length > 0;
  useGridFocus(model, restore, shown);
  useGridPlace(model, shown);
  const still = useStill(model, items, gridId, !touch);
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) return <Panel model={model} list={list} toRail={props.toRail} />;
  return (
    <div class={cx(frame.list, styles.posters, !props.footed && frame.toFoot)}>
      <div class={frame.fill} {...(touch ? still.finger : {})}>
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
          layout={layout === null ? LAPTOP_GRID : TOUCH_GRIDS[layout]}
          class={frame.scroller ?? ''}
          entryIndex={() => model.entryIndex()}
          {...still.grid}
        />
      </div>
      {loading && <Loading model={model} touch={touch} />}
    </div>
  );
}

function Page(props: ModelProps & { readonly from: string | null; readonly switched: boolean }) {
  const { model, from } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const mode = useUiMode();
  const touch = mode === 'touch';
  const layout = useTouchLayout(mode);
  const wide = useMediaQuery(touch ? null : COLUMNS_QUERY, true);
  const both = !touch && wide;
  const list = useStore(model.list);
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const awaited = useFooted(model.across);
  const lines = useGridLines(model);
  const footed = lines === null ? awaited : lines.length > 0;
  const name = useOpenName(model);
  const count = useCount(model);
  const whose = useWhose(model, from);
  const titleId = scoped('title');
  const label = t(WORDS[model.section.kind].categories);
  // One arrives in the grid (05 §4.7): on its first poster, or the one left there.
  const restore = useRef(true);
  useFocusFollow(model);
  useSwitchedFocus(props.switched, entry, gone);
  useChoices(model, touch);

  const around = touch ? (
    <CategorySlot
      model={model}
      label={label}
      title={name}
      slot={gone ? 'none' : layout === 'landscape' ? 'all' : layout === 'tablet' ? 'open' : 'chips'}
    />
  ) : (
    <LaptopWall model={model} from={from} />
  );
  // The wall's title is the laptop's first heading; elsewhere the page has its own.
  const Heading = touch ? 'h1' : 'h2';
  const heading = (
    <Heading id={titleId} class={UTILITY_CLASSES.visuallyHidden}>
      {count === null ? name : `${name} · ${count}`}
    </Heading>
  );
  const caption = touch && whose !== null && <p class={frame.caption}>{whose}</p>;
  if (gone) {
    return (
      <div class={cx(frame.page, frame.panel)}>
        {around}
        {heading}
        {caption}
        <RailPanel model={model} />
      </div>
    );
  }
  // The slow line's Cancel, while it is all the column has to offer (05 §4.15.1).
  const into = entry ?? (list.s === 'loading' && list.slow ? 'slow' : undefined);
  return (
    <div class={cx(frame.page, both && frame.both, touch && !footed && frame.under)}>
      {around}
      <FocusZone
        id="page"
        layout="row"
        defaultChild={both && entry === undefined ? 'rail' : 'main'}
        onAction={arrowDrops(restore)}
        class={frame.panes}
      >
        {both && (
          <CategoryRail
            model={model}
            label={label}
            touch={false}
            // Its focus waits for the first poster, on the categories meanwhile (05 §4.15.1).
            onEnter={() => engine.focus(scoped(model.gridId.get()))}
          />
        )}
        <section class={frame.main} aria-labelledby={titleId}>
          <FocusZone
            id="main"
            layout="column"
            order={1}
            rememberLast={false}
            {...(into === undefined ? {} : { defaultChild: into })}
            class={frame.column}
          >
            {heading}
            {!touch && !both && <CategorySelect model={model} label={label} />}
            {caption}
            <Posters
              model={model}
              touch={touch}
              titleId={titleId}
              toRail={() => (both ? engine.focus(scoped('rail')) : model.back())}
              restore={restore}
              footed={footed}
            />
            <GridFoot model={model} />
          </FocusZone>
        </section>
      </FocusZone>
    </div>
  );
}

/** Salon's own, the accounts together, or the account in use's: another list is another screen (US-72). */
export function PageBrowse({ host }: { readonly host: BrowseHost }) {
  const model = useStore(host.browse);
  const from = useStore(host.from);
  const { screen = '' } = model;
  const switched = useSwitched(screen);
  return <Page key={screen} model={model} from={from} switched={switched} />;
}

export { browseScreen } from './browse-root.tsx';
