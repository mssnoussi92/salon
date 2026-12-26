// The cards of the TV's Home, painted (UI-14; 05 §2.16, §3.3, §4.5): the picture alone, its chips, its
// tick and its thread, or a channel's plate; no words under it, the wall says them. One card is one layer
// that a move never draws again (virtual DESIGN.md §18); the focused one is drawn a second time over it,
// larger, in its frame. A card asks for its picture only once its row has been on the table.
// Search's rows on the TV are made of them too (UI-10).
import type { LanguageChip } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import { render, type ComponentChildren } from 'preact';
import { CARD_CHIPS, LanguageChips, WatchedBadge } from '../../components/badges.tsx';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import { Ornament } from '../../components/ornament.tsx';
import { Plate } from '../../components/plate.tsx';
import { Thread } from '../../components/thread.tsx';
import { AppContextProvider } from '../../shell/context.ts';
import { made, part, TilePicture } from '../../shell/tv/draw.tsx';
import tvStyles from '../../shell/tv/tv.module.css';
import type { AppContext } from '../../shell/types.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { RAIL_ANCHOR, type ListLayout } from '../../virtual/index.ts';
import { paintedTiles, type PaintedTile, type PaintedTiles } from '../../virtual/painted.ts';
import styles from './tv-home.module.css';

/** What a card shows, worded. */
export interface CardLook {
  /** The clean title, on the ornament; a channel's name, for its letters. */
  readonly title: string;
  /** All of it, for screen readers (05 §7.3). */
  readonly name: string;
  /** The URL to request, at its size; none: the ornament. */
  readonly picture?: string | undefined;
  /** A channel: its plate, with its logo. */
  readonly plate?: { readonly logo?: string | undefined };
  readonly chips?: readonly LanguageChip[];
  readonly watched?: boolean;
  /** From 0 to 1: something begun, or the programme on now. */
  readonly share?: number | undefined;
  /** At the foot of a channel's card: "ends at 22:00". */
  readonly ends?: string | undefined;
  /** At the foot of a channel's card in Search, whose channels found are alike by their letters: its name. */
  readonly named?: boolean;
  /** The ornament after its own: its neighbour draws the same. */
  readonly next?: boolean;
}

/** A row of cards along the table. */
export const rail = (tileSize: number, tileCross: number, gap: number): ListLayout => ({
  kind: 'list',
  scroll: 'transform',
  axis: 'inline',
  tileSize,
  tileCross,
  gap,
  // The first card at the safe area, which is where the row's box starts; the last one ends at the other.
  padding: { start: 0, end: 96, cross: 0 },
  anchor: RAIL_ANCHOR,
});

/** 05 §3.3: 16:9, 400 × 225, 44 apart; posters 206 × 309, 30 apart. */
export const WIDE_RAIL = rail(400, 225, 44);
export const POSTER_RAIL = rail(206, 309, 30);

export interface CardTools<T> {
  readonly app: AppContext;
  readonly images: ImagePipeline;
  /** Read each time a card is drawn, so that the painter stays the same for the life of its row. */
  readonly look: (item: T) => CardLook;
  readonly open: (item: T) => void;
  /** The row has been on the table: its pictures may be asked for. */
  readonly awake: ReadableStore<boolean>;
  /** Something the cards show has changed: programmes, badges, the minute. */
  readonly changed: ReadableStore<unknown>;
}

interface Card<T> extends PaintedTile<T> {
  readonly picture: TilePicture;
  write(item: T): void;
}

export function paintedCards<T>(tools: CardTools<T>): PaintedTiles<T> {
  const { app, awake, look, open } = tools;
  // The looks say their URLs at the size they need already: a row can hold backdrops and posters.
  const images: ImagePipeline = {
    urlFor: (url) => url,
    failed: (url) => tools.images.failed(url),
    load: (img, url, failed) => tools.images.load(img, url, failed),
    hold: () => tools.images.hold(),
  };
  const draw = (what: ComponentChildren, host: HTMLElement): void =>
    render(
      what === null ? null : <AppContextProvider value={app}>{what}</AppContextProvider>,
      host,
    );

  const card = (): Card<T> => {
    let item: T | undefined;
    let now: CardLook | undefined;
    const nodes = made(
      <button type="button" class={tvStyles.poster} data-part="card">
        <span class={tvStyles.ornament} data-part="ornament" />
        <img class={tvStyles.picture} data-part="picture" alt="" decoding="async" />
        <span class={tvStyles.marks} aria-hidden="true" data-part="marks" />
      </button>,
    );
    const control = part(nodes, 'card');
    const ornament = part(nodes, 'ornament');
    const marks = part(nodes, 'marks');
    let missing = false;
    let stood = '';
    let marked = '';
    /** What stands where there is no picture: the ornament with its title, the thread over it. */
    const stand = (): void => {
      const say = missing && now !== undefined && now.plate === undefined ? now : null;
      const key = say === null ? '' : [say.title, say.next === true, say.share].join('\n');
      if (key === stood) return;
      stood = key;
      draw(
        say === null ? null : (
          <Ornament title={say.title} next={say.next}>
            {say.share !== undefined && (
              <Thread at={say.share} size="card" class={styles.standing} />
            )}
          </Ornament>
        ),
        ornament,
      );
    };
    const mark = (): void => {
      const { plate, title = '', chips = [], watched = false, share, ends, named } = now ?? {};
      // On the ornament the thread stands over the title's plate.
      const thread = plate === undefined && missing ? undefined : share;
      const key =
        plate === undefined
          ? [watched ? 'watched' : '', thread ?? '', ...chips].join(' ').trim()
          : ['plate', awake.get(), title, plate.logo, thread, ends].join('\n');
      if (key === marked) return;
      marked = key;
      if (plate !== undefined) {
        draw(
          <>
            {awake.get() && (
              <Plate
                name={title}
                logo={plate.logo}
                class={thread === undefined && named !== true ? styles.plate : styles.footed}
              />
            )}
            {named === true && (
              <span class={styles.foot}>
                <bdi dir="auto" class={UTILITY_CLASSES.truncate}>
                  {title}
                </bdi>
              </span>
            )}
            {thread !== undefined && (
              <span class={styles.foot}>
                <Thread at={thread} size="card" class={styles.footThread} />
                <span class={styles.footEnds}>{ends}</span>
              </span>
            )}
          </>,
          marks,
        );
        return;
      }
      draw(
        key === '' ? null : (
          <>
            {thread !== undefined && <span class={styles.veil} />}
            <span class={tvStyles.corners}>
              <LanguageChips chips={chips} max={CARD_CHIPS} spoken={false} wrap />
              {watched && (
                <span class={tvStyles.tick}>
                  <WatchedBadge />
                </span>
              )}
            </span>
            {thread !== undefined && (
              <span class={tvStyles.thread}>
                <Thread at={thread} size="card" />
              </span>
            )}
          </>
        ),
        marks,
      );
    };
    const picture = new TilePicture(part(nodes, 'picture'), images, 'backdrop', (none) => {
      missing = none;
      stand();
      mark();
    });
    control.addEventListener('click', () => {
      if (item !== undefined) open(item);
    });
    const write = (next: T): void => {
      item = next;
      now = look(next);
      stand();
      mark();
    };
    return {
      nodes,
      control,
      picture,
      write,
      show(next) {
        write(next);
        const { name = '', picture: url, plate } = now ?? {};
        if (control.getAttribute('aria-label') !== name) control.setAttribute('aria-label', name);
        if (!awake.get() || plate !== undefined) picture.clear();
        else picture.show(url);
      },
      clear() {
        item = undefined;
        now = undefined;
        picture.clear();
        missing = false;
        stand();
        mark();
      },
    };
  };

  return paintedTiles<T, Card<T>>(
    {
      tile: card,
      focus() {
        const [under, over] = made(
          <>
            <div>
              <div class={tvStyles.halo} data-look="halo" />
            </div>
            <div class={tvStyles.lit}>
              <div class={tvStyles.whole}>
                <div class={tvStyles.frame} />
                <div class={tvStyles.grown} data-part="grown" />
              </div>
            </div>
          </>,
        );
        if (under === undefined || over === undefined) throw new Error('no frame');
        const twin = card();
        part([over], 'grown').append(...twin.nodes);
        return {
          over,
          under,
          show(item, _index, _second, tile) {
            twin.write(item);
            twin.picture.follow(tile?.picture);
          },
          clear: () => twin.picture.follow(undefined),
        };
      },
      watch(changed) {
        const stops = [awake.subscribe(changed), tools.changed.subscribe(changed)];
        return () => stops.forEach((stop) => stop());
      },
    },
    // Two cards beyond the screen's edges, no more: each is a layer the TV keeps in memory.
    { overscan: 0.25, margin: 0.1 },
  );
}
