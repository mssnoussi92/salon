// The `media3` engine (AND-04; ADR-0021 §4; ADR-0005 §2; 03 §3.4.5): the app's own player behind the
// port that the web's engines have. The picture is under the page (`underlay`): there is no `<video>`,
// and the host is not looked at. Where the picture goes is `player.layout`, the player screen's word
// (AND-05a).
//
// What the PlaybackController relies on (core/app/playback/DESIGN.md §5.3):
// - `create()` says nothing to the app: only `load()` does, under the lease.
// - `load()` resolves on the first picture, or on the first sound of a stream without one. It rejects
//   with `aborted` when its signal aborts, and never with `blocked`: Android asks for no gesture.
// - `release()` never rejects, and resolves once the app has said `player.released` of every load: no
//   connection is left, and nothing can ask for one. Without that word it ends after RELEASE_WAIT_MS:
//   the person gets words instead of an endless wait, and the app's own lock still opens nothing
//   before the old connection is closed.
// - After an error, or the app's own stop, the place in the film stays readable until the release: the
//   controller starts again from it.
// - A seek is made in place, also a far one: the engine has no `canSeekInPlace`. On the web a far seek
//   asks the old token for more, which a provider may refuse (BUG-SEEK-1). The app closes its
//   connection and asks the provider's own address again, for a fresh token, and keeps its decoders.
// - A sound or subtitles that this device can't play are not in the lists: nobody can choose silence.
//   When no sound is left, the lists say so (`soundLost`), and the log has one line of it.
//
// The address of a stream is in one message, and nowhere else here (AGENTS.md rule 12).
import {
  EngineFailure,
  type AppMessage,
  type Clock,
  type EngineError,
  type EngineEvents,
  type EngineTracks,
  type NativeTrack,
  type PlaybackSource,
  type PlayerEngine,
  type PlayerEngineFactory,
  type Track,
  type Unsubscribe,
} from '@salon/core/ports';
import { STALL_VOD_MS, type PlaybackTimings, type SoundLost } from '@salon/core/app';
import { EngineListeners } from '@salon/platform-web/engine-parts';
import type { NativeBridge } from '../bridge/index.ts';

/** The longest a release waits for the app's `player.released`. */
export const RELEASE_WAIT_MS = 5_000;

/**
 * For the controller over this engine. The web's 3 s after a seek are for a place that Chromium holds
 * already; here a far one asks the provider again (the login's address, its redirect, then the film), so
 * it has the patience of any other wait.
 */
export const MEDIA3_TIMINGS = {
  seekStallMs: STALL_VOD_MS,
} satisfies Partial<PlaybackTimings>;

export interface Media3EngineDeps {
  readonly bridge: Pick<NativeBridge, 'tell' | 'on' | 'warn'>;
  /** For the release's limit only. */
  readonly clock: Pick<Clock, 'after'>;
  /**
   * What the app holds of the film that plays, for the seek bar (AND-05b), before `timeupdate`. Undefined
   * when the app doesn't say, and from the moment that a film is let go or another one is asked for.
   */
  readonly loaded?: (range: Heard<'player.time'>['buffered']) => void;
}

type About = Extract<AppMessage, { readonly seq: number }>;
type Heard<Type extends About['type']> = Extract<About, { readonly type: Type }>;

/** The last load, as the app tells it. */
interface Stream {
  readonly seq: number;
  /** Null once `load()` has settled. */
  waiting: { readonly resolve: () => void; readonly reject: (error: EngineError) => void } | null;
  /** It failed, or the app stopped it: nothing more is heard of it. */
  over: boolean;
  paused: boolean;
  /** The page asked for a pause that the app hasn't confirmed: an older `playing` is still coming. */
  pausing: boolean;
  sec: number;
  durationSec: number | undefined;
  tracks: EngineTracks;
}

const NO_TRACKS: EngineTracks = { audio: [], text: [] };

function playable(kind: Track['kind'], list: readonly NativeTrack[]): readonly Track[] {
  return list.flatMap(({ playable: plays, ...track }) =>
    plays === false ? [] : [{ ...track, kind }],
  );
}

/** As the app lists them, without those that can't play. */
function tracksOf({ audio, text }: Heard<'player.tracks'>): EngineTracks | SoundLost {
  const tracks = { audio: playable('audio', audio), text: playable('text', text) };
  return audio.length > 0 && tracks.audio.length === 0 ? { ...tracks, soundLost: true } : tracks;
}

function errorOf({ kind, httpStatus, code, soundAlone }: Heard<'player.error'>): EngineError {
  return {
    kind,
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(code === undefined ? {} : { mediaErrorCode: code }),
    // The L7 `SoundAlone` (CORE-20): its words don't blame the file.
    ...(soundAlone === undefined ? {} : { soundAlone }),
  };
}

class Media3Engine implements PlayerEngine {
  private readonly deps: Media3EngineDeps;
  private readonly nextSeq: () => number;
  private readonly listeners = new EngineListeners();
  private stream: Stream | null = null;
  /** The loads that the app hasn't said `player.released` of. */
  private readonly open = new Set<number>();
  private readonly releases = new Set<() => void>();

  constructor(deps: Media3EngineDeps, nextSeq: () => number) {
    this.deps = deps;
    this.nextSeq = nextSeq;
    this.watch();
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
    this.settle({ kind: 'aborted' });
    const { signal, startAtSec, muted, paused } = options;
    if (signal.aborted) return Promise.reject(new EngineFailure({ kind: 'aborted' }));
    this.deps.loaded?.(undefined);
    return new Promise<void>((resolve, reject) => {
      const seq = this.nextSeq();
      const onAbort = (): void => this.letGo();
      // A stream before this one needs no word: the app closes it before it opens the next.
      this.stream = {
        seq,
        waiting: {
          resolve: () => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          },
          reject: (error) => {
            signal.removeEventListener('abort', onAbort);
            reject(new EngineFailure(error));
          },
        },
        over: false,
        // Until the app says so: an older one plays (AM-85), and the controller's pause is on its way.
        paused: paused === true,
        pausing: paused === true,
        sec: startAtSec ?? 0,
        durationSec: undefined,
        tracks: NO_TRACKS,
      };
      signal.addEventListener('abort', onAbort);
      const sent = this.deps.bridge.tell({
        type: 'player.load',
        seq,
        url: source.url,
        mode: source.mode,
        container: source.container,
        ...(startAtSec === undefined ? {} : { startAtSec }),
        ...(muted === undefined ? {} : { muted }),
        ...(paused === true ? { paused } : {}),
      });
      if (sent) this.open.add(seq);
      else this.fail(this.stream, { kind: 'network' });
    });
  }

  play(): Promise<void> {
    const { stream } = this;
    if (stream === null || stream.over) {
      return Promise.reject(new EngineFailure({ kind: 'aborted' }));
    }
    stream.pausing = false;
    this.deps.bridge.tell({ type: 'player.play', seq: stream.seq });
    return Promise.resolve();
  }

  pause(): void {
    const { stream } = this;
    if (stream === null) return;
    stream.pausing ||= !stream.paused;
    stream.paused = true;
    this.deps.bridge.tell({ type: 'player.pause', seq: stream.seq });
  }

  paused(): boolean {
    return this.stream?.paused ?? true;
  }

  setMuted(muted: boolean): void {
    if (this.stream !== null) {
      this.deps.bridge.tell({ type: 'player.mute', seq: this.stream.seq, muted });
    }
  }

  seek(sec: number): void {
    const { stream } = this;
    if (stream === null || !Number.isFinite(sec)) return;
    stream.sec = Math.max(0, sec);
    this.deps.bridge.tell({ type: 'player.seek', seq: stream.seq, sec: stream.sec });
  }

  position(): number {
    return this.stream?.sec ?? 0;
  }

  duration(): number | undefined {
    return this.stream?.durationSec;
  }

  tracks(): EngineTracks {
    return this.stream?.tracks ?? NO_TRACKS;
  }

  selectAudio(id: string): void {
    if (this.stream !== null) {
      this.deps.bridge.tell({ type: 'player.selectAudio', seq: this.stream.seq, track: id });
    }
  }

  selectText(id: string | null): void {
    if (this.stream !== null) {
      this.deps.bridge.tell({ type: 'player.selectText', seq: this.stream.seq, track: id });
    }
  }

  release(): Promise<void> {
    this.letGo();
    if (this.open.size === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = (): void => {
        stopTimer();
        this.releases.delete(done);
        resolve();
      };
      const stopTimer = this.deps.clock.after(RELEASE_WAIT_MS, () => {
        this.open.clear();
        done();
      });
      this.releases.add(done);
    });
  }

  on<E extends keyof EngineEvents>(
    event: E,
    listener: (payload: EngineEvents[E]) => void,
  ): Unsubscribe {
    return this.listeners.on(event, listener);
  }

  /** What the app says, once for the engine's life; heard only of the last load, until it is over. */
  private watch(): void {
    const { bridge } = this.deps;
    const hear = <Type extends About['type']>(
      type: Type,
      fn: (stream: Stream, message: Heard<Type>) => void,
    ): void => {
      bridge.on(type, (message) => {
        const about = message as Heard<Type>;
        const { stream } = this;
        if (stream !== null && stream.seq === about.seq && !stream.over) fn(stream, about);
      });
    };
    hear('player.firstFrame', () => this.settle(null));
    hear('player.playing', (stream) => {
      if (stream.pausing) return;
      stream.paused = false;
      this.listeners.emit('playing', undefined);
    });
    hear('player.paused', (stream) => {
      stream.pausing = false;
      stream.paused = true;
      this.listeners.emit('pause', undefined);
    });
    hear('player.stalled', () => this.listeners.emit('stall', undefined));
    hear('player.ended', (stream) => {
      stream.pausing = false;
      this.listeners.emit('ended', undefined);
    });
    hear('player.time', (stream, { sec, durationSec, buffered }) => {
      stream.sec = sec;
      stream.durationSec = durationSec;
      this.deps.loaded?.(buffered);
      this.listeners.emit('timeupdate', sec);
    });
    hear('player.tracks', (stream, message) => {
      const before = stream.tracks;
      stream.tracks = tracksOf(message);
      if ('soundLost' in stream.tracks && !('soundLost' in before)) {
        bridge.warn('no sound of this stream plays here', {
          seq: stream.seq,
          sounds: message.audio.length,
        });
      }
      this.listeners.emit('tracks', stream.tracks);
    });
    hear('player.error', (stream, message) => this.fail(stream, errorOf(message)));
    // With no error before it and no release asked: the app stopped it by itself (it was hidden).
    hear('player.released', (stream) => this.fail(stream, { kind: 'aborted' }));
    bridge.on('player.released', ({ seq }) => {
      this.open.delete(seq);
      if (this.open.size === 0) for (const done of [...this.releases]) done();
    });
  }

  /** Before the first frame `load()` rejects and the controller decides; after it, an event. */
  private fail(stream: Stream, error: EngineError): void {
    stream.over = true;
    if (stream.waiting === null) this.listeners.emit('error', error);
    else this.settle(error);
  }

  /** Ends the waiting `load()`, if any: resolved for null, else rejected with the error. */
  private settle(error: EngineError | null): void {
    const waiting = this.stream?.waiting;
    if (this.stream === null || waiting == null) return;
    this.stream.waiting = null;
    if (error === null) waiting.resolve();
    else waiting.reject(error);
  }

  private letGo(): void {
    this.settle({ kind: 'aborted' });
    const { stream } = this;
    this.stream = null;
    this.deps.loaded?.(undefined);
    if (stream !== null && this.open.has(stream.seq)) {
      this.deps.bridge.tell({ type: 'player.release', seq: stream.seq });
    }
  }
}

/** One per page: its loads count up from the app's last `hello`, whatever engine asks for them. */
export function createMedia3EngineFactory(deps: Media3EngineDeps): PlayerEngineFactory {
  let seq = 0;
  return {
    id: 'media3',
    presentation: 'underlay',
    isAvailable: () => true,
    create: () =>
      Promise.resolve(
        new Media3Engine(deps, () => {
          seq += 1;
          return seq;
        }),
      ),
  };
}
