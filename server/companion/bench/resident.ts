// Holds an index in the memory of a running companion (CMP-03a), for the benchmark: no route does it
// before the search (CMP-03b), whose first request will then take this file's place. It is loaded
// into the companion with `--import`, opens a file as the companion will, and speaks to the benchmark
// over the process's own channel.
import { openIndexFile, type OpenIndex } from '../src/modules/search-index/index-file.ts';

export type Opened = { readonly titles: number; readonly ms: number } | { readonly error: string };

/** At most one (ADR-0011 §6). */
let resident: OpenIndex | undefined;

async function open(path: string): Promise<Opened> {
  resident = undefined;
  const from = performance.now();
  const opened = await openIndexFile(path);
  if (!opened.ok) return { error: opened.error };
  resident = opened.value;
  const { live, movie, series } = resident.header.counts;
  return { titles: live + movie + series, ms: performance.now() - from };
}

process.on('message', (path: string) => {
  void open(path).then((reply) => process.send?.(reply));
});
