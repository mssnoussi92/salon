// The categories on the phone, the Fold and the laptop (UI-17, UI-15; 05 §4.6, §4.7, §3.5), the same
// component for Live TV, Movies and Series: a list on the first page of the Fold's Live TV and at the start
// of the laptop's table; elsewhere a sheet with the whole list and a filter field,
// because a household's accounts together have over a thousand. The open one is a key on touch and has the
// lamp's dot on the laptop; Favourites has a ★. A category's own choice, Hide, is a long press on touch; on
// the laptop its ⋯, a right click or the keyboard's menu key.
// It reads a `CategoryModel` and nothing else of a screen, and an entry is drawn from its name alone.
// Of Salon's own categories (US-72) each says its language, "Arabic · Sport", and the countries are rows
// under the open entry, set in. A language is said over its first entry: pressed there, it opens the languages
// (./languages.tsx), as Left does on the laptop's rail.
import type { InputEvent, ReadableStore } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { TextField } from '../../components/field.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { useCategoryOptions, useCategoryPress } from '../languages/category-options.tsx';
import { useLanguages, type LanguageRow } from './languages.tsx';
import { isFavourites } from './lists.ts';
import styles from './frame.module.css';
import type { LiveEntry, RailState } from './live-view.ts';
import { entryKey, selectedIn, useCategoryName, useRowWords, type RowWords } from './entries.ts';
import { useSteadyRail } from './steady-rail.ts';

const KEY = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];
const NONE: readonly never[] = [];
/** The language over a row, where a press opens the languages. */
const HEAD = `.${styles.entryHeadKey ?? ''}`;

/** Touch: 56 px a row, the whole of it its target (05 §3.3). */
const TOUCH_LIST: ListLayout = {
  kind: 'list',
  scroll: 'native',
  axis: 'block',
  tileSize: 56,
  gap: 0,
  padding: { start: 0, end: 0, cross: 0 },
  anchor: LIST_ANCHOR,
};
/** The laptop: 44, with room for the keyboard's ring. */
const LAPTOP_LIST: ListLayout = {
  ...TOUCH_LIST,
  tileSize: 44,
  gap: 2,
  padding: { start: 8, end: 8, cross: 8 },
};

/** The entries, the open one, and what one can do with one: Live TV's model, Movies' and Series'. */
export interface CategoryModel<E extends LiveEntry> {
  readonly rail: ReadableStore<RailState<E>>;
  readonly selected: ReadableStore<E | null>;
  select(entryId: string): void;
  /** Whether it has options: Favourites has none. */
  canHide(entry: E | null): boolean;
  hide(entry: E): void;
  /** How many it holds, when that is known (`LiveTv.countOf`). */
  readonly countOf?: ReadableStore<(entry: LiveEntry) => number | undefined>;
  /** A finger or the mouse is on the list: rows that would only be added wait. */
  holdRail?(isOn: boolean): void;
  /** The list of languages in the rail's place, when it is another than the rail's own rows say (UI-22). */
  readonly useLanguages?: typeof useLanguages;
}

export interface CategoriesProps<E extends LiveEntry> {
  readonly model: CategoryModel<E>;
  /** What the list is called: "Channel categories", "Film categories". */
  readonly label: string;
}

interface TileActs<E> {
  /** After the choice: the sheet closes. */
  readonly then?: () => void;
  /** The laptop's ⋯. */
  readonly options?: (entry: E) => void;
  /** The language over a row is pressed; null: there is no other one. */
  readonly languages?: ((entry: E) => void) | null;
  /** The matches of a filter: no language stands over them, so each says its own. */
  readonly isFound?: boolean;
}

/** The words of a row: the language over its first entry, the name, and how many. */
function Words({ name, head, count, opens }: RowWords & { readonly opens?: boolean }) {
  return (
    <>
      <span class={styles.entryWords}>
        {head !== undefined && head !== '' && (
          <span class={cx(styles.entryHead, opens && styles.entryHeadKey)}>
            {head}
            {opens && <Icon name="chevron-down" />}
          </span>
        )}
        <ProviderText
          as="span"
          text={name}
          class={cx(styles.entryName, UTILITY_CLASSES.truncate)}
        />
      </span>
      {count !== undefined && (
        <span class={cx(styles.entryCount, UTILITY_CLASSES.tabularNums)}>{count}</span>
      )}
    </>
  );
}

function categoryTile<E extends LiveEntry>(model: CategoryModel<E>, acts: TileActs<E> = {}) {
  const { then, options, languages = null, isFound = false } = acts;
  return function Category({ item, control }: TileProps<E>) {
    const { t } = useTranslator();
    const open = useStore(model.selected)?.id === item.id;
    const words = useRowWords(item, model.countOf, isFound);
    return (
      <div
        class={cx(
          styles.entry,
          open && styles.entryOpen,
          item.salon?.isUnder && styles.entryUnder,
          words.head === '' && styles.entryRuled,
        )}
      >
        <button
          {...control}
          type="button"
          class={cx(styles.entryKey, ...KEY)}
          aria-current={open ? 'true' : undefined}
          aria-label={words.label}
          onClick={({ target }) => {
            // A pointer's press on the language itself. A key's is the button's own: it opens the entry.
            if (languages !== null && target instanceof Element && target.closest(HEAD) !== null) {
              languages(item);
              return;
            }
            model.select(item.id);
            if (item.salon?.isMore !== true) then?.();
          }}
        >
          <span class={styles.dot} aria-hidden="true" />
          {isFavourites(item) && <Icon name="star-filled" />}
          <Words {...words} opens={languages !== null} />
        </button>
        {options !== undefined && model.canHide(item) && (
          <button
            type="button"
            tabIndex={-1}
            class={cx(styles.more, INTERACTION_CLASSES.control)}
            aria-label={t('languages.options')}
            aria-haspopup="menu"
            onClick={() => options(item)}
          >
            <Icon name="more" />
          </button>
        )}
      </div>
    );
  };
}

/** One of the languages, in the rail's place; a country set in under its own. */
function Language({ control, name, open, under, expanded, onSelect }: LanguageRow) {
  return (
    <div class={cx(styles.entry, open && styles.entryOpen, under && styles.entryUnder)}>
      <button
        {...control}
        type="button"
        class={cx(styles.entryKey, ...KEY)}
        aria-current={open ? 'true' : undefined}
        aria-expanded={expanded}
        onClick={onSelect}
      >
        <span class={styles.dot} aria-hidden="true" />
        <Words name={name} />
        {expanded !== undefined && <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />}
      </button>
    </div>
  );
}

function CategoryWaiting() {
  return (
    <div class={styles.entry}>
      <span class={cx(styles.entryKey, styles.entryWaiting)}>
        <Skeleton shape="text" short />
      </span>
    </div>
  );
}

/**
 * The open category is in view when the screen opens (05 §4.6), third row like the list's own moves. The
 * list goes only where the focus goes, and the focus starts on the rail only while the channels load:
 * with the channels there at once it would stay at the top. Once, then the rail is the hand's.
 */
function useOpenInView<E extends LiveEntry>(
  model: CategoryModel<E>,
  shown: readonly E[],
  layout: ListLayout,
): { readonly current: HTMLElement | null } {
  const nav = useRef<HTMLElement>(null);
  const placed = useRef(false);
  const selected = useStore(model.selected);
  useLayoutEffect(() => {
    const scroller = nav.current?.querySelector<HTMLElement>(`.${styles.scroller ?? ''}`);
    const index = shown.findIndex(({ id }) => id === selected?.id);
    if (placed.current || index === -1 || scroller === null || scroller === undefined) return;
    placed.current = true;
    const pitch = layout.tileSize + layout.gap;
    const start = layout.padding.start + index * pitch;
    const { scrollTop, clientHeight } = scroller;
    if (start >= scrollTop && start + pitch <= scrollTop + clientHeight) return;
    // At once, as the list's own first place: its style makes every other write glide.
    scroller.style.scrollBehavior = 'auto';
    scroller.scrollTop = (index - layout.anchor.linesBefore) * pitch;
    scroller.style.scrollBehavior = '';
  }, [selected, shown, layout]);
  return nav;
}

/** The categories beside what the open one holds: the Fold's first page, the start of the laptop's table. */
export function CategoryRail<E extends LiveEntry>(
  props: CategoriesProps<E> & {
    readonly touch: boolean;
    /** OK on a category: into what it holds, once that is drawn. */
    readonly onEnter: () => void;
  },
) {
  const { model, label, touch, onEnter } = props;
  const rail = useStore(model.rail);
  const shown: readonly E[] = rail.s === 'ready' ? rail.shown : NONE;
  const options = useCategoryOptions<E>((category) => model.hide(category), useCategoryName());
  const latest = useRef(options);
  latest.current = options;
  const layout = touch ? TOUCH_LIST : LAPTOP_LIST;
  const useList = model.useLanguages ?? useLanguages;
  const { list: languages, open, onKey } = useList({ model, shown, layout, Row: Language });
  const Tile = useMemo(
    () =>
      categoryTile(model, {
        languages: open,
        ...(touch ? {} : { options: (entry: E) => latest.current(entry) }),
      }),
    [model, touch, open],
  );
  const press = useCategoryPress(
    (index) => {
      // A language has nothing to choose about it.
      const category = languages === null ? shown[index] : undefined;
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => options(category),
  );
  const onAction = (event: InputEvent, at: { readonly index?: number }): ActionResult => {
    if (onKey(event, at.index)) return true;
    if (event.action !== 'ok') return undefined;
    const category = at.index === undefined ? undefined : shown[at.index];
    if (event.phase === 'down' && category !== undefined) {
      model.select(category.id);
      if (category.salon?.isMore !== true) onEnter();
    }
    return true;
  };
  const nav = useOpenInView(model, shown, layout);
  const ids = useMemo(() => shown.map(entryKey), [shown]);
  const scroller = useMemo(
    () => () => nav.current?.querySelector<HTMLElement>(`.${styles.scroller ?? ''}`) ?? null,
    [nav],
  );
  useSteadyRail(scroller, ids, useStore(model.selected)?.id, layout.tileSize + layout.gap);
  const hold = (isOn: boolean): void => model.holdRail?.(isOn);
  // The finger or the mouse can leave with the list: another layout.
  useEffect(() => () => model.holdRail?.(false), [model]);
  return (
    <nav
      ref={nav}
      class={cx(styles.rail, touch && styles.toFoot)}
      aria-label={label}
      {...press}
      onPointerEnter={(event) => event.pointerType === 'mouse' && hold(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && hold(false)}
      // Not a finger's pointer, which ends when the browser takes it over to scroll.
      onTouchStart={() => hold(true)}
      onTouchEnd={(event) => hold(event.touches.length > 0)}
      onTouchCancel={() => hold(false)}
    >
      <div class={cx(UTILITY_CLASSES.cover, languages !== null && styles.behind)}>
        <VirtualList
          id="rail"
          order={0}
          items={shown}
          loading={rail.s === 'loading'}
          itemKey={entryKey}
          Tile={Tile}
          Placeholder={CategoryWaiting}
          label={label}
          layout={layout}
          class={styles.scroller ?? ''}
          entryIndex={() => selectedIn(model, shown)}
          onAction={onAction}
        />
      </div>
      {languages !== null && <div class={UTILITY_CLASSES.cover}>{languages}</div>}
    </nav>
  );
}

// ---- The whole list in a sheet ----

const CATEGORY_SHEET = 'categories-sheet';
/** The sheet's full list and its filtered list: each its own focus memory (05 §5.5). */
const SHEET_ALL = `${CATEGORY_SHEET}.list`;
const SHEET_FOUND = `${CATEGORY_SHEET}.found`;
/** The kit's sheet is at most this share of the viewport's height, when it says nothing else. */
const SHEET_SHARE = 0.9;
/** About what the sheet has over its list, in CSS px: until it is measured. */
const OVER_LIST = 160;

/** Whether a category's name, as shown, holds what was typed, whatever the case and accents. */
function matcher(
  typed: string,
  nameOf: (category: LiveEntry) => string,
): (category: LiveEntry) => boolean {
  const fold = (text: string): string =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase();
  const wanted = fold(typed.trim());
  return (category) => wanted === '' || fold(nameOf(category)).includes(wanted);
}

/**
 * The block size of the sheet's list box, in CSS px, for a full-height sheet (05 §4.6): what the sheet's
 * maximum leaves under its handle, header and filter field. Near enough before the first layout, because
 * the list takes its first place in it, with the open category in the third row; then measured once, and
 * again when the window's size changes (a rotation, the Fold opened). Never from the matches: typing
 * doesn't move the field or the rows, and the matches stay at the top, above the phone's keyboard.
 */
function useSheetRoom(box: { readonly current: HTMLElement | null }): number {
  const [room, setRoom] = useState(() =>
    Math.max(0, Math.floor(innerHeight * SHEET_SHARE) - OVER_LIST),
  );
  useLayoutEffect(() => {
    const element = box.current;
    const body = element?.parentElement ?? null;
    // The sheet: the nearest focus zone the box sits in (the filter field is beside the box).
    const sheet = body?.closest<HTMLElement>('[data-focus-id]') ?? null;
    if (element === null || body === null || sheet === null) return undefined;
    // The handle, the header, the filter field and the padding: all but the box, which may overflow.
    const chrome =
      sheet.offsetHeight - body.offsetHeight + (body.scrollHeight - element.offsetHeight);
    const measure = (): void => {
      const most = parseFloat(getComputedStyle(sheet).maxHeight);
      const tallest = Number.isFinite(most) ? most : innerHeight * SHEET_SHARE;
      setRoom(Math.max(0, Math.floor(tallest - chrome)));
    };
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, [box]);
  return room;
}

/**
 * The categories' sheet (05 §4.6): full height, a filter field over them, the open one focused first.
 * Choosing one closes it. The full list and the matches are two lists, each with its own focus memory:
 * clearing the filter brings the full list back where it was, not on a match; each new filter starts its
 * matches at the top.
 */
function CategorySheet<E extends LiveEntry>(
  props: CategoriesProps<E> & { readonly close: () => void },
) {
  const { model, label, close } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const touch = useUiMode() === 'touch';
  const rail = useStore(model.rail);
  const nameOf = useCategoryName();
  const [typed, setTyped] = useState('');
  const isFound = typed !== '';
  const all: readonly E[] = rail.s === 'ready' ? rail.shown : NONE;
  const layout = touch ? TOUCH_LIST : LAPTOP_LIST;
  const useList = model.useLanguages ?? useLanguages;
  const { list: languages, open } = useList({
    model,
    shown: all,
    layout,
    Row: Language,
    listId: SHEET_ALL,
    goes: true,
  });
  const Tile = useMemo(
    () => categoryTile(model, { then: close, isFound, languages: open }),
    [model, close, isFound, open],
  );
  const shown = useMemo(
    () => (typed === '' ? all : all.filter(matcher(typed, nameOf))),
    [all, typed, nameOf],
  );
  const listId = typed === '' ? SHEET_ALL : SHEET_FOUND;
  // A category's options (05 §5.8): the sheet closes first, so the menu has the screen to itself.
  const options = useCategoryOptions<E>((category) => model.hide(category), nameOf);
  const press = useCategoryPress(
    (index) => {
      const category = languages === null ? shown[index] : undefined;
      return model.canHide(category ?? null) ? category : undefined;
    },
    (category) => {
      close();
      options(category);
    },
  );
  const filter = (text: string): void => {
    // A new filter: the last filter's place is no use to it (before the matches mount).
    if (typed === '' && text !== '') engine.forget(scoped(SHEET_FOUND));
    setTyped(text);
  };
  // One box of a set size (the virtualiser needs one) for the rows and for "No category matches".
  const box = useRef<HTMLDivElement>(null);
  const room = useSheetRoom(box);
  return (
    <Sheet
      id={CATEGORY_SHEET}
      titleId={`${CATEGORY_SHEET}-title`}
      title={label}
      onClose={close}
      defaultChild={listId}
    >
      <div class={styles.filter}>
        <TextField
          id={`${CATEGORY_SHEET}.filter`}
          label={t('live.filter')}
          value={typed}
          onInput={filter}
          autoComplete="off"
        />
      </div>
      <div ref={box} class={styles.sheetList} style={{ blockSize: `${String(room)}px` }} {...press}>
        {shown.length === 0 ? (
          <p class={styles.noMatch}>{t('live.filter.none', typed.trim())}</p>
        ) : (
          <div class={cx(UTILITY_CLASSES.cover, languages !== null && styles.behind)}>
            <VirtualList
              key={listId}
              id={listId}
              items={shown}
              itemKey={entryKey}
              Tile={Tile}
              label={label}
              layout={layout}
              entryIndex={() => selectedIn(model, shown)}
              // Back closes a sheet at once (05 §5.2 rule 2): not to the first row before (rule 7b).
              onBack={() => {
                close();
                return true;
              }}
            />
          </div>
        )}
        {languages !== null && <div class={UTILITY_CLASSES.cover}>{languages}</div>}
      </div>
    </Sheet>
  );
}

/** Opens the whole list; `changed` hears whether it is open. */
export function useCategorySheet<E extends LiveEntry>(
  model: CategoryModel<E>,
  label: string,
): { readonly open: () => void; readonly expanded: boolean } {
  const { overlays } = useApp();
  const [expanded, setExpanded] = useState(false);
  const open = useMemo(
    () => (): void => {
      setExpanded(true);
      overlays.openDialog({
        labelledBy: `${CATEGORY_SHEET}-title`,
        onClose: () => setExpanded(false),
        render: (close) => <CategorySheet model={model} label={label} close={close} />,
      });
    },
    [overlays, model, label],
  );
  return { open, expanded };
}
