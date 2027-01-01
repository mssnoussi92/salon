// A stretch in its real worker (CMP-06; US-73 AC2; docs/briefs/CMP-06.md §7): what leaves this machine,
// how it is stopped, and what is left of it. TMDB is a stand-in on loopback, over TLS. The films, the
// numbers and the key are invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { IndexId, ItemSummary } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../search-index/clock.ts';
import { category, item, putIndex } from '../search-index/index.test-support.ts';
import { indexFileOf, openIndexFile } from '../search-index/index-file.ts';
import { createIndexFiles } from '../search-index/index-files.ts';
import type { IndexFiles } from '../search-index/types.ts';
import { createStartStretch, STOP_MS } from './run-stretch.ts';
import {
  mockTmdb,
  startMockTmdb,
  testClock,
  TOKEN,
  type Invented,
  type MockServer,
} from './tmdb.test-support.ts';

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 30_000 };
const A = 'a'.repeat(32) as IndexId;
const YEAR = new Date().getFullYear();

let base: string;
let dir: string;
let cacheFile: string;
let files: IndexFiles;
const undo: (() => unknown)[] = [];
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-run-stretch-'));
  dir = join(base, 'index');
  cacheFile = join(base, 'tmdb', 'titles.bin');
  for (const folder of ['index', 'tmdb']) mkdirSync(join(base, folder));
  files = createIndexFiles({ dir, budgetBytes: 1024 ** 3, now: Date.now });
});
afterEach(async () => {
  for (const back of undo.splice(0).reverse()) await back();
  rmSync(base, { recursive: true, force: true });
});

const FILMS: readonly Invented[] = [1, 2].map((at) => ({
  id: 2_000_000_000 + at,
  original: `Larkhollow Part ${String(at)}`,
  date: `${String(YEAR)}-01-02`,
  genres: [28],
  average: 7.2,
  votes: 300,
}));
const titles: readonly ItemSummary[] = [
  item('movie', '1', 'Larkhollow Part 1', {
    ...{ tmdbId: 2_000_000_001, year: YEAR, addedAt: 2 },
    image: 'http://images.example/PICTURE.jpg',
  }),
  item('movie', '2', 'Larkhollow Part 2', { year: YEAR, addedAt: 1 }),
];
const LISTS = [{ ...category('movie', '1', ['en']), name: 'LIST-NAME' }];

/** The real worker's program, whose client asks this server in the place of the real one. */
async function worker(answer: RequestListener): Promise<{ server: MockServer; file: URL }> {
  const server = await startMockTmdb(answer);
  undo.push(server.close);
  const { host, port, ca } = server.agent.options;
  const program = new URL('./work-stretch.ts', import.meta.url).href;
  const path = join(base, 'worker.mjs');
  writeFileSync(
    path,
    `import { Agent } from 'node:https';
import { workStretch } from ${JSON.stringify(program)};
const agent = new Agent({ keepAlive: true, maxSockets: 1, ...${JSON.stringify({ host, port, ca })} });
await workStretch(agent);`,
  );
  return { server, file: pathToFileURL(path) };
}
const answering =
  (all: readonly Invented[]): RequestListener =>
  (req, res) => {
    const { status, body } = mockTmdb(all)(req.url ?? '');
    res.writeHead(status).end(JSON.stringify(body));
  };

const order = () => ({
  ...{ dir, cacheFile, indexes: [A], checkGenres: false, failed: [], failuresInRow: 0 },
  waitsInRow: 0,
  token: TOKEN as string | undefined,
});

async function genresInFile(): Promise<number[]> {
  const index = await openIndexFile(indexFileOf(dir, A));
  if (!index.ok || index.value.facts === undefined) throw new Error('no index');
  return [...index.value.facts.genres];
}

describe('a stretch in its worker', () => {
  it('asks with a title, its year or its number, a language and the key; the file is filled', async () => {
    await putIndex(files, A, titles, { categories: LISTS });
    const { server, file } = await worker(answering(FILMS));
    const start = createStartStretch({ clock: systemClock, files, worker: file });
    const end = await start(order()).ended;
    expect(end).toMatchObject({ why: 'done', counts: { asked: 2, matched: 2, written: 1 } });
    // In its place when the end is told.
    expect((await genresInFile()).every((genres) => genres > 0)).toBe(true);
    expect(files.get(A)?.filledAt).toBeGreaterThan(0);

    // The whole of what left: the two addresses, and each header.
    expect(server.asked).toEqual([
      'GET /3/movie/2000000001?append_to_response=translations',
      `GET /3/search/movie?query=Larkhollow+Part+2&primary_release_year=${String(YEAR)}&language=en-US`,
    ]);
    for (const headers of server.headers) {
      const { connection, host, ...others } = headers;
      expect([connection, host]).toEqual(['keep-alive', 'api.themoviedb.org']);
      expect(others).toEqual({
        accept: 'application/json',
        'accept-encoding': 'gzip',
        authorization: `Bearer ${TOKEN}`,
        'user-agent': 'Salon',
      });
    }
    // And of what is told here for the log: no title, no key.
    expect(JSON.stringify(end)).not.toMatch(/Larkhollow|KEY-PART|LIST-NAME/);
  });

  it('without a key it asks nothing', async () => {
    await putIndex(files, A, titles);
    const { server, file } = await worker(answering(FILMS));
    const start = createStartStretch({ clock: systemClock, files, worker: file });
    const { ended } = start({ ...order(), token: undefined });
    expect(await ended).toMatchObject({ why: 'done', counts: { asked: 0, requests: 0 } });
    expect(server.asked).toEqual([]);
  });

  it('told to stop, it saves what it has and is gone at once, an answer under way or not', async () => {
    await putIndex(files, A, titles, { categories: LISTS });
    // The second one never answers.
    const { server, file } = await worker((req, res) => {
      if (server.asked.length === 1) answering(FILMS)(req, res);
    });
    const start = createStartStretch({ clock: systemClock, files, worker: file });
    const running = start(order());
    await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
    const from = performance.now();
    running.stop();
    expect(await running.ended).toMatchObject({ why: 'stopped', counts: { asked: 1, failed: 0 } });
    expect(performance.now() - from).toBeLessThan(STOP_MS);
    const { ended } = start({ ...order(), token: undefined });
    expect(await ended).toMatchObject({ counts: { filled: 1 } });
  });

  it('one that doesn’t listen is ended after 3 s, one that fails too: neither says why', async () => {
    const path = join(base, 'other.mjs');
    writeFileSync(path, 'for (;;);');
    const clock = testClock();
    const start = createStartStretch({ clock, files, worker: pathToFileURL(path) });
    const deaf = start(order());
    deaf.stop();
    clock.pass(STOP_MS);
    expect(await deaf.ended).toBe('broken-off');
    writeFileSync(path, `throw new Error('KEY-PART');`);
    expect(await start(order()).ended).toBe('broken-off');
    expect(clock.waiting()).toBe(0);
  });

  it('a broken file is removed, and one that the disk refuses is left', async () => {
    await putIndex(files, A, titles);
    writeFileSync(indexFileOf(dir, A), 'cut');
    const start = createStartStretch({ clock: systemClock, files });
    const without = { ...order(), token: undefined };
    expect(await start(without).ended).toMatchObject({ why: 'done' });
    expect(files.get(A)).toBeUndefined();

    await putIndex(files, A, titles);
    rmSync(indexFileOf(dir, A));
    expect(await start(without).ended).toMatchObject({ why: 'done' });
    expect(files.get(A)).toBeDefined();
  });

  it('does nothing with a heap that nobody bounded', async () => {
    // No order: with one, it would say something else than this.
    const worker = new Worker(new URL('./tmdb-worker.ts', import.meta.url), { env: {} });
    const said: unknown[] = [];
    worker.on('message', (message) => said.push(message));
    await new Promise((resolve) => worker.once('exit', resolve));
    expect(said).toEqual([{ type: 'unbounded' }]);
  });
});
