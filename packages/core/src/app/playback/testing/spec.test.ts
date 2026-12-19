// The end-of-spec checks (./spec.ts) catch what they promise: two open streams, a stream left
// open, a timer left, a URL or secret in a log line or a store value.
import { describe, expect, it } from 'vitest';
import type { ItemSummary } from '../../../domain/index.ts';
import { flush } from './fake-clock.ts';
import { fakeSourceFor } from './fake-source.ts';
import { channelList, liveContext, vodContext } from './fixtures.ts';
import { createSpecs } from './spec.ts';

const LIVE = fakeSourceFor({ kind: 'live', id: '101' }, { liveFormat: 'm3u8' });
const signal = (): AbortSignal => new AbortController().signal;

describe('createSpecs().verify', () => {
  it('passes a clean spec and disposes its controller', async () => {
    const specs = createSpecs();
    const { h, pc } = specs.open({ load: 'frame' });
    await pc.play(liveContext(channelList(2), 0));
    await specs.verify();
    expect(h.lifecycle.listenerCount()).toBe(0);
    expect(h.meter.openCount).toBe(0);
    await specs.verify();
  });

  it('reports two streams open at once, and a stream left open after stop()', async () => {
    const specs = createSpecs();
    const { h } = specs.open();
    void h.hlsjs.engine.load(LIVE, { signal: signal() }).catch(() => undefined);
    void h.html5.engine.load(LIVE, { signal: signal() }).catch(() => undefined);
    await flush();
    await expect(specs.verify()).rejects.toThrow(
      'two streams were open at once (maxOpen 2); two streams were open at once after the spec; 2 stream(s) open after stop()',
    );
  });

  it('reports a timer left after dispose()', async () => {
    const specs = createSpecs();
    const { h } = specs.open();
    h.time.clock.after(1_000, () => undefined);
    await expect(specs.verify()).rejects.toThrow('1 timer(s) left after dispose()');
  });

  it('reports a secret in a log line, and in a store value', async () => {
    const specs = createSpecs();
    const { h } = specs.open();
    h.deps.log.info('http://provider.example:8080/live/USER/PASS/1.m3u8');
    await expect(specs.verify()).rejects.toThrow(
      'a log line holds provider.example; a log line holds USER; a log line holds PASS',
    );
    const leaky = createSpecs();
    const { pc } = leaky.open({ load: 'frame' });
    const item: ItemSummary = {
      kind: 'movie',
      id: '9',
      name: 'PASS',
      title: 'PASS',
      categoryIds: [],
    };
    await pc.play(vodContext(item));
    await expect(leaky.verify()).rejects.toThrow('a store value or observer payload holds PASS');
  });
});
