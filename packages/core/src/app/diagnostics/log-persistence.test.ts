// Writing the log to salon-diag in batches (03 §5.3, §6.6), with a fake clock and a fake ring.
import { describe, expect, it } from 'vitest';
import type { Clock, LogEntry } from '../../ports/index.ts';
import type { DiagRing } from './diag-db.ts';
import { LOG_FLUSH_DELAY_MS, createLogPersistence } from './log-persistence.ts';
import { createLogger } from './logger.ts';
import { MASK } from './redactor.ts';

/** Lets every pending promise chain run (the core has no timer to wait on, 04 §1.3). */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function fakeClock() {
  let time = 0;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Pick<Clock, 'now' | 'after'> = {
    now: () => time,
    after(ms, fn) {
      const timer = { at: time + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
  };
  return {
    clock,
    get pending() {
      return timers.length;
    },
    /** Runs the timers due within `ms`, then lets their work settle. */
    async advance(ms: number): Promise<void> {
      time += ms;
      const due = timers.filter((t) => t.at <= time).sort((a, b) => a.at - b.at);
      timers = timers.filter((t) => t.at > time);
      for (const timer of due) timer.fn();
      await settle();
    },
  };
}

function fakeRing(capacity = 200) {
  const stored: unknown[] = [];
  const appends: LogEntry[][] = [];
  let failAppends = 0;
  let failRead = false;
  const ring: DiagRing<LogEntry> = {
    capacity,
    append(values) {
      if (failAppends > 0) {
        failAppends -= 1;
        return Promise.reject(new Error('STORAGE_FULL'));
      }
      appends.push([...values]);
      stored.push(...values);
      return Promise.resolve();
    },
    readAll: () =>
      failRead ? Promise.reject(new Error('unreadable')) : Promise.resolve(stored.slice(-capacity)),
    clear() {
      stored.length = 0;
      return Promise.resolve();
    },
  };
  return {
    ring,
    appends,
    stored,
    failNextAppends(count: number): void {
      failAppends = count;
    },
    failReads(): void {
      failRead = true;
    },
  };
}

function setup(capacity?: number) {
  const time = fakeClock();
  const store = fakeRing(capacity);
  const log = createLogger({ thread: 'main', clock: time.clock, level: 'debug' });
  const persistence = createLogPersistence({ logger: log, ring: store.ring, clock: time.clock });
  const messages = (batch: readonly LogEntry[] | undefined): string[] =>
    (batch ?? []).map((entry) => entry.message);
  return { time, store, log, persistence, messages };
}

describe('createLogPersistence', () => {
  it('writes entries together once the delay has passed', async () => {
    const { time, store, log, messages } = setup();
    log.info('a');
    log.debug('b');
    log.warn('c');
    await time.advance(LOG_FLUSH_DELAY_MS - 1);
    expect(store.appends).toEqual([]);
    await time.advance(1);
    expect(store.appends).toHaveLength(1);
    expect(messages(store.appends[0])).toEqual(['a', 'b', 'c']);
    expect(time.pending).toBe(0);
  });

  it('writes at once after an error, with what was waiting', async () => {
    const { time, store, log, messages } = setup();
    log.info('before');
    log.error('boom');
    log.error('again');
    await time.advance(0);
    expect(store.appends).toHaveLength(1);
    expect(messages(store.appends[0])).toEqual(['before', 'boom', 'again']);
    expect(time.pending).toBe(0);
  });

  it('flush() writes what is waiting and resolves once it is stored', async () => {
    const { store, log, persistence, messages, time } = setup();
    log.info('now');
    await persistence.flush();
    expect(messages(store.appends[0])).toEqual(['now']);
    expect(time.pending).toBe(0);
    await persistence.flush();
    expect(store.appends).toHaveLength(1);
  });

  it('redacts each entry again when it writes it, with the secrets known then', async () => {
    const { store, log, persistence } = setup();
    log.info('checking zqNEW', { user: 'zqNEW' });
    log.setSecrets(['zqNEW']);
    await persistence.flush();
    expect(store.appends[0]).toEqual([
      expect.objectContaining({ message: `checking ${MASK}`, fields: { user: MASK } }),
    ]);
  });

  it('keeps only the last capacity entries waiting', async () => {
    const { store, log, persistence, messages } = setup(3);
    for (const m of ['1', '2', '3', '4', '5']) log.info(m);
    await persistence.flush();
    expect(messages(store.appends[0])).toEqual(['3', '4', '5']);
  });

  it('persists the worker’s entries too', async () => {
    const { store, log, persistence, messages } = setup();
    log.ingest({ at: 3, level: 'info', thread: 'worker', message: 'from the worker' });
    await persistence.flush();
    expect(messages(store.appends[0])).toEqual(['from the worker']);
  });

  it('drops and counts a batch that fails, and carries on after a success', async () => {
    const { store, log, persistence, messages } = setup();
    store.failNextAppends(2);
    log.info('lost 1');
    log.info('lost 2');
    await persistence.flush();
    log.info('lost 3');
    await persistence.flush();
    expect(persistence.stats()).toEqual({ dropped: 3, stopped: false });
    log.info('kept');
    await persistence.flush();
    expect(messages(store.appends[0])).toEqual(['kept']);
    store.failNextAppends(2);
    log.info('lost 4');
    await persistence.flush();
    log.info('lost 5');
    await persistence.flush();
    expect(persistence.stats()).toEqual({ dropped: 5, stopped: false });
  });

  it('stops after three failed writes in a row, keeping entries in memory only', async () => {
    const { time, store, log, persistence } = setup();
    store.failNextAppends(3);
    for (let i = 0; i < 3; i += 1) {
      log.error(`fail ${i}`);
      await time.advance(0);
    }
    expect(persistence.stats()).toEqual({ dropped: 3, stopped: true });
    log.error('after');
    expect(time.pending).toBe(0);
    await persistence.flush();
    expect(store.appends).toEqual([]);
    expect(log.entries()).toHaveLength(4);
  });

  it('history() flushes, then reads back redacted with the current secrets, skipping junk', async () => {
    const { store, log, persistence } = setup();
    store.stored.push(
      { at: 1, level: 'info', thread: 'main', message: 'old session zqOLD' },
      { not: 'an entry' },
    );
    log.info('this session');
    log.setSecrets(['zqOLD']);
    const history = await persistence.history();
    expect(history.map((entry) => entry.message)).toEqual([`old session ${MASK}`, 'this session']);
  });

  it('history() is empty when salon-diag cannot be read', async () => {
    const { store, persistence } = setup();
    store.failReads();
    await expect(persistence.history()).resolves.toEqual([]);
  });

  it('clear() forgets what is waiting and empties the store', async () => {
    const { time, store, log, persistence } = setup();
    log.info('stored');
    await persistence.flush();
    log.info('waiting');
    await persistence.clear();
    expect(store.stored).toEqual([]);
    expect(time.pending).toBe(0);
    await persistence.flush();
    expect(store.appends).toHaveLength(1);
  });

  it('stop() stops listening and drops the timer', async () => {
    const { time, store, log, persistence } = setup();
    log.info('waiting');
    persistence.stop();
    expect(time.pending).toBe(0);
    log.error('after stop');
    await time.advance(LOG_FLUSH_DELAY_MS);
    await persistence.flush();
    expect(store.appends).toEqual([]);
    expect(persistence.stats().stopped).toBe(true);
  });

  it('takes another delay', async () => {
    const time = fakeClock();
    const store = fakeRing();
    const log = createLogger({ thread: 'main', clock: time.clock });
    createLogPersistence({ logger: log, ring: store.ring, clock: time.clock, delayMs: 50 });
    log.info('soon');
    await time.advance(50);
    expect(store.appends).toHaveLength(1);
  });
});
