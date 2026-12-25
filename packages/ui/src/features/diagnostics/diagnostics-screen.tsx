// Diagnostics (S18; US-52a, US-52b; PRD US-52 AC1–AC5; 05 §4.13, §4.15.2, §5.4, §5.8): a lazy screen at
// `/diagnostics`, opened from Settings' row. Top to bottom, as 05 §4.13's wireframe: ‹ Back (not on
// TV) and the title, with **Show report as text** at the line's end (TV, desktop; under the table
// on the phone, as in the wireframe); the facts (app and build, interface, the rules' versions,
// the device data, the browser, the screen, the plays, where the logs are kept); what the browser
// says it plays and **Test the keys** (US-52b, device-report.tsx); the performance table (P50, P90
// and the app's share per event type over the last 50 events, or 05 §4.15.2's line before any);
// then the three logs (timings, keys, errors), newest first, in UI-04's virtual list under
// segmented tabs, which follow what arrives while the page is open.
// - Keys (TV, desktop): ‹ Back and Show report as text (the first focus, 05 §5.4) on the first
//   line · Test the keys · the tabs · the list. On TV the page moves with the focus by one transform
//   (the document never scrolls there), with the keys on the desktop the window scrolls; the list
//   scrolls itself.
// - Mouse and touch: the window scrolls the page, the list its rows; a tap on a tab shows its log.
// - The report opens over the page (05 §4.16's frame; the kit's Sheet on the phone): a read-only
//   text area to select and copy (US-52 AC4; no Clipboard API), Up and Down scroll it on TV.
import { PERF_EVENT_TYPES, type PerfSummary } from '@salon/core/app';
import type { InputEvent, UiMode } from '@salon/core/ports';
import type { ActionResult, FocusSource, FocusTarget } from '@salon/focus';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { SegmentedTabs } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EmptyState } from '../../components/feedback.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { Icon } from '../../icons/index.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { LIST_ANCHOR, type ListLayout, type Padding } from '../../virtual/geometry.ts';
import type { TileProps } from '../../virtual/types.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { measurePage, shiftFor, type PagePlaces } from '../tracks/page-scroll.ts';
import { DeviceFormats, FactLine, FORMATS_ZONE, KEY_TEST_BUTTON } from './device-report.tsx';
import { createDiagnosticsModel, type DiagnosticsModel } from './diagnostics-model.ts';
import styles from './diagnostics.module.css';
import { factsOf } from './facts.ts';
import type { DiagnosticsPageDeps, ErrorRow, KeyRow, LogTab, TimingRow } from './types.ts';
import { LOG_TABS } from './types.ts';
import {
  PERF_TYPE_NAME,
  clockTime,
  errorParts,
  errorTitle,
  joined,
  keyAction,
  keyName,
  keyParts,
  seconds,
  timingParts,
} from './words.ts';

const { tabularNums } = UTILITY_CLASSES;
const ROW_CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill];

/** Ring room as UI-04's layouts keep it: 16 TV px, 8 px on the desktop, none on touch. */
const PADDING: Readonly<Record<UiMode, Padding>> = {
  tv: { start: 16, end: 16, cross: 16 },
  desktop: { start: 8, end: 8, cross: 8 },
  touch: { start: 0, end: 0, cross: 0 },
};

/** Two-line log rows (body and secondary): 88 TV px as a channel row, 64 px elsewhere. */
const LOG_LIST: Readonly<Record<UiMode, ListLayout>> = {
  tv: {
    kind: 'list',
    scroll: 'transform',
    axis: 'block',
    tileSize: 88,
    gap: 8,
    padding: PADDING.tv,
    anchor: LIST_ANCHOR,
  },
  desktop: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 64,
    gap: 4,
    padding: PADDING.desktop,
    anchor: LIST_ANCHOR,
  },
  touch: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: 64,
    gap: 4,
    padding: PADDING.touch,
    anchor: LIST_ANCHOR,
  },
};

const TAB_NAME = {
  timings: 'diagnostics.tab.timings',
  keys: 'diagnostics.tab.keys',
  errors: 'diagnostics.tab.errors',
} as const;

/** The logs list's box, in the page's places: where every row of every tab is revealed. */
const LIST_BOX = 'diagnostics:list-box';

/** The page's places (page-scroll.ts), with the logs list's box when a list shows. */
function measurePlaces(page: HTMLElement, list: HTMLElement | null, view: number): PagePlaces {
  const known = measurePage(page, view);
  if (list === null) return known;
  const origin = page.getBoundingClientRect().top;
  const box = list.getBoundingClientRect();
  const items = new Map(known.items);
  items.set(LIST_BOX, { top: box.top - origin, bottom: box.bottom - origin });
  return { ...known, items };
}

/**
 * The page's `reveal` (05 §5.3 rule 4), as the Audio and subtitles page does it: on TV one
 * transform on the page, with the keys on the desktop the window's scroll; a pointer or a finger
 * already shows what it touches. `reveal` reads no layout: the places are measured after each of
 * the page's renders (a tab change: the page follows `model.tab`), whenever its content changes
 * size (05 §4.15.2's line replaced by the table, a log's empty line by its list, the facts
 * loaded), and on a resize. A log's row takes the whole list box's place, as UI-04's list moves
 * its rows inside it and its rows come and go; the logs' zone while the box isn't measured yet.
 * Test the keys takes the place of its whole section when the screen holds it, so that one picture
 * of the screen has every format (US-52b).
 */
function usePageReveal(mode: UiMode, zones: { readonly formats: string; readonly logs: string }) {
  const page = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const places = useRef<PagePlaces | null>(null);
  const shift = useRef(0);
  const write = (y: number): void => {
    shift.current = y;
    const element = page.current;
    if (element !== null) element.style.transform = y === 0 ? '' : `translateY(${String(-y)}px)`;
  };
  // Measures, and keeps the TV's shift inside the page as it is now (a shorter log, a resize).
  const measure = (): void => {
    const element = page.current;
    if (element === null) return;
    const known = measurePlaces(element, list.current, window.innerHeight);
    places.current = known;
    if (mode === 'tv') write(Math.max(0, Math.min(shift.current, known.end - known.view)));
  };
  const latest = useRef(measure);
  latest.current = measure;
  useLayoutEffect(() => {
    latest.current();
  });
  useLayoutEffect(() => {
    const again = (): void => {
      latest.current();
    };
    window.addEventListener('resize', again);
    const box = content.current;
    const observer =
      box === null || typeof ResizeObserver !== 'function' ? null : new ResizeObserver(again);
    if (box !== null) observer?.observe(box);
    return () => {
      window.removeEventListener('resize', again);
      observer?.disconnect();
    };
  }, []);
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    const known = places.current;
    if (known === null || source === 'pointer' || mode === 'touch') return;
    let id = at.id;
    if (at.index !== undefined) id = known.items.has(LIST_BOX) ? LIST_BOX : zones.logs;
    else if (id.endsWith(`/${KEY_TEST_BUTTON}`)) {
      const box = known.items.get(zones.formats);
      const fits = box !== undefined && box.bottom - box.top + 2 * known.margin <= known.view;
      if (fits) id = zones.formats;
    }
    if (mode === 'tv') write(shiftFor(known, id, shift.current));
    else if (source === 'keys') window.scrollTo(0, shiftFor(known, id, window.pageYOffset));
  };
  return { page, content, list, reveal };
}

/** Re-renders on a resize: the window's size is one of the facts. */
function useResized(): void {
  const [, setCount] = useState(0);
  useEffect(() => {
    const resized = (): void => setCount((n) => n + 1);
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
}

/** The facts (05 §4.13): a label and its value, or a text bar while it loads. */
function Facts({ model }: { readonly model: DiagnosticsModel }) {
  const words = useTranslator();
  const { i18n, ui } = useApp();
  useStore(model.view);
  useStore(model.version);
  useStore(model.device);
  useStore(model.filmDatabase);
  useStore(ui.state);
  useStore(i18n.choice);
  useResized();
  const facts = factsOf(model.factsInput(), words);
  return (
    <dl class={styles.facts} aria-label={words.t('diagnostics.facts')}>
      {facts.map((fact) => (
        <FactLine key={fact.id} fact={fact} />
      ))}
    </dl>
  );
}

/** One type's line: its name, the failed ones under it, then the numbers, "–" when none. */
function PerfLine(props: {
  readonly name: string;
  readonly line: PerfSummary | undefined;
  readonly words: Translator;
}) {
  const { name, line, words } = props;
  const { t, format } = words;
  const value = (ms: number | undefined) =>
    ms === undefined ? t('diagnostics.none') : seconds(ms, words);
  return (
    <tr>
      <th scope="row" class={styles.event}>
        <span class={styles.eventName}>{name}</span>
        {line !== undefined && line.failed > 0 && (
          <span class={styles.eventFailed}>
            {t('diagnostics.perf.failed', format.number(line.failed))}
          </span>
        )}
      </th>
      <td class={styles.number}>{format.number(line?.count ?? 0)}</td>
      <td class={styles.number}>{value(line?.total?.p50)}</td>
      <td class={styles.number}>{value(line?.total?.p90)}</td>
      <td class={styles.number}>{value(line?.app?.p50)}</td>
    </tr>
  );
}

/** The performance log's summary (05 §4.13; US-52 AC2), or 05 §4.15.2's line before any event. */
function Performance({ model }: { readonly model: DiagnosticsModel }) {
  const words = useTranslator();
  const { t } = words;
  const view = useStore(model.view);
  const titleId = useFocusEngine().scoped('perf-title');
  const byType = new Map(view.snapshot.summary.map((line) => [line.type, line]));
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {t('diagnostics.perf.title')}
      </h2>
      {view.snapshot.perf.length === 0 ? (
        <div class={styles.empty}>
          <EmptyState text={t('diagnostics.perf.empty')} />
        </div>
      ) : (
        <table class={styles.table}>
          <thead>
            <tr>
              <th scope="col" class={styles.event}>
                {t('diagnostics.perf.event')}
              </th>
              <th scope="col" class={styles.number}>
                {t('diagnostics.perf.count')}
              </th>
              <th scope="col" class={styles.number}>
                {t('diagnostics.perf.p50')}
              </th>
              <th scope="col" class={styles.number}>
                {t('diagnostics.perf.p90')}
              </th>
              <th scope="col" class={styles.number}>
                {t('diagnostics.perf.app')}
              </th>
            </tr>
          </thead>
          <tbody>
            {PERF_EVENT_TYPES.map((type) => (
              <PerfLine
                key={type}
                name={t(PERF_TYPE_NAME[type])}
                line={byType.get(type)}
                words={words}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** A log's row: the title and its end on the first line, the time and the details under them. */
function LogRow(props: {
  readonly control: TileProps<unknown>['control'];
  readonly title: string;
  readonly end?: string;
  readonly detail: string;
  readonly tone?: 'danger' | 'warning';
}) {
  const { tone } = props;
  return (
    <div {...props.control} role="group" class={cx(styles.row, ...ROW_CONTROL)}>
      <span class={styles.rowLine}>
        {tone !== undefined && (
          <span class={cx(styles.rowIcon, styles[tone])}>
            <Icon name={tone === 'danger' ? 'alert' : 'warning'} />
          </span>
        )}
        <span class={styles.rowTitle} dir="auto">
          {props.title}
        </span>
        {props.end !== undefined && <span class={cx(styles.rowEnd, tabularNums)}>{props.end}</span>}
      </span>
      <span class={styles.rowDetail}>{props.detail}</span>
    </div>
  );
}

function TimingTile({ item, control }: TileProps<TimingRow>) {
  const words = useTranslator();
  const { event } = item;
  const failed = event.outcome !== 'ok';
  return (
    <LogRow
      control={control}
      title={words.t(PERF_TYPE_NAME[event.type])}
      end={seconds(event.totalMs, words)}
      detail={joined([
        clockTime(event.at),
        ...timingParts(event, words, (ms) => seconds(ms, words)),
      ])}
      {...(failed ? { tone: 'danger' as const } : {})}
    />
  );
}

function KeyTile({ item, control }: TileProps<KeyRow>) {
  const words = useTranslator();
  return (
    <LogRow
      control={control}
      title={keyName(item, words)}
      end={keyAction(item, words)}
      detail={joined([clockTime(item.event.at), ...keyParts(item, words)])}
    />
  );
}

function ErrorTile({ item, control }: TileProps<ErrorRow>) {
  const words = useTranslator();
  const warning = item.kind === 'log' && item.entry.level === 'warn';
  return (
    <LogRow
      control={control}
      title={errorTitle(item)}
      detail={joined([clockTime(item.at), ...errorParts(item, words)])}
      tone={warning ? 'warning' : 'danger'}
    />
  );
}

const rowKey = (row: { readonly key: string }): string => row.key;

/** A log's rows in the virtual list, or its empty line (05 §4.15.2). */
function LogList(props: {
  readonly model: DiagnosticsModel;
  readonly tab: LogTab;
  readonly mode: UiMode;
  readonly labelledBy: string;
  /** The list's box, measured for the page's `reveal`. */
  readonly box: RefObject<HTMLDivElement>;
}) {
  const { t } = useTranslator();
  const view = useStore(props.model.view);
  const { tab, mode } = props;
  const common = {
    id: `log.${tab}`,
    order: 1,
    itemKey: rowKey,
    label: { labelledBy: props.labelledBy },
    layout: LOG_LIST[mode],
  };
  const empty = {
    timings: view.timings.length === 0 ? t('diagnostics.perf.empty') : null,
    keys: view.keys.length === 0 ? t('diagnostics.keys.empty') : null,
    errors: view.errors.length === 0 ? t('diagnostics.errors.empty') : null,
  }[tab];
  if (empty !== null) {
    return (
      <div class={styles.listEmpty}>
        <EmptyState text={empty} />
      </div>
    );
  }
  return (
    <div class={styles.listBox} ref={props.box}>
      <div class={styles.fill}>
        {tab === 'timings' && (
          <VirtualList key={tab} {...common} items={view.timings} Tile={TimingTile} />
        )}
        {tab === 'keys' && <VirtualList key={tab} {...common} items={view.keys} Tile={KeyTile} />}
        {tab === 'errors' && (
          <VirtualList key={tab} {...common} items={view.errors} Tile={ErrorTile} />
        )}
      </div>
    </div>
  );
}

/** The three logs under their tabs, each with its count. */
function Logs(props: {
  readonly model: DiagnosticsModel;
  readonly mode: UiMode;
  readonly box: RefObject<HTMLDivElement>;
}) {
  const { model, mode } = props;
  const { t } = useTranslator();
  const view = useStore(model.view);
  const tab = useStore(model.tab);
  const { scoped } = useFocusEngine();
  const titleId = scoped('logs-title');
  const counts: Readonly<Record<LogTab, number>> = {
    timings: view.timings.length,
    keys: view.keys.length,
    errors: view.errors.length,
  };
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <h2 id={titleId} class={styles.heading}>
        {t('diagnostics.logs')}
      </h2>
      <FocusZone id="logs" layout="column" order={3}>
        <div class={styles.tabs}>
          <SegmentedTabs
            id="tabs"
            label={t('diagnostics.logs')}
            segments={LOG_TABS.map((id) => ({ id, label: t(TAB_NAME[id]), count: counts[id] }))}
            selected={tab}
            onSelect={(id) => model.selectTab(id as LogTab)}
          />
        </div>
        <LogList model={model} tab={tab} mode={mode} labelledBy={titleId} box={props.box} />
      </FocusZone>
    </section>
  );
}

/** How far Up or Down moves the report's text: three lines. */
const SCROLL_LINES = 3;

/** The text area's line and its room to scroll, measured once per layout. */
interface TextRoom {
  readonly step: number;
  readonly max: number;
}

/**
 * Up and Down scroll the report's text by SCROLL_LINES, and leave it at its ends (the engine then
 * moves the focus: Down to the buttons). Its room is measured after the first render and on a
 * resize, never on a key press (05 §5.3 rule 2): a key press only writes `scrollTop`, from where a
 * scroll by the pointer or a finger last left it.
 */
function useTextScroll(area: RefObject<HTMLTextAreaElement>) {
  const room = useRef<TextRoom>({ step: 0, max: 0 });
  const top = useRef(0);
  useLayoutEffect(() => {
    const text = area.current;
    if (text === null) return undefined;
    const measure = (): void => {
      const line = Number.parseFloat(getComputedStyle(text).lineHeight) || 24;
      room.current = {
        step: SCROLL_LINES * line,
        max: Math.max(0, text.scrollHeight - text.clientHeight),
      };
    };
    const scrolled = (): void => {
      top.current = text.scrollTop;
    };
    measure();
    window.addEventListener('resize', measure);
    text.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      window.removeEventListener('resize', measure);
      text.removeEventListener('scroll', scrolled);
    };
  }, [area]);
  return (event: InputEvent): ActionResult => {
    const text = area.current;
    if (text === null || (event.action !== 'up' && event.action !== 'down')) return undefined;
    const { step, max } = room.current;
    const up = event.action === 'up';
    if (up ? top.current <= 0 : top.current >= max) return undefined;
    if (event.phase !== 'up') {
      top.current = Math.min(max, Math.max(0, top.current + (up ? -step : step)));
      text.scrollTop = top.current;
    }
    return true;
  };
}

const REPORT_TITLE_ID = 'diagnostics-report-title';

/**
 * The report's text: a read-only text area in a box that holds the focus, as UI-02b's TextField
 * does, so no keyboard opens on a TV; a click or a tap puts the DOM focus in the text to select
 * it. Its own component, so the box registers inside the report's trap.
 */
function ReportText(props: {
  readonly text: string;
  readonly area: RefObject<HTMLTextAreaElement>;
  readonly tv: boolean;
}) {
  const { area, tv } = props;
  const onAction = useTextScroll(area);
  const box = useControl('report.text', undefined, { onAction });
  return (
    <div
      ref={box}
      class={cx(styles.reportBox, FOCUS_RING_CLASSES.ring)}
      tabIndex={-1}
      onClick={() => {
        if (!tv) area.current?.focus({ preventScroll: true });
      }}
    >
      <textarea
        ref={area}
        class={styles.reportText}
        readOnly
        tabIndex={-1}
        inputMode="none"
        spellcheck={false}
        aria-labelledby={REPORT_TITLE_ID}
        value={props.text}
      />
    </div>
  );
}

/**
 * The report (US-52 AC4): the sentence, the text, then **Select all** (not on TV, where nothing
 * can be copied), which selects the text for the system's copy, and Close; nothing is uploaded.
 */
function ReportPanel(props: { readonly text: string; readonly close: () => void }) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const tv = mode === 'tv';
  const area = useRef<HTMLTextAreaElement>(null);
  const titleId = REPORT_TITLE_ID;
  const selectAll = (): void => {
    const text = area.current;
    if (text === null) return;
    text.focus({ preventScroll: true });
    text.select();
    text.setSelectionRange(0, text.value.length);
  };
  const body = (
    <div class={styles.reportBody}>
      <p class={styles.reportSentence}>
        {t(tv ? 'diagnostics.report.sentence.tv' : 'diagnostics.report.sentence')}
      </p>
      <ReportText text={props.text} area={area} tv={tv} />
      <FocusZone id="report.actions" layout="row" class={styles.reportActions}>
        {!tv && (
          <Button
            id="report.select"
            label={t('diagnostics.report.select')}
            onPress={selectAll}
            class={styles.reportAction}
          />
        )}
        {mode !== 'touch' && (
          <Button
            id="report.close"
            label={t('diagnostics.report.close')}
            variant="primary"
            onPress={props.close}
            class={styles.reportAction}
          />
        )}
      </FocusZone>
    </div>
  );
  if (mode === 'touch') {
    return (
      <Sheet
        id="report"
        titleId={titleId}
        title={t('diagnostics.report.title')}
        onClose={props.close}
        defaultChild="report.text"
      >
        {body}
      </Sheet>
    );
  }
  return (
    <FocusZone
      id="report"
      type="trap"
      layout="column"
      defaultChild="report.text"
      class={styles.panel}
    >
      <h2 id={titleId} class={styles.panelTitle}>
        {t('diagnostics.report.title')}
      </h2>
      {body}
    </FocusZone>
  );
}

function DiagnosticsPage({ model }: ScreenProps<DiagnosticsModel>) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const mode = useUiMode();
  // A tab change renders the page again, so its places are measured with the new log's (reveal).
  useStore(model.tab);
  const { scoped } = useFocusEngine();
  const { page, content, list, reveal } = usePageReveal(mode, {
    formats: scoped(FORMATS_ZONE),
    logs: scoped('logs'),
  });
  const openReport = (): void => {
    const text = model.report();
    overlays.openDialog({
      labelledBy: REPORT_TITLE_ID,
      render: (close) => <ReportPanel text={text} close={close} />,
    });
  };
  // The page's main button (05 §5.4: the first focus). TV and desktop: at the end of the title's
  // line, so the first focus shows the page from its top (on TV the facts and the table fill the
  // screen: under the table it would start the page scrolled). The phone: under the table, as 05
  // §4.13's wireframe has it; its line has no room left.
  const touch = mode === 'touch';
  const report = (
    <Button
      id="report"
      label={t('diagnostics.report')}
      icon="list"
      variant="primary"
      haspopup="dialog"
      focus={{ order: 2 }}
      onPress={openReport}
    />
  );
  return (
    <div class={styles.page} ref={page}>
      <FocusZone id="page" layout="column" defaultChild={touch ? 'report' : 'top'} reveal={reveal}>
        <div class={styles.content} ref={content}>
          <FocusZone id="top" layout="row" order={0} defaultChild="report" class={styles.top}>
            {/* ‹ Back where there's a pointer or a finger (05 P4, §5.6); TV has its Back key. */}
            {mode !== 'tv' && (
              <div class={styles.backSlot}>
                <Button
                  id="back"
                  label={t('diagnostics.back')}
                  icon="back"
                  variant="ghost"
                  focus={{ order: 0 }}
                  onPress={() => model.back()}
                />
              </div>
            )}
            <h1 class={styles.title}>{t('diagnostics.title')}</h1>
            {!touch && <div class={styles.reportTop}>{report}</div>}
          </FocusZone>
          <Facts model={model} />
          <DeviceFormats model={model} />
          <Performance model={model} />
          {touch && <div class={styles.reportSlot}>{report}</div>}
          <Logs model={model} mode={mode} box={list} />
        </div>
      </FocusZone>
    </div>
  );
}

/** The page (a lazy chunk): `diagnosticsPage(deps)` loads it behind Settings' row. */
export function diagnosticsScreen(deps: DiagnosticsPageDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx) => createDiagnosticsModel(ctx, deps),
    View: DiagnosticsPage,
  });
}
