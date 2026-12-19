// Now/next (US-23 AC3–AC4): 2 at a time, 5 min, a 1-hour pause after 3 failures in a row.
import { describe, expect, it } from 'vitest';
import { fail, type ItemSummary, type Programme } from '../domain/index.ts';
import {
  FakeSource,
  failureOf,
  flush,
  item,
  RecordingLogger,
  testClock,
} from './catalogue.test-support.ts';
import {
  createNowNextLoader,
  NOW_NEXT_FAILURES_BEFORE_PAUSE,
  NOW_NEXT_MAX_IN_FLIGHT,
  NOW_NEXT_PAUSE_MS,
  NOW_NEXT_TTL_MS,
} from './now-next.ts';

const channels = (...ids: string[]): ItemSummary[] => ids.map((id) => item('live', id));
const show = (channelId: string, title: string): Programme => ({
  channelId,
  title,
  start: 1,
  end: 2,
});

function setup() {
  const source = new FakeSource();
  const clock = testClock();
  const log = new RecordingLogger();
  const loader = createNowNextLoader({ source, clock, log });
  return { source, clock, log, loader };
}

describe('createNowNextLoader', () => {
  it('asks at most 2 at a time, in the visible lane, and answers by item ID', async () => {
    const { source, loader } = setup();
    source.holding = true;
    source.programmes.set('1', [show('epg.1', 'Example News')]);
    const answer = loader.load(channels('1', '2', '3', '1'));
    await flush();
    expect(source.count('getNowNext')).toBe(NOW_NEXT_MAX_IN_FLIGHT);
    expect(source.calls.map((c) => c.opts?.priority)).toEqual(['visible', 'visible']);
    source.release();
    await flush();
    expect(source.count('getNowNext')).toBe(3);
    source.release();
    const map = await answer;
    expect([...map.keys()].sort()).toEqual(['1', '2', '3']);
    expect(map.get('1')).toEqual([show('epg.1', 'Example News')]);
    expect(map.get('2')).toEqual([]);
  });

  it('keeps an answer 5 minutes, then asks again', async () => {
    const { source, clock, loader } = setup();
    await loader.load(channels('1'));
    await loader.load(channels('1'));
    expect(source.count('getNowNext')).toBe(1);
    clock.advance(NOW_NEXT_TTL_MS + 1);
    await loader.load(channels('1'));
    expect(source.count('getNowNext')).toBe(2);
    loader.clear();
    await loader.load(channels('1'));
    expect(source.count('getNowNext')).toBe(3);
  });

  it('shares a request between two loads of the same channel', async () => {
    const { source, loader } = setup();
    source.holding = true;
    const a = loader.load(channels('1'));
    const b = loader.load(channels('1'));
    await flush();
    source.release();
    await Promise.all([a, b]);
    expect(source.count('getNowNext')).toBe(1);
  });

  it('leaves a failed channel out, and pauses for 1 hour after 3 failures in a row', async () => {
    const { source, clock, log, loader } = setup();
    source.failures.set('getNowNext', fail('PROVIDER_DOWN', 'load-epg', { httpStatus: 503 }));
    const first = await loader.load(channels('1', '2'));
    expect(first.size).toBe(0);
    // A success resets the count.
    source.failures.clear();
    await loader.load(channels('3'));
    source.failures.set('getNowNext', fail('PROVIDER_DOWN', 'load-epg'));
    await loader.load(channels('4', '5'));
    expect(log.find('paused')).toEqual([]);
    await loader.load(channels('6'));
    expect(log.find('paused')).toEqual([
      {
        level: 'info',
        message: 'now/next paused after failures in a row',
        fields: {
          code: 'PROVIDER_DOWN',
          op: 'load-epg',
          failures: NOW_NEXT_FAILURES_BEFORE_PAUSE,
          pauseMs: NOW_NEXT_PAUSE_MS,
        },
      },
    ]);
    const asked = source.count('getNowNext');
    source.failures.clear();
    expect((await loader.load(channels('7'))).size).toBe(0);
    expect(source.count('getNowNext')).toBe(asked);
    clock.advance(NOW_NEXT_PAUSE_MS);
    expect((await loader.load(channels('7'))).size).toBe(1);
  });

  it('serves fresh answers while paused, and never counts offline or aborted requests', async () => {
    const { source, loader } = setup();
    await loader.load(channels('1'));
    source.failures.set('getNowNext', fail('DEVICE_OFFLINE', 'load-epg'));
    for (let i = 0; i < 5; i += 1) await loader.load(channels(`off${i}`));
    source.failures.set('getNowNext', fail('PROVIDER_UNREACHABLE', 'load-epg'));
    await loader.load(channels('a', 'b', 'c'));
    const paused = await loader.load(channels('1', 'd'));
    expect([...paused.keys()]).toEqual(['1']);

    const fresh = setup();
    fresh.source.holding = true;
    for (let i = 0; i < 4; i += 1) {
      const screen = new AbortController();
      const answer = fresh.loader.load(channels(`r${i}`), screen.signal);
      await flush();
      screen.abort();
      expect(await failureOf(answer)).toEqual({ code: 'UNKNOWN', op: 'load-epg' });
    }
    fresh.source.holding = false;
    expect((await fresh.loader.load(channels('x'))).size).toBe(1);
  });

  it('drops a waiting request whose row scrolled away, and frees the slot of a running one', async () => {
    const { source, loader } = setup();
    source.holding = true;
    const kept = loader.load(channels('1', '2'));
    const row = new AbortController();
    const away = loader.load(channels('3'), row.signal);
    await flush();
    expect(source.waiting).toBe(2);
    row.abort();
    expect(await failureOf(away)).toEqual({ code: 'UNKNOWN', op: 'load-epg' });
    source.release();
    await kept;
    await flush();
    // Channel 3 never reached the source.
    expect(source.calls.map((c) => c.target)).toEqual(['1', '2']);
    const late = new AbortController();
    const running = loader.load(channels('4'), late.signal);
    await flush();
    late.abort();
    await failureOf(running);
    await flush();
    source.holding = false;
    expect((await loader.load(channels('5', '6'))).size).toBe(2);
  });

  it('answers nothing for a source without now/next, and rejects once disposed', async () => {
    const loader = createNowNextLoader({
      source: {},
      clock: testClock(),
      log: new RecordingLogger(),
    });
    expect((await loader.load(channels('1'))).size).toBe(0);
    const gone = new AbortController();
    gone.abort();
    expect(await failureOf(loader.load(channels('1'), gone.signal))).toEqual({
      code: 'UNKNOWN',
      op: 'load-epg',
    });

    const { source, loader: live } = setup();
    source.holding = true;
    const pending = live.load(channels('1'));
    await flush();
    live.dispose();
    expect((await pending).size).toBe(0);
    expect(await failureOf(live.load(channels('1')))).toEqual({ code: 'UNKNOWN', op: 'load-epg' });
  });

  it('keeps at most 500 channels in memory, dropping the oldest answer', async () => {
    const { source, loader } = setup();
    const many = Array.from({ length: 501 }, (_, i) => item('live', String(i)));
    await loader.load(many);
    expect(source.count('getNowNext')).toBe(501);
    await loader.load(channels('500', '1'));
    expect(source.count('getNowNext')).toBe(501);
    await loader.load(channels('0'));
    expect(source.count('getNowNext', '0')).toBe(2);
  });
});
