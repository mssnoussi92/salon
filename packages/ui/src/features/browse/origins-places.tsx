// The languages of the rail by language and by year, with the countries of Arabic (UI-22; 05 §4.7.1), in the
// rail's place: ../live/rail-list.tsx has what every such list does, this one what its lines are and what the
// remote does on them.
// - Right or OK opens another language, or a country, and brings the remote to the row that is open there.
//   On the open one Right only goes back.
// - OK on Arabic while it is open shows its countries, and the remote is on the first; Left folds them. With
//   a country open the list comes unfolded, and Arabic is a line like the others.
// - Off the TV nothing folds: a finger and the mouse have the countries in sight, set in under Arabic.
import type { OriginPlace, OriginRail, OriginRailVisit } from '@salon/core/app';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { WallWords } from '../../shell/tv/stage.tsx';
import { useStore } from '../../shell/use-store.ts';
import type { TileProps } from '../../virtual/types.ts';
import type { LanguagesHost } from '../live/languages.tsx';
import type { LiveEntry } from '../live/live-view.ts';
import { LANGUAGES } from '../live/lists.ts';
import { useRailList, type RailList } from '../live/rail-list.tsx';
import { isCountry, type OriginNames } from './origins-words.ts';

interface Listed {
  /** The lines of now. */
  readonly lines: readonly OriginPlace[];
  /** The language or the country that is open. */
  readonly open: OriginPlace | null;
  readonly countries: readonly OriginPlace[];
  /** The countries are among the lines. */
  readonly isUnfolded: boolean;
}

const NOTHING: Listed = { lines: [], open: null, countries: [], isUnfolded: false };

/** OK shows the countries, in place of opening Arabic: it is what is open, or a country of it is, folded. */
const unfolds = ({ open, countries, isUnfolded }: Listed, place: OriginPlace): boolean =>
  place === 'ar' &&
  countries.length > 0 &&
  open !== null &&
  (open === 'ar' || (isCountry(open) && !isUnfolded));

export interface Places {
  readonly useLanguages: <E extends LiveEntry>(host: LanguagesHost<E>) => RailList<E>;
  /** What changes what `say` says. */
  readonly follow: ReadableStore<unknown>;
  /** The wall's words with the remote on this line; null: there is none. */
  readonly say: (line: number, t: Translator['t']) => WallWords | null;
}

const placeKey = (place: OriginPlace): string => place;

/**
 * `enter`: opens a place, and says which row of the rail is then open. `toOpen`: another value each time the
 * remote is to go to that row, from the sheet of the filters (./filters-sheet.tsx). `folds`: on the TV.
 */
export function createPlaces(
  names: OriginNames,
  visit: OriginRailVisit,
  enter: (place: OriginPlace) => string,
  toOpen: ReadableStore<unknown>,
  folds: boolean,
): Places {
  const isUnfolded = writable(!folds);
  const rail = derived([visit.state], ([now]): OriginRail | null =>
    now.s === 'ready' ? now.rail : null,
  );
  const listed = derived([rail, isUnfolded], ([now, unfolded]): Listed => {
    if (now === null) return NOTHING;
    const { places } = now;
    return {
      lines: unfolded ? places : places.filter((place) => !isCountry(place)),
      open: now.place,
      countries: places.filter(isCountry),
      isUnfolded: unfolded,
    };
  });

  return {
    follow: listed,

    say(line, t) {
      const now = listed.get();
      const place = now.lines[line];
      if (place === undefined) return null;
      const isAsked = unfolds(now, place);
      return {
        title: names.whole(place, t),
        facts: isAsked ? names.unfolds(now.countries, t) : names.say().opens,
      };
    },

    useLanguages({ Row, ...host }) {
      const { engine, scoped } = useFocusEngine();
      const { lines } = useStore(listed);
      /** The line to go to, once it is there. */
      const [to, setTo] = useState<OriginPlace | null>(null);
      const latest = useRef<(place: OriginPlace) => void>();
      const asked = useStore(toOpen);
      const done = useRef(asked);
      const { model, shown } = host;
      useLayoutEffect(() => {
        if (done.current === asked) return undefined;
        done.current = asked;
        const open = model.selected.get()?.id;
        const index = shown.findIndex(({ id }) => id === open);
        if (index === -1) return undefined;
        const go = (): void => engine.focus(scoped('rail'), { index });
        go();
        if (engine.focused.get()?.id === scoped('rail')) return undefined;
        // The engine refuses it behind the sheet, which goes in this same turn.
        const stop = engine.focused.subscribe(() => {
          stop();
          go();
        });
        return stop;
      }, [asked, model, shown, engine, scoped]);
      const Tile = useMemo(
        () =>
          function Place({ item, control }: TileProps<OriginPlace>) {
            const { t } = useTranslator();
            const now = useStore(listed);
            const isOpen = now.open === item;
            return (
              <Row
                control={control}
                name={names.place(item, t)}
                open={isOpen}
                under={isCountry(item)}
                expanded={
                  folds &&
                  item === 'ar' &&
                  now.countries.length > 0 &&
                  (isOpen || unfolds(now, item))
                    ? now.isUnfolded
                    : undefined
                }
                onSelect={() => latest.current?.(item)}
              />
            );
          },
        [Row],
      );
      useLayoutEffect(() => {
        const index = to === null ? -1 : lines.indexOf(to);
        if (index === -1) return;
        setTo(null);
        engine.focus(scoped(LANGUAGES), { index });
      }, [to, lines, engine, scoped]);

      const { press, ...list } = useRailList(host, {
        items: lines,
        itemKey: placeKey,
        Tile,
        entryIndex: () => Math.max(0, lines.indexOf(listed.get().open ?? 'all')),
        onPress(place, { from, leave, isArrow }) {
          const now = listed.get();
          if (folds && !isArrow && unfolds(now, place)) {
            isUnfolded.set(true);
            setTo(now.countries[0] ?? null);
          } else if (place === now.open) leave(from.id);
          else leave(enter(place));
        },
        onAway(place) {
          if (!folds || !isUnfolded.get() || (place !== 'ar' && !isCountry(place))) return;
          setTo('ar');
          isUnfolded.set(false);
        },
      });
      latest.current = press;
      const { onKey } = list;
      return {
        ...list,
        onKey(event, index) {
          const opens = onKey(event, index);
          // It opens on the open one: a country shows with the others.
          if (opens && folds) isUnfolded.set(isCountry(listed.get().open ?? 'all'));
          return opens;
        },
      };
    },
  };
}
