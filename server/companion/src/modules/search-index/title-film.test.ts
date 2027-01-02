// The four bytes for a provider's ID in an index file (UI-23; DESIGN.md §5). What they find in a file is in
// fill-file.test.ts.
import { expect, it } from 'vitest';
import { idHash } from './title-film.ts';

it('a plain number is itself, anything else its CRC-32: a file on the server has these', () => {
  expect(['1', '734512', '4294967295'].map(idHash)).toEqual([1, 734_512, 4_294_967_295]);
  expect(['4294967296', '0734512', '', 'x1'].map(idHash)).toEqual([
    ...[3_267_533_297, 2_576_519_632, 0, 4_158_775_611],
  ]);
});
