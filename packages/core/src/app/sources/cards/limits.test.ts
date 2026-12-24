// The numbers of a join on the devices there are (CORE-20; DESIGN.md §3).
import { expect, it } from 'vitest';
import { CAPABILITY_TABLE } from '../../../capabilities/index.ts';
import { maxCopiesOf } from './limits.ts';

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
