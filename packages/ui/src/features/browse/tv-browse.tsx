// Movies and Series on the TV (UI-21; 05 §3.2, §4.7 "The look"): the painter of the wall of posters, and
// what the wall over it says of the one the remote is on. In the chunk that only a TV asks for
// (./index.ts). The screen around it, its rail, its panels and its rules, is ./browse-screen.tsx's.
import type { ItemSummary, LanguageChip } from '@salon/core/domain';
import type { ReadableStore } from '@salon/core/ports';
import { render, type ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { CARD_CHIPS, chipNames, LanguageChips, WatchedBadge } from '../../components/badges.tsx';
import { PosterCardSkeleton } from '../../components/cards.tsx';
import type { ImagePipeline } from '../../components/image-pipeline.ts';
import { Ornament } from '../../components/ornament.tsx';
import { Thread } from '../../components/thread.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { AppContextProvider, useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { made, part, TilePicture, TV_WINDOW } from '../../shell/tv/draw.tsx';
import { TV_PLACES, WallBoard, type WallWords } from '../../shell/tv/stage.tsx';
import tvStyles from '../../shell/tv/tv.module.css';
import type { AppContext } from '../../shell/types.ts';
import { GRID_ANCHOR, type GridLayout, type ListLayout } from '../../virtual/index.ts';
import { paintedTiles, type PaintedTile, type PaintedTiles } from '../../virtual/painted.ts';
import { useCategoryName } from '../live/entries.ts';
import { LANGUAGES } from '../live/lists.ts';
import type { BrowseEntry, BrowseModel } from './browse-view.ts';
import { markerOf, progressFacts, type Marker } from './markers.ts';
import { countOf } from './rules.tsx';

const NO_CHIPS: readonly LanguageChip[] = [];

export { RAIL_STEP_MS, railKey } from '../../shell/tv/rail.ts';
export { TV_PLACES };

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

export interface PosterTools {
  readonly app: AppContext;
  readonly images: ImagePipeline;
  readonly translator: Translator;
}

interface Poster extends PaintedTile<ItemSummary> {
  readonly picture: TilePicture;
  /** Flat: a held key races past it (05 §4.7). */
  readonly flat: () => boolean;
  /** Everything but the picture and the name. */
  write(item: ItemSummary, passing: boolean): void;
}

/** The posters: the picture alone, or the ornament with the title on it; the chips, the thread, the tick. */
export function posters(
  model: BrowseModel,
  { app, images, translator }: PosterTools,
): PaintedTiles<ItemSummary> {
  const { t } = translator;
  const draw = (what: ComponentChildren, host: HTMLElement): void =>
    render(
      what === null ? null : <AppContextProvider value={app}>{what}</AppContextProvider>,
      host,
    );
  const marksOf = (item: ItemSummary): Marker => {
    const badges = model.badges.get();
    const key = badges === null ? null : model.badgeKey(item);
    return markerOf(key === null ? undefined : badges?.get(key));
  };
  /** Title, year, languages, how far (05 §7.3): an attribute, so nothing is laid out or drawn for it. */
  const nameOf = (item: ItemSummary): string => {
    const { watched, progress } = marksOf(item);
    const title = isolate(item.title);
    return [
      item.year === undefined ? title : `${title} ${item.year}`,
      chipNames(model.chips.get().card(item), t),
      watched ? t('components.watched') : progress === undefined ? '' : t('components.inprogress'),
    ]
      .filter((words) => words !== '')
      .join(', ');
  };
  const poster = (): Poster => {
    let item: ItemSummary | undefined;
    let flat = false;
    const nodes = made(
      <button type="button" class={tvStyles.poster} data-part="poster">
        <span class={tvStyles.ornament} data-part="ornament" />
        <img
          class={tvStyles.picture}
          data-part="picture"
          width={206}
          height={309}
          alt=""
          decoding="async"
        />
        <span class={tvStyles.marks} aria-hidden="true" data-part="marks" />
      </button>,
    );
    const control = part(nodes, 'poster');
    const ornament = part(nodes, 'ornament');
    const marks = part(nodes, 'marks');
    let drawn = '';
    let marked = '';
    /** The ornament takes the place of a picture that isn't there. */
    const stand = (missing: boolean): void => {
      const title = missing && item !== undefined && !flat ? item.title : '';
      if (title === drawn) return;
      drawn = title;
      draw(title === '' ? null : <Ornament title={title} />, ornament);
    };
    /** What most posters have none of, so what most are drawn without. */
    const mark = ({ watched, progress }: Marker, chips: readonly LanguageChip[]): void => {
      const now = [watched ? 'watched' : String(progress ?? ''), ...chips].join(' ');
      if (now === marked) return;
      marked = now;
      draw(
        now === '' ? null : (
          <>
            <span class={tvStyles.corners}>
              <LanguageChips chips={chips} max={CARD_CHIPS} spoken={false} wrap />
              {watched && (
                <span class={tvStyles.tick}>
                  <WatchedBadge />
                </span>
              )}
            </span>
            {progress !== undefined && (
              <span class={tvStyles.thread}>
                <Thread at={progress} size="card" />
              </span>
            )}
          </>
        ),
        marks,
      );
    };
    const picture = new TilePicture(part(nodes, 'picture'), images, 'poster', stand);
    control.addEventListener('click', () => {
      if (item !== undefined) model.open(item);
    });
    const write = (next: ItemSummary, passing: boolean): void => {
      item = next;
      flat = passing;
      if (passing) mark({ watched: false }, NO_CHIPS);
      else mark(marksOf(next), model.chips.get().card(next));
    };
    return {
      nodes,
      control,
      picture,
      flat: () => flat,
      write,
      show(next, _index, passing) {
        write(next, passing);
        const name = nameOf(next);
        if (control.getAttribute('aria-label') !== name) control.setAttribute('aria-label', name);
        if (passing) picture.clear();
        else picture.show(next.image);
        if (passing) stand(false);
      },
      clear() {
        item = undefined;
        picture.clear();
        stand(false);
      },
    };
  };
  return paintedTiles<ItemSummary, Poster>(
    {
      tile: poster,
      focus() {
        // The poster again, larger, in its frame: over its neighbours. The halo under them all, larger
        // than a tile, so inside the layer, which the painter makes a tile's size.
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
        const twin = poster();
        part([over], 'grown').append(...twin.nodes);
        return {
          over,
          under,
          show(item, _index, _second, tile) {
            twin.write(item, tile?.flat() ?? false);
            twin.picture.follow(tile?.picture);
          },
          clear: () => twin.picture.follow(undefined),
        };
      },
      watch(changed) {
        const stops = [model.badges.subscribe(changed), model.chips.subscribe(changed)];
        return () => stops.forEach((stop) => stop());
      },
    },
    TV_WINDOW,
  );
}

/** A poster on its way: the picture's shape alone, as the poster is (05 §4.15.1). */
export function WallPlaceholder() {
  return <PosterCardSkeleton words={false} />;
}

/**
 * The wall of Movies and Series (05 §4.7): the focused title, its year and rating, "Watched" or how much
 * of it is left (05 §2.3: in words where there is room), its language chips; with the remote elsewhere, the
 * open category and how many titles it has, or what `loading` says. `whose`: the account, at the line's end.
 * A long title gives way to the rest, in two smaller lines when it must.
 */
export function BrowseWall(props: {
  readonly model: BrowseModel;
  readonly loading: string | null;
  readonly whose: string | null;
}) {
  const { model, loading, whose } = props;
  const app = useApp();
  const { engine, scoped } = useFocusEngine();
  const { t, format } = useTranslator();
  const nameOf = useCategoryName();
  const host = useRef<HTMLDivElement>(null);
  const around = useRef({ loading, whose });
  around.current = { loading, whose };
  const follow = useRef<() => void>();
  const words = useMemo(() => {
    const focused = (): ItemSummary | undefined => {
      const at = engine.focused.get();
      return at?.id === scoped(model.gridId.get()) && at.index !== undefined
        ? model.items.get()[at.index]
        : undefined;
    };
    /** The row to the other list, with the remote on it: OK alone opens it (US-72). */
    const way = (): BrowseEntry | undefined => {
      const at = engine.focused.get();
      const rail = model.rail.get();
      if (at?.id !== scoped('rail') || at.index === undefined || rail.s !== 'ready') {
        return undefined;
      }
      const entry = rail.shown[at.index];
      // The row of the filters is one too: over it stands what they rule.
      return entry?.salon?.isWay === true && entry.salon.sign === undefined ? entry : undefined;
    };
    const what = (): WallWords => {
      const other = way();
      if (other !== undefined) return { title: nameOf(other), facts: t('live.salon.way') };
      const on = focused();
      if (on === undefined) {
        const entry = model.selected.get();
        return {
          title: entry === null ? '' : nameOf(entry),
          facts:
            model.list.get().s === 'ready'
              ? countOf(t, model, model.items.get().length)
              : (around.current.loading ?? ''),
        };
      }
      const facts: string[] = [];
      if (on.year !== undefined) facts.push(String(on.year));
      if (on.rating !== undefined && on.rating > 0) {
        facts.push(t('browse.wall.rating', format.number(Math.round(on.rating * 10) / 10)));
      }
      const key = model.badgeKey(on);
      const { progress } = (key === null ? undefined : model.badges.get()?.get(key)) ?? {};
      if (progress === 'watched') facts.push(t('components.watched'));
      if (progress === 'inProgress') {
        // Its record is read for this one title only: the posters read the index.
        const record = model.progressOf(on);
        const left = record === undefined ? undefined : progressFacts(record).leftMs;
        facts.push(
          left === undefined ? t('components.inprogress') : t('browse.left', format.duration(left)),
        );
      }
      return { title: on.title, facts: facts.join(', '), chips: model.chips.get().all(on) };
    };
    const on = (id: string): number | undefined => {
      const at = engine.focused.get();
      return at?.id === scoped(id) ? at.index : undefined;
    };
    return (): WallWords => {
      const said = what();
      // The other list is none of this rail's.
      const now =
        (way() === undefined
          ? model.origins?.say(said, on(model.gridId.get()), on(LANGUAGES))
          : undefined) ?? said;
      const facts = [now.facts, around.current.whose ?? ''].filter((each) => each !== '');
      return { ...now, facts: facts.join(' · ') };
    };
  }, [model, engine, scoped, t, format, nameOf]);

  useLayoutEffect(() => {
    const board = new WallBoard(app.clock, 1078, true, (chips, into) =>
      render(
        <AppContextProvider value={app}>
          <LanguageChips chips={chips} spoken={false} />
        </AppContextProvider>,
        into,
      ),
    );
    host.current?.append(board.node);
    const say = (): void => board.say(words);
    follow.current = say;
    say();
    const stops = [
      engine.focused,
      model.rail,
      ...(model.across?.salon === undefined ? [] : [model.across.salon.reading]),
      ...(model.origins === undefined ? [] : [model.origins.follow]),
      model.selected,
      model.list,
      model.items,
      model.chips,
      model.badges,
    ].map((store: ReadableStore<unknown>) => store.subscribe(say));
    return () => {
      stops.forEach((stop) => stop());
      board.leave();
      board.node.remove();
    };
  }, [app, engine, model, words]);
  useLayoutEffect(() => follow.current?.(), [loading, whose]);
  return <div ref={host} class={tvStyles.line} />;
}
