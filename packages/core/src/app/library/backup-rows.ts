// The records of an export file, both ways (US-41): each through its schema, in slices. A whole
// household's file takes a TV many seconds, and the main thread is the one that draws: every 50 ms
// it gets its turn. Not inside a transaction, which closes when nothing is pending there.
import type * as v from 'valibot';
import type { Clock } from '../../ports/index.ts';
import { parseWith } from '../../schemas/index.ts';

const SLICE_MS = 50;

/** Calls `fn` with each of `rows` in order, letting the page draw between two slices. */
export type EachRow = <T>(rows: readonly T[], fn: (row: T, index: number) => void) => Promise<void>;

export function inSlices(clock: Clock): EachRow {
  let since = clock.monotonic();
  return async (rows, fn) => {
    for (const [index, row] of rows.entries()) {
      if (clock.monotonic() - since >= SLICE_MS) {
        await new Promise<void>((resolve) => clock.after(0, resolve));
        since = clock.monotonic();
      }
      fn(row, index);
    }
  };
}

/** The rows as `schema` gives them: one marked deleted is left out, a wrong one told to `wrong`. */
export async function readRows<T>(
  each: EachRow,
  schema: v.GenericSchema<unknown, T | null>,
  rows: readonly unknown[],
  wrong: (index: number, fields: readonly string[]) => void,
): Promise<T[]> {
  const out: T[] = [];
  await each(rows, (row, index) => {
    const parsed = parseWith(schema, row);
    if (!parsed.ok) wrong(index, parsed.error);
    else if (parsed.value !== null) out.push(parsed.value);
  });
  return out;
}
