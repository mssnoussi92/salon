// What the Diagnostics page takes from the composition root (US-52a; 05 §4.13). In its own file so
// the feature's entry (index.ts, in the first download) and its lazy screen share it without an
// import cycle.
import type {
  DiagnosticsService,
  DiagnosticsSnapshot,
  ErrorRecord,
  KeyEvent,
  PerfEvent,
} from '@salon/core/app';
import type { DeviceInfo, LogEntry } from '@salon/core/ports';

/** The data versions the root knows (07 §8.2: each bumped with its evidence). */
export interface DiagnosticsRules {
  /** `CapabilityTable.dataVersion`: what each device plays. */
  readonly formats: number;
  /** `KeyMapTable.dataVersion`: the remotes' keys (PLT-03). */
  readonly keys: number;
}

/** What `diagnosticsPage` takes: CORE-14's service and the facts only the root has. */
export interface DiagnosticsPageDeps {
  /** CORE-14: the perf log, the M8 counters, the key log, the last errors and the logger's ring. */
  readonly diagnostics: Pick<DiagnosticsService, 'snapshot' | 'onChange' | 'ready'>;
  /** The browser identification and the screen, as the root detected them at start. */
  readonly device: Pick<DeviceInfo, 'userAgent' | 'screen'>;
  /** The capability profile's ID: `desktop-chromium`, `lg-webos-browser`… */
  readonly profile: string;
  /** The window's size now, in CSS px: it changes with a resize or a rotation. */
  readonly viewport: () => { readonly w: number; readonly h: number };
  readonly rules: DiagnosticsRules;
  /**
   * `/version.json`'s body (FND-07), parsed as JSON. Default: the page's own server, as Settings'
   * About pane reads it. Tests give their own.
   */
  readonly version?: () => Promise<unknown>;
  /**
   * The provider hosts the app knows now (every account's this page has known, US-10): masked
   * wherever one would show, on top of every URL, `host:port` and IP address (scrub.ts).
   */
  readonly hosts?: () => readonly string[];
}

/** The three logs the page lists (US-52a), in the order of their tabs. */
export const LOG_TABS = ['timings', 'keys', 'errors'] as const;
export type LogTab = (typeof LOG_TABS)[number];

/** A perf event as a row, keyed by its place from the newest (diagnostics-model.ts `byPlace`). */
export interface TimingRow {
  readonly key: string;
  readonly event: PerfEvent;
}

export interface KeyRow {
  readonly key: string;
  readonly event: KeyEvent;
}

/** The last errors: CORE-14's records and the warnings and errors of the logger's ring. */
export type ErrorRow =
  | {
      readonly key: string;
      readonly at: number;
      readonly kind: 'record';
      readonly record: ErrorRecord;
    }
  | { readonly key: string; readonly at: number; readonly kind: 'log'; readonly entry: LogEntry };

/** What the page shows: CORE-14's snapshot, masked again, and its three logs newest first. */
export interface DiagnosticsView {
  readonly snapshot: DiagnosticsSnapshot;
  readonly timings: readonly TimingRow[];
  readonly keys: readonly KeyRow[];
  readonly errors: readonly ErrorRow[];
}
