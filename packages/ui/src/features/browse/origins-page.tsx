// What the phone, the Fold and the laptop draw of the rail by language and by year (UI-22 c; 05 §4.7.1, its
// last block), in a chunk of its own beside the model that the TV has too (./origins-model.ts). The same
// three questions as there, each with its own place:
// - Which language: the title is a key, and opens the languages (./page-sheets.tsx). The laptop's is the
//   language over the rail's first row.
// - Which year: the chips in the slot, the open one in view. On a wide screen the slot's key names it, and
//   opens the whole rail.
// - Which genre, rating and language: the filters' key, at the start of the chips; beside the title on a wide
//   screen; before Sort on the laptop. On the phone each one that is on is a chip under the title, and a tap
//   takes it off.
import type { OriginEntry } from '@salon/core/app';
import { useMemo } from 'preact/hooks';
import { Select } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { useTableSlot, useTitleLine } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useCategorySheet } from '../live/categories.tsx';
import { CategoryChips, OpenKey, RoundKey } from '../live/chips.tsx';
import { useCategoryName } from '../live/entries.ts';
import { isFavourites } from '../live/lists.ts';
import type { SalonRailEntry } from '../live/salon-rail.ts';
import type { OriginsPage } from './browse-view.ts';
import type { PageHost } from './origins-model.ts';
import styles from './origins-page.module.css';
import { inside, isTop, type FilterWords } from './origins-words.ts';
import { useFiltersSheet, useLanguagesSheet, useRail } from './page-sheets.tsx';

const originOf = (row: unknown): OriginEntry | undefined =>
  (row as SalonRailEntry | null)?.origin?.entry;

/** One that is on: its words, and the cross that says what a tap does. */
function OnChip(props: {
  readonly id: string;
  readonly words: string;
  readonly name: string;
  readonly onPress: () => void;
}) {
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.on, FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control)}
      aria-label={props.name}
      onClick={props.onPress}
    >
      {props.words}
      <Icon name="close" size="inline" />
    </button>
  );
}

/** Over the model, which is made with it (./origins-model.ts). */
export function createPage(host: PageHost): OriginsPage {
  const { ctx, names, visit, model, apply } = host;

  /** The filters that rule what is open, in words. */
  function useOn(): FilterWords | null {
    const { t } = useTranslator();
    const rail = useRail(visit);
    return rail === null ? null : names.filters(rail.filters, rail.open.place, t);
  }

  return {
    rank(at) {
      const open = originOf(model.selected.get());
      if (open === undefined || !isTop(open)) return null;
      return `${ctx.i18n.translator.get().format.number(at + 1)}.`;
    },

    Around({ label, layout, isGone }) {
      const { t } = useTranslator();
      const nameOf = useCategoryName(true);
      const selected = useStore(model.selected);
      const rail = useRail(visit);
      const on = useOn();
      const languages = useLanguagesSheet(host);
      const filters = useFiltersSheet(host);
      const { open } = useCategorySheet(model, label);
      // Favourites and the Top 500 are of no language: the title says them.
      const origin = originOf(selected);
      const isOfNone = isFavourites(selected) || (origin !== undefined && isTop(origin));
      const row = selected === null ? '' : nameOf(selected);
      const title = isOfNone || rail === null ? row : names.beside(rail.place, t);
      const name = names.filtersRow(on, false);
      const isOn = on !== null;
      const isPhone = layout === 'phone';
      useTitleLine({
        title,
        opens: {
          name: `${title} · ${t('live.salon.languages')}`,
          isOpen: languages.isOpen,
          onPress: languages.open,
        },
        ...(!isPhone && {
          beside: {
            ...{ icon: 'filter', text: names.filtersRow(on, true), name, isOn },
            isOpen: filters.isOpen,
            onPress: filters.open,
          },
        }),
      });
      const others = useMemo(
        () =>
          layout === 'phone' ? (
            <CategoryChips
              model={model}
              onAll={open}
              before={
                <RoundKey
                  id="filters"
                  order={-1}
                  icon="filter"
                  lit={isOn}
                  label={name}
                  onPress={filters.open}
                />
              }
            />
          ) : layout === 'tablet' ? (
            <OpenKey name={row} onPress={open} />
          ) : null,
        [layout, open, isOn, name, filters.open, row],
      );
      const all = { id: 'categories', icon: 'list', label, onPress: open } as const;
      useTableSlot(isGone ? null : others === null ? { main: all } : { others });
      return null;
    },

    Chips() {
      const on = useOn();
      if (on === null) return null;
      return (
        <FocusZone id="on" layout="row" order={0} class={cx(styles.ons, UTILITY_CLASSES.strip)}>
          {on.each.map(({ words, without }) => (
            <OnChip
              key={words}
              id={`on.${words}`}
              words={words}
              name={names.say().remove(inside(words))}
              onPress={() => apply(without)}
            />
          ))}
        </FocusZone>
      );
    },

    FiltersKey() {
      const on = useOn();
      const { isOpen, open } = useFiltersSheet(host);
      return (
        <Select
          id="filters"
          focus={{ order: -1 }}
          value={names.filtersRow(on, true)}
          name={names.filtersRow(on, false)}
          expanded={isOpen}
          onOpen={open}
        />
      );
    },
  };
}
