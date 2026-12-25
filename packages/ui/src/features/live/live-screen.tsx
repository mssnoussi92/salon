// Live TV on the TV (S10; US-19; UI-21; 05 §3.2, §4.6, §4.14, §4.15, §5.4): the phone, the Fold and the
// laptop have ./page-live.tsx. What both share is in ./rules.tsx; the TV's painted rows and its wall, which
// says the channel in focus, are in ./tv-live.tsx.
// - The category rail at the inline start, then the channel list. The focus starts in the list; the rail
//   selects on focus once the remote has stopped (shell/tv/rail.ts); Right or OK from the rail moves into
//   the list; Left from the list returns to the rail on the selected category; Up from the list's first
//   row reaches ⋯ Category options, then the tabs.
// - The lists are UI-04's VirtualList. Panels and loading lines stand in the list's place: the rail stays
//   usable.
// - Favourites (US-25): each row's star is the list's second focus target (UI-04 DESIGN.md §8), so
//   Right then OK toggles it (2 presses, 05 §5.9). Favourites heads the rail with a ★.
// - Across the accounts (US-67; ADR-0020 §4): the same screen over either model of ./live-host.ts.
//   Grouped, the title counts the accounts, a row says how many sources it has, and the list's foot names
//   the accounts left out (./foot.tsx); one account's under All accounts, "From “‹nickname›”" stands above
//   the list.
import type { InputEvent, ReadableStore } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useMemo } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { CategoryRow, RowSkeleton } from '../../components/rows.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useImagePipeline } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import {
  CategoryOptionsButton,
  useCategoryOptions,
  useCategoryPress,
} from '../languages/category-options.tsx';
import { sourcesSaid } from './across.tsx';
import { Foot, listExtent } from './foot.tsx';
import { FromLine, useFailing } from './from.tsx';
import { isFavourites, starIdOf } from './lists.ts';
import type { LiveParts } from './live-root.tsx';
import type { LiveEntry, LiveTv } from './live-view.ts';
import styles from './live.module.css';
import {
  entryKey,
  Panel,
  RailPanel,
  selectedIn,
  StatusLine,
  useCategoryName,
  useCount,
  useEnterList,
  useFocusFollow,
  useListEntry,
  useMainDefault,
  useMainEntry,
  useRailGone,
  type ModelProps,
} from './rules.tsx';
import {
  channelRows,
  LiveWall,
  RAIL_STEP_MS,
  railKey,
  TV_CATEGORIES,
  TV_CHANNELS,
  TV_PLACES,
} from './tv-live.tsx';

const { visuallyHidden } = UTILITY_CLASSES;

const NONE: readonly never[] = [];

function CategoryPlaceholder() {
  return <RowSkeleton />;
}

function ChannelPlaceholder() {
  return <RowSkeleton art="logo" />;
}

/** A category of the rail. Favourites has a ★. */
function categoryTile<E extends LiveEntry, R>(model: LiveTv<E, R>) {
  return function CategoryTile({ item, control }: TileProps<E>) {
    const selected = useStore(model.selected);
    const nameOf = useCategoryName();
    return (
      <CategoryRow
        control={control}
        name={nameOf(item)}
        {...(isFavourites(item) ? { icon: 'star-filled' as const } : {})}
        selected={selected?.id === item.id}
        onSelect={() => model.select(item.id)}
      />
    );
  };
}

/** The rows are painted (./tv-live.tsx): the list renders no tile of its own. */
const NoTile = () => null;

/** "Sports · 124 channels", the list's name for screen readers: on the TV the wall says it (UI-21). */
function Title<E extends LiveEntry, R>(props: ModelProps<E, R> & { readonly titleId: string }) {
  const { model, titleId } = props;
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const count = useCount(model);
  return (
    <h1 id={titleId} class={visuallyHidden}>
      {category === null || isFavourites(category) ? (
        <span>{t(category === null ? 'header.tab.live' : 'live.favourites')}</span>
      ) : (
        <ProviderText text={category.name} as="span" />
      )}
      {count !== null && <span>{` · ${count.long}`}</span>}
    </h1>
  );
}

/** The painter of these rows (UI-21). */
function usePaintedRows<E extends LiveEntry, R>(model: LiveTv<E, R>) {
  const images = useImagePipeline();
  const translator = useTranslator();
  const nickname = useNicknames();
  return useMemo(
    () =>
      channelRows(model, {
        images,
        translator,
        said: (sources) => sourcesSaid(sources, nickname, translator.t),
      }),
    [model, images, translator, nickname],
  );
}

/**
 * The channel list (placeholders while it loads), or the panel. The list is keyed by its focus
 * ID, one per category, so each starts at its own place (UI-04 DESIGN.md §5); its rows on screen
 * get their now/next (05 §4.6).
 */
function ChannelArea<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    readonly titleId: string;
    readonly toRail: () => void;
  },
) {
  const { model, titleId } = props;
  const list = useStore(model.list);
  const channels = useStore(model.channels);
  const listId = useStore(model.listId);
  const rowKey = useMemo(() => (row: R) => model.keyOf(row), [model]);
  const painted = usePaintedRows(model);
  const shown = list.s === 'ready' && channels.length > 0;
  useListEntry(model, shown);
  const onVisible = useMemo(
    () => (range: { start: number; end: number }) => model.visible(range),
    [model],
  );
  const pillText = usePillText();
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) {
    return <Panel model={model} list={list} toRail={props.toRail} />;
  }
  return (
    <div
      class={styles.listArea}
      {...(shown && model.across !== undefined
        ? { style: { maxBlockSize: listExtent(TV_CHANNELS, channels.length) } }
        : {})}
    >
      <div class={styles.fill}>
        <VirtualList
          key={listId}
          id={listId}
          order={2}
          items={shown ? channels : NONE}
          loading={loading}
          itemKey={rowKey}
          Tile={NoTile}
          Placeholder={ChannelPlaceholder}
          label={{ labelledBy: titleId }}
          layout={TV_CHANNELS}
          painted={painted}
          entryIndex={() => model.entryIndex()}
          onVisible={onVisible}
          {...(model.stars ? { second: { id: starIdOf(listId) } } : {})}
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
    () => (position, total) => t('live.position', format.number(position), format.number(total)),
    [t, format],
  );
}

/** The rail: the visible categories, the selected one marked (05 §4.6). */
function Rail<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    /** OK on a category: into the list's column, once it has drawn that category. */
    readonly onEnter: () => void;
  },
) {
  const { model, onEnter } = props;
  const { t, dir } = useTranslator();
  const rail = useStore(model.rail);
  const Tile = useMemo(() => categoryTile(model), [model]);
  const shown: readonly E[] = rail.s === 'ready' ? rail.shown : NONE;
  const label = t('live.categories');
  // Several accounts together have many hundreds of categories: a held arrow crosses them too (UI-21).
  const pillText = usePillText();
  const options = useCategoryOptions<E>((category) => model.hide(category));
  const press = useCategoryPress(
    (index) => {
      const category = shown[index];
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => options(category),
  );
  // OK selects at once and moves into the list's column (05 §5.4).
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    const category = at.index === undefined ? undefined : shown[at.index];
    const enters = category !== undefined && railKey(model, category, event, dir);
    if (event.action !== 'ok' && !enters) return undefined;
    if (event.phase === 'down' && category !== undefined) {
      model.select(category.id);
      onEnter();
    }
    return true;
  };
  return (
    <nav class={cx(TV_PLACES.rail, TV_PLACES.inList)} aria-label={label} {...press}>
      <div class={styles.fill}>
        <VirtualList
          id="rail"
          order={0}
          items={shown}
          loading={rail.s === 'loading'}
          itemKey={entryKey}
          Tile={Tile}
          Placeholder={CategoryPlaceholder}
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

interface LayoutProps<E extends LiveEntry, R> extends ModelProps<E, R> {
  /** The account the screen, or a failure on it, is about under All accounts; null: no line. */
  readonly from: string | null;
}

/** The rail, the list with ⋯ over it, and the wall. */
function PanedLive<E extends LiveEntry, R>({ model, from }: LayoutProps<E, R>) {
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const category = useStore(model.selected);
  const entry = useMainEntry(model);
  const into = useMainDefault(model, entry);
  const gone = useRailGone(model);
  const ready = useStore(model.list).s === 'ready';
  const toRail = (): void => engine.focus(scoped('rail'));
  const onEnter = useEnterList(entry);
  useStage(gone ? null : { tableTop: 376 });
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
      <FocusZone id="page" layout="row" defaultChild={entry === undefined ? 'rail' : 'main'}>
        <Rail model={model} onEnter={onEnter} />
        <section class={cx(TV_PLACES.main, TV_PLACES.inList)} aria-labelledby={titleId}>
          <FocusZone
            id="main"
            layout="column"
            rememberLast={false}
            {...(into === undefined ? {} : { defaultChild: into })}
            class={styles.mainZone}
          >
            <FromLine name={from} />
            <div class={TV_PLACES.tools}>
              <Title model={model} titleId={titleId} />
              {model.canHide(category) && (
                <FocusZone id="toolbar" layout="row" order={0} class={styles.tools}>
                  <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
                </FocusZone>
              )}
            </div>
            <StatusLine model={model} />
            <ChannelArea model={model} titleId={titleId} toRail={toRail} />
            <Foot across={model.across} ready={ready} />
          </FocusZone>
        </section>
      </FocusZone>
      <LiveWall model={model} />
    </div>
  );
}

/** One model's screen, whichever it is. */
function Live<E extends LiveEntry, R>(
  props: ModelProps<E, R> & { readonly from: ReadableStore<string | null> },
) {
  const { model } = props;
  useFocusFollow(model, RAIL_STEP_MS);
  const own = useStore(props.from);
  const failing = useFailing(model.across);
  return <PanedLive model={model} from={own ?? failing} />;
}

/** The accounts' Live TV together, or the account in use's: another one is another screen. */
export const TvLive: LiveParts['View'] = ({ host }) => {
  const live = useStore(host.live);
  return live.s === 'grouped' ? (
    <Live key="grouped" model={live.model} from={host.from} />
  ) : (
    <Live key="one" model={live.model} from={host.from} />
  );
};

export { liveScreen } from './live-root.tsx';
