// The languages of Salon's own categories (US-72 PR 7; ADR-0024 §2; 05 §4.6): Left on the rail puts
// the short list of them in the rail's place (./rail-list.tsx), on the TV and with the laptop's keys. Down
// chooses, Right or OK goes there: to the same theme when that language has it, else to its first entry,
// which opens at once and has the focus on the rail. Movies and Series have the same (US-72). A finger and
// the mouse press the language over its first row: no stop of the remote. In the phone's sheet of the
// categories a language is gone to, and opens nothing.
import type { ComponentType } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import { useTranslator } from '../../i18n/use-translator.ts';
import type { TileControl, TileProps } from '../../virtual/types.ts';
import type { LiveEntry, SalonLanguage } from './live-view.ts';
import { useRailList, type RailList, type RailPlace } from './rail-list.tsx';

/** The languages that have an entry, in the rail's order; "Adult" has none. */
const languagesOf = (rows: readonly LiveEntry[]): readonly SalonLanguage[] => [
  ...new Set(
    rows.flatMap(({ salon }) => {
      const group = salon?.of?.group;
      return group === undefined || group === 'all' ? [] : [group];
    }),
  ),
];

/** The entry of `group` to land on, from the row `from`: the same theme, else its first. */
function entryIn(
  rows: readonly LiveEntry[],
  group: SalonLanguage,
  from: LiveEntry | undefined,
): LiveEntry | undefined {
  const own = rows.filter(({ salon }) => salon?.of?.group === group && salon.isUnder !== true);
  const about = from?.salon?.of?.about;
  return own.find(({ salon }) => salon?.of?.about === about) ?? own[0];
}

/** How a look draws a language. */
export interface LanguageRow {
  readonly control: TileControl;
  readonly name: string;
  /** The open entry is of this language. */
  readonly open: boolean;
  /** A country, set in under its language (UI-22). */
  readonly under?: boolean;
  /** OK shows its countries, or they show already (UI-22). */
  readonly expanded?: boolean | undefined;
  readonly onSelect: () => void;
}

const languageKey = (group: SalonLanguage): string => group;

/** What a list in the rail's place is made from. */
export interface LanguagesHost<E extends LiveEntry> extends RailPlace<E> {
  readonly model: { readonly selected: { get(): E | null }; select(id: string): void };
  readonly Row: ComponentType<LanguageRow>;
  /** The entry is gone to and not opened. */
  readonly goes?: true;
}

export function useLanguages<E extends LiveEntry>({
  model,
  Row,
  goes,
  ...place
}: LanguagesHost<E>): RailList<E> {
  const { shown } = place;
  const groups = useMemo(() => languagesOf(shown), [shown]);
  const latest = useRef<(group: SalonLanguage) => void>();
  const Tile = useMemo(
    () =>
      function Language({ item, control }: TileProps<SalonLanguage>) {
        const { t } = useTranslator();
        return (
          <Row
            control={control}
            name={t(`live.salon.group.${item}`)}
            open={model.selected.get()?.salon?.of?.group === item}
            onSelect={() => latest.current?.(item)}
          />
        );
      },
    [model, Row],
  );
  const { press, ...list } = useRailList<E, SalonLanguage>(place, {
    items: groups,
    itemKey: languageKey,
    Tile,
    entryIndex(from) {
      const open = (from.salon?.of ?? model.selected.get()?.salon?.of)?.group;
      return Math.max(
        0,
        groups.findIndex((group) => group === open),
      );
    },
    onPress(group, { from, leave }) {
      const entry = entryIn(shown, group, from);
      if (entry === undefined) return;
      if (goes !== true) model.select(entry.id);
      leave(entry.id);
    },
  });
  latest.current = press;
  return list;
}
