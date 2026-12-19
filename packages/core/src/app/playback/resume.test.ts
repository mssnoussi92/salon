// Resume saving (PLY-01b; DESIGN.md §7.2; PRD US-40 AC1, AC5, US-47 AC1; 03 §4.6): the positions
// the controller hands to `observer.position` (every 10 s of play, on pause, as recovery starts, on
// every release), and `createResumeSaver`, which turns them into the LibraryService's records. On the
// harness's fakes and the fake clock; shared end-of-spec checks: ./testing/spec.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { itemKeyOf, libraryKeyOf, sourceKeyOf, type ProgressInput } from '../../domain/index.ts';
import type { PlayContext } from '../../ports/index.ts';
import type { RecordOptions } from '../library/service-types.ts';
import { createResumeSaver, progressInputOf } from './resume.ts';
import { flush } from './testing/fake-clock.ts';
import type { FakePlayerEngine } from './testing/fake-engine.ts';
import { channelList, episode, film, liveContext, vodContext } from './testing/fixtures.ts';
import { createSpecs, type Spec } from './testing/spec.ts';

const specs = createSpecs();
afterEach(specs.verify);

const CHANNEL = liveContext(channelList(2), 0);
const FILM = vodContext(film(), 600);

async function watching(ctx: PlayContext): Promise<{ spec: Spec; engine: FakePlayerEngine }> {
  const spec = specs.open();
  const engine = ctx.item.kind === 'live' ? spec.h.hlsjs.engine : spec.h.html5.engine;
  const done = spec.pc.play(ctx);
  await flush();
  engine.firstFrame();
  await done;
  return { spec, engine };
}

/** `ms` of play: a `timeupdate` every second, the position moving with it. */
function play(spec: Spec, engine: FakePlayerEngine, ms: number): void {
  for (let t = 0; t < ms; t += 1_000) {
    spec.h.time.advance(1_000);
    engine.emit('timeupdate', engine.position() + 1);
  }
}

const moments = (spec: Spec): string[] =>
  spec.observed.positions.map((p) => `${p.moment} ${String(p.at.current)}`);

describe('the positions the controller hands over (US-40 AC1)', () => {
  it('every 10 s of play, from the moving position; nothing while it stalls', async () => {
    const { spec, engine } = await watching(FILM);
    play(spec, engine, 35_000);
    expect(moments(spec)).toEqual(['tick 610', 'tick 620', 'tick 630']);
    expect(spec.observed.positions[0]).toEqual({
      ctx: FILM,
      at: { current: 610, duration: 5_400 },
      moment: 'tick',
    });
    // A stall: no timeupdate, nothing new to keep (recovery after 10 s keeps it).
    engine.emit('stall', undefined);
    spec.h.time.advance(9_000);
    expect(moments(spec)).toHaveLength(3);
  });

  it('on pause, on Back, when the page is hidden, on a zap to another item and at the end', async () => {
    const paused = await watching(FILM);
    play(paused.spec, paused.engine, 3_000);
    paused.spec.pc.togglePause();
    await paused.spec.pc.stop('back');
    expect(moments(paused.spec)).toEqual(['pause 603', 'back 603']);

    const hidden = await watching(FILM);
    hidden.spec.h.lifecycle.fire('hidden');
    await flush();
    expect(moments(hidden.spec)).toEqual(['hidden 600']);

    const zapped = await watching(FILM);
    const next = zapped.spec.pc.play(vodContext(episode()));
    await flush();
    zapped.spec.h.html5.engine.firstFrame();
    await next;
    expect(moments(zapped.spec)).toEqual(['zap 600']);

    const ended = await watching(FILM);
    ended.engine.emit('timeupdate', 5_400);
    ended.engine.emit('ended', undefined);
    await flush();
    expect(moments(ended.spec)).toEqual(['ended 5400']);
  });

  it('on an error, as recovery starts; a try that never played adds only the known position', async () => {
    const { spec, engine } = await watching(FILM);
    play(spec, engine, 2_000);
    engine.emit('error', { kind: 'network' });
    await spec.h.time.run(1_000);
    // Back during the try's load: the position known before recovery, never the new engine's.
    await spec.pc.stop('back');
    expect(moments(spec)).toEqual(['recovering 602', 'back 602']);
  });

  it('an end between two tries, with nothing held, keeps the known position; the last try’s failure too', async () => {
    const hidden = await watching(FILM);
    play(hidden.spec, hidden.engine, 4_000);
    hidden.engine.emit('error', { kind: 'network' });
    await flush();
    hidden.spec.h.lifecycle.fire('hidden');
    await flush();
    expect(moments(hidden.spec)).toEqual(['recovering 604', 'hidden 604']);

    const failed = await watching(FILM);
    failed.engine.emit('error', { kind: 'network' });
    for (const wait of [1_000, 2_000, 4_000]) {
      await failed.spec.h.time.run(wait);
      failed.engine.failLoad({ kind: 'network' });
      await flush();
    }
    expect(failed.spec.pc.state.get().s).toBe('failed');
    expect(moments(failed.spec)).toEqual(['recovering 600', 'error 600']);
  });

  it('never for live (US-40 AC5), never before the first frame (a resume point stays as it was)', async () => {
    const live = await watching(CHANNEL);
    play(live.spec, live.engine, 30_000);
    live.engine.emit('pause', undefined);
    await live.spec.pc.stop('back');
    expect(live.spec.observed.positions).toEqual([]);

    const starting = specs.open();
    void starting.pc.play(FILM);
    await flush();
    await starting.pc.stop('back');
    expect(starting.observed.positions).toEqual([]);
  });

  it('a hook that throws is logged and changes nothing', async () => {
    const spec = specs.open({
      deps: {
        observer: {
          position: () => {
            throw new Error('broken');
          },
        },
      },
    });
    const done = spec.pc.play(FILM);
    await flush();
    spec.h.html5.engine.firstFrame();
    await done;
    spec.pc.togglePause();
    expect(spec.pc.state.get()).toMatchObject({ s: 'playing', paused: true });
    expect(spec.h.logger.entries).toContainEqual({
      level: 'error',
      message: 'playback: observer failed',
      fields: { hook: 'position' },
    });
  });
});

describe('createResumeSaver (03 §4.6)', () => {
  const LIBRARY = libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  );

  function library() {
    const calls: { input: ProgressInput; o: RecordOptions | undefined }[] = [];
    let flushes = 0;
    return {
      calls,
      flushes: () => flushes,
      service: {
        recordProgress(input: ProgressInput, o?: RecordOptions) {
          calls.push({ input, o });
        },
        flush() {
          flushes += 1;
          return Promise.resolve();
        },
      },
    };
  }

  it('records a film’s position with its snapshot; flushes at every moment but the tick', () => {
    const lib = library();
    const saver = createResumeSaver({ library: () => lib.service });
    saver.position?.(FILM, { current: 610, duration: 5_400 }, 'tick');
    expect(lib.calls).toEqual([
      {
        input: {
          itemKey: FILM.itemKey,
          libraryKey: LIBRARY,
          kind: 'movie',
          positionSec: 610,
          durationSec: 5_400,
          snapshot: { title: 'Film', container: 'mp4', categoryIds: ['2'], durationSec: 5_400 },
        },
        o: {},
      },
    ]);
    expect(lib.flushes()).toBe(0);
    for (const moment of ['pause', 'recovering', 'back', 'hidden', 'error', 'zap'] as const) {
      saver.position?.(FILM, { current: 611 }, moment);
    }
    expect(lib.flushes()).toBe(6);
    saver.position?.(FILM, { current: 5_400, duration: 5_400 }, 'ended');
    expect(lib.calls[lib.calls.length - 1]?.o).toEqual({ ended: true });
  });

  it('an episode keeps its series and category tags; live, a series and a bad position keep nothing', () => {
    const ctx: PlayContext = {
      ...vodContext(episode()),
      seriesId: '77',
      langHint: ['sub'],
    };
    expect(progressInputOf(ctx, { current: 42 })).toEqual({
      itemKey: ctx.itemKey,
      libraryKey: LIBRARY,
      kind: 'episode',
      positionSec: 42,
      seriesId: '77',
      snapshot: {
        title: 'Episode',
        container: 'mkv',
        categoryIds: [],
        seriesId: '77',
        langTags: ['sub'],
      },
    });
    expect(progressInputOf(CHANNEL, { current: 42 })).toBeNull();
    const series: PlayContext = {
      ...FILM,
      item: { ...film(), kind: 'series' },
      itemKey: itemKeyOf(LIBRARY, 'series', '9'),
    };
    expect(progressInputOf(series, { current: 42 })).toBeNull();
    expect(progressInputOf(FILM, { current: Number.NaN })).toBeNull();
    expect(progressInputOf(FILM, { current: -1 })).toBeNull();
  });

  it('nothing before the root has made the library, and nothing for live', () => {
    const lib = library();
    let ready = false;
    const saver = createResumeSaver({ library: () => (ready ? lib.service : null) });
    saver.position?.(FILM, { current: 1 }, 'back');
    ready = true;
    saver.position?.(CHANNEL, { current: 1 }, 'back');
    expect(lib.calls).toEqual([]);
    expect(lib.flushes()).toBe(0);
  });
});
