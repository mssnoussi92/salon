// The Diagnostics screen's values in words (US-52a; 05 §4.13, §7.6): durations, times, and the
// detail parts of a timing, a key and an error, shared by the rows and the report so both say the
// same. Pure: the translator comes in.
import type { PerfEvent, PerfEventType } from '@salon/core/app';
import type { ItemKind } from '@salon/core/domain';
import type { EngineId, LogEntry } from '@salon/core/ports';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import type { ErrorRow, KeyRow } from './types.ts';

/** 05 §4.13's names of the event types, in CORE-14's order. */
export const PERF_TYPE_NAME = {
  'home-ready': 'diagnostics.type.home',
  'category-open': 'diagnostics.type.category',
  'first-posters': 'diagnostics.type.posters',
  'play-live': 'diagnostics.type.live',
  zap: 'diagnostics.type.zap',
  'play-vod': 'diagnostics.type.vod',
  resume: 'diagnostics.type.resume',
} as const satisfies Readonly<Record<PerfEventType, MessageKey>>;

/** The playback engines by their own names (US-52 AC2: "with the playback engine used"). */
const ENGINE_NAME: Readonly<Record<EngineId, string>> = {
  html5: 'HTML5',
  hlsjs: 'hls.js',
  mpegts: 'mpegts.js',
  media3: 'Media3',
};

const ITEM = {
  live: 'diagnostics.item.live',
  movie: 'diagnostics.item.movie',
  series: 'diagnostics.item.series',
  episode: 'diagnostics.item.episode',
} as const satisfies Readonly<Record<ItemKind, MessageKey>>;

const CATEGORY = {
  live: 'diagnostics.category.live',
  movie: 'diagnostics.category.movie',
  series: 'diagnostics.category.series',
  episode: 'diagnostics.category.episode',
} as const satisfies Readonly<Record<ItemKind, MessageKey>>;

const PHASE = {
  down: 'diagnostics.phase.down',
  repeat: 'diagnostics.phase.repeat',
  up: 'diagnostics.phase.up',
} as const satisfies Readonly<Record<KeyRow['event']['phase'], MessageKey>>;

/** "2.1 s" · "2,1 s": tenths of a second, one decimal always, so the table's columns line up. */
export function seconds(ms: number, words: Translator): string {
  const tenths = Math.round(ms / 100);
  const decimal = words.format.number(1.5).charAt(1);
  const whole = words.format.number(Math.floor(tenths / 10));
  return words.t('diagnostics.seconds', `${whole}${decimal}${String(tenths % 10)}`);
}

/** "2,140 ms" · "2 140 ms": the report's exact value. */
export function millis(ms: number, words: Translator): string {
  return words.t('diagnostics.ms', words.format.number(ms));
}

const two = (n: number): string => String(n).padStart(2, '0');

/** "21:40:13", the device's time zone: a log's time to the second. */
export function clockTime(at: number): string {
  const date = new Date(at);
  return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

/** "2026-12-12 21:40:13.123", the device's time zone: the report's time of each line. */
export function stamp(at: number): string {
  const date = new Date(at);
  const day = `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day} ${clockTime(at)}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

/** "UTC+01:00": the report says which time its times are in. */
export function utcOffset(at: number): string {
  const minutes = -new Date(at).getTimezoneOffset();
  const sign = minutes < 0 ? '−' : '+';
  const abs = Math.abs(minutes);
  return `UTC${sign}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}

/** What a timing names: a category (its list, its first posters) or an item played. */
function itemOf(event: PerfEvent, words: Translator): string | null {
  if (event.kind === undefined || event.id === undefined) return null;
  const category = event.type === 'category-open' || event.type === 'first-posters';
  return words.t((category ? CATEGORY : ITEM)[event.kind], event.id);
}

/**
 * A timing's details after its name and total: the shares (US-52 AC2), the item, the engine, the
 * cache, a failure. `duration` writes a share: tenths of a second on screen, ms in the report.
 */
export function timingParts(
  event: PerfEvent,
  words: Translator,
  duration: (ms: number) => string,
): string[] {
  const { t } = words;
  const parts: string[] = [];
  if (event.appMs !== undefined) parts.push(t('diagnostics.share.app', duration(event.appMs)));
  if (event.networkMs !== undefined && event.cached !== true) {
    parts.push(t('diagnostics.share.network', duration(event.networkMs)));
  }
  if (event.settleMs !== undefined) {
    parts.push(t('diagnostics.share.settle', duration(event.settleMs)));
  }
  if (event.cached === true) parts.push(t('diagnostics.cached'));
  const item = itemOf(event, words);
  if (item !== null) parts.push(item);
  if (event.engine !== undefined) parts.push(ENGINE_NAME[event.engine]);
  if (event.outcome !== 'ok') parts.push(t('diagnostics.outcome.failed', event.outcome));
  return parts;
}

/** A key's name as the page received it; webOS reports Back (461) with no name. */
export function keyName(row: KeyRow, words: Translator): string {
  const { key } = row.event;
  return key === '' || key === 'Unidentified' ? words.t('diagnostics.key.unnamed') : key;
}

/** The action the key map gave it (`→ down`), or none. */
export function keyAction(row: KeyRow, words: Translator): string {
  const { action } = row.event;
  return action === undefined
    ? words.t('diagnostics.key.unmapped')
    : words.t('diagnostics.key.action', action);
}

/** A key's details: pressed, held or released; its code; whether Salon handled it. */
export function keyParts(row: KeyRow, words: Translator): string[] {
  const { t } = words;
  const { event } = row;
  if (event.delivery === 'popstate') return [t('diagnostics.key.popstate')];
  return [
    t(PHASE[event.phase]),
    t(
      'diagnostics.key.code',
      event.code === '' ? t('diagnostics.none') : event.code,
      String(event.keyCode),
    ),
    t(event.consumed ? 'diagnostics.key.consumed' : 'diagnostics.key.free'),
  ];
}

/** A log entry's fields as `key=value`. */
function fieldsText(entry: LogEntry): string | null {
  const { fields } = entry;
  if (fields === undefined) return null;
  const pairs = Object.keys(fields).map((key) => `${key}=${String(fields[key])}`);
  return pairs.length === 0 ? null : pairs.join(' ');
}

/** An error's first line: its code, or the log entry's message. */
export function errorTitle(row: ErrorRow): string {
  return row.kind === 'record' ? row.record.code : row.entry.message;
}

/** An error's details (05 §4.14.1 "HTTP 521 · account check"): never a URL or a credential. */
export function errorParts(row: ErrorRow, words: Translator): string[] {
  const { t } = words;
  if (row.kind === 'record') {
    const { record } = row;
    const parts: string[] = [record.op];
    if (record.httpStatus !== undefined) {
      parts.push(t('diagnostics.http', String(record.httpStatus)));
    }
    if (record.details !== undefined) parts.push(record.details);
    return parts;
  }
  const { entry } = row;
  const parts: string[] = [
    t(entry.level === 'error' ? 'diagnostics.level.error' : 'diagnostics.level.warn'),
  ];
  if (entry.thread === 'worker') parts.push(t('diagnostics.worker'));
  const fields = fieldsText(entry);
  if (fields !== null) parts.push(fields);
  return parts;
}

/** Parts joined as 05 writes them: "app 0.2 s · network 2.2 s". */
export const joined = (parts: readonly string[]): string => parts.join(' · ');
