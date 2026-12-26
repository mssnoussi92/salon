// Live TV on the TV (UI-21; 05 §3.2, §4.6 "The look"): the painter of its channel rows, and what the
// wall says of the channel the remote is on, with its plate in the arch window. In the chunk that only a
// TV asks for (./views.ts). The screen around it, its rail, its panels and its rules, is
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
import { TV_PLACES, WallBoard, type WallWords } from '../../shell/tv/stage.tsx';
import tvStyles from '../../shell/tv/tv.module.css';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { ListLayout } from '../../virtual/index.ts';
import { paintedTiles, type PaintedTile, type PaintedTiles } from '../../virtual/painted.ts';
import { isWhole, useCategoryName } from './entries.ts';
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
/** What loads is said after this long, as the kit's line does (05 §4.15.1). */
const LOADING_MS = 500;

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

/** The rows of a channel list (05 §3.2): plate, number, name, what is on, "2 sources", star, "ends at 22:00". The star is a mark: the channel's sheet adds and removes it. */
export function channelRows<E extends LiveEntry, R>(
  model: LiveTv<E, R>,
  { images, translator, said }: RowTools,
): PaintedTiles<R> {
  const { t, format } = translator;
  const draw = (): Row<R> => {
    let row: R | undefined;
    const nodes = made(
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
        <span class={tvStyles.star} data-part="star">
          <Icon name="star-filled" />
        </span>
        <span class={cx(tvStyles.ends, tabularNums)} data-part="ends" />
        <span class={visuallyHidden} data-part="also" />
      </button>,
    );
    const control = part(nodes, 'row');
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
      const favourite = model.starred.get()(next);
      control.toggleAttribute('data-favourite', favourite);
      say.also(`${sources?.also ?? ''}${favourite ? `, ${t('components.favourite')}` : ''}`);
    };
    return {
      nodes,
      control,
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
      focus() {
        // The row again, in ink on its linen, with the chevron that says "Right gives more".
        const [over] = made(
          <div class={tvStyles.linen}>
            <div class={tvStyles.linenRow}>
              <Icon name="chevron-end" />
            </div>
          </div>,
        );
        const on = over?.firstElementChild;
        if (over === undefined || on == null) throw new Error('no linen');
        const twin = draw();
        on.append(...twin.nodes);
        return {
          over,
          show(item, _index, _second, tile) {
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

/**
 * The wall of Live TV (05 §4.6): what is on the channel the remote is on, or its name; with the remote
 * on the categories, the open one and how many channels it has, or what loads. At the line's end whose
 * channels they are, when the accounts aren't together. The channel's plate in the window. None of it is
 * read by a screen reader: the row, the title and the line over the list say it.
 */
export function LiveWall<E extends LiveEntry, R>(props: {
  readonly model: LiveTv<E, R>;
  /** The account the screen, or a failure on it, is about under All accounts; null: no words. */
  readonly from: string | null;
}) {
  const { model, from } = props;
  const { clock } = useApp();
  const { engine, scoped } = useFocusEngine();
  const { t, format } = useTranslator();
  const nameOf = useCategoryName();
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<R | undefined>(undefined);
  const wall = useMemo(() => {
    /** The row the remote is on, else the one the list is entered at. */
    const row = (): R | undefined => {
      const at = engine.focused.get();
      const list = model.listId.get();
      const on = at?.id === scoped(list) ? at.index : undefined;
      return model.channels.get()[on ?? model.entryIndex()];
    };
    /** The row to the other list, with the remote on it: too long for the rail, and OK alone opens it. */
    const way = (): E | undefined => {
      const at = engine.focused.get();
      const rail = model.rail.get();
      if (at?.id !== scoped('rail') || at.index === undefined || rail.s !== 'ready')
        return undefined;
      const entry = rail.shown[at.index];
      return entry?.salon?.isWay === true ? entry : undefined;
    };
    /** What the wall says of the channels; `late`: they have been loading for a while. */
    const what = (late: boolean): WallWords => {
      const other = way();
      if (other !== undefined) return { title: nameOf(other), facts: t('live.salon.way') };
      const entry = model.selected.get();
      const category = entry === null ? t('header.tab.live') : nameOf(entry);
      const list = model.list.get();
      const now = row();
      if (now === undefined || engine.focused.get()?.id === scoped('rail')) {
        if (list.s === 'ready') {
          const here = t('live.count', list.channels.length);
          const count = isWhole(model.across?.salon?.reading.get())
            ? here
            : t('live.salon.count.more', here);
          const spans = model.across?.spans.get() ?? 1;
          return {
            title: category,
            facts: spans < 2 ? count : `${count}, ${t('live.accounts', spans)}`,
          };
        }
        const loads = late && loading();
        const words = entry === null ? t('live.loading.categories') : t('live.loading', category);
        return { title: category, facts: loads ? words : '' };
      }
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
    const loading = (): boolean =>
      model.rail.get().s === 'loading' || model.list.get().s === 'loading';
    const say = (late: boolean): WallWords => {
      const { title, facts } = what(late);
      const whose = from === null ? '' : t('live.from', from);
      return { title, facts: [facts, whose].filter((words) => words !== '').join(' · ') };
    };
    return { row, say, loading };
  }, [model, from, engine, scoped, t, format, nameOf]);

  useLayoutEffect(() => {
    const board = new WallBoard(clock, 1024, false);
    host.current?.append(board.node);
    let rest: Unsubscribe | undefined;
    let wait: Unsubscribe | undefined;
    let late = false;
    const say = (): void => board.say(() => wall.say(late));
    /** While a category loads the window keeps the last plate: the light doesn't jump. */
    const place = (): void => {
      if (!wall.loading()) setShown(() => wall.row());
    };
    const follow = (): void => {
      if (!wall.loading()) {
        wait?.();
        wait = undefined;
        late = false;
      } else {
        wait ??= clock.after(LOADING_MS, () => {
          late = true;
          say();
        });
      }
      say();
      rest?.();
      rest = clock.after(WINDOW_REST_MS, place);
    };
    follow();
    place();
    const stops = [
      engine.focused,
      model.rail,
      model.selected,
      model.list,
      model.channels,
      model.programmes,
      model.now,
      ...(model.across?.salon === undefined ? [] : [model.across.salon.reading]),
    ].map((store: ReadableStore<unknown>) => store.subscribe(follow));
    return () => {
      stops.forEach((stop) => stop());
      rest?.();
      wait?.();
      board.leave();
      board.node.remove();
    };
  }, [clock, engine, model, wall]);

  const item = shown === undefined ? undefined : model.itemOf(shown);
  return (
    <>
      <div ref={host} />
      {item !== undefined && (
        <div class={tvStyles.window} aria-hidden="true" data-stage="window">
          <Artwork
            name={item.title}
            src={item.image}
            shape="logo"
            width={294}
            height={210}
            class={tvStyles.pane}
          />
        </div>
      )}
    </>
  );
}
