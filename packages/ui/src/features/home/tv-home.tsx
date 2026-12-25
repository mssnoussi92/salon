// The TV's Home (S09; US-16; 05 §4.5, §3.3, §5.3 rule 4, §5.4), as it was before the new look: its own
// part of the new Home comes with the TV's stage. A chunk of its own, with its stylesheet: the phone,
// the Fold and the laptop have page-home.tsx. Top to bottom: the rows with something in them
// (Continue watching, Up next, Favourite channels, Favourite films, Favourite series), each a rail
// (UI-04's VirtualList on the inline axis), then the browse tiles. With nothing watched and no
// favourite, the tiles come first under "Start here", with the sentence that says what will appear.
// - Focus (05 §5.4): the first item of the first row; Up and Down move between rows, each entered
//   on its remembered card; Up from the first row reaches the tabs. Back is the shell's: "Leave
//   Salon?" (a rail scrolled sideways goes back to its first card first, UI-04).
// - Anchored scrolling (05 §5.3 rule 4): the focused row sits at the top of the content area, the
//   first row where it starts: one transform of the page's track, and the header slides away below the
//   first row (05 §3.2). The rows' positions are measured once per layout, never on a key press
//   (04 §7.3).
// - Continue watching (US-40): OK resumes at once (05 §4.5); a card is removed from its detail page's
//   ⋯ More.
// - Up next (US-34 AC2): one card per series, its poster and title over "S02E05"; OK plays that episode
//   as the series page's main button would, with one press.
// - Under All accounts (US-69; 05 §4.5): the same rows from every taking-part account. Each card's
//   accessible name ends with its account; it shows on the second line only when another account's
//   card of the row has the same title.
import type { Favourite, Progress } from '@salon/core/domain';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { PosterCard, PosterCardSkeleton, SectionTile } from '../../components/cards.tsx';
import { cx } from '../../components/control.ts';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { Icon } from '../../icons/index.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';
import { sectionDef } from '../../shell/header/sections.ts';
import { HEADER_SLIDE_REM, layoutTop, usePointerScroll } from '../../shell/pointer-scroll.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import type { TileProps } from '../../virtual/types.ts';
import {
  ChannelCard,
  PosterTile,
  TwinsContext,
  artOf,
  useCardAccount,
  useHomeModel,
} from './cards.tsx';
import type { HomeModel } from './home-model.ts';
import styles from './tv-home.module.css';
import { railBox, railLayout, type RailKind } from './tv-layouts.ts';
import { codeOf } from '../series-detail/episodes.ts';
import {
  cardKey,
  chipsOf,
  continueFacts,
  episodeCode,
  titleOf,
  twinsOf,
  type HomeItem,
} from './rows.ts';
import type { HomeChannel, HomeRecord, HomeRow, HomeRowId, UpNextCard } from './types.ts';

/** A Continue watching card: the poster, its progress, "32 min left" or "S02E04 · 12 min left". */
function ContinueTile({ item, control }: TileProps<HomeRecord<Progress>>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  const { t, format } = useTranslator();
  const facts = continueFacts(item);
  const duration = facts.leftMs === undefined ? undefined : format.duration(facts.leftMs);
  const code = facts.episode === undefined ? undefined : episodeCode(facts.episode);
  let sub: string | undefined;
  if (code !== undefined && duration !== undefined)
    sub = t('home.card.episode.left', code, duration);
  else if (duration !== undefined) sub = t('home.card.left', duration);
  else sub = code;
  return (
    <PosterCard
      control={control}
      title={titleOf(item)}
      {...artOf(item)}
      chips={chipsOf(item)}
      {...(sub === undefined ? {} : { subLabel: sub })}
      {...(facts.share === undefined ? {} : { progress: facts.share })}
      {...account}
      onSelect={() => model.resume(item)}
    />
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

/** One layout object per rail: a new object makes the list measure again. */
const layouts = new Map<string, ReturnType<typeof railLayout>>();
function layoutOf(kind: RailKind, named = false): ReturnType<typeof railLayout> {
  const key = `${kind}${named ? ':named' : ''}`;
  let layout = layouts.get(key);
  if (layout === undefined) {
    layout = railLayout(kind, named);
    layouts.set(key, layout);
  }
  return layout;
}

/** A section's box (its title and its rail or tiles), registered for the page's measure. */
type SectionRef = (key: string) => (element: HTMLElement | null) => void;

function Rail(props: {
  readonly row: HomeRow;
  readonly order: number;
  readonly sectionRef: SectionRef;
}) {
  const { row } = props;
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const twins = useMemo(() => twinsOf<HomeItem>(row.items), [row.items]);
  const layout = layoutOf(RAIL_OF[row.id], twins.size > 0);
  const box = railBox(layout);
  const titleId = scoped(`title-${row.id}`);
  const common = {
    id: `row.${row.id}`,
    label: { labelledBy: titleId },
    layout,
    order: props.order,
  } as const;
  return (
    <section ref={props.sectionRef(row.id)} class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.rowTitle}>
        {t(TITLE_OF[row.id])}
      </h2>
      <div class={styles.rail} style={{ '--rail-block': box.block, '--rail-pad-start': box.start }}>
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
      <FocusZone id="tiles" layout="row" order={props.order} class={styles.tiles}>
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
function Loading() {
  const { t } = useTranslator();
  const layout = layoutOf('posters');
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
function Content({ model }: { readonly model: HomeModel }) {
  const rows = useStore(model.rows);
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

  // What the anchored scrolling knows: the measure, the focused section, whether it was placed, how far
  // the page is moved up in all (the header's slide, then the track) and whether by hand.
  const state = useRef<{
    measured: Measured | null;
    focused: string | undefined;
    placed: boolean;
    flushed: string;
    y: number;
    byHand: boolean;
  }>({ measured: null, focused: undefined, placed: false, flushed: '', y: 0, byHand: false });
  const latest = useRef(slide);
  latest.current = slide;

  /** Puts section `key` at the top of the content area; `instant` keeps a place (no slide). */
  const place = useRef((key: string, instant: boolean): void => {
    const s = state.current;
    const m = s.measured;
    const element = track.current;
    if (m === null || element === null) return;
    const index = m.keys.indexOf(key);
    if (index === -1) return;
    const delta = (m.tops[index] ?? 0) - (m.tops[0] ?? 0);
    latest.current(index > 0);
    const offset = index === 0 ? 0 : Math.max(0, Math.round(delta - COLLAPSED_LEAD_REM * m.rootPx));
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
  }).current;

  /** The zone's reveal: called with the new focus inside it (focus DESIGN.md §7), before the ring. */
  const reveal = useRef((at: FocusTarget, source: FocusSource): void => {
    const key = sectionOf(at.id, scoped(''));
    if (key === undefined) return;
    const s = state.current;
    s.focused = key;
    // Content under a still pointer never moves (05 §5.6); nor does a dialog that closes undo a move by
    // hand.
    if (source === 'pointer' || (source === 'restore' && s.byHand)) return;
    place(key, source === 'restore' && !s.placed);
  }).current;

  // Measured after a render that changed the sections, and when the track's size changes (a resize,
  // the text size). The track keeps the focused section where it belongs.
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
      if (focused !== undefined && !byHand) place(focused, true);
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
  }, [order]);

  // By hand (CHORE-SCREEN-20): px, not sections, until the next key. The header's slide is the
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

  const first = rows.length === 0;
  return (
    <div ref={track} class={styles.track}>
      <FocusZone id="rows" layout="column" reveal={reveal}>
        {rows.map((row, i) => (
          <Rail key={row.id} row={row} order={i} sectionRef={sectionRef} />
        ))}
        <Tiles model={model} first={first} order={rows.length} sectionRef={sectionRef} />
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

/** The TV's Home, from the model both share. */
export function TvHome({ model }: { readonly model: HomeModel }) {
  const { t } = useTranslator();
  const loaded = useStore(model.loaded);
  const slow = useStore(model.slow);
  return (
    <div class={styles.page}>
      {/* Read by screen readers, not shown: the header's tab says where this is (05 §7.3). */}
      <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('home.title')}</h1>
      {/* Nothing focusable until the library is read: the focus waits for the first row. */}
      {loaded ? <Content model={model} /> : slow && <Loading />}
    </div>
  );
}
