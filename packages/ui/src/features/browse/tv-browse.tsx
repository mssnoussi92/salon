// Movies and Series on the TV (UI-21; 05 §3.2, §4.7 "The look"): the painter of the wall of posters, and
// what the wall over it says of the one the remote is on. In the chunk that only a TV asks for
// (./index.ts). The screen around it, its rail, its panels and its rules, is ./browse-screen.tsx's.
import type { ItemSummary, LanguageChip } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import { render, type ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { LanguageChipNames, LanguageChips, WatchedBadge } from '../../components/badges.tsx';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import { Ornament } from '../../components/ornament.tsx';
import { Thread } from '../../components/thread.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { AppContextProvider, useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { made, part, TilePicture, write } from '../../shell/tv/draw.tsx';
import { TvStage, tvStyles, WallBoard, type WallWords } from '../../shell/tv/stage.tsx';
import type { AppContext } from '../../shell/types.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { GRID_ANCHOR, type GridLayout, type ListLayout } from '../../virtual/index.ts';
import { paintedTiles, type PaintedTiles } from '../../virtual/painted.ts';
import { isFavourites } from '../live/lists.ts';
import type { BrowseModel } from './browse-view.ts';
import { markerOf } from './markers.ts';
import styles from './tv-browse.module.css';

export { tvStyles };

/** 05 §3.2: 6 × 206, 30 apart; no words under them, 32 from row to row. */
export const TV_WALL: GridLayout = {
  kind: 'grid',
  scroll: 'transform',
  columns: { count: 6, tileInline: 206 },
  tileBlock: { perInline: 1.5, plus: 0 },
  gapInline: 30,
  gapBlock: 32,
  padding: { start: 16, end: 54, cross: 16 },
  anchor: GRID_ANCHOR,
};

/** 05 §3.2: a category every 78, the first one level with the first row of posters. */
export const TV_CATEGORIES: ListLayout = {
  kind: 'list',
  scroll: 'transform',
  axis: 'block',
  tileSize: 70,
  gap: 8,
  padding: { start: 16, end: 54, cross: 16 },
  anchor: { linesBefore: 2, peek: 0, stillLines: 0 },
};

/** 05 §2.8 sign 2: how much the focused poster grows (`--focus-scale`). */
const GROWS = 1.08;

export interface PosterTools {
  readonly app: AppContext;
  readonly images: ImagePipeline;
  readonly inProgress: string;
}

/** The posters: the picture alone, or the ornament with the title on it; the thread, the tick. */
export function posters(
  model: BrowseModel,
  { app, images, inProgress }: PosterTools,
): PaintedTiles<ItemSummary> {
  const draw = (what: ComponentChildren, host: HTMLElement): void =>
    render(
      what === null ? null : <AppContextProvider value={app}>{what}</AppContextProvider>,
      host,
    );
  return paintedTiles<ItemSummary>({
    scale: GROWS,
    tile() {
      let item: ItemSummary | undefined;
      let flat = false;
      const nodes = made(
        <button type="button" class={styles.poster} data-part="poster">
          <span class={styles.ornament} data-part="ornament" />
          <img
            class={styles.picture}
            data-part="picture"
            width={206}
            height={309}
            alt=""
            decoding="async"
          />
          <span class={UTILITY_CLASSES.visuallyHidden}>
            <bdi dir="auto" data-part="name" />
            <span data-part="year" />
            <span data-part="spoken" />
          </span>
          <span class={styles.marks} data-part="marks" />
        </button>,
      );
      const control = part(nodes, 'poster');
      const ornament = part(nodes, 'ornament');
      const name = part(nodes, 'name');
      const year = part(nodes, 'year');
      const spoken = part(nodes, 'spoken');
      const marks = part(nodes, 'marks');
      let drawn = '';
      let marked = '';
      let languages = '';
      /** The languages are on the wall; screen readers hear them after the title (05 §4.18). */
      const speak = (chips: readonly LanguageChip[]): void => {
        const now = chips.join(' ');
        if (now === languages) return;
        languages = now;
        draw(now === '' ? null : <LanguageChipNames chips={chips} />, spoken);
      };
      /** The ornament takes the place of a picture that isn't there. */
      const stand = (missing: boolean): void => {
        const title = missing && item !== undefined && !flat ? item.title : '';
        if (title === drawn) return;
        drawn = title;
        draw(title === '' ? null : <Ornament title={title} />, ornament);
      };
      const picture = new TilePicture(part(nodes, 'picture'), images, 'poster', stand);
      const mark = (of: ItemSummary | undefined): void => {
        const badges = model.badges.get();
        const key = badges === null || of === undefined ? null : model.badgeKey(of);
        const { watched, progress } = markerOf(key === null ? undefined : badges?.get(key));
        const now = watched ? 'watched' : progress === undefined ? '' : String(progress);
        if (now === marked) return;
        marked = now;
        draw(
          now === '' ? null : watched ? (
            <span class={styles.tick}>
              <WatchedBadge />
            </span>
          ) : (
            <span class={styles.thread}>
              <span class={UTILITY_CLASSES.visuallyHidden}>{inProgress}</span>
              <Thread at={progress ?? 0} size="card" />
            </span>
          ),
          marks,
        );
      };
      control.addEventListener('click', () => {
        if (item !== undefined) model.open(item);
      });
      return {
        nodes,
        control,
        show(next, _index, passing) {
          item = next;
          flat = passing;
          write(name, next.title);
          write(year, next.year === undefined ? '' : ` ${next.year}`);
          if (passing) {
            picture.clear();
            stand(false);
          } else picture.show(next.image);
          mark(passing ? undefined : next);
          speak(passing ? [] : model.chips.get().card(next));
        },
        clear() {
          item = undefined;
          picture.clear();
          stand(false);
        },
      };
    },
    focus() {
      const [under, over] = made(
        <>
          <div class={styles.halo} data-look="halo" />
          <div class={styles.frame} />
        </>,
      );
      return {
        ...(under === undefined ? {} : { under }),
        ...(over === undefined ? {} : { over }),
      };
    },
    watch(changed) {
      const stops = [model.badges.subscribe(changed), model.chips.subscribe(changed)];
      return () => stops.forEach((stop) => stop());
    },
  });
}

/** Behind the page: the wall, the lamp over its end, the table. */
export function BrowseStage({ model }: { readonly model: BrowseModel }) {
  return <TvStage light={model.section.kind === 'series' ? 'series' : 'films'} tableTop={270} />;
}

const COUNT = { movie: 'browse.movie.count', series: 'browse.series.count' } as const;

/**
 * The wall of Movies and Series (05 §4.7): the focused title, its year and rating, its language chips;
 * with the remote on the categories, the open one and how many titles it has.
 */
export function BrowseWall({ model }: { readonly model: BrowseModel }) {
  const app = useApp();
  const { engine, scoped } = useFocusEngine();
  const { t, format } = useTranslator();
  const host = useRef<HTMLDivElement>(null);
  const words = useMemo(() => {
    const focused = (): ItemSummary | undefined => {
      const at = engine.focused.get();
      return at?.id === scoped(model.gridId.get()) && at.index !== undefined
        ? model.items.get()[at.index]
        : undefined;
    };
    return (): WallWords => {
      const on = focused();
      if (on === undefined) {
        const entry = model.selected.get();
        return {
          title: entry === null ? '' : isFavourites(entry) ? t('browse.favourites') : entry.name,
          facts:
            model.list.get().s === 'ready'
              ? t(COUNT[model.section.kind], model.items.get().length)
              : '',
        };
      }
      const facts: string[] = [];
      if (on.year !== undefined) facts.push(String(on.year));
      if (on.rating !== undefined && on.rating > 0) {
        facts.push(t('browse.wall.rating', format.number(Math.round(on.rating * 10) / 10)));
      }
      return { title: on.title, facts: facts.join(', '), chips: model.chips.get().all(on) };
    };
  }, [model, engine, scoped, t, format]);

  useLayoutEffect(() => {
    const board = new WallBoard(app.clock, 760, true, (chips, into) =>
      render(
        <AppContextProvider value={app}>
          <LanguageChips chips={chips} spoken={false} />
        </AppContextProvider>,
        into,
      ),
    );
    host.current?.append(board.node);
    const follow = (): void => board.say(words);
    follow();
    const stops = [engine.focused, model.selected, model.list, model.items, model.chips].map(
      (store: ReadableStore<unknown>) => store.subscribe(follow),
    );
    return () => {
      stops.forEach((stop) => stop());
      board.leave();
      board.node.remove();
    };
  }, [app, engine, model, words]);
  return <div ref={host} />;
}
