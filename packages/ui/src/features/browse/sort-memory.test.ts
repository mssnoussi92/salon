// The sort memory (US-26 AC3, US-32): per kind and host, read once per host, a choice applied at
// once and written alone, one write at a time (across Movies and Series), keeping the host's other
// choices.
import { libraryKeyOf, sourceKeyOf, type LibraryKey, type SourcePrefs } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createSortMemory } from './sort-memory.ts';
import type { SourcePrefsStore } from './types.ts';

const host = (name: string): LibraryKey =>
  libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host: name, port: 8080 }));
const ONE = host('provider.example');
const TWO = host('other.provider.example');
const clock = { now: () => 42 };
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function store(records: Map<LibraryKey, SourcePrefs>) {
  return {
    sourcePrefs: vi.fn((key: LibraryKey) => Promise.resolve(records.get(key))),
    setSourcePrefs: vi.fn((prefs: SourcePrefs) => {
      records.set(prefs.libraryKey, prefs);
      return Promise.resolve();
    }),
  } satisfies SourcePrefsStore;
}

describe('createSortMemory', () => {
  it('reads the host’s choice once, drops orders it doesn’t know, and follows the host', async () => {
    const records = new Map<LibraryKey, SourcePrefs>([
      [
        ONE,
        {
          libraryKey: ONE,
          sort: { movie: 'rating', series: 'newest' as never },
          showAdult: false,
          updatedAt: 1,
        },
      ],
    ]);
    const prefs = store(records);
    const active = writable<{ libraryKey: LibraryKey } | null>({ libraryKey: ONE });
    const memory = createSortMemory({ active, prefs, clock });
    const movies = memory.order('movie');
    expect(movies.get()).toBe('provider');
    await flush();
    expect(movies.get()).toBe('rating');
    expect(memory.order('series').get()).toBe('provider');
    expect(prefs.sourcePrefs).toHaveBeenCalledOnce();

    active.set({ libraryKey: TWO });
    const other = memory.order('movie');
    expect(other.get()).toBe('provider');
    await flush();
    expect(other.get()).toBe('provider');
    expect(prefs.sourcePrefs).toHaveBeenLastCalledWith(TWO);
  });

  it('a choice applies at once and is written with the host’s other choices kept', async () => {
    const records = new Map<LibraryKey, SourcePrefs>([
      [
        ONE,
        {
          libraryKey: ONE,
          sort: { live: 'a-z' },
          showAdult: true,
          contentLanguages: { fr: false, ar: true, en: false, sub: true },
          updatedAt: 1,
        },
      ],
    ]);
    const prefs = store(records);
    const memory = createSortMemory({ active: writable({ libraryKey: ONE }), prefs, clock });
    const movies = memory.order('movie');
    const writing = memory.choose('movie', 'added');
    expect(movies.get()).toBe('added');
    await writing;
    expect(records.get(ONE)).toEqual({
      libraryKey: ONE,
      sort: { live: 'a-z', movie: 'added' },
      showAdult: true,
      contentLanguages: { fr: false, ar: true, en: false, sub: true },
      updatedAt: 42,
    });
  });

  it('a choice made before the stored one is read wins over it', async () => {
    let answer!: (prefs: SourcePrefs | undefined) => void;
    const prefs: SourcePrefsStore = {
      sourcePrefs: vi
        .fn<SourcePrefsStore['sourcePrefs']>()
        .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
        .mockResolvedValue(undefined),
      setSourcePrefs: vi.fn(() => Promise.resolve()),
    };
    const memory = createSortMemory({ active: writable({ libraryKey: ONE }), prefs, clock });
    const movies = memory.order('movie');
    await memory.choose('movie', 'a-z');
    answer({ libraryKey: ONE, sort: { movie: 'rating' }, showAdult: false, updatedAt: 1 });
    await flush();
    expect(movies.get()).toBe('a-z');
  });

  it('writes one at a time, in order; a failed write rejects and the next still runs', async () => {
    const records = new Map<LibraryKey, SourcePrefs>();
    const prefs = store(records);
    prefs.setSourcePrefs.mockRejectedValueOnce(new Error('the store is full'));
    const memory = createSortMemory({ active: writable({ libraryKey: ONE }), prefs, clock });
    const first = memory.choose('movie', 'a-z');
    const second = memory.choose('series', 'rating');
    await expect(first).rejects.toThrow('the store is full');
    await second;
    expect(records.get(ONE)?.sort).toEqual({ series: 'rating' });
    expect(memory.order('movie').get()).toBe('a-z');
  });

  it('Movies and Series each have a memory over the one store: their writes queue, so both are kept (US-32)', async () => {
    const records = new Map<LibraryKey, SourcePrefs>();
    const prefs = store(records);
    const active = writable({ libraryKey: ONE });
    const movies = createSortMemory({ active, prefs, clock });
    const series = createSortMemory({ active, prefs, clock });
    await Promise.all([movies.choose('movie', 'a-z'), series.choose('series', 'rating')]);
    expect(records.get(ONE)?.sort).toEqual({ movie: 'a-z', series: 'rating' });
    // A failed write in one section doesn't stop the other's next one.
    prefs.setSourcePrefs.mockRejectedValueOnce(new Error('the store is full'));
    const failed = series.choose('series', 'added');
    const next = movies.choose('movie', 'added');
    await expect(failed).rejects.toThrow('the store is full');
    await next;
    expect(records.get(ONE)?.sort).toEqual({ movie: 'added', series: 'rating' });
  });

  it('without a store or an account, a choice lasts for the page', async () => {
    const memory = createSortMemory({ active: writable({ libraryKey: ONE }), clock });
    await memory.choose('movie', 'rating');
    expect(memory.order('movie').get()).toBe('rating');
    const prefs = store(new Map());
    const signedOut = createSortMemory({ active: writable(null), prefs, clock });
    await signedOut.choose('movie', 'a-z');
    expect(signedOut.order('movie').get()).toBe('a-z');
    expect(prefs.sourcePrefs).not.toHaveBeenCalled();
    expect(prefs.setSourcePrefs).not.toHaveBeenCalled();
  });

  it('an unreadable store leaves Provider order', async () => {
    const prefs: SourcePrefsStore = {
      sourcePrefs: () => Promise.reject(new Error('closed')),
      setSourcePrefs: () => Promise.resolve(),
    };
    const memory = createSortMemory({ active: writable({ libraryKey: ONE }), prefs, clock });
    const movies = memory.order('movie');
    await flush();
    expect(movies.get()).toBe('provider');
  });

  it('an import into the host reads its sorts again, after the writes asked for (US-41)', async () => {
    const records = new Map<LibraryKey, SourcePrefs>();
    const base = store(records);
    let tell!: Parameters<NonNullable<SourcePrefsStore['onStored']>>[0];
    const prefs: SourcePrefsStore = { ...base, onStored: (listener) => (tell = listener) };
    const memory = createSortMemory({ active: writable({ libraryKey: ONE }), prefs, clock });
    const movies = memory.order('movie');
    const choosing = memory.choose('movie', 'a-z');
    // The write lands first; the file's newer sort then replaces it.
    base.setSourcePrefs.mockImplementationOnce(() => {
      records.set(ONE, {
        libraryKey: ONE,
        sort: { movie: 'rating' },
        showAdult: false,
        updatedAt: 50,
      });
      return Promise.resolve();
    });
    tell({ libraryKey: ONE, imported: true });
    await choosing;
    await flush();
    expect(movies.get()).toBe('rating');

    const reads = base.sourcePrefs.mock.calls.length;
    tell({ libraryKey: TWO, imported: true });
    tell({ libraryKey: ONE });
    await flush();
    expect(base.sourcePrefs).toHaveBeenCalledTimes(reads);
  });
});
