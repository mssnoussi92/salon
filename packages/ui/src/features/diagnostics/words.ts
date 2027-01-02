// The Diagnostics screen's values in words (US-52a; 05 §4.13, §7.6): durations, times, and the
// detail parts of a timing, a key and an error, shared by the rows and the report so both say the
// same. Pure: the translator comes in.
import type { PerfEvent, PerfEventType } from '@salon/core/app';
import type { FormatId, FormatLine, FormatVerdict } from '@salon/core/capabilities';
import type { ItemKind } from '@salon/core/domain';
import type { EngineId, InputAction, LogEntry } from '@salon/core/ports';
import type { MessageKey, Translator } from '../../i18n/types.ts';
import type { ErrorRow, Fact, KeyRow } from './types.ts';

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
export const ENGINE_NAME: Readonly<Record<EngineId, string>> = {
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

/** The formats asked about (US-52b), in the report's order. */
const FORMAT_NAME = {
  live: 'diagnostics.format.live',
  'live-hlsjs': 'diagnostics.format.live.hlsjs',
  'live-hevc': 'diagnostics.format.live.hevc',
  h264: 'diagnostics.format.h264',
  'h264-4k': 'diagnostics.format.h264.uhd',
  hevc: 'diagnostics.format.hevc',
  'hevc-4k': 'diagnostics.format.hevc.uhd',
  'hevc-4k-10bit': 'diagnostics.format.hevc.uhd.tenbit',
  mkv: 'diagnostics.format.mkv',
  ts: 'diagnostics.format.ts',
  avi: 'diagnostics.format.avi',
  ac3: 'diagnostics.format.ac3',
  eac3: 'diagnostics.format.eac3',
  dts: 'diagnostics.format.dts',
} as const satisfies Readonly<Record<FormatId, MessageKey>>;
const ALL_FORMATS = Object.keys(FORMAT_NAME) as readonly FormatId[];
/** The Android app has no hls.js (AND-06). */
const FORMATS = import.meta.env.SALON_ANDROID
  ? ALL_FORMATS.filter((id) => id !== 'live-hlsjs')
  : ALL_FORMATS;

/** The codecs that the Android app names (AND-06), as people know them; another one in capitals. */
const CODEC_NAME: Readonly<Record<string, string>> = {
  h264: 'H.264',
  mpeg2: 'MPEG-2',
  mpeg4: 'MPEG-4',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  truehd: 'TrueHD',
  opus: 'Opus',
  vorbis: 'Vorbis',
};
export const codecName = (codec: string): string => CODEC_NAME[codec] ?? codec.toUpperCase();

const VERDICT = {
  yes: 'diagnostics.format.yes',
  no: 'diagnostics.format.no',
  unsure: 'diagnostics.format.unsure',
  unknown: 'diagnostics.format.unknown',
} as const satisfies Readonly<Record<FormatVerdict, MessageKey>>;

/** What a key does in Salon, as the remote's keys are called at home. A digit has its own words. */
const ACTION_NAME = {
  up: 'diagnostics.action.up',
  down: 'diagnostics.action.down',
  left: 'diagnostics.action.left',
  right: 'diagnostics.action.right',
  ok: 'diagnostics.action.ok',
  back: 'diagnostics.action.back',
  menu: 'diagnostics.action.menu',
  playPause: 'diagnostics.action.playpause',
  play: 'diagnostics.action.play',
  pause: 'diagnostics.action.pause',
  stop: 'diagnostics.action.stop',
  fastForward: 'diagnostics.action.fastforward',
  rewind: 'diagnostics.action.rewind',
  channelUp: 'diagnostics.action.channelup',
  channelDown: 'diagnostics.action.channeldown',
  red: 'diagnostics.action.red',
  green: 'diagnostics.action.green',
  yellow: 'diagnostics.action.yellow',
  blue: 'diagnostics.action.blue',
} as const satisfies Readonly<Record<Exclude<InputAction, `digit${number}`>, MessageKey>>;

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

/**
 * "No · Salon expects yes": the browser's answer (US-52b), whether the picture may stutter, and what
 * the capability table believes when it is the opposite.
 */
function formatValue(line: FormatLine | undefined, words: Translator): string {
  const { t } = words;
  const parts = [t(VERDICT[line?.says ?? 'unknown'])];
  if (line?.stutters === true) parts.push(t('diagnostics.format.stutters'));
  if (line?.expects !== undefined) {
    parts.push(
      t(
        line.expects === 'yes' ? 'diagnostics.format.expects.yes' : 'diagnostics.format.expects.no',
      ),
    );
  }
  return joined(parts);
}

/** The formats' lines; the values are null until the browser has answered (`lines` null). */
export function formatFacts(lines: readonly FormatLine[] | null, words: Translator): Fact[] {
  return FORMATS.map((id) => ({
    id,
    label: words.t(FORMAT_NAME[id]),
    value:
      lines === null
        ? null
        : formatValue(
            lines.find((line) => line.id === id),
            words,
          ),
  }));
}

/** A key's name as the page received it; webOS reports Back (461) with no name. */
export function keyName(row: KeyRow, words: Translator): string {
  const { key, delivery } = row.event;
  if (delivery === 'popstate') return words.t('diagnostics.key.popstate');
  if (key === ' ') return 'Space';
  return key === '' || key === 'Unidentified' ? words.t('diagnostics.key.unnamed') : key;
}

/** What Salon does with it (`→ Down`), or that it does nothing. */
export function keyAction(row: KeyRow, words: Translator): string {
  const { t } = words;
  const { action } = row.event;
  if (action === undefined) return t('diagnostics.key.unmapped');
  const digit = /^digit(\d)$/.exec(action)?.[1];
  return t(
    'diagnostics.key.action',
    digit === undefined
      ? t(ACTION_NAME[action as keyof typeof ACTION_NAME])
      : t('diagnostics.action.digit', digit),
  );
}

/** A key's details: its codes, and whether it was held. A Back from the browser has none. */
export function keyParts(row: KeyRow, words: Translator): string[] {
  const { t } = words;
  const { event } = row;
  if (event.delivery === 'popstate') return [];
  const code = event.code === '' ? t('diagnostics.none') : event.code;
  return [
    t('diagnostics.key.code', code, String(event.keyCode)),
    ...(event.phase === 'repeat' ? [t('diagnostics.key.held')] : []),
  ];
}

/**
 * A key's line in the key test, short enough for a picture with many of them: a code that is the
 * key's name isn't said twice (the text report has them all in full).
 */
export function keyFact(row: KeyRow, words: Translator): Fact {
  const { event, key } = row;
  const parts = keyParts(row, words);
  if (event.code !== '' && event.code === event.key) {
    parts[0] = words.t('diagnostics.key.number', String(event.keyCode));
  }
  return { id: key, label: keyName(row, words), value: joined([keyAction(row, words), ...parts]) };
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
