// The controller's parts on their own, where a path is hard to reach through the controller: the
// engine slot (DESIGN.md §6.2), the tracks model's guards (§10),
// "Still watching?" without a dialog (§9), and how the controller survives a port that throws.
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerEngine } from '../../ports/index.ts';
import { createEngineSlot } from './engines.ts';
import { createIdleWatch } from './idle.ts';
import { createFakeClock, flush } from './testing/fake-clock.ts';
import { FakeEngineFactory, StreamMeter, fakeVideoHost } from './testing/fake-engine.ts';
import { createFakeLogger, createFakeRoutes } from './testing/fake-platform.ts';
import {
  DEVICE,
  HLSJS,
  HTML5,
  channelList,
  film,
  liveContext,
  vodContext,
} from './testing/fixtures.ts';
import { createSpecs } from './testing/spec.ts';
import { createTracksModel } from './tracks.ts';
import type { SoundLost } from './types.ts';

const specs = createSpecs();
afterEach(specs.verify);

describe('engine slot (DESIGN.md §6.2)', () => {
  it('creates an engine once and keeps it; forgets a rejected creation; knows only available factories', async () => {
    const meter = new StreamMeter(() => 0);
    const html5 = new FakeEngineFactory({ id: 'html5', meter });
    const host = fakeVideoHost();
    const slot = createEngineSlot([html5], DEVICE, host);
    expect(slot.available('html5')).toBe(true);
    expect(slot.available('hlsjs')).toBe(false);
    html5.available = false;
    expect(slot.available('html5')).toBe(false);
    await expect(slot.get('hlsjs')).rejects.toThrow('no hlsjs engine');
    html5.createFails = true;
    await expect(slot.get('html5')).rejects.toThrow();
    html5.createFails = false;
    const first = slot.get('html5');
    expect(slot.get('html5')).toBe(first);
    expect(await first).toBe(html5.engine);
    expect(html5.created).toBe(2);
    expect(html5.hosts).toEqual([host, host]);
  });
});

describe('the parts’ guards', () => {
  it('the tracks model ignores updates and picks while nothing plays', () => {
    const tracks = createTracksModel({ log: createFakeLogger().log });
    tracks.update({ audio: [{ id: 'a', kind: 'audio' }], text: [] });
    tracks.select('audio', 'a');
    expect(tracks.store.get().audio).toEqual([]);
    const engine = {
      selectAudio: () => undefined,
      selectText: () => undefined,
    } as unknown as PlayerEngine;
    tracks.begin(engine, liveContext(channelList(1), 0));
    tracks.update({ audio: [{ id: 'a', kind: 'audio' }], text: [] });
    tracks.select('audio', null);
    expect(tracks.store.get()).toMatchObject({ audioId: 'a', audioBy: 'engine' });
  });

  it('a sound that can’t play here stays said through a pick, until the lists say otherwise (AND-05b)', () => {
    const tracks = createTracksModel({ log: createFakeLogger().log });
    const engine = { selectText: () => undefined } as unknown as PlayerEngine;
    const text = [{ id: 't', kind: 'text' as const }];
    tracks.begin(engine, liveContext(channelList(1), 0));
    tracks.update({ audio: [], text });
    expect(tracks.store.get()).not.toHaveProperty('soundLost');
    const lost: SoundLost = { audio: [], text, soundLost: true };
    tracks.update(lost);
    tracks.select('text', 't');
    expect(tracks.store.get()).toMatchObject({ soundLost: true, textId: 't' });
    tracks.update({ audio: [{ id: 'a', kind: 'audio' }], text });
    expect(tracks.store.get()).not.toHaveProperty('soundLost');
    tracks.update(lost);
    tracks.begin(engine, liveContext(channelList(1), 0));
    expect(tracks.store.get()).not.toHaveProperty('soundLost');
  });

  it('confirming with no dialog open only notes the input', () => {
    const time = createFakeClock();
    let timeouts = 0;
    const idle = createIdleWatch({
      clock: time.clock,
      liveIdleMs: 100,
      stillWatchingMs: 10,
      onTimeout: () => (timeouts += 1),
    });
    idle.setLive(true);
    idle.confirm();
    expect(time.pending()).toBe(1);
    time.advance(100);
    expect(idle.stillWatching.get()).toEqual({ deadline: 110 });
    idle.setLive(true);
    time.advance(10);
    expect(timeouts).toBe(1);
    idle.dispose();
    expect(time.pending()).toBe(0);
  });

  it('a selector that cannot remember a failure is logged, and the fallback goes on', async () => {
    const forgetful = { ...createFakeRoutes([HLSJS, HTML5]).selector };
    forgetful.rememberFailure = () => Promise.reject(new Error('db'));
    const spec = specs.open({ deps: { routes: forgetful } });
    void spec.pc.play(liveContext(channelList(1), 0));
    await flush();
    spec.h.hlsjs.engine.failLoad({ kind: 'format' });
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'starting', route: HTML5 });
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: could not remember a format failure',
      fields: { engine: 'hlsjs' },
    });
  });

  it('a selector that cannot forget a failure is logged, and the film plays on (US-43)', async () => {
    const forgets = { ...createFakeRoutes([HLSJS], [HTML5]).selector };
    const asked: string[] = [];
    const selector = Object.assign(forgets, {
      forgetFailure: (source: { readonly container: string }, engine: string) => {
        asked.push(`${source.container} ${engine}`);
        return Promise.reject(new Error('db'));
      },
    });
    const spec = specs.open({ load: 'frame', deps: { routes: selector } });
    await spec.pc.play(vodContext(film('201', 'mkv')));
    await flush();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', route: HTML5 });
    expect(asked).toEqual(['mkv html5']);
    expect(spec.h.logger.entries).toContainEqual({
      level: 'warn',
      message: 'playback: could not forget a format failure',
      fields: { engine: 'html5' },
    });
  });

  it('without strict, a port that throws ends the attempt with an error log, and play() still settles', async () => {
    const broken = { ...createFakeRoutes([HLSJS]).selector };
    broken.routes = () => {
      throw new Error('selector bug');
    };
    const spec = specs.open({ deps: { strict: false, routes: broken } });
    await expect(spec.pc.play(liveContext(channelList(1), 0))).resolves.toBeUndefined();
    expect(spec.h.logger.entries).toContainEqual({
      level: 'error',
      message: 'playback: attempt failed unexpectedly',
      fields: { kind: 'live', id: '101' },
    });
  });
});
