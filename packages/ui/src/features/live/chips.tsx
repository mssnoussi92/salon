// The categories as chips in the table's slot (UI-17, UI-15; 05 §2.16, §4.6, §4.7): the open one is a key, in view when
// the screen opens; the others are their word. One line that a finger flings from end to end, over a
// thousand of them with a household's accounts together, so only those on the screen are there
// (./chip-places.ts says where each stands). The round key at the end opens the whole list.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cx, useControl } from '../../components/control.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon, type IconName } from '../../icons/index.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { CategoryModel } from './categories.tsx';
import { chipPlaces, chipsIn, shiftOf, viewOn, type ChipPlaces } from './chip-places.ts';
import styles from './frame.module.css';
import { isFavourites } from './lists.ts';
import type { LiveEntry } from './live-view.ts';
import { useCategoryName } from './entries.ts';

const KEY = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];
const NONE: readonly never[] = [];
/** The ★ of Favourites and the space after it. */
const STAR = 28;

interface Placed {
  readonly places: ChipPlaces;
  /** The entries they are the places of. */
  readonly of: readonly LiveEntry[];
}

/** A name's width in the chips' font; without a canvas (a test's page), by its letters. */
function measurer(box: HTMLElement | null): (text: string) => number {
  const canvas = document.createElement('canvas');
  const context = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (context === null || box === null) return (text) => text.length * 9;
  const { fontFamily, fontSize } = getComputedStyle(box);
  context.font = `600 ${fontSize} ${fontFamily}`;
  return (text) => context.measureText(text).width;
}

function Chip<E extends LiveEntry>(props: {
  readonly entry: E;
  readonly name: string;
  readonly index: number;
  readonly places: ChipPlaces;
  readonly open: boolean;
  readonly onPress: () => void;
}) {
  const { entry, index, places, open } = props;
  const ref = useControl(`chip.${entry.id}`, { order: index });
  const { dir } = useTranslator();
  const start = places.starts[index] ?? 0;
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.chip, open && styles.chipOpen, ...KEY)}
      aria-current={open ? 'true' : undefined}
      style={{
        inlineSize: `${String(places.widths[index] ?? 0)}px`,
        transform: `translateX(${String(dir === 'rtl' ? -start : start)}px)`,
      }}
      onClick={props.onPress}
    >
      {isFavourites(entry) && <Icon name="star-filled" />}
      <ProviderText as="span" text={props.name} class={UTILITY_CLASSES.truncate} />
    </button>
  );
}

export function CategoryChips<E extends LiveEntry>(props: {
  readonly model: CategoryModel<E>;
  readonly onAll: () => void;
  /** A key that stays at their start: the filters' (UI-22). */
  readonly before?: ComponentChildren;
}) {
  const { model, onAll, before } = props;
  const { t, dir } = useTranslator();
  const rail = useStore(model.rail);
  const selected = useStore(model.selected);
  const nameOf = useCategoryName(true);
  const strip = useRef<HTMLDivElement>(null);
  const entries: readonly E[] = rail.s === 'ready' ? rail.shown : NONE;
  // The font may come after the first paint: the words are measured again then.
  const [font, setFont] = useState(0);
  const [placed, setPlaced] = useState<Placed>(() => ({
    of: NONE,
    places: chipPlaces([], () => 0),
  }));
  const { places } = placed;
  useLayoutEffect(() => {
    setPlaced({
      of: entries,
      places: chipPlaces(entries.map(nameOf), measurer(strip.current), (i) =>
        isFavourites(entries[i]) ? STAR : 0,
      ),
    });
  }, [entries, nameOf, font]);
  useLayoutEffect(() => {
    if (document.fonts?.status !== 'loading') return undefined;
    let there = true;
    void document.fonts.ready.then(() => {
      if (there) setFont((n) => n + 1);
    });
    return () => {
      there = false;
    };
  }, []);

  const [view, setView] = useState({ from: 0, size: 0 });
  const look = (): void => {
    const box = strip.current;
    if (box === null) return;
    const from = Math.abs(box.scrollLeft);
    const size = box.clientWidth;
    // As much again is drawn on both sides: nothing to do until half of it has gone by.
    setView((was) =>
      was.size === size && Math.abs(was.from - from) < size / 2 ? was : { from, size },
    );
  };
  const open = entries.findIndex(({ id }) => id === selected?.id);
  // The open chip stands in view: at once when the screen opens, gliding after a choice elsewhere. When
  // others come before it, as accounts answer (US-72), the chips on the screen keep their places: a finger
  // may be on its way to one.
  const stood = useRef<(Placed & { readonly open: string | undefined }) | null>(null);
  const openId = entries[open]?.id;
  useLayoutEffect(() => {
    const box = strip.current;
    if (box === null || open === -1 || placed.of !== entries) return;
    const before = stood.current;
    stood.current = { ...placed, open: openId };
    const go = (to: number, behavior: 'smooth' | 'auto'): void =>
      box.scrollTo?.({ left: dir === 'rtl' ? -to : to, behavior });
    if (before === null || before.open !== openId) {
      go(viewOn(places, open, box.clientWidth), before === null ? 'auto' : 'smooth');
    } else {
      const from = Math.abs(box.scrollLeft);
      const moved = shiftOf(
        { places: before.places, ids: before.of.map(({ id }) => id) },
        { places, ids: entries.map(({ id }) => id) },
        from,
      );
      if (moved !== 0) go(from + moved, 'auto');
    }
    look();
  }, [open, openId, placed, places, entries, dir]);
  useLayoutEffect(() => {
    const box = strip.current;
    if (box === null || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(look);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const shown = useMemo(() => chipsIn(places, view.from, Math.max(view.size, 320)), [places, view]);
  if (rail.s === 'ready' && entries.length === 0) return null;
  return (
    <div class={cx(styles.chips, before !== undefined && styles.chipsAfter)}>
      {before}
      <FocusZone id="chips" layout="row" order={0} class={styles.chipsZone}>
        <div ref={strip} class={styles.strip} onScroll={look}>
          <div class={styles.track} style={{ inlineSize: `${String(places.length)}px` }}>
            {entries.slice(shown.start, shown.end).map((entry, i) => {
              const index = shown.start + i;
              return (
                <Chip
                  key={entry.id}
                  entry={entry}
                  name={nameOf(entry)}
                  index={index}
                  places={places}
                  open={index === open}
                  onPress={() => model.select(entry.id)}
                />
              );
            })}
          </div>
        </div>
      </FocusZone>
      <RoundKey
        id="chips.all"
        order={1}
        icon="list"
        label={t('live.category.all')}
        onPress={onAll}
      />
    </div>
  );
}

/** A round key beside the chips, which opens a sheet: the whole list with its filter field, at their end. */
export function RoundKey(props: {
  readonly id: string;
  readonly order: number;
  readonly icon: IconName;
  readonly lit?: boolean;
  readonly label: string;
  readonly onPress: () => void;
}) {
  const ref = useControl(props.id, { order: props.order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.all, ...KEY)}
      aria-label={props.label}
      aria-haspopup="dialog"
      onClick={props.onPress}
    >
      <Icon name={props.icon} lit={props.lit === true} />
    </button>
  );
}

/** The open category's name as a key that opens the list: in the Fold's slot (05 §4.7). */
export function OpenKey(props: { readonly name: string; readonly onPress: () => void }) {
  const ref = useControl('categories', { order: 0 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.all, styles.openKey, ...KEY)}
      aria-haspopup="dialog"
      onClick={props.onPress}
    >
      <Icon name="list" />
      <ProviderText
        as="span"
        text={props.name}
        class={cx(styles.openName, UTILITY_CLASSES.truncate)}
      />
    </button>
  );
}
