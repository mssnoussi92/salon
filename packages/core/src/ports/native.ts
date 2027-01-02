// The `SalonNative` bridge of the Android app (AND-01; ADR-0021 §3 to §6, §10). Contract file, owned
// by the TL: the Kotlin side (`apps/android`, AND-02, AND-04) and the page's (`packages/
// platform-android`, AND-03) both follow it, and both test the samples of `packages/test-fixtures/
// salon-native/messages.json`. The schemas are in core/schemas/native.ts, checked against these types
// there. Nothing of the web version imports this file: it isn't in its download.
//
// The app injects `window.SalonNative` with `addWebMessageListener`, for the page's origin and its
// main frame only. A message is one JSON text with a `type` and an `id`; an answer has the question's
// `id` in `to`. The page speaks first, with `hello`: the app has no way to speak before.
//
// What never crosses:
// - a stream's address, in any message but the two that play it: `player.load`, and
//   `app.openExternal` for another app. Never from the app to the page;
// - an exception's text, or a value in an `error`: it has a code and the names of the wrong fields;
// - code to run, or a path of the device's files.
// What a log line may hold of a message, on either side: its type and its numbers (`id`, `to`, `seq`).
// The messages of {@link NATIVE_SECRET_TYPES} carry a login or an address.
//
// Lengths are in the window's physical pixels (CSS pixels times `devicePixelRatio`), whole numbers:
// the app has no other unit, and a native screen (ADR-0023) could send the same messages.
import type { AccountId, SourceSecrets } from '../domain/index.ts';
import type { DeviceFamily, UiMode } from './device.ts';
import type { InputAction } from './input.ts';
import type { EngineError, Track } from './player.ts';
import type { PlaybackSource } from './source.ts';

/** The global the app injects. Its presence is how the page knows that it is in the app. */
export const SALON_NATIVE_GLOBAL = 'SalonNative';
/** The page's origin in the app (ADR-0021 §2). It never changes: the page's storage belongs to it. */
export const NATIVE_PAGE_ORIGIN = 'http://appassets.androidplatform.net';

/** `window.SalonNative`, as `addWebMessageListener` makes it. */
export interface SalonNativePort {
  postMessage(text: string): void;
  onmessage: ((event: { readonly data: string }) => void) | null;
}

// --- Versions ---------------------------------------------------------------------------------

/**
 * The protocols one side speaks. A new message, a new field or a new value raises `newest`; what
 * changes the meaning of an old one, or takes it away, raises `oldest` with it.
 * - 1: `AND-01`.
 * - 2: `paused` in `player.load` (AM-85).
 */
export interface NativeProtocolRange {
  readonly oldest: number;
  readonly newest: number;
}
export const NATIVE_PROTOCOL: NativeProtocolRange = { oldest: 1, newest: 2 };

/**
 * The protocol both sides use: the lower of the two newest. Each side works it out from `hello` and
 * `hello.ok`, whose `protocol` field never changes, and never sends what that protocol lacks, except
 * a field whose own words allow it: a reader drops a field that it doesn't know. Null when they have
 * none in common: the page says that the app must be updated, and the app takes `app.exit` only. Page
 * and app are in one APK: this is for a page left in a cache and for a rollback.
 */
export function commonProtocol(
  ours: NativeProtocolRange,
  theirs: NativeProtocolRange,
): number | null {
  const newest = Math.min(ours.newest, theirs.newest);
  return newest >= Math.max(ours.oldest, theirs.oldest) ? newest : null;
}

// --- What both sides say ----------------------------------------------------------------------

export const NATIVE_ERROR_CODES = [
  /** Not JSON, or no `type` or `id`. */
  'malformed',
  /** Longer than {@link NATIVE_MAX_CHARS}. */
  'too-large',
  'unknown-type',
  /** A field is missing or wrong: `fields` names it. */
  'invalid',
  /** Before `hello`. */
  'not-ready',
  /** Known, but this app, this device or this protocol doesn't do it ({@link NativeFeature}). */
  'unsupported',
  /** No app takes the stream (`app.openExternal`). */
  'no-app',
  /** The person closed Android's own window (`app.saveFile`). */
  'cancelled',
  /** Tried, and Android said no (a full disk, a lost Keystore key). */
  'failed',
] as const;
export type NativeErrorCode = (typeof NATIVE_ERROR_CODES)[number];

/** What is wrong with a message; never its content. */
export interface NativeRefusal {
  /** The refused message's `id`; absent when it couldn't be read. */
  readonly to?: number;
  readonly code: NativeErrorCode;
  /** `invalid`: the dotted names of the wrong fields, at most {@link NATIVE_MAX_FIELDS}. */
  readonly fields?: readonly string[];
}

type Message<Type extends string, Fields = unknown> = {
  readonly type: Type;
  /** Counts up from 1 on each side, since the last `hello`. */
  readonly id: number;
} & Fields;
/** The `id` of the message that this one answers. */
type Answer<Type extends string, Fields = unknown> = Message<
  Type,
  { readonly to: number } & Fields
>;

/** Either side, to a message it couldn't take or do. An `error` is never answered. */
export type NativeErrorMessage = Message<'error', NativeRefusal>;

// --- The player -------------------------------------------------------------------------------
// The second lock on the stream (AGENTS.md rule 4; ADR-0021 §4), which the app keeps whatever the
// page says. The lease stays in the page: this one holds when the page is wrong, hidden or gone.
// - One player. A new `player.load` closes the old stream, waits for its end, then opens.
// - `seq` names one load: it counts up, never comes back before the next `hello`, and each command
//   carries it. A command for another load is dropped in silence.
// - After a new load, nothing more is said about the old one, except its `player.released`.
// - `player.released` comes exactly once for every load the app took, when its connection is closed
//   and nothing can ask for the stream again, whoever ended it: the page, a new load, an error, the
//   app's own stop. The page's `PlayerEngine.release()` waits for it.
// - After `player.error` the app closes the connection by itself.
// - Hidden without `playsOn` (`lifecycle`): the app closes the stream itself after
//   {@link NATIVE_HIDDEN_STOP_MS}. A load that comes while hidden isn't opened: `player.error`
//   `aborted`, then `player.released`.
// - The page is loaded again, or its renderer is lost: the app closes the stream at once.

/** How long the page has to save and release after `hidden` (US-47 AC1). */
export const NATIVE_HIDDEN_STOP_MS = 2000;

interface Seq {
  readonly seq: number;
}

/** The place of the picture in the window. */
export interface NativeRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type NativePlayerCommand =
  /**
   * The one message with the address of a stream. The app keeps it in memory, in a type that prints
   * `<redacted>`, until the release: never in a saved state, the media session, a crash or Logcat.
   * It follows redirects itself, never from a public address to a home one.
   */
  | Message<
      'player.load',
      Seq &
        Pick<PlaybackSource, 'url' | 'mode' | 'container'> & {
          readonly startAtSec?: number;
          /** False when absent. */
          readonly muted?: boolean;
          /**
           * Opens without playing: the picture at `startAtSec` shows, and there is no sound from the
           * first moment. `player.firstFrame` comes as ever (once it is ready, for a stream that has no
           * picture), then `player.paused`, and no `player.playing` before a `player.play`. Until then
           * the app doesn't ask Android for the sound, so another app's music goes on. A
           * `player.play` that comes before the first picture counts: the stream then plays at once.
           * False when absent, so a page of protocol 1 opens as before. It may be sent to any app: one
           * of protocol 1 drops it and plays, and the page pauses at the first picture, as before.
           */
          readonly paused?: boolean;
        }
    >
  | Message<'player.play', Seq>
  | Message<'player.pause', Seq>
  | Message<'player.seek', Seq & { readonly sec: number }>
  | Message<'player.mute', Seq & { readonly muted: boolean }>
  | Message<'player.selectAudio', Seq & { readonly track: string }>
  | Message<'player.selectText', Seq & { readonly track: string | null }>
  | Message<'player.release', Seq>
  /**
   * Where the picture is, under the page's transparent hole. For the loads to come too: sent before
   * the first one, then on each change. The app draws a film's own subtitles (never `::cue`).
   */
  | Message<
      'player.layout',
      {
        /** Null: the whole window. */
        readonly rect: NativeRect | null;
        readonly fit: 'contain' | 'cover';
        readonly subtitles: {
          /** From the bottom of the picture's rectangle, above the controls when they show. */
          readonly lift: number;
          /** In percent of the usual size, 50 to 300. */
          readonly size: number;
        };
      }
    >;

/** As the port's, without its `kind`: the list says it. */
export interface NativeTrack extends Omit<Track, 'kind'> {
  /**
   * False: the device has no decoder for it (DTS on a TV without a soundbar). The page takes another
   * track of the film, or says it in words. Absent: it plays.
   */
  readonly playable?: false;
}

export type NativePlayerEvent =
  /** The first picture is drawn, or the first sound of a stream that has no picture. */
  | Message<'player.firstFrame', Seq>
  | Message<'player.playing', Seq>
  | Message<'player.paused', Seq>
  | Message<'player.stalled', Seq>
  | Message<'player.ended', Seq>
  | Message<'player.released', Seq>
  /** At most 4 times a second while it plays, and after each seek and pause. */
  | Message<
      'player.time',
      Seq & {
        readonly sec: number;
        /** Absent for live, and until it is known. */
        readonly durationSec?: number;
        /** What a seek plays without a new request to the provider. */
        readonly buffered?: { readonly fromSec: number; readonly toSec: number };
      }
    >
  | Message<
      'player.tracks',
      Seq & { readonly audio: readonly NativeTrack[]; readonly text: readonly NativeTrack[] }
    >
  | Message<
      'player.error',
      Seq &
        Pick<EngineError, 'kind' | 'httpStatus'> & {
          /** The number of Media3's `PlaybackException`, for Diagnostics. */
          readonly code?: number;
          /** The film's picture has no decoder here: `decode`, never the sound alone (CORE-20). */
          readonly soundAlone?: true;
        }
    >;

// --- Leaving the screen, the media session ----------------------------------------------------

/** What the app does with a film when the person leaves it (ADR-0021 §6). */
export const NATIVE_LEAVE_MODES = ['stop', 'picture-in-picture', 'sound-only'] as const;
export type NativeLeaveMode = (typeof NATIVE_LEAVE_MODES)[number];

/** What the lock screen, a headset and the remote may ask, and nothing else. */
export type NativeMediaCommand =
  | { readonly command: 'play' | 'pause' | 'stop' }
  | { readonly command: 'seek'; readonly sec: number };

export const NATIVE_VISIBILITIES = ['visible', 'small', 'hidden'] as const;
/** `small`: in the picture-in-picture window. The page shows the picture alone. */
export type NativeVisibility = (typeof NATIVE_VISIBILITIES)[number];

// --- The network ------------------------------------------------------------------------------

/** The only headers the app sends for the page, with a `GET` as with a `POST`. */
export const NATIVE_REQUEST_HEADERS = ['Accept', 'Content-Type', 'X-Poll-Token'] as const;
export type NativeRequestHeader = (typeof NATIVE_REQUEST_HEADERS)[number];

export const NATIVE_HTTP_FAILURES = [
  /** The device has no network. */
  'offline',
  /** DNS, a refused or a broken connection. */
  'unreachable',
  'timeout',
  /** Past `maxBytes`. */
  'too-large',
  'aborted',
  /** The app won't: not `http(s)`, or a redirect from a public address to a home one. */
  'refused',
] as const;
export type NativeHttpFailure = (typeof NATIVE_HTTP_FAILURES)[number];

/**
 * Every `GET` of the page and of its worker (ADR-0021 §3): a request to {@link NATIVE_PAGE_ORIGIN}`/native/`,
 * whose real address is in a header, so that Chromium has none to log. **The answer is always a 200:**
 * the real status and the kind of a failure are in headers. The page's own headers, those of
 * {@link NATIVE_REQUEST_HEADERS}, go under their own names. A request without `X-Salon-Url` is
 * refused with a 403: no frame and no picture of another page can send one.
 */
export const NATIVE_GET = {
  path: '/native/',
  /** What the page sends. */
  ask: {
    url: 'X-Salon-Url',
    /** The name `http.abort` takes: the app doesn't see that a request was cancelled. */
    request: 'X-Salon-Request',
    /** The whole exchange, body included. */
    timeoutMs: 'X-Salon-Timeout',
    maxBytes: 'X-Salon-Max-Bytes',
  },
  /** What the app adds, with the provider's `Content-Type`. */
  answer: {
    status: 'X-Salon-Status',
    /** After redirects. A secret, like the address. */
    finalUrl: 'X-Salon-Final-Url',
    /** `Retry-After` as the provider wrote it. */
    retryAfter: 'X-Salon-Retry-After',
    /** A {@link NativeHttpFailure}, and no status. */
    failure: 'X-Salon-Failure',
    /** `too-large`: the size the provider gave, when it gave one. */
    approxBytes: 'X-Salon-Approx-Bytes',
  },
} as const;

export type NativeHttpResult =
  | {
      readonly ok: true;
      readonly status: number;
      readonly finalUrl: string;
      readonly contentType?: string;
      readonly retryAfter?: string;
      readonly body: string;
    }
  | { readonly ok: false; readonly failure: NativeHttpFailure; readonly approxBytes?: number };

// --- What the app is --------------------------------------------------------------------------

/**
 * What an app may lack: a later item brings it, or the device can't. The page hides what isn't
 * there. A name the page doesn't know is dropped.
 */
export const NATIVE_FEATURES = [
  /** AND-09, never on a TV. */
  'picture-in-picture',
  /** AND-09, never on a TV. */
  'sound-only',
  /** AND-11. */
  'open-external',
  /** AND-11. */
  'save-file',
] as const;
export type NativeFeature = (typeof NATIVE_FEATURES)[number];

/** The device's facts (ADR-0021 §5), for the player's choices and Diagnostics. */
export interface NativeFacts {
  readonly app: {
    readonly versionName: string;
    readonly versionCode: number;
  };
  /** Android's API level. */
  readonly sdkInt: number;
  /** Android's own word (`UiModeManager`), never a guess from the screen's size. */
  readonly ui: Extract<UiMode, 'tv' | 'touch'>;
  readonly memory: { readonly totalMb: number; readonly lowRam: boolean };
  readonly features: readonly NativeFeature[];
  /**
   * Codec names as the capability table writes them (`h264`, `hevc`, `eac3`). Video: decoders in
   * hardware only, with the tallest picture each takes.
   */
  readonly decoders: {
    readonly video: readonly { readonly codec: string; readonly maxHeight?: number }[];
    readonly audio: readonly string[];
  };
  /** The sound that the TV's speaker or its soundbar takes undecoded. */
  readonly outputs: { readonly audio: readonly string[] };
}

/** The family that `hello.ok` gives. Never read from the user agent, which has nothing of ours. */
export function nativeDeviceFamily(ui: NativeFacts['ui']): DeviceFamily {
  return ui === 'tv' ? 'android-app-tv' : 'android-app-touch';
}

// --- The two lists ----------------------------------------------------------------------------

/** From the page to the app. */
export type PageMessage =
  /**
   * First, and again when the page is loaded again: the app then closes what the page before it had
   * open. Until it comes, every other message is refused (`not-ready`) and Back leaves the app.
   */
  | Message<'hello', { readonly protocol: NativeProtocolRange; readonly buildId: string }>
  | NativePlayerCommand
  /** For the lock screen and the headset: the name of what plays, never an address. */
  | Message<
      'session.meta',
      { readonly title: string; readonly line?: string; readonly live: boolean }
    >
  /**
   * What happens to this film when the person leaves the app, or right away with `now`. `stop` at
   * the start and after each release. Anything else still counts as one stream.
   */
  | Message<'session.mode', { readonly onLeave: NativeLeaveMode; readonly now?: true }>
  /** `POST` and `PUT`: a request through {@link NATIVE_GET} can't carry a body. */
  | Message<
      'http.send',
      {
        /** The page's name for it, never used twice: `http.abort` takes it. */
        readonly request: string;
        readonly method: 'POST' | 'PUT';
        readonly url: string;
        readonly headers?: Readonly<Partial<Record<NativeRequestHeader, string>>>;
        readonly body?: string;
        /** The whole exchange, body included. */
        readonly timeoutMs: number;
        readonly maxBytes?: number;
      }
    >
  /** Either way in: an `http.send`, or a `GET` by its `X-Salon-Request`. */
  | Message<'http.abort', { readonly request: string }>
  | Message<'secrets.get', { readonly account: AccountId }>
  | Message<
      'secrets.set',
      { readonly account: AccountId; readonly secrets: Readonly<SourceSecrets> }
    >
  | Message<'secrets.delete', { readonly account: AccountId }>
  /** "Remove all accounts from this device" (`SecretStore.clear`). */
  | Message<'secrets.clear'>
  /**
   * The regular copy of the library (ADR-0021 §2): a `salon-export` file **without a login**. The
   * app keeps the last one in its private files and never reads it.
   */
  | Message<'library.save', { readonly copy: string }>
  | Message<'library.load'>
  /** Hands the stream to another app, after `player.released`. Only `http(s)`. */
  | Message<
      'app.openExternal',
      { readonly url: string; readonly mimeType: string; readonly title: string }
    >
  /** Android's own "save as" window: a WebView can't save a Blob. The export may hold logins. */
  | Message<
      'app.saveFile',
      { readonly name: string; readonly mimeType: string; readonly text: string }
    >
  /** After "Leave Salon?": the page has saved and released. */
  | Message<'app.exit'>
  | NativeErrorMessage;

/** From the app to the page. */
export type AppMessage =
  | Answer<'hello.ok', { readonly protocol: NativeProtocolRange } & NativeFacts>
  /** Done: what has nothing else to answer ({@link NATIVE_ANSWERS}). */
  | Answer<'ok'>
  | NativePlayerEvent
  | Message<'media', NativeMediaCommand>
  | Answer<'http.answer', { readonly result: NativeHttpResult }>
  /** Null: nothing kept for this account. */
  | Answer<'secrets.value', { readonly secrets: Readonly<SourceSecrets> | null }>
  /** Null: no copy yet. */
  | Answer<'library.copy', { readonly copy: string | null }>
  /**
   * A key that the WebView doesn't give the page. One press has one way: the app never sends one that
   * the page also gets as a `keydown`. `repeat` while it is held.
   */
  | Message<
      'key',
      { readonly action: InputAction; readonly phase: (typeof NATIVE_KEY_PHASES)[number] }
    >
  /**
   * Back was pressed or swiped, once. The app does nothing itself: the page goes up one level, or
   * asks "Leave Salon?" and sends `app.exit`. No step in the browser's history (ADR-0006).
   */
  | Message<'back'>
  /**
   * `playsOn`: the film goes on (picture-in-picture, sound only), and the page leaves it alone. Else
   * `hidden` means save and release within {@link NATIVE_HIDDEN_STOP_MS}: the app sends it before it
   * pauses the WebView, and pauses it once the stream is closed. A page is visible until it is told:
   * one that says `hello` to a hidden app hears `hidden` right after `hello.ok`.
   */
  | Message<'lifecycle', { readonly state: NativeVisibility; readonly playsOn: boolean }>
  /** What the system's bars and the camera cover: after `hello.ok` and on each change. */
  | Message<
      'insets',
      {
        readonly top: number;
        readonly right: number;
        readonly bottom: number;
        readonly left: number;
      }
    >
  | NativeErrorMessage;

export const NATIVE_KEY_PHASES = ['down', 'repeat', 'up'] as const;

export type PageMessageType = PageMessage['type'];
export type AppMessageType = AppMessage['type'];

/**
 * Names kept for messages that this protocol doesn't have. Both sides answer them `unsupported`,
 * not `unknown-type`: AND-12's design PR gives the downloads their fields, AND-08 the updates.
 */
export const NATIVE_LATER_TYPES = [
  'app.update',
  'downloads.add',
  'downloads.pause',
  'downloads.resume',
  'downloads.remove',
  'downloads.list',
  'downloads.changed',
] as const;

/**
 * What each question gets; an `error` can come instead of any of them. A message that isn't here has
 * no answer.
 */
export const NATIVE_ANSWERS = {
  hello: 'hello.ok',
  'http.send': 'http.answer',
  'secrets.get': 'secrets.value',
  'secrets.set': 'ok',
  'secrets.delete': 'ok',
  'secrets.clear': 'ok',
  'library.save': 'ok',
  'library.load': 'library.copy',
  'app.openExternal': 'ok',
  'app.saveFile': 'ok',
} as const satisfies Partial<Record<PageMessageType, AppMessageType>>;

/** Their content never reaches a log, a crash text or a report (**S** in ADR-0021 §5). */
export const NATIVE_SECRET_TYPES = [
  'player.load',
  'http.send',
  'http.answer',
  'secrets.set',
  'secrets.value',
  'app.openExternal',
  'app.saveFile',
] as const satisfies readonly (PageMessageType | AppMessageType)[];

// --- Sizes ------------------------------------------------------------------------------------

/** They carry a file or a body. */
export const NATIVE_LONG_TYPES = [
  'http.send',
  'http.answer',
  'library.save',
  'library.copy',
  'app.saveFile',
] as const satisfies readonly (PageMessageType | AppMessageType)[];

/**
 * The longest message, in characters of its JSON text, checked before it is read. `long`: an export
 * file has 5 MB at most (03 §5.4), and its quotes take two characters each inside a message.
 */
export const NATIVE_MAX_CHARS = { usual: 64 * 1024, long: 10 * 1024 * 1024 + 64 * 1024 } as const;
export const NATIVE_MAX_FIELDS = 10;
