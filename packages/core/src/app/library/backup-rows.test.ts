// The slices an export and an import work in (US-41): the page gets its turn every 50 ms, in order,
// and nothing waits while there is time left.
import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '../../ports/index.ts';
import { BACKUP_ROWS } from '../../schemas/index.ts';
import { inSlices, readRows } from './backup-rows.ts';
import { LIBRARY } from './library.test-support.ts';

/** A clock the work moves; `after` is the page’s turn. */
function busyClock() {
  let at = 0;
  const after = vi.fn<Clock['after']>((_ms, fn) => {
    void Promise.resolve().then(fn);
    return () => undefined;
  });
  const clock: Clock = { now: () => at, monotonic: () => at, after };
  return { clock, after, spend: (ms: number) => (at += ms) };
}

describe('inSlices', () => {
  it('lets the page draw every 50 ms, over every list it is given', async () => {
    const { clock, after, spend } = busyClock();
    const each = inSlices(clock);
    const seen: number[] = [];
    const work = (row: number): void => {
      seen.push(row);
      spend(20);
    };
    await each([1, 2, 3], work);
    expect(after).not.toHaveBeenCalled();
    // 60 ms so far: the next list starts with a turn, then has three rows to a slice.
    await each([4, 5, 6, 7], work);
    expect(after).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('stops at a row that throws', async () => {
    const { clock } = busyClock();
    const fn = vi.fn((row: number) => {
      if (row === 2) throw new Error('refused');
    });
    await expect(inSlices(clock)([1, 2, 3], fn)).rejects.toThrow('refused');
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

it('readRows: the rows as the schema gives them, the wrong ones by place and field', async () => {
  const prefs = { libraryKey: LIBRARY, updatedAt: 1 };
  const wrong = vi.fn();
  const rows = [prefs, { ...prefs, deletedAt: 2 }, { ...prefs, updatedAt: 'x' }, null];
  const each = inSlices(busyClock().clock);
  expect(await readRows(each, BACKUP_ROWS.sourcePrefs, rows, wrong)).toEqual([
    { ...prefs, sort: {} },
  ]);
  expect(wrong.mock.calls).toEqual([
    [2, ['updatedAt']],
    [3, ['']],
  ]);
});
