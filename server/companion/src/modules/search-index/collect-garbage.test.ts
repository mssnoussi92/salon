// The engine's collector, asked for (CMP-03b, CHORE-CMP-20; DESIGN.md §12): both are flags and options
// of V8 that a Node update could change.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('collects a list that nobody holds, and gives its memory back to the system when asked to', async () => {
  // A process of its own: this one's memory moves with the other tests.
  const module = JSON.stringify(new URL('./collect-garbage.ts', import.meta.url));
  const program = `
    import { collectGarbage, giveMemoryBack } from ${module};
    const { heapUsed, rss } = process.memoryUsage();
    const text = JSON.stringify(Array.from({ length: 200_000 }, (_, at) => ({ at, more: [at] })));
    let list = JSON.parse(text);
    const now = () => {
      const memory = process.memoryUsage();
      return [memory.heapUsed - heapUsed, memory.rss - rss].map((bytes) => bytes / 1024 / 1024);
    };
    const full = now();
    list = undefined;
    collectGarbage();
    const collected = now();
    giveMemoryBack();
    console.log(JSON.stringify({ full, collected, back: now() }), text.length);`;
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--input-type=module',
    '--eval',
    program,
  ]);
  type Memory = [heapMb: number, processMb: number];
  const { full, collected, back } = JSON.parse(stdout.slice(0, stdout.lastIndexOf('}') + 1)) as {
    readonly full: Memory;
    readonly collected: Memory;
    readonly back: Memory;
  };
  expect(full[0] - collected[0]).toBeGreaterThan(10);
  expect(collected[1] - back[1]).toBeGreaterThan(10);
}, 60_000);
