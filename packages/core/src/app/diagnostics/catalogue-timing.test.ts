// Opening a category in the perf log (CORE-14; PRD §5.1; US-29 AC4): the list to its next frame,
// and the first image after it, on a stand-in CatalogueService and a manual clock and frame.
import { describe, expect, it } from 'vitest';
import type { Cached } from '../../data/index.ts';
import { fail, type ItemSummary } from '../../domain/index.ts';
import type { CatalogueService } from '../catalogue.ts';
import { FIRST_POSTERS_WAIT_MS, createCatalogueTiming } from './catalogue-timing.ts';
import type { ErrorRecord } from './diagnostics-service.ts';
import type { PerfSpan } from './perf-log.ts';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

interface Asked {
  readonly kind: string;
  readonly id: string;
  resolve(origin: 'cache' | 'network'): void;
  reject(caught: unknown): void;
}

function setup() {
  let now = 0;
  const frames: (() => void)[] = [];
  const spans: PerfSpan[] = [];
  const errors: unknown[] = [];
  const asked: Asked[] = [];
  const calls: string[] = [];
  const list = (origin: 'cache' | 'network'): Cached<ItemSummary[]> => ({
    data: [],
    fetchedAt: 0,
    stale: false,
    origin,
  });
  const catalogue: CatalogueService = {
    categories: (kind) => {
      calls.push(`categories ${kind}`);
      return Promise.resolve({ ...list('cache'), data: [] });
    },
    items: (kind, id) =>
      new Promise((resolve, reject) => {
        asked.push({
          kind,
          id,
          resolve: (origin) => resolve(list(origin)),
          reject,
        });
      }),
    movieDetail: (id) => {
      calls.push(`movie ${id}`);
      return Promise.reject(fail('UNKNOWN', 'load-detail'));
    },
    seriesDetail: (id) => {
      calls.push(`series ${id}`);
      return Promise.reject(fail('UNKNOWN', 'load-detail'));
    },
    nowNext: (channels) => {
      calls.push(`nowNext ${String(channels.length)}`);
      return Promise.resolve(new Map());
    },
    onRevalidated: () => {
      calls.push('onRevalidated');
      return () => undefined;
    },
  };
  const timing = createCatalogueTiming({
    diagnostics: {
      recordSpan: (span) => spans.push(span),
      recordError: (error) => errors.push(error),
    },
    clock: { monotonic: () => now },
    frame: (fn) => frames.push(fn),
  });
  return {
    service: timing.wrap(catalogue),
    timing,
    spans,
    errors,
    asked,
    calls,
    at(ms: number) {
      now = ms;
    },
    paint(ms: number) {
      now = ms;
      for (const fn of frames.splice(0)) fn();
    },
  };
}

describe('category-open', () => {
  it('a cached list: from the ask to the next frame after it arrived, cached', async () => {
    const t = setup();
    t.at(1_000);
    const shown = t.service.items('movie', '12', { priority: 'user' });
    t.at(1_120);
    t.asked[0]?.resolve('cache');
    await shown;
    expect(t.spans).toEqual([]);
    t.paint(1_180);
    expect(t.spans).toEqual([
      { type: 'category-open', start: 1_000, end: 1_180, kind: 'movie', id: '12', cached: true },
    ]);
  });

  it('a list from the network; a request with no priority is a screen’s too', async () => {
    const t = setup();
    const shown = t.service.items('live', '3');
    t.asked[0]?.resolve('network');
    await shown;
    t.paint(2_400);
    expect(t.spans).toMatchObject([{ type: 'category-open', id: '3', cached: false, end: 2_400 }]);
  });

  it('a background request is not timed', async () => {
    const t = setup();
    const shown = t.service.items('movie', '12', { priority: 'background' });
    t.asked[0]?.resolve('network');
    await shown;
    t.paint(10);
    expect(t.spans).toEqual([]);
  });

  it('a list that fails ends with its code and goes to the last errors; one given up is no event', async () => {
    const t = setup();
    t.at(100);
    const tooBig = t.service.items('movie', '9', { priority: 'user' });
    t.at(900);
    t.asked[0]?.reject(fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 40_000_000 }));
    await expect(tooBig).rejects.toThrow('CATEGORY_TOO_LARGE');
    expect(t.spans).toEqual([
      {
        type: 'category-open',
        start: 100,
        end: 900,
        kind: 'movie',
        id: '9',
        outcome: 'CATEGORY_TOO_LARGE',
      },
    ]);
    expect(t.errors).toMatchObject([{ code: 'CATEGORY_TOO_LARGE', approxBytes: 40_000_000 }]);

    const leaving = new AbortController();
    const left = t.service.items('movie', '10', { priority: 'user', signal: leaving.signal });
    leaving.abort();
    t.asked[1]?.reject(new Error('aborted'));
    await expect(left).rejects.toThrow('aborted');
    const odd = t.service.items('movie', '11');
    t.asked[2]?.reject('not an error');
    await expect(odd).rejects.toBe('not an error');
    await flush();
    expect(t.spans.map((span) => span.outcome)).toEqual(['CATEGORY_TOO_LARGE', 'UNKNOWN']);
    expect((t.errors as ErrorRecord[]).map((error) => error.op)).toEqual([
      'load-category',
      'load-category',
    ]);
  });

  it('passes every other call through as is', async () => {
    const t = setup();
    await t.service.categories('live');
    await expect(t.service.movieDetail('5')).rejects.toThrow('UNKNOWN');
    await expect(t.service.seriesDetail('6')).rejects.toThrow('UNKNOWN');
    await t.service.nowNext([]);
    t.service.onRevalidated(() => undefined)();
    expect(t.calls).toEqual([
      'categories live',
      'movie 5',
      'series 6',
      'nowNext 0',
      'onRevalidated',
    ]);
    expect(t.spans).toEqual([]);
  });
});

describe('first-posters (US-29 AC4)', () => {
  it('the first image shown after the list arrived ends it, once; one before it doesn’t', async () => {
    const t = setup();
    t.at(1_000);
    const shown = t.service.items('movie', '12', { priority: 'user' });
    // An image of the screen before: the list isn't here yet.
    t.at(1_050);
    t.timing.imageShown();
    t.asked[0]?.resolve('network');
    await shown;
    t.paint(2_000);
    t.at(2_600);
    t.timing.imageShown();
    t.at(2_700);
    t.timing.imageShown();
    expect(t.spans.slice(1)).toEqual([
      { type: 'first-posters', start: 1_000, end: 2_600, kind: 'movie', id: '12', cached: false },
    ]);
  });

  it('a newer list replaces the older one; a failed one ends nothing', async () => {
    const t = setup();
    const first = t.service.items('movie', '1');
    t.at(500);
    const second = t.service.items('movie', '2');
    t.asked[0]?.resolve('cache');
    t.asked[1]?.resolve('cache');
    await Promise.all([first, second]);
    t.at(700);
    t.timing.imageShown();
    expect(t.spans.filter((span) => span.type === 'first-posters')).toMatchObject([
      { id: '2', start: 500, end: 700, cached: true },
    ]);

    const failing = t.service.items('movie', '3');
    t.asked[2]?.reject(fail('PROVIDER_DOWN', 'load-category'));
    await expect(failing).rejects.toThrow();
    t.timing.imageShown();
    expect(t.spans.filter((span) => span.type === 'first-posters')).toHaveLength(1);
  });

  it('no image within 15 s: nothing (a channel list without logos)', async () => {
    const t = setup();
    const shown = t.service.items('live', '4');
    t.asked[0]?.resolve('network');
    await shown;
    t.at(FIRST_POSTERS_WAIT_MS + 1);
    t.timing.imageShown();
    t.at(FIRST_POSTERS_WAIT_MS + 2);
    t.timing.imageShown();
    expect(t.spans.filter((span) => span.type === 'first-posters')).toEqual([]);
  });

  it('with no frame given, the list ends at once', async () => {
    const records: PerfSpan[] = [];
    const timing = createCatalogueTiming({
      diagnostics: { recordSpan: (span) => records.push(span), recordError: () => undefined },
      clock: { monotonic: () => 0 },
    });
    const service = timing.wrap({
      categories: () => Promise.reject(new Error('unused')),
      items: () => Promise.resolve({ data: [], fetchedAt: 0, stale: false, origin: 'cache' }),
      movieDetail: () => Promise.reject(new Error('unused')),
      seriesDetail: () => Promise.reject(new Error('unused')),
      nowNext: () => Promise.resolve(new Map()),
      onRevalidated: () => () => undefined,
    });
    await service.items('series', '8');
    await flush();
    expect(records).toMatchObject([{ type: 'category-open', kind: 'series', id: '8' }]);
  });
});
