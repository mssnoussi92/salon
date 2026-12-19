// The performance log's events (CORE-14; DIAG-10; 03 §6.6, §5.3 `perf`, §0.2 A1; PRD §1.4 M1–M4,
// §5.1; US-52 AC2–AC3; 07 §9.6). A span is a few `Clock.monotonic()` marks; its event keeps the
// durations, split into the app's share and the network's (the provider's) where they can be told
// apart, the settle delay of a zap kept apart from both (A1). P50/P90 are computed on demand over
// the ring (the last 50 events, `DIAG_RING_CAPACITY.perf`).
//
// An event names its item by kind and the provider's id only: never the ItemKey (it names the
// host), never a URL (US-52 AC3; AGENTS.md rule 12). The service redacts the id with the logger's
// secrets when it keeps one and again when it reads one back.
import { ITEM_KINDS, isErrorCode, type ErrorCode, type ItemKind } from '../../domain/index.ts';
import { ENGINE_IDS, type EngineId } from '../../ports/index.ts';

/**
 * What is timed (03 §6.6, PRD §5.1, US-29 AC4), in the order Diagnostics lists them:
 * - `home-ready`: the page's start to the first frame with Home on screen and focused (M1);
 * - `category-open`: a category's list asked for to the first frame after it arrived;
 * - `first-posters`: the same start to the first image shown after the list arrived (US-29 AC4);
 * - `play-live`: OK on a channel to the first frame (M2); `zap`: the last zap press to the first
 *   frame (M3), the settle delay apart; `play-vod`: Play on a film or an episode (M4); `resume`:
 *   the same at a saved position.
 * Search joins them in v0.2.
 */
export const PERF_EVENT_TYPES = [
  'home-ready',
  'category-open',
  'first-posters',
  'play-live',
  'zap',
  'play-vod',
  'resume',
] as const;
export type PerfEventType = (typeof PERF_EVENT_TYPES)[number];

/** `ok`, or the code the span ended with (a category that didn't open). */
export type PerfOutcome = 'ok' | ErrorCode;

/** One timed span as its recorder sees it: `Clock.monotonic()` marks, in ms. */
export interface PerfSpan {
  readonly type: PerfEventType;
  /** The input: OK, the last zap press, the list asked for; 0 for the page's start. */
  readonly start: number;
  /** A zap's settle delay ended (A1): kept out of both shares. */
  readonly settled?: number;
  /** The stream request went out (`PlayerEngine.load()`): the app's share ends, the network's begins. */
  readonly request?: number;
  /** The first frame, the list or the image on screen. */
  readonly end: number;
  readonly kind?: ItemKind;
  /** The provider's id of the item or the category. Never an ItemKey or a URL. */
  readonly id?: string;
  readonly engine?: EngineId;
  /** The list came from the cache: all of it is the app's. */
  readonly cached?: boolean;
  /** Default `ok`. */
  readonly outcome?: PerfOutcome;
}

/** One entry of the perf log, as `salon-diag` and Diagnostics keep it. Durations in whole ms. */
export interface PerfEvent {
  /** Epoch ms when it ended. */
  readonly at: number;
  readonly type: PerfEventType;
  readonly kind?: ItemKind;
  readonly id?: string;
  readonly totalMs: number;
  /** Input to the request, the settle delay left out; all of a cached list. Absent: unknown. */
  readonly appMs?: number;
  /** The request to the end; 0 for a cached list. Absent: unknown. */
  readonly networkMs?: number;
  readonly settleMs?: number;
  /** The playback engine (US-52 AC2, US-43 AC4). */
  readonly engine?: EngineId;
  readonly cached?: boolean;
  readonly outcome: PerfOutcome;
}

export interface Percentiles {
  readonly p50: number;
  readonly p90: number;
}

/** One type's line in Diagnostics (05 §4.13): over its `ok` events in the log. */
export interface PerfSummary {
  readonly type: PerfEventType;
  /** `ok` events. */
  readonly count: number;
  /** Events with another outcome: counted, never in the percentiles. */
  readonly failed: number;
  /** Absent when no event of the type is `ok`. */
  readonly total?: Percentiles;
  /** Over the `ok` events that have the share. */
  readonly app?: Percentiles;
  readonly network?: Percentiles;
}

/** An id longer than this is cut: provider ids are short. */
export const MAX_PERF_ID_LENGTH = 64;

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

const isMs = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isMark = (value: number | undefined): boolean =>
  value === undefined || Number.isFinite(value);

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The event of a span that ended at epoch `at`; undefined when its marks are not in order
 * (start ≤ settled ≤ request ≤ end): a caller's bug, never a negative duration in the log.
 * The id is kept as given: the service redacts it.
 */
export function perfEventOf(span: PerfSpan, at: number): PerfEvent | undefined {
  const { start, settled, request, end } = span;
  if (![start, end].every(Number.isFinite) || !isMark(settled) || !isMark(request)) {
    return undefined;
  }
  const after = settled ?? start;
  if (after < start || (request ?? after) < after || end < (request ?? after)) return undefined;
  const event: Mutable<PerfEvent> = {
    at,
    type: span.type,
    totalMs: Math.round(end - start),
    outcome: span.outcome ?? 'ok',
  };
  if (settled !== undefined) event.settleMs = Math.round(settled - start);
  if (request !== undefined) {
    event.appMs = Math.round(request - after);
    event.networkMs = Math.round(end - request);
  } else if (span.cached === true) {
    event.appMs = Math.round(end - after);
    event.networkMs = 0;
  }
  if (span.kind !== undefined) event.kind = span.kind;
  if (span.id !== undefined) event.id = span.id.slice(0, MAX_PERF_ID_LENGTH);
  if (span.engine !== undefined) event.engine = span.engine;
  if (span.cached !== undefined) event.cached = span.cached;
  return event;
}

/**
 * A stored value as a PerfEvent, or undefined when it isn't one (`salon-diag` is never trusted:
 * another version, another tab, a damaged record). Only the known fields are copied.
 */
export function readPerfEvent(value: unknown): PerfEvent | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const get = (key: keyof PerfEvent): unknown => Reflect.get(value, key);
  const at = get('at');
  const type = get('type');
  const totalMs = get('totalMs');
  const outcome = get('outcome');
  if (!isMs(at) || !isOneOf(PERF_EVENT_TYPES, type) || !isMs(totalMs)) return undefined;
  if (outcome !== 'ok' && !isErrorCode(outcome)) return undefined;
  const event: Mutable<PerfEvent> = { at, type, totalMs, outcome };
  const kind = get('kind');
  const id = get('id');
  const engine = get('engine');
  const cached = get('cached');
  if (isOneOf(ITEM_KINDS, kind)) event.kind = kind;
  if (typeof id === 'string') event.id = id.slice(0, MAX_PERF_ID_LENGTH);
  if (isOneOf(ENGINE_IDS, engine)) event.engine = engine;
  if (typeof cached === 'boolean') event.cached = cached;
  for (const key of ['appMs', 'networkMs', 'settleMs'] as const) {
    const ms = get(key);
    if (isMs(ms)) event[key] = ms;
  }
  return event;
}

/**
 * Nearest-rank P50 and P90 (the value at rank ⌈p·n⌉ of the sorted values): always a value that
 * was measured. Undefined for no values.
 */
export function percentiles(values: readonly number[]): Percentiles | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p: number): number => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? 0;
  return { p50: rank(0.5), p90: rank(0.9) };
}

/** One line per type that has events, in {@link PERF_EVENT_TYPES} order. */
export function summarize(events: readonly PerfEvent[]): PerfSummary[] {
  const lines: PerfSummary[] = [];
  for (const type of PERF_EVENT_TYPES) {
    const mine = events.filter((event) => event.type === type);
    if (mine.length === 0) continue;
    const ok = mine.filter((event) => event.outcome === 'ok');
    const line: Mutable<PerfSummary> = { type, count: ok.length, failed: mine.length - ok.length };
    const shares = {
      total: percentiles(ok.map((event) => event.totalMs)),
      app: percentiles(ok.flatMap((event) => (event.appMs === undefined ? [] : [event.appMs]))),
      network: percentiles(
        ok.flatMap((event) => (event.networkMs === undefined ? [] : [event.networkMs])),
      ),
    };
    for (const key of ['total', 'app', 'network'] as const) {
      const value = shares[key];
      if (value !== undefined) line[key] = value;
    }
    lines.push(line);
  }
  return lines;
}
