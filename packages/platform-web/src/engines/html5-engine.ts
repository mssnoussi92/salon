// The `html5` engine (PLY-01c; ADR-0005 §2; 03 §3.4.5, §8.3; 04 §4.1): the browser's own `<video>`
// playing the provider's URL directly, following its 302 to a fresh token with no CORS. Not a lazy
// chunk: it is a few hundred lines over the platform (04 §4.1, "it's tiny").
//
// What the PlaybackController relies on (core/app/playback/DESIGN.md §5.3), each proved by the
// contract tests against the mock provider in a real Chromium (html5-engine.test.ts):
// - `create()` never touches the element's source: only `load()` attaches it, under the lease.
// - `load()` resolves on the first frame (frames move and nothing seeks), rejects with `aborted`
//   when its signal aborts (and lets the source go), `blocked` when autoplay is refused. After
//   `blocked` the source stays attached and loading until `release()`, so the controller starts
//   it muted (`setMuted(true)`, `play()`) with no second request.
// - `release()` never rejects, is idempotent and resolves when no request can follow: pause,
//   `removeAttribute('src')`, `load()`, then the element's `emptied` event. No request follows the
//   `load()`, but the old connection's close reaches the provider a moment later: a next stream
//   started at once was refused by the mock's one-connection rule about one time in ten, never
//   after `emptied` (the contract test counts both). A teardown still under way also delays the
//   next `load()`. One case the engine can't close: a release just as the answer's headers arrive,
//   before its first body byte, can leave Chromium holding that connection until the body starts,
//   or about 5 s if it doesn't (seen with the mock; PLY-01c brief §11).
// - A film that starts with no picture rejects with `decode` (CORE-20), where the device's `<video>`
//   says so (`pictureSize`): Chromium plays the sound of an HEVC film it can't draw, with no error.
// - `canSeekInPlace(sec)` (BUG-SEEK-1; the L7 `SeekInPlace` extension, DESIGN.md §7.3) is true only
//   inside a range the element holds (`video.buffered`). A seek anywhere else makes Chromium ask the
//   post-302 token URL for a new byte range, which a provider with short-lived tokens or a strict
//   one-connection count refuses: the stream then errors after its first frame. The controller opens
//   the stream again at such a place instead, with a fresh 302 under the lease.
// - `setOutsideText(track)` (PLY-07a; the L7 `OutsideTextEngine` extension, DESIGN.md §10.2) shows
//   subtitles from outside the stream as a `<track>` of their own (`OutsideTrack`), only while a
//   source is attached; the source's tracks leave it out, and letting the source go removes it.
// - One element (D8; AGENTS.md rule 4): the engine only touches the element while it holds a
//   source of its own, so a release with nothing held leaves another engine's source alone, and
//   the element's events reach this engine's listeners only then.
// It never logs and never keeps the URL past `video.src` (03 §4.5, §6.6).
import {
  EngineFailure,
  type Clock,
  type EngineError,
  type EngineEvents,
  type EngineTracks,
  type PlaybackSource,
  type PlayerEngine,
  type PlayerEngineFactory,
  type Unsubscribe,
} from '@salon/core/ports';
import type { OutsideTextEngine, OutsideTextTrack, SeekInPlace, SoundAlone } from '@salon/core/app';
import { mimeOf } from '@salon/core/capabilities';
import { EngineListeners, showsFrame, whenEmptied, type PendingLoad } from './engine-parts.ts';
import {
  NO_TRACKS,
  audioTracksOf,
  listsOf,
  readTracks,
  selectAudioTrack,
  selectTextTrack,
  textTracksNow,
  type TextTrackLike,
  type TrackLists,
} from './html5-tracks.ts';
import { mediaFailure, playFailure } from './media-errors.ts';
import { OutsideTrack } from './outside-track.ts';
import { videoOf } from './video-host.ts';

/** CORE-20: a film starts with its sound and no picture. */
const SOUND_ALONE: SoundAlone = { kind: 'decode', soundAlone: true };

export interface Html5EngineDeps {
  /** For the teardown's safety limit only. */
  readonly clock: Clock;
  /**
   * This device's element has the picture's size by the first frame (`tellsPictureSize`): a film that
   * starts with none plays its sound alone, so it failed to start (CORE-20). Default: false.
   */
  readonly pictureSize?: boolean;
}

/** The source this engine attached, until it lets it go. */
interface Attached {
  /** For the error mapping's `canPlayType` question; never the URL. */
  readonly container: string;
  /** A film whose container holds a picture, on a device that tells its size (CORE-20). */
  readonly pictured: boolean;
  /** The resume point, applied once at `loadedmetadata` (a `blocked` load still needs it). */
  startAtSec: number | undefined;
  /** Text tracks already on the element: not this source's (see `readTracks`). */
  readonly foreign: ReadonlySet<TextTrackLike>;
}

class Html5Engine implements PlayerEngine, SeekInPlace, OutsideTextEngine {
  private readonly video: HTMLVideoElement;
  private readonly clock: Clock;
  private readonly pictureSize: boolean;
  private readonly listeners = new EngineListeners();
  /** PLY-07a's subtitles from outside the stream, while this engine holds a source. */
  private readonly outside: OutsideTrack;
  private attached: Attached | null = null;
  private pending: PendingLoad | null = null;
  /** The last detach, until the element confirmed it (`emptied`); null when none is under way. */
  private teardown: Promise<void> | null = null;

  constructor(video: HTMLVideoElement, { clock, pictureSize = false }: Html5EngineDeps) {
    this.video = video;
    this.clock = clock;
    this.pictureSize = pictureSize;
    this.outside = new OutsideTrack(video);
    this.watch();
  }

  load(
    source: PlaybackSource,
    options: {
      readonly startAtSec?: number;
      readonly muted?: boolean;
      readonly signal: AbortSignal;
    },
  ): Promise<void> {
    this.settle({ kind: 'aborted' });
    const { signal } = options;
    if (signal.aborted) return Promise.reject(new EngineFailure({ kind: 'aborted' }));
    // The controller releases before every load (DESIGN.md §5.3); if it didn't, the old source
    // still goes first, and the new one waits for its teardown, so two loads never overlap.
    if (this.attached !== null) this.detach();
    const video = this.video;
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        if (this.pending !== pending) return;
        this.settle({ kind: 'aborted' });
        if (this.attached !== null) this.detach();
      };
      const pending: PendingLoad = {
        resolve: () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        },
        reject: (error) => {
          signal.removeEventListener('abort', onAbort);
          reject(new EngineFailure(error));
        },
        played: false,
      };
      this.pending = pending;
      signal.addEventListener('abort', onAbort);
      const attach = (): void => {
        // A release, an abort or a newer load came first: nothing is attached.
        if (this.pending !== pending) return;
        const start = options.startAtSec;
        this.attached = {
          container: source.container,
          pictured:
            this.pictureSize &&
            source.mode === 'vod' &&
            mimeOf(source.container)?.startsWith('video/') === true,
          startAtSec: start !== undefined && start > 0 ? start : undefined,
          foreign: textTracksNow(listsOf(video)),
        };
        video.muted = options.muted === true;
        video.src = source.url;
        video.play().then(
          () => {
            if (this.pending !== pending) return;
            pending.played = true;
            this.checkFirstFrame();
          },
          (error: unknown) => {
            if (this.pending === pending) this.settle(playFailure(error, this.elementError()));
          },
        );
      };
      if (this.teardown === null) attach();
      else void this.teardown.then(attach);
    });
  }

  play(): Promise<void> {
    if (this.attached === null) return Promise.reject(new EngineFailure({ kind: 'aborted' }));
    return this.video.play().then(
      () => {
        // The muted start of a load that was `blocked`: its first frame is here, not in `load()`.
        if (this.soundAlone()) throw new EngineFailure(SOUND_ALONE);
      },
      (error: unknown) => {
        throw new EngineFailure(playFailure(error, this.elementError()));
      },
    );
  }

  pause(): void {
    if (this.attached !== null) this.video.pause();
  }

  paused(): boolean {
    return this.attached === null || this.video.paused;
  }

  setMuted(muted: boolean): void {
    if (this.attached !== null) this.video.muted = muted;
  }

  seek(sec: number): void {
    if (this.attached !== null && Number.isFinite(sec)) this.video.currentTime = Math.max(0, sec);
  }

  canSeekInPlace(sec: number): boolean {
    if (this.attached === null || !Number.isFinite(sec)) return false;
    const held = this.video.buffered;
    for (let i = 0; i < held.length; i += 1) {
      if (sec >= held.start(i) && sec <= held.end(i)) return true;
    }
    return false;
  }

  position(): number {
    return this.attached === null ? 0 : this.video.currentTime;
  }

  duration(): number | undefined {
    const duration = this.video.duration;
    // NaN before the metadata, Infinity for a live stream.
    return this.attached !== null && Number.isFinite(duration) ? duration : undefined;
  }

  tracks(): EngineTracks {
    const attached = this.attached;
    return attached === null ? NO_TRACKS : readTracks(this.lists(), attached.foreign);
  }

  selectAudio(id: string): void {
    if (this.attached !== null) selectAudioTrack(this.lists(), id);
  }

  selectText(id: string | null): void {
    if (this.attached !== null) selectTextTrack(this.lists(), id);
  }

  /**
   * PLY-07a's L7 extension (`OutsideTextEngine`): the subtitles as a `<track>` of their own, only
   * while a source is attached; the release takes them away.
   */
  setOutsideText(track: OutsideTextTrack | null): void {
    if (track !== null && this.attached === null) return;
    this.outside.show(track);
  }

  release(): Promise<void> {
    this.settle({ kind: 'aborted' });
    if (this.attached !== null) this.detach();
    return this.teardown ?? Promise.resolve();
  }

  on<E extends keyof EngineEvents>(
    event: E,
    listener: (payload: EngineEvents[E]) => void,
  ): Unsubscribe {
    return this.listeners.on(event, listener);
  }

  /** The element's events, once for the engine's life; heard only while it holds a source. */
  private watch(): void {
    const video = this.video;
    const on = (target: EventTarget | undefined, type: string, fn: () => void): void => {
      target?.addEventListener(type, () => {
        if (this.attached !== null) fn();
      });
    };
    on(video, 'loadedmetadata', () => {
      this.seekToStart();
      this.emitTracks();
    });
    on(video, 'playing', () => {
      this.checkFirstFrame();
      this.emit('playing', undefined);
    });
    on(video, 'seeked', () => {
      this.checkFirstFrame();
    });
    on(video, 'pause', () => {
      this.emit('pause', undefined);
    });
    on(video, 'waiting', () => {
      this.emit('stall', undefined);
    });
    on(video, 'ended', () => {
      this.emit('ended', undefined);
    });
    on(video, 'timeupdate', () => {
      this.emit('timeupdate', video.currentTime);
    });
    on(video, 'error', () => {
      const error = this.elementError() ?? { kind: 'network' };
      // Before the first frame `load()` rejects and the controller decides; after it, an event.
      if (this.pending !== null) this.settle(error);
      else this.emit('error', error);
    });
    for (const list of [video.textTracks, audioTracksOf(video)]) {
      on(list, 'addtrack', () => {
        this.emitTracks();
      });
      on(list, 'removetrack', () => {
        this.emitTracks();
      });
    }
  }

  /** The element's track lists, the outside subtitles' track marked as not the source's. */
  private lists(): TrackLists {
    return { ...listsOf(this.video), outside: this.outside.textTrack };
  }

  /** What the element's own error means, or null while it has none. */
  private elementError(): EngineError | null {
    const { error } = this.video;
    if (error === null) return null;
    const mime = this.attached === null ? undefined : mimeOf(this.attached.container);
    const playable = mime !== undefined && this.video.canPlayType(mime) !== '';
    return mediaFailure(error.code, playable);
  }

  private seekToStart(): void {
    const attached = this.attached;
    if (attached?.startAtSec === undefined) return;
    this.video.currentTime = attached.startAtSec;
    attached.startAtSec = undefined;
  }

  /** The first frame: `play()` resolved, frames move and no seek is under way. */
  private checkFirstFrame(): void {
    const pending = this.pending;
    if (pending === null || !pending.played || !showsFrame(this.video)) return;
    this.settle(this.soundAlone() ? SOUND_ALONE : null);
  }

  /**
   * The film plays and has no picture (CORE-20): Chromium drops a picture it has no decoder for, HEVC
   * for one, plays the sound and says no error. Its size, known with the metadata, stays 0.
   */
  private soundAlone(): boolean {
    return this.attached?.pictured === true && this.video.videoWidth === 0;
  }

  /** Settles the waiting load, if any: resolved for null, else rejected with the error. */
  private settle(error: EngineError | null): void {
    const pending = this.pending;
    if (pending === null) return;
    this.pending = null;
    if (error === null) pending.resolve();
    else pending.reject(error);
  }

  /**
   * Stops the element and lets the source go: no stream request can follow (US-47 AC4). `teardown`
   * resolves at the element's `emptied` event, which the load algorithm queues when the element
   * had a resource, or after TEARDOWN_WAIT_MS at the latest; it never rejects.
   */
  private detach(): void {
    this.attached = null;
    this.outside.clear();
    const video = this.video;
    const hadResource = video.networkState !== HTMLMediaElement.NETWORK_EMPTY;
    video.pause();
    video.removeAttribute('src');
    if (!hadResource) {
      video.load();
      return;
    }
    const done = whenEmptied(video, this.clock);
    this.teardown = done;
    void done.then(() => {
      if (this.teardown === done) this.teardown = null;
    });
    video.load();
  }

  private emitTracks(): void {
    this.emit('tracks', this.tracks());
  }

  private emit<E extends keyof EngineEvents>(event: E, payload: EngineEvents[E]): void {
    this.listeners.emit(event, payload);
  }
}

/**
 * The `html5` engine factory: always available on the web, embedded in the page. `create()` makes
 * an engine over the host's `<video>` (a host from `createVideoHost`) and touches nothing else.
 */
export function createHtml5EngineFactory(deps: Html5EngineDeps): PlayerEngineFactory {
  return {
    id: 'html5',
    presentation: 'embedded',
    isAvailable: () => true,
    create: (host) =>
      new Promise<PlayerEngine>((resolve) => {
        resolve(new Html5Engine(videoOf(host), deps));
      }),
  };
}
