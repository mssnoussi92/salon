// The TV's channel rows (UI-21, UI-17, UI-18; 05 §3.2, §4.6, §4.11.3): their painter, for Live TV
// (./tv-live.tsx) and, with the name over what is on, for the list over a playing channel
// (../player/guide.tsx). In a chunk that only a TV asks for.
import type { ChannelSource } from '@salon/core/app';
import type { ReadableStore, Unsubscribe } from '@salon/core/ports';
import { cx } from '../../components/control.ts';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import { initialsOf } from '../../components/plate.tsx';
import type { Translator } from '../../i18n/types.ts';
import { Icon } from '../../icons/index.ts';
import { made, part, TilePicture, TV_WINDOW, words } from '../../shell/tv/draw.tsx';
import tvStyles from '../../shell/tv/tv.module.css';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import type { ListLayout } from '../../virtual/index.ts';
import { paintedTiles, type PaintedTile, type PaintedTiles } from '../../virtual/painted.ts';
import type { SheetChannels } from './channel-sheet.tsx';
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

/** Over the picture (05 §4.11.3): rows of 116, the name over what is on. */
export const TV_GUIDE_CHANNELS: ListLayout = { ...TV_CHANNELS, tileSize: 116, gap: 6 };

/** What the painter takes of the screen around it. */
export interface RowTools<R> {
  readonly images: ImagePipeline;
  readonly translator: Translator;
  /** Of a channel several accounts have: "2 sources", and for screen readers ", also on Backup". */
  readonly said?: (
    sources: readonly ChannelSource[],
  ) => { readonly count: string; readonly also: string } | undefined;
  /** Over the picture: the name over what is on, and a mark on the channel that plays. */
  readonly over?: {
    readonly playing: ReadableStore<unknown>;
    readonly plays: (row: R) => boolean;
    /** Changes what `unknown` says. */
    readonly answered: ReadableStore<unknown>;
    /** The second line of a channel that nothing is known of. */
    readonly unknown: (row: R) => string;
  };
}

/** One row's nodes and how to write them. */
interface Row<R> extends PaintedTile<R> {
  readonly logo: TilePicture;
  /** Everything but the logo. */
  write(row: R): void;
}

/** The rows of a channel list (05 §3.2): plate, number, name, what is on, "2 sources", star, "ends at 22:00". The star is a mark: the channel's sheet adds and removes it. */
export function channelRows<R>(
  model: Omit<SheetChannels<R>, 'stars' | 'toggleFavourite'>,
  { images, translator, said, over: guide }: RowTools<R>,
): PaintedTiles<R> {
  const { t, format } = translator;
  const draw = (): Row<R> => {
    let row: R | undefined;
    const lines = (
      <>
        <span class={tvStyles.name}>
          <bdi dir="auto" class={truncate} data-part="name" />
        </span>
        <span class={tvStyles.programme}>
          <bdi dir="auto" class={truncate} data-part="programme" />
        </span>
      </>
    );
    const nodes = made(
      <button type="button" class={cx(tvStyles.channel, guide && tvStyles.over)} data-part="row">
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
        {guide === undefined ? lines : <span class={tvStyles.lines}>{lines}</span>}
        <span class={tvStyles.sources} data-part="sources" aria-hidden="true" />
        <span class={tvStyles.star} data-part="star">
          <Icon name={guide === undefined ? 'star-filled' : 'play'} lit={guide !== undefined} />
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
      const { now: on } = nowNextAt(
        model.programmes.get().get(model.epgKeyOf(next)),
        model.now.get(),
      );
      say.letters(initialsOf(item.title));
      say.number(item.num === undefined ? '' : String(item.num));
      say.name(item.title);
      say.programme(on?.title ?? guide?.unknown(next) ?? '');
      control.toggleAttribute('data-bare', on === undefined);
      const favourite = model.starred.get()(next);
      const starred = favourite ? `, ${t('components.favourite')}` : '';
      if (guide !== undefined) {
        const plays = guide.plays(next);
        control.toggleAttribute('data-playing', plays);
        say.also(`${plays ? `, ${t('components.playing')}` : ''}${starred}`);
        return;
      }
      say.ends(on === undefined ? '' : t('live.ends', format.time(on.end)));
      const sources = model.across === undefined ? undefined : said?.(model.across.sourcesOf(next));
      control.toggleAttribute('data-sources', sources !== undefined);
      say.sources(sources?.count ?? '');
      control.toggleAttribute('data-favourite', favourite);
      say.also(`${sources?.also ?? ''}${starred}`);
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
      watch: (changed) =>
        together(
          [
            model.programmes,
            model.now,
            model.starred,
            ...(guide === undefined ? [] : [guide.playing, guide.answered]),
          ],
          changed,
        ),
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
