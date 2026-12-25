// Home (S09, `#/home`; US-16; 05 §4.5, §3.3, §5.3 rule 4, §5.4, §5.8, §4.15): the first screen after
// the login, under the header's Home tab (UI-07). Top to bottom: the rows with something in them
// (Continue watching, Up next, Favourite channels, Favourite films, Favourite series), each a rail
// (UI-04's VirtualList on the inline axis), then the browse tiles. With nothing watched and no
// favourite, the tiles come first under "Start here", with the sentence that says what will appear.
// - Focus (05 §5.4): the first item of the first row; Up and Down move between rows, each entered
//   on its remembered card; Up from the first row reaches the tabs. Back is the shell's: "Leave
//   Salon?" (a rail scrolled sideways goes back to its first card first, UI-04).
// - Anchored scrolling (05 §5.3 rule 4): the focused row sits at the top of the content area, the
//   first row where it starts. TV moves the page's track by one transform and slides the header
//   away below the first row (05 §3.2); desktop keys scroll the page there. The rows' positions are
//   measured once per layout, never on a key press (04 §7.3). Touch scrolls natively, rails sideways
//   with snapping (05 §5.8); a tap plays or opens.
// - Continue watching (US-40): OK or a tap resumes at once (05 §4.5). On touch each card carries a
//   ⋯ button, and a long press opens the same menu (05 §5.8): Resume, Start over, Remove from
//   Continue watching (AC4). TV and desktop remove a card from its detail page's ⋯ More (05 §4.5).
// - Up next (US-34 AC2): one card per series, its poster and title over "S02E05"; OK or a tap plays
//   that episode as the series page's main button would, with one press.
// - Under All accounts (US-69; 05 §4.5): the same rows from every taking-part account. Each card's
//   accessible name ends with its account; it shows on the second line only when another account's
//   card of the row has the same title.
import type { Favourite, ItemKey, Progress } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { createContext } from 'preact';
import { useContext, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import {
  ChannelTile,
  PosterCard,
  PosterCardSkeleton,
  SectionTile,
  type CardAccountProps,
} from '../../components/cards.tsx';
import { cx } from '../../components/control.ts';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { Icon } from '../../icons/index.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';
import { sectionDef } from '../../shell/header/sections.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { HEADER_SLIDE_REM, layoutTop, usePointerScroll } from '../../shell/pointer-scroll.ts';
import { defineScreen } from '../../shell/screen.ts';
import { TABLET_QUERY, useMediaQuery } from '../../shell/touch-layout.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import type { TileProps } from '../../virtual/types.ts';
import { expiryBannerOf } from '../accounts/expiry-banner.tsx';
import { markerOf } from '../browse/markers.ts';
import { openActionMenu } from '../movie-detail/more-menu.tsx';
import { clockOf } from '../player/time.ts';
import { createHomeModel, type HomeModel } from './home-model.ts';
import styles from './home.module.css';
import { railBox, railLayout, type RailKind, type RailScreen } from './layouts.ts';
import { useLongPress } from './long-press.ts';
import { codeOf } from '../series-detail/episodes.ts';
import {
  accountOf,
  cardKey,
  chipsOf,
  continueFacts,
  episodeCode,
  isGrouped,
  summaryOf,
  titleOf,
  twinsOf,
  type HomeItem,
} from './rows.ts';
import type {
  HomeChannel,
  HomeDeps,
  HomeRecord,
  HomeRow,
  HomeRowId,
  UpNextCard,
  UpNextMemory,
} from './types.ts';

/** A record's poster, when its snapshot has one (the initials tile otherwise). */
function artOf(record: Favourite | Progress): { readonly art?: string } {
  return record.snapshot.image === undefined ? {} : { art: record.snapshot.image };
}

const ModelContext = createContext<HomeModel | null>(null);

/** The tiles read the model's actions here, so each keeps its identity across renders (UI-04 §9). */
function useHomeModel(): HomeModel {
  const model = useContext(ModelContext);
  if (model === null) throw new Error('home: a tile is used outside Home');
  return model;
}

/** The rail's cards that name their account (`twinsOf`). */
const TwinsContext = createContext<ReadonlySet<ItemKey>>(new Set());

/** What a card says of its account: nothing with one account's Home (US-69 AC8). */
function useCardAccount(item: HomeItem): CardAccountProps {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const twins = useContext(TwinsContext);
  const id = accountOf(item);
  const name = id === undefined ? undefined : nickname(id);
  if (name === undefined) return {};
  const from = t('home.card.from', name);
  return twins.has(cardKey(item)) ? { from, account: name } : { from };
}

/** The card menu's focus ID: its trap, and the prefix of its actions'. */
const CARD_MENU = 'home-continue';

/**
 * A Continue watching card's ⋯ menu (05 §4.5, §5.8; US-40): ▶ Resume from 42:10, ↺ Start over and
 * Remove from Continue watching, in the kit's Sheet on touch (05 §8.2).
 */
function useContinueMenu(model: HomeModel): (record: HomeRecord<Progress>) => void {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  return (record) => {
    openActionMenu(overlays, {
      id: CARD_MENU,
      title: titleOf(record),
      sheet: mode === 'touch',
      actions: [
        {
          key: 'resume',
          label: t('movie.resume', clockOf(record.positionSec)),
          icon: 'play',
          onPress: () => model.resume(record),
        },
        {
          key: 'startover',
          label: t('movie.startover'),
          icon: 'refresh',
          onPress: () => model.startOver(record),
        },
        {
          key: 'remove',
          label: t('movie.continue.remove'),
          icon: 'close',
          onPress: () => void model.remove(record),
        },
      ],
    });
  };
}

/**
 * The card's visible ⋯ on touch (05 §5.8: the long press is "always also reachable by a visible ⋯
 * button"), over the poster's top end, where a Continue watching card has no badge. A sibling of
 * the card's button, which can't hold another; the rail's focus never lands on it (touch has none).
 */
function CardMore({ record }: { readonly record: HomeRecord<Progress> }) {
  const { t } = useTranslator();
  const { from = '' } = useCardAccount(record);
  const open = useContinueMenu(useHomeModel());
  return (
    <span class={styles.cardMoreRow}>
      <button
        type="button"
        class={styles.cardMore}
        aria-label={t('home.card.actions', titleOf(record)) + from}
        aria-haspopup="menu"
        onClick={() => open(record)}
      >
        <span class={styles.cardMoreDisc}>
          <Icon name="more" />
        </span>
      </button>
    </span>
  );
}

/** A Continue watching card: the poster, its progress, "32 min left" or "S02E04 · 12 min left". */
function ContinueTile({ item, control }: TileProps<HomeRecord<Progress>>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  const mode = useUiMode();
  const { t, format } = useTranslator();
  const facts = continueFacts(item);
  const duration = facts.leftMs === undefined ? undefined : format.duration(facts.leftMs);
  const code = facts.episode === undefined ? undefined : episodeCode(facts.episode);
  let sub: string | undefined;
  if (code !== undefined && duration !== undefined)
    sub = t('home.card.episode.left', code, duration);
  else if (duration !== undefined) sub = t('home.card.left', duration);
  else sub = code;
  const card = (
    <PosterCard
      control={control}
      title={titleOf(item)}
      {...artOf(item)}
      chips={chipsOf(item)}
      {...(sub === undefined ? {} : { subLabel: sub })}
      {...(facts.share === undefined ? {} : { progress: facts.share })}
      {...account}
      menuRoom={mode === 'touch'}
      onSelect={() => model.resume(item)}
    />
  );
  if (mode !== 'touch') return card;
  return (
    <span class={styles.continueTile}>
      {card}
      <CardMore record={item} />
    </span>
  );
}

/**
 * An Up next card (05 §4.5): the series' poster and title, "S02E05" under them, and the bar when
 * the episode resumes. OK plays it at once (US-34 AC2).
 */
function UpNextTile({ item, control }: TileProps<UpNextCard>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  return (
    <PosterCard
      control={control}
      title={item.title}
      {...(item.image === undefined ? {} : { art: item.image })}
      chips={chipsOf(item.last)}
      subLabel={codeOf(item.action.episode)}
      {...(item.share === undefined ? {} : { progress: item.share })}
      {...account}
      onSelect={() => model.playNext(item)}
    />
  );
}

/**
 * A favourite film or series: the poster, the title and the year (05 §4.7), and a film's watched
 * tick or progress bar from the library's badge index (US-31).
 */
function PosterTile({ item, control }: TileProps<HomeRecord<Favourite>>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  const badges = useStore(model.badges);
  const year = summaryOf(item)?.year;
  return (
    <PosterCard
      control={control}
      title={titleOf(item)}
      {...artOf(item)}
      chips={chipsOf(item)}
      {...(year === undefined ? {} : { year: String(year) })}
      {...markerOf(badges?.get(item.itemKey))}
      {...account}
      onSelect={() => model.open(item)}
    />
  );
}

/** A favourite channel: its logo box and its name (05 §3.3), its first source's (§4.5). */
function ChannelCard({ item, control }: TileProps<HomeChannel>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  const { title, image } = isGrouped(item) ? item.sources[0].item : item.snapshot;
  return (
    <ChannelTile
      control={control}
      name={title}
      {...(image === undefined ? {} : { logo: image })}
      {...account}
      onSelect={() => model.open(item)}
    />
  );
}

const TITLE_OF = {
  continue: 'home.row.continue',
  upnext: 'home.row.upnext',
  channels: 'home.row.channels',
  movies: 'home.row.movies',
  series: 'home.row.series',
} as const satisfies Readonly<Record<HomeRowId, string>>;

const RAIL_OF: Readonly<Record<HomeRowId, RailKind>> = {
  continue: 'continue',
  upnext: 'upnext',
  channels: 'channels',
  movies: 'posters',
  series: 'posters',
};

/** One layout object per rail and screen: a new object makes the list measure again. */
const layouts = new Map<string, ReturnType<typeof railLayout>>();
function layoutOf(
  kind: RailKind,
  screen: RailScreen,
  named = false,
): ReturnType<typeof railLayout> {
  const key = `${kind}:${screen}${named ? ':named' : ''}`;
  let layout = layouts.get(key);
  if (layout === undefined) {
    layout = railLayout(kind, screen, named);
    layouts.set(key, layout);
  }
  return layout;
}

/** The rails' screen: the mode, and on touch a phone or a tablet, following a resize or a fold. */
function useRailScreen(mode: UiMode): RailScreen {
  const tablet = useMediaQuery(mode === 'touch' ? TABLET_QUERY : null, false);
  if (mode !== 'touch') return mode;
  return tablet ? 'tablet' : 'phone';
}

/** A section's box (its title and its rail or tiles), registered for the page's measure. */
type SectionRef = (key: string) => (element: HTMLElement | null) => void;

/**
 * Continue watching's long press on touch (05 §5.8): a card held still opens its ⋯ menu. The
 * handlers for the rail's box when `on` (Continue watching on touch), else none.
 */
function useCardPress(row: HomeRow, on: boolean): Partial<ReturnType<typeof useLongPress>> {
  const open = useContinueMenu(useHomeModel());
  const press = useLongPress((index) => {
    const record = row.id === 'continue' ? row.items[index] : undefined;
    if (record !== undefined) open(record);
  });
  return on ? press : {};
}

function Rail(props: {
  readonly row: HomeRow;
  readonly order: number;
  readonly screen: RailScreen;
  readonly sectionRef: SectionRef;
}) {
  const { row, screen } = props;
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const twins = useMemo(() => twinsOf(row.items), [row.items]);
  const layout = layoutOf(RAIL_OF[row.id], screen, twins.size > 0);
  const box = railBox(layout);
  const titleId = scoped(`title-${row.id}`);
  const pressable = row.id === 'continue' && (screen === 'phone' || screen === 'tablet');
  const press = useCardPress(row, pressable);
  const common = {
    id: `row.${row.id}`,
    label: { labelledBy: titleId },
    layout,
    order: props.order,
    ...(styles.railViewport === undefined ? {} : { class: styles.railViewport }),
  } as const;
  return (
    <section ref={props.sectionRef(row.id)} class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.rowTitle}>
        {t(TITLE_OF[row.id])}
      </h2>
      <div
        class={cx(styles.rail, pressable && styles.pressable)}
        style={{ '--rail-block': box.block, '--rail-pad-start': box.start }}
        {...press}
      >
        <TwinsContext.Provider value={twins}>
          {row.id === 'continue' ? (
            <VirtualList<HomeRecord<Progress>>
              {...common}
              items={row.items}
              itemKey={cardKey}
              Tile={ContinueTile}
            />
          ) : row.id === 'upnext' ? (
            <VirtualList<UpNextCard>
              {...common}
              items={row.items}
              itemKey={cardKey}
              Tile={UpNextTile}
            />
          ) : row.id === 'channels' ? (
            <VirtualList<HomeChannel>
              {...common}
              items={row.items}
              itemKey={cardKey}
              Tile={ChannelCard}
            />
          ) : (
            <VirtualList<HomeRecord<Favourite>>
              {...common}
              items={row.items}
              itemKey={cardKey}
              Tile={PosterTile}
            />
          )}
        </TwinsContext.Provider>
      </div>
    </section>
  );
}

/** The browse tiles (05 §4.5): first under "Start here" on a new account, else last under "Browse". */
function Tiles(props: {
  readonly model: HomeModel;
  readonly first: boolean;
  readonly order: number;
  readonly mode: UiMode;
  readonly sectionRef: SectionRef;
}) {
  const { model, first } = props;
  const { t } = useTranslator();
  const titleId = useFocusEngine().scoped('title-tiles');
  return (
    <section ref={props.sectionRef('tiles')} class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={cx(styles.rowTitle, styles.tilesTitle)}>
        {t(first ? 'home.start' : 'home.browse')}
      </h2>
      {/* The phone's 2 × 2 grid moves by geometry (a small free zone); one line elsewhere. */}
      <FocusZone
        key={props.mode}
        id="tiles"
        layout={props.mode === 'touch' ? 'free' : 'row'}
        order={props.order}
        class={styles.tiles}
      >
        {model.tiles.map((section) => {
          const def = sectionDef(section);
          return (
            <div key={section} class={styles.tile}>
              <SectionTile
                id={`tile.${section}`}
                icon={def.icon}
                label={t(def.label)}
                onSelect={() => model.openSection(section)}
              />
            </div>
          );
        })}
      </FocusZone>
      {first && (
        <p class={styles.hint}>
          <Icon name="star" />
          <span class={styles.hintText}>{t('home.empty')}</span>
        </p>
      )}
    </section>
  );
}

/** The library is slow to read: a row's skeleton in its final shape, and "Loading…" (05 §4.15.1). */
function Loading({ screen }: { readonly screen: RailScreen }) {
  const { t } = useTranslator();
  const layout = layoutOf('posters', screen);
  const box = railBox(layout);
  const width = `${String(layout.tileSize / 16)}rem`;
  return (
    <section class={styles.section} aria-busy="true">
      <Skeleton shape="text" short class={styles.titleSkeleton} />
      <div
        class={cx(styles.rail, styles.skeletonRail)}
        style={{ '--rail-block': box.block, '--rail-pad-start': box.start }}
      >
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} class={styles.skeletonCard} style={{ inlineSize: width }}>
            <PosterCardSkeleton />
          </span>
        ))}
      </div>
      <LoadingLine text={t('home.loading')} />
    </section>
  );
}

/** Where each section starts, measured once per layout (04 §7.3). */
interface Measured {
  readonly keys: readonly string[];
  /** Each section's top in the track, in CSS px. */
  readonly tops: readonly number[];
  /** The root font size: TV px scale with it (UX-2). */
  readonly rootPx: number;
}

/**
 * TV: the header's slide (11rem) leaves the screen's top 2rem above the safe area (12.375rem down
 * the header, less the slide and the 3.375rem margin, 05 §3.2), so a row below the first stops
 * 2rem short of its place to sit at the top of the content area, inside the safe area.
 */
const COLLAPSED_LEAD_REM = 2;

/** TV: the page's end stops at the safe area, 54 px above the screen's bottom (05 §3.2). */
const SAFE_AREA_REM = 3.375;

/** The rows and the tiles, in the page's track, and the anchored scrolling between them. */
function Content({ model, mode }: { readonly model: HomeModel; readonly mode: UiMode }) {
  const rows = useStore(model.rows);
  const screen = useRailScreen(mode);
  const slide = useHeaderSlide();
  const { engine, scope, scoped } = useFocusEngine();
  const track = useRef<HTMLDivElement>(null);
  const sections = useRef(new Map<string, HTMLElement>());
  const refs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  const sectionRef: SectionRef = (key) => {
    let ref = refs.current.get(key);
    if (ref === undefined) {
      ref = (element) => {
        if (element === null) sections.current.delete(key);
        else sections.current.set(key, element);
      };
      refs.current.set(key, ref);
    }
    return ref;
  };
  const keys = [...rows.map((row) => row.id), 'tiles'];
  const order = keys.join(' ');

  // What the anchored scrolling knows: the measure, the focused section, whether it was placed; on
  // TV how far the page is moved up in all (the header's slide, then the track) and whether by hand.
  const state = useRef<{
    measured: Measured | null;
    focused: string | undefined;
    placed: boolean;
    flushed: string;
    y: number;
    byHand: boolean;
  }>({ measured: null, focused: undefined, placed: false, flushed: '', y: 0, byHand: false });
  const latest = useRef({ mode, slide });
  latest.current = { mode, slide };

  /** Puts section `key` at the top of the content area; `instant` keeps a place (no slide). */
  const place = useRef((key: string, instant: boolean): void => {
    const s = state.current;
    const m = s.measured;
    const element = track.current;
    if (m === null || element === null) return;
    const index = m.keys.indexOf(key);
    if (index === -1) return;
    const delta = (m.tops[index] ?? 0) - (m.tops[0] ?? 0);
    const { mode: now, slide: slideHeader } = latest.current;
    if (now === 'tv') {
      slideHeader(index > 0);
      const offset =
        index === 0 ? 0 : Math.max(0, Math.round(delta - COLLAPSED_LEAD_REM * m.rootPx));
      const first = instant || !s.placed;
      s.y = index === 0 ? 0 : HEADER_SLIDE_REM * m.rootPx + offset;
      s.byHand = false;
      element.style.transition = first ? 'none' : '';
      element.style.transform = offset === 0 ? '' : `translateY(${String(-offset)}px)`;
      if (first) {
        // Commits the transform with no transition: a style read no layout decides (UI-04 §5).
        s.flushed = getComputedStyle(element).transitionProperty;
        element.style.transition = '';
      }
      s.placed = true;
      return;
    }
    const view = element.ownerDocument.defaultView;
    const smooth =
      !instant && !element.ownerDocument.documentElement.hasAttribute('data-key-repeat');
    view?.scrollTo({ top: index === 0 ? 0 : delta, behavior: smooth ? 'smooth' : 'auto' });
  }).current;

  /** The zone's reveal: called with the new focus inside it (focus DESIGN.md §7), before the ring. */
  const reveal = useRef((at: FocusTarget, source: FocusSource): void => {
    const key = sectionOf(at.id, scoped(''));
    if (key === undefined) return;
    const s = state.current;
    s.focused = key;
    // Content under a still pointer, or under a finger, never moves (05 §5.6, §5.8); nor does a
    // dialog that closes undo a move by hand.
    if (source === 'pointer' || (source === 'restore' && s.byHand)) return;
    place(key, source === 'restore' && !s.placed);
  }).current;

  // Measured after a render that changed the sections, and when the track's size changes (a
  // resize, the UI mode, the text size). A TV track keeps the focused section where it belongs.
  useLayoutEffect(() => {
    const element = track.current;
    if (element === null) return undefined;
    const measure = (): void => {
      const s = state.current;
      const doc = element.ownerDocument;
      const rootPx = parseFloat(getComputedStyle(doc.documentElement).fontSize) || 16;
      const found = keys.filter((key) => sections.current.has(key));
      s.measured = {
        keys: found,
        tops: found.map((key) => sections.current.get(key)?.offsetTop ?? 0),
        rootPx,
      };
      const { focused, byHand } = s;
      if (focused !== undefined && !byHand && latest.current.mode === 'tv') place(focused, true);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
    // `keys` is read through `order`, its string; `place` and `scoped` are stable.
  }, [order, screen, mode]);

  // TV, by hand (CHORE-SCREEN-20): px, not sections, until the next key. The header's slide is the
  // first of them, as on every page under it (page-scroll.ts).
  const move = (px: number, transition: string): boolean => {
    const s = state.current;
    const element = track.current;
    if (s.measured === null || element === null) return false;
    const { rootPx } = s.measured;
    const end = layoutTop(element) + element.offsetHeight + SAFE_AREA_REM * rootPx;
    const max = Math.max(s.y, end - window.innerHeight);
    const y = Math.max(0, Math.min(s.y + px, max));
    if (y === s.y) return false;
    // A focus in the header would keep it there, over the page (05 §3.2).
    if (engine.focused.get()?.id.startsWith(`${scope}/`) !== true) {
      engine.focus(scope, { source: 'pointer' });
    }
    s.y = y;
    s.byHand = true;
    slide(y > 0);
    const own = Math.max(0, y - HEADER_SLIDE_REM * rootPx);
    element.style.transition = transition;
    element.style.transform = own === 0 ? '' : `translateY(${String(-own)}px)`;
    return true;
  };
  const follow = (): void => {
    const { byHand, measured } = state.current;
    const at = engine.focused.get();
    // In the header: the page's top under it.
    const key = at === null ? undefined : sectionOf(at.id, scoped(''));
    if (byHand) place(key ?? measured?.keys[0] ?? '', false);
  };
  usePointerScroll({ move, follow });

  // Leaving TV mode: the page scrolls natively again, from its top.
  useLayoutEffect(() => {
    const element = track.current;
    if (mode === 'tv' || element === null) return;
    element.style.transition = '';
    element.style.transform = '';
    Object.assign(state.current, { placed: false, y: 0, byHand: false });
  }, [mode]);

  const first = rows.length === 0;
  return (
    <div ref={track} class={styles.track}>
      <FocusZone id="rows" layout="column" reveal={reveal}>
        {rows.map((row, i) => (
          <Rail key={row.id} row={row} order={i} screen={screen} sectionRef={sectionRef} />
        ))}
        <Tiles
          model={model}
          first={first}
          order={rows.length}
          mode={mode}
          sectionRef={sectionRef}
        />
      </FocusZone>
    </div>
  );
}

/** `s4/row.movies` → `movies`; `s4/tile.live` → `tiles`; anything else (a second node) → none. */
function sectionOf(id: string, prefix: string): string | undefined {
  if (!id.startsWith(prefix)) return undefined;
  const local = id.slice(prefix.length);
  if (local.startsWith('row.')) return local.slice('row.'.length);
  if (local.startsWith('tile.')) return 'tiles';
  return undefined;
}

function HomeView({ model }: ScreenProps<HomeModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const loaded = useStore(model.loaded);
  const slow = useStore(model.slow);
  return (
    <ModelContext.Provider value={model}>
      <div class={styles.page}>
        {/* Read by screen readers, not shown: the header's tab says where this is (05 §7.3). */}
        <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('home.title')}</h1>
        {/* Nothing focusable until the library is read: the focus waits for the first row. */}
        {loaded ? (
          <Content model={model} mode={mode} />
        ) : (
          slow && <Loading screen={mode === 'touch' ? 'phone' : mode} />
        )}
      </div>
    </ModelContext.Provider>
  );
}

/** Home's screen, for the active account (`deps`), with the feature's Up next details (`memory`). */
export function homeScreen(deps: HomeDeps, memory: UpNextMemory): ScreenModule {
  return defineScreen({
    createModel(ctx) {
      // In the tick that shows Home, so its first render has the banner and nothing moves for it.
      deps.banner?.show(expiryBannerOf);
      return createHomeModel(ctx, deps, memory);
    },
    View: HomeView,
  });
}
