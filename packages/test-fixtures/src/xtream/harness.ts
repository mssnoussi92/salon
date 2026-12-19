// The Xtream provider on the fixture panel, for the provider tests (CORE-04b, CORE-04c): made by
// `xtreamFactory.create` and composed as the data runtime composes it, with FixtureTransport
// behind the real RequestScheduler (CORE-06), a clock whose timers run only when the test advances
// it (04 §6.2: tests never sleep) and a logger that records. Node only, tests only (never
// bundled). Placeholders only (AGENTS.md rule 2).
import { createRequestScheduler } from '@salon/core/data';
import { AppFailure, type AppError, type ItemSummary } from '@salon/core/domain';
import type { Clock, LogFields, Logger, SourceDeps } from '@salon/core/ports';
import { xtreamFactory } from '@salon/core/sources/xtream';
import { FIXTURE_ORIGIN, FIXTURE_PASSWORD, FIXTURE_USERNAME } from './constants.ts';
import { createFixtureTransport } from './node-store.ts';

export const S = 1000;
/** The fixture panel's `timestamp_now` (2026-12-08); the device clock runs 30 s behind it. */
const SERVER_NOW = 1_796_688_000;
export const DEVICE_NOW = (SERVER_NOW - 30) * S;

export const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Timers that run only when the test advances them; `monotonic` moves with `now`. */
class FakeClock implements Clock {
  private time: number;
  private seq = 0;
  private timers: { at: number; seq: number; fn: () => void }[] = [];

  constructor(start: number) {
    this.time = start;
  }

  now(): number {
    return this.time;
  }

  monotonic(): number {
    return this.time;
  }

  after(ms: number, fn: () => void): () => void {
    const timer = { at: this.time + ms, seq: this.seq++, fn };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  }

  async advance(ms: number): Promise<void> {
    const until = this.time + ms;
    await flush();
    for (;;) {
      const due = this.timers
        .filter((t) => t.at <= until)
        .sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (due === undefined) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.time = due.at;
      due.fn();
      await flush();
    }
    this.time = until;
    await flush();
  }
}

export class RecordingLogger implements Logger {
  readonly entries: { level: string; message: string; fields: LogFields | undefined }[] = [];
  debug(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'debug', message, fields });
  }
  info(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'info', message, fields });
  }
  warn(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'warn', message, fields });
  }
  error(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'error', message, fields });
  }
}

const ACCOUNT = { username: FIXTURE_USERNAME, password: FIXTURE_PASSWORD };

export interface ProviderSetupOptions {
  readonly secrets?: { readonly username: string; readonly password: string };
  readonly role?: SourceDeps['role'];
  /** The profile's `limits.maxCategoryBytes` (ADR-0004 §7); absent as the deps allow. */
  readonly maxCategoryBytes?: number;
  /** How FixtureTransport enforces `maxBytes`: `stream` (default) or `content-length`. */
  readonly byteGuard?: 'stream' | 'content-length';
  /** The huge category's size; default 5 MB, quick to build, above OD-08's starting TV 4 MB only. */
  readonly hugeMinBytes?: number;
}

/** A provider for the fixture panel's address, made by the factory as the data runtime does. */
export function setupProvider(options: ProviderSetupOptions = {}) {
  const clock = new FakeClock(DEVICE_NOW);
  const transport = createFixtureTransport({
    clock,
    hugeMinBytes: options.hugeMinBytes ?? 5_000_000,
    ...(options.byteGuard === undefined ? {} : { byteGuard: options.byteGuard }),
  });
  const log = new RecordingLogger();
  const http = createRequestScheduler({ transport, clock, log, random: () => 0 });
  const config = xtreamFactory.parseConfig({ baseUrl: FIXTURE_ORIGIN });
  if (!config.ok) throw new Error('the fixture origin was refused');
  const { maxCategoryBytes } = options;
  const provider = xtreamFactory.create(
    { config: config.value, secrets: options.secrets ?? ACCOUNT },
    {
      http,
      clock,
      log,
      role: options.role ?? 'device',
      ...(maxCategoryBytes === undefined ? {} : { maxCategoryBytes }),
    },
  );
  return { clock, transport, log, http, provider };
}

export async function collect(pages: AsyncIterable<ItemSummary[]>): Promise<ItemSummary[][]> {
  const out: ItemSummary[][] = [];
  for await (const page of pages) out.push(page);
  return out;
}

export async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

/** The DATA_PARTIAL entries the provider logged (US-55 AC6). */
export const dataPartial = (log: RecordingLogger): (LogFields | undefined)[] =>
  log.entries.filter((e) => e.fields?.['code'] === 'DATA_PARTIAL').map((e) => e.fields);
