// A fake PlayerEngine and its factory, with a stream meter that plays the network log of US-20 AC4
// and US-47 AC4 (PLY-01a design PR; DESIGN.md §12). Strict on purpose: the meter counts requests,
// not engines. Every `load()` opens a stream of its own, and that stream stays open until a
// `release()` called after it has finished: an abort alone closes nothing, and a second `load()` on
// the same engine detaches nothing. So a controller that aborts without releasing, loads before the
// previous release resolved, or loads twice on one engine without a release in between, shows up as
// two open streams, whichever engines it used. Test code only. It keeps no URL: the meter records
// the URL's last path segment (`101.m3u8`).
import type {
  EngineError,
  EngineEvents,
  EngineId,
  EngineTracks,
  PlaybackSource,
  PlayerEngine,
  PlayerEngineFactory,
  Unsubscribe,
  VideoHost,
} from '../../../ports/index.ts';
import { EngineFailure } from '../../../ports/index.ts';
import type { OutsideTextEngine, OutsideTextTrack } from '../types.ts';

export interface StreamEvent {
  /** Clock time of the event. */
  readonly at: number;
  readonly type: 'request' | 'detached';
  readonly engine: EngineId;
  /** The requested file, e.g. `101.m3u8`: enough to tell streams apart, with no credential. */
  readonly target: string;
}

/** One stream request, open until a release detaches it. Opaque: compared by identity. */
interface OpenStream {
  readonly engine: EngineId;
  readonly target: string;
}

/**
 * Counts open streams across every fake engine of a test: the provider allows one (ADR-0005). It
 * counts requests, not engines, so two loads on the same engine without a release in between are
 * two open streams.
 */
export class StreamMeter {
  readonly events: StreamEvent[] = [];
  private readonly now: () => number;
  private readonly open = new Set<OpenStream>();
  private max = 0;

  constructor(now: () => number) {
    this.now = now;
  }

  /** Streams open now. */
  get openCount(): number {
    return this.open.size;
  }

  /** The most streams ever open at once: 1 in every passing spec (US-20 AC4). */
  get maxOpen(): number {
    return this.max;
  }

  /** Requests made at or after `at` (US-47 AC4: none once playback has stopped). */
  requestsSince(at: number): readonly StreamEvent[] {
    return this.events.filter((e) => e.type === 'request' && e.at >= at);
  }

  /** A new stream request: always a new open stream, whatever else the engine has open. */
  request(engine: EngineId, target: string): OpenStream {
    const stream: OpenStream = { engine, target };
    this.open.add(stream);
    this.max = Math.max(this.max, this.open.size);
    this.events.push({ at: this.now(), type: 'request', engine, target });
    return stream;
  }

  /** The stream is detached; a stream already detached is ignored. */
  detached(stream: OpenStream): void {
    if (!this.open.delete(stream)) return;
    this.events.push({
      at: this.now(),
      type: 'detached',
      engine: stream.engine,
      target: stream.target,
    });
  }
}

type Listener<E extends keyof EngineEvents> = (payload: EngineEvents[E]) => void;
type Listeners = { [E in keyof EngineEvents]: Set<Listener<E>> };

interface PendingLoad {
  readonly resolve: () => void;
  readonly reject: (failure: EngineFailure) => void;
}

const NO_TRACKS: EngineTracks = { audio: [], text: [] };

/** The last path segment of a URL: the fake's stream label. */
const fileOf = (url: string): string => url.slice(url.lastIndexOf('/') + 1);

export interface FakeEngineOptions {
  readonly id: EngineId;
  readonly meter: StreamMeter;
  /** `frame`: load() resolves on its own; `hold` (default): it waits for firstFrame() or failLoad(). */
  readonly load?: 'frame' | 'hold';
  /** `now` (default): release() detaches at once; `hold`: it waits for finishRelease(). */
  readonly release?: 'now' | 'hold';
  /** What duration() reports once a VOD source is loaded. A live source, or none, reports none. */
  readonly duration?: number;
}

/** A held release(): the streams it detaches when it finishes. */
interface ReleaseRun {
  readonly done: Promise<void>;
  readonly streams: Set<OpenStream>;
  readonly finish: () => void;
}

export class FakePlayerEngine implements PlayerEngine, OutsideTextEngine {
  readonly id: EngineId;
  /**
   * Every call, in order: `load 101.m3u8 muted=false at=-` (and ` paused` when asked to open so),
   * `release`, `pause`, `seek 30`, ...
   */
  readonly calls: string[] = [];
  loadMode: 'frame' | 'hold';
  releaseMode: 'now' | 'hold';
  /** `play()` rejects with `blocked` while true (autoplay refused). */
  playBlocked = false;
  /** As `media3`, a load asked to open paused (AM-85) does. Default false, as the web's: it plays. */
  opensPaused = false;
  /**
   * What it holds, as `[from, to]` seconds: `canSeekInPlace` (BUG-SEEK-1) answers from it. Null
   * (default): it says every place, so the controller seeks in place, as with an engine that can't
   * tell.
   */
  held: readonly (readonly [number, number])[] | null = null;
  muted = false;
  audioId: string | null = null;
  textId: string | null = null;
  /** The outside subtitles it shows now (PLY-07a), as `setOutsideText` last gave them. */
  outside: OutsideTextTrack | null = null;
  private readonly meter: StreamMeter;
  private readonly listeners: Listeners = {
    pause: new Set(),
    playing: new Set(),
    stall: new Set(),
    error: new Set(),
    ended: new Set(),
    tracks: new Set(),
    timeupdate: new Set(),
  };
  private pending: PendingLoad | null = null;
  /** The streams this engine requested that no finished release() has detached yet. */
  private readonly streams = new Set<OpenStream>();
  private releaseRun: ReleaseRun | null = null;
  private isPaused = true;
  /** The load under way opens paused. */
  private waits = false;
  private pos = 0;
  private readonly vodDuration: number | undefined;
  private dur: number | undefined;
  private list: EngineTracks = NO_TRACKS;

  constructor(options: FakeEngineOptions) {
    this.id = options.id;
    this.meter = options.meter;
    this.loadMode = options.load ?? 'hold';
    this.releaseMode = options.release ?? 'now';
    this.vodDuration = options.duration;
  }

  /** A load is waiting for its first frame. */
  get loading(): boolean {
    return this.pending !== null;
  }

  /** A release() is waiting for finishRelease(). */
  get releasing(): boolean {
    return this.releaseRun !== null;
  }

  /** Streams this engine has open now (more than 1 is a bug in the code under test). */
  get openStreams(): number {
    return this.streams.size;
  }

  load(
    source: PlaybackSource,
    options: {
      readonly startAtSec?: number;
      readonly muted?: boolean;
      readonly paused?: boolean;
      readonly signal: AbortSignal;
    },
  ): Promise<void> {
    const file = fileOf(source.url);
    const paused = options.paused === true;
    this.calls.push(
      `load ${file} muted=${String(options.muted ?? false)} at=${String(options.startAtSec ?? '-')}${paused ? ' paused' : ''}`,
    );
    this.waits = paused && this.opensPaused;
    // A new load aborts the previous one's wait, but detaches nothing: only a release() does. The
    // controller never relies on load() replacing a source (DESIGN.md §5.3), so a second load
    // without a release in between counts as a second open stream.
    this.rejectPending({ kind: 'aborted' });
    if (options.signal.aborted) return Promise.reject(new EngineFailure({ kind: 'aborted' }));
    this.streams.add(this.meter.request(this.id, file));
    this.muted = options.muted ?? false;
    this.pos = options.startAtSec ?? 0;
    this.dur = source.mode === 'vod' ? this.vodDuration : undefined;
    this.isPaused = true;
    const done = new Promise<void>((resolve, reject) => {
      const pending: PendingLoad = { resolve, reject };
      this.pending = pending;
      options.signal.addEventListener(
        'abort',
        () => {
          if (this.pending === pending) this.rejectPending({ kind: 'aborted' });
        },
        { once: true },
      );
    });
    if (this.loadMode === 'frame') this.firstFrame();
    return done;
  }

  /** The first frame: the pending load resolves and frames move (`playing`), unless it opens paused. */
  firstFrame(): void {
    const pending = this.pending;
    if (pending === null) return;
    this.pending = null;
    this.isPaused = this.waits;
    pending.resolve();
    this.emit(this.waits ? 'pause' : 'playing', undefined);
  }

  /** The pending load rejects with this error. */
  failLoad(error: EngineError): void {
    this.rejectPending(error);
  }

  play(): Promise<void> {
    this.calls.push('play');
    if (this.playBlocked) return Promise.reject(new EngineFailure({ kind: 'blocked' }));
    this.isPaused = false;
    this.emit('playing', undefined);
    return Promise.resolve();
  }

  pause(): void {
    this.calls.push('pause');
    this.isPaused = true;
    this.emit('pause', undefined);
  }

  paused(): boolean {
    return this.isPaused;
  }

  setMuted(muted: boolean): void {
    this.calls.push(`setMuted ${String(muted)}`);
    this.muted = muted;
  }

  seek(sec: number): void {
    this.calls.push(`seek ${String(sec)}`);
    this.pos = sec;
  }

  position(): number {
    return this.pos;
  }

  /** BUG-SEEK-1's L7 extension (`SeekInPlace`): whether `held` covers `sec`. Not logged in `calls`. */
  canSeekInPlace(sec: number): boolean {
    return this.held === null || this.held.some(([from, to]) => sec >= from && sec <= to);
  }

  duration(): number | undefined {
    return this.dur;
  }

  tracks(): EngineTracks {
    return this.list;
  }

  selectAudio(id: string): void {
    this.calls.push(`selectAudio ${id}`);
    this.audioId = id;
  }

  selectText(id: string | null): void {
    this.calls.push(`selectText ${String(id)}`);
    this.textId = id;
  }

  /**
   * PLY-07a's L7 extension (`OutsideTextEngine`), logged in `calls` as `outside <label> on|off` or
   * `outside none`, never with the cue text. A release takes them away, as the platform's does.
   */
  setOutsideText(track: OutsideTextTrack | null): void {
    this.calls.push(
      track === null ? 'outside none' : `outside ${track.label} ${track.showing ? 'on' : 'off'}`,
    );
    this.outside = track;
  }

  /**
   * Detaches every stream this engine opened before the call, when it finishes: at once, or at
   * finishRelease() in `hold` mode, even with no stream open (as a real engine's release can still
   * take time). A call while a release is held joins that run (and adds the streams opened since);
   * a stream loaded during the run stays open (DESIGN.md §5.3).
   */
  release(): Promise<void> {
    this.calls.push('release');
    this.outside = null;
    this.rejectPending({ kind: 'aborted' });
    const run = this.releaseRun;
    if (run !== null) {
      for (const stream of this.streams) run.streams.add(stream);
      return run.done;
    }
    if (this.releaseMode === 'now') {
      this.detach(this.streams);
      return Promise.resolve();
    }
    const streams = new Set(this.streams);
    let finish = (): void => undefined;
    const done = new Promise<void>((resolve) => {
      finish = () => {
        this.releaseRun = null;
        this.detach(streams);
        resolve();
      };
    });
    this.releaseRun = { done, streams, finish };
    return done;
  }

  /** A held release() resolves now, and the streams it covers are detached. */
  finishRelease(): void {
    this.releaseRun?.finish();
  }

  on<E extends keyof EngineEvents>(event: E, listener: Listener<E>): Unsubscribe {
    const set: Set<Listener<E>> = this.listeners[event];
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  /** Fires an engine event, as the platform would. `tracks` also replaces what tracks() returns. */
  emit<E extends keyof EngineEvents>(event: E, payload: EngineEvents[E]): void {
    if (event === 'tracks') this.list = payload as EngineTracks; // E is 'tracks' here
    if (event === 'timeupdate') this.pos = payload as number; // E is 'timeupdate' here
    if (event === 'pause') this.isPaused = true;
    if (event === 'playing') this.isPaused = false;
    const set: Set<Listener<E>> = this.listeners[event];
    for (const listener of [...set]) listener(payload);
  }

  /** Listeners now registered, for one event or all: 0 after the controller let go of the engine. */
  listenerCount(event?: keyof EngineEvents): number {
    if (event !== undefined) return this.listeners[event].size;
    return Object.values(this.listeners).reduce((n, set: Set<unknown>) => n + set.size, 0);
  }

  private detach(streams: Iterable<OpenStream>): void {
    for (const stream of [...streams]) {
      this.streams.delete(stream);
      this.meter.detached(stream);
    }
  }

  private rejectPending(error: EngineError): void {
    const pending = this.pending;
    if (pending === null) return;
    this.pending = null;
    pending.reject(new EngineFailure(error));
  }
}

/** A factory for one FakePlayerEngine, which it creates on the first `create()` and keeps. */
export class FakeEngineFactory implements PlayerEngineFactory {
  readonly id: EngineId;
  readonly presentation = 'embedded';
  readonly engine: FakePlayerEngine;
  available = true;
  /** `create()` rejects while true (a lazy chunk that failed to load). */
  createFails = false;
  /** While true, `create()` waits for `finishCreate()` (a lazy chunk still loading). */
  holdCreate = false;
  /** Calls to `create()`: the controller makes one per engine and keeps it (DESIGN.md §6.2). */
  created = 0;
  /** The hosts `create()` received: always the one `<video>` (AGENTS.md rule 4). */
  readonly hosts: VideoHost[] = [];
  private waiting: (() => void)[] = [];

  constructor(options: FakeEngineOptions) {
    this.id = options.id;
    this.engine = new FakePlayerEngine(options);
  }

  isAvailable(): boolean {
    return this.available;
  }

  create(host: VideoHost): Promise<PlayerEngine> {
    this.created += 1;
    this.hosts.push(host);
    if (this.createFails) return Promise.reject(new Error(`chunk for ${this.id} failed`));
    if (!this.holdCreate) return Promise.resolve(this.engine);
    return new Promise<PlayerEngine>((resolve) => {
      this.waiting.push(() => {
        resolve(this.engine);
      });
    });
  }

  /** Lets every held `create()` resolve. */
  finishCreate(): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const go of waiting) go();
  }
}

/** The core can't make the platform's `<video>`; an opaque stand-in (VideoHost is a brand). */
export function fakeVideoHost(): VideoHost {
  return {} as VideoHost;
}
