// "What does your family watch?" (S20, first run, `#/languages`; US-63a; 05 §4.17, §5.4, §7.3):
// a lazy screen with no header but the wordmark (it comes before Home).
// - TV and desktop, two panes: the choice pane at the inline start (the title, the sentence, the
//   four switches, the status line, Save and continue) and the review pane (the section tabs with
//   their counts, then the review list of the selected section). The phone, one column: the same
//   parts top to bottom, Save and continue in a bar at the bottom.
// - Keys (05 §4.17 focus map): Save and continue is focused on arrival, so the defaults take one
//   OK. Right goes to the list (its remembered row; first time, its first row), Up from the first
//   row to the tabs, Left or Back back to the control it came from; Back in the choice pane saves
//   and opens Home. A tab is selected 350 ms after a key lands on it. Group headers and the closing
//   line are in the list but never focused: Up and Down step over them.
// - Mouse and touch: every switch, tab and row is a target; a click or tap toggles. On the phone
//   Back saves and opens Home from anywhere.
// - The phone at any height: upright, the column scrolls as a whole, the review list in its flow
//   as tall as its rows, so no part is ever squeezed to nothing; the section tabs stick to its top
//   and Save and continue to its bottom. On its side (05 §3.1: under 500 high), two panes as on
//   the desktop: the choice pane scrolls under Save and continue, the list fills the rest.
// The list is UI-04's VirtualList of the kit's CheckRows; the switches, tabs and buttons are the
// kit's; a section that failed shows its AppError through US-51a's panel.
// Settings → Content languages (`#/settings/languages`; US-63b; 05 §4.12.1, §4.17 Settings column)
// is the same view: ‹ Back (where there's a pointer or a finger; TV has its Back key) and the title
// "Content languages" instead of the wordmark, the first switch focused on arrival, changes applied
// at once, and Reset to automatic in Save and continue's place (after the list on the phone held
// upright), disabled with "Nothing to reset" until a category was changed by hand, then asking
// first (05 §4.16, Cancel focused). Back in the review pane returns to the choice pane; Back there,
// and on the phone anywhere, is the previous screen's. With two or more servers among the saved
// accounts, "Choices for: ‹accounts› ▾" is the choice pane's first control (US-68): Up from
// Français reaches it, OK opens the list of servers, and the one chosen replaces the switches, the
// counts and the review lists.
import type { AccountId, CatalogueKind } from '@salon/core/domain';
import { derived, writable, type InputEvent, type UiMode } from '@salon/core/ports';
import type { ActionResult, FocusSource, FocusTarget } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import {
  OptionsMenu,
  SegmentedTabs,
  Select,
  Switch,
  type Segment,
} from '../../components/choice.tsx';
import { cx } from '../../components/control.ts';
import { EmptyState, ErrorPanel } from '../../components/feedback.tsx';
import { Dialog } from '../../components/overlays.tsx';
import { CheckRow, RowSkeleton } from '../../components/rows.tsx';
import { LoadingLine } from '../../components/spinner.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { MessageKey } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { AppContextProvider, useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useMediaQuery } from '../../shell/touch-layout.ts';
import type { AppContext, ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { AppErrorPanel } from '../errors/index.ts';
import {
  createLanguagesModel,
  SWITCHES,
  type LanguagesModel,
  type LanguagesVariant,
  type ReviewItem,
  type SectionView,
  type StatusLine,
  type SwitchId,
} from './languages-model.ts';
import type { LanguageServer, LanguageServersView, LoadLanguageServers } from './servers.ts';
import styles from './languages.module.css';

/**
 * The review rows (05 §3.3): 72 TV px, 56 on the phone; 48 on the desktop, where 05 says 44, so a
 * long name keeps its two lines (§4.17). A small gap between rows; the ring's room on TV and the
 * desktop, as the other lists (UI-04's layouts).
 */
const REVIEW_LIST: Readonly<Record<UiMode, ListLayout>> = {
  tv: {
    kind: 'list',
    scroll: 'transform',
    axis: 'block',
    tileSize: 72,
    gap: 8,
    padding: { start: 16, end: 16, cross: 16 },
    anchor: LIST_ANCHOR,
  },
  touch: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 56,
    gap: 4,
    padding: { start: 0, end: 8, cross: 0 },
    anchor: LIST_ANCHOR,
  },
  desktop: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 48,
    gap: 4,
    padding: { start: 8, end: 8, cross: 8 },
    anchor: LIST_ANCHOR,
  },
};

/** Skeleton rows in the phone's column while a section loads. */
const LOADING_ROWS = 5;

/** A list's block size in rem when it holds `count` entries (16 design px = 1 rem). */
function listRem(count: number, layout: ListLayout): number {
  const rows = count * layout.tileSize + Math.max(0, count - 1) * layout.gap;
  return (layout.padding.start + rows + layout.padding.end) / 16;
}

const SWITCH_WORDS = {
  fr: 'languages.switch.fr',
  ar: 'languages.switch.ar',
  en: 'languages.switch.en',
  sub: 'languages.switch.sub',
} as const satisfies Record<SwitchId, MessageKey>;

/** A language's own name carries its `lang` (05 §7.3, §7.6); "Subtitled" is the interface's. */
const SWITCH_LANG: Readonly<Record<SwitchId, string | undefined>> = {
  fr: 'fr',
  ar: 'ar',
  en: 'en',
  sub: undefined,
};

const SECTION_WORDS = {
  live: 'languages.section.live',
  movie: 'languages.section.movie',
  series: 'languages.section.series',
} as const satisfies Record<CatalogueKind, MessageKey>;

const LIST_WORDS = {
  live: 'languages.list.live',
  movie: 'languages.list.movie',
  series: 'languages.list.series',
} as const satisfies Record<CatalogueKind, MessageKey>;

const EMPTY_WORDS = {
  live: 'languages.empty.live',
  movie: 'languages.empty.movie',
  series: 'languages.empty.series',
} as const satisfies Record<CatalogueKind, MessageKey>;

const FAILED_WORDS = {
  live: 'languages.failed.live',
  movie: 'languages.failed.movie',
  series: 'languages.failed.series',
} as const satisfies Record<CatalogueKind, MessageKey>;

const KINDS: readonly CatalogueKind[] = ['live', 'movie', 'series'];

/** A section tab's local focus ID, and back. */
const tabId = (kind: CatalogueKind): string => `tab-${kind}`;
const kindOfTab = (id: string): CatalogueKind | undefined =>
  KINDS.find((kind) => id === tabId(kind) || id.endsWith(`/${tabId(kind)}`));

/**
 * Each section's list has its own focus node, so each keeps its own row (UI-04 DESIGN.md §5); and
 * so does each server shown after the first (US-68), whose categories are other ones.
 */
const listId = (kind: CatalogueKind, turn: number): string =>
  turn === 0 ? `list-${kind}` : `list-${kind}.${String(turn)}`;

const itemKey = (item: ReviewItem): string => item.key;

/** A server by its accounts' nicknames, "Trial Monday · Backup" (US-68 AC1), each its own isolate. */
const serverName = (names: readonly string[]): string => names.map(isolate).join(' · ');

/** The status line's words (05 §4.17). */
function useStatusWords(status: StatusLine): string {
  const { t } = useTranslator();
  if (status.s === 'failed') return t('languages.status.failed');
  if (status.s === 'reset') return t('languages.status.reset', status.count);
  if (status.s === 'server') return t('languages.status.server', serverName(status.names));
  if (status.s === 'changed') {
    const name = t(SWITCH_WORDS[status.id]);
    return status.on
      ? t('languages.status.on', name, status.count)
      : t('languages.status.off', name, status.count);
  }
  const { on } = status;
  if (on.length === SWITCHES.length) return t('languages.status.all');
  if (on.length === 0) return t('languages.status.none');
  // Each name its own isolate, as in the lines above: العربية first keeps its comma and the next
  // name where they belong (05 §7.6).
  const names = on.map((id) => isolate(t(SWITCH_WORDS[id])));
  const last = names.pop() ?? '';
  const list = names.length === 0 ? last : t('languages.status.and', names.join(', '), last);
  return t('languages.status.some', list);
}

/** The tab's count: shown over total, or "–" while loading or after a failure (05 §4.17). */
function countOf(view: SectionView): Segment['count'] {
  if (view.s === 'ready') return { shown: view.review.shown, total: view.review.total };
  return view.s === 'loading' ? 'loading' : 'error';
}

/** A list entry: a group header and the closing line are words; a category is a CheckRow. */
function reviewTile(model: LanguagesModel) {
  return function ReviewTile({ item, control }: TileProps<ReviewItem>) {
    const { t, format } = useTranslator();
    if (item.t === 'row') {
      const { row } = item;
      return (
        <CheckRow
          control={control}
          name={row.category.name}
          ticked={row.shown}
          chips={item.chips}
          changed={row.changedByYou}
          onToggle={() => model.tick(item.kind, row)}
        />
      );
    }
    if (item.t === 'note') return <p class={styles.note}>{t('languages.adult')}</p>;
    const count = format.number(item.count);
    const words =
      item.group === 'yours'
        ? t('languages.group.yours', count)
        : item.group === 'not-sure'
          ? t('languages.group.notsure', count)
          : t('languages.group.other', count);
    return <h2 class={styles.group}>{words}</h2>;
  };
}

/** A skeleton row in the review row's shape while the section loads (05 §4.15.1). */
function Placeholder() {
  return <RowSkeleton art="tick" />;
}

/** The first category row's index; -1 with none. */
const firstRow = (items: readonly ReviewItem[]): number =>
  items.findIndex((item) => item.t === 'row');

function ReviewList(props: {
  readonly model: LanguagesModel;
  readonly kind: CatalogueKind;
  readonly view: SectionView;
  readonly mode: UiMode;
  /** The phone's column: the list in its flow, as tall as its rows (the column scrolls). */
  readonly flow: boolean;
  readonly onBack: () => boolean;
}) {
  const { model, kind, view, mode } = props;
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const Tile = useMemo(() => reviewTile(model), [model]);
  const items = view.s === 'ready' ? view.items : NO_ITEMS;
  const layout = REVIEW_LIST[mode];
  // Elsewhere the box fills the review pane and the list scrolls in it.
  const rows = view.s === 'ready' ? items.length : LOADING_ROWS;
  const size = props.flow ? { blockSize: `${String(listRem(rows, layout))}rem` } : undefined;
  // The handlers read the list on screen, not the one they were made with.
  const latest = useRef(items);
  latest.current = items;
  const id = listId(kind, useStore(model.source).turn);
  const entryIndex = (): number => {
    const now = latest.current;
    const remembered = engine.remembered(scoped(id));
    if (remembered !== undefined && 'index' in remembered) {
      const at =
        remembered.key === undefined
          ? remembered.index
          : now.findIndex((item) => item.key === remembered.key);
      if (now[at]?.t === 'row') return at;
    }
    return Math.max(0, firstRow(now));
  };
  // Up and Down step over the headers and the closing line; Up from the first row goes to the tabs
  // (05 §4.17); Down from the last row stays (no wrapping, §5.3 rule 3). These are key moves, so
  // the phone's column brings them into view like the engine's own.
  const onAction = (event: InputEvent, at: FocusTarget): ActionResult => {
    const { action, phase } = event;
    if ((action !== 'up' && action !== 'down') || phase === 'up' || at.index === undefined) {
      return undefined;
    }
    const now = latest.current;
    const step = action === 'down' ? 1 : -1;
    let next = at.index + step;
    if (now[next]?.t === 'row') return undefined;
    while (next >= 0 && next < now.length && now[next]?.t !== 'row') next += step;
    if (next >= 0 && next < now.length) engine.focus(scoped(id), { index: next, source: 'keys' });
    else if (step < 0) engine.focus(scoped('tabs'), { source: 'keys' });
    return true;
  };
  return (
    <div class={styles.listBox} style={size}>
      <div class={styles.fill}>
        <VirtualList
          key={id}
          id={id}
          items={items}
          loading={view.s === 'loading'}
          itemKey={itemKey}
          Tile={Tile}
          Placeholder={Placeholder}
          label={t(LIST_WORDS[kind])}
          layout={layout}
          entryIndex={entryIndex}
          onAction={onAction}
          onBack={props.onBack}
        />
      </div>
    </div>
  );
}

const NO_ITEMS: readonly ReviewItem[] = [];

/** The app context of an error about `id`: its Replace details, its Status, its facts (US-08, US-50). */
function contextAbout(ctx: AppContext, id: AccountId | null): AppContext {
  const { accounts } = ctx;
  if (accounts === undefined || id === null) return ctx;
  return {
    ...ctx,
    services: {
      ...ctx.services,
      accountStatus: derived(
        [accounts.list],
        ([list]) => list.find((account) => account.id === id)?.status ?? null,
      ),
    },
    replaceActive: writable(accounts.replace(id)),
    statusActive: writable(accounts.status(id)),
  };
}

/** Around an error panel: it is about the account the lists are read from (US-68). */
function AboutSource(props: {
  readonly model: LanguagesModel;
  readonly children: ComponentChildren;
}) {
  const ctx = useApp();
  const { account } = useStore(props.model.source);
  const about = useMemo(() => contextAbout(ctx, account), [ctx, account]);
  return <AppContextProvider value={about}>{props.children}</AppContextProvider>;
}

/** The selected section: its list, the skeleton rows, the empty line, or the panel in place. */
function ReviewArea(props: {
  readonly model: LanguagesModel;
  readonly mode: UiMode;
  readonly flow: boolean;
  readonly onBack: () => boolean;
}) {
  const { model, mode } = props;
  const { t } = useTranslator();
  const kind = useStore(model.selected);
  const view = useStore(model.sections)[kind];
  if (view.s === 'failed') {
    const { error } = view;
    const retry = () => model.retry(kind);
    return (
      <div class={styles.panelArea}>
        {error === null ? (
          // Still not there after 10 s (AC11): no AppError, so the step's own words; the request
          // goes on, and Try again asks again. As browse's stopped load.
          <ErrorPanel
            id="panel"
            title={t(FAILED_WORDS[kind])}
            sentence={t('languages.failed.late')}
            actions={[{ id: 'retry', label: t('languages.retry'), onPress: retry }]}
          />
        ) : (
          // The error table's words and Details (US-51a), "Couldn't load ‹the live categories›"
          // where the condition lets the section name itself.
          <AboutSource model={model}>
            <AppErrorPanel id="panel" error={error} title={t(FAILED_WORDS[kind])} on={{ retry }} />
          </AboutSource>
        )}
      </div>
    );
  }
  if (view.s === 'ready' && view.items.length === 0) {
    return (
      <div class={styles.panelArea}>
        <EmptyState text={t(EMPTY_WORDS[kind])} />
      </div>
    );
  }
  return (
    <>
      {view.s === 'loading' && view.slow && (
        <div class={styles.loading}>
          <LoadingLine text={t('languages.loading')} />
        </div>
      )}
      <ReviewList
        model={model}
        kind={kind}
        view={view}
        mode={mode}
        flow={props.flow}
        onBack={props.onBack}
      />
    </>
  );
}

/** Where Right lands in the review pane: the list, the panel's Try again, or the tabs. */
function useReviewEntry(model: LanguagesModel): string {
  const kind = useStore(model.selected);
  const view = useStore(model.sections)[kind];
  const { turn } = useStore(model.source);
  if (view.s === 'failed') return 'panel';
  if (view.s === 'ready' && view.items.length > 0) return listId(kind, turn);
  return 'tabs';
}

function SectionTabs({
  model,
  stacked,
}: {
  readonly model: LanguagesModel;
  readonly stacked: boolean;
}) {
  const { t } = useTranslator();
  const kind = useStore(model.selected);
  const views = useStore(model.sections);
  return (
    <div class={styles.tabs}>
      <SegmentedTabs
        id="tabs"
        label={t('languages.sections')}
        selected={tabId(kind)}
        segments={KINDS.map((each) => ({
          id: tabId(each),
          label: t(SECTION_WORDS[each]),
          count: countOf(views[each]),
        }))}
        onSelect={(id) => {
          const chosen = kindOfTab(id);
          if (chosen !== undefined) model.select(chosen);
        }}
        stacked={stacked}
      />
    </div>
  );
}

const SERVERS_MENU = 'languages-servers';

/**
 * "Choices for: ‹accounts› ▾" (US-68; 05 §4.17): its list has one row per server, the one shown
 * checked and focused, in the middle on TV and the desktop, a Sheet on touch. Choosing one closes
 * it, and the focus is back here. Under it, when the server shown has two or more accounts, that
 * they share these choices.
 */
function ServerSelect(props: {
  readonly model: LanguagesModel;
  readonly view: LanguageServersView;
  readonly mode: UiMode;
}) {
  const { model, view, mode } = props;
  const { t } = useTranslator();
  const { overlays } = useApp();
  const [expanded, setExpanded] = useState(false);
  const label = t('languages.servers');
  const open = (): void => {
    const { servers, shown } = model.servers.get() ?? view;
    setExpanded(true);
    overlays.openDialog({
      labelledBy: `${SERVERS_MENU}-title`,
      onClose: () => setExpanded(false),
      render: (close) => (
        <div class={cx(mode !== 'touch' && styles.serversMenu)}>
          <OptionsMenu
            id={SERVERS_MENU}
            title={label}
            options={servers.map(({ id, names }: LanguageServer) => ({
              key: id,
              label: serverName(names),
            }))}
            chosen={shown.id}
            onChoose={(id) => {
              close();
              model.chooseServer(id);
            }}
            {...(mode === 'touch' ? { sheet: { onClose: close } } : {})}
          />
        </div>
      ),
    });
  };
  return (
    <div class={styles.servers}>
      <Select
        id="servers"
        label={label}
        value={serverName(view.shown.names)}
        wide={mode === 'touch' ? 'stacked' : 'line'}
        expanded={expanded}
        onOpen={open}
        // First in the pane even when it joins after the switches (its chunk just loaded).
        focus={{ order: -1 }}
      />
      {view.shown.names.length > 1 && (
        <p class={styles.serversShared}>{t('languages.servers.shared')}</p>
      )}
    </div>
  );
}

function Switches({
  model,
  labelledBy,
}: {
  readonly model: LanguagesModel;
  readonly labelledBy: string;
}) {
  const { t } = useTranslator();
  const on = useStore(model.switches);
  return (
    <div role="group" aria-labelledby={labelledBy} class={styles.switches}>
      {SWITCHES.map((id) => (
        <Switch
          key={id}
          id={`switch-${id}`}
          label={t(SWITCH_WORDS[id])}
          on={on[id]}
          onToggle={() => model.toggle(id)}
          {...(SWITCH_LANG[id] === undefined ? {} : { lang: SWITCH_LANG[id] })}
        />
      ))}
    </div>
  );
}

function StatusText({ model }: { readonly model: LanguagesModel }) {
  const words = useStatusWords(useStore(model.status));
  return (
    <p class={styles.status} role="status" aria-live="polite">
      {words}
    </p>
  );
}

/**
 * A phone on its side (05 §3.1: touch and under 500 high), wide enough for two panes: the TV's and
 * the desktop's, the choice pane scrolling under Save and continue and the review list filling the
 * rest. A column there would leave the list a row or two between the tabs and the bar.
 */
const SIDE_BY_SIDE_QUERY = '(min-width: 600px) and (max-height: 499.98px)';

/**
 * A key move (a keyboard on the phone) brings the focused control into view in what scrolls as a
 * whole, clear of what sticks there (the scroll padding): the phone's column, or the choice pane
 * on its side. The review lists elsewhere scroll themselves (UI-04). A finger already shows what
 * it touches (05 §5.6, §5.8).
 */
function bringIntoView(page: HTMLElement | null, at: FocusTarget): void {
  const node = page?.querySelector(`[data-focus-id="${at.id}"]`);
  if (node === null || node === undefined) return;
  const target =
    at.index === undefined
      ? node
      : (node.querySelector(`[data-focus-index="${String(at.index)}"]`) ?? node);
  if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' });
}

/**
 * The phone's column: another section's list starts at its top, under the tabs, when the column
 * had scrolled past them (the column's scroll is one for every section).
 */
function useSectionStart(
  model: LanguagesModel,
  on: boolean,
  refs: {
    readonly page: { readonly current: HTMLElement | null };
    readonly review: { readonly current: HTMLElement | null };
  },
): void {
  const kind = useStore(model.selected);
  useLayoutEffect(() => {
    const page = refs.page.current;
    const review = refs.review.current;
    if (!on || page === null || review === null) return;
    const top =
      review.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
    if (page.scrollTop > top) page.scrollTop = top;
  }, [kind, on, refs]);
}

const RESET_DIALOG = 'languages-reset';

/** Reset to automatic's confirmation (05 §4.16): **Cancel** focused, never the destructive action. */
function ResetDialog(props: {
  readonly count: number;
  readonly cancel: () => void;
  readonly confirm: () => void;
}) {
  const { t } = useTranslator();
  return (
    <Dialog
      id={RESET_DIALOG}
      titleId={`${RESET_DIALOG}-title`}
      title={t('languages.reset.title')}
      safe={`${RESET_DIALOG}.cancel`}
      actions={[
        { id: `${RESET_DIALOG}.cancel`, label: t('languages.reset.cancel'), onPress: props.cancel },
        {
          id: `${RESET_DIALOG}.confirm`,
          label: t('languages.reset.confirm'),
          variant: 'destructive',
          onPress: props.confirm,
        },
      ]}
    >
      <p class={styles.dialogText}>{t('languages.reset.sentence', props.count)}</p>
    </Dialog>
  );
}

/**
 * Settings' main button (US-63 AC10; 05 §4.17): Reset to automatic, after its confirmation, with
 * "12 categories changed by you" under it; disabled with the hint "Nothing to reset" (it keeps the
 * focus, where a confirmed reset leaves it).
 */
function ResetButton({ model }: { readonly model: LanguagesModel }) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const changed = useStore(model.changed);
  const none = changed === 0;
  const open = (): void => {
    overlays.openDialog({
      labelledBy: `${RESET_DIALOG}-title`,
      render: (close) => (
        <ResetDialog
          count={model.changed.get()}
          cancel={close}
          confirm={() => {
            close();
            model.reset();
          }}
        />
      ),
    });
  };
  return (
    <>
      <Button
        id="reset"
        label={t('languages.reset')}
        icon="refresh"
        onPress={open}
        disabled={none}
        haspopup="dialog"
        class={styles.save}
        {...(none ? { reason: t('languages.reset.none') } : {})}
      />
      {!none && <p class={styles.changed}>{t('languages.reset.changed', changed)}</p>}
    </>
  );
}

/** Settings' first line (05 §4.17): ‹ Back where there's a pointer or a finger, then the title. */
function SettingsTop(props: {
  readonly model: LanguagesModel;
  readonly mode: UiMode;
  readonly titleId: string;
}) {
  const { t } = useTranslator();
  return (
    <div class={styles.top}>
      {props.mode !== 'tv' && (
        <div class={styles.backSlot}>
          <Button
            id="back"
            label={t('languages.back')}
            icon="back"
            variant="ghost"
            onPress={() => props.model.back()}
          />
        </div>
      )}
      <h1 id={props.titleId} class={styles.title}>
        {t('languages.settings.title')}
      </h1>
    </div>
  );
}

/** The sentence under the title: the first run says Settings can change it later (05 §4.17). */
const INTRO = {
  'first-run': 'languages.intro',
  settings: 'languages.settings.intro',
} as const satisfies Record<LanguagesVariant, MessageKey>;

function LanguagesView({ model }: ScreenProps<LanguagesModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const settings = model.variant === 'settings';
  const touch = mode === 'touch';
  // The phone: one column, or two panes on its side.
  const sideBySide = useMediaQuery(touch ? SIDE_BY_SIDE_QUERY : null, false);
  const column = touch && !sideBySide;
  const { engine, scoped } = useFocusEngine();
  const titleId = scoped('title');
  const switchesId = scoped('switches-title');
  const reviewEntry = useReviewEntry(model);
  const servers = useStore(model.servers);
  const page = useRef<HTMLDivElement>(null);
  const review = useRef<HTMLElement>(null);
  const refs = useMemo(() => ({ page, review }), []);
  useSectionStart(model, column, refs);
  // Back in the review pane: to the choice pane, the control it came from (05 §5.2 row 6). On the
  // phone, and in the choice pane, Back is Save and continue (row 8's exception, US-63 AC7); in
  // Settings, the previous screen's (row 8): the shell goes on.
  const finish = (): boolean => {
    if (settings) return false;
    model.finish();
    return true;
  };
  const toChoice = (): boolean => {
    if (touch) return finish();
    engine.focus(scoped('choice'));
    return true;
  };
  // A section tab is selected 350 ms after a key lands on it; any other landing cancels.
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    const kind = kindOfTab(at.id);
    model.tabFocused(source === 'keys' && kind !== undefined ? kind : null);
    if (touch && source === 'keys' && (column || at.index === undefined)) {
      bringIntoView(page.current, at);
    }
  };
  const main = settings ? (
    <ResetButton model={model} />
  ) : (
    <Button
      id="save"
      variant="primary"
      label={t('languages.save')}
      onPress={() => model.finish()}
      class={styles.save}
    />
  );
  const panes = (
    <FocusZone
      id="page"
      layout={column ? 'column' : 'row'}
      defaultChild={column && !settings ? 'save' : 'choice'}
      onBack={finish}
      reveal={reveal}
      class={styles.panes}
    >
      <section class={styles.choice} aria-labelledby={titleId}>
        {/* First run: Save and continue (05 §4.17); Settings, and the phone: the first switch. */}
        <FocusZone
          id="choice"
          layout="column"
          defaultChild={settings || column ? 'switch-fr' : 'save'}
        >
          {!settings && (
            <h1 id={titleId} class={styles.title}>
              {t('languages.title')}
            </h1>
          )}
          {servers !== null && <ServerSelect model={model} view={servers} mode={mode} />}
          <p class={styles.intro}>{t(INTRO[model.variant])}</p>
          <h2 id={switchesId} class={UTILITY_CLASSES.visuallyHidden}>
            {t('languages.switches')}
          </h2>
          <Switches model={model} labelledBy={switchesId} />
          <StatusText model={model} />
          {!column && (
            <div class={cx(styles.saveSlot, servers !== null && styles.afterServers)}>{main}</div>
          )}
        </FocusZone>
      </section>
      <section ref={review} class={styles.review} aria-label={t('languages.review')}>
        <FocusZone
          id="review"
          layout="column"
          rememberLast={false}
          defaultChild={reviewEntry}
          onBack={toChoice}
          class={styles.reviewZone}
        >
          <SectionTabs model={model} stacked={touch} />
          <ReviewArea model={model} mode={mode} flow={column} onBack={toChoice} />
        </FocusZone>
      </section>
      {/* The phone held upright: Save and continue sticks to the bottom; Reset follows the list. */}
      {column && <div class={settings ? styles.resetSlot : styles.saveBar}>{main}</div>}
    </FocusZone>
  );
  return (
    <div
      ref={page}
      class={cx(
        styles.page,
        touch && styles.touch,
        column && styles.column,
        sideBySide && styles.sideBySide,
      )}
    >
      {settings ? (
        // ‹ Back above the panes: Up from the first switch reaches it (05 §5.4).
        <FocusZone id="screen" layout="column" defaultChild="page" class={styles.screen}>
          <SettingsTop model={model} mode={mode} titleId={titleId} />
          {panes}
        </FocusZone>
      ) : (
        <>
          {!touch && <p class={styles.wordmark}>{t('shell.app.name')}</p>}
          {panes}
        </>
      )}
    </div>
  );
}

/** The step's screen (a lazy chunk): `languagesFeature` registers it at `/languages`. */
export const languagesScreen: ScreenModule = defineScreen({
  createModel: (ctx) => createLanguagesModel(ctx),
  View: LanguagesView,
});

/**
 * Settings → Content languages (US-63b), in the same chunk: Settings registers its route. With
 * `servers`, the choices of every saved server (US-68).
 */
export const languagesSettingsScreen = (servers?: LoadLanguageServers): ScreenModule =>
  defineScreen({
    createModel: (ctx) => createLanguagesModel(ctx, 'settings', servers),
    View: LanguagesView,
  });
