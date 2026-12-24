// The numbers of a join on the devices there are (CORE-20; DESIGN.md §3).
import { expect, it } from 'vitest';
import { CAPABILITY_TABLE } from '../../../capabilities/index.ts';
import { CARD_LIMITS, maxCopiesOf } from './limits.ts';

it('holds 10,000 copies where a list has 12 MB at most, 20,000 where it has 32', () => {
  const most = new Map(
    CAPABILITY_TABLE.profiles.map(({ limits }) => [
      limits.maxCategoryBytes,
      maxCopiesOf(limits.maxCategoryBytes),
    ]),
  );
  expect([...most].sort(([a], [b]) => a - b)).toEqual([
    [12_000_000, 10_000],
    [32_000_000, 20_000],
  ]);
});

it('reads names in tasks a remote control doesn’t feel: 100 ms with the ten names that end one', () => {
  // Ten names take up to 50 ms just after a start, on Chromium 79 slowed 6 times (DESIGN.md §3).
  expect(CARD_LIMITS.sliceMs + 50).toBeLessThanOrEqual(100);
});
