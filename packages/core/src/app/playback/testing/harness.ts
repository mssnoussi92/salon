// Everything a controller spec needs, assembled (DESIGN.md §12). A spec builds it through
// ./spec.ts (`createSpecs().open()`), or as
//   const h = createPlaybackHarness();
//   const pc = createPlaybackController(h.deps);
// then drives the fakes and asserts on `pc`'s stores, `h.meter` and `h.logger`. Test code only.
// An engine set to `releaseMode = 'hold'` waits for `finishRelease()` on every `release()`, even
// with no stream open: a spec that hangs on `await pc.stop(...)` has a held release to finish.
import type { AccountId } from '../../../domain/index.ts';
import type { ExternalKind, PlaybackRoute } from '../../../ports/index.ts';
import type { PlaybackControllerDeps, PlaybackTimings } from '../types.ts';
import { createFakeClock, type FakeClock } from './fake-clock.ts';
import { FakeEngineFactory, StreamMeter, fakeVideoHost } from './fake-engine.ts';
import {
  createFakeExternal,
  createFakeInput,
  createFakeLifecycle,
  createFakeLogger,
  createFakeRoutes,
  type FakeExternal,
  type FakeInput,
  type FakeLifecycle,
  type FakeLogger,
  type FakeRoutes,
} from './fake-platform.ts';
import { FakeSourceProvider, resolverFor } from './fake-source.ts';
import { DEVICE, HLSJS, HTML5, externalRoute, profile } from './fixtures.ts';

export interface HarnessOptions {
  /** Routes for live sources. Default: hls.js, then copy-link (the desktop row, 03 §3.7). */
  readonly live?: readonly PlaybackRoute[];
  /** Routes for VOD sources. Default: html5. */
  readonly vod?: readonly PlaybackRoute[];
  /** What `ExternalPlayerPort.options` answers. Default: copy-link. */
  readonly externalKinds?: readonly ExternalKind[];
  readonly startsMuted?: boolean;
  /** `frame`: every load resolves on its own; `hold` (default): the spec calls firstFrame(). */
  readonly load?: 'frame' | 'hold';
  readonly timings?: Partial<PlaybackTimings>;
}

export interface PlaybackHarness {
  readonly deps: PlaybackControllerDeps;
  readonly time: FakeClock;
  readonly meter: StreamMeter;
  readonly html5: FakeEngineFactory;
  readonly hlsjs: FakeEngineFactory;
  readonly provider: FakeSourceProvider;
  /** The accounts `resolvePlayback` was called for, in order. */
  readonly accounts: AccountId[];
  readonly routes: FakeRoutes;
  readonly external: FakeExternal;
  readonly lifecycle: FakeLifecycle;
  readonly input: FakeInput;
  readonly logger: FakeLogger;
}

export function createPlaybackHarness(options: HarnessOptions = {}): PlaybackHarness {
  const time = createFakeClock();
  const meter = new StreamMeter(time.time);
  const load = options.load ?? 'hold';
  const html5 = new FakeEngineFactory({ id: 'html5', meter, load, duration: 5_400 });
  const hlsjs = new FakeEngineFactory({ id: 'hlsjs', meter, load });
  const provider = new FakeSourceProvider();
  const accounts: AccountId[] = [];
  const routes = createFakeRoutes(
    options.live ?? [HLSJS, externalRoute('copy-link')],
    options.vod ?? [HTML5],
  );
  const external = createFakeExternal(options.externalKinds ?? ['copy-link']);
  const lifecycle = createFakeLifecycle();
  const input = createFakeInput(time.time);
  const logger = createFakeLogger();
  const deps: PlaybackControllerDeps = {
    clock: time.clock,
    log: logger.log,
    resolver: resolverFor(provider, accounts),
    routes: routes.selector,
    profile: profile(options.startsMuted),
    device: DEVICE,
    engines: [html5, hlsjs],
    host: fakeVideoHost(),
    external: external.port,
    lifecycle: lifecycle.lifecycle,
    input: input.input,
    strict: true,
    ...(options.timings === undefined ? {} : { timings: options.timings }),
  };
  return {
    deps,
    time,
    meter,
    html5,
    hlsjs,
    provider,
    accounts,
    routes,
    external,
    lifecycle,
    input,
    logger,
  };
}
