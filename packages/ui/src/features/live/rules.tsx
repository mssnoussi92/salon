// What Live TV's two looks share (US-19, US-67; 05 §4.6, §4.14, §4.15): the TV's (./live-screen.tsx) and
// the page of the phone, the Fold and the laptop (./page-live.tsx). The words of a category and its
// count, the lines and panels in the list's place, and the rules that read the focus: the rail that
// opens what has the focus, the list that is entered once it is there. No look of a row: each has its own.
import type { GroupNote, ReadingState } from '@salon/core/app';
import { writable, type ReadableStore } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useCategoryChoices } from '../../shell/stage/use-stage.ts';
import { useStore } from '../../shell/use-store.ts';
import { AppErrorPanel } from '../errors/index.ts';
import { isWhole, selectedIn, useCategoryName } from './entries.ts';
import { AboutFailing } from './from.tsx';
import { starIdOf } from './lists.ts';
import { RAIL_PANEL } from './switched.ts';
import type { ListState, LiveEntry, LiveTv } from './live-view.ts';
import styles from './rules.module.css';

const NO_NOTES: ReadableStore<readonly GroupNote[]> = writable([]);
const NOT_LATE: ReadableStore<boolean> = writable(false);
const NO_SPAN: ReadableStore<number> = writable(1);
const NO_READING: ReadableStore<ReadingState | null> = writable(null);

/**
 * The focus rules that read the engine (05 §4.6, §5.4): the rail's focus selects its category
 * after 350 ms, or `waitMs` (on the TV's stage: shell/tv/rail.ts), and the list's focus (on a row or its star) is remembered per category.
 */
export function useFocusFollow<E extends LiveEntry, R>(model: LiveTv<E, R>, waitMs?: number): void {
  const { engine, scoped } = useFocusEngine();
  useLayoutEffect(
    () =>
      engine.focused.subscribe((target) => {
        const index = target?.index;
        const rail = model.rail.get();
        if (target?.id === scoped('rail') && index !== undefined && rail.s === 'ready') {
          model.focusCategory(rail.shown[index]?.id ?? null, waitMs);
          return;
        }
        model.focusCategory(null);
        const listId = model.listId.get();
        const inList = target?.id === scoped(listId) || target?.id === scoped(starIdOf(listId));
        if (inList && index !== undefined) {
          model.remember(model.channels.get()[index] ?? null);
        }
      }),
    [engine, scoped, model, waitMs],
  );
}

/** The title's count (05 §4.6): in full, and as the phone shortens it. */
interface Count {
  readonly long: string;
  readonly short: string;
}

/** "124 channels" once the list is there; "124 channels · 2 accounts" for an entry of several. */
export function useCount<E extends LiveEntry, R>(model: LiveTv<E, R>): Count | null {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const spans = useStore(model.across?.spans ?? NO_SPAN);
  const reading = useStore(model.across?.salon?.reading ?? NO_READING);
  if (list.s !== 'ready') return null;
  const here = t('live.count', list.channels.length);
  // Some of the entry's lists aren't here (US-72): the count is no total.
  const count = isWhole(reading) ? here : t('live.salon.count.more', here);
  if (spans < 2) return { long: count, short: count };
  return {
    long: `${count} · ${t('live.accounts', spans)}`,
    short: `${count} · ${t('live.accounts.short', spans)}`,
  };
}

/** The open category's name as a line of the interface shows it; "Live TV" until one is open. */
export function useOpenName<E extends LiveEntry, R>(model: LiveTv<E, R>): string {
  const { t } = useTranslator();
  const nameOf = useCategoryName();
  const category = useStore(model.selected);
  return category === null ? t('header.tab.live') : isolate(nameOf(category));
}

/**
 * Hide this category, and how many channels it has (J3; 05 §4.7): the accounts' sheet on the TV and
 * the laptop, the title line's ⋯ on touch.
 */
export function useChoices<E extends LiveEntry, R>(model: LiveTv<E, R>): void {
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

/** What every part of the screen takes: the model behind it. */
export interface ModelProps<E extends LiveEntry, R> {
  readonly model: LiveTv<E, R>;
}

/** "Loading the categories…" or "Loading Sports…"; null when nothing loads. */
export function useLoadingWords<E extends LiveEntry, R>(model: LiveTv<E, R>): string | null {
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  const list = useStore(model.list);
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  if (rail.s === 'loading') return t('live.loading.categories');
  return list.s === 'loading' && category !== null ? t('live.loading', nameOf(category)) : null;
}

/**
 * The line over the list while it loads: "Loading the categories…" or "Loading Sports…" (the
 * kit's line shows itself after 500 ms), after 8 s "The provider is slow to answer." and Cancel
 * (05 §4.15.1). Nothing otherwise.
 */
export function StatusLine<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t } = useTranslator();
  const list = useStore(model.list);
  const loading = useLoadingWords(model);
  if (list.s === 'loading' && list.slow) {
    return (
      <FocusZone id="slow" layout="row" order={1} class={cx(styles.status, styles.slow)}>
        <p class={styles.slowText} role="status">
          {t('live.slow')}
        </p>
        <Button
          id="cancel"
          label={t('live.cancel')}
          variant="ghost"
          onPress={() => model.cancel()}
        />
      </FocusZone>
    );
  }
  if (loading === null) return null;
  return (
    <div class={styles.status}>
      <LoadingLine text={loading} />
    </div>
  );
}

/** The empty state's Try again, when an account is missing from what came. */
const EMPTY_RETRY = 'retry';

/** An account is left out of what is on screen: trying again may bring its channels. */
function useWithout<E extends LiveEntry, R>(model: LiveTv<E, R>): boolean {
  return useStore(model.across?.notes ?? NO_NOTES).length > 0;
}

interface PanelProps<E extends LiveEntry, R> extends ModelProps<E, R> {
  readonly list: ListState<R>;
  readonly toRail: () => void;
}

/** The panel in the list's place (05 §4.14.1, §4.15.2): empty, failed, cancelled, too large. */
export function Panel<E extends LiveEntry, R>(props: PanelProps<E, R>) {
  return (
    <div class={styles.panelArea}>
      <PanelWords {...props} />
    </div>
  );
}

function PanelWords<E extends LiveEntry, R>(props: PanelProps<E, R>) {
  const { t } = useTranslator();
  const { model, list } = props;
  const category = useStore(model.selected);
  const nameOf = useCategoryName();
  const without = useWithout(model);
  const retry = () => model.retry();
  if (list.s === 'ready') {
    // The accounts that answered have nothing here, but one didn't answer (the foot says which).
    return without ? (
      <EmptyState
        text={t('live.empty')}
        action={{ id: EMPTY_RETRY, label: t('live.retry'), onPress: retry }}
      />
    ) : (
      <EmptyState text={t('live.empty')} />
    );
  }
  if (list.s !== 'failed' && list.s !== 'cancelled') return null;
  const name = category === null ? '' : nameOf(category);
  if (list.s === 'cancelled') {
    // The user stopped a slow load (05 §4.15.1): not an error, so not the error table's.
    return (
      <ErrorPanel
        id="panel"
        icon="info"
        alert={false}
        title={t('live.failed', name)}
        sentence={t('live.failed.cancelled')}
        actions={[{ id: 'retry', label: t('live.retry'), onPress: retry }]}
      />
    );
  }
  // The error table's words (US-51a), "Couldn't load ‹Sports›" where the condition lets the
  // category name itself. The byte guard's Back (ADR-0004 §7) goes to the categories, where
  // another one can be chosen; one page has no categories beside the list, so its Back is the screen's
  // (05 §5.2 row 9: Home).
  return (
    <AboutFailing across={model.across}>
      <AppErrorPanel
        id="panel"
        error={list.error}
        context={{ live: true }}
        title={t('live.failed', name)}
        on={{ retry, back: props.toRail }}
      />
    </AboutFailing>
  );
}

const AGAIN = 'again';

/** The panel in place of the whole screen: the categories didn't load, or none is shown. */
export function RailPanel<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t } = useTranslator();
  const { other } = model;
  const { engine, scoped } = useFocusEngine();
  const state = useStore(model.rail).s;
  const was = useRef({ state, isOnRetry: false });
  // While it renders, as the button is about to go: silence became a failure under the focus.
  if (was.current.state !== state) {
    was.current = { state, isOnRetry: engine.focused.get()?.id === scoped(AGAIN) };
  }
  useLayoutEffect(() => {
    if (state === 'failed' && was.current.isOnRetry) engine.focus(scoped('panel'));
  }, [engine, scoped, state]);
  const panel = <RailWords model={model} />;
  if (other === undefined) return panel;
  return (
    <FocusZone id={RAIL_PANEL} layout="column" class={styles.stuck}>
      {panel}
      <Button
        id="other-list"
        variant="secondary"
        label={other.name(t, false)}
        onPress={() => other.open()}
      />
    </FocusZone>
  );
}

function RailWords<E extends LiveEntry, R>({ model }: ModelProps<E, R>) {
  const { t } = useTranslator();
  const rail = useStore(model.rail);
  if (rail.s === 'failed') {
    return (
      <div class={styles.panelArea}>
        <AboutFailing across={model.across}>
          <AppErrorPanel
            id="panel"
            error={rail.error}
            context={{ live: true }}
            title={t('live.failed.categories')}
            on={{ retry: () => model.retry() }}
          />
        </AboutFailing>
      </div>
    );
  }
  if (rail.s === 'loading') {
    return (
      <div class={styles.panelArea}>
        <EmptyState
          text={t('live.late')}
          action={{
            id: AGAIN,
            label: t('live.late.again'),
            icon: 'refresh',
            onPress: () => model.other?.again(),
          }}
        />
      </div>
    );
  }
  if (rail.s === 'ready' && rail.shown.length === 0) {
    // Every category hidden (05 §4.15.2): the one action is Content languages.
    return (
      <div class={styles.panelArea}>
        {rail.total === 0 ? (
          <EmptyState text={t(model.across === undefined ? 'live.none' : 'live.none.all')} />
        ) : (
          <EmptyState
            text={t('live.hidden')}
            action={{
              id: 'languages',
              label: t('live.hidden.action'),
              icon: 'language',
              onPress: () => model.openLanguages(),
            }}
          />
        )}
      </div>
    );
  }
  return null;
}

/** Whether the rail can't be shown: it failed, it is silent, or no category is left to show. */
export function useRailGone<E extends LiveEntry, R>(model: LiveTv<E, R>): boolean {
  const rail = useStore(model.rail);
  const isLate = useStore(model.other?.late ?? NOT_LATE);
  return isLate || rail.s === 'failed' || (rail.s === 'ready' && rail.shown.length === 0);
}

/** Where the focus enters the list's column: the list, the panel, else nothing yet. */
export function useMainEntry<E extends LiveEntry, R>(model: LiveTv<E, R>): string | undefined {
  const list = useStore(model.list);
  const listId = useStore(model.listId);
  const without = useWithout(model);
  if (list.s === 'ready' && list.channels.length > 0) return listId;
  if (list.s === 'ready' && without) return EMPTY_RETRY;
  if (list.s === 'failed' || list.s === 'cancelled') return 'panel';
  return undefined;
}

/**
 * Where the list's column takes the focus: its `entry` (`useMainEntry`), or the slow line's Cancel while
 * it is all the column has to offer (05 §4.15.1).
 */
export function useMainDefault<E extends LiveEntry, R>(
  model: LiveTv<E, R>,
  entry: string | undefined,
): string | undefined {
  const list = useStore(model.list);
  return entry ?? (list.s === 'loading' && list.slow ? 'slow' : undefined);
}

/**
 * The focus starts in the list (05 §4.6), once the first category's channels are there (`shown`):
 * unless the focus has left the screen (a header tab), is in the list already, or has moved on the rail
 * meanwhile (another category looked at, or chosen). Back from the player on the channel a zap moved it
 * to (US-20; 05 §4.11.3), it lands there.
 */
export function useListEntry<E extends LiveEntry, R>(model: LiveTv<E, R>, shown: boolean): void {
  const { engine, scope, scoped } = useFocusEngine();
  const listId = useStore(model.listId);
  const settled = useRef(false);
  const first = useRef<string | null>(null);
  if (first.current === null && model.selected.get() !== null) first.current = listId;
  useLayoutEffect(() => {
    if (settled.current || !shown) return;
    settled.current = true;
    const land = model.landing();
    if (land !== null) {
      // Once the shell has given the screen its saved focus (its effect runs after this one).
      void Promise.resolve().then(() => {
        const now = engine.focused.get();
        if (now !== null && !now.id.startsWith(`${scope}/`)) return;
        engine.focus(scoped(model.listId.get()), { index: land });
      });
      return;
    }
    const at = engine.focused.get();
    if (listId !== first.current) return;
    if (at !== null && (!at.id.startsWith(`${scope}/`) || at.id === scoped(listId))) return;
    const rail = model.rail.get();
    if (
      at?.id === scoped('rail') &&
      (rail.s !== 'ready' || at.index !== selectedIn(model, rail.shown))
    ) {
      return;
    }
    engine.focus(scoped(listId));
  }, [engine, scope, scoped, listId, shown, model]);
}

/**
 * OK on the rail moves the focus into the list's column (`main`) once the new category is drawn, not on
 * the old list: to the first channel, or the panel if the category fails (`entry`); it stays on the rail
 * meanwhile (05 §4.15.1), and a move made meanwhile (an arrow, a tab) wins. The screen waits, not the
 * engine: a zone entered while its list loads would take the first node to get a count, the stars'
 * (UI-04 DESIGN.md §8: the second node registers first).
 */
export function useEnterList(entry: string | undefined): () => void {
  const { engine, scoped } = useFocusEngine();
  const enteredFrom = useRef<FocusTarget | null>(null);
  const [entering, setEntering] = useState(0);
  useLayoutEffect(() => {
    const from = enteredFrom.current;
    if (from === null || entry === undefined) return;
    enteredFrom.current = null;
    const at = engine.focused.get();
    if (at?.id === from.id && at.index === from.index) engine.focus(scoped('main'));
  }, [entering, entry, engine, scoped]);
  return useMemo(
    () => () => {
      enteredFrom.current = engine.focused.get();
      setEntering((n) => n + 1);
    },
    [engine],
  );
}
