// Live TV on the TV (S10; US-19; 05 §3.2, §4.6, §4.14, §4.15, §5.4), as it is until the TV's part of
// UI-17: the phone, the Fold and the laptop have ./page-live.tsx. What both share is in ./rules.tsx.
// - The category rail at the inline start, then the channel list, and the information column of the
//   focused channel at the inline end (320 · 800 · 544 TV px); on the TV's stage (UI-21, `tv`) the wall
//   instead of that column. The focus starts in the list; the rail selects on focus after 350 ms; Right or
//   OK from the rail moves into the list; Left from the list returns to the rail on the selected category;
//   Up from the list's first row reaches ⋯ Category options, then the tabs.
// - The lists are UI-04's VirtualList, the logos the kit's Artwork through US-30's pipeline with
//   their initials tile. Panels and loading lines stand in the list's place: the rail stays usable.
// - Favourites (US-25): each row's star is the list's second focus target (UI-04 DESIGN.md §8), so
//   Right then OK toggles it (2 presses, 05 §5.9). Favourites heads the rail with a ★; the information
//   column says "In Favourites" and, on the star, what OK does there.
// - Across the accounts (US-67; ADR-0020 §4): the same screen over either model of ./live-host.ts.
//   Grouped, the title counts the accounts, a row says how many sources it has, the information
//   column names them, and the list's foot names the accounts left out (./across.tsx); one account's under
//   All accounts, "From “‹nickname›”" stands above the toolbar.
import type { ChannelSource } from '@salon/core/app';
import type { InputEvent, ReadableStore } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { Artwork } from '../../components/artwork.tsx';
import { cx } from '../../components/control.ts';
import { CategoryRow, ChannelRow, RowSkeleton } from '../../components/rows.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useImagePipeline } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { CATEGORY_LIST, CHANNEL_LIST } from '../../virtual/layouts.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import {
  CategoryOptionsButton,
  useCategoryOptions,
  useCategoryPress,
} from '../languages/category-options.tsx';
import { sourcesSaid, useNamedSources, useRowSources } from './across.tsx';
import { Foot, listExtent } from './foot.tsx';
import { FromLine, useFailing } from './from.tsx';
import { isFavourites, starIdOf } from './lists.ts';
import type { LiveHost } from './live-host.ts';
import type { LiveParts } from './live-root.tsx';
import type { LiveEntry, LiveTv } from './live-view.ts';
import styles from './live.module.css';
import { leftAt, nowNextAt, progressAt } from './programmes.ts';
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
  useMainEntry,
  useRailGone,
  type ModelProps,
} from './rules.tsx';

const { visuallyHidden, tabularNums } = UTILITY_CLASSES;

const NONE: readonly never[] = [];

function CategoryPlaceholder() {
  return <RowSkeleton />;
}

function ChannelPlaceholder() {
  return <RowSkeleton art="logo" />;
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
    readonly tv: TvLive | null;
    readonly titleId: string;
    readonly toRail: () => void;
  },
) {
  const { model, tv, titleId } = props;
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
  useListEntry(model, shown);
  const onVisible = useMemo(
    () => (range: { start: number; end: number }) => model.visible(range),
    [model],
  );
  const pillText = usePillText();
  const layout = tv === null ? CHANNEL_LIST.tv : tv.TV_CHANNELS;
  const loading = list.s === 'loading' || list.s === 'none';
  if (!loading && !shown) {
    return <Panel model={model} list={list} toRail={props.toRail} />;
  }
  return (
    <div
      class={styles.listArea}
      {...(shown && model.across !== undefined
        ? { style: { maxBlockSize: listExtent(layout, channels.length) } }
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
    readonly tv: TvLive | null;
    /** OK on a category: into the list's column, once it has drawn that category. */
    readonly onEnter: () => void;
  },
) {
  const { model, tv, onEnter } = props;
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
          layout={tv === null ? CATEGORY_LIST.tv : tv.TV_CATEGORIES}
          entryIndex={() => selectedIn(model, shown)}
          onAction={onAction}
          brisk={tv !== null}
          byHand={tv !== null}
          {...(tv === null ? {} : { pillText })}
        />
      </div>
    </nav>
  );
}

/**
 * A row's sources in the order they play, a line each, the first "(plays first)" (05 §4.6): the
 * information column's (TV). An account that has the channel more than
 * once says which one: "Backup · Channel A HD".
 */
function Sources(props: {
  readonly sources: readonly ChannelSource[];
  readonly class?: string | undefined;
}) {
  const { t } = useTranslator();
  const lines = useNamedSources(props.sources);
  if (lines.length === 0) return null;
  return (
    <div class={cx(styles.sources, props.class)}>
      <p class={styles.sourcesTitle}>{t('live.sources.title', lines.length)}</p>
      {lines.map(({ key, name, which }, i) => (
        <p key={key} class={styles.source}>
          <ProviderText text={name} />
          {which !== undefined && (
            <span class={styles.sourceNote}>
              {' · '}
              <ProviderText text={which} />
            </span>
          )}
          {i === 0 && lines.length > 1 && (
            <span class={styles.sourceNote}>{` ${t('live.sources.first')}`}</span>
          )}
        </p>
      ))}
    </div>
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

/** The TV's half of the screen (UI-21): its chunk, or null without it. */
type TvLive = typeof import('./tv-live.tsx');

interface LayoutProps<E extends LiveEntry, R> extends ModelProps<E, R> {
  readonly tv: TvLive | null;
  /** The account the screen, or a failure on it, is about under All accounts; null: no line. */
  readonly from: string | null;
}

/** The rail, the toolbar over the list, and the information column or the wall. */
function PanedLive<E extends LiveEntry, R>({ model, tv, from }: LayoutProps<E, R>) {
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const category = useStore(model.selected);
  const entry = useMainEntry(model);
  const gone = useRailGone(model);
  const ready = useStore(model.list).s === 'ready';
  const toRail = (): void => engine.focus(scoped('rail'));
  const onEnter = useEnterList(entry);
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
        <Rail model={model} tv={tv} onEnter={onEnter} />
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
            <ChannelArea model={model} tv={tv} titleId={titleId} toRail={toRail} />
            <Foot across={model.across} ready={ready} />
          </FocusZone>
        </section>
        {tv === null && <InfoColumn model={model} />}
      </FocusZone>
      {tv !== null && <tv.LiveWall model={model} />}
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
  const { model, tv } = props;
  useFocusFollow(model, tv?.RAIL_STEP_MS);
  const own = useStore(props.from);
  const failing = useFailing(model.across);
  return <PanedLive model={model} tv={tv} from={own ?? failing} />;
}

/**
 * The accounts' Live TV together, or the account in use's: another one is another screen. `tv`: the TV's
 * half (./tv-screen.ts), where its chunk was asked for.
 */
export function TvLiveView({ host, tv }: { readonly host: LiveHost; readonly tv: TvLive | null }) {
  const live = useStore(host.live);
  return live.s === 'grouped' ? (
    <Live key="grouped" model={live.model} tv={tv} from={host.from} />
  ) : (
    <Live key="one" model={live.model} tv={tv} from={host.from} />
  );
}

/** Without the TV's stage. */
export const TvPlain: LiveParts['View'] = ({ host }) => <TvLiveView host={host} tv={null} />;

export { liveScreen } from './live-root.tsx';
