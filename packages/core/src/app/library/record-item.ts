// The item of a library record (CORE-11b; US-25 AC3). Apart from what a record keeps (snapshot.ts),
// which the first download needs: only the screens and the lists of several accounts read this one.
import {
  channelTitleOf,
  splitItemKey,
  type ItemSummary,
  type LibrarySnapshot,
} from '../../domain/index.ts';
import { savedNameOf } from './snapshot.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The ItemSummary of a library record, from its saved details: what a row shows and what plays, with
 * no category request (US-25 AC3). Null for a damaged key. It has no EPG channel ID: the snapshot
 * keeps none.
 *
 * A channel saved before its title went without marks (CHORE-NAMES-20) gets it here, not in the
 * library. Its record keeps no raw name, so a heading that the household starred is a channel for CH+
 * and CH−: it was chosen.
 */
export function itemOfRecord({ itemKey, kind, snapshot }: LibrarySnapshot): ItemSummary | null {
  const parts = splitItemKey(itemKey);
  if (parts === null) return null;
  const { year, image, container, num, adult, categoryIds = [] } = snapshot;
  const title = kind === 'live' ? channelTitleOf(snapshot.title) : snapshot.title;
  const item: Mutable<ItemSummary> = {
    kind,
    id: parts.providerId,
    name: kind === 'live' ? title : savedNameOf(snapshot),
    title,
    categoryIds,
  };
  if (year !== undefined) item.year = year;
  if (image !== undefined) item.image = image;
  if (container !== undefined) item.container = container;
  if (num !== undefined) item.num = num;
  if (adult === true) item.adult = true;
  return item;
}
