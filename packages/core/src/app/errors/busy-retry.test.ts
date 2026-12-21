// The busy start's retry as the screen tells it (US-51b; 03 §6.1, §6.3; DESIGN.md §6.5): the real
// controller on its fakes, with the real failure classifier watched. A start refused by a status the
// engine sees names its item while the controller waits its 3 s, once per classification; a start
// that failed with no status (html5) is retried without a word (BUG-PLY-13); a refusal after
// recovery's tries, and every other condition, name nothing. Every spec ends with
// ./testing/spec.ts's checks.
import { afterEach, describe, expect, it } from 'vitest';
import { appError } from '../../domain/index.ts';
import { writable, type PlayContext, type PlaybackState } from '../../ports/index.ts';
import { createFailureClassifier } from '../playback/classify.ts';
import { flush } from '../playback/testing/fake-clock.ts';
import { channelList, film, liveContext, vodContext } from '../playback/testing/fixtures.ts';
import { createSpecs, type Spec } from '../playback/testing/spec.ts';
import { watchBusyRetry, type BusyRefusal } from './busy-retry.ts';

const specs = createSpecs();
afterEach(specs.verify);

const FILM = vodContext(film());
const CHANNEL = liveContext(channelList(2), 0);
const ONLINE = writable(true);

const nameOf = (state: PlaybackState): string =>
  state.s === 'releasing' ? `releasing(${state.reason})` : state.s;

/** A controller whose classifier is watched; the account check answers Active. */
function open(): { spec: Spec; seen: (BusyRefusal | null)[]; states: string[] } {
  const busy = watchBusyRetry();
  const spec = specs.open({
    deps: {
      classify: busy.watch(
        createFailureClassifier({
          online: ONLINE,
          check: () => Promise.resolve({ state: 'active' }),
        }),
      ),
    },
  });
  const seen: (BusyRefusal | null)[] = [];
  const states: string[] = [];
  // What the state was when each refusal was told: the player shows the wait only then.
  busy.refused.subscribe((refusal) => {
    seen.push(refusal);
    states.push(nameOf(spec.pc.state.get()));
  });
  return { spec, seen, states };
}

const engineOf = (spec: Spec, ctx: PlayContext) =>
  ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;

describe('watchBusyRetry (US-51b; 03 §6.1 ACCOUNT_BUSY)', () => {
  it('names the refused channel while the controller waits its 3 s, then the retry plays', async () => {
    const { spec, seen, states } = open();
    const engine = engineOf(spec, CHANNEL);
    const done = spec.pc.play(CHANNEL);
    await flush();
    engine.failLoad({ kind: 'http', httpStatus: 403 });
    await flush();
    expect(seen).toEqual([{ itemKey: CHANNEL.itemKey }]);
    expect(states).toEqual(['releasing(error)']);
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
    await spec.h.time.run(3_000);
    expect(spec.pc.state.get().s).toBe('starting');
    engine.firstFrame();
    await done;
    expect(spec.pc.state.get().s).toBe('playing');
    expect(seen).toHaveLength(1);
  });

  it('a film html5 can’t play, the account Active: tried again after 3 s and named nowhere, then “isn’t playing”, never “in use” (BUG-PLY-13)', async () => {
    const { spec, seen } = open();
    const engine = engineOf(spec, FILM);
    const done = spec.pc.play(FILM);
    await flush();
    // html5 can't see a status: a broken film and the provider's 403 are the same MediaError.
    engine.failLoad({ kind: 'network', mediaErrorCode: 4 });
    await flush();
    expect(spec.pc.state.get()).toEqual({ s: 'releasing', reason: 'error' });
    await spec.h.time.run(3_000);
    expect(spec.pc.state.get().s).toBe('starting');
    engine.failLoad({ kind: 'network', mediaErrorCode: 4 });
    await done;
    expect(seen).toEqual([]);
    const state = spec.pc.state.get();
    expect(state.s === 'failed' ? state.error : null).toEqual(appError('STREAM_FAILED', 'play'));
  });

  it('names it again when the retry is refused too, just before `failed`', async () => {
    const { spec, seen, states } = open();
    const engine = engineOf(spec, CHANNEL);
    const done = spec.pc.play(CHANNEL);
    await flush();
    // hls.js sees the mock's 403 (`secondStream: 'refuse-403'`): not a 404, not a 5xx.
    engine.failLoad({ kind: 'http', httpStatus: 403 });
    await flush();
    await spec.h.time.run(3_000);
    engine.failLoad({ kind: 'http', httpStatus: 403 });
    await done;
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
    expect(states).toEqual(['releasing(error)', 'releasing(error)']);
    const state = spec.pc.state.get();
    expect(state.s === 'failed' ? state.error : null).toEqual(
      appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 }),
    );
  });

  it('names nothing for the other conditions: removed, provider down, a format', async () => {
    for (const failure of [
      { kind: 'http', httpStatus: 404 },
      { kind: 'http', httpStatus: 503 },
      { kind: 'format' },
    ] as const) {
      const { spec, seen } = open();
      const engine = engineOf(spec, CHANNEL);
      const done = spec.pc.play(CHANNEL);
      await flush();
      engine.failLoad(failure);
      await done;
      expect(spec.pc.state.get().s, failure.kind).toBe('failed');
      expect(seen, JSON.stringify(failure)).toEqual([]);
    }
  });

  it('names nothing after recovery’s three tries: the controller retries no more', async () => {
    const { spec, seen } = open();
    const engine = engineOf(spec, CHANNEL);
    const done = spec.pc.play(CHANNEL);
    await flush();
    engine.firstFrame();
    await done;
    engine.emit('error', { kind: 'network' });
    // After the tries only a refusal's status reads as busy (US-24 AC2; DESIGN.md §6.5).
    for (const wait of [1_000, 2_000, 4_000]) {
      await spec.h.time.run(wait);
      engine.failLoad({ kind: 'http', httpStatus: 403 });
      await flush();
    }
    const state = spec.pc.state.get();
    expect(state.s === 'failed' ? state.error.code : null).toBe('ACCOUNT_BUSY');
    expect(seen).toEqual([]);
  });
});
