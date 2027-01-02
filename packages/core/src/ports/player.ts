// Player engines (03 §3.4.5; ADR-0005 §2). Contract file (CORE-01): a change needs an ADR.
// Implemented in platform-web (`html5`, `hlsjs`; PLT) and, in the Android app, over the `SalonNative`
// bridge (`media3`; ADR-0021, AND-04). Engines are lazy chunks.
import type { DeviceInfo } from './device.ts';
import type { PlaybackSource } from './source.ts';
import type { Unsubscribe } from './store.ts';

/**
 * `mpegts` (optional) is Later; `media3` is the Android app's (ADR-0021 §4). hls.js per profile is data (PLT-03):
 * OD-08 default as in 03 §3.7, hls.js for live where the profile has no native HLS (desktop, the
 * CHiQ WebView), native `<video>` on the LG and the iPhone; revisit after the owner's device test
 * (G0-4, GT-3).
 */
export const ENGINE_IDS = ['html5', 'hlsjs', 'mpegts', 'media3'] as const;
export type EngineId = (typeof ENGINE_IDS)[number];

declare const videoHost: unique symbol;
/**
 * The place an engine renders into: on the web, the one reused `<video>` element (D8; no second
 * `<video>`, AGENTS.md rule 4). For an `underlay` engine it stands for a rectangle of the page, where
 * the page paints nothing and Android's picture shows through (`player.layout`, ports/native.ts).
 * Opaque to the core, which has no DOM; the platform makes it.
 */
export interface VideoHost {
  readonly [videoHost]: true;
}

export interface Track {
  readonly id: string;
  readonly kind: 'audio' | 'text';
  /** As the engine reports it (`fr`, `fre`, `Français`, ...); normalised by the controller (ADR-0019 §6). */
  readonly lang?: string;
  readonly label?: string;
  readonly isDefault?: boolean;
}

export interface EngineTracks {
  readonly audio: readonly Track[];
  readonly text: readonly Track[];
}

export interface EngineError {
  /**
   * `blocked`: the platform refused to start playback without a fresh user gesture (autoplay,
   * `NotAllowedError` from `play()`); the controller then starts muted (US-20b).
   */
  readonly kind:
    'format' | 'decode' | 'network' | 'http' | 'cors' | 'aborted' | 'timeout' | 'blocked';
  /** hls.js only; `<video>` never shows it (03 §6.3). */
  readonly httpStatus?: number;
  readonly mediaErrorCode?: number;
}

/** What `load()` rejects with: an Error (lint `prefer-promise-reject-errors`) carrying an EngineError. */
export class EngineFailure extends Error {
  readonly error: EngineError;

  constructor(error: EngineError) {
    super(`engine ${error.kind} error`);
    this.name = 'EngineFailure';
    this.error = error;
  }
}

/** Typed engine events (03 §3.4.5 lists the names; the payloads are fixed here). */
export interface EngineEvents {
  /**
   * Paused, by the controller or by the platform (desktop media controls and keys, the iPhone's
   * Control Center and lock screen, a headset unplugged). The controller mirrors it into `paused`.
   */
  readonly pause: undefined;
  /** Frames are moving: after a load, a stall or a pause. Ends a stall timer (US-24, US-46). */
  readonly playing: undefined;
  readonly stall: undefined;
  readonly error: EngineError;
  readonly ended: undefined;
  /** Also fired when live HLS adds tracks late (ADR-0019 §6). */
  readonly tracks: EngineTracks;
  /** Current position in seconds. */
  readonly timeupdate: number;
}

export interface PlayerEngine {
  /**
   * Starts playback and resolves on the first rendered frame. Rejects with an EngineFailure
   * (`blocked` when the platform wants a user gesture; the controller retries with `muted`).
   */
  load(
    source: PlaybackSource,
    options: {
      readonly startAtSec?: number;
      /** Start without sound (a profile with `startsMuted`, or after `blocked`; US-20b). */
      readonly muted?: boolean;
      /**
       * Open without playing (AM-85): it resolves on the picture as ever, silent from the first moment,
       * and plays at `play()`. An engine that can't, as the web's, starts playing: the controller asks
       * `paused()` at the first picture, and pauses it.
       */
      readonly paused?: boolean;
      readonly signal: AbortSignal;
    },
  ): Promise<void>;
  /** Resumes after `pause()`. */
  play(): Promise<void>;
  pause(): void;
  /** True while paused, whoever paused it. */
  paused(): boolean;
  setMuted(muted: boolean): void;
  seek(sec: number): void;
  position(): number;
  duration(): number | undefined;
  tracks(): EngineTracks;
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  /**
   * Stop, abort every load, detach the source. Resolves when no further stream request can
   * happen (US-47 AC4): the connection lease waits for it.
   */
  release(): Promise<void>;
  on<E extends keyof EngineEvents>(
    event: E,
    listener: (payload: EngineEvents[E]) => void,
  ): Unsubscribe;
}

export interface PlayerEngineFactory {
  readonly id: EngineId;
  /**
   * `embedded`: in the page (`<video>`). `underlay`: under a transparent page, by the app's own player
   * (ADR-0021 §4); there is no `<video>`, and the page's controls stay over the picture.
   * `native-fullscreen`: a player in its own Activity, without the page's controls: the way out for a
   * device where the page over the picture costs frames (ADR-0021 §1.5).
   */
  readonly presentation: 'embedded' | 'underlay' | 'native-fullscreen';
  isAvailable(device: DeviceInfo): boolean;
  /** Lazy: a dynamic import of hls.js and friends. */
  create(host: VideoHost): Promise<PlayerEngine>;
}
