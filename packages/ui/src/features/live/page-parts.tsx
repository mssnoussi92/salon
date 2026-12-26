// What the pages of the phone, the Fold and the laptop share around their list (UI-17, UI-15; 05 §4.6,
// §4.7): Live TV's (./page-live.tsx), and Movies' and Series' (../browse/page-browse.tsx). What stands in
// the slot for the categories, the key of a window too narrow for two columns, and what loads.
import type { GroupNote } from '@salon/core/app';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Select } from '../../components/choice.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { useTableSlot, useTitleLine } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { useCategorySheet, type CategoriesProps } from './categories.tsx';
import { CategoryChips, OpenKey } from './chips.tsx';
import styles from './frame.module.css';
import type { AcrossAccounts, LiveEntry } from './live-view.ts';
import { useCategoryName } from './entries.ts';

/** What loads is said after this long, as the kit's line does (05 §4.15.1). */
const LOADING_MS = 500;

const NO_NOTES: ReadableStore<readonly GroupNote[]> = writable([]);
const NOT_AWAITING = writable(false);

/**
 * What touch puts around the page: the title's line, and in the slot the chips, or one key that opens the
 * list: named after the open category (`open`), or after the list itself (`all`).
 */
export function CategorySlot<E extends LiveEntry>(
  props: CategoriesProps<E> & {
    /** The open category's name, isolated (shell/stage/types.ts). */
    readonly title: string;
    readonly slot: 'chips' | 'open' | 'all' | 'none';
  },
) {
  const { model, label, title, slot } = props;
  const { t } = useTranslator();
  const { open } = useCategorySheet(model, label);
  useTitleLine({ title });
  const others = useMemo(
    () =>
      slot === 'chips' ? (
        <CategoryChips model={model} onAll={open} />
      ) : slot === 'open' ? (
        <OpenKey name={title} onPress={open} />
      ) : null,
    [model, open, slot, title],
  );
  const all = {
    id: 'categories',
    icon: 'list',
    label: t('live.category.all'),
    onPress: open,
  } as const;
  useTableSlot(slot === 'all' ? { main: all } : others === null ? null : { others });
  return null;
}

/** What loads (`words`), once it takes a while; null otherwise. */
export function useLateWords(words: string | null): string | null {
  const { clock } = useApp();
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    setLate(null);
    return words === null ? undefined : clock.after(LOADING_MS, () => setLate(words));
  }, [clock, words]);
  return late === words ? words : null;
}

/** Something stands under the list: the accounts it is without, or still waits for (./foot.tsx). */
export function useFooted(
  across: Pick<AcrossAccounts<never>, 'notes' | 'awaiting'> | undefined,
): boolean {
  const notes = useStore(across?.notes ?? NO_NOTES);
  const awaiting = useStore(across?.awaiting ?? NOT_AWAITING);
  return notes.length > 0 || awaiting;
}

/** A laptop's window too narrow for two columns: the open category as a key, what goes beside it after. */
export function CategorySelect<E extends LiveEntry>(
  props: CategoriesProps<E> & { readonly children?: ComponentChildren },
) {
  const { model, label } = props;
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  const { open, expanded } = useCategorySheet(model, label);
  if (category === null) return null;
  return (
    <FocusZone id="toolbar" layout="row" order={0} class={styles.bar}>
      <div class={styles.barKey}>
        <Select
          id="category"
          label={t('live.category')}
          value={nameOf(category)}
          expanded={expanded}
          onOpen={open}
          truncate
        />
      </div>
      {props.children}
    </FocusZone>
  );
}
