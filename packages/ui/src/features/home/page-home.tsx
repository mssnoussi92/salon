// Home on the phone, the Fold and the laptop (UI-14; US-16; 05 §4.5): one thing in the window, with the
// main key to go on with it, then "Continue", the favourite channels' evening and the favourites. The TV's
// is tv-home.tsx.
// - The lead is the last thing watched: the window's on touch, with its words and its ⋯; the wall's on the
//   laptop, whose window the shell draws. The row doesn't repeat it. Nothing begun: the channel watched
//   last; not even one: the greeting's ornament and the line that says what will stand there.
// - The channel watched last is a card of the laptop's row, always the first; on touch it stands in the
//   slot at the foot, beside the main key.
// - The Fold opened has two pages: the window, then "Continue" by four; the evening's grid lies across
//   both. A narrower tablet has one page, in the phone's order. A phone held sideways has no window.
// - Home without any row has the five browse tiles.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { SectionTile } from '../../components/cards.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EndsAt, minuteOf } from '../../components/ends-at.tsx';
import { QueuedImage, usePicture } from '../../components/picture.tsx';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { IconName } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { sectionDef } from '../../shell/header/sections.ts';
import type { WindowPicture } from '../../shell/stage/types.ts';
import { useTableSlot, useTitleLine, useWall } from '../../shell/stage/use-stage.ts';
import { useMediaQuery, useTouchLayout } from '../../shell/touch-layout.ts';
import { Window } from '../../shell/touch/window.tsx';
import type { TopSection } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { ACCOUNTS_PATH } from '../accounts/index.ts';
import { NextContext, PosterTile, TwinsContext, useCardAccount } from './cards.tsx';
import { greetingOf, onNow } from './evening.ts';
import type { HomeModel } from './home-model.ts';
import { useLongPress, type LongPressHandlers } from './long-press.ts';
import { nextDrawings } from './ornaments.ts';
import { ContinueCard, LastChannelCard, More, goOn, useCardMenu } from './page-card.tsx';
import { EveningGrid, NowPieces } from './page-evening.tsx';
import { PageRail } from './page-rail.tsx';
import styles from './page.module.css';
import { rowReveal } from './reveal.ts';
import {
  cardFacts,
  cardKey,
  eveningChannel,
  isNext,
  itemsIn,
  twinsOf,
  type CardFacts,
} from './rows.ts';
import type { ContinueItem, HomeLastChannel } from './types.ts';

/** The Fold opened: two pages (05 §3.5). */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';
/** The Fold's second page holds four cards. */
const PAGE_CARDS = 4;

const nameOf = (item: ContinueItem): string => cardFacts(item).title;

/** The card under a pointer, by its place in the row. */
const cardAt = (target: EventTarget | null): number | undefined => {
  const card = target instanceof Element ? target.closest('[data-card]') : null;
  const index = Number(card?.getAttribute('data-card') ?? NaN);
  return Number.isInteger(index) ? index : undefined;
};

/** What the window or the wall is about. */
type Lead =
  | { readonly kind: 'title'; readonly item: ContinueItem; readonly facts: CardFacts }
  | { readonly kind: 'channel'; readonly channel: HomeLastChannel; readonly name: string };

function leadOf(continued: readonly ContinueItem[], last: HomeLastChannel | null): Lead | null {
  const [item] = continued;
  if (item !== undefined) return { kind: 'title', item, facts: cardFacts(item) };
  if (last === null) return null;
  return { kind: 'channel', channel: last, name: last.snapshot.title };
}

function pictureOf(lead: Lead | null): WindowPicture {
  // The empty Home's ornament is always the same: there is no title to compute it from (05 §4.5).
  if (lead === null) return { kind: 'ornament', seed: '' };
  if (lead.kind === 'channel') {
    const { image } = lead.channel.snapshot;
    return { kind: 'plate', name: lead.name, ...(image === undefined ? {} : { url: image }) };
  }
  const { title, backdrop, poster } = lead.facts;
  if (backdrop !== undefined) return { kind: 'backdrop', url: backdrop, seed: title };
  if (poster !== undefined) return { kind: 'poster', url: poster, seed: title };
  return { kind: 'ornament', seed: title };
}

/** The main key: in the slot at the foot, or on the laptop's wall. */
function useMainKey(model: HomeModel, lead: Lead | null) {
  const { t } = useTranslator();
  if (lead === null) return null;
  const begun = lead.kind === 'title' && !isNext(lead.item);
  return {
    id: 'resume',
    icon: 'play' as const,
    label: t(begun ? 'home.resume' : 'home.watch'),
    onPress: () => {
      if (lead.kind === 'title') goOn(model, lead.item);
      else model.watch(lead.channel);
    },
  };
}

// ---- Touch: the window and the slot ----

/** The window on the latest thing begun (05 §4.5): a tap goes on with it, its ⋯ opens its sheet. */
function LeadWindow({ model, lead }: { readonly model: HomeModel; readonly lead: Lead }) {
  const { t } = useTranslator();
  const { clock } = useApp();
  const now = useStore(minuteOf(clock));
  const programmes = useStore(model.evening.programmes);
  const open = useCardMenu(model);
  const title = lead.kind === 'title' ? lead.item : null;
  const openLead = (): void => {
    if (title !== null) open(title);
  };
  const press = useLongPress(openLead, () => (title === null ? undefined : 0));
  const key = useMainKey(model, lead);
  const name = lead.kind === 'title' ? lead.facts.title : lead.name;
  const facts = lead.kind === 'title' ? lead.facts : null;
  const on = lead.kind === 'channel' ? onNow(programmes.get(lead.channel.itemKey), now) : undefined;
  const begun = title !== null && !isNext(title);
  return (
    <FocusZone id="lead" layout="column" order={0} rememberLast={false} class={styles.lead}>
      <LeadKey
        label={t(begun ? 'home.resume.title' : 'home.watch.title', name)}
        press={press}
        onPress={key?.onPress}
      />
      <div class={styles.leadWindow}>
        <Window picture={pictureOf(lead)} size="home">
          <div class={styles.leadHead}>
            <WindowTitle text={name} />
            {title !== null && <LeadMore item={title} name={name} onOpen={openLead} />}
          </div>
          {facts !== null && <LeadLine facts={facts} />}
          {on !== undefined && (
            <p class={styles.leadPlace}>
              <ProviderText text={on.title} />
            </p>
          )}
        </Window>
      </div>
    </FocusZone>
  );
}

/** Under the window, whose words let the taps through: only the ⋯ takes its own. */
function LeadKey(props: {
  readonly label: string;
  readonly press: LongPressHandlers;
  readonly onPress: (() => void) | undefined;
}) {
  const ref = useControl('window', { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.leadKey, FOCUS_RING_CLASSES.ring)}
      aria-label={props.label}
      onClick={props.onPress}
      {...props.press}
    />
  );
}

/**
 * The window's title: `type-wall-2` on one line; without the room for it beside its ⋯, `type-display` on
 * two, then an ellipsis (05 §2.4).
 */
function WindowTitle({ text }: { readonly text: string }) {
  const box = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return undefined;
    const fit = (): void => {
      // Arabic letters are joined, and go higher and lower (05 §7.8). `:dir()` is too new for the floor.
      const tall = getComputedStyle(el).direction === 'rtl' && styles.arabic;
      el.className = cx(styles.leadTitle, tall);
      const { lineHeight } = getComputedStyle(el);
      if (el.scrollHeight >= 1.5 * parseFloat(lineHeight)) {
        el.className = cx(styles.leadTitle, styles.leadLong, tall);
      }
    };
    fit();
    // The font may come after the first paint, and folding changes the room.
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
  }, [text]);
  return (
    <p ref={box} class={styles.leadTitle} dir="auto">
      {text}
    </p>
  );
}

function LeadMore(props: {
  readonly item: ContinueItem;
  readonly name: string;
  readonly onOpen: () => void;
}) {
  const { from } = useCardAccount(props.item);
  return (
    <More
      id="window.more"
      title={props.name}
      {...(from === undefined ? {} : { from })}
      class={styles.leadMore}
      onOpen={props.onOpen}
    />
  );
}

/** Inside the window, one line: the thread and the hour it ends; a next episode, its place. */
function LeadLine({ facts }: { readonly facts: CardFacts }) {
  const { t } = useTranslator();
  const { share, leftMs, place } = facts;
  if (share === undefined) {
    if (place === undefined) return null;
    return <p class={styles.leadPlace}>{t('home.episode.place', place.season, place.episode)}</p>;
  }
  return (
    <p class={styles.leadLine}>
      <Thread at={share} size="card" class={styles.lineThread} />
      {leftMs !== undefined && (
        <span class={styles.lineEnd}>
          <EndsAt leftMs={leftMs} paused />
        </span>
      )}
    </p>
  );
}

/** Nothing begun yet: the ornament, and the line that says what will stand here (05 §4.5 item 3). */
function WaitingWindow() {
  const { t } = useTranslator();
  return (
    <div class={styles.lead}>
      <Window picture={pictureOf(null)} size="home">
        <p class={styles.leadWait}>{t('home.wait')}</p>
      </Window>
    </div>
  );
}

/** The channel watched last, in the slot beside the main key: its plate, or its name on it (05 §4.5). */
function SlotChannel({
  model,
  channel,
}: {
  readonly model: HomeModel;
  readonly channel: HomeLastChannel;
}) {
  const { t } = useTranslator();
  const { title, image } = channel.snapshot;
  const picture = usePicture(image, 'logo');
  const ref = useControl('last-channel', { order: 1 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.slotChannel, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.tile)}
      aria-label={t('home.watch.title', title)}
      onClick={() => model.watch(channel)}
    >
      {picture.missing ? (
        <ProviderText as="span" text={title} class={styles.slotName} />
      ) : (
        <QueuedImage
          key={picture.url}
          picture={picture}
          width={160}
          height={90}
          class={styles.slotLogo}
        />
      )}
    </button>
  );
}

/** What touch has around the page: the greeting, the main key and the last channel's plate. */
function TouchFrame(props: {
  readonly model: HomeModel;
  readonly lead: Lead | null;
  readonly last: HomeLastChannel | null;
}) {
  const { model, lead, last } = props;
  const main = useMainKey(model, lead);
  const beside = lead?.kind === 'title' ? last : null;
  useTableSlot(
    main === null
      ? null
      : {
          main,
          ...(beside === null ? {} : { others: <SlotChannel model={model} channel={beside} /> }),
        },
  );
  return null;
}

// ---- The laptop: the wall ----

/** The wall names the lead, with its keys (05 §4.5); nothing begun: the greeting and its line. */
function LaptopWall({ model, lead }: { readonly model: HomeModel; readonly lead: Lead | null }) {
  const { t, format } = useTranslator();
  const { clock } = useApp();
  const now = useStore(minuteOf(clock));
  const programmes = useStore(model.evening.programmes);
  const open = useCardMenu(model);
  const main = useMainKey(model, lead);
  const facts = lead?.kind === 'title' ? lead.facts : null;
  const on =
    lead?.kind === 'channel' ? onNow(programmes.get(lead.channel.itemKey), now) : undefined;
  const line = [
    facts?.year === undefined ? null : String(facts.year),
    facts?.place === undefined
      ? null
      : t('home.episode.place', facts.place.season, facts.place.episode),
    facts?.durationMs === undefined || facts.place !== undefined
      ? null
      : format.duration(facts.durationMs),
    on === undefined ? null : isolate(on.title),
    facts?.leftMs === undefined ? null : t('home.ends', format.time(now + facts.leftMs)),
    on === undefined ? null : t('home.ends', format.time(on.end)),
  ].filter((part) => part !== null);
  const item = lead?.kind === 'title' ? lead.item : null;
  useWall({
    size: 1,
    title:
      lead === null
        ? t(`home.greeting.${greetingOf(now)}`)
        : isolate(facts === null && lead.kind === 'channel' ? lead.name : (facts?.title ?? '')),
    window: pictureOf(lead),
    ...(lead === null ? { sentence: t('home.wait') } : {}),
    ...(line.length === 0 ? {} : { facts: line.join(', ') }),
    ...(facts?.share === undefined ? {} : { progress: { at: facts.share } }),
    ...(main === null
      ? {}
      : {
          keys: (
            <>
              <Button {...main} variant="primary" />
              {item !== null && (
                <Button
                  id="wall.more"
                  icon="more"
                  iconOnly
                  haspopup="menu"
                  label={t('home.card.actions', cardFacts(item).title)}
                  focus={{ order: 1 }}
                  onPress={() => open(item)}
                />
              )}
            </>
          ),
        }),
  });
  return null;
}

// ---- "Continue" ----

/** The row by date (J1), and on the laptop the channel watched last before it. */
function ContinueRow(props: {
  readonly model: HomeModel;
  /** The whole list: which cards name their account, and which ornament comes next, look at all of it. */
  readonly continued: readonly ContinueItem[];
  /** How many of the first the window or the wall shows already. */
  readonly from: number;
  readonly channel: HomeLastChannel | null;
  readonly order: number;
  /** The Fold's second page: by four, two by two. */
  readonly pages: boolean;
}) {
  const { model, continued, channel, pages } = props;
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const open = useCardMenu(model);
  const strip = useRef<HTMLDivElement>(null);
  const items = useMemo(() => continued.slice(props.from), [continued, props.from]);
  const twins = useMemo(() => twinsOf(continued, nameOf), [continued]);
  const next = useMemo(
    () =>
      nextDrawings(
        continued.map((item) => {
          const { title, backdrop, poster } = cardFacts(item);
          return { key: cardKey(item), title, pictured: (backdrop ?? poster) !== undefined };
        }),
      ),
    [continued],
  );
  const press = useLongPress((index) => {
    const item = items[index];
    if (item !== undefined) open(item);
  }, cardAt);
  // The phone turned: the row starts with the window's film, or without it. The scroll snap would hold on
  // to the card that was first, and leave the new first one before the screen's start (05 §2.14).
  const started = useRef(props.from);
  useLayoutEffect(() => {
    if (started.current === props.from) return;
    started.current = props.from;
    const box = strip.current?.firstElementChild;
    if (box instanceof HTMLElement) box.scrollLeft = 0;
  }, [props.from]);
  const titleId = scoped('title-continue');
  const cards = items.map((item, index) => (
    <ContinueCard key={cardKey(item)} item={item} index={index} />
  ));
  const turn = (): void => {
    const box = strip.current?.firstElementChild;
    if (!(box instanceof HTMLElement)) return;
    const end = box.scrollLeft + box.clientWidth >= box.scrollWidth - 1;
    box.scrollTo({ left: end ? 0 : box.scrollLeft + box.clientWidth, behavior: 'smooth' });
  };
  const several = pages && items.length > PAGE_CARDS;
  return (
    <section class={cx(styles.section, pages && styles.second)} aria-labelledby={titleId}>
      <div class={styles.headingLine}>
        <h2 id={titleId} class={styles.heading}>
          {t('home.continue')}
        </h2>
        {several && (
          <Button
            id="continue.turn"
            variant="ghost"
            icon="chevron-end"
            iconOnly
            label={t('home.continue.more')}
            class={styles.turn}
            focus={{ order: props.order - 0.5 }}
            onPress={turn}
          />
        )}
      </div>
      <TwinsContext.Provider value={twins}>
        <NextContext.Provider value={next}>
          <div ref={strip} class={styles.pressable} {...press}>
            <FocusZone
              id="row.continue"
              layout="row"
              order={props.order}
              reveal={rowReveal}
              class={pages ? styles.quarters : styles.strip}
            >
              {channel !== null && <LastChannel model={model} channel={channel} />}
              {pages ? byFour(cards) : cards}
            </FocusZone>
          </div>
        </NextContext.Provider>
      </TwinsContext.Provider>
    </section>
  );
}

function byFour(cards: readonly ComponentChildren[]): ComponentChildren {
  return Array.from({ length: Math.ceil(cards.length / PAGE_CARDS) }, (_, page) => (
    <FocusZone
      key={page}
      id={`continue.page.${String(page)}`}
      layout="free"
      order={page}
      class={styles.quarter}
    >
      {cards.slice(page * PAGE_CARDS, (page + 1) * PAGE_CARDS)}
    </FocusZone>
  ));
}

function LastChannel(props: { readonly model: HomeModel; readonly channel: HomeLastChannel }) {
  const { model, channel } = props;
  const now = useStore(minuteOf(useApp().clock));
  const programmes = useStore(model.evening.programmes);
  const { t } = useTranslator();
  const on = onNow(programmes.get(channel.itemKey), now);
  return (
    <LastChannelCard
      itemKey={channel.itemKey}
      name={channel.snapshot.title}
      logo={channel.snapshot.image}
      from={undefined}
      kind={t('header.tab.live')}
      on={
        on === undefined
          ? null
          : { share: (now - on.start) / Math.max(1, on.end - on.start), end: on.end }
      }
      onPress={() => model.watch(channel)}
    />
  );
}

// ---- Without a row ----

interface Tile {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  readonly onSelect: () => void;
}

/** The five browse tiles (05 §4.5 item 3): while Home has no row at all. */
function Tiles({ model, order }: { readonly model: HomeModel; readonly order: number }) {
  const { t } = useTranslator();
  const { navigation } = useApp();
  const section = (id: TopSection): Tile => {
    const { icon, label } = sectionDef(id);
    return { id, icon, label: t(label), onSelect: () => model.openSection(id) };
  };
  const tiles: readonly Tile[] = [
    section('live'),
    section('movies'),
    section('series'),
    {
      id: 'accounts',
      icon: 'account',
      label: t('accounts.title'),
      onSelect: () => navigation.navigate(ACCOUNTS_PATH),
    },
    section('settings'),
  ];
  const laptop = useUiMode() === 'desktop';
  return (
    <FocusZone
      id="tiles"
      layout={laptop ? 'row' : 'free'}
      order={order}
      reveal={rowReveal}
      class={styles.tiles}
    >
      {tiles.map(({ id, ...tile }, i) => (
        <div key={id} class={styles.tile}>
          <SectionTile id={`tile.${id}`} focus={{ order: i }} {...tile} />
        </div>
      ))}
    </FocusZone>
  );
}

/** One thing begun and nothing else: the page beside it, or the table under it, says what will come. */
function Waiting({ second }: { readonly second: boolean }) {
  const { t } = useTranslator();
  return (
    <section class={cx(styles.section, second && styles.second)}>
      <h2 class={styles.heading}>{t('home.continue')}</h2>
      <p class={styles.waiting}>{t('home.wait')}</p>
    </section>
  );
}

// ---- The page ----

function Content({ model }: { readonly model: HomeModel }) {
  const { t } = useTranslator();
  const layout = useTouchLayout(useUiMode());
  const pages = useMediaQuery(layout === 'tablet' ? PAGES_QUERY : null, false);
  const rows = useStore(model.rows);
  const continued = useStore(model.continued);
  const last = useStore(model.lastChannel);
  const laptop = layout === null;
  const windowed = layout === 'phone' || layout === 'tablet';

  const lead = useMemo(() => leadOf(continued, last), [continued, last]);
  // The window or the wall shows the first one already; a phone held sideways has neither.
  const from = laptop || windowed ? 1 : 0;
  const inRow = laptop && lead?.kind === 'title' ? last : null;
  const hasContinue = continued.length > from || inRow !== null;
  const channels = itemsIn(rows, 'channels');
  const beside = laptop && last !== null ? eveningChannel(last) : null;

  const posters = (id: 'movies' | 'series', order: number) => {
    const items = itemsIn(rows, id);
    return items.length === 0 ? null : (
      <PageRail
        key={id}
        id={id}
        title={t(`home.row.${id}`)}
        order={order}
        kind="poster"
        items={items}
        Tile={PosterTile}
      />
    );
  };
  const row = (order: number) => (
    <ContinueRow
      key="continue"
      model={model}
      continued={continued}
      from={from}
      channel={inRow}
      order={order}
      pages={pages}
    />
  );
  const films = posters('movies', 3);
  const series = posters('series', 4);
  const evening =
    channels.length === 0 ? null : pages || laptop ? (
      <EveningGrid
        key="evening"
        channels={channels}
        order={2}
        line={pages ? 'fold' : 'laptop'}
        beside={beside}
      />
    ) : (
      <NowPieces key="now" channels={channels} order={2} />
    );
  const tiles = rows.length === 0 ? <Tiles model={model} order={1} /> : null;
  const window_ = !windowed ? null : lead === null ? (
    <WaitingWindow />
  ) : (
    <LeadWindow model={model} lead={lead} />
  );

  if (pages) {
    // The second page has the first of what Home has; the rest lies across both.
    const second =
      tiles ??
      (hasContinue
        ? row(1)
        : (films ??
          series ??
          (channels.length === 0 ? (
            <Waiting second />
          ) : (
            <NowPieces channels={channels} order={2} stacked />
          ))));
    return (
      <>
        <TouchFrame model={model} lead={lead} last={last} />
        <FocusZone id="pages" layout="row" order={0} class={styles.pages}>
          <div class={styles.first}>{window_}</div>
          <FocusZone id="second" layout="column" order={1} class={styles.secondPage}>
            {second}
          </FocusZone>
        </FocusZone>
        {(hasContinue || films !== null || series !== null) && evening}
        {second !== films && films}
        {second !== series && series}
      </>
    );
  }
  const alone = !hasContinue && evening === null && films === null && series === null;
  return (
    <>
      {laptop ? (
        <LaptopWall model={model} lead={lead} />
      ) : (
        <TouchFrame model={model} lead={lead} last={last} />
      )}
      {window_}
      {tiles}
      {hasContinue && row(1)}
      {evening}
      {films}
      {series}
      {laptop && tiles === null && alone && <Waiting second={false} />}
    </>
  );
}

/** The library is slow to read (05 §4.15.1): the window's place, or a row of cards, and "Loading…". */
function Loading() {
  const { t } = useTranslator();
  return (
    <div aria-busy="true">
      <Skeleton class={styles.windowSkeleton} />
      <div class={cx(styles.section, styles.strip)}>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} class={styles.card}>
            <Skeleton class={styles.cardSkeleton} />
            <Skeleton shape="text" short class={styles.wordsSkeleton} />
          </span>
        ))}
      </div>
      <LoadingLine text={t('home.loading')} />
    </div>
  );
}

/** Home on touch and on the laptop, from the model it shares with the TV. */
export function PageHome({ model }: { readonly model: HomeModel }) {
  const { t } = useTranslator();
  const now = useStore(minuteOf(useApp().clock));
  const loaded = useStore(model.loaded);
  const slow = useStore(model.slow);
  const laptop = useUiMode() === 'desktop';
  useTitleLine({ title: t(`home.greeting.${greetingOf(now)}`) });
  // One h1 a screen (05 §7.3). On touch it is hidden, since the greeting doesn't name the page; on the
  // laptop the wall's title is one, a film's as a rule, so the page itself is named.
  const walled = laptop && loaded;
  return (
    <section class={styles.page} {...(walled ? { 'aria-label': t('home.title') } : {})}>
      {!walled && <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('home.title')}</h1>}
      {/* Nothing focusable until the library is read: the focus waits for the first row. */}
      {loaded ? (
        <FocusZone id="rows" layout="column">
          <Content model={model} />
        </FocusZone>
      ) : (
        slow && <Loading />
      )}
    </section>
  );
}
