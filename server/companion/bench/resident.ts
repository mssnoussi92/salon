// Holds an index in the memory of a running companion (CMP-03a), for the benchmark: no route does it
// before the search (CMP-03b), whose first request will then take this file's place. It is loaded
// into the companion with `--import`, and speaks to the benchmark over the process's own channel.
//
// It opens a file as the companion will, then searches it and reads the titles found: so what is
// measured is an index in use, and one that is there.
import { CATALOGUE_KINDS } from '@salon/core/domain';
import { openIndexFile, type OpenIndex } from '../src/modules/search-index/index-file.ts';

export type Opened =
  | { readonly titles: number; readonly ms: number; readonly found: number }
  | { readonly error: string };

/** At most one (ADR-0011 §6). */
let resident: OpenIndex | undefined;

async function open(path: string): Promise<Opened> {
  resident = undefined;
  const from = performance.now();
  const opened = await openIndexFile(path);
  if (!opened.ok) return { error: opened.error };
  const ms = performance.now() - from;
  resident = opened.value;
  const { live, movie, series } = resident.header.counts;
  const matches = resident.search({
    q: 'pa',
    kinds: CATALOGUE_KINDS,
    excludeCategoryIds: {},
    includeAdultItems: true,
    limitPerKind: 50,
  });
  const found = Object.values(matches).flat();
  const items = await resident.itemsAt(found.map(({ at }) => at));
  if (!items.ok) return { error: items.error };
  return { titles: live + movie + series, ms, found: items.value.length };
}

process.on('message', (path: string) => {
  void open(path).then((reply) => process.send?.(reply));
});
