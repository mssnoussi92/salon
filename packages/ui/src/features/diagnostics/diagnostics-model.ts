// The Diagnostics screen's model (US-52a; ADR-0014 §4): framework-free stores and methods, no I/O
// in the view. It reads CORE-14's snapshot when the screen opens, asks `ready()` for what earlier
// sessions kept, and reads it again after each change, at most every REFRESH_MS. Every snapshot is
// masked again (scrub.ts) before anything shows it: the view and the report read only this one.
// The key test (US-52b) is the only thing that records a key, from `startKeyTest` to `stopKeyTest`.
import type { DiagnosticsSnapshot, KeyInput } from '@salon/core/app';
import { ADULT_KEYWORD_RULES, LANGUAGE_RULES_VERSION } from '@salon/core/domain';
import { writable, type LogEntry, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import type { VersionState } from '../settings/types.ts';
import { filmDatabaseOf, type FilmDatabaseKey } from '../settings/film-database.ts';
import { fetchVersionJson, parseVersionInfo } from '../settings/version.ts';
import type { FactsInput } from './facts.ts';
import { factsOf } from './facts.ts';
import { buildReport } from './report.ts';
import { createScrubber } from './scrub.ts';
import type {
  DeviceReport,
  DiagnosticsPageDeps,
  DiagnosticsView,
  ErrorRow,
  KeyRow,
  LogTab,
  TimingRow,
} from './types.ts';

/** How often, at most, the page reads the snapshot again while events arrive. */
export const REFRESH_MS = 250;

/**
 * The key test ends by itself after this long without a key: a remote whose Back Salon doesn't know
 * is never caught in it, and a test that was forgotten stops listening.
 */
export const KEY_TEST_IDLE_MS = 30_000;

/** A TV may send Back as a key and then as a history step: the second is still told apart. */
const LAST_BACK_MS = 2_000;

export interface DiagnosticsModel extends ScreenModel {
  /** The snapshot, masked, and its three logs newest first. */
  readonly view: ReadableStore<DiagnosticsView>;
  /** `/version.json`, as Settings' About pane reads it. */
  readonly version: ReadableStore<VersionState>;
  /** What the browser answers; null until it has. */
  readonly device: ReadableStore<DeviceReport | null>;
  /** The film database's key on the home server (CMP-06); null: nothing to say. */
  readonly filmDatabase: ReadableStore<FilmDatabaseKey | null>;
  /** The log the list shows. */
  readonly tab: ReadableStore<LogTab>;
  selectTab(tab: LogTab): void;
  /** What the facts are written from, now. */
  factsInput(): FactsInput;
  /** Records each key pressed from now on; `idle` after KEY_TEST_IDLE_MS without one. */
  startKeyTest(idle: () => void): void;
  /** Stops recording. Left with Back, that Back alone is still taken: how it comes differs by TV. */
  stopKeyTest(withBack: boolean): void;
  /** "Show report as text": the report now, in the interface language. */
  report(): string;
  /** ‹ Back (05 P4): what the Back key does. */
  back(): void;
}

type Scrub = (text: string) => string;

function cleanEntry(entry: LogEntry, scrub: Scrub): LogEntry {
  const message = scrub(entry.message);
  const { fields } = entry;
  if (fields === undefined) return { ...entry, message };
  const clean: Record<string, string | number | boolean | null> = {};
  for (const key of Object.keys(fields)) {
    const value = fields[key];
    if (value !== undefined) clean[scrub(key)] = typeof value === 'string' ? scrub(value) : value;
  }
  return { ...entry, message, fields: clean };
}

/** The snapshot with every free text masked again: ids, key names, error details, log entries. */
function cleanSnapshot(snapshot: DiagnosticsSnapshot, scrub: Scrub): DiagnosticsSnapshot {
  return {
    ...snapshot,
    perf: snapshot.perf.map((event) =>
      event.id === undefined ? event : { ...event, id: scrub(event.id) },
    ),
    keys: snapshot.keys.map((key) => ({ ...key, key: scrub(key.key), code: scrub(key.code) })),
    errors: snapshot.errors.map((record) =>
      record.details === undefined ? record : { ...record, details: scrub(record.details) },
    ),
    logs: snapshot.logs.map((entry) => cleanEntry(entry, scrub)),
  };
}

/**
 * Rows newest first, keyed by their place: `prefix:0` is always the newest. The list's focus and
 * scroll follow keys (UI-04 §5), so they stay in place while new rows arrive above and the rows
 * move under them. Keyed by event, the focus would move away from the top as rows arrive, so Up
 * could never reach the first row and the tabs.
 */
function byPlace<T, R>(rows: readonly T[], prefix: string, row: (key: string, item: T) => R): R[] {
  return rows.map((item, place) => row(`${prefix}:${String(place)}`, item));
}

/** The page's view of a masked snapshot. */
export function viewOf(snapshot: DiagnosticsSnapshot): DiagnosticsView {
  const timings = byPlace([...snapshot.perf].reverse(), 'perf', (key, event): TimingRow => ({
    key,
    event,
  }));
  const keys = byPlace([...snapshot.keys].reverse(), 'key', (key, event): KeyRow => ({
    key,
    event,
  }));
  // Newest first; at the same time, the error record before the log line that told of it.
  const errors = [
    ...[...snapshot.errors].reverse().map((record) => ({ at: record.at, record })),
    ...snapshot.logs
      .filter((entry) => entry.level === 'warn' || entry.level === 'error')
      .reverse()
      .map((entry) => ({ at: entry.at, entry })),
  ].sort((a, b) => b.at - a.at);
  return {
    snapshot,
    timings,
    keys,
    errors: byPlace(errors, 'error', (key, row): ErrorRow =>
      'record' in row
        ? { key, at: row.at, kind: 'record', record: row.record }
        : { key, at: row.at, kind: 'log', entry: row.entry },
    ),
  };
}

export function createDiagnosticsModel(
  ctx: AppContext,
  deps: DiagnosticsPageDeps,
): DiagnosticsModel {
  const scrub = createScrubber(deps.hosts);
  const read = (): DiagnosticsView => viewOf(cleanSnapshot(deps.diagnostics.snapshot(), scrub));
  const view = writable<DiagnosticsView>(read());
  const version = writable<VersionState>({ s: 'loading' });
  const device = writable<DeviceReport | null>(null);
  const filmDatabase = writable<FilmDatabaseKey | null>(null);
  const tab = writable<LogTab>('timings');
  let disposed = false;
  let pending: Unsubscribe | undefined;

  const refresh = (): void => {
    if (!disposed) view.set(read());
  };
  const stopListening = deps.diagnostics.onChange(() => {
    if (pending !== undefined || disposed) return;
    pending = ctx.clock.after(REFRESH_MS, () => {
      pending = undefined;
      refresh();
    });
  });
  // What earlier sessions kept, once salon-diag is read (CORE-14: it never rejects).
  void deps.diagnostics.ready().then(refresh);
  (deps.version ?? fetchVersionJson)().then(
    (body) => {
      const info = parseVersionInfo(body);
      if (!disposed) {
        version.set(info === null ? { s: 'unavailable', retrying: false } : { s: 'ready', info });
      }
    },
    () => {
      if (!disposed) version.set({ s: 'unavailable', retrying: false });
    },
  );

  // A part that didn't load answers nothing: each line then says "Not known".
  void deps
    .report()
    .catch((): DeviceReport => ({ formats: [] }))
    .then((report) => {
      if (!disposed) device.set(report);
    });

  // Without an answer the page has no line for it, as without a film database.
  void deps.health?.().then(
    (body) => {
      if (!disposed) filmDatabase.set(filmDatabaseOf(body) ?? null);
    },
    () => undefined,
  );

  /** The test's one timer: its limit while it runs, then the wait for Back's second way. */
  let testTimer: Unsubscribe | undefined;
  const testWait = (ms: number, then: () => void): void => {
    testTimer?.();
    testTimer = ctx.clock.after(ms, then);
  };
  const silence = (): void => {
    testTimer?.();
    testTimer = undefined;
    deps.listenToKeys(null);
  };
  /** One row for a press, and one more when it is held; its release says nothing more. */
  const record = (key: KeyInput): void => {
    if (key.phase === 'up') return;
    deps.diagnostics.recordKey(key);
    refresh();
  };

  const factsInput = (): FactsInput => {
    const { touch, native } = device.get() ?? {};
    const films = filmDatabase.get();
    const translator = ctx.i18n.translator.get();
    return {
      version: version.get(),
      ui: ctx.ui.state.get(),
      language: { choice: ctx.i18n.choice.get(), locale: translator.locale },
      rules: {
        languages: LANGUAGE_RULES_VERSION,
        adult: ADULT_KEYWORD_RULES.dataVersion,
        formats: deps.rules.formats,
        keys: deps.rules.keys,
      },
      profile: deps.profile,
      device: deps.device,
      ...(touch === undefined ? {} : { touch }),
      ...(native === undefined ? {} : { native }),
      viewport: deps.viewport(),
      snapshot: view.get().snapshot,
      ...(films === null ? {} : { filmDatabase: films }),
    };
  };

  return {
    view,
    version,
    device,
    filmDatabase,
    tab,
    selectTab(next) {
      tab.set(next);
    },
    startKeyTest(idle) {
      if (disposed) return;
      testWait(KEY_TEST_IDLE_MS, idle);
      deps.listenToKeys((key) => {
        testWait(KEY_TEST_IDLE_MS, idle);
        record(key);
      });
    },
    stopKeyTest(withBack) {
      silence();
      if (disposed || !withBack) return;
      deps.listenToKeys((key) => {
        if (key.action === 'back' || key.delivery === 'popstate') record(key);
      });
      testWait(LAST_BACK_MS, silence);
    },
    factsInput,
    report() {
      const words = ctx.i18n.translator.get();
      // Masked as a whole too: the browser's own words (its user agent) are in it.
      return scrub(
        buildReport(
          {
            facts: factsOf(factsInput(), words),
            formats: device.get()?.formats ?? [],
            view: view.get(),
            takenAt: ctx.clock.now(),
          },
          words,
        ),
      );
    },
    back() {
      ctx.navigation.back();
    },
    snapshot: () => tab.get(),
    restore(saved) {
      if (saved === 'timings' || saved === 'keys' || saved === 'errors') tab.set(saved);
    },
    dispose() {
      disposed = true;
      stopListening();
      pending?.();
      pending = undefined;
      silence();
    },
  };
}
