// The fake Android app (AND-01; ADR-0021 §10): the app's side of the `SalonNative` bridge, for unit
// tests and for Playwright (playwright.ts). It keeps the rules of core/ports/native.ts, the second
// lock on the stream first, and reads with the contract's own schemas: a page that breaks the
// contract gets the `error` the real app would send. Test code only, no Node built-ins, no DOM.
//
//   const app = createFakeSalonNative({ ui: 'tv' });
//   const native = app.connect();                       // what the page finds as window.SalonNative
//   native.onmessage = ({ data }) => …;
//   native.postMessage(JSON.stringify({ type: 'hello', id: 1, … }));
//   app.back();  app.home();  app.player.fail({ kind: 'http', httpStatus: 403 });
//   app.player.mostOpen;                                // 1 at most, or the lock doesn't hold
//
// By default a load plays: tracks, the first picture, `playing` (`paused` when it opens paused). With
// `plays: false` the test says what happens. Its answers come in a microtask, never inside
// `postMessage`, as in the real app.
import type { AccountId, SourceSecrets } from '@salon/core/domain';
import {
  NATIVE_HIDDEN_STOP_MS,
  NATIVE_PROTOCOL,
  commonProtocol,
  type AppMessage,
  type InputAction,
  type NativeErrorCode,
  type NativeFacts,
  type NativeHttpResult,
  type NativeLeaveMode,
  type NativeMediaCommand,
  type NativeProtocolRange,
  type NativeRefusal,
  type PageMessage,
  type SalonNativePort,
} from '@salon/core/ports';
import { readAppMessage, readPageMessage } from '@salon/core/schemas';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Said = DistributiveOmit<AppMessage, 'id'>;
type PageSaid<Type extends PageMessage['type']> = Extract<PageMessage, { readonly type: Type }>;
type Tracks = Pick<Extract<AppMessage, { type: 'player.tracks' }>, 'audio' | 'text'>;
type PlayerFailure = DistributiveOmit<
  Extract<AppMessage, { type: 'player.error' }>,
  'type' | 'id' | 'seq'
>;

/** What the app says of its device in `hello.ok`; the TV's are AND-00's (docs/qa/and-00-results.md §5). */
export const FAKE_FACTS: Readonly<Record<NativeFacts['ui'], NativeFacts>> = {
  tv: {
    app: { versionName: '1.0.0', versionCode: 515_000 },
    sdkInt: 30,
    ui: 'tv',
    memory: { totalMb: 1536, lowRam: true },
    features: ['open-external', 'save-file'],
    decoders: {
      video: [
        { codec: 'h264', maxHeight: 2160 },
        { codec: 'hevc', maxHeight: 2160 },
        { codec: 'vp9', maxHeight: 2160 },
        { codec: 'mpeg2', maxHeight: 1080 },
        { codec: 'mpeg4', maxHeight: 1080 },
      ],
      audio: ['aac', 'mp3', 'ac3', 'eac3'],
    },
    outputs: { audio: [] },
  },
  touch: {
    app: { versionName: '1.0.0', versionCode: 515_000 },
    sdkInt: 36,
    ui: 'touch',
    memory: { totalMb: 11_500, lowRam: false },
    features: ['picture-in-picture', 'sound-only', 'open-external', 'save-file'],
    decoders: {
      video: [
        { codec: 'h264', maxHeight: 2160 },
        { codec: 'hevc', maxHeight: 2160 },
      ],
      audio: ['aac', 'mp3'],
    },
    outputs: { audio: [] },
  },
};

const NO_TRACKS: Tracks = { audio: [], text: [] };
type Insets = Pick<Extract<AppMessage, { type: 'insets' }>, 'top' | 'right' | 'bottom' | 'left'>;
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface FakeSalonNativeOptions {
  /** Default `tv`. */
  readonly ui?: NativeFacts['ui'];
  /** Facts that differ from {@link FAKE_FACTS}. */
  readonly facts?: Partial<Omit<NativeFacts, 'ui'>>;
  /** An older or a newer app than the page. */
  readonly protocol?: NativeProtocolRange;
  /** False: nothing happens to a load until the test says so. Default true. */
  readonly plays?: boolean;
  /** What a film has, in `player.tracks`. */
  readonly tracks?: Tracks;
  /** What the system's bars cover, said after `hello.ok`. Default nothing. */
  readonly insets?: Insets;
  /** False: a stream's connection closes only at `player.closed()`. Default true. */
  readonly closes?: boolean;
  /** The provider's or the companion's answers to `http.send`. Default: `unreachable`. */
  readonly http?: (request: PageSaid<'http.send'>) => NativeHttpResult | Promise<NativeHttpResult>;
  /** What `app.openExternal` and `app.saveFile` end with. Default `ok`. */
  readonly openExternal?: 'ok' | Extract<NativeErrorCode, 'no-app' | 'failed'>;
  readonly saveFile?: 'ok' | Extract<NativeErrorCode, 'cancelled' | 'failed'>;
}

/** The app's one player, as the test sees and drives it. */
export interface FakeNativePlayer {
  /** The load that is open, or whose connection is still closing. */
  readonly open: PageSaid<'player.load'> | null;
  /** The most connections there were at one time. */
  readonly mostOpen: number;
  /** Every opening and closing, in order: `open 1`, `close 1`. */
  readonly history: readonly string[];
  readonly paused: boolean;
  readonly muted: boolean;
  readonly sec: number;
  readonly audio: string | null;
  readonly text: string | null;
  start(): void;
  stall(): void;
  time(sec: number, durationSec?: number): void;
  end(): void;
  /** As the real player: the error, then the connection closes. */
  fail(failure: PlayerFailure): void;
  /** With `closes: false`: the connection that was closing is closed. */
  closed(): void;
}

export interface FakeSalonNative {
  readonly player: FakeNativePlayer;
  /** A page's `window.SalonNative`. Each call is a new page: the one before it hears nothing more. */
  connect(): SalonNativePort;
  /** What the page said and the app took, in order. With logins and addresses: for a test's eyes. */
  readonly heard: readonly PageMessage[];
  /** What the app refused, as the `error`s it sent. */
  readonly refused: readonly NativeRefusal[];
  readonly secrets: ReadonlyMap<AccountId, Readonly<SourceSecrets>>;
  readonly library: string | null;
  /** The page asked to leave (`app.exit`), or Back came before any `hello`. */
  readonly left: boolean;
  /** Say anything else the contract has. Throws when the contract doesn't have it. */
  say(message: Said): void;
  back(): void;
  /** One press: `down`, then `up`. */
  press(action: InputAction): void;
  media(command: NativeMediaCommand): void;
  /** The person goes Home: what `session.mode` says happens. */
  home(): void;
  comeBack(): void;
  /** The WebView's renderer dies: the stream closes, and the next page says `hello` again. */
  loseRenderer(): void;
  /** Stops the 2 s timer of a test that ends while hidden. */
  dispose(): void;
}

interface Playing {
  readonly load: PageSaid<'player.load'>;
  /** Its first picture came: before it, nothing is said of a play or a pause. */
  shown: boolean;
  paused: boolean;
  muted: boolean;
  sec: number;
  audio: string | null;
  text: string | null;
  closing: boolean;
}

export function createFakeSalonNative(options: FakeSalonNativeOptions = {}): FakeSalonNative {
  const facts: NativeFacts = { ...FAKE_FACTS[options.ui ?? 'tv'], ...options.facts };
  const protocol = options.protocol ?? NATIVE_PROTOCOL;
  const secrets = new Map<AccountId, Readonly<SourceSecrets>>();
  let library: string | null = null;
  let left = false;
  const heard: PageMessage[] = [];
  const refused: NativeRefusal[] = [];

  // --- The page on the other side ---
  let page: SalonNativePort | null = null;
  /** After `hello`: the protocol both speak, or null when they have none. */
  let common: number | null | undefined;
  let ids = 0;
  /** One more at each `hello`: what was on its way to the page before it is lost. */
  let visit = 0;

  const say = (message: Said): void => {
    ids += 1;
    const text = JSON.stringify({ ...message, id: ids });
    const read = readAppMessage(text);
    if (!read.ok)
      throw new Error(`the fake app breaks the contract: ${JSON.stringify(read.error)}`);
    if (message.type === 'player.firstFrame' && now !== null) now.shown = true;
    const to = page;
    const during = visit;
    // A page that is gone hears nothing: its reply proxy died with it.
    void Promise.resolve().then(() => {
      if (to === page && during === visit) to?.onmessage?.({ data: text });
    });
  };
  const refuse = (refusal: NativeRefusal): void => {
    refused.push(refusal);
    say({ type: 'error', ...refusal });
  };
  const done = (to: number): void => say({ type: 'ok', to });

  /** By the page's name for each `http.send`: the `id` to answer. One answer each, the first. */
  const asked = new Map<string, number>();

  // --- The player and its lock ---
  let now: Playing | null = null;
  /** A load that waits for the connection before it to close. */
  let next: PageSaid<'player.load'> | null = null;
  let lastSeq = 0;
  let mostOpen = 0;
  const history: string[] = [];
  let onLeave: NativeLeaveMode = 'stop';
  let hidden = false;
  let playsOn = false;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;

  const openIt = (load: PageSaid<'player.load'>): void => {
    now = {
      load,
      shown: false,
      paused: load.paused === true,
      muted: load.muted === true,
      sec: load.startAtSec ?? 0,
      audio: null,
      text: null,
      closing: false,
    };
    history.push(`open ${load.seq}`);
    const open = history.filter((line) => line.startsWith('open')).length;
    const closed = history.length - open;
    mostOpen = Math.max(mostOpen, open - closed);
    if (options.plays !== false) player.start();
  };
  /** One that never opened, because the app is hidden. */
  const abort = (seq: number): void => {
    say({ type: 'player.error', seq, kind: 'aborted' });
    say({ type: 'player.released', seq });
  };
  const closed = (): void => {
    if (now?.closing !== true) return;
    const { seq } = now.load;
    history.push(`close ${seq}`);
    now = null;
    onLeave = 'stop';
    say({ type: 'player.released', seq });
    const waiting = next;
    next = null;
    if (waiting === null) return;
    // The person has left while it waited.
    if (hidden) abort(waiting.seq);
    else openIt(waiting);
  };
  const close = (): void => {
    if (now === null || now.closing) return;
    now.closing = true;
    if (options.closes !== false) closed();
  };
  /** The app's own stop: whatever waits is released with what is open. */
  const stop = (): void => {
    if (next !== null) say({ type: 'player.released', seq: next.seq });
    next = null;
    close();
  };
  /** The page is gone: nobody to tell, and nothing waits. */
  const drop = (): void => {
    next = null;
    playsOn = false;
    asked.clear();
    if (now !== null) history.push(`close ${now.load.seq}`);
    now = null;
    lastSeq = 0;
    onLeave = 'stop';
    clearTimeout(stopTimer);
  };
  /** The load a test speaks of. A closing one says nothing more but `player.released`. */
  const playing = (): Playing => {
    if (now === null || now.closing) throw new Error('the fake app plays nothing');
    return now;
  };

  const player: FakeNativePlayer = {
    get open() {
      return now?.load ?? null;
    },
    get mostOpen() {
      return mostOpen;
    },
    get history() {
      return history;
    },
    get paused() {
      return now?.paused ?? false;
    },
    get muted() {
      return now?.muted ?? false;
    },
    get sec() {
      return now?.sec ?? 0;
    },
    get audio() {
      return now?.audio ?? null;
    },
    get text() {
      return now?.text ?? null;
    },
    start() {
      const film = playing();
      const { seq } = film.load;
      say({ type: 'player.tracks', seq, ...(options.tracks ?? NO_TRACKS) });
      say({ type: 'player.firstFrame', seq });
      say({ type: film.paused ? 'player.paused' : 'player.playing', seq });
    },
    stall() {
      say({ type: 'player.stalled', seq: playing().load.seq });
    },
    time(sec, durationSec) {
      const film = playing();
      film.sec = sec;
      say({
        type: 'player.time',
        seq: film.load.seq,
        sec,
        ...(durationSec === undefined ? {} : { durationSec }),
      });
    },
    end() {
      say({ type: 'player.ended', seq: playing().load.seq });
    },
    fail(failure) {
      say({ type: 'player.error', seq: playing().load.seq, ...failure });
      close();
    },
    closed,
  };

  const load = (message: PageSaid<'player.load'>): void => {
    if (message.seq <= lastSeq) {
      refuse({ to: message.id, code: 'invalid', fields: ['seq'] });
      return;
    }
    lastSeq = message.seq;
    if (hidden && !playsOn) {
      abort(message.seq);
      return;
    }
    // One that never opened has no connection: it is released as it is replaced.
    if (next !== null) say({ type: 'player.released', seq: next.seq });
    next = null;
    if (now === null) {
      openIt(message);
      return;
    }
    next = message;
    close();
  };

  /** A command for the load it names, and only for that one. */
  const command = (message: Extract<PageMessage, { readonly seq: number }>): void => {
    if (message.type === 'player.load') {
      load(message);
      return;
    }
    const { seq } = message;
    if (message.type === 'player.release' && next?.seq === seq) {
      next = null;
      say({ type: 'player.released', seq });
      return;
    }
    const pauses = message.type === 'player.pause';
    // One that waits for the connection before it opens as the last of these said.
    if (next?.seq === seq && (pauses || message.type === 'player.play')) {
      next = { ...next, paused: pauses };
      return;
    }
    if (now?.load.seq !== seq || now.closing) return;
    switch (message.type) {
      case 'player.play':
      case 'player.pause':
        now.paused = pauses;
        if (now.shown) say({ type: pauses ? 'player.paused' : 'player.playing', seq });
        break;
      case 'player.seek':
        player.time(message.sec);
        break;
      case 'player.mute':
        now.muted = message.muted;
        break;
      case 'player.selectAudio':
        now.audio = message.track;
        break;
      case 'player.selectText':
        now.text = message.track;
        break;
      case 'player.release':
        close();
        break;
    }
  };

  // --- The network ---
  const answer = (request: string, result: NativeHttpResult): void => {
    const to = asked.get(request);
    if (to === undefined) return;
    asked.delete(request);
    say({ type: 'http.answer', to, result });
  };
  const send = async (message: PageSaid<'http.send'>): Promise<void> => {
    asked.set(message.request, message.id);
    const result = await options.http?.(message);
    answer(message.request, result ?? { ok: false, failure: 'unreachable' });
  };

  // --- The app ---
  const leaveTo = (mode: Exclude<NativeLeaveMode, 'stop'>): void => {
    playsOn = true;
    hidden = mode === 'sound-only';
    say({ type: 'lifecycle', state: hidden ? 'hidden' : 'small', playsOn });
  };
  const has = (mode: NativeLeaveMode): boolean => mode === 'stop' || facts.features.includes(mode);

  const hear = (message: PageMessage): void => {
    switch (message.type) {
      case 'hello':
        drop();
        visit += 1;
        ids = 0;
        common = commonProtocol(protocol, message.protocol);
        say({ type: 'hello.ok', to: message.id, protocol, ...facts });
        say({ type: 'insets', ...(options.insets ?? NO_INSETS) });
        if (hidden) say({ type: 'lifecycle', state: 'hidden', playsOn: false });
        break;
      case 'session.mode':
        if (!has(message.onLeave)) {
          refuse({ to: message.id, code: 'unsupported' });
          break;
        }
        onLeave = message.onLeave;
        if (message.now === true && onLeave !== 'stop' && now !== null) leaveTo(onLeave);
        break;
      case 'http.send':
        void send(message);
        break;
      case 'http.abort':
        answer(message.request, { ok: false, failure: 'aborted' });
        break;
      case 'secrets.get':
        say({
          type: 'secrets.value',
          to: message.id,
          secrets: secrets.get(message.account) ?? null,
        });
        break;
      case 'secrets.set':
        secrets.set(message.account, message.secrets);
        done(message.id);
        break;
      case 'secrets.delete':
        secrets.delete(message.account);
        done(message.id);
        break;
      case 'secrets.clear':
        secrets.clear();
        done(message.id);
        break;
      case 'library.save':
        library = message.copy;
        done(message.id);
        break;
      case 'library.load':
        say({ type: 'library.copy', to: message.id, copy: library });
        break;
      case 'app.openExternal':
      case 'app.saveFile': {
        const opens = message.type === 'app.openExternal';
        const end = (opens ? options.openExternal : options.saveFile) ?? 'ok';
        if (!facts.features.includes(opens ? 'open-external' : 'save-file')) {
          refuse({ to: message.id, code: 'unsupported' });
        } else if (end === 'ok') done(message.id);
        else refuse({ to: message.id, code: end });
        break;
      }
      case 'app.exit':
        left = true;
        drop();
        break;
      case 'player.layout':
      case 'session.meta':
      case 'error':
        break;
      default:
        command(message);
    }
  };

  const receive = (text: string): void => {
    const read = readPageMessage(text);
    if (!read.ok) {
      refuse(read.error);
      return;
    }
    const message = read.value;
    if (message.type !== 'hello' && message.type !== 'error') {
      if (common === undefined) {
        refuse({ to: message.id, code: 'not-ready' });
        return;
      }
      if (common === null && message.type !== 'app.exit') {
        refuse({ to: message.id, code: 'unsupported' });
        return;
      }
    }
    heard.push(message);
    hear(message);
  };

  const gone = (): void => {
    drop();
    page = null;
    common = undefined;
  };

  return {
    player,
    connect() {
      gone();
      const port: SalonNativePort = {
        onmessage: null,
        postMessage(text) {
          if (page === port) receive(text);
        },
      };
      page = port;
      return port;
    },
    heard,
    refused,
    secrets,
    get library() {
      return library;
    },
    get left() {
      return left;
    },
    say,
    back() {
      if (common === undefined) left = true;
      else say({ type: 'back' });
    },
    press(action) {
      say({ type: 'key', action, phase: 'down' });
      say({ type: 'key', action, phase: 'up' });
    },
    media(command) {
      say({ type: 'media', ...command });
    },
    home() {
      if (now !== null && !now.closing && onLeave !== 'stop') {
        leaveTo(onLeave);
        return;
      }
      hidden = true;
      playsOn = false;
      say({ type: 'lifecycle', state: 'hidden', playsOn });
      clearTimeout(stopTimer);
      stopTimer = setTimeout(stop, NATIVE_HIDDEN_STOP_MS);
    },
    comeBack() {
      clearTimeout(stopTimer);
      hidden = false;
      playsOn = false;
      say({ type: 'lifecycle', state: 'visible', playsOn: false });
    },
    loseRenderer: gone,
    dispose() {
      clearTimeout(stopTimer);
    },
  };
}
