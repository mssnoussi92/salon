// What the TV's Home and the page of the other devices share of their cards (US-16, US-69): the model
// their tiles act through, what a card says of its account, a favourite film's or series' poster and a
// favourite channel's plate. In the chunk of the model, which both looks come with.
import type { Favourite, ItemKey, Progress } from '@salon/core/domain';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import { ChannelTile, PosterCard, type CardAccountProps } from '../../components/cards.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStore } from '../../shell/use-store.ts';
import type { TileProps } from '../../virtual/types.ts';
import { markerOf } from '../browse/markers.ts';
import type { HomeModel } from './home-model.ts';
import {
  accountOf,
  cardKey,
  chipsOf,
  isGrouped,
  summaryOf,
  titleOf,
  type HomeItem,
} from './rows.ts';
import type { HomeChannel, HomeRecord } from './types.ts';

const NONE: ReadonlySet<ItemKey> = new Set();

export const ModelContext = createContext<HomeModel | null>(null);

/** The tiles read the model's actions here, so each keeps its identity across renders (UI-04 §9). */
export function useHomeModel(): HomeModel {
  const model = useContext(ModelContext);
  if (model === null) throw new Error('home: a tile is used outside Home');
  return model;
}

/** The row's cards that name their account (`twinsOf`). */
export const TwinsContext = createContext<ReadonlySet<ItemKey>>(NONE);

/** The row's cards without a picture that take the ornament after their own (ornaments.ts). */
export const NextContext = createContext<ReadonlySet<ItemKey>>(NONE);

/** What a card says of its account: nothing with one account's Home (US-69 AC8). */
export function useCardAccount(item: HomeItem): CardAccountProps {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const twins = useContext(TwinsContext);
  const id = accountOf(item);
  const name = id === undefined ? undefined : nickname(id);
  if (name === undefined) return {};
  const from = t('home.card.from', name);
  return twins.has(cardKey(item)) ? { from, account: name } : { from };
}

/** A record's poster, when its snapshot has one (the ornament otherwise). */
export function artOf(record: Favourite | Progress): { readonly art?: string } {
  return record.snapshot.image === undefined ? {} : { art: record.snapshot.image };
}

/**
 * A favourite film or series: the poster, the title and the year (05 §4.7), and a film's watched
 * tick or progress bar from the library's badge index (US-31).
 */
export function PosterTile({ item, control }: TileProps<HomeRecord<Favourite>>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  const badges = useStore(model.badges);
  const next = useContext(NextContext).has(item.itemKey);
  const year = summaryOf(item)?.year;
  return (
    <PosterCard
      control={control}
      title={titleOf(item)}
      {...artOf(item)}
      chips={chipsOf(item)}
      {...(year === undefined ? {} : { year: String(year) })}
      {...markerOf(badges?.get(item.itemKey))}
      {...account}
      next={next}
      onSelect={() => model.open(item)}
    />
  );
}

/** A favourite channel: its plate and its name (05 §3.3), its first source's (§4.5). */
export function ChannelCard({ item, control }: TileProps<HomeChannel>) {
  const model = useHomeModel();
  const account = useCardAccount(item);
  const { title, image } = isGrouped(item) ? item.sources[0].item : item.snapshot;
  return (
    <ChannelTile
      control={control}
      name={title}
      {...(image === undefined ? {} : { logo: image })}
      {...account}
      onSelect={() => model.open(item)}
    />
  );
}
