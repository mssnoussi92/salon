// Live TV (S10; US-19; 05 §3.1–§3.3, §3.5, §4.6, §4.14, §4.15, §5.4, §5.8). One screen, two
// layout families (05 P1):
// - TV and desktop: the category rail at the inline start, then the toolbar ("Sports · 124
//   channels") over the channel list; on TV the information column of the focused channel at the
//   inline end (05 §3.2: 320 · 800 · 544 TV px). The focus starts in the list (05 §4.6); the rail
//   selects on focus after 350 ms; Right or OK from the rail moves into the list; Left from the
//   list returns to the rail on the selected category; Up from the list's first row reaches the
//   tabs (05 §5.4).
// - Touch, and desktop in a window too narrow for the rail: Category ▾ (the category sheet, with
//   a filter field: providers can have hundreds) and the count over the channel list.
// The lists are UI-04's VirtualList, the logos the kit's Artwork through US-30's pipeline with
// their initials tile. Panels and loading lines are 05 §4.14's and §4.15's, in the list's place:
// the rail stays usable the whole time.
// Favourites (US-25): each row's star is the list's second focus target (UI-04 DESIGN.md §8), so
// Right then OK toggles it (2 presses, 05 §5.9); a click or a tap on it does too, and on touch a
// long press opens the channel's menu (05 §5.8). Favourites heads the rail with a ★; on TV the
// information column says "In Favourites" and, on the star, what OK does there.
// Category options (US-48 through US-63b; 05 §4.6, §4.16, §5.8): ⋯ in the toolbar (Up from the
// list's first row reaches it) and in the phone's header row, a right click on a category of the
// rail or the sheet, a long press there on touch: Hide this category.
// Across the accounts (US-67; ADR-0020 §4): the same screen over either model of ./live-host.ts.
// Grouped, the title counts the accounts, a row says how many sources it has, the information
// column and the row's menu name them, and the list's foot names the accounts left out (./across.tsx);
// one account's under All accounts, "From “‹nickname›”" stands above the toolbar.
import type { GroupNote } from '@salon/core/app';
import {
  writable,
  type Clock,
  type InputEvent,
  type ReadableStore,
  type UiMode,
  type Unsubscribe,
} from '@salon/core/ports';
import type { ActionResult, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Artwork } from '../../components/artwork.tsx';
import { Button } from '../../components/button.tsx';
import { Select } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { TextField } from '../../components/field.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { CategoryRow, ChannelRow, RowSkeleton } from '../../components/rows.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { useApp, useImagePipeline, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';
import { defineScreen } from '../../shell/screen.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useMediaQuery, useTouchLayout } from '../../shell/touch-layout.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { CATEGORY_LIST, CHANNEL_LIST } from '../../virtual/layouts.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { AppErrorPanel } from '../errors/index.ts';
import {
  CategoryOptionsButton,
  useCategoryOptions,
  useCategoryPress,
} from '../languages/category-options.tsx';
import { Sources, sourcesSaid, useOtherSources, useRowSources } from './across.tsx';
import { Foot, listExtent } from './foot.tsx';
import { AboutFailing, FromLine, useFailing } from './from.tsx';
import { isFavourites, starIdOf } from './lists.ts';
import { createLiveHost, type LiveHost } from './live-host.ts';
import type { ListState, LiveEntry, LiveTv } from './live-view.ts';
import styles from './live.module.css';
import { leftAt, nowNextAt, progressAt } from './programmes.ts';
import type { LiveShared } from './types.ts';

const { visuallyHidden, tabularNums } = UTILITY_CLASSES;

const NONE: readonly never[] = [];
const NO_NOTES: ReadableStore<readonly GroupNote[]> = writable(NONE);
const NO_SPAN: ReadableStore<number> = writable(1);
const CATEGORY_SHEET = 'live-categories';
const CHANNEL_MENU = 'live-channel';

/** The kit's look of a control: the ring, the TV fill, hover and press (UI-02a). */
const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

/** A press this long opens the channel's menu (05 §5.8: "Long press … opens its ⋯ menu"). */
export const LONG_PRESS_MS = 500;
/** A finger that moves further is scrolling the list, not pressing a row. */
const LONG_PRESS_SLACK_PX = 10;

/**
 * The rail needs about 800 px: 240 for the rail, the gap, and rows where a name and its programme
 * fit. A narrower window in Desktop mode (a phone switched to Desktop, a narrow laptop window)
 * gets the touch layout's Category ▾ instead. TV scales its whole page with the width (UX-2).
 */
const RAIL_QUERY = '(min-width: 800px)';

const entryKey = (entry: LiveEntry): string => entry.id;

function CategoryPlaceholder() {
  return <RowSkeleton />;
}

function ChannelPlaceholder() {
  return <RowSkeleton art="logo" />;
}

/** The selected category's position among `shown`, for the rail's entry (05 §5.4). */
function selectedIn<E extends LiveEntry, R>(model: LiveTv<E, R>, shown: readonly E[]): number {
  const current = model.selected.get();
  return current === null ? 0 : Math.max(0, shown.indexOf(current));
}

/** A category's name as shown: the provider's, or "Favourites" in the interface language. */
function useCategoryName(): (category: LiveEntry) => string {
  const { t } = useTranslator();
  return useMemo(
    () => (category: LiveEntry) => (isFavourites(category) ? t('live.favourites') : category.name),
    [t],
  );
}

/** The programme on now for a channel, or undefined: the line is absent (05 §4.6). */
function useOnNow<E extends LiveEntry, R>(model: LiveTv<E, R>, row: R): string | undefined {
  const programmes = useStore(model.programmes);
  const now = useStore(model.now);
  return nowNextAt(programmes.get(model.epgKeyOf(row)), now).now?.title;
}

/**
 * A channel row (05 §3.3, §4.6): number, logo over its initials tile, name, the programme on now,
 * and its star (US-25), the list's `second` target: OK, a click or a tap on it toggles the
 * favourite, and the focus stays on it. A row several accounts have says so (US-67).
 */
function channelTile<E extends LiveEntry, R>(model: LiveTv<E, R>) {
  return function ChannelTile({ item: row, control, second }: TileProps<R>) {
    const programme = useOnNow(model, row);
    const starred = useStore(model.starred);
    const sources = useRowSources(model.across?.sourcesOf(row) ?? NONE);
    const item = model.itemOf(row);
    return (
      <ChannelRow
        control={control}
        name={item.title}
        favourite={starred(row)}
        {...(second === undefined ? {} : { star: second })}
        {...(item.num === undefined ? {} : { number: String(item.num) })}
        {...(item.image === undefined ? {} : { logo: item.image })}
        {...(programme === undefined ? {} : { programme })}
        {...(sources === undefined ? {} : { sources })}
        onSelect={() => model.play(row)}
        onToggleFavourite={() => model.toggleFavourite(row)}
      />
    );
  };
}

/** A category of the rail, or of the phone's sheet (`then`: the sheet closes). Favourites has a ★. */
function categoryTile<E extends LiveEntry, R>(model: LiveTv<E, R>, then?: () => void) {
  return function CategoryTile({ item, control }: TileProps<E>) {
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
 * The focus rules that read the engine (05 §4.6, §5.4): the rail's focus selects its category
 * after 350 ms (on the TV's stage: shell/tv/rail.ts), and the list's focus (on a row or its star) is remembered per category.
 */
function useFocusFollow<E extends LiveEntry, R>(model: LiveTv<E, R>, tv: TvLive | null): void {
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
        const listId = model.listId.get();
        const inList = target?.id === scoped(listId) || target?.id === scoped(starIdOf(listId));
        if (inList && index !== undefined) {
          model.remember(model.channels.get()[index] ?? null);
        }
      }),
    [engine, scoped, model, tv],
  );
}

/** The title's count (05 §4.6): in full, and as the phone shortens it beside Category ▾. */
interface Count {
  readonly long: string;
  readonly short: string;
}

/** "124 channels" once the list is there; "124 channels · 2 accounts" for an entry of several. */
function useCount<E extends LiveEntry, R>(model: LiveTv<E, R>): Count | null {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const spans = useStore(model.across?.spans ?? NO_SPAN);
  if (list.s !== 'ready') return null;
  const count = t('live.count', list.channels.length);
  if (spans < 2) return { long: count, short: count };
  return {
    long: `${count} · ${t('live.accounts', spans)}`,
    short: `${count} · ${t('live.accounts.short', spans)}`,
  };
}

/** What every part of the screen takes: the model behind it. */
interface ModelProps<E extends LiveEntry, R> {
  readonly model: LiveTv<E, R>;
}

/** The toolbar's title: "Sports · 124 channels" (05 §4.6), the list's name. */
function Title<E extends LiveEntry, R>(
  props: ModelProps<E, R> & { readonly titleId: string; readonly hidden?: boolean },
) {
  const { model, titleId, hidden = false } = props;
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const count = useCount(model);
  return (
    <h1 id={titleId} class={hidden ? visuallyHidden : styles.title}>
      {category === null || isFavourites(category) ? (
        <span class={styles.name}>
          {t(category === null ? 'header.tab.live' : 'live.favourites')}
        </span>
      ) : (
        <ProviderText text={category.name} as="span" class={styles.name} />
      )}
      {count !== null && (
        <span class={cx(styles.count, model.across !== undefined && styles.countAcross)}>
          {` · ${count.long}`}
        </span>
      )}
    </h1>
  );
}

/**
 * The line over the list while it loads: "Loading the categories…" or "Loading Sports…" (the
 * kit's line shows itself after 500 ms), after 8 s "The provider is slow to answer." and Cancel
 * (05 §4.15.1). Nothing otherwise.
 */
function StatusLine<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  const list = useStore(model.list);
  const category = useStore(model.selected);
  if (list.s === 'loading' && list.slow) {
    return (
      <FocusZone id="slow" layout="row" order={1} class={cx(styles.status, styles.slow)}>
        <p class={styles.slowText} role="status">
          {t('live.slow')}
        </p>
        <Button
          id="cancel"
          label={t('live.cancel')}
          variant="ghost"
          onPress={() => model.cancel()}
        />
      </FocusZone>
    );
  }
  const loading =
    rail.s === 'loading'
      ? t('live.loading.categories')
      : list.s === 'loading' && category !== null
        ? t('live.loading', category.name)
        : null;
  if (loading === null) return null;
  return (
    <div class={styles.status}>
      <LoadingLine text={loading} />
    </div>
  );
}

/** The empty state's Try again, when an account is missing from what came. */
const EMPTY_RETRY = 'retry';

/** An account is left out of what is on screen: trying again may bring its channels. */
function useWithout<E extends LiveEntry, R>(model: LiveTv<E, R>): boolean {
  return useStore(model.across?.notes ?? NO_NOTES).length > 0;
}

/** The panel in the list's place (05 §4.14.1, §4.15.2): empty, failed, cancelled, too large. */
function Panel<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    readonly mode: UiMode;
    readonly list: ListState<R>;
    readonly toRail: () => void;
  },
) {
  const { t } = useTranslator();
  const { model, list } = props;
  const category = useStore(model.selected);
  const without = useWithout(model);
  const retry = () => model.retry();
  if (list.s === 'ready') {
    // The accounts that answered have nothing here, but one didn't answer (the foot says which).
    return without ? (
      <EmptyState
        text={t('live.empty')}
        action={{ id: EMPTY_RETRY, label: t('live.retry'), onPress: retry }}
      />
    ) : (
      <EmptyState text={t('live.empty')} />
    );
  }
  if (list.s !== 'failed' && list.s !== 'cancelled') return null;
  const name = category?.name ?? '';
  if (list.s === 'cancelled') {
    // The user stopped a slow load (05 §4.15.1): not an error, so not the error table's.
    return (
      <ErrorPanel
        id="panel"
        icon="info"
        alert={false}
        title={t('live.failed', name)}
        sentence={t('live.failed.cancelled')}
        actions={[{ id: 'retry', label: t('live.retry'), onPress: retry }]}
      />
    );
  }
  // The error table's words (US-51a), "Couldn't load ‹Sports›" where the condition lets the
  // category name itself. The byte guard's Back (ADR-0004 §7) goes to the categories, where
  // another one can be chosen; the compact layout has no rail beside the list, so its Back is the
  // screen's (05 §5.2 row 9: Home).
  return (
    <AboutFailing across={model.across}>
      <AppErrorPanel
        id="panel"
        error={list.error}
        context={{ live: true }}
        title={t('live.failed', name)}
        on={{ retry, back: props.toRail }}
      />
    </AboutFailing>
  );
}

const NO_SLIDE = (): void => undefined;

/** The TV's painter of these rows (UI-21), once its half of the screen is there. */
function usePaintedRows<E extends LiveEntry, R>(model: LiveTv<E, R>, tv: TvLive | null) {
  const images = useImagePipeline();
  const translator = useTranslator();
  const nickname = useNicknames();
  return useMemo(
    () =>
      tv?.channelRows(model, {
        images,
        translator,
        also: (sources) => sourcesSaid(sources, nickname, translator.t)?.also ?? '',
      }),
    [model, tv, images, translator, nickname],
  );
}

/**
 * The channel list (placeholders while it loads), or the panel. The list is keyed by its focus
 * ID, one per category, so each starts at its own place (UI-04 DESIGN.md §5); its rows on screen
 * get their now/next (05 §4.6).
 */
function ChannelArea<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    readonly mode: UiMode;
    readonly tv?: TvLive | null;
    readonly titleId: string;
    readonly toRail: () => void;
  },
) {
  const { model, mode, tv = null, titleId } = props;
  const { engine, scope, scoped } = useFocusEngine();
  const list = useStore(model.list);
  const channels = useStore(model.channels);
  const listId = useStore(model.listId);
  const Tile = useMemo(() => channelTile(model), [model]);
  const rowKey = useMemo(() => (row: R) => model.keyOf(row), [model]);
  const painted = usePaintedRows(model, tv);
  const headerSlides = useHeaderSlide();
  // Over the TV's stage the top line stays (UI-21; 05 §3.2).
  const slide = tv === null ? headerSlides : NO_SLIDE;
  // The TV header follows the list on screen: a new category's list starts at its top (05 §3.2).
  const reported = useRef<{ id: string; scrolled: boolean } | null>(null);
  const onScrolled = useMemo(
    () => (scrolled: boolean) => {
      reported.current = { id: model.listId.get(), scrolled };
      slide(scrolled);
    },
    [model, slide],
  );
  const shown = list.s === 'ready' && channels.length > 0;
  useLayoutEffect(() => {
    if (reported.current?.id !== listId && reported.current?.scrolled === true) {
      reported.current = null;
      slide(false);
    }
  }, [listId, shown, slide]);
  // The focus starts in the list (05 §4.6), once the first category's channels are there: unless
  // the focus has left the screen (a header tab), is in the list already, or has moved on the rail
  // meanwhile (another category looked at, or chosen).
  const settled = useRef(false);
  const first = useRef<string | null>(null);
  if (first.current === null && model.selected.get() !== null) first.current = listId;
  useLayoutEffect(() => {
    if (settled.current || !shown) return;
    settled.current = true;
    // Back from the player on the channel a zap moved it to (US-20; 05 §4.11.3): the list lands
    // there, once the shell has given the screen its saved focus (its effect runs after this one).
    const land = model.landing();
    if (land !== null) {
      void Promise.resolve().then(() => {
        const now = engine.focused.get();
        if (now !== null && !now.id.startsWith(`${scope}/`)) return;
        engine.focus(scoped(model.listId.get()), { index: land });
      });
      return;
    }
    const at = engine.focused.get();
    if (listId !== first.current) return;
    if (at !== null && (!at.id.startsWith(`${scope}/`) || at.id === scoped(listId))) return;
    const rail = model.rail.get();
    if (
      at?.id === scoped('rail') &&
      (rail.s !== 'ready' || at.index !== selectedIn(model, rail.shown))
    ) {
      return;
    }
    engine.focus(scoped(listId));
  }, [engine, scope, scoped, listId, shown, model]);
  const onVisible = useMemo(
    () => (range: { start: number; end: number }) => model.visible(range),
    [model],
  );
  const pillText = usePillText(mode === 'tv');
  const press = useLongPress(model);
  const layout = tv === null ? CHANNEL_LIST[mode] : tv.TV_CHANNELS;
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) {
    return (
      <div class={styles.panelArea}>
        <Panel model={model} mode={mode} list={list} toRail={props.toRail} />
      </div>
    );
  }
  return (
    <div
      class={styles.listArea}
      {...(shown && model.across !== undefined
        ? { style: { maxBlockSize: listExtent(layout, channels.length) } }
        : {})}
      {...press}
    >
      <div class={styles.fill}>
        <VirtualList
          key={listId}
          id={listId}
          order={2}
          items={shown ? channels : NONE}
          loading={loading}
          itemKey={rowKey}
          Tile={Tile}
          Placeholder={ChannelPlaceholder}
          label={{ labelledBy: titleId }}
          layout={layout}
          {...(painted === undefined ? {} : { painted })}
          entryIndex={() => model.entryIndex()}
          onScrolled={onScrolled}
          onVisible={onVisible}
          {...(model.stars ? { second: { id: starIdOf(listId) } } : {})}
          brisk={tv !== null}
          byHand={tv !== null}
          {...(pillText === undefined ? {} : { pillText })}
        />
      </div>
    </div>
  );
}

/** An action of the channel's menu: an icon and a label, as a menu's option looks (05 §8.2). */
function MenuAction(props: {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  readonly onPress: () => void;
}) {
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      role="menuitem"
      class={cx(styles.action, ...CONTROL)}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
      <span class={styles.actionLabel}>{props.label}</span>
    </button>
  );
}

/**
 * A channel's ⋯ menu, from a long press on the phone (05 §5.8) or a right click: Watch, and Add to
 * or Remove from Favourites, whose visible button is the row's star. A sheet; an action closes it.
 * Across the accounts, the row's sources in the order they play, and its source chooser (US-67b):
 * "Play from “Backup”" for each source after the first.
 */
function ChannelMenu<E extends LiveEntry, R>(
  props: ModelProps<E, R> & { readonly row: R; readonly close: () => void },
) {
  const { model, row, close } = props;
  const { t } = useTranslator();
  const starred = useStore(model.starred);
  const others = useOtherSources(model.across?.sourcesOf(row) ?? NONE);
  const on = starred(row);
  const titleId = `${CHANNEL_MENU}-title`;
  return (
    <Sheet
      id={CHANNEL_MENU}
      titleId={titleId}
      title={model.itemOf(row).title}
      onClose={close}
      defaultChild={`${CHANNEL_MENU}.watch`}
    >
      {model.across !== undefined && (
        <Sources sources={model.across.sourcesOf(row)} class={styles.menuSources} />
      )}
      <div role="menu" aria-labelledby={titleId} class={styles.actions}>
        <MenuAction
          id={`${CHANNEL_MENU}.watch`}
          icon="play"
          label={t('live.menu.watch')}
          onPress={() => {
            close();
            model.play(row);
          }}
        />
        {others.map(({ key, source, label }, i) => (
          <MenuAction
            key={key}
            id={`${CHANNEL_MENU}.from-${String(i)}`}
            icon="play"
            label={label}
            onPress={() => {
              close();
              model.across?.playFrom(row, source);
            }}
          />
        ))}
        {model.stars && (
          <MenuAction
            id={`${CHANNEL_MENU}.favourite`}
            icon={on ? 'star-filled' : 'star'}
            label={t(on ? 'live.menu.remove' : 'live.menu.add')}
            onPress={() => {
              close();
              model.toggleFavourite(row);
            }}
          />
        )}
      </div>
    </Sheet>
  );
}

/** The click a lifted finger sends comes at once; a later one is another press's. */
const LIFT_CLICK_MS = 400;

/**
 * After a long press opened the menu, the press's own click (iOS sends one when the finger
 * lifts) is swallowed wherever it lands, so it neither plays the row nor closes the new sheet
 * through its scrim. Only that click: the watch ends at the next press, or soon after the finger
 * lifts, so a key's or a later tap's click goes through.
 */
function swallowLiftClick(clock: Clock, pointer: number): void {
  let timer: Unsubscribe | undefined;
  const swallow = (event: Event): void => {
    event.stopPropagation();
    event.preventDefault();
    stop();
  };
  const lifted = (event: PointerEvent): void => {
    if (event.pointerId === pointer) timer ??= clock.after(LIFT_CLICK_MS, stop);
  };
  const stop = (): void => {
    timer?.();
    document.removeEventListener('click', swallow, true);
    document.removeEventListener('pointerdown', stop, true);
    document.removeEventListener('pointerup', lifted, true);
    document.removeEventListener('pointercancel', lifted, true);
  };
  document.addEventListener('click', swallow, true);
  document.addEventListener('pointerdown', stop, true);
  document.addEventListener('pointerup', lifted, true);
  document.addEventListener('pointercancel', lifted, true);
}

/** The row of the list a pointer event is on, by its tile's `data-focus-index`. */
function rowAt<E extends LiveEntry, R>(
  model: LiveTv<E, R>,
  target: EventTarget | null,
): R | undefined {
  const tile = target instanceof Element ? target.closest('[data-focus-index]') : null;
  const index = Number(tile?.getAttribute('data-focus-index') ?? NaN);
  return Number.isInteger(index) ? model.channels.get()[index] : undefined;
}

interface Press<R> {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly row: R;
  readonly cancel: Unsubscribe;
}

/**
 * The long press on a channel row (touch; 05 §5.8): a finger held 500 ms without moving opens the
 * channel's menu, and the browser's own long-press menu (a logo's "Save image") stays shut. The
 * list holds the timer, not a tile (UI-04: tiles hold no timer). A mouse or a pen never does this.
 */
function useLongPress<E extends LiveEntry, R>(model: LiveTv<E, R>) {
  const { clock, overlays } = useApp();
  const press = useRef<Press<R> | null>(null);
  const end = (): void => {
    press.current?.cancel();
    press.current = null;
  };
  useLayoutEffect(() => end, []);
  const open = (row: R, pointer: number): void => {
    end();
    swallowLiftClick(clock, pointer);
    overlays.openDialog({
      labelledBy: `${CHANNEL_MENU}-title`,
      render: (close) => <ChannelMenu model={model} row={row} close={close} />,
    });
  };
  return {
    onPointerDown(event: PointerEvent): void {
      end();
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      const row = rowAt(model, event.target);
      if (row === undefined) return;
      const pointer = event.pointerId;
      press.current = {
        pointer,
        x: event.clientX,
        y: event.clientY,
        row,
        cancel: clock.after(LONG_PRESS_MS, () => open(row, pointer)),
      };
    },
    onPointerMove(event: PointerEvent): void {
      const now = press.current;
      if (now === null || now.pointer !== event.pointerId) return;
      const moved = Math.max(Math.abs(event.clientX - now.x), Math.abs(event.clientY - now.y));
      if (moved > LONG_PRESS_SLACK_PX) end();
    },
    onPointerUp: end,
    onPointerCancel: end,
    // Android's own long press: the same gesture, so the menu opens at once instead. Across the
    // accounts a right click (a mouse) opens the row's menu too, for its source chooser (US-67b);
    // one account's list keeps the browser's own menu.
    onContextMenu(event: MouseEvent): void {
      const now = press.current;
      if (now !== null) {
        event.preventDefault();
        open(now.row, now.pointer);
        return;
      }
      const row = model.across === undefined ? undefined : rowAt(model, event.target);
      if (row === undefined) return;
      event.preventDefault();
      overlays.openDialog({
        labelledBy: `${CHANNEL_MENU}-title`,
        render: (close) => <ChannelMenu model={model} row={row} close={close} />,
      });
    },
  };
}

/** "412 of 2,000" (05 §4.7), where a held arrow races: the race needs it (virtual/DESIGN.md §17). */
function usePillText(wanted: boolean): ((position: number, total: number) => string) | undefined {
  const { t, format } = useTranslator();
  return useMemo(
    () =>
      wanted
        ? (position, total) => t('live.position', format.number(position), format.number(total))
        : undefined,
    [wanted, t, format],
  );
}

/** The rail (TV, desktop): the visible categories, the selected one marked (05 §4.6). */
function Rail<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    readonly mode: UiMode;
    readonly tv: TvLive | null;
    /** OK on a category: into the list's column, once it has drawn that category. */
    readonly onEnter: () => void;
  },
) {
  const { model, mode, tv, onEnter } = props;
  const { t, dir } = useTranslator();
  const rail = useStore(model.rail);
  const Tile = useMemo(() => categoryTile(model), [model]);
  const shown: readonly E[] = rail.s === 'ready' ? rail.shown : NONE;
  const label = t('live.categories');
  // Several accounts together have many hundreds of categories: a held arrow crosses them too (UI-21).
  const pillText = usePillText(tv !== null);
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
    const enters = category !== undefined && tv?.railKey(model, category, event, dir) === true;
    if (event.action !== 'ok' && !enters) return undefined;
    if (event.phase === 'down' && category !== undefined) {
      model.select(category.id);
      onEnter();
    }
    return true;
  };
  return (
    <nav
      class={tv === null ? styles.rail : cx(tv.TV_PLACES.rail, tv.TV_PLACES.inList)}
      aria-label={label}
      {...press}
    >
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
          layout={tv === null ? CATEGORY_LIST[mode] : tv.TV_CATEGORIES}
          entryIndex={() => selectedIn(model, shown)}
          onAction={onAction}
          brisk={tv !== null}
          byHand={tv !== null}
          {...(pillText === undefined ? {} : { pillText })}
        />
      </div>
    </nav>
  );
}

/**
 * The information column (TV, 05 §4.6): not focusable, it mirrors the focused row: the logo, the
 * number and name, now/next with a progress bar when there is EPG data, and "Press OK to watch".
 * With the focus elsewhere, it shows the channel the list would land on, without the prompt.
 * Across the accounts, the row's sources too, in the order they play (US-67).
 */
function InfoColumn<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t, format } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const focused = useStore(engine.focused);
  const channels = useStore(model.channels);
  const listId = useStore(model.listId);
  const programmes = useStore(model.programmes);
  const now = useStore(model.now);
  const starred = useStore(model.starred);
  const at = focused?.index;
  const onRow = focused?.id === scoped(listId) && at !== undefined;
  const onStar = focused?.id === scoped(starIdOf(listId)) && at !== undefined;
  const row = channels[onRow || onStar ? (at ?? 0) : model.entryIndex()];
  if (row === undefined) return <aside class={styles.info} aria-hidden="true" />;
  const channel = model.itemOf(row);
  const { now: on, next } = nowNextAt(programmes.get(model.epgKeyOf(row)), now);
  const favourite = starred(row);
  return (
    <aside class={styles.info} aria-hidden="true">
      <div class={styles.infoLogo}>
        <Artwork name={channel.title} src={channel.image} shape="logo" width={320} height={180} />
      </div>
      <p class={styles.infoName}>
        {channel.num !== undefined && (
          <span class={cx(styles.infoNumber, tabularNums)}>{String(channel.num)}</span>
        )}
        <ProviderText text={channel.title} as="span" class={styles.infoTitle} />
      </p>
      {on !== undefined && (
        <div class={styles.infoNow}>
          <p class={styles.infoLabel}>
            <span class={styles.infoTag}>{t('live.now')}</span>
            <span class={tabularNums}>
              {t('live.span', format.time(on.start), format.time(on.end))}
            </span>
          </p>
          <ProviderText text={on.title} as="p" class={styles.infoProgramme} />
          <div class={styles.infoProgress}>
            <Thread at={progressAt(on, now)} size="small" class={styles.infoBar} />
            <span class={cx(styles.infoLeft, tabularNums)}>
              {t('live.left', format.duration(leftAt(on, now)))}
            </span>
          </div>
        </div>
      )}
      {next !== undefined && (
        <p class={styles.infoNext}>
          <span class={styles.infoTag}>{t('live.next')}</span>
          <span class={cx(styles.infoNextTime, tabularNums)}>{format.time(next.start)}</span>
          <ProviderText text={next.title} as="span" class={styles.infoNextTitle} />
        </p>
      )}
      {model.across !== undefined && (
        <Sources sources={model.across.sourcesOf(row)} class={styles.infoSources} />
      )}
      {favourite && (
        <p class={styles.infoFavourite}>
          <Icon name="star-filled" />
          <span>{t('live.favourite.in')}</span>
        </p>
      )}
      {onRow && (
        <p class={styles.infoWatch}>
          <Icon name="play" />
          <span>{t('live.watch')}</span>
        </p>
      )}
      {onStar && (
        <p class={styles.infoWatch}>
          <Icon name="star" />
          <span>{t(favourite ? 'live.favourite.ok.remove' : 'live.favourite.ok.add')}</span>
        </p>
      )}
    </aside>
  );
}

/** The panel in place of the whole screen: the categories didn't load, or none is shown. */
function RailPanel<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  if (rail.s === 'failed') {
    return (
      <div class={styles.panelArea}>
        <AboutFailing across={model.across}>
          <AppErrorPanel
            id="panel"
            error={rail.error}
            context={{ live: true }}
            title={t('live.failed.categories')}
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
          <EmptyState text={t('live.none')} />
        ) : (
          <EmptyState
            text={t('live.hidden')}
            action={{
              id: 'languages',
              label: t('live.hidden.action'),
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
function useRailGone<E extends LiveEntry, R>(model: LiveTv<E, R>): boolean {
  const rail = useStore(model.rail);
  return rail.s === 'failed' || (rail.s === 'ready' && rail.shown.length === 0);
}

/** Where the focus enters the list's column: the list, the panel, else nothing yet. */
function useMainEntry<E extends LiveEntry, R>(model: LiveTv<E, R>): string | undefined {
  const list = useStore(model.list);
  const listId = useStore(model.listId);
  const without = useWithout(model);
  if (list.s === 'ready' && list.channels.length > 0) return listId;
  if (list.s === 'ready' && without) return EMPTY_RETRY;
  if (list.s === 'failed' || list.s === 'cancelled') return 'panel';
  return undefined;
}

/** The TV's half of the screen (UI-21): its chunk, or null in the other modes and without it. */
type TvLive = typeof import('./tv-live.tsx');

/** What both layouts take. */
interface LayoutProps<E extends LiveEntry, R> extends ModelProps<E, R> {
  readonly mode: UiMode;
  readonly tv: TvLive | null;
  /** The account the screen, or a failure on it, is about under All accounts; null: no line. */
  readonly from: string | null;
}

/** TV and desktop: the rail, the toolbar over the list, and on TV the information column. */
function PanedLive<E extends LiveEntry, R>({ model, mode, tv, from }: LayoutProps<E, R>) {
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const category = useStore(model.selected);
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const ready = useStore(model.list).s === 'ready';
  const toRail = (): void => engine.focus(scoped('rail'));
  // OK on the rail moves the focus once the new category is drawn, not on the old list: to the
  // first channel, or the panel if the category fails; it stays on the rail meanwhile (05
  // §4.15.1), and a move made meanwhile (an arrow, a tab) wins. The screen waits, not the engine:
  // a zone entered while its list loads would take the first node to get a count, the stars'
  // (UI-04 DESIGN.md §8: the second node registers first).
  const enteredFrom = useRef<FocusTarget | null>(null);
  const [entering, setEntering] = useState(0);
  useLayoutEffect(() => {
    const from = enteredFrom.current;
    if (from === null || entry === undefined) return;
    enteredFrom.current = null;
    const at = engine.focused.get();
    if (at?.id === from.id && at.index === from.index) engine.focus(scoped('main'));
  }, [entering, entry, engine, scoped]);
  const onEnter = useMemo(
    () => () => {
      enteredFrom.current = engine.focused.get();
      setEntering((n) => n + 1);
    },
    [engine],
  );
  useStage(tv === null || gone ? null : { tableTop: 376 });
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
      {tv !== null && <tv.LiveStage />}
      <FocusZone
        id="page"
        layout="row"
        defaultChild={entry === undefined ? 'rail' : 'main'}
        class={place === undefined ? styles.panes : undefined}
      >
        <Rail model={model} mode={mode} tv={tv} onEnter={onEnter} />
        <section
          class={place === undefined ? styles.main : cx(place.main, place.inList)}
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
            {/* On the TV the wall says it (UI-21); the list keeps its name for screen readers. */}
            <div class={place === undefined ? styles.toolbar : place.tools}>
              <Title model={model} titleId={titleId} hidden={tv !== null} />
              {model.canHide(category) && (
                <FocusZone id="toolbar" layout="row" order={0} class={styles.tools}>
                  <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
                </FocusZone>
              )}
            </div>
            <StatusLine model={model} />
            <ChannelArea model={model} mode={mode} tv={tv} titleId={titleId} toRail={toRail} />
            <Foot across={model.across} ready={ready} />
          </FocusZone>
        </section>
        {mode === 'tv' && tv === null && <InfoColumn model={model} />}
      </FocusZone>
      {tv !== null && <tv.LiveWall model={model} />}
    </div>
  );
}

/** Whether a category's name, as shown, holds what was typed, whatever the case and accents. */
function matcher(
  typed: string,
  nameOf: (category: LiveEntry) => string,
): (category: LiveEntry) => boolean {
  const fold = (text: string): string =>
    text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase();
  const wanted = fold(typed.trim());
  return (category) => wanted === '' || fold(nameOf(category)).includes(wanted);
}

/** The kit's sheet is at most this share of the viewport's height (05 §8.2 Sheet: 90vh). */
const SHEET_SHARE = 0.9;

/**
 * The block size of the category sheet's list box, in CSS px, for a full-height sheet (05 §4.6):
 * what the sheet's maximum leaves under its handle, header and filter field. Measured once, when
 * the sheet is laid out with the box still empty, then again when the window's size changes (a
 * rotation, the Fold opened). Never from the matches: typing doesn't move the field or the rows,
 * and the matches stay at the top, above the phone's keyboard. Null until measured.
 */
function useSheetRoom(box: { readonly current: HTMLElement | null }): number | null {
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    // The sheet: the nearest focus zone the box sits in (the filter field is beside the box).
    const sheet = element?.parentElement?.closest<HTMLElement>('[data-focus-id]') ?? null;
    if (element === null || sheet === null) return undefined;
    // The handle, the header, the filter field and the padding: all but the empty box.
    const chrome = sheet.offsetHeight - element.offsetHeight;
    const measure = (): void => {
      const most = parseFloat(getComputedStyle(sheet).maxHeight);
      const tallest = Number.isFinite(most) ? most : innerHeight * SHEET_SHARE;
      setRoom(Math.max(0, Math.floor(tallest - chrome)));
    };
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, [box]);
  return room;
}

/** The category sheet's full list and its filtered list: each its own focus memory (05 §5.5). */
const SHEET_ALL = `${CATEGORY_SHEET}.list`;
const SHEET_FOUND = `${CATEGORY_SHEET}.found`;

/**
 * The category sheet (touch, narrow desktop windows; 05 §4.6): full height, a filter field over
 * the categories, the selected one focused first. Choosing one closes the sheet. The full list and
 * the matches are two lists, each with its own focus memory: clearing the filter brings the full
 * list back where it was (on the selected category), not on a match; each new filter starts its
 * matches at the top.
 */
function CategorySheet<E extends LiveEntry, R>(
  props: ModelProps<E, R> & { readonly mode: UiMode; readonly close: () => void },
) {
  const { model, mode, close } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const rail = useStore(model.rail);
  const nameOf = useCategoryName();
  const [typed, setTyped] = useState('');
  const Tile = useMemo(() => categoryTile(model, close), [model, close]);
  const all: readonly E[] = rail.s === 'ready' ? rail.shown : NONE;
  const shown = useMemo(
    () => (typed === '' ? all : all.filter(matcher(typed, nameOf))),
    [all, typed, nameOf],
  );
  const listId = typed === '' ? SHEET_ALL : SHEET_FOUND;
  // A category's options (05 §5.8): the sheet closes first, so the menu has the screen to itself.
  const options = useCategoryOptions<E>((category) => model.hide(category));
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
  const filter = (text: string): void => {
    // A new filter: the last filter's place is no use to it (before the matches mount).
    if (typed === '' && text !== '') engine.forget(scoped(SHEET_FOUND));
    setTyped(text);
  };
  const title = t('live.categories');
  // One box of a set size (the virtualiser needs one) for the rows and for "No category matches".
  const box = useRef<HTMLDivElement>(null);
  const room = useSheetRoom(box);
  return (
    <Sheet
      id={CATEGORY_SHEET}
      titleId={`${CATEGORY_SHEET}-title`}
      title={title}
      onClose={close}
      defaultChild={listId}
    >
      <div class={styles.filter}>
        <TextField
          id={`${CATEGORY_SHEET}.filter`}
          label={t('live.filter')}
          value={typed}
          onInput={filter}
          autoComplete="off"
        />
      </div>
      <div
        ref={box}
        class={styles.sheetList}
        style={{ blockSize: `${String(room ?? 0)}px` }}
        {...press}
      >
        {shown.length === 0 ? (
          <p class={styles.noMatch}>{t('live.filter.none', typed.trim())}</p>
        ) : (
          <div class={styles.fill}>
            <VirtualList
              key={listId}
              id={listId}
              items={shown}
              itemKey={entryKey}
              Tile={Tile}
              label={title}
              layout={CATEGORY_LIST[mode]}
              entryIndex={() => selectedIn(model, shown)}
            />
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Touch, and narrow desktop windows: Category ▾ and the count over the list (05 §4.6 phone). */
function CompactLive<E extends LiveEntry, R>({ model, mode, from }: Omit<LayoutProps<E, R>, 'tv'>) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const { scoped } = useFocusEngine();
  const titleId = scoped('title');
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  const count = useCount(model);
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const ready = useStore(model.list).s === 'ready';
  const [sheetOpen, setSheetOpen] = useState(false);
  // The phone's Category ▾ shows the category alone (05 §4.6 phone: "[ Sports ▾ ]"); its name
  // still says "Category: Sports".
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
        {...(entry === undefined ? {} : { defaultChild: entry })}
        class={cx(styles.mainZone, styles.compact)}
      >
        <h1 id={titleId} class={visuallyHidden}>
          {category === null ? t('header.tab.live') : nameOf(category)}
          {count !== null && ` · ${count.long}`}
        </h1>
        <FromLine name={from} />
        {category !== null && (
          <FocusZone id="toolbar" layout="row" order={0} class={styles.compactBar}>
            <div class={styles.categorySlot}>
              <Select
                id="category"
                label={t('live.category')}
                value={nameOf(category)}
                expanded={sheetOpen}
                onOpen={openSheet}
                truncate
                labelHidden={phone}
              />
            </div>
            <div class={styles.compactEnd}>
              {count !== null && (
                <p class={styles.countLine}>
                  {phone && count.short !== count.long ? (
                    <>
                      <span aria-hidden="true">{count.short}</span>
                      <span class={visuallyHidden}>{count.long}</span>
                    </>
                  ) : (
                    count.long
                  )}
                </p>
              )}
              {model.canHide(category) && (
                <div class={styles.moreSlot}>
                  <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
                </div>
              )}
            </div>
          </FocusZone>
        )}
        <StatusLine model={model} />
        <ChannelArea model={model} mode={mode} titleId={titleId} toRail={() => model.back()} />
        <Foot across={model.across} ready={ready} />
      </FocusZone>
    </div>
  );
}

/** One model's screen, whichever it is. */
function Live<E extends LiveEntry, R>(
  props: ModelProps<E, R> & {
    readonly tv: TvLive | null;
    readonly from: ReadableStore<string | null>;
  },
) {
  const { model } = props;
  // A switch (US-15) or a resize renders the other layout on the same model: the category and
  // the list stay.
  const mode = useUiMode();
  const tv = mode === 'tv' ? props.tv : null;
  const railFits = useMediaQuery(RAIL_QUERY, true);
  useFocusFollow(model, tv);
  const own = useStore(props.from);
  const failing = useFailing(model.across);
  const from = own ?? failing;
  const compact = mode === 'touch' || (mode === 'desktop' && !railFits);
  return compact ? (
    <CompactLive model={model} mode={mode} from={from} />
  ) : (
    <PanedLive model={model} mode={mode} tv={tv} from={from} />
  );
}

/** The accounts' Live TV together, or the account in use's: another one is another screen. */
function LiveView({ model: host, tv }: ScreenProps<LiveHost> & { readonly tv: TvLive | null }) {
  const live = useStore(host.live);
  return live.s === 'grouped' ? (
    <Live key="grouped" model={live.model} tv={tv} from={host.from} />
  ) : (
    <Live key="one" model={live.model} tv={tv} from={host.from} />
  );
}

/** S10 for one feature instance. `tv`: the TV's half (./tv-screen.ts), where its chunk was asked for. */
export function liveScreen(shared: LiveShared, tv: TvLive | null = null): ScreenModule {
  return defineScreen({
    createModel: (ctx, params) => createLiveHost(ctx, shared, params),
    View: (props) => <LiveView {...props} tv={tv} />,
  });
}
