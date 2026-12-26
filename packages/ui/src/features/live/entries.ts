// An entry of a rail of categories: its key, where the open one stands, and its name as shown. Apart from
// ./rules.tsx because the TV's Movies and Series read these alone (../browse/browse-screen.tsx).
import type { ReadingState } from '@salon/core/app';
import { useMemo } from 'preact/hooks';
import { useTranslator } from '../../i18n/use-translator.ts';
import { isFavourites } from './lists.ts';
import type { LiveEntry, LiveTv } from './live-view.ts';

export const entryKey = (entry: LiveEntry): string => entry.id;

/** The selected category's position among `shown`, for the rail's entry (05 §5.4). */
export function selectedIn<E extends LiveEntry>(
  model: Pick<LiveTv<E, unknown>, 'selected'>,
  shown: readonly E[],
): number {
  const current = model.selected.get();
  return Math.max(
    0,
    shown.findIndex(({ id }) => id === current?.id),
  );
}

/**
 * A category's name as shown: the provider's, or "Favourites" and Salon's own (US-72) in the interface
 * language. `inRail`: among the others, where a country under its entry is said alone.
 */
export function useCategoryName(inRail = false): (category: LiveEntry) => string {
  const { t } = useTranslator();
  return useMemo(
    () => (category: LiveEntry) =>
      category.salon !== undefined
        ? category.salon.name(t, inRail)
        : isFavourites(category)
          ? t('live.favourites')
          : category.name,
    [t, inRail],
  );
}

/** Whether the number of channels is a total: all the lists of an entry of Salon's are here (US-72). */
export const isWhole = (reading: ReadingState | null | undefined): boolean =>
  reading == null || reading.read === reading.lists;
