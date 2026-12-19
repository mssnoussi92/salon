// The engine's keys for a virtual list (UI-04 design; DESIGN.md §9).
import { describe, expect, it } from 'vitest';
import { listKeys } from './keys.ts';

interface Row {
  readonly id: string;
}

const rows = (...ids: string[]): Row[] => ids.map((id) => ({ id }));

describe('listKeys', () => {
  it('gives the key at a position, and undefined outside the list', () => {
    const keys = listKeys(rows('a', 'b', 'c'), (row) => row.id);
    expect(keys.at(1)).toBe('b');
    expect(keys.at(3)).toBeUndefined();
    expect(keys.at(-1)).toBeUndefined();
  });

  it('finds where a key is now, -1 when the item is gone, the first index for a repeated key', () => {
    const keys = listKeys(rows('a', 'b', 'a'), (row) => row.id);
    expect(keys.indexOf('b')).toBe(1);
    expect(keys.indexOf('a')).toBe(0);
    expect(keys.indexOf('z')).toBe(-1);
  });

  it('builds its key map once, on the first indexOf only', () => {
    let calls = 0;
    const keys = listKeys(rows('a', 'b', 'c', 'd'), (row) => {
      calls += 1;
      return row.id;
    });
    expect(calls).toBe(0);
    keys.indexOf('c');
    keys.indexOf('d');
    expect(calls).toBe(4);
  });
});
