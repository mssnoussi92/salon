// The redacting logger (03 §6.6; SEC-02, US-52 AC3). Placeholders only (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { LogEntry, LogFields, Logger } from '../../ports/index.ts';
import {
  LOG_MEMORY_CAPACITY,
  MAX_FIELDS,
  MAX_FIELD_LENGTH,
  MAX_MESSAGE_LENGTH,
  createLogger,
  type AppLogger,
  type LoggerOptions,
} from './logger.ts';
import { MASK, createRedactor } from './redactor.ts';

const STREAM = 'http://provider.example:8080/live/USER/PASS/1.ts';

function setup(options: Partial<LoggerOptions> = {}) {
  let time = 1000;
  const clock = { now: () => time };
  const log = createLogger({ thread: 'main', clock, level: 'debug', ...options });
  return {
    log,
    tick: (ms: number): void => {
      time += ms;
    },
    last: (): LogEntry | undefined => {
      const entries = log.entries();
      return entries[entries.length - 1];
    },
  };
}

/** Untyped data, as another thread or storage could hand over. */
const untyped = (value: unknown): LogFields => value as LogFields;

describe('levels', () => {
  it('drops entries below the level; the default level is info', () => {
    const log = createLogger({ thread: 'main', clock: { now: () => 0 } });
    log.debug('d');
    log.info('i');
    log.warn('w');
    log.error('e');
    expect(log.entries().map((e) => e.level)).toEqual(['info', 'warn', 'error']);

    const quiet = createLogger({ thread: 'main', clock: { now: () => 0 }, level: 'error' });
    quiet.warn('w');
    quiet.error('e');
    expect(quiet.entries().map((e) => e.message)).toEqual(['e']);
  });

  it('is a Logger whose fields are scalars only', () => {
    expectTypeOf<AppLogger>().toExtend<Logger>();
    const { log } = setup();
    // @ts-expect-error a whole object can't be logged (03 §6.6)
    log.info('x', { source: { url: STREAM } });
  });
});

describe('entries', () => {
  it('stamps time, level and thread, and has no fields key when there are none', () => {
    const { log, tick, last } = setup({ thread: 'worker' });
    tick(500);
    log.info('ready');
    expect(last()).toEqual({ at: 1500, level: 'info', thread: 'worker', message: 'ready' });
    expect(last()).not.toHaveProperty('fields');
  });

  it('keeps the last 500 in memory, oldest first', () => {
    const { log } = setup();
    for (let i = 0; i < LOG_MEMORY_CAPACITY + 100; i += 1) log.info(`n${i}`);
    const entries = log.entries();
    expect(entries).toHaveLength(LOG_MEMORY_CAPACITY);
    expect(entries[0]?.message).toBe('n100');
    expect(entries[entries.length - 1]?.message).toBe(`n${LOG_MEMORY_CAPACITY + 99}`);
  });

  it('takes another capacity, and clear() empties the ring', () => {
    const { log } = setup({ capacity: 2 });
    log.info('a');
    log.info('b');
    log.info('c');
    expect(log.entries().map((e) => e.message)).toEqual(['b', 'c']);
    log.clear();
    expect(log.entries()).toEqual([]);
  });
});

describe('redaction of every entry', () => {
  it('redacts the message and string fields: paths, query keys, exact secrets', () => {
    const { log, last } = setup();
    log.setSecrets(['S3CR3T']);
    log.warn(`play failed ${STREAM}`, {
      endpoint: 'get_live_streams',
      detail: 'http://provider.example:8080/player_api.php?username=USER&password=PASS',
      note: 'the token is S3CR3T',
    });
    expect(last()).toEqual({
      at: 1000,
      level: 'warn',
      thread: 'main',
      message: 'play failed http://provider.example:8080/live/U•••/•••/1.ts',
      fields: {
        endpoint: 'get_live_streams',
        detail: 'http://provider.example:8080/player_api.php?username=•••&password=•••',
        note: `the token is ${MASK}`,
      },
    });
  });

  it('masks a field whose key names a secret, whatever its value', () => {
    const { log, last } = setup();
    log.info('login', {
      username: 'USER',
      userPassword: 'PASS',
      accessToken: 'TOKEN',
      lvtoken: 1234,
      token: null,
      code: 'AUTH_REFUSED',
    });
    expect(last()?.fields).toEqual({
      username: MASK,
      userPassword: MASK,
      accessToken: MASK,
      lvtoken: MASK,
      token: null,
      code: 'AUTH_REFUSED',
    });
  });

  it('masks a number that holds a secret, and keeps other numbers and booleans', () => {
    const { log, last } = setup();
    log.setSecrets(['80801234']);
    log.info('x', { id: 80801234, count: 42, ok: true, none: null });
    expect(last()?.fields).toEqual({ id: MASK, count: 42, ok: true, none: null });
  });

  it('redacts field keys too', () => {
    const { log, last } = setup();
    log.setSecrets(['S3CR3T']);
    log.info('x', { ['S3CR3T']: 1 });
    expect(last()?.fields).toEqual({ [MASK]: 1 });
  });

  it('drops a field that is not a scalar at run time, never stringifying it', () => {
    const { log, last } = setup();
    log.info(
      'x',
      untyped({
        source: { url: STREAM },
        list: [STREAM],
        fn: () => STREAM,
        nothing: undefined,
        kept: 1,
      }),
    );
    expect(last()?.fields).toEqual({ kept: 1 });
    log.info('y', untyped({ nothing: undefined }));
    expect(last()).not.toHaveProperty('fields');
    log.info('z', untyped('not an object'));
    expect(last()).not.toHaveProperty('fields');
  });

  it('keeps a __proto__ key as a plain field', () => {
    const { log, last } = setup();
    log.info('x', untyped(JSON.parse('{"__proto__":"v"}')));
    const fields = last()?.fields;
    expect(Object.getPrototypeOf(fields)).toBe(Object.prototype);
    expect(Object.keys(fields ?? {})).toEqual(['__proto__']);
  });

  it(`keeps at most ${MAX_FIELDS} fields and caps text after redaction`, () => {
    const { log, last } = setup();
    const many: Record<string, number> = {};
    for (let i = 0; i < MAX_FIELDS + 4; i += 1) many[`f${i}`] = i;
    log.info('x', many);
    expect(Object.keys(last()?.fields ?? {})).toHaveLength(MAX_FIELDS);

    log.info('a'.repeat(5000), { long: 'b'.repeat(5000), ['k'.repeat(100)]: 1 });
    const entry = last();
    expect(entry?.message).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(entry?.message.endsWith('…')).toBe(true);
    expect(entry?.fields?.['long']).toHaveLength(MAX_FIELD_LENGTH);
    expect(Object.keys(entry?.fields ?? {}).every((key) => key.length <= 40)).toBe(true);
  });

  it('never leaves part of a secret where the cap falls', () => {
    const { log, last } = setup();
    log.setSecrets(['SECRETVALUE']);
    log.info(`${'x'.repeat(MAX_MESSAGE_LENGTH - 2)}SECRETVALUE and more`);
    expect(last()?.message).toBe(`${'x'.repeat(MAX_MESSAGE_LENGTH - 2)}•…`);
  });

  it('does not split an emoji where the cap falls', () => {
    const { log, last } = setup();
    log.info(`${'x'.repeat(MAX_MESSAGE_LENGTH - 2)}😀😀`);
    expect(last()?.message).toBe(`${'x'.repeat(MAX_MESSAGE_LENGTH - 2)}…`);
  });

  it('redacts what is still in memory again when the secrets change', () => {
    const { log } = setup();
    log.info('validating account zqNEW1', { user: 'zqNEW1' });
    log.setSecrets(['zqNEW1']);
    expect(log.entries()).toEqual([
      expect.objectContaining({ message: `validating account ${MASK}`, fields: { user: MASK } }),
    ]);
  });

  it('shares a redactor passed in', () => {
    const redactor = createRedactor();
    redactor.setSecrets(['SHARED1']);
    const { log, last } = setup({ redactor });
    log.info('SHARED1');
    expect(last()?.message).toBe(MASK);
  });
});

describe('entries from the worker (ingest)', () => {
  const workerEntry: LogEntry = {
    at: 5,
    level: 'warn',
    thread: 'worker',
    message: `GET ${STREAM} failed for WSECRET`,
    fields: { password: 'P', status: 503 },
  };

  it('keeps them with their time and thread, redacted again with this thread’s secrets', () => {
    const { log, last } = setup();
    log.setSecrets(['WSECRET']);
    log.ingest(workerEntry);
    expect(last()).toEqual({
      at: 5,
      level: 'warn',
      thread: 'worker',
      message: `GET http://provider.example:8080/live/U•••/•••/1.ts failed for ${MASK}`,
      fields: { password: MASK, status: 503 },
    });
  });

  it('drops malformed entries and those below the level; a bad time becomes now', () => {
    const { log, last } = setup({ level: 'info' });
    const malformed: unknown[] = [
      null,
      'text',
      { ...workerEntry, level: 'fatal' },
      { ...workerEntry, thread: 'gpu' },
      { ...workerEntry, message: 42 },
      { ...workerEntry, level: 'debug' },
    ];
    for (const bad of malformed) log.ingest(bad as LogEntry);
    expect(log.entries()).toEqual([]);
    log.ingest({ ...workerEntry, at: Number.NaN });
    expect(last()?.at).toBe(1000);
  });

  it('redactEntry checks and redacts without the level, for entries read back from storage', () => {
    const { log } = setup({ level: 'error' });
    expect(log.redactEntry({ ...workerEntry, level: 'debug' })?.message).toContain('U•••');
    expect(log.redactEntry({ at: 1 })).toBeUndefined();
    expect(log.entries()).toEqual([]);
  });
});

describe('onEntry', () => {
  it('hands each kept entry, redacted, to every listener until it unsubscribes', () => {
    const { log } = setup({ level: 'info' });
    const seen: LogEntry[] = [];
    const stop = log.onEntry((entry) => seen.push(entry));
    log.debug('dropped');
    log.info(STREAM);
    log.ingest({ at: 1, level: 'error', thread: 'worker', message: 'w' });
    stop();
    stop();
    log.info('after');
    expect(seen.map((e) => e.message)).toEqual([
      'http://provider.example:8080/live/U•••/•••/1.ts',
      'w',
    ]);
  });

  it('survives a listener that throws, and skips one removed during the notification', () => {
    const { log } = setup();
    const late = vi.fn();
    let stopLate = (): void => undefined;
    log.onEntry(() => {
      stopLate();
      throw new Error('listener bug');
    });
    stopLate = log.onEntry(late);
    log.info('x');
    expect(late).not.toHaveBeenCalled();
    expect(log.entries()).toHaveLength(1);
  });
});
