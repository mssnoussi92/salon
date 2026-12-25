// The rules that tag the categories, late or missing (CORE-18c). The tagger is one the test drives.
import { describe, expect, it, vi } from 'vitest';
import type { Category, TagCategories } from '../domain/index.ts';
import { flush, RecordingLogger, testClock } from './catalogue.test-support.ts';
import { createTagRules, GIVE_UP_MS, RETRY_MS, WAIT_MS } from './tag-rules.ts';

const TAGS: TagCategories = (categories) => [...categories];

interface Load {
  readonly signal: AbortSignal | undefined;
  readonly answers: (tag: TagCategories) => void;
  readonly fails: (why: Error) => void;
}

function setup() {
  const clock = testClock();
  const log = new RecordingLogger();
  const loads: Load[] = [];
  const rules = createTagRules({
    clock,
    log,
    tagger: {
      version: 7,
      load: (signal) =>
        new Promise((answers, fails) => {
          loads.push({ signal, answers, fails });
        }),
    },
  });
  /** What `ready` has said so far. */
  const ask = () => {
    const asked: { said?: boolean } = {};
    void rules.ready().then((said) => {
      asked.said = said;
    });
    return asked;
  };
  const last = (): Load => loads[loads.length - 1] as Load;
  return { clock, log, loads, rules, ask, last };
}

describe('the rules that tag the categories', () => {
  it('load once, for everyone who asks', async () => {
    const { rules, loads, ask, last } = setup();
    expect(rules.version).toBe(7);
    expect(rules.current()).toBeUndefined();
    const asked = [ask(), ask()];
    last().answers(TAGS);
    await flush();
    expect(asked).toEqual([{ said: true }, { said: true }]);
    expect(rules.current()?.([] as Category[])).toEqual([]);
    expect(await rules.ready()).toBe(true);
    expect(loads).toHaveLength(1);
  });

  it('are waited for three seconds from the first load, by all, and never after', async () => {
    const { rules, clock, loads, ask, last } = setup();
    const first = ask();
    clock.advance(WAIT_MS - 1);
    const second = ask();
    await flush();
    expect([first, second]).toEqual([{}, {}]);
    clock.advance(1);
    await flush();
    expect([first, second]).toEqual([{ said: false }, { said: false }]);
    const third = ask();
    await flush();
    expect(third).toEqual({ said: false });
    expect(loads).toHaveLength(1);

    // The same load, still running, may end well.
    const here = vi.fn();
    rules.onLoaded(here);
    last().answers(TAGS);
    await flush();
    expect(here).toHaveBeenCalledTimes(1);
    expect(await rules.ready()).toBe(true);
  });

  it('are asked for again by themselves while someone listens, less and less often', async () => {
    const { rules, clock, log, loads, ask, last } = setup();
    const asked = ask();
    last().fails(new Error('http://secret.example/x'));
    await flush();
    expect(asked).toEqual({ said: false });
    expect(JSON.stringify(log.lines)).toContain('language rules not loaded');
    expect(JSON.stringify(log.lines)).not.toContain('secret');

    // Nobody listens: only the next list asks.
    clock.advance(RETRY_MS.last);
    expect(loads).toHaveLength(1);

    const here = vi.fn();
    rules.onLoaded(here);
    let wait: number = RETRY_MS.first;
    for (let count = 2; count < 12; count += 1) {
      clock.advance(wait - 1);
      ask();
      expect(loads).toHaveLength(count - 1);
      clock.advance(1);
      expect(loads).toHaveLength(count);
      last().fails(new Error('no'));
      await flush();
      wait = Math.min(wait * 2, RETRY_MS.last);
    }
    expect(wait).toBe(RETRY_MS.last);
    expect(here).not.toHaveBeenCalled();
    clock.advance(wait);
    last().answers(TAGS);
    await flush();
    expect(here).toHaveBeenCalledTimes(1);
    clock.advance(RETRY_MS.last);
    expect(loads).toHaveLength(12);
  });

  it('a load that says nothing is given up, and its answer after that is not taken', async () => {
    const { rules, clock, loads, ask, last } = setup();
    ask();
    rules.onLoaded(vi.fn());
    const silent = last();
    clock.advance(GIVE_UP_MS - 1);
    expect(silent.signal?.aborted).toBe(false);
    clock.advance(1);
    expect(silent.signal?.aborted).toBe(true);
    silent.answers(TAGS);
    await flush();
    expect(rules.current()).toBeUndefined();
    clock.advance(RETRY_MS.first);
    expect(loads).toHaveLength(2);
  });

  it('nobody listens any more: not asked for again, until the next list', async () => {
    const { rules, clock, loads, ask, last } = setup();
    ask();
    const stops = [rules.onLoaded(vi.fn()), rules.onLoaded(vi.fn())];
    last().fails(new Error('no'));
    await flush();
    for (const stop of stops) stop();
    clock.advance(RETRY_MS.last);
    expect(loads).toHaveLength(1);
    ask();
    expect(loads).toHaveLength(2);
  });

  it('who listens when they are here already is called at once', async () => {
    const { rules, ask, last } = setup();
    ask();
    last().answers(TAGS);
    await flush();
    const here = vi.fn();
    rules.onLoaded(here)();
    expect(here).toHaveBeenCalledTimes(1);
  });
});
