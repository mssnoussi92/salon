// Live TV on the TV (S10; US-19; UI-17, UI-21; 05 §3.2, §4.6, §4.14, §4.15, §5.4): the phone, the Fold and
// the laptop have ./page-live.tsx. What both share is in ./rules.tsx; the TV's painted rows and its wall,
// which says the channel in focus, are in ./tv-live.tsx.
// - The table has two columns: the categories, then the channels, where the focus starts. The rail selects on
//   focus once the remote has stopped (shell/tv/rail.ts); Right or OK from it moves into the list; Left from
//   the list returns to it, on the open category; Up from either's first row reaches the tabs.
// - Right on a channel opens its sheet, the favourite first (J6; ./channel-sheet.tsx), so a favourite is still
//   2 presses (US-25; 05 §5.9); its star in the row is a mark. A right click and a long press open it too.
// - No toolbar (J3): Hide this category is in the accounts' sheet, under the category's name.
// - Panels stand in the list's place: the rail stays usable. What loads is said on the wall, whose line also
//   says whose channels they are when the accounts aren't together.
// - Across the accounts (US-67; ADR-0020 §4): the same screen over either model of ./live-host.ts. Grouped, a
//   row says how many sources it has, and the list's foot names the accounts left out (./foot.tsx).
// - Salon's own categories (US-72) are the rail with several accounts: the countries are rows set in under
//   the open entry, and the last row, on OK, is the way to the providers' list, whose first leads back. A
//   language is said over its first entry, and Left on the rail opens the languages (./languages.tsx).
import type { InputEvent, ReadableStore } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useMemo } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { CategoryRow, RowSkeleton } from '../../components/rows.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useImagePipeline } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { useCategoryOptions, useCategoryPress } from '../languages/category-options.tsx';
import { sourcesSaid } from './across.tsx';
import { useChannelSheet } from './channel-sheet.tsx';
import { Foot, listExtent } from './foot.tsx';
import { useFailing } from './from.tsx';
import { useKeptPlace } from './kept-place.ts';
import { useLanguages, type LanguageRow } from './languages.tsx';
import { isFavourites } from './lists.ts';
import type { LiveParts } from './live-root.tsx';
import type { LiveEntry, LiveTv } from './live-view.ts';
import styles from './live.module.css';
import { entryKey, selectedIn, useCategoryName, useRowWords } from './entries.ts';
import {
  Panel,
  RailPanel,
  StatusLine,
  useChoices,
  useCount,
  useEnterList,
  useFocusFollow,
  useListEntry,
  useMainDefault,
  useMainEntry,
  useOpenName,
  useRailGone,
  type ModelProps,
} from './rules.tsx';
import { SalonFoot, useSalonLines } from './salon-foot.tsx';
import { useSwitched, useSwitchedFocus } from './switched.ts';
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
const STAGE = { tableTop: 376 } as const;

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
    const words = useRowWords(item, model.countOf);
    return (
      <CategoryRow
        control={control}
        {...words}
        {...(isFavourites(item) ? { icon: 'star-filled' as const } : {})}
        selected={selected?.id === item.id}
        under={item.salon?.isUnder === true}
        onSelect={() => model.select(item.id)}
      />
    );
  };
}

function LanguageTile({ open, ...row }: LanguageRow) {
  return <CategoryRow {...row} selected={open} />;
}

/** The rows are painted (./tv-live.tsx): the list renders no tile of its own. */
const NoTile = () => null;

/** "Sports · 124 channels", the list's name for screen readers: on the TV the wall says it (UI-21). */
function Title<E extends LiveEntry, R>(props: ModelProps<E, R> & { readonly titleId: string }) {
  const name = useOpenName(props.model);
  const count = useCount(props.model);
  return (
    <h1 id={props.titleId} class={visuallyHidden}>
      {count === null ? name : `${name} · ${count.long}`}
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
  useKeptPlace(model, shown);
  const onVisible = useMemo(
    () => (range: { start: number; end: number }) => model.visible(range),
    [model],
  );
  const pillText = usePillText();
  const { press, onAction } = useChannelSheet(model, channels);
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
      {...press}
    >
      <div class={UTILITY_CLASSES.cover}>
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
          onAction={onAction}
          onVisible={onVisible}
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
  const options = useCategoryOptions<E>((category) => model.hide(category), useCategoryName());
  const languages = useLanguages({ model, shown, layout: TV_CATEGORIES, Row: LanguageTile });
  const press = useCategoryPress(
    (index) => {
      const category = languages.list === null ? shown[index] : undefined;
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => options(category),
  );
  // OK selects at once and moves into the list's column (05 §5.4).
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    if (languages.onKey(event, at.index)) return true;
    const category = at.index === undefined ? undefined : shown[at.index];
    // Right on the way to the other list goes into the channels that are there.
    const enters =
      category !== undefined &&
      railKey(model, category, event, dir) &&
      category.salon?.isWay !== true;
    if (event.action !== 'ok' && !enters) return undefined;
    if (event.phase === 'down' && category !== undefined) {
      model.select(category.id);
      if (category.salon?.isMore !== true) onEnter();
    }
    return true;
  };
  return (
    <nav class={cx(TV_PLACES.rail, TV_PLACES.inList)} aria-label={label} {...press}>
      <div class={cx(UTILITY_CLASSES.cover, languages.list !== null && styles.behind)}>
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
      {languages.list !== null && <div class={UTILITY_CLASSES.cover}>{languages.list}</div>}
    </nav>
  );
}

/** What the list is without, under it: a Salon entry's lines, or the grouped lists'. */
function TvFoot<E extends LiveEntry, R>(props: ModelProps<E, R> & { readonly ready: boolean }) {
  const { model, ready } = props;
  const lines = useSalonLines(model.across, useStore(model.channels).length);
  return model.across?.salon === undefined ? (
    <Foot across={model.across} ready={ready} />
  ) : (
    <SalonFoot lines={ready ? lines : []} />
  );
}

/** The wall, and on the table the rail and the list; or the panel alone, without a rail to show. */
function Live<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    readonly from: ReadableStore<string | null>;
    readonly switched: boolean;
  },
) {
  const { model } = props;
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const entry = useMainEntry(model);
  const into = useMainDefault(model, entry);
  const gone = useRailGone(model);
  const list = useStore(model.list);
  const own = useStore(props.from);
  const failing = useFailing(model.across);
  const toRail = (): void => engine.focus(scoped('rail'));
  const onEnter = useEnterList(entry);
  useFocusFollow(model, RAIL_STEP_MS);
  useSwitchedFocus(props.switched, entry, gone);
  useChoices(model);
  // The TV takes the table's edge from its screens, not from their routes (stage/DESIGN.md §3).
  useStage(STAGE);
  return (
    <div class={TV_PLACES.page}>
      <LiveWall model={model} from={own ?? failing} />
      {gone ? (
        <section class={cx(styles.whole, TV_PLACES.inList)} aria-labelledby={titleId}>
          <Title model={model} titleId={titleId} />
          <RailPanel model={model} />
        </section>
      ) : (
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
              <Title model={model} titleId={titleId} />
              {/* The wall says what loads, this line only to a screen reader; Cancel, once it is slow, to all. */}
              <div class={cx(!(list.s === 'loading' && list.slow) && visuallyHidden)}>
                <StatusLine model={model} />
              </div>
              <ChannelArea model={model} titleId={titleId} toRail={toRail} />
              <TvFoot model={model} ready={list.s === 'ready'} />
            </FocusZone>
          </section>
        </FocusZone>
      )}
    </div>
  );
}

/** Salon's own, the accounts' Live TV together, or the account in use's: another one is another screen. */
export const TvLive: LiveParts['View'] = ({ host }) => {
  const live = useStore(host.live);
  const switched = useSwitched(live.key);
  return live.s === 'grouped' ? (
    <Live key={live.key} model={live.model} from={host.from} switched={switched} />
  ) : (
    <Live key={live.key} model={live.model} from={host.from} switched={switched} />
  );
};

export { liveScreen } from './live-root.tsx';
