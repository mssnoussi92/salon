// The `hlsjs` engine factory (PLY-01d; ADR-0005 §2; 04 §4.1, §1.5 B7): the only part of the hls.js
// engine in the first download. `create()` loads the engine and hls.js as lazy chunks, the first
// time the controller picks a route through hls.js (US-43 AC2: engines never in the first download).
// A failed chunk load rejects `create()`; the controller's engine slot forgets it, so the next play
// tries again (DESIGN.md §6.2).
import type { Clock, PlayerEngine, PlayerEngineFactory } from '@salon/core/ports';
import { videoOf } from './video-host.ts';

export interface HlsjsEngineDeps {
  /** For the teardown's safety limit only. */
  readonly clock: Clock;
}

/** A baseline H.264 and AAC type: what hls.js asks of Media Source Extensions (its `isSupported`). */
const BASELINE_TYPE = 'video/mp4; codecs="avc1.42E01E,mp4a.40.2"';
/** Where a browser may offer Media Source Extensions, in hls.js's order of preference. */
const MEDIA_SOURCE_NAMES = ['ManagedMediaSource', 'MediaSource', 'WebKitMediaSource'] as const;

/**
 * Does one of `scope`'s (the window's) Media Source Extensions take this MIME type? Undefined when
 * the browser has none. Asked without loading hls.js.
 */
export function supportsMediaType(scope: object, type: string): boolean | undefined {
  let answer: boolean | undefined;
  for (const name of MEDIA_SOURCE_NAMES) {
    const source: unknown = Reflect.get(scope, name);
    if (typeof source !== 'function') continue;
    const isTypeSupported: unknown = Reflect.get(source, 'isTypeSupported');
    if (typeof isTypeSupported !== 'function') continue;
    try {
      if (Reflect.apply(isTypeSupported, source, [type]) === true) return true;
      answer = false;
    } catch {
      // This one can't say; another may.
    }
  }
  return answer;
}

/**
 * Can hls.js play here: does the window offer Media Source Extensions that take baseline H.264 and
 * AAC? The iPhone has no MediaSource before iOS 17.1, which is why its table plays live natively
 * (03 §3.7).
 */
export function hasMediaSource(scope: object): boolean {
  return supportsMediaType(scope, BASELINE_TYPE) === true;
}

/**
 * The `hlsjs` engine factory: embedded in the page, available where Media Source Extensions are.
 * `create()` checks the host (a host from `createVideoHost`), then loads the engine and hls.js;
 * it touches nothing else.
 */
export function createHlsjsEngineFactory(deps: HlsjsEngineDeps): PlayerEngineFactory {
  return {
    id: 'hlsjs',
    presentation: 'embedded',
    isAvailable: () => hasMediaSource(window),
    create: (host) =>
      new Promise<HTMLVideoElement>((resolve) => {
        resolve(videoOf(host));
      }).then(async (video): Promise<PlayerEngine> => {
        // Two dynamic entries, so the build keeps hls.js in a chunk of its own (04 §1.5 B6).
        const [engine, hls] = await Promise.all([import('./hlsjs-engine.ts'), import('hls.js')]);
        return engine.createHlsjsEngine(video, deps.clock, hls.default);
      }),
  };
}
