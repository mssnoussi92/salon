// The film's page on the phone, the Fold and the laptop (UI-16 b; US-27, US-28, US-39, US-40, US-45; 05
// §4.8), a chunk of its own (./views.ts). The TV's is ./tv-film.tsx, and both are made of ./film-parts.tsx.
// - The phone: the window, the title under it, the facts, the chips, the plot's three lines; in the slot the
//   main key with the hour it ends and its thread, and the small keys under it. ⋯ at the top is More.
// - The Fold opened: the window and the title on page one, the rest and the small keys on page two. A phone
//   held sideways has no window and, as the Fold, its small keys on the page.
// - The laptop: the wall says the film and has the keys; "In the same category" lies on the table.
import type { ItemSummary } from '@salon/core/domain';
import type { ZapEntry } from '@salon/core/ports';
import { useMemo, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { PosterCard } from '../../components/cards.tsx';
import { cx } from '../../components/control.ts';
import { minuteOf } from '../../components/ends-at.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { ENTER_ATTRIBUTE } from '../../shell/focus-keeper.ts';
import { pageReveal } from '../../shell/page-reveal.ts';
import type { SlotKey, WallSays } from '../../shell/stage/types.ts';
import { useTableSlot, useTitleLine, useWall } from '../../shell/stage/use-stage.ts';
import { useMediaQuery, type TouchLayout } from '../../shell/touch-layout.ts';
import { Window } from '../../shell/touch/window.tsx';
import { useStore } from '../../shell/use-store.ts';
import { RAIL_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { AppErrorPanel } from '../errors/index.ts';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { useExternal } from './external.ts';
import { FavouriteButton } from './favourite-button.tsx';
import {
  detailOf,
  filmKey,
  Gone,
  LeadKey,
  neighboursOf,
  useAbout,
  useFilmWall,
  useLeads,
  useMoreRows,
  usePlayWords,
  type Lead,
  type Neighbours,
} from './film-parts.tsx';
import { creditsOf, metaOf } from './meta.ts';
import { MoreKey, useMore, useSeveral } from './more-sheet.tsx';
import type { DetailState, MovieDetailModel } from './movie-detail-model.ts';
import styles from './page-film.module.css';
import {
  Facts,
  Halves,
  PageTitle,
  Plot,
  SlotSmall,
  usePageLayout,
  usePageLine,
} from './page-parts.tsx';
import parts from './page-parts.module.css';
import { badgeProps, type Playable } from './playability.ts';
import type { ResumePoint } from './resume.ts';
import { pictureOf } from './wall-words.tsx';

interface FilmProps {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
}

/** What the film's keys and its More are made of, whatever draws them. */
function useFilm({ model, item }: FilmProps) {
  const point = useStore(model.resume);
  const playable = useStore(model.playable);
  const external = useExternal(model, item, playable);
  const about = useAbout(model);
  const rows = useMoreRows({ model, external, playable, point, about });
  return { point, playable, about, rows, leads: useLeads(model, playable, external) };
}

/** The hour it ends, from the clock and what is left of it (05 §2.15); none for an unknown length. */
function useEnd(state: DetailState, point: ResumePoint | null): number | undefined {
  const now = useStore(minuteOf(useApp().clock));
  const left = point === null ? metaOf(null, detailOf(state)).durationMs : point.leftMs;
  return left === undefined ? undefined : now + left;
}

/** How far it has been watched, 0 to 1. */
const shareOf = (point: ResumePoint | null): number | undefined =>
  point?.durationSec === undefined ? undefined : point.atSec / point.durationSec;

/** The details didn't load: the rest of the page stays (05 §4.14.1). */
function Failed({ model, state }: Pick<FilmProps, 'model' | 'state'>) {
  const { t } = useTranslator();
  if (state.s !== 'failed') return null;
  return (
    <FocusZone id="extra" layout="column" order={3} class={parts.panel}>
      <AppErrorPanel
        id="panel"
        error={state.error}
        title={t('movie.failed')}
        on={{ retry: () => model.retry(), back: () => model.back() }}
      />
    </FocusZone>
  );
}

function Notice({ model }: { readonly model: MovieDetailModel }) {
  if (!useStore(model.subtitleNotice)) return null;
  return (
    <div class={parts.notice}>
      <SubtitleNotice />
    </div>
  );
}

// ---- Touch ----

/** The keys after the main one, in 05 §4.8's order: From the start, Favourite, and Try here anyway. */
function useSmallKeys(props: {
  readonly model: MovieDetailModel;
  readonly playable: Playable | null;
  readonly point: ResumePoint | null;
  /** What stands before Play: the first is the main key, Play and the others are small ones. */
  readonly leads: readonly Lead[];
  /** Opens Sources, where they are a key. */
  readonly onSources?: () => void;
}) {
  const { t } = useTranslator();
  const { model, point } = props;
  const { favourite } = model;
  const on = useStore(favourite.on);
  const play = usePlayWords(props.playable, point);
  const keys = [];
  if (point !== null) {
    keys.push({
      id: 'startover',
      icon: 'refresh' as const,
      label: t('movie.fromstart'),
      onPress: () => void model.startOver(),
    });
  }
  if (favourite.available) {
    keys.push({
      id: 'favourite',
      icon: on ? ('star-filled' as const) : ('star' as const),
      label: t('movie.favourite'),
      pressed: on,
      onPress: () => void favourite.toggle(),
    });
  }
  if (props.onSources !== undefined) {
    keys.push({
      id: 'sources',
      icon: 'server' as const,
      label: t('player.options.sources'),
      onPress: props.onSources,
    });
  }
  for (const { id, icon, label, press } of props.leads.slice(1)) {
    keys.push({ id, icon, label: t(label), onPress: press });
  }
  if (props.leads.length > 0) {
    keys.push({
      id: 'play',
      icon: 'play' as const,
      label: play.label,
      onPress: () => void model.play(),
    });
  }
  return keys;
}

/** The small keys as the page's own, or the one that stands beside the main key. */
function PageKeys({
  model,
  keys,
}: {
  model: MovieDetailModel;
  keys: ReturnType<typeof useSmallKeys>;
}) {
  return (
    <>
      {keys.map(({ id, icon, label, onPress }) =>
        id === 'favourite' ? (
          <FavouriteButton key={id} favourite={model.favourite} />
        ) : (
          <Button key={id} id={id} icon={icon} label={label} onPress={onPress} />
        ),
      )}
    </>
  );
}

function TouchFilm(props: FilmProps & { readonly touch: TouchLayout; readonly pages: boolean }) {
  const { t, format } = useTranslator();
  const { model, item, state, touch, pages } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const { point, playable, about, rows, leads } = useFilm(props);
  const [lead] = leads;
  const chips = useStore(model.chips);
  const end = useEnd(state, point);
  // The phone has Sources as a key of the table, the Fold in ⋯ More (05 §4.8).
  const keyed = !pages;
  const { sources } = model;
  const name = item?.title ?? '';
  const { onOpen } = useMore({
    sheet: 'movie-more',
    title: name,
    rows,
    sources: keyed ? null : sources,
  });
  const copies = useMore({ sheet: 'movie-sources', title: name, rows: [], sources });
  const several = useSeveral(sources);
  const keys = useSmallKeys({
    model,
    playable,
    point,
    leads,
    ...(keyed && several ? { onSources: copies.onOpen } : {}),
  });
  const words = usePlayWords(playable, point);
  const share = shareOf(point);
  const main: SlotKey =
    lead === undefined
      ? {
          id: 'play',
          icon: 'play',
          ...words,
          ...(end === undefined ? {} : { note: t('home.ends', format.time(end)) }),
          ...(share === undefined ? {} : { progress: share }),
          // Until the film is known (a page opened by its path): the label stays, presses wait.
          onPress: () => {
            if (item !== null) void model.play();
          },
        }
      : { id: lead.id, icon: lead.icon, label: t(lead.label), onPress: lead.press };
  const onPage = pages || touch === 'landscape';
  const alone = keys.length === 1;
  usePageLine({ title: item?.title, touch, heading, onMore: onOpen });
  useTableSlot({
    main,
    ...(!onPage && alone ? { others: <PageKeys model={model} keys={keys} /> } : {}),
    ...(!onPage && !alone && keys.length > 0
      ? { under: keys.map((key, order) => <SlotSmall key={key.id} order={order} {...key} />) }
      : {}),
  });
  const detail = detailOf(state);
  return (
    <FocusZone id="page" layout="column" class={cx(parts.page, touch === 'phone' && parts.rises)}>
      <Halves
        pages={pages}
        first={
          <>
            {item !== null && <Window picture={pictureOf(item, detail?.backdrop)} size="film" />}
            {item === null && <Window picture={{ kind: 'ornament', seed: '' }} size="film" />}
            <PageTitle text={item?.title} heading={heading} />
          </>
        }
        second={
          <>
            <Facts meta={metaOf(item, detail)} chips={chips} badge={badgeProps(t, playable)} />
            {state.s !== 'failed' && (
              <Plot
                text={creditsOf(detail).plot ?? t('movie.about')}
                lines={3}
                waits={state.s === 'loading'}
                onOpen={about}
              />
            )}
            {state.s === 'loading' && <LoadingLine text={t('movie.loading')} />}
            <Notice model={model} />
            <Failed model={model} state={state} />
            {onPage && keys.length > 0 && (
              <FocusZone id="actions" layout="row" order={1} class={parts.keys}>
                <PageKeys model={model} keys={keys} />
              </FocusZone>
            )}
          </>
        }
      />
    </FocusZone>
  );
}

// ---- The laptop ----

/** The posters of the row (05 §3.3): 160 wide, the title and its year under them. */
const CATEGORY: ListLayout = {
  kind: 'list',
  scroll: 'native',
  axis: 'inline',
  tileSize: 160,
  tileCross: 268,
  gap: 16,
  padding: { start: 12, end: 48, cross: 12 },
  anchor: RAIL_ANCHOR,
};

function filmTile(model: MovieDetailModel) {
  return function FilmTile({ item: entry, control }: TileProps<ZapEntry>) {
    const { title, year, image } = entry.item;
    return (
      <PosterCard
        control={control}
        title={title}
        {...(year === undefined ? {} : { year: String(year) })}
        {...(image === undefined ? {} : { art: image })}
        onSelect={() => model.openFilm(entry)}
      />
    );
  };
}

function Category(props: { readonly model: MovieDetailModel; readonly neighbours: Neighbours }) {
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const { model, neighbours } = props;
  const Tile = useMemo(() => filmTile(model), [model]);
  const titleId = scoped('category-title');
  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {t('movie.category')}
      </h2>
      <div class={styles.rail}>
        <VirtualList<ZapEntry>
          id="category"
          order={1}
          items={neighbours.films}
          itemKey={filmKey}
          Tile={Tile}
          label={{ labelledBy: titleId }}
          layout={CATEGORY}
          class={styles.viewport ?? ''}
          entryIndex={() => neighbours.next}
        />
      </div>
    </section>
  );
}

/** Under this the row with "From the start" in words, begun and in French, is wider than its place. */
const NARROW_WALL_QUERY = '(max-width: 1365.98px)';

/** The wall's keys, the first one focused (05 §4.8's table of situations), then ‹ Back for the mouse. */
function WallKeys(props: FilmProps & ReturnType<typeof useFilm>) {
  const { t } = useTranslator();
  const { model, item, point, playable, leads, rows } = props;
  const [lead, ...others] = leads;
  const waits = item === null;
  const narrow = useMediaQuery(NARROW_WALL_QUERY, false);
  const play = (
    <Button
      id="play"
      {...usePlayWords(playable, point)}
      icon="play"
      variant={lead === undefined ? 'primary' : 'secondary'}
      loading={waits}
      onPress={() => void model.play()}
    />
  );
  return (
    <>
      {lead === undefined ? play : <LeadKey lead={lead} variant="primary" />}
      <FavouriteButton favourite={model.favourite} />
      {others.map((other) => (
        <LeadKey key={other.id} lead={other} />
      ))}
      {lead !== undefined && play}
      {point !== null && (
        <Button
          id="startover"
          label={t('movie.fromstart')}
          icon="refresh"
          iconOnly={narrow}
          loading={waits}
          onPress={() => void model.startOver()}
        />
      )}
      <MoreKey sheet="movie-more" title={item?.title ?? ''} rows={rows} sources={model.sources} />
      <Button
        id="back"
        label={t('movie.back')}
        icon="back"
        iconOnly
        variant="ghost"
        onPress={() => model.back()}
      />
    </>
  );
}

function LaptopFilm(props: FilmProps) {
  const { t, format } = useTranslator();
  const { model, item, state } = props;
  const film = useFilm(props);
  const { point } = film;
  const end = useEnd(state, point);
  const share = shareOf(point);
  const list = useStore(model.category);
  const neighbours = useMemo(() => neighboursOf(list, model.id), [list, model.id]);
  const wall = useFilmWall({
    model,
    item,
    state,
    about: film.about,
    // Once it has been begun, the thread's words say it.
    ends: end === undefined || share !== undefined ? undefined : t('home.ends', format.time(end)),
  });
  const says: WallSays = {
    ...wall,
    ...(share === undefined
      ? {}
      : {
          progress: {
            at: share,
            ...(point?.leftMs === undefined || end === undefined
              ? {}
              : { words: t('movie.left.ends', format.duration(point.leftMs), format.time(end)) }),
          },
        }),
    keys: <WallKeys {...props} {...film} />,
  };
  useWall(says);
  return (
    <div {...{ [ENTER_ATTRIBUTE]: 'wall/keys' }}>
      <FocusZone id="page" layout="column" reveal={pageReveal} class={cx(parts.page, styles.table)}>
        <Notice model={model} />
        <Failed model={model} state={state} />
        {neighbours.films.length > 0 && <Category model={model} neighbours={neighbours} />}
      </FocusZone>
    </div>
  );
}

/** Nothing to show: ‹ Back and an empty title over the panel. */
function GonePage(props: {
  readonly model: MovieDetailModel;
  readonly state: Exclude<DetailState, { s: 'loading' }>;
}) {
  useTitleLine({ title: '' });
  return <Gone {...props} class={cx(parts.page, parts.panel)} />;
}

/** S12 on the phone, the Fold and the laptop. */
export function PageFilm({ model }: { readonly model: MovieDetailModel }) {
  const item = useStore(model.item);
  const state = useStore(model.detail);
  const { touch, pages } = usePageLayout();
  if (item === null && state.s !== 'loading') return <GonePage model={model} state={state} />;
  const film = { model, item, state };
  return touch === null ? (
    <LaptopFilm {...film} />
  ) : (
    <TouchFilm {...film} touch={touch} pages={pages} />
  );
}
