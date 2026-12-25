// Live TV on the TV (UI-21; 05 §3.2, §4.6 "The look"): the painter of its channel rows, and what the
// wall says of the channel the remote is on, with its plate in the arch window. In the chunk that only a
// TV asks for (./tv-half.ts). The screen around it, its rail, its panels and its rules, is
// ./live-screen.tsx's.
import type { ChannelSource } from '@salon/core/app';
import type { ReadableStore, Unsubscribe } from '@salon/core/ports';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Artwork } from '../../components/artwork.tsx';
import { cx } from '../../components/control.ts';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import { initialsOf } from '../../components/plate.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { made, part, TilePicture, TV_WINDOW, words } from '../../shell/tv/draw.tsx';
import { TV_PLACES, TvStage, WallBoard, type WallWords } from '../../shell/tv/stage.tsx';
import tvStyles from '../../shell/tv/tv.module.css';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { ListLayout } from '../../virtual/index.ts';
import { paintedTiles, type PaintedTile, type PaintedTiles } from '../../virtual/painted.ts';
import { isFavourites, starIdOf } from './lists.ts';
import type { LiveEntry, LiveTv } from './live-view.ts';
import { nowNextAt } from './programmes.ts';

const { truncate, visuallyHidden, tabularNums } = UTILITY_CLASSES;

/** 05 §3.2: rows 84, 8 apart; the frame's room around them. The third slot has the focus, as always. */
export const TV_CHANNELS: ListLayout = {
  kind: 'list',
  scroll: 'transform',
  axis: 'block',
  tileSize: 84,
  gap: 8,
  padding: { start: 16, end: 54, cross: 16 },
  anchor: { linesBefore: 2, peek: 0, stillLines: 0 },
};

/** 05 §3.2: a category every 78, the first one level with the first channel. */
export const TV_CATEGORIES: ListLayout = {
  kind: 'list',
  scroll: 'transform',
  axis: 'block',
  tileSize: 70,
  gap: 8,
  padding: { start: 16, end: 54, cross: 16 },
  anchor: { linesBefore: 2, peek: 0, stillLines: 0 },
};

/** The channel's plate comes into the window once the focus has rested (05 §2.9). */
const WINDOW_REST_MS = 300;

export { RAIL_STEP_MS, railKey } from '../../shell/tv/rail.ts';
export { TV_PLACES };

/** What the painter takes of the screen around it. */
export interface RowTools {
  readonly images: ImagePipeline;
  readonly translator: Translator;
  /** Of a channel several accounts have: "2 sources", and for screen readers ", also on Backup". */
  readonly said: (
    sources: readonly ChannelSource[],
  ) => { readonly count: string; readonly also: string } | undefined;
}

/** One row's nodes and how to write them. */
interface Row<R> extends PaintedTile<R> {
  readonly logo: TilePicture;
  /** Everything but the logo. */
  write(row: R): void;
}

/** The rows of a channel list (05 §3.2): plate, number, name, what is on, "2 sources", star, "ends at 22:00". */
export function channelRows<E extends LiveEntry, R>(
  model: LiveTv<E, R>,
  { images, translator, said }: RowTools,
): PaintedTiles<R> {
  const { t, format } = translator;
  const draw = (starred: boolean): Row<R> => {
    let row: R | undefined;
    const nodes = made(
      <>
        <button type="button" class={tvStyles.channel} data-part="row">
          <span class={tvStyles.plate} aria-hidden="true">
            <span class={tvStyles.letters} data-part="letters" />
            <img
              class={tvStyles.logo}
              data-part="logo"
              width={92}
              height={50}
              alt=""
              decoding="async"
            />
          </span>
          <span class={cx(tvStyles.number, tabularNums)} data-part="number" />
          <span class={tvStyles.name}>
            <bdi dir="auto" class={truncate} data-part="name" />
          </span>
          <span class={tvStyles.programme}>
            <bdi dir="auto" class={truncate} data-part="programme" />
          </span>
          <span class={tvStyles.sources} data-part="sources" aria-hidden="true" />
          <span class={cx(tvStyles.ends, tabularNums)} data-part="ends" />
          <span class={visuallyHidden} data-part="also" />
        </button>
        {starred && (
          <button
            type="button"
            class={tvStyles.star}
            data-part="star"
            aria-label={t('components.favourite')}
          >
            <span class={tvStyles.starOff}>
              <Icon name="star" />
            </span>
            <span class={tvStyles.starOn}>
              <Icon name="star-filled" />
            </span>
          </button>
        )}
      </>,
    );
    const control = part(nodes, 'row');
    const second = starred ? part(nodes, 'star') : undefined;
    const letters = part(nodes, 'letters');
    const say = {
      letters: words(letters),
      number: words(part(nodes, 'number')),
      name: words(part(nodes, 'name')),
      programme: words(part(nodes, 'programme')),
      ends: words(part(nodes, 'ends')),
      sources: words(part(nodes, 'sources')),
      also: words(part(nodes, 'also')),
    };
    const logo = new TilePicture(part(nodes, 'logo'), images, 'logo', (missing) => {
      letters.hidden = !missing;
    });
    control.addEventListener('click', () => {
      if (row !== undefined) model.play(row);
    });
    second?.addEventListener('click', () => {
      if (row !== undefined) model.toggleFavourite(row);
    });
    const put = (next: R): void => {
      row = next;
      const item = model.itemOf(next);
      const guide = model.programmes.get().get(model.epgKeyOf(next));
      const { now: on } = nowNextAt(guide, model.now.get());
      say.letters(initialsOf(item.title));
      say.number(item.num === undefined ? '' : String(item.num));
      say.name(item.title);
      say.programme(on?.title ?? '');
      control.toggleAttribute('data-bare', on === undefined);
      say.ends(on === undefined ? '' : t('live.ends', format.time(on.end)));
      const sources = model.across === undefined ? undefined : said(model.across.sourcesOf(next));
      control.toggleAttribute('data-sources', sources !== undefined);
      say.sources(sources?.count ?? '');
      say.also(sources?.also ?? '');
      const pressed = model.starred.get()(next) ? 'true' : 'false';
      if (second !== undefined && second.getAttribute('aria-pressed') !== pressed)
        second.setAttribute('aria-pressed', pressed);
    };
    return {
      nodes,
      control,
      ...(second === undefined ? {} : { second }),
      logo,
      write: put,
      show(next) {
        put(next);
        logo.show(model.itemOf(next).image);
      },
      clear() {
        row = undefined;
        logo.clear();
      },
    };
  };
  return paintedTiles<R, Row<R>>(
    {
      tile: draw,
      focus(starred) {
        // The row again, in ink on its linen, with the chevron that says "Right gives more".
        const [over] = made(
          <div class={tvStyles.linen}>
            <div class={tvStyles.linenRow}>
              <Icon name="chevron-end" />
            </div>
            <div class={tvStyles.linenStar} />
          </div>,
        );
        if (over === undefined) throw new Error('no linen');
        const twin = draw(starred);
        over.append(...twin.nodes);
        return {
          over,
          show(item, _index, second, tile) {
            over.classList.toggle(tvStyles.onStar ?? '', second);
            twin.write(item);
            twin.logo.follow(tile?.logo);
          },
          clear: () => twin.logo.follow(undefined),
        };
      },
      watch: (changed) => together([model.programmes, model.now, model.starred], changed),
    },
    TV_WINDOW,
  );
}

/** One call a frame, however many of the stores changed. */
function together(stores: readonly ReadableStore<unknown>[], changed: () => void): Unsubscribe {
  let frame = 0;
  const later = (): void => {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      changed();
    });
  };
  const stops = stores.map((store) => store.subscribe(later));
  return () => {
    stops.forEach((stop) => stop());
    cancelAnimationFrame(frame);
  };
}

/** Behind the page: the wall, the lamp at the window's edge, the table. */
export const LiveStage = () => <TvStage light="live" tableTop={376} />;

/**
 * The wall of Live TV (05 §4.6): what is on the channel the remote is on, or its name; with the remote
 * on the categories, the open one and how many channels it has. The channel's plate in the window. None
 * of it is read by a screen reader: the row says it.
 */
export function LiveWall<E extends LiveEntry, R>({ model }: { readonly model: LiveTv<E, R> }) {
  const { clock } = useApp();
  const { engine, scoped } = useFocusEngine();
  const { t, format } = useTranslator();
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<R | undefined>(undefined);
  const wall = useMemo(() => {
    /** The row the remote is on, else the one the list is entered at. */
    const row = (): R | undefined => {
      const at = engine.focused.get();
      const list = model.listId.get();
      const on = at?.id === scoped(list) || at?.id === scoped(starIdOf(list));
      return model.channels.get()[on ? (at?.index ?? 0) : model.entryIndex()];
    };
    const say = (): WallWords => {
      const entry = model.selected.get();
      const category =
        entry === null ? '' : isFavourites(entry) ? t('live.favourites') : entry.name;
      const list = model.list.get();
      if (engine.focused.get()?.id === scoped('rail')) {
        if (list.s !== 'ready') return { title: category, facts: '' };
        const count = t('live.count', list.channels.length);
        const spans = model.across?.spans.get() ?? 1;
        return {
          title: category,
          facts: spans < 2 ? count : `${count}, ${t('live.accounts', spans)}`,
        };
      }
      const now = row();
      if (now === undefined) return { title: category, facts: '' };
      const item = model.itemOf(now);
      const { now: on, next } = nowNextAt(
        model.programmes.get().get(model.epgKeyOf(now)),
        model.now.get(),
      );
      if (on === undefined) return { title: item.title, facts: isolate(category) };
      const facts = t('live.wall', isolate(item.title), format.time(on.end));
      return {
        title: on.title,
        facts: next === undefined ? facts : `${facts} ${t('live.wall.next', isolate(next.title))}`,
      };
    };
    return { row, say };
  }, [model, engine, scoped, t, format]);

  useLayoutEffect(() => {
    const board = new WallBoard(clock, 1024, false);
    host.current?.append(board.node);
    let rest: Unsubscribe | undefined;
    const follow = (): void => {
      board.say(wall.say);
      rest?.();
      rest = clock.after(WINDOW_REST_MS, () => setShown(() => wall.row()));
    };
    follow();
    setShown(() => wall.row());
    const stops = [engine.focused, model.list, model.channels, model.programmes, model.now].map(
      (store: ReadableStore<unknown>) => store.subscribe(follow),
    );
    return () => {
      stops.forEach((stop) => stop());
      rest?.();
      board.leave();
      board.node.remove();
    };
  }, [clock, engine, model, wall]);

  const item = shown === undefined ? undefined : model.itemOf(shown);
  return (
    <>
      <div ref={host} />
      <div class={tvStyles.window} aria-hidden="true" data-stage="window">
        <Artwork
          name={item?.title ?? ''}
          src={item?.image}
          shape="logo"
          width={294}
          height={210}
          class={tvStyles.pane}
        />
      </div>
    </>
  );
}
