import { describe, expect, it } from 'vitest';
import { failureOf, flush } from './catalogue.test-support.ts';
import { SharedFlights, type Flight } from './shared-flights.ts';

interface Work {
  readonly signal: AbortSignal;
  resolve(value: string): void;
  reject(error: Error): void;
  /** Ends the tail (the cache write). */
  finish(): void;
}

/** A start function whose runs the test settles by hand. */
function worker(): { start: (signal: AbortSignal) => Flight<string>; runs: Work[] } {
  const runs: Work[] = [];
  const start = (signal: AbortSignal): Flight<string> => {
    let resolve: (value: string) => void = () => undefined;
    let reject: (error: Error) => void = () => undefined;
    let finish: () => void = () => undefined;
    const data = new Promise<string>((ok, ko) => {
      resolve = ok;
      reject = ko;
    });
    const done = new Promise<void>((ok) => {
      finish = ok;
    });
    runs.push({ signal, resolve, reject, finish });
    return { data, done };
  };
  return { start, runs };
}

describe('SharedFlights', () => {
  it('shares one run between callers of a key, and runs another key apart', async () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    const a = flights.join('k', start, { op: 'load-category' });
    const b = flights.join('k', start, {
      op: 'load-category',
      signal: new AbortController().signal,
    });
    const other = flights.join('j', start, { op: 'load-category' });
    expect(runs).toHaveLength(2);
    expect(flights.has('k')).toBe(true);
    runs[0]?.resolve('one');
    runs[1]?.resolve('two');
    await expect(Promise.all([a, b, other])).resolves.toEqual(['one', 'one', 'two']);
  });

  it('keeps the key taken until the tail settles, then starts afresh', async () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    const first = flights.join('k', start, { op: 'load-category' });
    runs[0]?.resolve('first');
    await first;
    await expect(flights.join('k', start, { op: 'load-category' })).resolves.toBe('first');
    expect(runs).toHaveLength(1);
    runs[0]?.finish();
    await flush();
    expect(flights.has('k')).toBe(false);
    void flights.join('k', start, { op: 'load-category' });
    expect(runs).toHaveLength(2);
  });

  it('passes a failure to every caller', async () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    const a = flights.join('k', start, { op: 'load-category' });
    const b = flights.join('k', start, {
      op: 'load-category',
      signal: new AbortController().signal,
    });
    runs[0]?.reject(new Error('down'));
    await expect(a).rejects.toThrow('down');
    await expect(b).rejects.toThrow('down');
  });

  it('lets an aborting caller leave at once and aborts the run only when the last one leaves', async () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    const one = new AbortController();
    const two = new AbortController();
    const a = flights.join('k', start, { op: 'load-category', signal: one.signal });
    const b = flights.join('k', start, { op: 'load-category', signal: two.signal });
    one.abort();
    expect(await failureOf(a)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(runs[0]?.signal.aborted).toBe(false);
    two.abort();
    expect(await failureOf(b)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(runs[0]?.signal.aborted).toBe(true);
    // Work being cancelled is not joined: the next caller starts a new run.
    expect(flights.has('k')).toBe(false);
    void flights.join('k', start, { op: 'load-category' });
    expect(runs).toHaveLength(2);
    // The old run settling later doesn't free the new run's key.
    runs[0]?.finish();
    await flush();
    expect(flights.has('k')).toBe(true);
  });

  it('never aborts a run a caller without a signal joined (pinned)', async () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    const screen = new AbortController();
    const a = flights.join('k', start, { op: 'load-category', signal: screen.signal });
    expect(flights.pin('k')).toBe(true);
    expect(flights.pin('none')).toBe(false);
    screen.abort();
    await failureOf(a);
    expect(runs[0]?.signal.aborted).toBe(false);
    const late = flights.join('k', start, {
      op: 'load-category',
      signal: new AbortController().signal,
    });
    runs[0]?.resolve('kept');
    await expect(late).resolves.toBe('kept');
  });

  it('rejects an already aborted caller without starting anything', async () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    const gone = new AbortController();
    gone.abort();
    expect(
      await failureOf(flights.join('k', start, { op: 'load-epg', signal: gone.signal })),
    ).toEqual({
      code: 'UNKNOWN',
      op: 'load-epg',
    });
    expect(runs).toHaveLength(0);
  });

  it('aborts and forgets every run on abortAll', () => {
    const flights = new SharedFlights<string>();
    const { start, runs } = worker();
    void flights.join('k', start, { op: 'load-category' }).catch(() => undefined);
    void flights.join('j', start, { op: 'load-category' }).catch(() => undefined);
    flights.abortAll();
    expect(runs.map((r) => r.signal.aborted)).toEqual([true, true]);
    expect(flights.has('k') || flights.has('j')).toBe(false);
  });
});
