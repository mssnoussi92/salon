// What is kept of the actors goes when the process needs the room (UI-23, A3; DESIGN.md §12): that the
// index's module says so to `people`, at a build's start and end and where the film database asks for
// it. What `people` then does is tested beside it. A real build, of invented titles.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IndexStatus } from '@salon/core/ports';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config.ts';
import { ask, STAGING_ENV, testApp } from '../../test-support.ts';
import type { People } from '../people/people.ts';
import type { FilmDatabaseDeps } from '../tmdb/index.ts';
import { FILMS, startLists, type Lists } from './build.test-support.ts';

/** What the module gave the film database. */
const given: { people?: FilmDatabaseDeps['people'] } = {};
vi.mock(import('../tmdb/index.ts'), async (original) => {
  const real = await original();
  return {
    ...real,
    createFilmDatabase: (deps) => {
      given.people = deps.people;
      return real.createFilmDatabase(deps);
    },
  };
});
vi.mock(import('node:worker_threads'), async (original) => {
  const { withReleaseWorker } = await import('./release-worker.test-support.ts');
  return withReleaseWorker(await original());
});

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 20_000, interval: 200 };
const undo: (() => unknown)[] = [];
let noted: string[];
beforeEach(() => {
  noted = [];
});
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

async function start(lists: Lists) {
  const folder = mkdtempSync(join(tmpdir(), 'salon-people-room-'));
  undo.push(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  const panel = await startLists({
    ...lists,
    get_live_categories: (res) => {
      // The worker asks the provider: the memory was emptied before.
      noted.push('the build asks');
      res.end('[]');
    },
  });
  undo.push(panel.close);
  const note = (what: string) => (): void => void noted.push(what);
  const people: People = {
    isOn: () => false,
    castOf: () => Promise.reject(new Error('nobody asks')),
    personOf: () => Promise.reject(new Error('nobody asks')),
    photoOf: () => Promise.reject(new Error('nobody asks')),
    ...{ makeRoom: note('room'), buildStarts: note('starts'), buildEnds: note('ends') },
    ...{ stretchStarts: note('a stretch starts'), stretchEnds: note('it ends') },
    ...{ close: () => undefined, bytes: () => 0 },
  };
  const config = loadConfig({ ...STAGING_ENV, SALON_INSTANCE: 'dev', SALON_INDEX_DIR: folder });
  const { app } = await testApp({ config, people });
  undo.push(() => app.close());
  await app.ready();
  const post = (path: string, payload: object) =>
    ask(app, {
      ...{ method: 'POST', url: `/api/v1/index/builds${path}`, payload },
      headers: { 'content-type': 'application/json' },
    });
  const answer = await post('', {
    ...{ type: 'xtream', config: { baseUrl: `http://127.0.0.1:${String(panel.port)}` } },
    secrets: { username: 'USER', password: 'PASS' },
  });
  const { indexId } = answer.json<IndexStatus>();
  const state = async () =>
    (await ask(app, { url: `/api/v1/index/${indexId}` })).json<IndexStatus>().state;
  return { state, cancel: () => post(`/${indexId}/cancel`, {}) };
}

it('a build that is made', async () => {
  const { state } = await start(FILMS);
  await expect.poll(state, SOON).toBe('ready');
  expect(noted).toEqual(['starts', 'the build asks', 'ends']);
});

it('a build that fails', async () => {
  const { state } = await start({ ...FILMS, get_vod_streams: (res) => res.writeHead(401).end() });
  await expect.poll(state, SOON).toBe('failed');
  expect([noted[0], noted.at(-1)]).toEqual(['starts', 'ends']);
});

it('a build that somebody stops', async () => {
  const { cancel } = await start({ ...FILMS, get_vod_streams: () => undefined });
  await expect.poll(() => noted, SOON).toContain('the build asks');
  expect(noted).not.toContain('ends');
  await cancel();
  await expect.poll(() => noted.at(-1), SOON).toBe('ends');
});

it('the film database tells the same one of its stretches, and of each file', async () => {
  await start(FILMS);
  given.people?.stretchStarts();
  given.people?.makeRoom();
  given.people?.stretchEnds();
  expect(noted.filter((what) => /stretch|room|it ends/.test(what))).toEqual([
    'a stretch starts',
    'room',
    'it ends',
  ]);
});
