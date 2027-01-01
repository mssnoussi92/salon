// The TV's Home (S09; US-16; UI-14; 05 §4.5): one thing on the wall, one row on the table. A chunk of its
// own, with its stylesheet: the phone, the Fold and the laptop have page-home.tsx.
// - The rows, one at a time: "Continue" under a high wall (678), then with the table up at 376 the
//   favourite channels' evening (tv-evening.tsx), the favourite films, the favourite series. Down and Up go
//   from one to the next, Back to the first card. The others are laid out but not drawn, and ask for no
//   picture before they have been on the table. Without any row: the five browse tiles.
// - "Continue" (J1): by date, the channel watched last among the first two (tv-row.ts). OK goes on with it.
// - The wall says what the remote is on, in the same frame: its name, its facts, when it ends; its picture
//   comes by the shell's window once the focus rests. In the top line, or on the expiry line between it and
//   the title, the wall keeps the last card's words.
// - Programmes are asked for the evening's rows in sight, once it is on the table, and for the last
//   channel's card beside them or with the remote on it: never at start-up.
// - Under All accounts (US-69) each card's accessible name ends with its account; where two accounts' cards
//   have one title, the wall names it too.
import type { Favourite, ItemKey } from '@salon/core/domain';
import { writable, type WritableStore } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { chipNames } from '../../components/badges.tsx';
import { SectionTile } from '../../components/cards.tsx';
import { minuteOf } from '../../components/ends-at.tsx';
import { LoadingLine, Skeleton } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useImagePipeline } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { sectionDef } from '../../shell/header/sections.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { usePointerScroll } from '../../shell/pointer-scroll.ts';
import type { WallSays, WindowPicture } from '../../shell/stage/types.ts';
import { useStage, useWall } from '../../shell/stage/use-stage.ts';
import type { TopSection } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import type { ListLayout } from '../../virtual/index.ts';
import { ACCOUNTS_PATH } from '../accounts/index.ts';
import { markerOf } from '../browse/markers.ts';
import { greetingOf, isTonight, onNow } from './evening.ts';
import type { EveningChannel } from './evening-programmes.ts';
import type { HomeModel } from './home-model.ts';
import { nextDrawings } from './ornaments.ts';
import {
  accountOf,
  cardFacts,
  cardKey,
  chipsOf,
  eveningChannel,
  isNext,
  itemsIn,
  summaryOf,
  titleOf,
  twinsOf,
} from './rows.ts';
import { POSTER_RAIL, WIDE_RAIL, paintedCards, type CardLook } from './tv-cards.tsx';
import { useTvCardSheet } from './tv-card-sheet.tsx';
import {
  EveningGrid,
  ROWS_AT_ONCE,
  eveningPart,
  rowOf,
  shownOf,
  type EveningPart,
} from './tv-evening.tsx';
import styles from './tv-home.module.css';
import { createTvRow, isChannel, tvKey, type TvCard } from './tv-row.ts';
import type { ContinueItem, HomeChannel, HomeRecord } from './types.ts';

/** A row on the table, by the end of its focus node's ID. */
type RowId = 'continue' | 'evening' | 'channels' | 'movies' | 'series' | 'tiles';

const nodeOf = (id: RowId): string => (id === 'tiles' ? 'tiles' : `row.${id}`);

/** The row a focus ID (without its scope) is in; none for the top line's. */
function rowIn(id: string): RowId | undefined {
  if (id.startsWith('evening.')) return 'evening';
  if (id.startsWith('tile.') || id === 'tiles') return 'tiles';
  return id.startsWith('row.') ? (id.slice('row.'.length) as RowId) : undefined;
}

const EDGE = {
  continue: 678,
  tiles: 678,
  evening: 376,
  channels: 376,
  movies: 376,
  series: 376,
} as const;

/** The same empty list each time: what is worded from it isn't worded again. */
const NOTHING: readonly never[] = [];

// ---- What the cards and the wall say ----

/** The words Home needs for any of its cards, from what it knows now. */
function useWords(model: HomeModel) {
  const translator = useTranslator();
  const { t, format } = translator;
  const nickname = useNicknames();
  const now = useStore(minuteOf(useApp().clock));
  const programmes = useStore(model.evening.programmes);
  const badges = useStore(model.badges);
  return useMemo(() => {
    const accountName = (item: Parameters<typeof accountOf>[0]): string | undefined => {
      const id = accountOf(item);
      return id === undefined ? undefined : nickname(id);
    };
    const nameOf = (parts: readonly (string | false | undefined)[], account?: string): string =>
      parts.filter((part) => part !== undefined && part !== false && part !== '').join(', ') +
      (account === undefined ? '' : t('home.card.from', account));
    const ends = (time: number): string => t('home.ends', format.time(time));
    const on = (key: ItemKey) => onNow(programmes.get(key), now);
    return { t, format, now, badges, programmes, accountName, nameOf, ends, on };
  }, [t, format, nickname, now, programmes, badges]);
}
type Words = ReturnType<typeof useWords>;

/** A channel's window: its logo, or its letters. */
const plateOf = (name: string, url: string | undefined): WindowPicture =>
  url === undefined ? { kind: 'plate', name } : { kind: 'plate', name, url };

/** 05 §2.14's order: the backdrop, else the poster, else the ornament. */
function pictureOf(seed: string, backdrop?: string, poster?: string): WindowPicture {
  if (backdrop !== undefined) return { kind: 'backdrop', url: backdrop, seed };
  if (poster !== undefined) return { kind: 'poster', url: poster, seed };
  return { kind: 'ornament', seed };
}

const line = (parts: readonly (string | undefined)[]): { readonly facts?: string } => {
  const said = parts.filter((part) => part !== undefined);
  return said.length === 0 ? {} : { facts: said.join(', ') };
};

/** A channel on the wall: what it shows, or itself when nobody says. */
function channelSays(
  words: Words,
  channel: EveningChannel,
  part: EveningPart,
  size: 1 | 2,
): WallSays {
  const { t, format, now, programmes, ends } = words;
  const { title, image } = channel.item;
  const window = plateOf(title, image);
  const name = isolate(title);
  const row = rowOf(programmes.get(channel.key), now);
  if (part === 'next' && row.next !== null) {
    const { programme } = row.next;
    const hours = `${format.time(programme.start)} – ${format.time(programme.end)}`;
    return { size, title: isolate(programme.title), facts: `${name}, ${hours}`, window };
  }
  if (row.now === null) return { size, title: name, facts: t('header.tab.live'), window };
  const { programme } = row.now;
  // On the plate the remote is on the channel itself (05 §2.17).
  const [head, second] =
    part === 'plate' ? [name, isolate(programme.title)] : [isolate(programme.title), name];
  return { size, title: head, facts: `${second}, ${ends(programme.end)}`, window };
}

function cardSays(words: Words, item: ContinueItem, account: string | undefined): WallSays {
  const { t, format, now, ends } = words;
  const { title, place, year, durationMs, leftMs, backdrop, poster } = cardFacts(item);
  return {
    size: 1,
    title: isolate(title),
    window: pictureOf(title, backdrop, poster),
    ...line([
      account === undefined ? undefined : isolate(account),
      year === undefined ? undefined : String(year),
      place === undefined ? undefined : t('home.episode.place', place.season, place.episode),
      durationMs === undefined || place !== undefined ? undefined : format.duration(durationMs),
      leftMs === undefined ? undefined : ends(now + leftMs),
    ]),
  };
}

function favouriteSays(item: HomeRecord<Favourite>, account: string | undefined): WallSays {
  const title = titleOf(item);
  const year = summaryOf(item)?.year;
  return {
    size: 2,
    title: isolate(title),
    window: pictureOf(title, item.snapshot.backdrop, item.snapshot.image),
    ...line([
      account === undefined ? undefined : isolate(account),
      year === undefined ? undefined : String(year),
    ]),
  };
}

// ---- The wall ----

interface OnTable {
  readonly rows: readonly RowId[];
  readonly cards: readonly TvCard[];
  readonly channels: readonly HomeChannel[];
  readonly movies: readonly HomeRecord<Favourite>[];
  readonly series: readonly HomeRecord<Favourite>[];
}

/** It alone renders when the focus moves: the rows are painted, and their focus is a layer. */
function HomeWall(props: { readonly table: OnTable; readonly words: Words }) {
  const { table, words } = props;
  const { t, now } = words;
  const { engine, scoped } = useFocusEngine();
  const at = useStore(engine.focused);
  /** The last place in Home: the top line's focus leaves the wall as it is. */
  const last = useRef<FocusTarget | null>(null);
  const prefix = scoped('');
  if (at?.id.startsWith(prefix) === true && rowIn(at.id.slice(prefix.length)) !== undefined) {
    last.current = at;
  }
  const id = last.current?.id.slice(prefix.length) ?? '';
  const index = last.current?.index ?? 0;
  const found = rowIn(id);
  const row = found !== undefined && table.rows.includes(found) ? found : table.rows[0];

  const twins = useMemo(() => twinsOf(table.cards.filter(isTitle), nameOfTitle), [table.cards]);
  const say = (): WallSays => {
    if (row === 'continue') {
      const card = table.cards[index] ?? table.cards[0];
      if (card !== undefined && isChannel(card)) {
        const channel = eveningChannel(card);
        if (channel !== null) return channelSays(words, channel, 'now', 1);
      } else if (card !== undefined) {
        return cardSays(
          words,
          card,
          twins.has(cardKey(card)) ? words.accountName(card) : undefined,
        );
      }
    }
    if (row === 'evening' || row === 'channels') {
      const on = eveningPart(id);
      const channels = shownOf(table.channels);
      const shown =
        channels.find(({ asked }) => asked.key === on?.key) ??
        channels[row === 'channels' ? index : 0] ??
        channels[0];
      if (shown !== undefined) return channelSays(words, shown.asked, on?.part ?? 'now', 2);
    }
    if (row === 'movies' || row === 'series') {
      const items = table[row];
      const item = items[index] ?? items[0];
      if (item !== undefined) {
        const twin = twinsOf(items).has(cardKey(item));
        return favouriteSays(item, twin ? words.accountName(item) : undefined);
      }
    }
    // The empty Home's ornament is always the same: there is no title to compute it from (05 §4.5).
    return {
      size: 1,
      title: t(`home.greeting.${greetingOf(now)}`),
      sentence: t('home.wait'),
      window: { kind: 'ornament', seed: '' },
    };
  };
  useWall(say());
  return null;
}

const isTitle = (card: TvCard): card is ContinueItem => !isChannel(card);
const nameOfTitle = (item: ContinueItem): string => cardFacts(item).title;

// ---- The rows of cards ----

/** Painted cards never render it (virtual/types.ts `painted`). */
const NoTile = (): null => null;

function Rail<T>(props: {
  readonly id: RowId;
  readonly items: readonly T[];
  readonly itemKey: (item: T) => string;
  readonly layout: ListLayout;
  readonly look: (item: T) => CardLook;
  readonly open: (item: T) => void;
  readonly awake: WritableStore<boolean>;
  readonly order: number;
}) {
  const { id, awake, look } = props;
  const app = useApp();
  const images = useImagePipeline();
  const { scoped } = useFocusEngine();
  const latest = useRef(props);
  latest.current = props;
  const changed = useMemo(() => writable(0), []);
  // After the list has drawn its new items: the cards that stay say what has changed.
  const said = useRef(look);
  useLayoutEffect(() => {
    if (said.current === look) return;
    said.current = look;
    changed.update((n) => n + 1);
  }, [look, changed]);
  const painted = useMemo(
    () =>
      paintedCards<T>({
        app,
        images,
        awake,
        changed,
        look: (item) => latest.current.look(item),
        open: (item) => latest.current.open(item),
      }),
    [app, images, awake, changed],
  );
  return (
    <div class={props.layout === WIDE_RAIL ? styles.wideRail : styles.posterRail}>
      <VirtualList<T>
        id={nodeOf(id)}
        items={props.items}
        itemKey={props.itemKey}
        Tile={NoTile}
        painted={painted}
        label={{ labelledBy: scoped(`title-${id}`) }}
        layout={props.layout}
        order={props.order}
        brisk
      />
    </div>
  );
}

/** The cards without a picture that take the ornament after their own: never two alike side by side. */
const drawnNext = <T,>(
  items: readonly T[],
  of: (item: T) => CardLook,
  keyOf: (item: T) => ItemKey,
) =>
  nextDrawings(
    items.map((item) => {
      const { title, picture, plate } = of(item);
      return { key: keyOf(item), title, pictured: picture !== undefined || plate !== undefined };
    }),
  );

function useCardLooks(words: Words, cards: readonly TvCard[]): (card: TvCard) => CardLook {
  const images = useImagePipeline();
  return useMemo(() => {
    const { t, format, now, on, ends, nameOf, accountName } = words;
    const look = (card: TvCard): CardLook => {
      if (isChannel(card)) {
        const { title, image: logo } = card.snapshot;
        const shows = on(card.itemKey);
        const name = nameOf(
          [title, shows && t('home.evening.on', shows.title, format.time(shows.end))],
          card.accountId === undefined ? undefined : accountName(card as never),
        );
        if (shows === undefined) return { title, name, plate: { logo } };
        const share = (now - shows.start) / Math.max(1, shows.end - shows.start);
        return { title, name, plate: { logo }, share, ends: ends(shows.end) };
      }
      const { title, place, share, leftMs, backdrop, poster } = cardFacts(card);
      const chips = chipsOf(isNext(card) ? card.last : card);
      const begun = share !== undefined && leftMs !== undefined;
      return {
        title,
        name: nameOf(
          [
            isolate(title),
            place && t('home.episode.place', place.season, place.episode),
            begun && t('home.card.left', format.duration(leftMs)),
            chipNames(chips, t),
          ],
          accountName(card),
        ),
        picture:
          backdrop !== undefined
            ? images.urlFor(backdrop, 'backdrop')
            : poster && images.urlFor(poster, 'detail-poster'),
        chips,
        share,
      };
    };
    const next = drawnNext(cards, look, tvKey);
    return (card) => (next.has(tvKey(card)) ? { ...look(card), next: true } : look(card));
  }, [words, cards, images]);
}

function useFavouriteLooks(
  words: Words,
  items: readonly HomeRecord<Favourite>[],
): (item: HomeRecord<Favourite>) => CardLook {
  const images = useImagePipeline();
  return useMemo(() => {
    const { t, badges, nameOf, accountName } = words;
    const look = (item: HomeRecord<Favourite>): CardLook => {
      const title = titleOf(item);
      const year = summaryOf(item)?.year;
      const chips = chipsOf(item);
      const { watched = false, progress } = markerOf(badges?.get(item.itemKey));
      const { image } = item.snapshot;
      return {
        title,
        name: nameOf(
          [
            year === undefined ? isolate(title) : `${isolate(title)} ${String(year)}`,
            chipNames(chips, t),
            watched
              ? t('components.watched')
              : progress !== undefined && t('components.inprogress'),
          ],
          accountName(item),
        ),
        picture: image && images.urlFor(image, 'poster'),
        chips,
        watched,
        share: progress,
      };
    };
    const next = drawnNext(items, look, cardKey);
    return (item) => (next.has(item.itemKey) ? { ...look(item), next: true } : look(item));
  }, [words, items, images]);
}

const channelLook = (words: Words, channel: HomeChannel): CardLook => {
  const { title = '', image } = eveningChannel(channel)?.item ?? {};
  return { title, name: words.nameOf([title], words.accountName(channel)), plate: { logo: image } };
};

// ---- Without a row ----

/** The five browse tiles (05 §4.5 item 3): controls of words, the fifth cut by the TV's edge. */
function Tiles({ model }: { readonly model: HomeModel }) {
  const { t } = useTranslator();
  const { navigation } = useApp();
  const strip = useRef<HTMLDivElement>(null);
  const section = (id: TopSection) => {
    const { icon, label } = sectionDef(id);
    return { id, icon, label: t(label), onSelect: () => model.openSection(id) };
  };
  const tiles = [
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
  ] as const;
  const reveal = (at: FocusTarget): void => {
    const last = at.id.endsWith(`tile.${tiles[tiles.length - 1]?.id ?? ''}`);
    strip.current?.toggleAttribute('data-end', last);
  };
  return (
    <div ref={strip} class={styles.tiles}>
      <FocusZone id="tiles" layout="row" reveal={reveal} class={styles.strip}>
        {tiles.map(({ id, ...tile }, i) => (
          <div key={id} class={styles.tile}>
            <SectionTile id={`tile.${id}`} focus={{ order: i }} {...tile} />
          </div>
        ))}
      </FocusZone>
    </div>
  );
}

// ---- The table ----

/** Whom Home asks what they show (US-23 AC4), and again for one whose last known programme has ended. */
function useAsked(model: HomeModel, wanted: readonly EveningChannel[], now: number): void {
  const { evening } = model;
  const latest = useRef(wanted);
  latest.current = wanted;
  const keys = wanted.map(({ key }) => key).join('\n');
  useEffect(() => evening.show(latest.current), [evening, keys]);
  useEffect(() => {
    const programmes = evening.programmes.get();
    const over = latest.current.some(
      ({ key }) => programmes.get(key)?.every(({ end }) => end <= now) === true,
    );
    if (over) evening.refresh();
  }, [evening, now]);
}

/** Where a row comes from: with the table's edge, or beside the row that was there. */
function wayTo(from: RowId | undefined, to: RowId, rows: readonly RowId[]): string {
  if (from === undefined || from === to) return '';
  if (EDGE[from] !== EDGE[to]) return EDGE[from] > EDGE[to] ? 'rise' : 'sink';
  return rows.indexOf(from) < rows.indexOf(to) ? 'down' : 'up';
}

/** The rows' own places on the table, and which one is there (05 §5.3 rule 4: no layout is read). */
function useTable(rows: readonly RowId[]) {
  const { engine, scoped } = useFocusEngine();
  const boxes = useRef(new Map<RowId, HTMLElement>()).current;
  const awake = useRef(new Map<RowId, WritableStore<boolean>>()).current;
  const shown = useRef<RowId | undefined>(undefined);
  const [on, setOn] = useState<RowId | undefined>(rows[0]);
  const awakeOf = (id: RowId): WritableStore<boolean> => {
    let store = awake.get(id);
    if (store === undefined) awake.set(id, (store = writable(false)));
    return store;
  };
  /** Before the focus goes there, in the key's own frame: an element that isn't drawn can't have it. */
  const show = (id: RowId): void => {
    const from = shown.current;
    if (from === id && boxes.get(id)?.hasAttribute('data-on') === true) return;
    shown.current = id;
    boxes.forEach((box, key) => {
      if (key === id) {
        box.setAttribute('data-on', wayTo(from, id, rows));
        box.removeAttribute('aria-hidden');
      } else {
        box.removeAttribute('data-on');
        box.setAttribute('aria-hidden', 'true');
      }
    });
    setOn(id);
  };
  const reveal = (at: FocusTarget): void => {
    const id = rowIn(at.id.slice(scoped('').length));
    if (id !== undefined) show(id);
  };
  // The row on the table may have gone, or be a new one: the focus says which, else the first. The focus
  // that was in a row that went stays in Home: the tiles go when the first row comes.
  const key = rows.join(' ');
  const inside = engine.focused.get()?.id.startsWith(scoped('')) === true;
  useLayoutEffect(() => {
    const at = engine.focused.get()?.id ?? '';
    const prefix = scoped('');
    const focused = at.startsWith(prefix) ? rowIn(at.slice(prefix.length)) : undefined;
    const id = [focused, shown.current, rows[0]].find(
      (each) => each !== undefined && rows.includes(each),
    );
    if (id === undefined) return;
    show(id);
    if (inside && focused === undefined) engine.focus(scoped(nodeOf(id)));
  }, [key]);
  // Its pictures are asked for once it has been drawn.
  useEffect(() => {
    if (on !== undefined) awakeOf(on).set(true);
  }, [on]);
  const boxOf = (id: RowId) => (element: HTMLElement | null) => {
    if (element === null) boxes.delete(id);
    else boxes.set(id, element);
  };
  return { on: on !== undefined && rows.includes(on) ? on : rows[0], reveal, boxOf, awakeOf };
}

/** Once a wheel's notch, a finger's drag or a cursor at the edge has gone this far, it is an arrow. */
const HAND_PX = 60;
const HAND_REST_MS = 250;

function Content({ model, onFirstRow }: TvHomeProps) {
  const words = useWords(model);
  const { t, now } = words;
  const app = useApp();
  const { engine, scope, scoped } = useFocusEngine();
  const homeRows = useStore(model.rows);
  const continued = useStore(model.continued);
  const last = useStore(model.lastChannel);
  const silent = useStore(model.evening.silent);
  const channels = itemsIn(homeRows, 'channels');
  const movies = itemsIn(homeRows, 'movies');
  const series = itemsIn(homeRows, 'series');

  const inOrder = useRef(createTvRow()).current;
  const before = useRef<readonly TvCard[]>(NOTHING);
  const cards = useMemo(() => {
    const at = engine.focused.get();
    const card = at?.id === scoped('row.continue') ? before.current[at.index ?? 0] : undefined;
    return (before.current = inOrder(continued, last, card && tvKey(card)));
  }, [continued, last, inOrder, engine, scoped]);

  const shown = useMemo(() => shownOf(channels), [channels]);
  /** The same ones as plates, when nobody says what they show. */
  const plated = useMemo(() => shown.map(({ channel }) => channel), [shown]);
  const first = shown.slice(0, ROWS_AT_ONCE);
  const mute = first.length > 0 && first.every(({ asked }) => silent.has(asked.key));
  // Once for this visit: a programme that comes back later finds the plates, and the next visit its grid.
  const [plates, setPlates] = useState(mute);
  const [top, setTop] = useState(0);

  const rows = useMemo((): readonly RowId[] => {
    const found: RowId[] = [];
    if (cards.length > 0) found.push('continue');
    if (shown.length > 0) found.push(plates ? 'channels' : 'evening');
    if (movies.length > 0) found.push('movies');
    if (series.length > 0) found.push('series');
    return found.length === 0 ? ['tiles'] : found;
  }, [cards.length > 0, shown.length > 0, plates, movies.length > 0, series.length > 0]);
  const table = useTable(rows);
  const { on } = table;
  useLayoutEffect(() => onFirstRow(on === rows[0]), [on, rows, onFirstRow]);
  useStage({ tableTop: EDGE[on ?? 'tiles'] });

  // The grid gives way to the plates, under the remote as a rule: it stays on its channel.
  const goTo = useRef<number | null>(null);
  useEffect(() => {
    if (!mute || plates) return;
    const part = eveningPart(engine.focused.get()?.id.slice(scoped('').length) ?? '');
    const index = shown.findIndex(({ asked }) => asked.key === part?.key);
    goTo.current = index === -1 ? null : index;
    setPlates(true);
  }, [mute, plates]);
  useLayoutEffect(() => {
    if (!plates || goTo.current === null) return;
    engine.focus(scoped('row.channels'), { index: goTo.current });
    goTo.current = null;
  }, [plates]);

  // The channel watched last is asked for beside the evening's rows, or once the remote is on its card:
  // not when Home opens on it.
  const [onLast, setOnLast] = useState(false);
  useEffect(() => {
    let opened = engine.focused.get();
    return engine.focused.subscribe(() => {
      const at = engine.focused.get();
      const moved = opened !== null && at !== null;
      opened ??= at;
      const card = at?.id === scoped('row.continue') ? before.current[at.index ?? 0] : undefined;
      setOnLast(moved && card !== undefined && isChannel(card));
    });
  }, [engine, scoped]);
  const wanted = useMemo(() => {
    const evening =
      on === 'evening' ? shown.slice(top, top + ROWS_AT_ONCE).map(({ asked }) => asked) : NOTHING;
    const beside = last === null || (evening.length === 0 && !onLast) ? null : eveningChannel(last);
    return beside === null ? evening : [beside, ...evening];
  }, [on, shown, top, last, onLast]);
  useAsked(model, wanted, now);

  /** Back's first press: the first card of the first row (05 §5.2 row 10). */
  const back = (): boolean => {
    const [start] = rows;
    const at = engine.focused.get();
    if (start === undefined || at === null) return false;
    if (start === 'tiles') {
      if (at.id === scoped('tile.live')) return false;
      engine.focus(scoped('tile.live'));
      return true;
    }
    const channel = shown[0]?.asked.key ?? '';
    if (start === 'evening') {
      if (eveningPart(at.id.slice(scoped('').length))?.key === channel) return false;
      engine.focus(scoped(`evening.${channel}.now`));
      return true;
    }
    if (on === start && (at.index ?? 0) === 0) return false;
    engine.focus(scoped(nodeOf(start)), { index: 0 });
    return true;
  };

  // By hand (CHORE-SCREEN-20): a row is all the table has, so the hand presses the arrows.
  const hand = useRef({ px: 0, at: 0 }).current;
  const move = (px: number): boolean => {
    const time = app.clock.monotonic();
    if (time - hand.at < HAND_REST_MS) return true;
    hand.px = Math.sign(px) === Math.sign(hand.px) ? hand.px + px : px;
    if (Math.abs(hand.px) < HAND_PX) return true;
    hand.px = 0;
    hand.at = time;
    if (engine.focused.get()?.id.startsWith(`${scope}/`) !== true) engine.focus(scope);
    const action = px > 0 ? 'down' : 'up';
    const firstRow = on === rows[0] && (on !== 'evening' || top === 0);
    if (action === 'up' && firstRow) return false;
    return engine.handle({ action, phase: 'down', heldMs: 0, at: time, source: 'keys' });
  };
  usePointerScroll({ move });

  const looks = {
    cards: useCardLooks(words, cards),
    movies: useFavouriteLooks(words, movies),
    series: useFavouriteLooks(words, series),
    channels: useMemo(() => (channel: HomeChannel) => channelLook(words, channel), [words]),
  };
  const openCard = (card: TvCard): void => {
    if (isChannel(card)) model.watch(card);
    else if (isNext(card)) model.playNext(card);
    else model.resume(card);
  };
  const open = (item: HomeChannel): void => model.open(item);
  const openSheet = useTvCardSheet(model);
  /** OK held on a card of Continue (J13): what its ⋯ has elsewhere. The channel's card has nothing more. */
  const hold = (at: FocusTarget): boolean => {
    const card = at.id === scoped('row.continue') ? cards[at.index ?? 0] : undefined;
    if (card === undefined || isChannel(card)) return false;
    openSheet(card);
    return true;
  };

  const evening = t(isTonight(now) ? 'home.tonight' : 'home.now');
  const headings: Readonly<Record<RowId, string>> = {
    continue: t('home.continue'),
    evening,
    channels: t('home.row.channels'),
    movies: t('home.row.movies'),
    series: t('home.row.series'),
    tiles: '',
  };
  const contentOf = (id: RowId, order: number): ComponentChildren => {
    const common = { id, order, awake: table.awakeOf(id) };
    switch (id) {
      case 'continue':
        return (
          <Rail
            {...common}
            items={cards}
            itemKey={tvKey}
            layout={WIDE_RAIL}
            look={looks.cards}
            open={openCard}
          />
        );
      case 'channels':
        return (
          <Rail
            {...common}
            items={plated}
            itemKey={cardKey}
            layout={WIDE_RAIL}
            look={looks.channels}
            open={open}
          />
        );
      case 'movies':
      case 'series':
        return (
          <Rail
            {...common}
            items={id === 'movies' ? movies : series}
            itemKey={cardKey}
            layout={POSTER_RAIL}
            look={looks[id]}
            open={open}
          />
        );
      default:
        return null;
    }
  };

  // Not once more when another row comes to the table: that alone changes nothing in any of them.
  const sections = useMemo(
    () =>
      rows.map((id, order) => {
        const next = rows[order + 1];
        return (
          <section
            key={id}
            ref={table.boxOf(id)}
            class={styles.section}
            data-row-id={id}
            aria-labelledby={id === 'tiles' ? undefined : scoped(`title-${id}`)}
            aria-label={id === 'tiles' ? t('home.title') : undefined}
          >
            {id === 'tiles' ? (
              <Tiles model={model} />
            ) : id === 'evening' ? (
              <EveningGrid
                shown={shown}
                heading={evening}
                order={order}
                top={top}
                onTop={setTop}
                awake={table.awakeOf('evening')}
              />
            ) : (
              <>
                <div class={styles.head}>
                  <h2 id={scoped(`title-${id}`)} class={styles.heading}>
                    {headings[id]}
                  </h2>
                  {next !== undefined && (
                    // Where Down goes. For a cursor it is a key; the arrows never stop on it.
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-hidden="true"
                      class={styles.below}
                      onClick={() => engine.focus(scoped(nodeOf(next)))}
                    >
                      {headings[next]}
                      <Icon name="chevron-down" />
                    </button>
                  )}
                </div>
                {contentOf(id, order)}
              </>
            )}
          </section>
        );
      }),
    [
      rows,
      cards,
      plated,
      movies,
      series,
      shown,
      top,
      evening,
      t,
      looks.cards,
      looks.movies,
      looks.series,
      looks.channels,
    ],
  );

  return (
    <>
      <HomeWall table={{ rows, cards, channels, movies, series }} words={words} />
      <FocusZone
        id="rows"
        layout="column"
        reveal={table.reveal}
        onBack={back}
        // Listened to on that row alone: where it is, a short OK acts as the key comes up.
        {...(on === 'continue' ? { onHold: hold } : {})}
      >
        {sections}
      </FocusZone>
    </>
  );
}

/** The library is slow to read: the row's cards in their places, and "Loading…" (05 §4.15.1). */
function Loading() {
  const { t } = useTranslator();
  return (
    <section class={styles.section} data-on="" aria-busy="true">
      <div class={styles.head}>
        <LoadingLine text={t('home.loading')} />
      </div>
      <div class={styles.tiles}>
        <div class={styles.strip}>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} class={styles.tile}>
              <Skeleton class={styles.cardSkeleton} />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

interface TvHomeProps {
  readonly model: HomeModel;
  /** Whether the table has the first row: the expiry line stands with it alone. */
  readonly onFirstRow: (first: boolean) => void;
}

const HIGH = { tableTop: 678 } as const;

/** The TV's Home, from the model every device shares. */
export function TvHome(props: TvHomeProps) {
  const { model } = props;
  const { t } = useTranslator();
  const loaded = useStore(model.loaded);
  const slow = useStore(model.slow);
  // The part inside says its own over this one: the edge doesn't jump when the library has been read.
  useStage(HIGH);
  return (
    <div class={styles.page}>
      {/* One h1 a screen (05 §7.3): the wall's title, once there is one. */}
      {!loaded && <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('home.title')}</h1>}
      {/* Nothing focusable until the library is read: the focus waits for the first row. */}
      {loaded ? <Content {...props} /> : slow && <Loading />}
    </div>
  );
}
