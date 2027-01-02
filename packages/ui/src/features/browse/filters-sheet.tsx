// The sheet of the filters (UI-22 b; 05 §4.7.1, §5.4): one for the genre, the rating and "available in", on
// the TV, in the chunk of the rail it filters.
// - Rating and Available in take their next value on the spot with OK (J12), and the sheet stays. A genre
//   closes it: one at a time. The remote arrives on the one in use.
// - "Clear the filters" is there when the sheet opens with one on. It neither comes nor goes under the hand:
//   the row that the remote is on would move with each OK.
// - What it says is the service's rail of now: a language in which nothing is left is offered no more.
import type { OriginFilters, OriginRail, OriginRailVisit } from '@salon/core/app';
import { useRef, useState } from 'preact/hooks';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from '../../components/side-sheet.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { themeName } from '../live/salon-words.ts';
import { isByLanguage, isFiltered, type OriginNames } from './origins-words.ts';
import type { BrowseKind } from './types.ts';

const SHEET = 'filters';
const TITLE = `${SHEET}-title`;

/** None is on. */
export const NO_FILTERS: OriginFilters = { genres: [], ratingMin: null, availableIn: null };

const RATINGS: readonly OriginFilters['ratingMin'][] = [null, 7, 8];

/** The value after this one, the first after the last. */
const after = <T,>(values: readonly T[], now: T): T =>
  values[(values.indexOf(now) + 1) % values.length] as T;

export interface FiltersHost {
  readonly kind: BrowseKind;
  readonly names: OriginNames;
  readonly visit: OriginRailVisit;
  readonly rail: OriginRail;
  /** What the service can filter by, in the order of the list. */
  readonly genres: OriginFilters['genres'];
  readonly apply: (filters: OriginFilters) => void;
}

function FiltersSheet(props: FiltersHost & { readonly close: () => void }) {
  const { kind, names, visit, genres: all, apply, close } = props;
  const { t } = useTranslator();
  const words = names.say();
  const state = useStore(visit.state);
  // The rail can be decided anew behind the sheet, when who takes part changes: it says what it said.
  const last = useRef(props.rail);
  if (state.s === 'ready') last.current = state.rail;
  const { filters, open, availableIn: offered } = last.current;
  const { genres, ratingMin, availableIn } = filters;
  // What is open, not the language: the Top 500 is of them all, and every filter rules it.
  const { place } = open;
  const [canClear] = useState(() => isFiltered(filters, place));

  const choose = (next: OriginFilters): void => {
    apply(next);
    close();
  };
  const values: SideSheetRow[] = [
    {
      id: 'rating',
      label: words.rating,
      value: ratingMin === null ? words.any : words.ratingFrom(ratingMin),
      onPress: () => apply({ ...filters, ratingMin: after(RATINGS, ratingMin) }),
    },
  ];
  if (canClear) {
    values.unshift({ id: 'clear', label: words.clear, onPress: () => choose(NO_FILTERS) });
  }
  if (!isByLanguage(place) && (offered.length > 0 || availableIn !== null)) {
    values.push({
      id: 'available',
      label: words.available,
      value: availableIn === null ? words.any : t(`live.salon.group.${availableIn}`),
      onPress: () => apply({ ...filters, availableIn: after([null, ...offered], availableIn) }),
    });
  }
  const groups: readonly SideSheetGroup[] = [
    { id: 'values', rows: values },
    {
      id: 'genres',
      heading: words.genre,
      rows: [
        {
          id: 'genre-all',
          label: words.allGenres,
          chosen: genres.length === 0,
          onPress: () => choose({ ...filters, genres: [] }),
        },
        ...all.map((genre) => ({
          id: `genre-${genre}`,
          label: themeName(t, kind, genre),
          chosen: genres.includes(genre),
          onPress: () => choose({ ...filters, genres: [genre] }),
        })),
      ],
    },
  ];
  return (
    <SideSheet id={SHEET} titleId={TITLE} title={words.filters} groups={groups} onClose={close} />
  );
}

/** `closed`: it is gone, by any way; the focus goes back to where it was before. */
export function openFilters(
  overlays: Pick<Overlays, 'openDialog'>,
  host: FiltersHost,
  closed: () => void,
): void {
  overlays.openDialog({
    labelledBy: TITLE,
    onClose: closed,
    render: (close) => <FiltersSheet {...host} close={close} />,
  });
}
