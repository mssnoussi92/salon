// Helpers for the catalogue tests (CORE-07b): a clock, a logger and a source the test drives.
// Imported by tests only. Placeholders only (AGENTS.md rule 2).
import {
  AppFailure,
  fail,
  parseAccountId,
  parseSourceKey,
  type AccountId,
  type CatalogueKind,
  type Category,
  type ItemSummary,
  type MovieDetail,
  type OperationId,
  type Programme,
  type SeriesDetail,
  type SourceKey,
} from '../domain/index.ts';
import type { Clock, LogFields, Logger, SourceCallOpts } from '../ports/index.ts';
import type { CatalogueSource } from './catalogue-repository.ts';

/** 2026-12-08, epoch ms. */
export const NOW = 1_796_688_000_000;

function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('bad placeholder');
  return value;
}

const SOURCE_KEY: SourceKey = parsed(parseSourceKey('xtream:http://provider.example:8080'));
export const OTHER_SOURCE_KEY: SourceKey = parsed(
  parseSourceKey('xtream:http://other.provider.example:8080'),
);
export const ACCOUNT: AccountId = parsed(parseAccountId('0123456789abcdef0123456789abcdef'));
export const OTHER_ACCOUNT: AccountId = parsed(parseAccountId('fedcba9876543210fedcba9876543210'));

/** Lets every pending promise chain run: the in-memory storage settles on microtasks only. */
export async function flush(rounds = 300): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

export interface TestClock extends Clock {
  /** Moves both clocks and runs the timers that fall due. */
  advance(ms: number): void;
  /** Moves the wall clock only (the user or NTP changed it). */
  setWall(now: number): void;
}

export function testClock(start = NOW): TestClock {
  let wall = start;
  let mono = 0;
  let timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => wall,
    monotonic: () => mono,
    after(ms, fn) {
      const timer = { at: mono + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      wall += ms;
      mono += ms;
      const due = timers.filter((t) => t.at <= mono);
      timers = timers.filter((t) => t.at > mono);
      for (const timer of due) timer.fn();
    },
    setWall(now) {
      wall = now;
    },
  };
}

export interface LogLine {
  readonly level: string;
  readonly message: string;
  readonly fields?: LogFields;
}

export class RecordingLogger implements Logger {
  readonly lines: LogLine[] = [];
  debug(message: string, fields?: LogFields): void {
    this.push('debug', message, fields);
  }
  info(message: string, fields?: LogFields): void {
    this.push('info', message, fields);
  }
  warn(message: string, fields?: LogFields): void {
    this.push('warn', message, fields);
  }
  error(message: string, fields?: LogFields): void {
    this.push('error', message, fields);
  }
  /** The lines whose message contains `text`. */
  find(text: string): LogLine[] {
    return this.lines.filter((line) => line.message.includes(text));
  }
  private push(level: string, message: string, fields: LogFields | undefined): void {
    this.lines.push({ level, message, ...(fields === undefined ? {} : { fields }) });
  }
}

export function category(kind: CatalogueKind, id: string, name: string, order = 0): Category {
  return { kind, id, name, order, adult: false, langTags: [] };
}

export function item(kind: CatalogueKind, id: string, name = `Example ${id}`): ItemSummary {
  return { kind, id, name, title: name, categoryIds: [] };
}

/** `count` films with IDs `from`, `from + 1`, … */
export function films(count: number, from = 1): ItemSummary[] {
  return Array.from({ length: count }, (_, i) => item('movie', String(from + i)));
}

export interface SourceCall {
  readonly method: string;
  /** The kind, the category ID, the detail ID or the channel ID. */
  readonly target: string;
  readonly opts: SourceCallOpts | undefined;
}

const OPS: Readonly<Record<string, OperationId>> = {
  listCategories: 'load-categories',
  listItems: 'load-category',
  getMovieDetail: 'load-detail',
  getSeriesDetail: 'load-detail',
  getNowNext: 'load-epg',
};

/**
 * A source the test answers. Calls answer at once from the maps below, or wait while `holding`
 * until `release()`; a held call rejects with AppFailure(UNKNOWN, op) when its signal aborts, as
 * the RequestScheduler does. The data is read when the call answers, so a test can change it
 * between two calls.
 */
export class FakeSource implements CatalogueSource {
  readonly calls: SourceCall[] = [];
  readonly categories = new Map<CatalogueKind, Category[]>();
  /** By category ID. */
  readonly items = new Map<string, ItemSummary[]>();
  readonly movies = new Map<string, MovieDetail>();
  readonly series = new Map<string, SeriesDetail>();
  /** By channel ID; a missing channel answers []. */
  readonly programmes = new Map<string, Programme[]>();
  /** By `method` or `method:target`: the next answers reject with it. */
  readonly failures = new Map<string, Error>();
  holding = false;
  /** Items per page of `listItems`. */
  pageSize = 2;
  listAllItemsCalls = 0;
  readonly sourceKey: SourceKey;
  private held: (() => void)[] = [];

  constructor(sourceKey: SourceKey = SOURCE_KEY) {
    this.sourceKey = sourceKey;
  }

  /** Answers every held call, oldest first. */
  release(): void {
    const held = this.held;
    this.held = [];
    for (const go of held) go();
  }

  get waiting(): number {
    return this.held.length;
  }

  count(method: string, target?: string): number {
    return this.calls.filter(
      (c) => c.method === method && (target === undefined || c.target === target),
    ).length;
  }

  listCategories(kind: CatalogueKind, o?: SourceCallOpts): Promise<Category[]> {
    return this.answer('listCategories', kind, o, () => this.categories.get(kind) ?? []);
  }

  async *listItems(
    kind: CatalogueKind,
    categoryId: string,
    o?: SourceCallOpts,
  ): AsyncGenerator<ItemSummary[], void, undefined> {
    const all = await this.answer(
      'listItems',
      categoryId,
      o,
      () => this.items.get(categoryId) ?? [],
    );
    for (let start = 0; start < all.length; start += this.pageSize) {
      yield all.slice(start, start + this.pageSize);
    }
  }

  /** ADR-0004 §5: the repository must never call it on a device. */
  listAllItems(): AsyncIterable<ItemSummary[]> {
    this.listAllItemsCalls += 1;
    throw new Error('listAllItems on a device');
  }

  getMovieDetail(id: string, o?: SourceCallOpts): Promise<MovieDetail> {
    return this.answer('getMovieDetail', id, o, () => this.movies.get(id) ?? { id, tags: [] });
  }

  getSeriesDetail(id: string, o?: SourceCallOpts): Promise<SeriesDetail> {
    return this.answer(
      'getSeriesDetail',
      id,
      o,
      () => this.series.get(id) ?? { id, seasons: [], episodes: [], fetchedAt: 0 },
    );
  }

  getNowNext(channel: ItemSummary, o?: SourceCallOpts): Promise<Programme[]> {
    return this.answer('getNowNext', channel.id, o, () => this.programmes.get(channel.id) ?? []);
  }

  private answer<T>(
    method: string,
    target: string,
    o: SourceCallOpts | undefined,
    data: () => T,
  ): Promise<T> {
    this.calls.push({ method, target, opts: o });
    const op = OPS[method] ?? 'load-category';
    const run = (): Promise<T> => {
      if (o?.signal?.aborted === true) return Promise.reject(fail('UNKNOWN', op));
      const failure = this.failures.get(`${method}:${target}`) ?? this.failures.get(method);
      if (failure !== undefined) return Promise.reject(failure);
      return Promise.resolve(JSON.parse(JSON.stringify(data())) as T);
    };
    if (!this.holding) return run();
    return new Promise<T>((resolve, reject) => {
      const signal = o?.signal;
      const onAbort = (): void => {
        this.held = this.held.filter((go) => go !== start);
        reject(fail('UNKNOWN', op));
      };
      const start = (): void => {
        signal?.removeEventListener('abort', onAbort);
        run().then(resolve, reject);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.held.push(start);
    });
  }
}

/** The AppError of a rejection, or a test failure. */
export async function failureOf(promise: Promise<unknown>): Promise<AppFailure['error']> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}
