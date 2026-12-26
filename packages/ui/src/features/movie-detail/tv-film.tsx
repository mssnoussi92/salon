// The film's page on the TV with its remote (UI-16; US-27, US-28, US-39, US-40, US-45; 05 §3.2, §4.8), a
// chunk of its own (./tv-half.ts). The wall says the film: its title, one line of facts, its chips and its
// badge, the plot's three lines, and its picture in the window. On the table (768) lie how much is left and
// when it ends, one row of keys, and out of sight under them "In the same category", for which the table
// rises (376) and the wall names the film the remote is on.
// - Focus (05 §5.4): the first key; Up the plot's line, OK there "About this film"; Down the category.
// - The details fail: the wall keeps what the list knew, and the error lies under the keys (05 §4.14.1). The
//   film isn't known at all, or the provider has it no more: the plain stage, and the panel alone.
import type { ItemSummary } from '@salon/core/domain';
import { derived, type ZapEntry } from '@salon/core/ports';
import { useMemo } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { PosterCard } from '../../components/cards.tsx';
import { cx } from '../../components/control.ts';
import { EndsAt, minuteOf } from '../../components/ends-at.tsx';
import { ErrorPanel } from '../../components/feedback.tsx';
import type { SideSheetRow } from '../../components/side-sheet.tsx';
import { Thread } from '../../components/thread.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useAccountName } from '../../shell/account-page.tsx';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import type { WallSays } from '../../shell/stage/types.ts';
import { useStage, useWall } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { RAIL_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { takenOff } from '../browse/raw-name.ts';
import type { FilmList } from '../browse/types.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { clockOf } from '../player/time.ts';
import { opensApp } from '../stream-link/kinds.ts';
import { SubtitleNotice } from '../tracks/notice.tsx';
import { openAbout, type AboutFacts } from './about.tsx';
import { leadKind, useExternal } from './external.ts';
import { FavouriteButton } from './favourite-button.tsx';
import { useFocusLine } from './focus-line.ts';
import { creditsOf, metaOf, rawNameOf, tagsOf } from './meta.ts';
import type { DetailState, MovieDetailModel } from './movie-detail-model.ts';
import { badgeProps, type Playable } from './playability.ts';
import type { ResumePoint } from './resume.ts';
import styles from './tv-film.module.css';
import { MoreKey } from './tv-more.tsx';
import {
  genresOf,
  knownFacts,
  lineOf,
  pictureOf,
  shortLength,
  WallChips,
  yieldingLine,
} from './wall-words.tsx';

const detailOf = (state: DetailState) => (state.s === 'ready' ? state.detail : null);

/** What the wall says of this film, and what opens from its plot's line. */
function useFilmWall(props: {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly state: DetailState;
  readonly about: () => void;
}): WallSays {
  const { model, item, state } = props;
  const translator = useTranslator();
  const { t } = translator;
  const account = useAccountName();
  const chips = useStore(model.chips);
  const badge = badgeProps(t, useStore(model.playable));
  if (item === null) return { title: t('movie.loading'), size: 2 };
  const detail = detailOf(state);
  const { durationMs, genre } = metaOf(item, detail);
  const { year, rating } = knownFacts(item, translator);
  // One line has room for two genres, or for one and the account's name, which is never cut: the rating
  // gives way first, then the genre (US-69).
  const kind = genre === undefined ? undefined : isolate(genresOf(genre, account === null ? 2 : 1));
  const facts = yieldingLine(
    [year, durationMs === undefined ? undefined : shortLength(durationMs, translator)],
    kind === undefined && rating === undefined ? undefined : lineOf(kind, rating),
    [account === null ? undefined : isolate(account)],
  );
  return {
    title: isolate(item.title),
    size: 1,
    ...(facts === '' ? {} : { facts }),
    ...(chips.length === 0 && badge === null
      ? {}
      : { chips: <WallChips chips={chips} badge={badge} /> }),
    plot: {
      text: creditsOf(detail).plot ?? t('movie.about'),
      lines: 3,
      onOpen: props.about,
      waiting: state.s === 'loading',
    },
    window: pictureOf(item, detail?.backdrop),
  };
}

/** What the wall says of a film of the row under the keys: its name and what the list knows. */
function neighbourWall(item: ItemSummary, translator: Translator): WallSays {
  const { year, rating } = knownFacts(item, translator);
  const facts = lineOf(year, rating);
  return { title: isolate(item.title), size: 2, ...(facts === '' ? {} : { facts }) };
}

/** "About this film", kept up to date while it is open. */
function useAbout(model: MovieDetailModel): () => void {
  const { overlays } = useApp();
  const account = useAccountName();
  return () => {
    openAbout(
      overlays,
      derived([model.item, model.detail, model.chips], ([item, state, languages]): AboutFacts => {
        const detail = detailOf(state);
        return {
          title: item?.title ?? '',
          ...creditsOf(detail),
          genre: metaOf(null, detail).genre,
          languages,
          tags: tagsOf(item === null ? [] : takenOff(item).tags, detail),
          rawName: rawNameOf(item),
          account,
        };
      }),
    );
  };
}

/**
 * How much is left and when it ends (05 §2.15, §4.8); for a film not begun, when it would end; nothing for
 * an unknown length. At the line's end, that something lies under the keys.
 */
function Line(props: {
  readonly state: DetailState;
  readonly point: ResumePoint | null;
  readonly more: boolean;
}) {
  const { point } = props;
  const { t, format } = useTranslator();
  const { clock } = useApp();
  const now = useStore(minuteOf(clock));
  const { durationMs } = metaOf(null, detailOf(props.state));
  const share = point?.durationSec === undefined ? undefined : point.atSec / point.durationSec;
  return (
    <div class={styles.line}>
      {point === null && durationMs !== undefined && <EndsAt leftMs={durationMs} paused />}
      {share !== undefined && <Thread at={share} size="player" class={styles.thread} />}
      {point?.leftMs !== undefined && (
        <span>
          {t('movie.left.ends', format.duration(point.leftMs), format.time(now + point.leftMs))}
        </span>
      )}
      {props.more && (
        <span class={styles.under} aria-hidden="true">
          {t('movie.category')}
          <Icon name="chevron-down" />
        </span>
      )}
    </div>
  );
}

/** More's rows (05 §4.8): About, another app or the link where the device offers one, Remove. */
function useMoreRows(props: {
  readonly model: MovieDetailModel;
  readonly external: ReturnType<typeof useExternal>;
  readonly playable: Playable | null;
  readonly point: ResumePoint | null;
  readonly about: () => void;
}): readonly SideSheetRow[] {
  const { t } = useTranslator();
  const { model, external, playable, point } = props;
  const lead = leadKind(playable);
  const rows: SideSheetRow[] = [
    { id: 'about', label: t('movie.about'), icon: 'info', onPress: props.about },
  ];
  if (external.openApp !== undefined && !opensApp(lead)) {
    rows.push({ id: 'app', label: t('link.app'), icon: 'external-app', onPress: external.openApp });
  }
  if (external.copyLink !== undefined && lead !== 'copy-link') {
    rows.push({ id: 'link', label: t('link.copy'), icon: 'copy', onPress: external.copyLink });
  }
  if (point !== null) {
    rows.push({
      id: 'remove',
      label: t('movie.continue.remove'),
      icon: 'close',
      onPress: () => void model.removeFromContinue(),
    });
  }
  return rows;
}

/**
 * The keys (05 §4.8's table of situations), the first one focused: Play or Resume, or the other app the route
 * puts first, whose Try here anyway then follows Favourite; From the start once begun; More.
 */
function Keys(props: {
  readonly model: MovieDetailModel;
  readonly item: ItemSummary | null;
  readonly point: ResumePoint | null;
  readonly about: () => void;
}) {
  const { t } = useTranslator();
  const { model, item, point, about } = props;
  const playable = useStore(model.playable);
  const external = useExternal(model, item, playable);
  const rows = useMoreRows({ model, external, playable, point, about });
  const kind = leadKind(playable);
  const app = opensApp(kind);
  const lead = kind === 'copy-link' ? external.copyLink : app ? external.openApp : undefined;
  const tryHere = playable?.tryHere === true;
  const waits = item === null;
  const play = (
    <Button
      id="play"
      label={t(tryHere ? 'movie.try' : point === null ? 'movie.play' : 'movie.resume.short')}
      name={tryHere || point === null ? undefined : t('movie.resume', clockOf(point.atSec))}
      icon="play"
      // Until the film is known (a page opened by its path): the label stays, presses wait.
      loading={waits}
      onPress={() => void model.play()}
    />
  );
  return (
    <FocusZone
      id="actions"
      layout="row"
      order={0}
      defaultChild={lead === undefined ? 'play' : 'external'}
      class={styles.keys}
    >
      {lead === undefined ? (
        play
      ) : (
        <Button
          id="external"
          label={t(app ? 'link.app' : 'link.copy')}
          icon={app ? 'external-app' : 'copy'}
          haspopup="dialog"
          onPress={lead}
        />
      )}
      <FavouriteButton favourite={model.favourite} />
      {lead !== undefined && play}
      {point !== null && (
        <Button
          id="startover"
          label={t('movie.fromstart')}
          icon="refresh"
          loading={waits}
          onPress={() => void model.startOver()}
        />
      )}
      <MoreKey sheet="movie-more" title={item?.title ?? ''} rows={rows} />
    </FocusZone>
  );
}

/** The posters of the row, in TV px (05 §3.3): a grid's, 206 × 309. */
const RING = 24;
const CATEGORY: ListLayout = {
  kind: 'list',
  scroll: 'transform',
  axis: 'inline',
  tileSize: 206,
  tileCross: 309,
  gap: 30,
  padding: { start: RING, end: 96 + RING, cross: RING },
  anchor: RAIL_ANCHOR,
};

const CATEGORY_ID = 'category';
const filmKey = (entry: ZapEntry): string => entry.itemKey;

function filmTile(model: MovieDetailModel) {
  return function FilmTile({ item: entry, control }: TileProps<ZapEntry>) {
    const { title, year, image } = entry.item;
    return (
      <PosterCard
        control={control}
        title={title}
        {...(year === undefined ? {} : { year: String(year) })}
        {...(image === undefined ? {} : { art: image })}
        bare
        onSelect={() => model.openFilm(entry)}
      />
    );
  };
}

/** The other films of the list one came from, entered on the one after this one. */
interface Neighbours {
  readonly films: readonly ZapEntry[];
  readonly next: number;
}

function neighboursOf(list: FilmList | null, id: string): Neighbours {
  if (list === null) return { films: [], next: 0 };
  const at = list.entries.findIndex(({ item }) => item.id === id);
  const films = list.entries.filter((_, index) => index !== at);
  return { films, next: Math.max(0, Math.min(at, films.length - 1)) };
}

function Category(props: {
  readonly model: MovieDetailModel;
  readonly neighbours: Neighbours;
  readonly shown: boolean;
}) {
  const { t } = useTranslator();
  const { scoped } = useFocusEngine();
  const { model, neighbours, shown } = props;
  const Tile = useMemo(() => filmTile(model), [model]);
  const titleId = scoped('category-title');
  return (
    <section class={cx(styles.category, shown && styles.shown)} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {t('movie.category')}
      </h2>
      <div class={styles.rail}>
        <VirtualList<ZapEntry>
          id={CATEGORY_ID}
          order={1}
          items={neighbours.films}
          itemKey={filmKey}
          Tile={Tile}
          label={{ labelledBy: titleId }}
          layout={CATEGORY}
          entryIndex={() => neighbours.next}
        />
      </div>
    </section>
  );
}

function Film({ model }: { readonly model: MovieDetailModel }) {
  const translator = useTranslator();
  const { t } = translator;
  const item = useStore(model.item);
  const state = useStore(model.detail);
  const point = useStore(model.resume);
  const notice = useStore(model.subtitleNotice);
  const list = useStore(model.category);
  const neighbours = useMemo(() => neighboursOf(list, model.id), [list, model.id]);
  const line = useFocusLine(CATEGORY_ID);
  const about = useAbout(model);
  const own = useFilmWall({ model, item, state, about });
  const failed = state.s === 'failed';
  const neighbour = line === null ? undefined : neighbours.films[line]?.item;
  const under = neighbours.films.length > 0 && !failed;
  const up = neighbour !== undefined || failed;
  useStage({ tableTop: up ? 376 : 768, light: 'films' });
  useWall(
    neighbour !== undefined ? neighbourWall(neighbour, translator) : failed ? shortWall(own) : own,
  );
  return (
    <FocusZone id="page" layout="column" defaultChild="actions" class={styles.page}>
      <Line state={state} point={point} more={under && !up} />
      <Keys model={model} item={item} point={point} about={about} />
      {notice && (
        <div class={styles.notice}>
          <SubtitleNotice />
        </div>
      )}
      {under && <Category model={model} neighbours={neighbours} shown={neighbour !== undefined} />}
      {failed && (
        <FocusZone id="extra" layout="column" order={2} class={styles.panel}>
          <AppErrorPanel
            id="panel"
            error={state.error}
            title={t('movie.failed')}
            on={{ retry: () => model.retry(), back: () => model.back() }}
          />
        </FocusZone>
      )}
    </FocusZone>
  );
}

/** Over a list's table there is room for the title and its line alone. */
function shortWall({ title, facts, window }: WallSays): WallSays {
  return {
    title,
    size: 2,
    ...(facts === undefined ? {} : { facts }),
    ...(window === undefined ? {} : { window }),
  };
}

/** Nothing to show (05 §4.14): the page didn't load, or the provider has no such film. */
function Gone(props: {
  readonly model: MovieDetailModel;
  readonly state: Exclude<DetailState, { s: 'loading' }>;
}) {
  const { t } = useTranslator();
  const { model, state } = props;
  useStage({ tableTop: 134, light: 'films' });
  return (
    <FocusZone id="extra" layout="column" class={styles.gone}>
      {state.s === 'failed' ? (
        <AppErrorPanel
          id="panel"
          error={state.error}
          title={t('movie.failed.page')}
          on={{ retry: () => model.retry(), back: () => model.back() }}
        />
      ) : (
        <ErrorPanel
          id="panel"
          icon="info"
          title={t('movie.removed')}
          sentence={t('movie.removed.sentence')}
          actions={[{ id: 'back', label: t('movie.back'), onPress: () => model.back() }]}
        />
      )}
    </FocusZone>
  );
}

/** S12 on the TV. */
export function TvFilm({ model }: { readonly model: MovieDetailModel }) {
  const item = useStore(model.item);
  const state = useStore(model.detail);
  if (item === null && state.s !== 'loading') return <Gone model={model} state={state} />;
  return <Film model={model} />;
}
