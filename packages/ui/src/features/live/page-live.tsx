// Live TV on the phone, the Fold and the laptop (UI-17; S10; 05 §4.6). The TV has ./live-screen.tsx; the
// models, the focus rules, the lines and the panels are the same (./rules.tsx).
// - The phone: the channels, and the categories as chips in the table's slot. Held sideways, the slot's
//   key opens the whole list of categories.
// - The Fold opened: the categories on the first page, the channels on the second.
// - The laptop: two columns on the table, and the wall says what is on the channel under the keys or the
//   mouse, with its plate in the window. A window too narrow for two columns has a category button.
// - One line stands over the channels off the laptop: how many there are, whose they are, or what loads. It
//   keeps its height, so nothing moves when the words change.
import type { GroupNote } from '@salon/core/app';
import { writable, type ReadableStore } from '@salon/core/ports';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Select } from '../../components/choice.tsx';
import { cx } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import {
  useCategoryChoices,
  useTableSlot,
  useTitleLine,
  useWall,
} from '../../shell/stage/use-stage.ts';
import { useMediaQuery, useTouchLayout } from '../../shell/touch-layout.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { CategoryOptionsButton } from '../languages/category-options.tsx';
import { CategoryRail, useCategorySheet } from './categories.tsx';
import { CategoryChips } from './chips.tsx';
import { Foot } from './foot.tsx';
import { useFailing } from './from.tsx';
import type { LiveHost } from './live-host.ts';
import type { AcrossAccounts, LiveEntry, LiveTv } from './live-view.ts';
import { ChannelList } from './page-list.tsx';
import styles from './page.module.css';
import { nowNextAt } from './programmes.ts';
import {
  RailPanel,
  StatusLine,
  useCategoryName,
  useCount,
  useEnterList,
  useFocusFollow,
  useLoadingWords,
  useMainDefault,
  useMainEntry,
  useRailGone,
  type ModelProps,
} from './rules.tsx';
import { SalonFoot, useSalonLines } from './salon-foot.tsx';

/** The Fold opened: two pages (05 §3.5). */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';
/** Two columns on the laptop's table: 240 for the categories, and rows where a programme fits. */
const COLUMNS_QUERY = '(min-width: 800px)';
/** The mouse rests this long on a row before the wall speaks of it. */
const HOVER_MS = 150;
/** What loads is said after this long, as the kit's line does (05 §4.15.1). */
const LOADING_MS = 500;

const NO_NOTES: ReadableStore<readonly GroupNote[]> = writable([]);
const NOT_AWAITING = writable(false);
/** The lists that aren't Salon's own: whole as they are. */
const NO_SALON: NonNullable<AcrossAccounts<never>['salon']> = {
  reading: writable(null),
  waiting: writable([]),
};

/** The open category's name as a line of the interface shows it; "Live TV" until one is open. */
function useOpenName<E extends LiveEntry, R>(model: LiveTv<E, R>): string {
  const { t } = useTranslator();
  const nameOf = useCategoryName();
  const category = useStore(model.selected);
  return category === null ? t('header.tab.live') : isolate(nameOf(category));
}

/** Hide this category, and how many channels it has (J3; 05 §4.7): the title line's ⋯ on touch. */
function useChoices<E extends LiveEntry, R>(model: LiveTv<E, R>): void {
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const heading = useOpenName(model);
  const count = useCount(model);
  useCategoryChoices(
    model.canHide(category)
      ? {
          heading,
          ...(count === null ? {} : { note: count.long }),
          rows: [
            {
              id: 'hide',
              label: t('languages.options.hide'),
              onChoose: () => model.hide(category),
            },
          ],
        }
      : null,
  );
}

interface LayoutProps<E extends LiveEntry, R> extends ModelProps<E, R> {
  /** The account the screen, or a failure on it, is about under All accounts; null: no words. */
  readonly from: string | null;
}

/** "124 channels · 2 acc. · From “Backup”"; while they load, what loads and Cancel (05 §4.15.1). */
function Caption<E extends LiveEntry, R>({ model, from }: LayoutProps<E, R>) {
  const { t } = useTranslator();
  const loading = useLoadingWords(model);
  const count = useCount(model);
  if (loading !== null) return <StatusLine model={model} />;
  const whose = from === null ? '' : t('live.from', from);
  const words = (count_: string | undefined): string =>
    [count_, whose].filter((part) => part !== undefined && part !== '').join(' · ');
  const short = words(count?.short);
  const long = words(count?.long);
  return (
    <p class={styles.caption}>
      {short === long ? (
        long
      ) : (
        <>
          <span aria-hidden="true">{short}</span>
          <span class={UTILITY_CLASSES.visuallyHidden}>{long}</span>
        </>
      )}
    </p>
  );
}

/** What touch puts around the page: the title's line, and in the slot the chips or the list's key. */
function TouchFrame<E extends LiveEntry, R>(
  props: ModelProps<E, R> & { readonly slot: 'chips' | 'key' | 'none' },
) {
  const { model, slot } = props;
  const { t } = useTranslator();
  const { open } = useCategorySheet(model);
  useTitleLine({ title: useOpenName(model) });
  const chips = useMemo(() => <CategoryChips model={model} onAll={open} />, [model, open]);
  useTableSlot(
    slot === 'none'
      ? null
      : slot === 'chips'
        ? { others: chips }
        : {
            main: {
              id: 'categories',
              icon: 'list',
              label: t('live.category.all'),
              onPress: open,
            },
          },
  );
  return null;
}

/** What loads, once it takes a while; null otherwise. */
function useLateWords<E extends LiveEntry, R>(model: LiveTv<E, R>): string | null {
  const { clock } = useApp();
  const words = useLoadingWords(model);
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    setLate(null);
    return words === null ? undefined : clock.after(LOADING_MS, () => setLate(words));
  }, [clock, words]);
  return late === words ? words : null;
}

/**
 * The laptop's wall (05 §4.6): what is on the channel under the keys or under the mouse and until when,
 * then what follows; without a guide the channel and its category. With the keys on the categories, the open
 * one and its count, or what loads. The channel's plate in the window.
 */
function LaptopWall<E extends LiveEntry, R>(
  props: LayoutProps<E, R> & { readonly hovered: number | null },
) {
  const { model, from, hovered } = props;
  const { t, format } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const at = useStore(engine.focused);
  const listId = useStore(model.listId);
  const channels = useStore(model.channels);
  const programmes = useStore(model.programmes);
  const now = useStore(model.now);
  const list = useStore(model.list);
  const count = useCount(model);
  const loading = useLateWords(model);
  const category = useOpenName(model);
  const onRow = at?.id === scoped(listId) ? at.index : undefined;
  const row = channels[hovered ?? onRow ?? model.entryIndex()];
  // While a category loads, the window keeps the last plate: the light doesn't jump. One without a channel
  // has none.
  const plate = useRef<{ readonly name: string; readonly url?: string } | null>(null);
  if (row !== undefined) {
    const { title, image } = model.itemOf(row);
    plate.current = { name: title, ...(image === undefined ? {} : { url: image }) };
  } else if (list.s !== 'loading') {
    plate.current = null;
  }
  const window_ =
    plate.current === null ? {} : { window: { kind: 'plate' as const, ...plate.current } };
  const whose = from === null ? '' : ` · ${t('live.from', from)}`;
  const says = (title: string, facts: string) => {
    const line = `${facts}${facts === '' ? whose.replace(' · ', '') : whose}`;
    return { size: 2 as const, title, ...(line === '' ? {} : { facts: line }), ...window_ };
  };
  const words = (): ReturnType<typeof says> => {
    if (row === undefined || (hovered === null && at?.id === scoped('rail'))) {
      return says(category, count?.long ?? loading ?? '');
    }
    const name = isolate(model.itemOf(row).title);
    const { now: on, next } = nowNextAt(programmes.get(model.epgKeyOf(row)), now);
    if (on === undefined) return says(name, category);
    const line = t('live.wall', name, format.time(on.end));
    return says(
      isolate(on.title),
      next === undefined ? line : `${line} ${t('live.wall.next', isolate(next.title))}`,
    );
  };
  useWall(words());
  return null;
}

/** The row the mouse rests on; a key pressed gives the wall back to the focus. */
function useHovered(): readonly [number | null, (index: number | null) => void] {
  const { clock } = useApp();
  const { engine } = useFocusEngine();
  const [hovered, setHovered] = useState<number | null>(null);
  const wait = useRef<(() => void) | undefined>(undefined);
  useEffect(
    () =>
      engine.focused.subscribe(() => {
        wait.current?.();
        setHovered(null);
      }),
    [engine],
  );
  useEffect(() => () => wait.current?.(), []);
  const over = useMemo(
    () =>
      (index: number | null): void => {
        wait.current?.();
        wait.current = clock.after(HOVER_MS, () => setHovered(index));
      },
    [clock],
  );
  return [hovered, over];
}

/** Something stands under the list: the accounts it is without, or still waits for (./foot.tsx). */
function useFooted<E extends LiveEntry, R>(model: LiveTv<E, R>): boolean {
  const notes = useStore(model.across?.notes ?? NO_NOTES);
  const awaiting = useStore(model.across?.awaiting ?? NOT_AWAITING);
  return notes.length > 0 || awaiting;
}

/** A window too narrow for two columns: the open category as a button, its ⋯ beside it. */
function NarrowBar<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t } = useTranslator();
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  const { open, expanded } = useCategorySheet(model);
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
      {model.canHide(category) && (
        <CategoryOptionsButton category={category} hide={(c) => model.hide(c)} />
      )}
    </FocusZone>
  );
}

function Page<E extends LiveEntry, R>(
  props: ModelProps<E, R> & { readonly from: ReadableStore<string | null> },
) {
  const { model } = props;
  const { engine, scoped } = useFocusEngine();
  const mode = useUiMode();
  const touch = mode === 'touch';
  const layout = useTouchLayout(mode);
  const both = useMediaQuery(touch ? PAGES_QUERY : COLUMNS_QUERY, !touch);
  const list = useStore(model.list);
  const entry = useMainEntry(model);
  const into = useMainDefault(model, entry);
  const gone = useRailGone(model);
  const salon = model.across?.salon;
  const lines = useSalonLines(
    { notes: model.across?.notes ?? NO_NOTES, salon: salon ?? NO_SALON },
    useStore(model.channels).length,
  );
  const awaited = useFooted(model);
  const footed = salon === undefined ? awaited : lines.length > 0;
  const onEnter = useEnterList(entry);
  const name = useOpenName(model);
  const count = useCount(model);
  const [hovered, onHover] = useHovered();
  const own = useStore(props.from);
  const failing = useFailing(model.across);
  const from = own ?? failing;
  const titleId = scoped('title');
  useFocusFollow(model);
  useChoices(model);

  const frame = touch ? (
    <TouchFrame
      model={model}
      slot={both || gone ? 'none' : layout === 'landscape' ? 'key' : 'chips'}
    />
  ) : (
    <LaptopWall model={model} from={from} hovered={hovered} />
  );
  // The wall's title is the laptop's first heading; elsewhere the page has its own.
  const Heading = touch ? 'h1' : 'h2';
  const heading = (
    <Heading id={titleId} class={UTILITY_CLASSES.visuallyHidden}>
      {count === null ? name : `${name} · ${count.long}`}
    </Heading>
  );
  if (gone) {
    return (
      <div class={cx(styles.page, styles.panel)}>
        {frame}
        {heading}
        {touch && <Caption model={model} from={from} />}
        <RailPanel model={model} />
      </div>
    );
  }
  const under = touch && !footed;
  return (
    <div class={cx(styles.page, both && styles.both, under && styles.under)}>
      {frame}
      <FocusZone
        id="page"
        layout="row"
        defaultChild={both && entry === undefined ? 'rail' : 'main'}
        class={styles.panes}
      >
        {both && <CategoryRail model={model} touch={touch} onEnter={onEnter} />}
        <section class={styles.main} aria-labelledby={titleId}>
          <FocusZone
            id="main"
            layout="column"
            order={1}
            rememberLast={false}
            {...(into === undefined ? {} : { defaultChild: into })}
            class={styles.column}
          >
            {heading}
            {!touch && !both && <NarrowBar model={model} />}
            {touch ? (
              <Caption model={model} from={from} />
            ) : (
              // The wall says what loads, this line only to a screen reader; Cancel, once it is slow, to all.
              <div
                class={cx(!(list.s === 'loading' && list.slow) && UTILITY_CLASSES.visuallyHidden)}
              >
                <StatusLine model={model} />
              </div>
            )}
            <ChannelList
              model={model}
              touch={touch}
              titleId={titleId}
              toRail={() => (both ? engine.focus(scoped('rail')) : model.back())}
              footed={footed}
              {...(touch ? {} : { onHover })}
            />
            {salon === undefined ? (
              <Foot across={model.across} ready={list.s === 'ready'} />
            ) : (
              <SalonFoot lines={list.s === 'ready' ? lines : []} />
            )}
          </FocusZone>
        </section>
      </FocusZone>
    </div>
  );
}

/** Salon's own, the accounts' Live TV together, or the account in use's: another one is another screen. */
export function PageLive({ host }: { readonly host: LiveHost }) {
  const live = useStore(host.live);
  return live.s === 'grouped' ? (
    <Page key={live.key} model={live.model} from={host.from} />
  ) : (
    <Page key={live.key} model={live.model} from={host.from} />
  );
}

export { liveScreen } from './live-root.tsx';
