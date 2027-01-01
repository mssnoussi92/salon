// Search (S14, `#/search`; US-37; 05 §4.10): one field, then what every account searched has: channels,
// films, series, each title one card. Here the phone, the Fold and the laptop; the TV's look is a chunk
// of its own (tv-search.tsx, UI-10) over the same model, and what they share is in parts.tsx.
// - Touch: the field under the title's line, where the keyboard doesn't cover it; the filter in the
//   table's slot, and beside the field on a phone held sideways, whose table has no room for it.
// - The laptop: the field on the wall beside the title, the filter at the head of the table.
// - All: a phone held upright has the first channels as rows and the first films and series as rails;
//   "Show all 50" chooses the filter, which has the whole list. Elsewhere every group is a rail.
// - The results scroll in their own box under the field, so nothing passes over the wall's light.
// - Nothing moves under a finger (search-model.ts `among`); Back finds the results as they were.
import type { SearchCard, SearchService } from '@salon/core/app';
import type { CatalogueKind } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { createContext } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { ChannelTile, PosterCard, type CardAccountProps } from '../../components/cards.tsx';
import { Tab } from '../../components/choice.tsx';
import { cx, type ControlBinding } from '../../components/control.ts';
import { ChannelRow } from '../../components/rows.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { lazyPart } from '../../shell/lazy-part.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useTableSlot, useWall } from '../../shell/stage/use-stage.ts';
import { useTouchLayout } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { ListLayout } from '../../virtual/geometry.ts';
import { CHANNEL_LIST } from '../../virtual/layouts.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualGrid } from '../../virtual/virtual-grid.tsx';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { useRowSources } from '../live/across.tsx';
import { FIRST_FEW } from './groups.ts';
import { gridLayout, type ResultScreen } from './layouts.ts';
import {
  cardKey,
  chipsOf,
  Found,
  Nothing,
  ONE_ACCOUNT,
  PART_WORDS,
  Status,
  useAmong,
  useFirstCards,
  useTwins,
} from './parts.tsx';
import { railBox, railLayout, type RailScreen } from './rail-layouts.ts';
import { FIELD, SearchField } from './search-field.tsx';
import { createSearchModel, type SearchModel } from './search-model.ts';
import styles from './search.module.css';
import type { ResultGroup, SearchDeps, SearchPart } from './types.ts';

const PARTS = ['all', 'live', 'movie', 'series'] as const satisfies readonly SearchPart[];

/** What the tiles read, so that each keeps its identity across renders (UI-04 DESIGN.md §9). */
interface Drawn {
  readonly model: SearchModel;
  readonly kind: CatalogueKind;
  /** The cards that name their account under their title. */
  readonly twins: ReadonlySet<string>;
}
const DrawnContext = createContext<Drawn | null>(null);

function useDrawn(): Drawn {
  const drawn = useContext(DrawnContext);
  if (drawn === null) throw new Error('search: a card is used outside its group');
  return drawn;
}

/** What a card says of its account: nothing with one account shown. */
function useCardAccount(card: SearchCard): CardAccountProps {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const together = useStore(useApp().accounts?.together ?? ONE_ACCOUNT);
  const { twins } = useDrawn();
  const name = together ? nickname(card.sources[0].accountId) : undefined;
  if (name === undefined) return {};
  const from = t('home.card.from', name);
  return twins.has(card.key) ? { from, account: name } : { from };
}

function PosterTile({ item: card, control }: TileProps<SearchCard>) {
  const { model, kind } = useDrawn();
  const account = useCardAccount(card);
  const { title, year, image } = card.sources[0].item;
  return (
    <PosterCard
      control={control}
      title={title}
      chips={chipsOf(card)}
      {...(year === undefined ? {} : { year: String(year) })}
      {...(image === undefined ? {} : { art: image })}
      {...account}
      onSelect={() => model.open(kind, card)}
    />
  );
}

function PlateTile({ item: card, control }: TileProps<SearchCard>) {
  const { model, kind } = useDrawn();
  const account = useCardAccount(card);
  const { title, image } = card.sources[0].item;
  return (
    <ChannelTile
      control={control}
      name={title}
      {...(image === undefined ? {} : { logo: image })}
      {...account}
      onSelect={() => model.open(kind, card)}
    />
  );
}

/** A channel as Live TV's rows have it: its number, and how many sources it has (05 §4.6). */
function Row({ card, control }: { readonly card: SearchCard; readonly control: ControlBinding }) {
  const { model } = useDrawn();
  const sources = useRowSources(card.sources);
  const { title, image, num } = card.sources[0].item;
  return (
    <ChannelRow
      control={control}
      name={title}
      favourite={false}
      {...(num === undefined ? {} : { number: String(num) })}
      {...(image === undefined ? {} : { logo: image })}
      {...(sources === undefined ? {} : { sources })}
      onSelect={() => model.open('live', card)}
    />
  );
}

const RowTile = ({ item, control }: TileProps<SearchCard>) => <Row card={item} control={control} />;

/** One of the first channels, outside a virtual list: six rows at most. */
function RowItem({ card, index }: { readonly card: SearchCard; readonly index: number }) {
  const ref = useFocusItem(`row.live.${String(index)}`, { order: index });
  return <Row card={card} control={{ ref }} />;
}

/** Back from a filter is All; from All it is the shell's: Home (05 §5.2). */
function toAll(model: SearchModel): boolean {
  if (model.part.get() === 'all') return false;
  model.choose('all');
  return true;
}

/**
 * The filter: All · Channels · Films · Series. In the slot, or on the page. Back is its own: in the
 * slot it lies in the table's scope, where the page's doesn't reach.
 */
function Parts({ model }: { readonly model: SearchModel }) {
  const { t } = useTranslator();
  const part = useStore(model.part);
  return (
    <div role="tablist" aria-label={t('search.parts')} class={styles.parts}>
      <FocusZone
        id="parts"
        layout="row"
        order={1}
        defaultChild={`part.${part}`}
        onBack={() => toAll(model)}
        class={styles.keys}
      >
        {PARTS.map((each) => (
          <Tab
            key={each}
            id={`part.${each}`}
            kind="tab"
            label={t(PART_WORDS[each])}
            selected={each === part}
            onSelect={() => model.choose(each)}
          />
        ))}
      </FocusZone>
    </div>
  );
}

const railOf = (screen: ResultScreen): RailScreen => (screen === 'landscape' ? 'phone' : screen);
const isTouch = (screen: ResultScreen): boolean => screen !== 'desktop';

const rails = new Map<string, ListLayout>();
/** One layout object per rail and screen: a new object makes the list measure again. */
function layoutOf(kind: CatalogueKind, screen: ResultScreen, named: boolean): ListLayout {
  const key = `${kind === 'live' ? 'channels' : 'posters'} ${screen} ${named ? 'named' : ''}`;
  let layout = rails.get(key);
  if (layout === undefined) {
    layout = railLayout(kind === 'live' ? 'channels' : 'posters', railOf(screen), named);
    rails.set(key, layout);
  }
  return layout;
}

/** A group under All: its title and how many, then its first cards, or all of them where a rail can. */
function Group(props: {
  readonly model: SearchModel;
  readonly group: ResultGroup;
  readonly screen: ResultScreen;
  readonly order: number;
}) {
  const { model, group, screen, order } = props;
  const { kind, cards } = group;
  const { t, format } = useTranslator();
  const { scoped } = useFocusEngine();
  const touch = isTouch(screen);
  const asRows = kind === 'live' && screen === 'phone';
  const shown = useMemo(
    () => (touch ? cards.slice(0, asRows ? group.rows : FIRST_FEW) : cards),
    [cards, touch, asRows, group.rows],
  );
  const twins = useTwins(shown);
  const drawn = useMemo(() => ({ model, kind, twins }), [model, kind, twins]);
  const titleId = scoped(`title-${kind}`);
  const name = t(PART_WORDS[kind]);
  const layout = layoutOf(kind, screen, twins.size > 0);
  const box = railBox(layout);
  const rows = asRows ? shown.length : 0;
  const { key, onScrolled } = useFirstCards(model, kind, cards);
  useLayoutEffect(() => {
    if (asRows) model.seen(kind, rows);
  }, [model, kind, asRows, rows]);
  return (
    <FocusZone id={`group.${kind}`} layout="column" order={order} as="section" class={styles.group}>
      <div class={styles.groupLine}>
        <h2 id={titleId} class={styles.groupTitle}>
          {name}
          <span class={styles.count}>{` · ${format.number(cards.length)}`}</span>
        </h2>
        {touch && cards.length > shown.length && (
          <Button
            id={`all.${kind}`}
            label={t('search.all', cards.length)}
            variant="ghost"
            onPress={() => model.choose(kind)}
            class={styles.all}
            focus={{ order: 0 }}
          />
        )}
      </div>
      <DrawnContext.Provider value={drawn}>
        {asRows ? (
          <FocusZone id="row.live" layout="column" order={1} class={styles.rows}>
            {shown.map((card, i) => (
              <RowItem key={card.key} card={card} index={i} />
            ))}
          </FocusZone>
        ) : (
          <div
            class={styles.rail}
            style={{ '--rail-block': box.block, '--rail-pad-start': box.start }}
          >
            <VirtualList<SearchCard>
              key={key}
              id={`row.${kind}`}
              label={{ labelledBy: titleId }}
              layout={layout}
              order={1}
              items={shown}
              itemKey={cardKey}
              Tile={kind === 'live' ? PlateTile : PosterTile}
              onScrolled={onScrolled}
              onVisible={({ end }) => model.seen(kind, end)}
              {...(styles.railViewport === undefined ? {} : { class: styles.railViewport })}
            />
          </div>
        )}
      </DrawnContext.Provider>
    </FocusZone>
  );
}

/** One kind, whole: a grid, or rows of channels on a phone held upright. */
function Whole(props: {
  readonly model: SearchModel;
  readonly group: ResultGroup;
  readonly screen: ResultScreen;
}) {
  const { model, group, screen } = props;
  const { kind, cards } = group;
  const { t } = useTranslator();
  const twins = useTwins(cards);
  const drawn = useMemo(() => ({ model, kind, twins }), [model, kind, twins]);
  const { key, onScrolled } = useFirstCards(model, kind, cards);
  const common = {
    id: `row.${kind}`,
    label: t(PART_WORDS[kind]),
    items: cards,
    itemKey: cardKey,
    onScrolled,
    onVisible: ({ end }: { readonly end: number }) => model.seen(kind, end),
  } as const;
  return (
    <DrawnContext.Provider value={drawn}>
      <div class={cx(styles.fill, UTILITY_CLASSES.cover)}>
        {kind === 'live' && screen === 'phone' ? (
          <VirtualList<SearchCard>
            key={key}
            {...common}
            layout={CHANNEL_LIST.touch}
            Tile={RowTile}
          />
        ) : (
          <VirtualGrid<SearchCard>
            key={key}
            {...common}
            layout={gridLayout(kind, screen, twins.size > 0)}
            Tile={kind === 'live' ? PlateTile : PosterTile}
          />
        )}
      </div>
    </DrawnContext.Provider>
  );
}

/** The results' own box: where it stands is Back's, and who is among them is told to the model. */
function Results({
  model,
  screen,
}: {
  readonly model: SearchModel;
  readonly screen: ResultScreen;
}) {
  const { engine, scoped } = useFocusEngine();
  const part = useStore(model.part);
  const groups = useStore(model.groups);
  const box = useRef<HTMLDivElement>(null);

  useAmong(model);
  // A finger that scrolls the results wants them, not the keyboard over them.
  useEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    const close = (): void => {
      const { activeElement } = element.ownerDocument;
      if (activeElement instanceof HTMLInputElement) activeElement.blur();
    };
    element.addEventListener('touchmove', close, { passive: true });
    return () => element.removeEventListener('touchmove', close);
  }, []);

  const only = part === 'all' ? undefined : groups.find(({ kind }) => kind === part);
  const isEmpty = part === 'all' ? groups.length === 0 : only === undefined;
  // Another text, or another filter, starts at the top; Back at the place that was left.
  const { query, cards } = useStore(model.view);
  const at = `${part} ${query}`;
  const shown = useRef<string>();
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    if (shown.current !== undefined && shown.current !== at) model.place.top = 0;
    shown.current = at;
    const { top } = model.place;
    element.scrollTop = top;
    const cut = element.scrollTop;
    if (cut >= top || typeof ResizeObserver !== 'function') return undefined;
    // Near the foot, Back's place is cut while the table has no slot yet: once more when it has, before
    // the paint, unless somebody has scrolled since.
    const observer = new ResizeObserver(() => {
      if (element.scrollTop === cut) element.scrollTop = top;
      if (element.scrollTop !== cut) observer.disconnect();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [at, model]);
  // With nobody among them what comes is seen from the top, as each list is from its first card.
  useLayoutEffect(() => {
    if (box.current === null || model.isAmong()) return;
    model.place.top = 0;
    box.current.scrollTop = 0;
    engine.forget(scoped('results'));
  }, [cards, model, engine, scoped]);

  /** The keys bring the whole group into view, its title too. */
  const reveal = (target: FocusTarget, source: FocusSource): void => {
    if (source !== 'keys') return;
    const id = target.id.slice(scoped('').length).split('.')[1] ?? '';
    const group = box.current?.querySelector(`[data-focus-id="${scoped(`group.${id}`)}"]`);
    group?.scrollIntoView({ block: 'nearest' });
  };
  const here = (): void => model.among(true);
  return (
    <div
      ref={box}
      class={cx(styles.results, only !== undefined && styles.whole)}
      onPointerDown={here}
      onPointerMove={here}
      onWheel={here}
      onScroll={(event) => {
        model.place.top = event.currentTarget.scrollTop;
      }}
    >
      <Status model={model} />
      <FocusZone id="results" layout="column" order={2} reveal={reveal} class={styles.groups}>
        {isEmpty ? (
          <Nothing model={model} part={part} />
        ) : only !== undefined ? (
          <Whole key={only.kind} model={model} group={only} screen={screen} />
        ) : (
          groups.map((group, i) => (
            <Group key={group.kind} model={model} group={group} screen={screen} order={i} />
          ))
        )}
      </FocusZone>
    </div>
  );
}

function PageSearch({ model }: ScreenProps<SearchModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const { engine, scope, scoped } = useFocusEngine();
  const screen: ResultScreen = useTouchLayout(mode) ?? 'desktop';
  const onWall = screen === 'desktop';
  const inSlot = screen === 'phone' || screen === 'tablet';
  useWall(
    useMemo(
      () =>
        onWall
          ? { title: t('search.title'), size: 2 as const, keys: <SearchField model={model} /> }
          : null,
      [onWall, model, t],
    ),
  );
  useTableSlot(
    useMemo(() => (inSlot ? { others: <Parts model={model} /> } : null), [inSlot, model]),
  );
  const fieldId = onWall ? `${scope}/wall/${FIELD}` : scoped(FIELD);
  // The frame draws the wall after the screen, so the focus that first comes into an empty search finds
  // the filter alone: from there it goes to the field. Back's focus is the results' own.
  const isEmpty = useRef(model.view.get().query === '');
  useEffect(() => {
    if (!onWall || !isEmpty.current) return undefined;
    const toField = (at: FocusTarget | null): void => {
      if (at?.id.startsWith(`${scope}/`) !== true) return;
      isEmpty.current = false;
      stop();
      if (at.id !== fieldId) engine.focus(fieldId);
    };
    const stop = engine.focused.subscribe(toField);
    toField(engine.focused.get());
    return stop;
  }, [engine, onWall, scope, fieldId]);

  /** From the results to the field, by keys; from a filter to All; then the shell's: Home (05 §5.2). */
  const onBack = (at: FocusTarget): boolean => {
    if (mode !== 'touch' && at.id.startsWith(scoped('row.'))) {
      engine.focus(fieldId);
      return true;
    }
    return toAll(model);
  };
  return (
    <div class={styles.page} data-screen={screen}>
      {!onWall && <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('search.title')}</h1>}
      <Found model={model} />
      <FocusZone id="page" layout="column" onBack={onBack} class={styles.column}>
        <div class={styles.head}>
          {!onWall && <SearchField model={model} />}
          {!inSlot && <Parts model={model} />}
        </div>
        <Results model={model} screen={screen} />
      </FocusZone>
    </div>
  );
}

/** The TV's look, which no other device loads. */
const tv = lazyPart(() => import('./tv-search.tsx').then((m) => m.TvSearch));

function SearchView(props: ScreenProps<SearchModel>) {
  const isTv = useUiMode() === 'tv';
  const TvSearch = useStore(tv.views);
  useEffect(() => {
    // The TV's layout chosen in Settings meanwhile; one that doesn't come is asked for at the next visit.
    if (isTv) tv.load().catch(() => undefined);
  }, [isTv]);
  if (!isTv) return <PageSearch {...props} />;
  return TvSearch === null ? null : <TvSearch {...props} />;
}

/** Search's screen over the search the root made, with the look of the device's `mode`. */
export async function searchScreen(
  deps: Omit<SearchDeps, 'service'>,
  service: SearchService,
  mode: UiMode,
): Promise<ScreenModule> {
  if (mode === 'tv') await tv.load();
  return defineScreen({
    createModel: (ctx) => createSearchModel(ctx, deps, service),
    View: SearchView,
  });
}
