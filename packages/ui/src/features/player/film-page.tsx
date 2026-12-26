// The upright Fold's second page while a film or an episode plays (J17; UI-18; 05 §4.11.4): the films "In
// the same category" (the list it was opened from), or the season's episodes. A tap plays one, as Next film
// and Next episode do; the picture and the first page stay where they are. A film without a list has its own
// words there. The list is the one the player holds already: nothing is asked for.
import type { Episode } from '@salon/core/domain';
import { writable, type ZapEntry } from '@salon/core/ports';
import { useMemo } from 'preact/hooks';
import { Artwork } from '../../components/artwork.tsx';
import { PosterCard } from '../../components/cards.tsx';
import { CategoryRow } from '../../components/rows.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import {
  CATEGORY_LIST,
  POSTER_GRID,
  VirtualGrid,
  VirtualList,
  type GridLayout,
  type TileProps,
} from '../../virtual/index.ts';
import type { FilmList } from '../browse/types.ts';
import { codeOf } from '../series-detail/episodes.ts';
import styles from './film-page.module.css';
import type { PlayerModel } from './player-model.ts';

/** No list to step through. */
const NO_LIST = writable<FilmList | null>(null);
const HEADING = 'player-page-title';
const GRID: GridLayout = { ...POSTER_GRID.touch, columns: { count: 3 } };

const filmKeyOf = (entry: ZapEntry): string => entry.itemKey;
const episodeKeyOf = (episode: Episode): string => episode.id;

function filmTile(model: PlayerModel) {
  return function FilmTile({ item: entry, index, control }: TileProps<ZapEntry>) {
    const { title, year, image } = entry.item;
    return (
      <PosterCard
        control={control}
        title={title}
        {...(year === undefined ? {} : { year: String(year) })}
        {...(image === undefined ? {} : { art: image })}
        onSelect={() => model.playFilm(index)}
      />
    );
  };
}

function episodeTile(model: PlayerModel) {
  return function EpisodeTile({ item: episode, control }: TileProps<Episode>) {
    const now = useStore(model.onScreen);
    const season = useStore(model.season);
    const code = codeOf(episode);
    const name = season?.contextOf(episode).item.name ?? code;
    return (
      <CategoryRow
        control={control}
        name={name === code ? code : `${String(episode.number)}. ${name}`}
        selected={episode.id === now.item.id}
        onSelect={() => model.playEpisode(episode)}
      />
    );
  };
}

function Films({ model }: { readonly model: PlayerModel }) {
  const { t } = useTranslator();
  const list = useStore(model.films?.list ?? NO_LIST);
  const Tile = useMemo(() => filmTile(model), [model]);
  if (list === null) return <OwnWords model={model} />;
  return (
    <>
      <h2 id={HEADING} class={styles.heading}>
        {t('player.table.category')}
      </h2>
      <div class={styles.list}>
        <VirtualGrid
          id="page-films"
          items={list.entries}
          itemKey={filmKeyOf}
          Tile={Tile}
          layout={GRID}
          label={{ labelledBy: HEADING }}
          entryIndex={() => list.index}
          class={styles.fill ?? ''}
        />
      </div>
    </>
  );
}

function Episodes({ model }: { readonly model: PlayerModel }) {
  const { t, format } = useTranslator();
  const season = useStore(model.season);
  const now = useStore(model.onScreen);
  const Tile = useMemo(() => episodeTile(model), [model]);
  if (season === null) return null;
  return (
    <>
      <h2 id={HEADING} class={styles.heading}>
        {season.number === 0
          ? t('player.table.specials')
          : t('player.table.season', format.number(season.number))}
      </h2>
      <div class={styles.list}>
        <VirtualList
          id="page-episodes"
          items={season.episodes}
          itemKey={episodeKeyOf}
          Tile={Tile}
          layout={CATEGORY_LIST.touch}
          label={{ labelledBy: HEADING }}
          entryIndex={() =>
            Math.max(
              0,
              season.episodes.findIndex((episode) => episode.id === now.item.id),
            )
          }
          class={styles.fill ?? ''}
        />
      </div>
    </>
  );
}

/** A film that no list came with: its poster, its title and its year. */
function OwnWords({ model }: { readonly model: PlayerModel }) {
  const { title, year, image } = useStore(model.onScreen).item;
  return (
    <div class={styles.own}>
      <Artwork
        name={title}
        src={image}
        shape="poster"
        use="detail-poster"
        width={240}
        height={360}
        class={styles.poster}
      />
      <ProviderText as="p" text={title} class={styles.heading} />
      {year !== undefined && <p class={styles.soft}>{year}</p>}
    </div>
  );
}

export const FilmPage = ({ model }: { readonly model: PlayerModel }) => (
  <section class={styles.page}>
    {model.episode ? <Episodes model={model} /> : <Films model={model} />}
  </section>
);
