// The channels on the phone, the Fold and the laptop (UI-17; 05 §2.16, §3.3, §4.6). On touch a row says
// what is on, how far it is, then the channel and when it ends, and its star is a control of its own: one
// tap. On the laptop a row is one line, its star and its ⋯ there under the mouse and with the keyboard's
// focus. A row has one height whatever it says, so a programme that arrives moves nothing. A long press, a
// right click, ⋯ and the laptop's Right open the channel's sheet.
import type { ChannelSource } from '@salon/core/app';
import type { Programme } from '@salon/core/domain';
import type { InputEvent } from '@salon/core/ports';
import { toLogicalDir, isArrow, type ActionResult } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { Plate } from '../../components/plate.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import type { IndexRange } from '../../virtual/window.ts';
import { useCategoryPress } from '../languages/category-options.tsx';
import { useRowSources } from './across.tsx';
import { openChannelSheet } from './channel-sheet.tsx';
import { listExtent } from './foot.tsx';
import frame from './frame.module.css';
import { useKeptPlace } from './kept-place.ts';
import { starIdOf } from './lists.ts';
import type { LiveEntry, LiveTv } from './live-view.ts';
import styles from './page.module.css';
import { nowNextAt, progressAt } from './programmes.ts';
import { Panel, useListEntry, type ModelProps } from './rules.tsx';

const { truncate, visuallyHidden, tabularNums } = UTILITY_CLASSES;
const KEY = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];
const NONE: readonly never[] = [];
const NO_SOURCES: readonly ChannelSource[] = [];

/** Touch: a row every 98 px, 34 of them air (05 §3.3). */
const TOUCH_ROWS: ListLayout = {
  kind: 'list',
  scroll: 'native',
  axis: 'block',
  tileSize: 98,
  gap: 0,
  padding: { start: 0, end: 0, cross: 0 },
  anchor: LIST_ANCHOR,
};
/** The laptop: rows of 56, room for the keyboard's ring around them. */
const LAPTOP_ROWS: ListLayout = {
  ...TOUCH_ROWS,
  tileSize: 56,
  gap: 4,
  padding: { start: 8, end: 8, cross: 8 },
};

interface RowSays {
  readonly title: string;
  readonly image: string | undefined;
  readonly number: string | undefined;
  readonly on: Programme | undefined;
  readonly now: number;
  readonly favourite: boolean;
  /** The accounts it can play from, when there are several (05 §4.6). */
  readonly sources: { readonly count: number; readonly spoken: string } | undefined;
}

function useRow<E extends LiveEntry, R>(model: LiveTv<E, R>, row: R): RowSays {
  const programmes = useStore(model.programmes);
  const now = useStore(model.now);
  const favourite = useStore(model.starred)(row);
  const from = model.across?.sourcesOf(row) ?? NO_SOURCES;
  const said = useRowSources(from);
  const { title, image, num } = model.itemOf(row);
  const { now: on } = nowNextAt(programmes.get(model.epgKeyOf(row)), now);
  return {
    title,
    image,
    number: num === undefined ? undefined : String(num),
    on,
    now,
    favourite,
    sources:
      said === undefined
        ? undefined
        : { count: from.length, spoken: said.also === '' ? `, ${said.count}` : said.also },
  };
}

/** The `sources` icon and how many; screen readers hear which others: ", also on Backup". */
function Sources({ sources }: Pick<RowSays, 'sources'>): ComponentChildren {
  if (sources === undefined) return null;
  return (
    <>
      <span class={cx(styles.sources, tabularNums)} aria-hidden="true">
        <Icon name="sources" size="inline" />
        {String(sources.count)}
      </span>
      <span class={visuallyHidden}>{sources.spoken}</span>
    </>
  );
}

/** The number and the channel's name: the row's name begins with them, wherever they stand. */
function Channel({ number, title }: Pick<RowSays, 'number' | 'title'>): ComponentChildren {
  return (
    <>
      {number !== undefined && <span class={cx(styles.number, tabularNums)}>{number}</span>}
      <ProviderText as="span" text={title} class={cx(styles.name, truncate)} />
    </>
  );
}

function touchTile<E extends LiveEntry, R>(model: LiveTv<E, R>) {
  return function TouchRow({ item: row, control, second }: TileProps<R>) {
    const { t, format } = useTranslator();
    const { on, now, sources, favourite, ...channel } = useRow(model, row);
    return (
      <div class={styles.row}>
        <button
          {...control}
          type="button"
          class={cx(styles.rowKey, ...KEY)}
          onClick={() => model.play(row)}
        >
          <Plate name={channel.title} logo={channel.image} class={styles.plate} />
          {/* The channel comes first in the document, so that it is said first; it is drawn last. */}
          <span class={cx(styles.words, on === undefined && styles.alone)}>
            <span class={styles.line}>
              <Channel {...channel} />
              <Sources sources={sources} />
              {on !== undefined && (
                <span class={cx(styles.ends, tabularNums)}>
                  {t('live.ends.at', format.time(on.end))}
                </span>
              )}
            </span>
            {on !== undefined && (
              <>
                <Thread at={progressAt(on, now)} size="small" class={styles.thread} />
                <ProviderText as="span" text={on.title} class={cx(styles.programme, truncate)} />
              </>
            )}
          </span>
        </button>
        {second !== undefined && (
          <button
            {...second}
            type="button"
            class={cx(styles.star, ...KEY)}
            aria-label={t('components.favourite')}
            aria-pressed={favourite ? 'true' : 'false'}
            onClick={() => model.toggleFavourite(row)}
          >
            <Icon name={favourite ? 'star-filled' : 'star'} />
          </button>
        )}
      </div>
    );
  };
}

function laptopTile<E extends LiveEntry, R>(model: LiveTv<E, R>, open: (row: R) => void) {
  return function LaptopRow({ item: row, control }: TileProps<R>) {
    const { t, format } = useTranslator();
    const { on, sources, favourite, ...channel } = useRow(model, row);
    return (
      <div class={styles.row}>
        <button
          {...control}
          type="button"
          class={cx(styles.rowKey, ...KEY)}
          onClick={() => model.play(row)}
        >
          <Plate name={channel.title} logo={channel.image} class={styles.plate} />
          <span class={cx(styles.channel, on === undefined && styles.noGuide)}>
            <Channel {...channel} />
          </span>
          <span class={cx(styles.programme, truncate)}>
            {on !== undefined && <ProviderText text={on.title} />}
          </span>
          <span class={cx(styles.ends, tabularNums)}>
            {on !== undefined && t('live.ends.at', format.time(on.end))}
          </span>
          {model.across !== undefined && (
            <span class={styles.sourcesPlace}>
              <Sources sources={sources} />
            </span>
          )}
        </button>
        {/* The mouse's own: by keys, Right opens the sheet, the favourite first (05 §4.6). */}
        {model.stars && (
          <button
            type="button"
            tabIndex={-1}
            class={cx(styles.star, favourite && styles.starOn, INTERACTION_CLASSES.control)}
            aria-label={t('components.favourite')}
            aria-pressed={favourite ? 'true' : 'false'}
            onClick={() => model.toggleFavourite(row)}
          >
            <Icon name={favourite ? 'star-filled' : 'star'} />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          class={cx(styles.more, INTERACTION_CLASSES.control)}
          aria-label={t('live.sheet.open', channel.title)}
          aria-haspopup="dialog"
          onClick={() => open(row)}
        >
          <Icon name="more" />
        </button>
      </div>
    );
  };
}

function RowPlaceholder() {
  return (
    <div class={styles.row}>
      <span class={cx(styles.rowKey, styles.waiting)}>
        <Skeleton class={styles.plateWaiting} />
        <span class={styles.wordsWaiting}>
          <Skeleton shape="text" />
          <Skeleton shape="text" short />
        </span>
      </span>
    </div>
  );
}

interface ChannelListProps<E extends LiveEntry, R> extends ModelProps<E, R> {
  readonly touch: boolean;
  /** The list's name for screen readers. */
  readonly titleId: string;
  /** The panel's Back: to the categories, or out of the screen where they aren't beside the list. */
  readonly toRail: () => void;
  /** Something stands under the list, so it is no longer than its rows. */
  readonly footed: boolean;
  /** The mouse rests on a row, or on none (the laptop's wall). */
  readonly onHover?: (index: number | null) => void;
}

const indexOf = (target: EventTarget | null): number | null => {
  const tile = target instanceof Element ? target.closest('li, [role="listitem"]') : null;
  const at = tile?.querySelector('[data-focus-index]')?.getAttribute('data-focus-index');
  return at === undefined || at === null ? null : Number(at);
};

/**
 * The channel list (placeholders while it loads), or the panel in its place (05 §4.14, §4.15). The list
 * is keyed by its focus ID, one per category, so each starts at its own place (UI-04 DESIGN.md §5); its
 * rows on screen get their now/next (05 §4.6).
 */
export function ChannelList<E extends LiveEntry, R>(props: ChannelListProps<E, R>) {
  const { model, touch, titleId, onHover } = props;
  const { overlays } = useApp();
  const { dir } = useTranslator();
  const list = useStore(model.list);
  const channels = useStore(model.channels);
  const listId = useStore(model.listId);
  const open = useMemo(
    () =>
      (row: R): void =>
        openChannelSheet(overlays, model, row),
    [overlays, model],
  );
  const Tile = useMemo(
    () => (touch ? touchTile(model) : laptopTile(model, open)),
    [model, touch, open],
  );
  const rowKey = useMemo(() => (row: R) => model.keyOf(row), [model]);
  const press = useCategoryPress((index) => channels[index], open);
  const shown = list.s === 'ready' && channels.length > 0;
  useListEntry(model, shown);
  const layout = touch ? TOUCH_ROWS : LAPTOP_ROWS;
  const box = useRef<HTMLDivElement>(null);
  const toTop = useMemo(
    () =>
      (index: number): void => {
        const scroller = box.current?.querySelector<HTMLElement>(`.${frame.scroller ?? ''}`);
        if (scroller === null || scroller === undefined) return;
        // At once, as the list's own first place: its style makes every other write glide.
        scroller.style.scrollBehavior = 'auto';
        scroller.scrollTop = index * (layout.tileSize + layout.gap);
        scroller.style.scrollBehavior = '';
      },
    [layout],
  );
  const { seen } = useKeptPlace(model, shown, toTop);
  const latest = useRef(seen);
  latest.current = seen;
  const onVisible = useMemo(
    () =>
      (range: IndexRange): void => {
        latest.current(range);
        model.visible(range);
      },
    [model],
  );
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) return <Panel model={model} list={list} toRail={props.toRail} />;
  // The laptop: toward the end of a row is its sheet (05 §4.6, J6).
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    if (touch || !isArrow(event.action) || toLogicalDir(event.action, dir) !== 'next')
      return undefined;
    const row = at.index === undefined ? undefined : channels[at.index];
    if (event.phase === 'down' && row !== undefined) open(row);
    return true;
  };
  return (
    <div
      ref={box}
      class={cx(frame.list, !props.footed && frame.toFoot)}
      {...(shown && props.footed
        ? { style: { maxBlockSize: listExtent(layout, channels.length) } }
        : {})}
      {...press}
      {...(onHover === undefined
        ? {}
        : {
            onPointerOver: (event: PointerEvent) => {
              if (event.pointerType === 'mouse') onHover(indexOf(event.target));
            },
            onPointerLeave: () => onHover(null),
          })}
    >
      <div class={frame.fill}>
        <VirtualList
          key={listId}
          id={listId}
          order={2}
          items={shown ? channels : NONE}
          loading={loading}
          itemKey={rowKey}
          Tile={Tile}
          Placeholder={RowPlaceholder}
          label={{ labelledBy: titleId }}
          layout={layout}
          class={frame.scroller ?? ''}
          entryIndex={() => model.entryIndex()}
          onAction={onAction}
          onVisible={onVisible}
          {...(model.stars && touch ? { second: { id: starIdOf(listId) } } : {})}
        />
      </div>
    </div>
  );
}
