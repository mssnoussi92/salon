// The channel list and the categories over a playing live channel (US-21; 05 §4.11.3, §4.11.4,
// §2.7 level 2, §5.2 row 3, §5.4, §5.5, §6.2). One modal focus zone (a trap: arrows never leave
// it, Back stops in it), its panels at the inline start of the picture, which keeps playing:
// - the channel list: "‹ Sports · 124 channels" (a button: the categories), ✕, then the rows of
//   UI-04's VirtualList with the playing channel focused and marked ▶, each with its star (US-25)
//   and the programme on now under its name when the provider's guide has one (US-23b). On the TV,
//   "‹ Sports" alone and no ✕, over rows it paints (../live/tv-rows.tsx, UI-18);
// - the categories beside it (TV, a wide desktop), or in its place (touch, a narrow window): the
//   visible ones, Favourites first, the shown one selected.
// Keys: Up/Down browse (nothing changes channel), OK switches and closes, Right on a row its star, or on
// the TV the channel's own sheet (J6: its star, its evening, its accounts), Left (the start side) the categories, Right or OK there back to the channels, CH± a page, Back
// the topmost panel, Stop leaves. The mouse, the LG pointer and the finger have the same through
// the title, the rows and ✕; a tap on the picture beside the panels closes them. Every input
// starts the 10-s count again (the model).
// Across the accounts the channel list has Live TV's foot under its last row (CHORE-LIVE-15): the
// accounts still being read, and each one left out. What they add joins the rows with the focus and
// the scroll on their channel.
import type { GroupNote } from '@salon/core/app';
import type { AccountId, Category } from '@salon/core/domain';
import { writable, type InputEvent, type UiMode, type ZapEntry } from '@salon/core/ports';
import type { ActionResult, FocusTarget } from '@salon/focus';
import { createContext } from 'preact';
import { useContext, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';

import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { CategoryRow, ChannelRow, RowSkeleton } from '../../components/rows.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import { useImagePipeline, useUiMode } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { CATEGORY_LIST, CHANNEL_LIST } from '../../virtual/layouts.ts';
import type { TileProps } from '../../virtual/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { AboutAccount, AppErrorPanel, type AppErrorPanelProps } from '../errors/index.ts';
import { useChannelSheet } from '../live/channel-sheet.tsx';
import { Foot, listExtent } from '../live/foot.tsx';
import { isFavourites } from '../live/lists.ts';
import { nowNextAt } from '../live/programmes.ts';
import type { ChannelGuide, GuideChannels, GuideRail } from './guide-model.ts';
import styles from './guide.module.css';

/** The focus IDs, local to the player's scope. */
const GUIDE_IDS = {
  trap: 'guide',
  page: 'guide-page',
  channels: 'guide-channels',
  head: 'guide-head',
  title: 'guide-title',
  close: 'guide-close',
  list: 'guide-list',
  star: 'guide-star',
  slow: 'guide-slow',
  panel: 'guide-panel',
  retry: 'guide-retry',
  categories: 'guide-categories',
  categoriesClose: 'guide-categories-close',
  rail: 'guide-rail',
  railPanel: 'guide-rail-panel',
} as const;

/**
 * Both panels side by side need about 800 px on the desktop (as Live TV's rail); a narrower window
 * shows one at a time, as touch does. TV scales its page with the width (UX-2).
 */
const WIDE_QUERY = '(min-width: 800px)';

const NO_CHANNELS: readonly ZapEntry[] = [];
const NO_CATEGORIES: readonly Category[] = [];
const NO_NOTES = writable<readonly GroupNote[]>([]);
const NO_ACCOUNT = writable<AccountId | null>(null);

const categoryKey = (category: Category): string => category.id;

function ChannelPlaceholder() {
  return <RowSkeleton art="logo" />;
}

function CategoryPlaceholder() {
  return <RowSkeleton />;
}

/** The kit's look of a control: the ring, the TV fill, hover and press (UI-02a). */
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** The key toward the start side, where the categories open, in the page's direction. */
const startKey = (dir: 'ltr' | 'rtl'): InputEvent['action'] => (dir === 'rtl' ? 'right' : 'left');
const endKey = (dir: 'ltr' | 'rtl'): InputEvent['action'] => (dir === 'rtl' ? 'left' : 'right');

/** A category's name as shown: the provider's, or "Favourites" in the interface language. */
function useCategoryName(): (category: Category) => string {
  const { t } = useTranslator();
  return useMemo(
    () => (category: Category) => (isFavourites(category) ? t('live.favourites') : category.name),
    [t],
  );
}

/**
 * A channel row (05 §4.11.3): number, logo, name, the programme on now when there is one (US-23b),
 * ▶ on the one playing, and its star.
 */
function channelTile(guide: ChannelGuide) {
  return function GuideChannelTile({ item: entry, control, second }: TileProps<ZapEntry>) {
    const starred = useStore(guide.starred);
    const playing = useStore(guide.playing);
    const programmes = useStore(guide.programmes);
    const now = useStore(guide.now);
    const { item } = entry;
    const programme = nowNextAt(programmes.get(entry.itemKey), now).now?.title;
    return (
      <ChannelRow
        control={control}
        name={item.title}
        favourite={starred(entry.itemKey)}
        playing={playing === entry.itemKey}
        {...(second === undefined ? {} : { star: second })}
        {...(item.num === undefined ? {} : { number: String(item.num) })}
        {...(item.image === undefined ? {} : { logo: item.image })}
        {...(programme === undefined ? {} : { programme })}
        onSelect={() => guide.choose(entry)}
        onToggleFavourite={() => guide.toggleFavourite(entry)}
      />
    );
  };
}

/** A category: OK (a click, a tap) shows its channels; Favourites has a ★. */
function categoryTile(guide: ChannelGuide) {
  return function GuideCategoryTile({ item, control }: TileProps<Category>) {
    const current = useStore(guide.category);
    const nameOf = useCategoryName();
    return (
      <CategoryRow
        control={control}
        name={nameOf(item)}
        {...(isFavourites(item) ? { icon: 'star-filled' as const } : {})}
        selected={current?.id === item.id}
        onSelect={() => guide.select(item.id)}
      />
    );
  };
}

/** The rows of the channel panel's list now; none while it loads or failed. */
const entriesOf = (state: GuideChannels): readonly ZapEntry[] =>
  state.s === 'ready' ? state.list.entries : NO_CHANNELS;

/** The rail's categories now. */
const shownOf = (state: GuideRail): readonly Category[] =>
  state.s === 'ready' ? state.shown : NO_CATEGORIES;

/** CH± in a list (05 §6.2: "Page up / down"): a page of rows, the focus at the same place on it. */
function pageKey(
  event: InputEvent,
  at: FocusTarget,
  count: number,
  visible: IndexRange,
  go: (index: number) => void,
): ActionResult {
  if (event.action !== 'channelUp' && event.action !== 'channelDown') return undefined;
  if (event.phase !== 'up' && at.index !== undefined && count > 0) {
    const page = Math.max(1, visible.end - visible.start - 1);
    const step = event.action === 'channelDown' ? page : -page;
    go(Math.min(count - 1, Math.max(0, at.index + step)));
  }
  return true;
}

/** Docked on the upright Fold (J17): the list is a page of the player, its title a chevron down. */
const Docked = createContext(false);

/** "‹ Sports · 124 channels": the list's name, a button that shows the categories (US-21 AC3). */
function TitleButton(props: { readonly guide: ChannelGuide; readonly labelId: string }) {
  const { guide, labelId } = props;
  const { t } = useTranslator();
  const ref = useControl(GUIDE_IDS.title, undefined);
  const category = useStore(guide.category);
  const channels = useStore(guide.channels);
  const docked = useContext(Docked);
  const tv = useUiMode() === 'tv';
  const count =
    channels.s === 'ready' && !tv ? t('live.count', channels.list.entries.length) : null;
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.titleButton, ...CONTROL)}
      onClick={() => guide.openCategories()}
    >
      {!docked && <Icon name="chevron-start" />}
      <span id={labelId} class={styles.titleText}>
        {category === null || isFavourites(category) ? (
          <span class={styles.titleName}>
            {t(category === null ? 'player.guide.channels' : 'live.favourites')}
          </span>
        ) : (
          <ProviderText text={category.name} class={styles.titleName} />
        )}
        {count !== null && <span class={styles.titleCount}>{` · ${count}`}</span>}
      </span>
      {docked && <Icon name="chevron-down" />}
      <span class={UTILITY_CLASSES.visuallyHidden}>{t('player.guide.categories.show')}</span>
    </button>
  );
}

/** "Loading Sports…" over the rows, then "The provider is slow to answer." and Cancel. */
function StatusLine({ guide }: { readonly guide: ChannelGuide }) {
  const { t } = useTranslator();
  const channels = useStore(guide.channels);
  const category = useStore(guide.category);
  if (channels.s !== 'loading') return null;
  if (channels.slow) {
    return (
      <FocusZone id={GUIDE_IDS.slow} layout="row" order={1} class={cx(styles.status, styles.slow)}>
        <p class={cx(styles.slowText, UTILITY_CLASSES.secondary)} role="status">
          {t('live.slow')}
        </p>
        <Button
          id="guide-cancel"
          label={t('live.cancel')}
          variant="ghost"
          onPress={() => guide.cancel()}
        />
      </FocusZone>
    );
  }
  return (
    <div class={styles.status}>
      <LoadingLine text={t('live.loading', category?.name ?? '')} />
    </div>
  );
}

/**
 * A failure in the error table's words (US-51a). Across the accounts it is about the account that
 * failed, whose details it offers to replace (US-08) and whose Status it opens (US-50), not the one
 * in use.
 */
function GuideError({
  guide,
  ...panel
}: Omit<AppErrorPanelProps, 'context'> & { readonly guide: ChannelGuide }) {
  const id = useStore(guide.across?.failing ?? NO_ACCOUNT);
  return (
    <AboutAccount id={id}>
      <AppErrorPanel {...panel} context={{ live: true }} />
    </AboutAccount>
  );
}

/** In the rows' place: no list yet, an empty category, a failure, a cancelled load. */
function ChannelsMessage(props: {
  readonly guide: ChannelGuide;
  readonly mode: UiMode;
  readonly state: GuideChannels;
}) {
  const { guide, state } = props;
  const { t } = useTranslator();
  const category = useStore(guide.category);
  const without = useStore(guide.across?.notes ?? NO_NOTES).length > 0;
  if (state.s === 'none') return <EmptyState text={t('player.guide.choose')} />;
  if (state.s === 'ready') {
    // Another account may have some: the foot says which didn't answer.
    return without ? (
      <EmptyState
        text={t('live.empty')}
        action={{ id: GUIDE_IDS.retry, label: t('live.retry'), onPress: () => guide.retry() }}
      />
    ) : (
      <EmptyState text={t('live.empty')} />
    );
  }
  if (state.s !== 'failed' && state.s !== 'cancelled') return null;
  const name = category?.name ?? '';
  const retry = () => guide.retry();
  if (state.s === 'cancelled') {
    return (
      <ErrorPanel
        id={GUIDE_IDS.panel}
        icon="info"
        alert={false}
        title={t('live.failed', name)}
        sentence={t('live.failed.cancelled')}
        actions={[{ id: 'guide-retry', label: t('live.retry'), onPress: retry }]}
      />
    );
  }
  // The byte guard's Back (ADR-0004 §7) goes to the categories, where another one can be chosen.
  return (
    <GuideError
      guide={guide}
      id={GUIDE_IDS.panel}
      prefix="guide-"
      error={state.error}
      title={t('live.failed', name)}
      on={{ retry, back: () => guide.openCategories() }}
    />
  );
}

interface PanelProps {
  readonly guide: ChannelGuide;
  readonly rows: GuideRows | undefined;
  readonly mode: UiMode;
  readonly compact: boolean;
  readonly dir: 'ltr' | 'rtl';
  /** Moves the focus to a list's row. */
  readonly focusRow: (id: string, index: number) => void;
}

/** The rows the TV paints (UI-21): the name over what is on, and the mark of the channel that plays. */
function usePainted(guide: ChannelGuide, rows: GuideRows | undefined) {
  const images = useImagePipeline();
  const translator = useTranslator();
  return useMemo(
    () =>
      rows?.channelRows(guide.sheet, {
        images,
        translator,
        over: {
          playing: guide.playing,
          plays: (entry) => guide.playing.get() === entry.itemKey,
          answered: guide.answered,
          unknown: (entry) => (guide.asks(entry) ? '' : translator.t('player.guide.unknown')),
        },
      }),
    [guide, rows, images, translator],
  );
}

/** Where the channel list's focus enters: the row it was on in this list, else the one playing. */
function useEntry(guide: ChannelGuide) {
  const { engine, scoped } = useFocusEngine();
  const last = useRef<{ readonly listId: string; readonly key: string } | null>(null);
  useLayoutEffect(
    () =>
      engine.focused.subscribe((target) => {
        const state = guide.channels.get();
        const index = target?.index;
        const onList =
          target?.id === scoped(GUIDE_IDS.list) || target?.id === scoped(GUIDE_IDS.star);
        if (!onList || index === undefined || state.s !== 'ready') return;
        const entry = state.list.entries[index];
        if (entry !== undefined) {
          last.current = { listId: state.list.listId, key: guide.keyOf(entry) };
        }
      }),
    [engine, scoped, guide],
  );
  return (): number => {
    const state = guide.channels.get();
    if (state.s !== 'ready') return 0;
    const { listId, entries } = state.list;
    const key = last.current?.listId === listId ? last.current.key : null;
    const playing = guide.playing.get();
    return Math.max(
      0,
      entries.findIndex((entry) =>
        key === null ? entry.itemKey === playing : guide.keyOf(entry) === key,
      ),
    );
  };
}

/** The channel panel (05 §4.11.3): its title and ✕, the status line, then the rows. */
function ChannelsPanel({ guide, rows: painter, mode, dir, focusRow }: PanelProps) {
  const docked = useContext(Docked);
  const { t, format } = useTranslator();
  const { scoped } = useFocusEngine();
  const channels = useStore(guide.channels);
  const entries = entriesOf(channels);
  const Tile = useMemo(() => channelTile(guide), [guide]);
  const painted = usePainted(guide, painter);
  const layout = painter?.TV_GUIDE_CHANNELS ?? CHANNEL_LIST[mode];
  const sheet = useChannelSheet(guide.sheet, entries);
  const entryIndex = useEntry(guide);
  const visible = useRef<IndexRange>({ start: 0, end: 0 });
  // The rows on screen get their programme (US-23b); none once the list is gone (the categories
  // in its place on touch, the panels closed).
  const onVisible = useMemo(
    () => (range: IndexRange) => {
      visible.current = range;
      guide.visible(range);
    },
    [guide],
  );
  useLayoutEffect(() => () => guide.visible(null), [guide]);
  const labelId = `${scoped(GUIDE_IDS.title)}-label`;
  const listId = channels.s === 'ready' ? channels.list.listId : '';
  const loading = channels.s === 'loading';
  const rows = loading || entries.length > 0;
  const pillText = useMemo(
    () =>
      mode === 'tv'
        ? (position: number, total: number) =>
            t('live.position', format.number(position), format.number(total))
        : undefined,
    [mode, t, format],
  );
  const onAction = (event: InputEvent, at: FocusTarget): ActionResult => {
    // Left on a row (not on its star: that goes back to the row) shows the categories (AC3).
    if (event.action === startKey(dir) && at.id === scoped(GUIDE_IDS.list)) {
      if (event.phase === 'down') guide.openCategories();
      return true;
    }
    if (painted !== undefined && sheet.onAction(event, at) === true) return true;
    return pageKey(event, at, entries.length, visible.current, (index) => focusRow(at.id, index));
  };
  return (
    <FocusZone
      id={GUIDE_IDS.channels}
      layout="column"
      order={1}
      class={styles.panel}
      defaultChild={entries.length > 0 ? GUIDE_IDS.list : GUIDE_IDS.head}
    >
      <FocusZone
        id={GUIDE_IDS.head}
        layout="row"
        class={styles.head}
        defaultChild={GUIDE_IDS.title}
        onAction={(event) => {
          // Left on the title shows the categories too (the ‹ it carries).
          if (event.action !== startKey(dir)) return undefined;
          if (event.phase === 'down') guide.openCategories();
          return true;
        }}
      >
        <h2 class={styles.heading}>
          <TitleButton guide={guide} labelId={labelId} />
        </h2>
        {!docked && mode !== 'tv' && (
          <Button
            id={GUIDE_IDS.close}
            label={t('player.guide.close')}
            icon="close"
            iconOnly
            variant="ghost"
            onPress={() => guide.close()}
            class={styles.close}
          />
        )}
      </FocusZone>
      <StatusLine guide={guide} />
      {rows ? (
        <div
          class={styles.listArea}
          {...(loading || guide.across === undefined
            ? {}
            : { style: { maxBlockSize: listExtent(layout, entries.length) } })}
        >
          <div class={UTILITY_CLASSES.cover}>
            <VirtualList
              key={listId}
              id={GUIDE_IDS.list}
              order={2}
              items={entries}
              loading={loading}
              itemKey={guide.keyOf}
              Tile={Tile}
              Placeholder={ChannelPlaceholder}
              label={{ labelledBy: labelId }}
              layout={layout}
              entryIndex={entryIndex}
              onAction={onAction}
              onBack={() => {
                if (docked) return false;
                guide.back();
                return true;
              }}
              onVisible={onVisible}
              {...(painted !== undefined
                ? { painted, brisk: true, byHand: true }
                : guide.stars
                  ? { second: { id: GUIDE_IDS.star } }
                  : {})}
              {...(pillText === undefined ? {} : { pillText })}
            />
          </div>
        </div>
      ) : (
        <div class={styles.message}>
          <ChannelsMessage guide={guide} mode={mode} state={channels} />
        </div>
      )}
      <Foot across={guide.across} ready={channels.s === 'ready'} />
    </FocusZone>
  );
}

/** The rail's place when it has no rows: loading, failed, nothing to show. */
function RailMessage(props: {
  readonly guide: ChannelGuide;
  readonly mode: UiMode;
  readonly rail: GuideRail;
}) {
  const { guide, rail } = props;
  const { t } = useTranslator();
  if (rail.s === 'loading') {
    return (
      <div class={styles.status}>
        <LoadingLine text={t('live.loading.categories')} />
      </div>
    );
  }
  if (rail.s === 'failed') {
    return (
      <GuideError
        guide={guide}
        id={GUIDE_IDS.railPanel}
        prefix="guide-rail-"
        error={rail.error}
        title={t('live.failed.categories')}
        on={{ retry: () => guide.retry() }}
      />
    );
  }
  return <EmptyState text={t(rail.total === 0 ? 'live.none' : 'live.hidden')} />;
}

/** The categories (US-21 AC3; 05 §5.4): OK shows one's channels, Right goes back to the list. */
function CategoriesPanel({ guide, mode, compact, dir, focusRow }: PanelProps) {
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const rail = useStore(guide.rail);
  const shown = shownOf(rail);
  const Tile = useMemo(() => categoryTile(guide), [guide]);
  const visible = useRef<IndexRange>({ start: 0, end: 0 });
  const onVisible = useMemo(
    () => (range: IndexRange) => {
      visible.current = range;
    },
    [],
  );
  const headingId = `${scoped(GUIDE_IDS.categories)}-title`;
  const onAction = (event: InputEvent, at: FocusTarget): ActionResult => {
    if (event.action === endKey(dir)) {
      if (event.phase === 'down') guide.closeCategories();
      return true;
    }
    return pageKey(event, at, shown.length, visible.current, (index) => focusRow(at.id, index));
  };
  return (
    <FocusZone
      id={GUIDE_IDS.categories}
      layout="column"
      order={0}
      class={cx(styles.panel, styles.categories)}
      defaultChild={shown.length > 0 ? GUIDE_IDS.rail : GUIDE_IDS.categoriesClose}
    >
      <div class={styles.head}>
        <h2 id={headingId} class={cx(styles.heading, styles.headingText)}>
          {t('player.guide.categories')}
        </h2>
        {compact && (
          <Button
            id={GUIDE_IDS.categoriesClose}
            label={t('player.guide.close')}
            icon="close"
            iconOnly
            variant="ghost"
            onPress={() => guide.close()}
            class={styles.close}
          />
        )}
      </div>
      {shown.length > 0 ? (
        <div class={styles.listArea}>
          <div class={UTILITY_CLASSES.cover}>
            <VirtualList
              id={GUIDE_IDS.rail}
              order={1}
              items={shown}
              itemKey={categoryKey}
              Tile={Tile}
              Placeholder={CategoryPlaceholder}
              label={{ labelledBy: headingId }}
              layout={CATEGORY_LIST[mode]}
              entryIndex={() => {
                const current = guide.category.get();
                return current === null ? 0 : Math.max(0, shown.indexOf(current));
              }}
              onAction={onAction}
              onBack={() => {
                guide.back();
                return true;
              }}
              onVisible={onVisible}
            />
          </div>
        </div>
      ) : (
        <div class={styles.message}>
          <RailMessage guide={guide} mode={mode} rail={rail} />
        </div>
      )}
    </FocusZone>
  );
}

/** The TV's painter of channel rows, in the chunk of its own that brings it. */
type GuideRows = Pick<typeof import('../live/tv-rows.tsx'), 'channelRows' | 'TV_GUIDE_CHANNELS'>;

/** The start edge (the TV, the laptop), the end (sideways), over the table (upright), or the Fold's page. */
type GuidePlace = 'start' | 'end' | 'foot' | 'page';

export interface GuideProps {
  readonly guide: ChannelGuide;
  readonly mode: UiMode;
  /** On the upright Fold's second page (J17): the list with no panel, the categories in its place. */
  readonly docked?: boolean;
  /** The edge its sheet comes from (UI-18). */
  readonly place: GuidePlace;
  /** The TV paints its rows (./screen-parts.ts). */
  readonly rows?: GuideRows | undefined;
  /** Stop, from inside the panels (05 §6.2: "Leave"). */
  readonly leave: () => void;
}

/**
 * The panels while open. The focus follows what the panels show: the categories when they open,
 * the channel list (on the row it enters on) when it comes back or a new category's channels are
 * there, a panel's first button when it failed.
 */
export function Guide({ guide, mode, docked = false, place, rows, leave }: GuideProps) {
  const { dir } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const panel = useStore(guide.panel);
  const channels = useStore(guide.channels);
  const rail = useStore(guide.rail);
  const wide = useMediaQuery(mode === 'desktop' ? WIDE_QUERY : null, mode === 'tv');
  const compact = mode === 'touch' || !wide;
  const categories = panel === 'categories';
  const showChannels = !categories || !compact;
  const listKey = channels.s === 'ready' ? `ready:${channels.list.listId}` : channels.s;
  // Entries that join the rail as accounts answer move no focus: only the first ones do.
  const railKey = `${rail.s}:${String(shownOf(rail).length > 0)}`;
  const slow = channels.s === 'loading' && channels.slow;

  const focusRow = useMemo(
    () => (id: string, index: number) => engine.focus(id, { index }),
    [engine],
  );

  // Any focus move inside is input: the 10-s count starts again (US-21 AC4).
  useLayoutEffect(() => engine.focused.subscribe(() => guide.input()), [engine, guide]);

  // Docked, no panel takes the focus: the list only comes to the channel on screen, at each new one.
  const page = docked && panel === 'closed';
  const playing = useStore(guide.playing);
  useLayoutEffect(() => {
    if (!page) return;
    const index = entriesOf(guide.channels.get()).findIndex((e) => e.itemKey === playing);
    const held = engine.focused.get();
    if (index < 0 || held === null || held.id === scoped(GUIDE_IDS.list)) return;
    engine.focus(scoped(GUIDE_IDS.list), { index });
    engine.focus(held.id, held.index === undefined ? {} : { index: held.index });
  }, [engine, scoped, guide, page, playing, listKey]);

  const before = useRef<{ panel: string; list: string; rail: string; slow: boolean } | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { panel, list: listKey, rail: railKey, slow };
    if (page) return;
    if (categories) {
      if (was?.panel === panel && was.rail === railKey) return;
      if (shownOf(rail).length > 0) engine.focus(scoped(GUIDE_IDS.rail));
      else if (rail.s === 'failed') engine.focus(scoped(GUIDE_IDS.railPanel));
      else if (compact) engine.focus(scoped(GUIDE_IDS.categoriesClose));
      return;
    }
    if (was?.panel === panel && was.list === listKey && was.slow === slow) return;
    const now = guide.channels.get();
    if (entriesOf(now).length > 0) engine.focus(scoped(GUIDE_IDS.list));
    else if (now.s === 'failed' || now.s === 'cancelled') engine.focus(scoped(GUIDE_IDS.panel));
    else if (slow) engine.focus(scoped(GUIDE_IDS.slow));
    else if (now.s === 'ready' && (guide.across?.notes.get().length ?? 0) > 0) {
      engine.focus(scoped(GUIDE_IDS.retry));
    } else engine.focus(scoped(GUIDE_IDS.title));
  }, [engine, scoped, guide, page, categories, panel, listKey, railKey, rail, slow, compact]);

  const props: PanelProps = { guide, rows, mode, compact, dir, focusRow };
  return (
    <div
      class={styles.guide}
      data-compact={compact ? '' : undefined}
      data-place={place}
      onPointerDown={() => guide.input()}
      onPointerMove={() => guide.input()}
      onWheel={() => guide.input()}
      // A finger scrolling a list sends no pointer move once the browser scrolls.
      onScrollCapture={() => guide.input()}
    >
      <FocusZone
        // A node keeps its type: the page and the categories over it are two.
        key={page ? 'page' : 'panel'}
        id={page ? GUIDE_IDS.page : GUIDE_IDS.trap}
        {...(page ? {} : { type: 'trap' as const })}
        layout="row"
        class={styles.panels}
        defaultChild={categories ? GUIDE_IDS.categories : GUIDE_IDS.channels}
        onBack={() => {
          if (page) return false;
          guide.back();
          return true;
        }}
        onAction={(event) => {
          if (page) return undefined;
          guide.input();
          switch (event.action) {
            case 'stop':
              if (event.phase === 'down') leave();
              return true;
            // No pause on live; the play keys and Space never press the focused row either.
            case 'playPause':
            case 'play':
            case 'pause':
            case 'fastForward':
            case 'rewind':
            case 'channelUp':
            case 'channelDown':
              return true;
            default:
              return undefined;
          }
        }}
      >
        <Docked.Provider value={docked}>
          {categories && <CategoriesPanel {...props} />}
          {showChannels && <ChannelsPanel {...props} />}
        </Docked.Provider>
      </FocusZone>
    </div>
  );
}
