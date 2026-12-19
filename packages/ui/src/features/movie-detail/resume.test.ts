// Resume points (US-40 AC2, AC4) over CORE-11b's real LibraryService and fixture progress records:
// CORE-09a's edges, the store following the library (a position saved, a removal, the host read
// late), and "Remove from Continue watching" with its toasts. Placeholders only.
import { itemKeyOf, type Progress } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { ACCOUNT, settle, testLibrary } from '../browse/test-support.tsx';
import { removeFromContinue, resumePoint, resumePointOf, samePoint } from './resume.ts';

const key = (id: string) => itemKeyOf(ACCOUNT.libraryKey, 'movie', id);

/** A film's record as the repository keeps it: `positionSec` of `durationSec` (omitted: unknown). */
function played(id: string, positionSec: number, durationSec?: number, watched = false): Progress {
  return {
    itemKey: key(id),
    libraryKey: ACCOUNT.libraryKey,
    kind: 'movie',
    positionSec,
    ...(durationSec === undefined ? {} : { durationSec }),
    snapshot: { title: `Film ${id}` },
    watched,
    updatedAt: 1,
  };
}

/** A context with the library and a toast that records its words (the key, as `t` gives it). */
function contextWith(library: AppContext['services']['library']) {
  const toasts: string[] = [];
  const ctx = {
    services: library === undefined ? {} : { library },
    overlays: {
      showToast: vi.fn(({ text }: { text: string }) => {
        toasts.push(text);
        return () => undefined;
      }),
    },
    i18n: { translator: writable({ t: (k: string) => k }) },
  } as unknown as AppContext;
  return { ctx, toasts };
}

describe('resumePointOf (CORE-09a, US-40 AC2)', () => {
  it('offers a point after 60 s and under 95 %, with the facts the progress line says', async () => {
    const library = testLibrary({
      progress: [
        played('1', 60, 6000),
        played('2', 61, 6000),
        played('3', 2530, 6120),
        played('4', 5640, 6000),
        played('5', 5700, 6000),
        played('6', 300, 6000, true),
        played('7', 900),
      ],
    });
    await library.service.ready();
    const point = (id: string) => resumePointOf(library.service, key(id));
    expect(point('1')).toBeNull(); // 60 s: not started
    expect(point('2')).toEqual({ atSec: 61, durationSec: 6000, leftMs: 5939_000 });
    expect(point('3')).toEqual({ atSec: 2530, durationSec: 6120, leftMs: 3590_000 });
    expect(point('4')?.atSec).toBe(5640); // 94 %: still in progress
    expect(point('5')).toBeNull(); // 95 %: watched
    expect(point('6')).toBeNull(); // the end was reached
    expect(point('7')).toEqual({ atSec: 900 }); // no duration: Resume, but no line
    expect(point('8')).toBeNull(); // no record
  });

  it('the duration of the saved details when the record has none', async () => {
    const record = { ...played('1', 600), snapshot: { title: 'Film 1', durationSec: 3000 } };
    const library = testLibrary({ progress: [record] });
    await library.service.ready();
    expect(resumePointOf(library.service, key('1'))).toEqual({
      atSec: 600,
      durationSec: 3000,
      leftMs: 2400_000,
    });
  });

  it('samePoint compares the position and the duration', () => {
    expect(samePoint(null, null)).toBe(true);
    expect(samePoint({ atSec: 1 }, null)).toBe(false);
    expect(samePoint({ atSec: 1, durationSec: 2 }, { atSec: 1, durationSec: 2, leftMs: 1 })).toBe(
      true,
    );
    expect(samePoint({ atSec: 1 }, { atSec: 2 })).toBe(false);
  });
});

describe('the resume point store', () => {
  it('follows the host read late, a position saved and a removal', async () => {
    const library = testLibrary({ progress: [played('1', 600, 6000)], hold: true });
    const active = writable<typeof ACCOUNT | null>(ACCOUNT);
    const store = resumePoint(library.service, [active], () =>
      active.get() === null ? null : key('1'),
    );
    const seen: (number | null)[] = [];
    const stop = store.subscribe((point) => seen.push(point?.atSec ?? null));
    expect(store.get()).toBeNull(); // the library is still being read (a reload)
    await library.release();
    expect(store.get()?.atSec).toBe(600);
    library.service.recordProgress({
      itemKey: key('1'),
      libraryKey: ACCOUNT.libraryKey,
      kind: 'movie',
      positionSec: 1200,
      durationSec: 6000,
      snapshot: { title: 'Film 1' },
    });
    expect(store.get()?.atSec).toBe(1200);
    active.set(null);
    expect(store.get()).toBeNull();
    active.set(ACCOUNT);
    await library.service.removeProgress(key('1'));
    expect(store.get()).toBeNull();
    // A listener runs at each change only (the store's subscribe calls nothing at once).
    expect(seen).toEqual([600, 1200, null, 1200, null]);
    stop();
  });

  it('is null for good without a library', () => {
    const store = resumePoint(undefined, [], () => key('1'));
    expect(store.get()).toBeNull();
  });
});

describe('removeFromContinue (US-40 AC4)', () => {
  it('removes every key, then one toast says so', async () => {
    const library = testLibrary({ progress: [played('1', 600, 6000), played('2', 900, 6000)] });
    await library.service.ready();
    const { ctx, toasts } = contextWith(library.service);
    await expect(removeFromContinue(ctx, [key('1'), key('2')])).resolves.toBe(true);
    expect(library.service.progressOf(key('1'))).toBeUndefined();
    expect(library.service.progressOf(key('2'))).toBeUndefined();
    expect(library.service.continueWatching.get()).toEqual([]);
    expect(toasts).toEqual(['movie.continue.removed']);
  });

  it('a failed write says so, and the library has put the record back', async () => {
    const library = testLibrary({ progress: [played('1', 600, 6000)] });
    await library.service.ready();
    library.failWrites(true);
    const { ctx, toasts } = contextWith(library.service);
    await expect(removeFromContinue(ctx, [key('1')])).resolves.toBe(false);
    await settle();
    expect(library.service.resumeAt(key('1'))).toBe(600);
    expect(toasts).toEqual(['movie.continue.failed']);
  });

  it('nothing to remove, or no library: nothing happens', async () => {
    const library = testLibrary();
    const { ctx, toasts } = contextWith(library.service);
    await expect(removeFromContinue(ctx, [])).resolves.toBe(false);
    const none = contextWith(undefined);
    await expect(removeFromContinue(none.ctx, [key('1')])).resolves.toBe(false);
    expect([...toasts, ...none.toasts]).toEqual([]);
  });
});
