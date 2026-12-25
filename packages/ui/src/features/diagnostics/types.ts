// What the Diagnostics page takes from the composition root (US-52a, US-52b; 05 §4.13). In its own
// file so the feature's entry (index.ts, in the first download) and its lazy screen share it without
// an import cycle.
import type {
  DiagnosticsService,
  DiagnosticsSnapshot,
  ErrorRecord,
  KeyEvent,
  KeyInput,
  PerfEvent,
} from '@salon/core/app';
import type { FormatLine } from '@salon/core/capabilities';
import type { DeviceInfo, LogEntry } from '@salon/core/ports';

/** The data versions the root knows (07 §8.2: each bumped with its evidence). */
export interface DiagnosticsRules {
  /** `CapabilityTable.dataVersion`: what each device plays. */
  readonly formats: number;
  /** `KeyMapTable.dataVersion`: the remotes' keys (PLT-03). */
  readonly keys: number;
}

/** What this browser answers when it is asked (US-52b): the root reads it as the page opens. */
export interface DeviceReport {
  /** The formats it says it plays, beside the capability table where the two differ. */
  readonly formats: readonly FormatLine[];
  /** Absent: this browser doesn't say. */
  readonly touch?: boolean;
}

/** What `diagnosticsPage` takes: CORE-14's service and the facts only the root has. */
export interface DiagnosticsPageDeps {
  /** CORE-14: the perf log, the M8 counters, the key log, the last errors and the logger's ring. */
  readonly diagnostics: Pick<DiagnosticsService, 'snapshot' | 'onChange' | 'ready' | 'recordKey'>;
  /** The browser, its engine and the screen, as the root detected them at start. */
  readonly device: Pick<DeviceInfo, 'userAgent' | 'screen' | 'engine'>;
  readonly report: () => Promise<DeviceReport>;
  /**
   * Every key the page receives goes to this listener, and nowhere else: without one, no key is
   * kept (US-52 AC5). Only the key test sets it, and null when it ends.
   */
  readonly listenToKeys: (listener: ((key: KeyInput) => void) | null) => void;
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
   * What the home server says of itself, `GET /api/v1/health`'s body (CMP-06), asked as the page
   * opens; null without a companion, or when it doesn't answer.
   */
  readonly health?: () => Promise<unknown>;
  /**
   * The provider hosts the app knows now (every account's this page has known, US-10): masked
   * wherever one would show, on top of every URL, `host:port` and IP address (scrub.ts).
   */
  readonly hosts?: () => readonly string[];
}

/** The film database's key on the home server (CMP-06), in the words of `health`'s `tmdbKey`. */
export const FILM_DATABASE_KEYS = ['present', 'missing', 'refused'] as const;
export type FilmDatabaseKey = (typeof FILM_DATABASE_KEYS)[number];

/** One line of a list: the facts, the formats (US-52b), the tested keys. */
export interface Fact {
  readonly id: string;
  readonly label: string;
  /** Null while it loads: a text bar shows (05 §4.15.1). */
  readonly value: string | null;
  /** A technical value (the build ID, the user agent): left to right, in tabular digits. */
  readonly ltr?: true;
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
