// The DiagnosticsService (CORE-14; 03 §5.3, §6.6; US-52 AC2–AC3): in memory and in salon-diag, on
// CORE-07b's in-memory storage and a fake clock. Placeholders only: provider.example, USER, PASS.
import { describe, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../../data/memory-storage.test-support.ts';
import { appError, itemKeyOf, libraryKeyOf, sourceKeyOf } from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { createFakeClock } from '../playback/testing/fake-clock.ts';
import { openDiagDb } from './diag-db.ts';
import {
  COUNTERS_KEY,
  DIAG_FLUSH_DELAY_MS,
  createDiagnosticsService,
  type DiagnosticsDeps,
} from './diagnostics-service.ts';
import { createLogger } from './logger.ts';
import { MASK } from './redactor.ts';
import type { PerfSpan } from './perf-log.ts';

const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);
const ZAP: PerfSpan = { type: 'zap', start: 0, settled: 400, request: 460, end: 2_460 };
const KEY = {
  phase: 'down',
  key: 'ArrowDown',
  code: 'ArrowDown',
  keyCode: 40,
  consumed: true,
} as const;

function setup(
  options: Partial<DiagnosticsDeps> & {
    readonly storage?: ReturnType<typeof createMemoryStorage>;
  } = {},
) {
  const time = createFakeClock();
  const storage = options.storage ?? createMemoryStorage();
  const logger = createLogger({ thread: 'main', clock: time.clock, level: 'debug' });
  const open = vi.fn(() => openDiagDb(storage));
  const service = createDiagnosticsService({
    clock: time.clock,
    logger,
    open,
    ...options,
  });
  /** The values a ring store holds (its slots), oldest first. */
  const ring = (store: string): unknown[] =>
    storage
      .rows('salon-diag', store)
      .filter((row) => (row as { slot: number }).slot >= 0)
      .sort((a, b) => (a as { seq: number }).seq - (b as { seq: number }).seq)
      .map((row) => (row as { value: unknown }).value);
  return { time, storage, logger, open, service, ring };
}

describe('recording (in memory, synchronous)', () => {
  it('spans, keys, counts and errors show in the snapshot at once, with P50/P90 and M8', () => {
    const { service, time } = setup();
    service.recordSpan(ZAP);
    service.recordSpan({ ...ZAP, request: 500, end: 3_500 });
    service.recordKey(KEY);
    service.countStart();
    service.countStart();
    service.countFailure('STREAM_FAILED', 'start');
    service.countFailure('PROVIDER_DOWN', 'start');
    service.countFailure('STREAM_FAILED', 'playing');
    service.recordError(appError('STREAM_FAILED', 'play', { httpStatus: 502 }));
    const now = time.clock.now();
    const snapshot = service.snapshot();
    expect(snapshot.takenAt).toBe(now);
    expect(snapshot.perf).toEqual([
      {
        at: now,
        type: 'zap',
        totalMs: 2_460,
        settleMs: 400,
        appMs: 60,
        networkMs: 2_000,
        outcome: 'ok',
      },
      {
        at: now,
        type: 'zap',
        totalMs: 3_500,
        settleMs: 400,
        appMs: 100,
        networkMs: 3_000,
        outcome: 'ok',
      },
    ]);
    expect(snapshot.summary).toEqual([
      {
        type: 'zap',
        count: 2,
        failed: 0,
        total: { p50: 2_460, p90: 3_500 },
        app: { p50: 60, p90: 100 },
        network: { p50: 2_000, p90: 3_000 },
      },
    ]);
    expect(snapshot.keys).toEqual([{ ...KEY, at: now }]);
    expect(snapshot.counters).toEqual({
      since: now,
      started: 2,
      failed: { STREAM_FAILED: 1, PROVIDER_DOWN: 1 },
      dropped: { STREAM_FAILED: 1 },
    });
    expect(snapshot.m8).toEqual({ plays: 3, started: 2, appFailed: 1, excluded: 1, rate: 2 / 3 });
    expect(snapshot.errors).toEqual([
      { at: now, code: 'STREAM_FAILED', op: 'play', httpStatus: 502 },
    ]);
    expect(snapshot.storage).toEqual({ state: 'closed', dropped: 0 });
  });

  it('the log is the logger’s memory ring', () => {
    const { service, logger } = setup();
    logger.info('playback: playing', { kind: 'live', engine: 'hlsjs' });
    expect(service.snapshot().logs).toMatchObject([{ message: 'playback: playing' }]);
  });

  it('drops a span with marks out of order', () => {
    const { service } = setup();
    service.recordSpan({ type: 'play-vod', start: 500, request: 100, end: 900 });
    expect(service.snapshot().perf).toEqual([]);
  });

  it('keeps the last 50 events and the last 20 errors', () => {
    const { service } = setup();
    for (let i = 0; i < 60; i += 1) {
      service.recordSpan({ type: 'category-open', start: 0, end: i, cached: true });
      service.recordKey({ ...KEY, keyCode: i });
      service.recordError(appError('UNKNOWN', 'load-category', { details: String(i) }));
    }
    const snapshot = service.snapshot();
    expect(snapshot.perf).toHaveLength(50);
    expect(snapshot.perf[0]?.totalMs).toBe(10);
    expect(snapshot.keys.map((key) => key.keyCode)).toEqual(
      Array.from({ length: 50 }, (_, i) => i + 10),
    );
    expect(snapshot.errors.map((error) => error.details)).toEqual(
      Array.from({ length: 20 }, (_, i) => String(i + 40)),
    );
  });
});

describe('no credentials, hosts or stream URLs (US-52 AC3; AGENTS.md rule 12)', () => {
  it('an ItemKey given as the id is cut to the provider’s id', () => {
    const { service } = setup();
    service.recordSpan({ ...ZAP, kind: 'live', id: itemKeyOf(LIBRARY, 'live', '7|b') });
    expect(service.snapshot().perf[0]?.id).toBe('7|b');
    expect(JSON.stringify(service.snapshot())).not.toContain('provider.example');
  });

  it('an id or details holding a secret are masked, now and when read back with secrets set later', async () => {
    const first = setup();
    first.logger.setSecrets(['PASS']);
    first.service.recordSpan({ ...ZAP, id: 'xPASSx' });
    first.service.recordError(
      appError('STREAM_FAILED', 'play', {
        details: 'GET http://provider.example:8080/live/USER/PASS/7.m3u8?token=abc',
      }),
    );
    const snapshot = first.service.snapshot();
    expect(snapshot.perf[0]?.id).toBe(`x${MASK}x`);
    expect(snapshot.errors[0]?.details).not.toMatch(/USER|PASS|abc/);
    // An id kept before the logger knew the secret is masked when it comes back from salon-diag.
    first.logger.setSecrets([]);
    first.service.recordSpan({ ...ZAP, id: 'USER' });
    await first.service.flush();
    expect(JSON.stringify(first.ring('perf'))).toContain('"USER"');
    const second = setup({ storage: first.storage });
    second.logger.setSecrets(['USER']);
    await second.service.ready();
    expect(second.service.snapshot().perf.map((event) => event.id)).toEqual([`x${MASK}x`, MASK]);
  });
});

describe('salon-diag (03 §5.3)', () => {
  it('opens on the first write, a second after the first record, and writes in one batch', async () => {
    const { service, time, open, ring, storage } = setup();
    expect(open).not.toHaveBeenCalled();
    service.recordSpan(ZAP);
    service.recordKey(KEY);
    service.countStart();
    await time.run(DIAG_FLUSH_DELAY_MS - 1);
    expect(open).not.toHaveBeenCalled();
    await time.run(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(ring('perf')).toMatchObject([{ type: 'zap', totalMs: 2_460 }]);
    expect(ring('keys')).toEqual([{ ...KEY, at: time.clock.now() - DIAG_FLUSH_DELAY_MS }]);
    expect(storage.rows('salon-diag', 'counters')).toEqual([
      {
        key: COUNTERS_KEY,
        since: time.clock.now() - DIAG_FLUSH_DELAY_MS,
        started: 1,
        failed: {},
        dropped: {},
      },
    ]);
    expect(service.snapshot().storage.state).toBe('open');
    // Idle: no timer.
    expect(time.pending()).toBe(0);
  });

  it('flush() writes at once; nothing waiting writes nothing', async () => {
    const { service, ring, storage, time } = setup();
    await service.flush();
    expect(storage.calls.opens).toBe(0);
    service.recordKey(KEY);
    await service.flush();
    expect(ring('keys')).toHaveLength(1);
    expect(time.pending()).toBe(0);
  });

  it('a new session reads the earlier ones’ events in front of its own, and adds its counts to theirs', async () => {
    const storage = createMemoryStorage();
    const first = setup({ storage });
    first.service.recordSpan({ ...ZAP, id: 'earlier' });
    first.service.recordKey({ ...KEY, key: 'F1' });
    first.service.countStart();
    first.service.countFailure('UNKNOWN', 'start');
    await first.service.flush();
    first.service.dispose();

    const second = setup({ storage });
    second.service.recordSpan({ ...ZAP, id: 'now' });
    second.service.recordKey({ ...KEY, key: 'F2' });
    second.service.countStart();
    const changed = vi.fn();
    second.service.onChange(changed);
    await second.service.ready();
    expect(changed).toHaveBeenCalled();
    const snapshot = second.service.snapshot();
    expect(snapshot.perf.map((event) => event.id)).toEqual(['earlier', 'now']);
    expect(snapshot.keys.map((event) => event.key)).toEqual(['F1', 'F2']);
    expect(snapshot.counters).toMatchObject({ started: 2, failed: { UNKNOWN: 1 } });
    await second.service.flush();
    expect(storage.rows('salon-diag', 'counters')).toMatchObject([
      { started: 2, failed: { UNKNOWN: 1 } },
    ]);
    expect(second.ring('perf').map((event) => (event as { id: string }).id)).toEqual([
      'earlier',
      'now',
    ]);
  });

  it('two tabs: each adds its counts to what is stored', async () => {
    const storage = createMemoryStorage();
    const a = setup({ storage });
    const b = setup({ storage });
    a.service.countStart();
    b.service.countStart();
    b.service.countFailure('ACCOUNT_BUSY', 'start');
    await Promise.all([a.service.flush(), b.service.flush()]);
    a.service.countStart();
    await a.service.flush();
    expect(storage.rows('salon-diag', 'counters')).toMatchObject([
      { started: 3, failed: { ACCOUNT_BUSY: 1 } },
    ]);
  });

  it('damaged records from storage are skipped', async () => {
    const storage = createMemoryStorage();
    const db = await openDiagDb(storage);
    await db.put('perf', { slot: 0, seq: 0, value: { type: 'nope' } });
    await db.put('perf', {
      slot: 1,
      seq: 1,
      value: { at: 1, type: 'zap', totalMs: 5, outcome: 'ok' },
    });
    await db.put('perf', { slot: -1, seq: 2 });
    await db.put('keys', { slot: 0, seq: 0, value: 'ArrowDown' });
    await db.put('keys', { slot: -1, seq: 1 });
    await db.put('counters', { key: COUNTERS_KEY, started: 'x' });
    db.close();
    const { service } = setup({ storage });
    await service.ready();
    const snapshot = service.snapshot();
    expect(snapshot.perf).toEqual([{ at: 1, type: 'zap', totalMs: 5, outcome: 'ok' }]);
    expect(snapshot.keys).toEqual([]);
    expect(snapshot.counters).toEqual({ started: 0, failed: {}, dropped: {} });
  });

  it('a store that can’t be read leaves earlier sessions out, and keeps this one’s', async () => {
    const storage = createMemoryStorage();
    const { service } = setup({ storage });
    service.recordKey(KEY);
    storage.failReads = true;
    await service.ready();
    expect(service.snapshot().keys).toHaveLength(1);
    expect(service.snapshot().storage.state).toBe('open');
  });

  it('keeps the log: its entries are written and read back, earlier sessions’ included', async () => {
    const storage = createMemoryStorage();
    const first = setup({ storage });
    first.logger.warn('playback: start timed out', { kind: 'movie', engine: 'html5' });
    await first.service.flush();
    first.service.dispose();
    const second = setup({ storage });
    second.logger.info('start');
    expect((await second.service.logHistory()).map((entry) => entry.message)).toEqual([
      'playback: start timed out',
      'start',
    ]);
  });
});

describe('when salon-diag fails', () => {
  it('doesn’t open: everything stays in memory for the session', async () => {
    const { service, time } = setup({ open: () => Promise.reject(new Error('no IndexedDB')) });
    service.recordSpan(ZAP);
    await time.run(DIAG_FLUSH_DELAY_MS);
    await service.ready();
    expect(service.snapshot().storage.state).toBe('memory-only');
    // Nothing more is queued or timed.
    service.recordKey(KEY);
    service.countStart();
    expect(time.pending()).toBe(0);
    expect(service.snapshot().perf).toHaveLength(1);
    expect(service.snapshot().keys).toHaveLength(1);
    await service.flush();
  });

  it('with no way to open it, it is memory only from the start', () => {
    const time = createFakeClock();
    const logger = createLogger({ thread: 'main', clock: time.clock });
    const service = createDiagnosticsService({ clock: time.clock, logger });
    service.countStart();
    expect(service.snapshot().storage.state).toBe('memory-only');
    expect(time.pending()).toBe(0);
  });

  it('three failed writes in a row: memory only, the lost events counted', async () => {
    const storage = createMemoryStorage();
    const { service } = setup({ storage });
    await service.ready();
    storage.quotaBytes = 1;
    for (let i = 0; i < 3; i += 1) {
      service.recordSpan(ZAP);
      service.recordKey(KEY);
      await service.flush();
    }
    const snapshot = service.snapshot();
    expect(snapshot.storage.state).toBe('memory-only');
    expect(snapshot.storage.dropped).toBeGreaterThanOrEqual(6);
    expect(snapshot.perf).toHaveLength(3);
  });

  it('one failed write then a good one: it carries on', async () => {
    const storage = createMemoryStorage();
    const { service, ring } = setup({ storage });
    await service.ready();
    storage.quotaBytes = 1;
    service.recordKey(KEY);
    await service.flush();
    storage.quotaBytes = undefined;
    service.recordKey({ ...KEY, key: 'Enter' });
    await service.flush();
    expect(service.snapshot().storage.state).toBe('open');
    expect(ring('keys')).toMatchObject([{ key: 'Enter' }]);
  });
});

describe('clear, onChange, dispose', () => {
  it('clear() forgets the events, the counts and the errors, here and in salon-diag', async () => {
    const { service, ring, storage } = setup();
    service.recordSpan(ZAP);
    service.recordKey(KEY);
    service.countStart();
    service.recordError(appError('UNKNOWN', 'play'));
    await service.flush();
    service.recordKey(KEY);
    await service.clear();
    const snapshot = service.snapshot();
    expect(snapshot.perf).toEqual([]);
    expect(snapshot.keys).toEqual([]);
    expect(snapshot.errors).toEqual([]);
    expect(snapshot.counters).toEqual({ started: 0, failed: {}, dropped: {} });
    expect(ring('perf')).toEqual([]);
    expect(ring('keys')).toEqual([]);
    expect(storage.rows('salon-diag', 'counters')).toEqual([]);
    // Counting starts again from now.
    service.countStart();
    expect(service.snapshot().counters.since).toBeDefined();
  });

  it('clear() with salon-diag unusable empties the memory only', async () => {
    const { service } = setup({ open: () => Promise.reject(new Error('no IndexedDB')) });
    service.recordKey(KEY);
    await service.clear();
    expect(service.snapshot().keys).toEqual([]);
  });

  it('clear() survives a store that fails to empty', async () => {
    const storage = createMemoryStorage();
    const failing = (db: Db): Db => ({ ...db, delete: () => Promise.reject(new Error('broken')) });
    const { service } = setup({ storage, open: () => openDiagDb(storage).then(failing) });
    service.countStart();
    await expect(service.clear()).resolves.toBeUndefined();
  });

  it('onChange: after each record; a listener that throws is ignored; unsubscribe', () => {
    const { service } = setup();
    const calls: string[] = [];
    service.onChange(() => {
      throw new Error('a broken view');
    });
    const stop = service.onChange(() => calls.push('changed'));
    service.recordKey(KEY);
    service.countStart();
    service.recordError(appError('UNKNOWN', 'play'));
    stop();
    service.recordKey(KEY);
    expect(calls).toEqual(['changed', 'changed', 'changed']);
  });

  it('dispose() stops the timers and closes salon-diag; later records stay in memory', async () => {
    const { service, time, storage } = setup();
    service.recordKey(KEY);
    await service.ready();
    expect(time.pending()).toBeGreaterThan(0);
    service.dispose();
    expect(time.pending()).toBe(0);
    service.recordKey(KEY);
    expect(time.pending()).toBe(0);
    await service.flush();
    expect(service.snapshot().keys).toHaveLength(2);
    expect(storage.rows('salon-diag', 'keys')).toEqual([]);
  });
});
