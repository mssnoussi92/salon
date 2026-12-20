// The `hlsjs` engine (PLY-01d; ADR-0005 §2; 03 §3.4.5, §6.3, §7.3; 04 §4.1, §1.5 B7, B8): hls.js
// playing an HLS stream into the one `<video>` through Media Source Extensions, where the capability
// table routes live to it (desktop Chromium and Firefox, the Android families: OD-08; films stay
// html5). A lazy chunk: only `createHlsjsEngineFactory().create()` imports this module and hls.js,
// so neither is in the first download (US-43 AC2). hls.js's transmuxer worker is a file of this
// build served from our own origin (`workerPath`; CSP `worker-src 'self'`, no `blob:` worker).
//
// The engine contract (core/app/playback/DESIGN.md §5.3), proved against the mock provider in a real
// Chromium (hlsjs-engine.test.ts), as for the html5 engine:
// - `create()` touches nothing: `load()` makes an Hls instance and attaches it, under the lease.
// - `load()` resolves on the first frame; rejects with `aborted` when its signal aborts, `blocked`
//   when autoplay is refused. After `blocked` the stream stays attached and loading, so
//   `setMuted(true)` and `play()` start it with no new 302.
// - `release()` never rejects, is idempotent and resolves when no request can follow:
//   `hls.destroy()` aborts every loader and detaches the MediaSource (it removes `src` and reloads
//   the element), then the element's `emptied` confirms it (at most TEARDOWN_WAIT_MS).
// - Errors are hls.js's fatal ones, mapped by `hlsFailure` (hlsjs-errors.ts), with hls.js's
//   documented `recoverMediaError()` once per stream before a media error counts. A media recovery,
//   ours or hls.js's own, reloads the element, which pauses it: the engine plays again once hls.js
//   attached it again, unless something paused it meanwhile. hls.js's errors never reach the
//   element, so a fatal one also rejects a `play()` under way (the muted start after `blocked`),
//   as the element's own error does for html5; a release rejects it with `aborted`.
// - Tracks: hls.js's audio renditions and subtitle tracks (hlsjs-tracks.ts), switched on the same
//   token; `tracks` fires when hls.js updates or switches them. hls.js shows the subtitles on
//   `<track>` nodes the engine makes, whose `src` the CSP keeps (hlsjs-track-nodes.ts,
//   BUG-CSP-VTT-1).
// - One element (D8; AGENTS.md rule 4): the element's events reach this engine's listeners only
//   while it holds a stream, and a release with nothing held leaves another engine's source alone.
// It never logs, and runs hls.js with `debug: false`: hls.js's logs name the URL, and so the
// account (03 §6.6, AGENTS.md rule 12). The URL goes to hls.js only.
import {
  EngineFailure,
  type Clock,
  type EngineError,
  type EngineEvents,
  type EngineTracks,
  type PlaybackSource,
  type PlayerEngine,
  type Unsubscribe,
} from '@salon/core/ports';
import type Hls from 'hls.js';
import type { ErrorData, HlsConfig } from 'hls.js';
import workerPath from 'hls.js/dist/hls.worker.js?url';
import { EngineListeners, showsFrame, whenEmptied, type PendingLoad } from './engine-parts.ts';
import { hlsFailure } from './hlsjs-errors.ts';
import { giveTrackNodes } from './hlsjs-track-nodes.ts';
import { readHlsTracks, selectHlsAudio, selectHlsText } from './hlsjs-tracks.ts';
import { playFailure } from './media-errors.ts';

/** The hls.js class: the real one from the chunk, or a subclass in tests. */
export type HlsClass = typeof Hls;

/**
 * hls.js's settings, on top of its defaults (its load policies: a timeout or a 5xx is retried,
 * never a 4xx or an unreadable answer; the controller owns any other retry, PLY-01b).
 */
const HLS_CONFIG: Partial<HlsConfig> = {
  // Its logs hold the stream URL (AGENTS.md rule 12).
  debug: false,
  // The transmuxer off the main thread, from our origin (`workerPath`): never a blob: worker.
  enableWorker: true,
  // No LL-HLS blocking reloads: no query parameter is ever added to the provider's URLs.
  lowLatencyMode: false,
  // Played media is let go after 30 s, for the TVs' memory over hours of live (UNVERIFIED value).
  backBufferLength: 30,
  // No ID3, emsg or date-range metadata cues and no CEA-608/708 captions: Salon reads none of them
  // (the guide comes from the provider's API; the menus list hls.js's subtitle tracks only), and
  // hls.js would put each on a `<track>` of its own loading `data:,WEBVTT`, which the app's
  // `media-src` refuses (BUG-CSP-VTT-1, 03 §7.3). Subtitle tracks stay, on the engine's nodes.
  enableID3MetadataCues: false,
  enableEmsgMetadataCues: false,
  enableDateRangeMetadataCues: false,
  enableCEA708Captions: false,
};

/** One stream this engine attached, until it lets it go. */
interface Session {
  readonly hls: Hls;
  /** Each `play()` this engine asks of the element; an answer to an older one is stale. */
  plays: number;
  /** Frames are wanted: false after a pause (any) or a refused autoplay, until a play. */
  wantsPlay: boolean;
  /** hls.js let go of the element and hasn't attached it again yet (a media recovery). */
  reattaching: boolean;
  /** The one `recoverMediaError()` of this stream was used. */
  recovered: boolean;
  /** hls.js's fatal error, once it gave the stream up: a `play()` after it rejects with it. */
  failure: EngineError | null;
  /**
   * The `play()` calls under way: a fatal error rejects them, as an element's own error rejects its
   * pending plays (html5). hls.js's errors never reach the element, whose `play()` would wait on.
   */
  readonly waiting: Set<(error: EngineError) => void>;
}

class HlsjsEngine implements PlayerEngine {
  private readonly video: HTMLVideoElement;
  private readonly clock: Clock;
  private readonly Hls: HlsClass;
  private readonly listeners = new EngineListeners();
  private session: Session | null = null;
  private pending: PendingLoad | null = null;
  /** The last detach, until the element confirmed it (`emptied`); null when none is under way. */
  private teardown: Promise<void> | null = null;

  constructor(video: HTMLVideoElement, clock: Clock, hls: HlsClass) {
    this.video = video;
    this.clock = clock;
    this.Hls = hls;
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
    // The controller releases before every load (DESIGN.md §5.3); if it didn't, the old stream
    // still goes first, and the new one waits for its teardown, so two loads never overlap.
    if (this.session !== null) this.detach();
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        if (this.pending !== pending) return;
        this.settle({ kind: 'aborted' });
        if (this.session !== null) this.detach();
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
        this.attach(source.url, options);
      };
      if (this.teardown === null) attach();
      else void this.teardown.then(attach);
    });
  }

  play(): Promise<void> {
    const session = this.session;
    if (session === null) return Promise.reject(new EngineFailure({ kind: 'aborted' }));
    if (session.failure !== null) return Promise.reject(new EngineFailure(session.failure));
    session.wantsPlay = true;
    return new Promise<void>((resolve, reject) => {
      const fail = (error: EngineError): void => {
        session.waiting.delete(fail);
        reject(new EngineFailure(error));
      };
      session.waiting.add(fail);
      this.video.play().then(
        () => {
          session.waiting.delete(fail);
          resolve();
        },
        (error: unknown) => {
          fail(playFailure(error, session.failure));
        },
      );
    });
  }

  pause(): void {
    const session = this.session;
    if (session === null) return;
    session.wantsPlay = false;
    this.video.pause();
  }

  paused(): boolean {
    return this.session === null || this.video.paused;
  }

  setMuted(muted: boolean): void {
    if (this.session !== null) this.video.muted = muted;
  }

  seek(sec: number): void {
    if (this.session !== null && Number.isFinite(sec)) this.video.currentTime = Math.max(0, sec);
  }

  position(): number {
    return this.session === null ? 0 : this.video.currentTime;
  }

  duration(): number | undefined {
    const duration = this.video.duration;
    // NaN before the metadata; a live window's end, or Infinity, for live (the controller ignores it).
    return this.session !== null && Number.isFinite(duration) ? duration : undefined;
  }

  tracks(): EngineTracks {
    const session = this.session;
    return session === null ? { audio: [], text: [] } : readHlsTracks(session.hls);
  }

  selectAudio(id: string): void {
    if (this.session !== null) selectHlsAudio(this.session.hls, id);
  }

  selectText(id: string | null): void {
    if (this.session !== null) selectHlsText(this.session.hls, id);
  }

  release(): Promise<void> {
    this.settle({ kind: 'aborted' });
    if (this.session !== null) this.detach();
    return this.teardown ?? Promise.resolve();
  }

  on<E extends keyof EngineEvents>(
    event: E,
    listener: (payload: EngineEvents[E]) => void,
  ): Unsubscribe {
    return this.listeners.on(event, listener);
  }

  /** A new Hls instance on the element, loading `url`; it plays once hls.js attached it. */
  private attach(
    url: string,
    options: { readonly startAtSec?: number; readonly muted?: boolean },
  ): void {
    const start = options.startAtSec;
    let hls: Hls;
    try {
      hls = new this.Hls({
        ...HLS_CONFIG,
        workerPath,
        startPosition: start !== undefined && start > 0 ? start : -1,
      });
    } catch {
      // hls.js can't run here (a config it refuses): this route can't play the stream.
      this.settle({ kind: 'format' });
      return;
    }
    const session: Session = {
      hls,
      plays: 0,
      wantsPlay: true,
      reattaching: false,
      recovered: false,
      failure: null,
      waiting: new Set(),
    };
    this.session = session;
    this.listen(session);
    this.video.muted = options.muted === true;
    hls.attachMedia(this.video);
    hls.loadSource(url);
  }

  /** hls.js's events for `session`, heard only while it is this engine's stream. */
  private listen(session: Session): void {
    const { hls } = session;
    const { Events } = this.Hls;
    const mine = (): boolean => this.session === session;
    // Before hls.js makes its subtitle nodes (MEDIA_ATTACHED, after a media recovery): ours first.
    hls.on(Events.MEDIA_ATTACHING, () => {
      giveTrackNodes(this.video, hls.subtitleTracks);
    });
    hls.on(Events.MEDIA_DETACHING, () => {
      if (!mine()) return;
      // A media recovery: reloading the element refuses a `play()` under way with AbortError.
      session.reattaching = true;
      session.plays += 1;
    });
    hls.on(Events.MEDIA_ATTACHED, () => {
      if (!mine()) return;
      session.reattaching = false;
      if (session.wantsPlay) this.playFor(session);
    });
    hls.on(Events.ERROR, (_event, data: ErrorData) => {
      if (mine()) this.onError(session, data);
    });
    const onTracks = (): void => {
      if (mine()) this.emitTracks();
    };
    hls.on(Events.AUDIO_TRACKS_UPDATED, onTracks);
    hls.on(Events.AUDIO_TRACK_SWITCHED, onTracks);
    hls.on(Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
      // hls.js makes the group's nodes right after this event: ours first (hlsjs-track-nodes.ts).
      giveTrackNodes(this.video, data.subtitleTracks);
      onTracks();
    });
    hls.on(Events.SUBTITLE_TRACK_SWITCH, onTracks);
  }

  /** Asks the element to play for `session`; the answer counts only if it is still the latest. */
  private playFor(session: Session): void {
    session.plays += 1;
    const turn = session.plays;
    const latest = (): boolean => this.session === session && session.plays === turn;
    this.video.play().then(
      () => {
        if (!latest() || this.pending === null) return;
        this.pending.played = true;
        this.checkFirstFrame();
      },
      (error: unknown) => {
        if (!latest()) return;
        const failure = playFailure(error, null);
        if (failure.kind === 'blocked') session.wantsPlay = false;
        this.settle(failure);
      },
    );
  }

  private onError(session: Session, data: ErrorData): void {
    const outcome = hlsFailure(data, { online: navigator.onLine, recovered: session.recovered });
    if (outcome === null) return;
    if (outcome === 'recover') {
      session.recovered = true;
      const { hls } = session;
      const at = this.video.currentTime;
      // Detaches and attaches the element again: MEDIA_ATTACHED plays it if frames are wanted.
      hls.recoverMediaError();
      // hls.js stopped loading on the fatal error, before this listener ran: start it again where
      // the stream was (a live stream with no position yet goes back to its live edge).
      if (!hls.loadingEnabled) hls.startLoad(at > 0 ? at : -1);
      return;
    }
    // hls.js gave the stream up. Before the first frame `load()` rejects and the controller
    // decides; after it, an event. A `play()` under way (the muted start after `blocked`) rejects.
    session.failure = outcome;
    for (const fail of [...session.waiting]) fail(outcome);
    if (this.pending !== null) this.settle(outcome);
    else this.listeners.emit('error', outcome);
  }

  /** The element's events, once for the engine's life; heard only while it holds a stream. */
  private watch(): void {
    const video = this.video;
    const on = (type: string, fn: (session: Session) => void): void => {
      video.addEventListener(type, () => {
        if (this.session !== null) fn(this.session);
      });
    };
    on('play', (session) => {
      if (!session.reattaching) session.wantsPlay = true;
    });
    on('pause', (session) => {
      if (session.reattaching) return;
      session.wantsPlay = false;
      this.listeners.emit('pause', undefined);
    });
    on('playing', () => {
      this.checkFirstFrame();
      this.listeners.emit('playing', undefined);
    });
    on('seeked', () => {
      this.checkFirstFrame();
    });
    on('waiting', () => {
      this.listeners.emit('stall', undefined);
    });
    on('ended', () => {
      this.listeners.emit('ended', undefined);
    });
    on('timeupdate', () => {
      this.listeners.emit('timeupdate', video.currentTime);
    });
  }

  /** The first frame: `play()` resolved, frames move and no seek is under way. */
  private checkFirstFrame(): void {
    const pending = this.pending;
    if (pending === null || !pending.played || !showsFrame(this.video)) return;
    this.settle(null);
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
   * Stops the element and lets the stream go: no stream request can follow (US-47 AC4).
   * `hls.destroy()` aborts every loader and timer and detaches the MediaSource, which removes
   * `src` and reloads the element; `teardown` resolves at its `emptied`, or after
   * TEARDOWN_WAIT_MS at the latest. Never throws.
   */
  private detach(): void {
    const session = this.session;
    if (session === null) return;
    this.session = null;
    for (const fail of [...session.waiting]) fail({ kind: 'aborted' });
    const video = this.video;
    const hadResource = video.networkState !== HTMLMediaElement.NETWORK_EMPTY;
    video.pause();
    const done = hadResource ? whenEmptied(video, this.clock) : null;
    try {
      session.hls.destroy();
    } catch {
      // Nothing to report: the element is emptied below whatever hls.js managed.
    }
    if (video.hasAttribute('src')) {
      video.removeAttribute('src');
      video.load();
    }
    if (done === null) return;
    this.teardown = done;
    void done.then(() => {
      if (this.teardown === done) this.teardown = null;
    });
  }

  private emitTracks(): void {
    this.listeners.emit('tracks', this.tracks());
  }
}

/**
 * The hlsjs engine over `video`. `Hls` is the class from the hls.js chunk (a subclass in tests);
 * the worker path is this build's copy of hls.js's transmuxer worker.
 */
export function createHlsjsEngine(
  video: HTMLVideoElement,
  clock: Clock,
  hls: HlsClass,
): PlayerEngine {
  return new HlsjsEngine(video, clock, hls);
}
