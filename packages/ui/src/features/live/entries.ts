// An entry of a rail of categories: its key, where the open one stands, and its name as shown. Apart from
// ./rules.tsx because the TV's Movies and Series read these alone (../browse/browse-screen.tsx).
import type { ReadingState } from '@salon/core/app';
import { writable, type ReadableStore } from '@salon/core/ports';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import type { Translator } from '../../i18n/types.ts';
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

/** What a row of the rail says. */
export interface RowWords {
  readonly name: string;
  /** The language, over the first row of it; '': a line alone, where the languages end. */
  readonly head?: string;
  /** How many channels, when it is known. */
  readonly count?: string;
  /** Said whole by a screen reader: the language with each of Salon's own, and what the number counts. */
  readonly label?: string;
}

type CountOf = (entry: LiveEntry) => number | undefined;
const NO_COUNT: ReadableStore<CountOf> = writable(() => undefined);

/** `entry`'s number alone: the row isn't drawn again for another's. */
function useCountOf(entry: LiveEntry, store = NO_COUNT): number | undefined {
  const count = store.get()(entry);
  const [, redraw] = useState(count);
  useLayoutEffect(() => {
    const follow = (): void => redraw(store.get()(entry));
    follow();
    return store.subscribe(follow);
  }, [entry, store]);
  return count;
}

const headOf = (
  head: NonNullable<NonNullable<LiveEntry['salon']>['head']> | null,
  t: Translator['t'],
): string =>
  head === null ? '' : typeof head === 'function' ? head(t) : t(`live.salon.group.${head}`);

/** `isAlone`: among a filter's matches, where no language stands over the row. */
export function useRowWords(
  entry: LiveEntry,
  countOf?: ReadableStore<CountOf>,
  isAlone = false,
): RowWords {
  const { t, format } = useTranslator();
  const nameOf = useCategoryName(true);
  const wholeOf = useCategoryName();
  const count = useCountOf(entry, countOf);
  const { salon } = entry;
  const whole = salon === undefined && count === undefined ? undefined : wholeOf(entry);
  return {
    name: isAlone ? nameOf(entry) : (salon?.short?.(t) ?? nameOf(entry)),
    ...(isAlone || salon?.head === undefined ? {} : { head: headOf(salon.head, t) }),
    ...(count === undefined ? {} : { count: format.number(count) }),
    ...(whole === undefined
      ? {}
      : { label: count === undefined ? whole : `${whole} · ${t('live.count', count)}` }),
  };
}

/** Whether the number of channels is a total: all the lists of an entry of Salon's are here (US-72). */
export const isWhole = (reading: ReadingState | null | undefined): boolean =>
  reading == null || reading.read === reading.lists;
