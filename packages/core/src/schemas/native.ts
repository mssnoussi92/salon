// The schemas of the `SalonNative` messages (AND-01; ADR-0021 §5; ports/native.ts, which says what
// each one means). Contract file. Both sides read with them: the page what the app sends
// (`readAppMessage`), and the fake app of the tests what the page sends (`readPageMessage`); the
// Kotlin side holds the same rules and tests the same samples (`packages/test-fixtures/salon-native/
// messages.json`). A schema that doesn't give its port type doesn't compile (`satisfies` below).
import * as v from 'valibot';
import { parseAccountId, type AccountId, type Result } from '../domain/index.ts';
import {
  INPUT_ACTIONS,
  NATIVE_ERROR_CODES,
  NATIVE_FEATURES,
  NATIVE_HTTP_FAILURES,
  NATIVE_KEY_PHASES,
  NATIVE_LATER_TYPES,
  NATIVE_LEAVE_MODES,
  NATIVE_LONG_TYPES,
  NATIVE_MAX_CHARS,
  NATIVE_MAX_FIELDS,
  NATIVE_REQUEST_HEADERS,
  NATIVE_VISIBILITIES,
  type AppMessage,
  type NativeRefusal,
  type PageMessage,
} from '../ports/index.ts';
import { SourceSecretsSchema } from './companion.ts';
import { parseWith } from './parse.ts';

const text = (longest: number) => v.pipe(v.string(), v.maxLength(longest));
const name = (longest: number) => v.pipe(v.string(), v.minLength(1), v.maxLength(longest));
const whole = (least: number, most: number) =>
  v.pipe(v.number(), v.integer(), v.minValue(least), v.maxValue(most));

const Count = whole(1, Number.MAX_SAFE_INTEGER);
const Bytes = whole(0, Number.MAX_SAFE_INTEGER);
/** A length in physical pixels. A rectangle may stick out of the window while the page scrolls. */
const Pixels = whole(-100_000, 100_000);
const Size = whole(0, 100_000);
const Seconds = v.pipe(v.number(), v.minValue(0), v.maxValue(1e9));
const Status = whole(100, 599);
const TimeoutMs = whole(1, 10 * 60_000);

/** `http(s)` and nothing else: never `file:`, `content:` or `intent:` (ADR-0021 §11). */
const Address = v.pipe(text(8192), v.regex(/^https?:\/\/[^/?#\s]/i));
const Title = text(500);
const MimeType = v.pipe(text(100), v.regex(/^[\w.+-]+\/[\w.+-]+$/));
const TrackId = name(200);
const RequestName = v.pipe(text(64), v.regex(/^[\w-]+$/));
const Codec = v.pipe(text(30), v.regex(/^[a-z0-9-]+$/));
const Codecs = v.pipe(v.array(Codec), v.maxLength(50));
const Account = v.custom<AccountId>(
  (raw) => typeof raw === 'string' && parseAccountId(raw) !== null,
);
const LongText = v.string();

const Protocol = v.pipe(
  v.object({ oldest: Count, newest: Count }),
  v.check(({ oldest, newest }) => oldest <= newest),
);

const seq = { seq: Count };
const to = { to: Count };

/** One message: unknown fields are dropped, as `v.object` does (a newer side may have more). */
const message = <const Type extends string, Entries extends v.ObjectEntries>(
  type: Type,
  entries: Entries,
) => v.object({ ...entries, type: v.literal(type), id: Count });

const ErrorSchema = message('error', {
  to: v.exactOptional(Count),
  code: v.picklist(NATIVE_ERROR_CODES),
  fields: v.exactOptional(v.pipe(v.array(text(100)), v.maxLength(NATIVE_MAX_FIELDS))),
});

type SchemasOf<M extends { readonly type: string }> = {
  readonly [Type in M['type']]: v.GenericSchema<unknown, Extract<M, { readonly type: Type }>>;
};

const PAGE_SCHEMAS = {
  hello: message('hello', { protocol: Protocol, buildId: text(100) }),
  'player.load': message('player.load', {
    ...seq,
    url: Address,
    mode: v.picklist(['live', 'vod']),
    container: v.pipe(text(10), v.regex(/^[a-z0-9]*$/)),
    startAtSec: v.exactOptional(Seconds),
    muted: v.exactOptional(v.boolean()),
    paused: v.exactOptional(v.boolean()),
  }),
  'player.play': message('player.play', seq),
  'player.pause': message('player.pause', seq),
  'player.seek': message('player.seek', { ...seq, sec: Seconds }),
  'player.mute': message('player.mute', { ...seq, muted: v.boolean() }),
  'player.selectAudio': message('player.selectAudio', { ...seq, track: TrackId }),
  'player.selectText': message('player.selectText', { ...seq, track: v.nullable(TrackId) }),
  'player.release': message('player.release', seq),
  'player.layout': message('player.layout', {
    rect: v.nullable(v.object({ x: Pixels, y: Pixels, w: Size, h: Size })),
    fit: v.picklist(['contain', 'cover']),
    subtitles: v.object({ lift: Size, size: whole(50, 300) }),
  }),
  'session.meta': message('session.meta', {
    title: Title,
    line: v.exactOptional(Title),
    live: v.boolean(),
  }),
  'session.mode': message('session.mode', {
    onLeave: v.picklist(NATIVE_LEAVE_MODES),
    now: v.exactOptional(v.literal(true)),
  }),
  'http.send': message('http.send', {
    request: RequestName,
    method: v.picklist(['POST', 'PUT']),
    url: Address,
    headers: v.exactOptional(
      v.strictObject({
        [NATIVE_REQUEST_HEADERS[0]]: v.exactOptional(text(1000)),
        [NATIVE_REQUEST_HEADERS[1]]: v.exactOptional(text(1000)),
        [NATIVE_REQUEST_HEADERS[2]]: v.exactOptional(text(1000)),
      }),
    ),
    body: v.exactOptional(LongText),
    timeoutMs: TimeoutMs,
    maxBytes: v.exactOptional(Bytes),
  }),
  'http.abort': message('http.abort', { request: RequestName }),
  'secrets.get': message('secrets.get', { account: Account }),
  'secrets.set': message('secrets.set', { account: Account, secrets: SourceSecretsSchema }),
  'secrets.delete': message('secrets.delete', { account: Account }),
  'secrets.clear': message('secrets.clear', {}),
  'library.save': message('library.save', { copy: LongText }),
  'library.load': message('library.load', {}),
  'app.openExternal': message('app.openExternal', {
    url: Address,
    mimeType: MimeType,
    title: Title,
  }),
  // A name, never a path.
  'app.saveFile': message('app.saveFile', {
    name: v.pipe(name(100), v.regex(/^[^/\\]+$/)),
    mimeType: MimeType,
    text: LongText,
  }),
  'app.exit': message('app.exit', {}),
  error: ErrorSchema,
} satisfies SchemasOf<PageMessage>;
/** For native.test.ts: a field that the port has and the schema drops doesn't compile there. */
export type PageSchemas = typeof PAGE_SCHEMAS;

const TrackList = v.pipe(
  v.array(
    v.object({
      id: TrackId,
      lang: v.exactOptional(text(100)),
      label: v.exactOptional(text(200)),
      isDefault: v.exactOptional(v.boolean()),
      playable: v.exactOptional(v.literal(false)),
    }),
  ),
  v.maxLength(200),
);

const APP_SCHEMAS = {
  'hello.ok': message('hello.ok', {
    ...to,
    protocol: Protocol,
    app: v.object({ versionName: text(100), versionCode: Count }),
    sdkInt: Count,
    ui: v.picklist(['tv', 'touch']),
    memory: v.object({ totalMb: Count, lowRam: v.boolean() }),
    // A newer app may have more: what this page doesn't know, it doesn't use.
    features: v.pipe(
      v.array(v.string()),
      v.transform((all) => NATIVE_FEATURES.filter((feature) => all.includes(feature))),
    ),
    decoders: v.object({
      video: v.pipe(
        v.array(v.object({ codec: Codec, maxHeight: v.exactOptional(Size) })),
        v.maxLength(50),
      ),
      audio: Codecs,
    }),
    outputs: v.object({ audio: Codecs }),
  }),
  ok: message('ok', to),
  'player.firstFrame': message('player.firstFrame', seq),
  'player.playing': message('player.playing', seq),
  'player.paused': message('player.paused', seq),
  'player.stalled': message('player.stalled', seq),
  'player.ended': message('player.ended', seq),
  'player.released': message('player.released', seq),
  'player.time': message('player.time', {
    ...seq,
    sec: Seconds,
    durationSec: v.exactOptional(Seconds),
    buffered: v.exactOptional(v.object({ fromSec: Seconds, toSec: Seconds })),
  }),
  'player.tracks': message('player.tracks', { ...seq, audio: TrackList, text: TrackList }),
  'player.error': message('player.error', {
    ...seq,
    kind: v.picklist([
      'format',
      'decode',
      'network',
      'http',
      'cors',
      'aborted',
      'timeout',
      'blocked',
    ]),
    httpStatus: v.exactOptional(Status),
    code: v.exactOptional(whole(-1_000_000, 1_000_000)),
    soundAlone: v.exactOptional(v.literal(true)),
  }),
  media: v.variant('command', [
    message('media', { command: v.picklist(['play', 'pause', 'stop']) }),
    message('media', { command: v.literal('seek'), sec: Seconds }),
  ]),
  'http.answer': message('http.answer', {
    ...to,
    result: v.variant('ok', [
      v.object({
        ok: v.literal(true),
        status: Status,
        finalUrl: Address,
        contentType: v.exactOptional(text(200)),
        retryAfter: v.exactOptional(text(100)),
        body: LongText,
      }),
      v.object({
        ok: v.literal(false),
        failure: v.picklist(NATIVE_HTTP_FAILURES),
        approxBytes: v.exactOptional(Bytes),
      }),
    ]),
  }),
  'secrets.value': message('secrets.value', { ...to, secrets: v.nullable(SourceSecretsSchema) }),
  'library.copy': message('library.copy', { ...to, copy: v.nullable(LongText) }),
  key: message('key', {
    action: v.picklist(INPUT_ACTIONS),
    phase: v.picklist(NATIVE_KEY_PHASES),
  }),
  back: message('back', {}),
  lifecycle: message('lifecycle', {
    state: v.picklist(NATIVE_VISIBILITIES),
    playsOn: v.boolean(),
  }),
  insets: message('insets', { top: Size, right: Size, bottom: Size, left: Size }),
  error: ErrorSchema,
} satisfies SchemasOf<AppMessage>;
export type AppSchemas = typeof APP_SCHEMAS;

const isOneOf = (list: readonly string[], value: string): boolean => list.includes(value);
const idOf = (raw: object): number | undefined => {
  const id: unknown = Reflect.get(raw, 'id');
  return v.is(Count, id) ? id : undefined;
};

/**
 * One message, in this order: its length, its JSON, its type and `id`, its fields. What is wrong
 * comes back as the `error` to send, without anything of the content: not the type either, when it
 * is an unknown one.
 */
function read<M extends { readonly type: string }>(
  schemas: SchemasOf<M>,
  json: unknown,
): Result<M, NativeRefusal> {
  if (typeof json !== 'string') return { ok: false, error: { code: 'malformed' } };
  if (json.length > NATIVE_MAX_CHARS.long) return { ok: false, error: { code: 'too-large' } };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: { code: 'malformed' } };
  }
  const id = typeof raw === 'object' && raw !== null ? idOf(raw) : undefined;
  if (id === undefined) return { ok: false, error: { code: 'malformed' } };
  const refuse = (refusal: Omit<NativeRefusal, 'to'>): Result<M, NativeRefusal> => ({
    ok: false,
    error: { to: id, ...refusal },
  });
  const type: unknown = Reflect.get(raw as object, 'type');
  if (typeof type !== 'string') return refuse({ code: 'malformed' });
  if (isOneOf(NATIVE_LATER_TYPES, type)) return refuse({ code: 'unsupported' });
  if (!Object.prototype.hasOwnProperty.call(schemas, type)) return refuse({ code: 'unknown-type' });
  if (json.length > NATIVE_MAX_CHARS.usual && !isOneOf(NATIVE_LONG_TYPES, type)) {
    return refuse({ code: 'too-large' });
  }
  const parsed = parseWith(schemas[type as M['type']], raw);
  if (parsed.ok) return { ok: true, value: parsed.value as unknown as M };
  const fields = [...new Set(parsed.error)].filter((field) => field !== '');
  return refuse({ code: 'invalid', fields: fields.slice(0, NATIVE_MAX_FIELDS) });
}

/** On the app's side: what the page sent. */
export const readPageMessage = (json: unknown): Result<PageMessage, NativeRefusal> =>
  read<PageMessage>(PAGE_SCHEMAS, json);

/** On the page's side: what the app sent. */
export const readAppMessage = (json: unknown): Result<AppMessage, NativeRefusal> =>
  read<AppMessage>(APP_SCHEMAS, json);
