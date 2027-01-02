// The index over HTTP, on the real worker, folder and guard (CMP-03a: DESIGN.md §2, §3, §10, §11; M1
// to M4, M6 to M12, M15, M17, M18, M21; CMP-03b: §12, S8 to S16; CMP-08: S18 to S20; CMP-05: P3 to P8; US-64: N1, and P6 of
// its route, whose other tests are in titles.test.ts). `dev`, whose guard lets it ask this machine: the
// panels are here. The rules that need days or a refusal are in builds.test.ts. Invented names only.
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIndexCalls } from '@salon/core/app';
import { createIndexPages } from '@salon/core/data';
import {
  CATALOGUE_KINDS,
  type ErrorCode,
  type IndexId,
  type ItemSummary,
} from '@salon/core/domain';
import type {
  CategoryItemsPage,
  HttpTransport,
  IndexStatus,
  SearchRequest,
  SearchResults,
  ShelvesRequest,
  TitlesPage,
  TitlesRequest,
} from '@salon/core/ports';
import { parseWith, SearchResultsSchema } from '@salon/core/schemas';
import { createXtreamProvider } from '@salon/core/sources/xtream';
import { startMockProvider } from '@salon/test-fixtures/mock-provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config.ts';
import {
  ask,
  limitOf,
  STAGING_ENV,
  TAILNET_CLIENT,
  testApp,
  type TestApp,
} from '../../test-support.ts';
import {
  actionsOf,
  film,
  FILMS,
  foundIn,
  startLists,
  textOfFile,
  type Lists,
} from './build.test-support.ts';
import { asFormat1, searchFor, withoutRules } from './index.test-support.ts';
import { indexFileOf, openIndexFile, partFileOf } from './index-file.ts';
import {
  BUILD_BODY_LIMIT,
  BUILDS_PER_MINUTE,
  PAGES_PER_MINUTE,
  SEARCH_BODY_LIMIT,
  SEARCHES_PER_MINUTE,
} from './module.ts';
import type { Panel } from './outbound.test-support.ts';
import { REST_MS, REUSE_MS } from './rules.ts';
import { DAY_MS, DAYS_FILE } from './server-days.ts';

vi.mock(import('node:worker_threads'), async (original) => {
  const { withReleaseWorker } = await import('./release-worker.test-support.ts');
  return withReleaseWorker(await original());
});

const LOGIN = { username: 'USERNAME-ONE', password: 'PASS word/é&1' };
/**
 * A look every 200 ms: the companion answers a device 300 times a minute, and a test has a minute.
 * At the default 50 ms, builds that took 15 s together on a busy machine used them up, and the next
 * look was refused: `undefined` for a step or a state (CHORE-FLAKE-17).
 */
const SOON = { timeout: 20_000, interval: 200 };
const hang = (): void => undefined;

vi.setConfig({ testTimeout: 60_000 });
const undo: (() => unknown)[] = [];
let folder: string;
/** Added to the time of every companion started by the test. */
let later: number;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-index-'));
  undo.push(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  later = 0;
});
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

/** What is in the folder, but for the servers' days (US-72), which stay when the indexes go. */
const filesIn = (dir: string): string[] => readdirSync(dir).filter((name) => name !== DAYS_FILE);

async function companion(env: Partial<Record<keyof typeof STAGING_ENV, string>> = {}) {
  const config = loadConfig({
    ...STAGING_ENV,
    SALON_INSTANCE: 'dev',
    SALON_INDEX_DIR: folder,
    ...env,
  });
  const test = await testApp({ config, now: () => Date.now() + later });
  undo.push(() => test.app.close());
  await test.app.ready();
  return test;
}

async function panelOf(lists: Lists): Promise<Panel & { readonly url: string }> {
  const panel = await startLists(lists);
  undo.push(panel.close);
  return { ...panel, url: `http://127.0.0.1:${panel.port}` };
}

const bodyFor = (baseUrl: string, secrets: object = LOGIN) => ({
  type: 'xtream',
  config: { baseUrl },
  secrets,
});
const post = ({ app }: TestApp, path: string, payload: object, from?: string) =>
  ask(app, {
    method: 'POST',
    url: `/api/v1/index/${path}`,
    headers: { 'content-type': 'application/json' },
    payload,
    ...(from === undefined ? {} : { from }),
  });
const build = (test: TestApp, baseUrl: string, secrets?: object) =>
  post(test, 'builds', bodyFor(baseUrl, secrets));
const cancel = (test: TestApp, indexId: string) => post(test, `builds/${indexId}/cancel`, {});
const search = (test: TestApp, indexId: string, request: object = searchFor('phare')) =>
  post(test, `${indexId}/search`, request);
const get = ({ app }: TestApp, path: string) => ask(app, { url: `/api/v1/index/${path}` });
const pageOf = (test: TestApp, category: string, offset: unknown = 0, limit: unknown = 500) =>
  get(test, `${category}/items?offset=${String(offset)}&limit=${String(limit)}`);
/** The status answered; a refusal fails with its own name (`429 {"error":"rate-limited"}`). */
const statusIn = ({ statusCode, body }: Awaited<ReturnType<typeof ask>>): IndexStatus => {
  if (statusCode >= 400) throw new Error(`refused: ${String(statusCode)} ${body}`);
  return JSON.parse(body) as IndexStatus;
};
const statusOf = async (test: TestApp, indexId: string): Promise<IndexStatus> =>
  statusIn(await get(test, indexId));
const healthOf = async ({ app }: TestApp): Promise<unknown> =>
  (await ask(app, { url: '/api/v1/health' })).json<{ counts: unknown }>().counts;

/** The device's transport, to this companion. */
const deviceOf = ({ app }: TestApp): Pick<HttpTransport, 'send'> => ({
  async send({ url, method, headers, body }) {
    const answer = await ask(app, {
      url,
      ...(method === 'POST' ? { method, payload: body as string } : {}),
      ...(headers === undefined ? {} : { headers: { ...headers } }),
    });
    return {
      status: answer.statusCode,
      finalUrl: url,
      text: () => Promise.resolve(answer.body),
    };
  },
});

/** Asks for a build and waits until it has ended. */
async function built(test: TestApp, baseUrl: string, secrets?: object): Promise<IndexStatus> {
  const { indexId } = statusIn(await build(test, baseUrl, secrets));
  await expect.poll(async () => (await statusOf(test, indexId)).state, SOON).not.toBe('building');
  return statusOf(test, indexId);
}

/** The names of the films found, or the refusal. */
async function namesIn(test: TestApp, indexId: string, more?: Partial<SearchRequest>) {
  const answer = await search(test, indexId, searchFor('phare', more));
  if (answer.statusCode !== 200) return answer.statusCode;
  return (answer.json<SearchResults>().groups.movie ?? []).map(({ name }) => name);
}

const ALL_FILMS: ShelvesRequest = {
  ...{ kind: 'movie', where: {}, excludeCategoryIds: [], includeAdultItems: false },
};
/** Every film, as a smart category without a condition asks for them. */
const titlesOf = (test: TestApp, indexId: string) => {
  const request: TitlesRequest = { ...ALL_FILMS, offset: 0, limit: 100 };
  return post(test, `${indexId}/titles`, request);
};

/** The companion's own lines about builds and searches. */
const linesOf = ({ lines }: TestApp) =>
  lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(({ module, msg }) => module === 'index' && msg !== 'request');

describe('a build', () => {
  it('M1 202 with the index ID at once, each step while it runs, then ready with its counts', async () => {
    let send = hang;
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: (res) => {
        send = () => res.end(JSON.stringify(FILMS.get_vod_streams));
      },
    });
    const test = await companion();
    const before = Date.now();
    const first = await build(test, url);
    expect(first.statusCode).toBe(202);
    expect(first.headers['cache-control']).toBe('no-store');
    const { indexId } = first.json<IndexStatus>();
    expect(first.json()).toEqual({
      indexId: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
      state: 'building',
      step: 'categories',
    });
    await expect.poll(async () => (await statusOf(test, indexId)).step, SOON).toBe('movie');
    expect(await healthOf(test)).toMatchObject({ indexes: 0, indexBuilds: 1 });
    // The step is said before the panel is asked.
    await expect.poll(() => send, SOON).not.toBe(hang);
    send();
    await expect.poll(async () => (await statusOf(test, indexId)).state, SOON).toBe('ready');

    const status = await statusOf(test, indexId);
    const counts = { live: 0, movie: 2, series: 0 };
    expect(status).toEqual({ indexId, state: 'ready', builtAt: status.builtAt, counts });
    expect(status.builtAt).toBeGreaterThanOrEqual(before);
    expect(await healthOf(test)).toMatchObject({ indexes: 1, indexBuilds: 0 });
    const file = await openIndexFile(indexFileOf(folder, indexId));
    expect(file.ok && file.value.header.counts).toEqual(counts);
    expect(filesIn(folder)).toEqual([`${indexId}.rows`]);
  });

  it('is what the device calls (CORE-01e), on the mock provider', async () => {
    const mock = await startMockProvider({ catalogue: 'a' });
    undo.push(() => mock.close());
    const calls = createIndexCalls({ http: deviceOf(await companion()), baseUrl: '/api/v1' });
    const account = { type: 'xtream', config: { baseUrl: mock.url }, secrets: mock.credentials };
    const { indexId, state } = await calls.ensure({ ...account, type: 'xtream' });
    expect(state).toBe('building');
    await expect.poll(async () => (await calls.status(indexId)).state, SOON).toBe('ready');
    await expect(calls.cancel(indexId)).resolves.toBeUndefined();
    expect(mock.counters().streamRequests).toBe(0);
  });

  it('M2 a second device that asks for the same account joins: the provider is asked once', async () => {
    const panel = await panelOf({ ...FILMS, get_vod_streams: hang });
    const test = await companion();
    const { indexId } = (await build(test, panel.url)).json<IndexStatus>();
    await expect.poll(async () => (await statusOf(test, indexId)).step, SOON).toBe('movie');
    // The same account, written as a person may type it.
    const same = bodyFor(`HTTP://127.0.0.1:${panel.port}/`);
    const second = await post(test, 'builds', same, TAILNET_CLIENT);
    expect(second.statusCode).toBe(202);
    expect(second.json()).toEqual({ indexId, state: 'building', step: 'movie' });
    expect(actionsOf(panel).filter((action) => action === 'get_vod_categories')).toHaveLength(1);
  });

  it('M3 another account gets 503 build-running with Retry-After, and nothing of it is kept', async () => {
    const test = await companion();
    const first = await panelOf({ get_live_categories: hang });
    await build(test, first.url);
    const other = await panelOf(FILMS);
    const answer = await build(test, other.url, { ...LOGIN, username: 'USERNAME-TWO' });
    expect(answer.statusCode).toBe(503);
    expect(answer.headers['retry-after']).toBe('15');
    expect(answer.json()).toEqual({ error: 'build-running' });
    expect(other.asked).toEqual([]);
    expect(filesIn(folder)).toHaveLength(1);
  });

  it('M4 an index of less than 6 h is ready, and the provider is not asked', async () => {
    const panel = await panelOf(FILMS);
    const test = await companion();
    const ready = await built(test, panel.url);
    const asked = panel.asked.length;
    later = REUSE_MS - 60_000;
    const again = await build(test, panel.url);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(ready);
    expect(panel.asked).toHaveLength(asked);
    // Past it a build starts, and the index can be searched all the while.
    later = REUSE_MS;
    const { builtAt, counts, indexId } = ready;
    const refresh = await build(test, panel.url);
    expect(refresh.statusCode).toBe(202);
    expect(refresh.json()).toMatchObject({ indexId, state: 'building', builtAt, counts });
  });
});

describe('cancel', () => {
  it('M6 204, the state is failed with no error, and the older index is still there', async () => {
    let isSlow = false;
    const films = FILMS.get_vod_streams;
    const panel = await panelOf({
      ...FILMS,
      get_vod_streams: (res) => (isSlow ? undefined : res.end(JSON.stringify(films))),
    });
    const test = await companion();
    const { indexId, builtAt, counts } = await built(test, panel.url);
    later = REUSE_MS;
    isSlow = true;
    await build(test, panel.url);
    await expect.poll(async () => (await statusOf(test, indexId)).step, SOON).toBe('movie');

    const answer = await cancel(test, indexId);
    expect([answer.statusCode, answer.body]).toEqual([204, '']);
    // At once: the answer comes when the build is gone.
    const failed = { indexId, state: 'failed', builtAt, counts };
    expect(await statusOf(test, indexId)).toEqual(failed);
    expect(filesIn(folder)).toEqual([`${indexId}.rows`]);
    await expect.poll(() => panel.connections().open, SOON).toBe(0);
    // Nobody brings it back at once.
    const again = await build(test, panel.url);
    expect([again.statusCode, again.json()]).toEqual([200, failed]);
    later += REST_MS;
    expect(await statusOf(test, indexId)).toEqual({ ...failed, state: 'ready' });
  });

  it('M7 cancel for an unknown index, a finished one or no index ID: 204, nothing changes', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const ready = await built(test, url);
    for (const id of [ready.indexId, 'a'.repeat(32), 'no-index']) {
      expect((await cancel(test, id)).statusCode).toBe(204);
    }
    expect(await statusOf(test, ready.indexId)).toEqual(ready);
  });

  it('M7 cancel for another index leaves the build alone', async () => {
    const { url } = await panelOf({ get_live_categories: hang });
    const test = await companion();
    const { indexId } = (await build(test, url)).json<IndexStatus>();
    expect((await cancel(test, 'a'.repeat(32))).statusCode).toBe(204);
    expect((await statusOf(test, indexId)).state).toBe('building');
  });
});

describe('once a day a server, when nobody asked for the build (US-72)', () => {
  const byItself = (test: TestApp, baseUrl: string, username: string) =>
    post(test, 'builds', { ...bodyFor(baseUrl, { ...LOGIN, username }), onceADay: true });

  it('409 with what is left of the day, after a stop and a restart too; asked for, it builds', async () => {
    const { url } = await panelOf({ get_live_categories: hang });
    const first = await companion();
    const { indexId } = (await byItself(first, url, 'USERNAME-ONE')).json<IndexStatus>();
    expect((await cancel(first, indexId)).statusCode).toBe(204);
    await first.app.close();

    later = DAY_MS / 2;
    const second = await companion();
    const refused = await byItself(second, url, 'USERNAME-TWO');
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: 'server-day-used' });
    const left = Number(refused.headers['retry-after']);
    expect(left).toBeGreaterThan(12 * 3_600 - 120);
    expect(left).toBeLessThanOrEqual(12 * 3_600);

    const other = await build(second, url, { ...LOGIN, username: 'USERNAME-TWO' });
    expect(other.statusCode).toBe(202);
    await cancel(second, other.json<IndexStatus>().indexId);
    later = DAY_MS;
    expect((await byItself(second, url, 'USERNAME-THREE')).statusCode).toBe(202);
  });
});

describe('what it refuses', () => {
  const good = bodyFor('http://provider.example:8080');
  const long = (length: number) => 'x'.repeat(length);
  it.each<[string, object, readonly string[]]>([
    ['another source type', { ...good, type: 'stalker' }, ['type']],
    ['no address', { ...good, config: {} }, ['config.baseUrl']],
    ['an address that is none', bodyFor('ftp://provider.example'), ['config.baseUrl']],
    ['no login', { type: 'xtream', config: good.config }, ['secrets']],
    ['no password', bodyFor(good.config.baseUrl, { username: 'USER' }), ['secrets.password']],
    [
      'an empty login',
      bodyFor(good.config.baseUrl, { username: ' ', password: '' }),
      ['secrets.username', 'secrets.password'],
    ],
    [
      'a login that is no text',
      bodyFor(good.config.baseUrl, { ...LOGIN, password: 42 }),
      ['secrets.password'],
    ],
    ['an address that is too long', bodyFor(`http://${long(300)}`), ['config.baseUrl']],
    [
      'a user name that is too long',
      bodyFor('', { ...LOGIN, username: long(257) }),
      ['secrets.username'],
    ],
    [
      'a password that is too long',
      bodyFor('', { ...LOGIN, password: long(257) }),
      ['secrets.password'],
    ],
  ])('M8 400 for %s, naming the fields only', async (_what, payload, fields) => {
    const test = await companion();
    const answer = await post(test, 'builds', payload);
    expect(answer.statusCode).toBe(400);
    expect(answer.json()).toEqual({ error: 'invalid-body', fields });
    expect(await healthOf(test)).toMatchObject({ indexBuilds: 0 });
    expect(readdirSync(folder)).toEqual([]);
  });

  it('takes the longest login a device can save, and no body above 2 KB', async () => {
    const { url } = await panelOf({ get_live_categories: hang });
    const test = await companion();
    const longest = { username: 'é'.repeat(256), password: 'è'.repeat(256) };
    expect((await build(test, url, longest)).statusCode).toBe(202);
    const large = await post(test, 'builds', { ...good, more: long(BUILD_BODY_LIMIT) });
    expect([large.statusCode, large.json()]).toEqual([413, { error: 'body-too-large' }]);
  });

  it('M9 10 requests for a build a minute from one device, the next one is refused', async () => {
    const { url } = await panelOf({ get_live_categories: hang });
    const test = await companion();
    for (let times = 0; times < BUILDS_PER_MINUTE; times += 1) {
      expect((await build(test, url)).statusCode).toBe(202);
    }
    const refused = await build(test, url);
    expect([refused.statusCode, refused.json()]).toEqual([429, { error: 'rate-limited' }]);
    expect((await post(test, 'builds', bodyFor(url), TAILNET_CLIENT)).statusCode).toBe(202);
    // The state is asked far more often.
    const { indexId } = (await post(test, 'builds', bodyFor(url), TAILNET_CLIENT)).json<{
      indexId: string;
    }>();
    for (let times = 0; times < 30; times += 1) {
      expect((await get(test, indexId)).statusCode).toBe(200);
    }
  });

  it('M10 404 for an index nobody built, and for what is no index ID', async () => {
    const test = await companion();
    for (const id of ['a'.repeat(32), 'A'.repeat(32), 'builds', '..%2f..%2fpasswd', long(100)]) {
      const answer = await get(test, id);
      expect([answer.statusCode, answer.json()]).toEqual([404, { error: 'not-found' }]);
    }
  });
});

describe('what is left of the account', () => {
  it('M11 the login and the host are in no file, name, log line, answer or health report', async () => {
    const host = 'localhost';
    const words = [host, '127.0.0.1', LOGIN.username, LOGIN.password];
    const films = [
      ...(FILMS.get_vod_streams as object[]),
      film(3, `Renew ${LOGIN.username} at ${host}`),
      film(4, 'Quill', { stream_icon: `http://${host}/${LOGIN.password}.png` }),
      film(5, 'Moth', { stream_icon: `http://${host}/5.png` }),
      null,
    ];
    let answer: Lists['get_vod_streams'] = films;
    const panel = await panelOf({
      ...FILMS,
      get_vod_streams: (res) =>
        typeof answer === 'function' ? answer(res) : res.end(JSON.stringify(answer)),
    });
    const test = await companion();
    const answers: string[] = [];
    const url = `http://${host}:${panel.port}`;
    const { indexId } = await built(test, url);
    answers.push(JSON.stringify(await statusOf(test, indexId)));
    answers.push(JSON.stringify(linesOf(test).at(-1)));

    // It fails, then refuses the login: the older file stays.
    answer = (res) => res.writeHead(401).end(LOGIN.password);
    later = REUSE_MS;
    expect(await built(test, url)).toMatchObject({ state: 'failed', error: 'AUTH_REFUSED' });
    answers.push((await build(test, url)).body, (await build(test, `${url}0000`)).body);
    answers.push((await ask(test.app, { url: '/api/v1/health' })).body);

    const names = readdirSync(folder);
    expect(names).toEqual([`${indexId}.rows`, DAYS_FILE]);
    const days = readFileSync(join(folder, DAYS_FILE), 'utf8');
    expect(days).toMatch(/^\{"[0-9a-f]{32}":\d+\}$/);
    const text = textOfFile(indexFileOf(folder, indexId));
    expect(text).toContain('http://source.invalid/5.png');
    expect(foundIn([text, days, ...names, ...answers, ...test.lines].join('\n'), words)).toEqual(
      [],
    );
  });

  it('logs one line when a build starts and one when it ends, with the source’s own between them', async () => {
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: [...(FILMS.get_vod_streams as object[]), null],
    });
    const test = await companion();
    const { indexId } = await built(test, url);
    const bytes = readFileSync(indexFileOf(folder, indexId)).length;
    const index = indexId.slice(0, 8);
    expect(linesOf(test)).toMatchObject([
      { level: 'info', msg: 'index build started', index },
      { level: 'warn', msg: 'skipped broken provider entries', skipped: 1 },
      { level: 'info', msg: 'index titles read', index, kind: 'movie', titles: 2, genre: 0 },
      {
        level: 'info',
        msg: 'index build ended',
        ...{ index, ok: true, live: 0, movie: 2, series: 0, skipped: 1, bytes },
        ms: expect.any(Number) as number,
      },
    ]);
    expect(test.lines.join('\n')).not.toContain(indexId);
  });

  it('never asks the household’s own networks, from the settings to the worker', async () => {
    // The internet's own sink (AS112, RFC 7535): public, so only the settings rule it out. Nothing
    // is sent to it, or this test fails.
    const test = await companion({ SALON_LAN_CIDRS: '192.0.2.0/24,192.31.196.0/24' });
    const status = await built(test, 'http://192.31.196.1:8080');
    expect(status).toMatchObject({ state: 'failed', error: 'PROVIDER_UNREACHABLE' });
    expect(linesOf(test).at(-1)).toMatchObject({
      level: 'warn',
      ...{ step: 'categories', code: 'PROVIDER_UNREACHABLE', details: 'not-allowed' },
    });
  });
});

describe('from one start to the next', () => {
  it('M12 finished files are known, parts and other formats are removed', async () => {
    const panel = await panelOf(FILMS);
    const first = await companion();
    const ready = await built(first, panel.url);
    await first.app.close();
    const old = 'b'.repeat(32) as IndexId;
    writeFileSync(indexFileOf(folder, old), '{"format":0}\n');
    writeFileSync(partFileOf(folder, 'c'.repeat(32) as IndexId), 'the start of one');
    writeFileSync(join(folder, 'notes.txt'), 'not ours');

    const second = await companion();
    expect(await healthOf(second)).toMatchObject({ indexes: 1 });
    expect(await statusOf(second, ready.indexId)).toEqual(ready);
    expect((await get(second, old)).statusCode).toBe(404);
    expect(filesIn(folder).sort()).toEqual([`${ready.indexId}.rows`, 'notes.txt'].sort());
  });

  it('M21 an index of before files said their rules answers, and is out of date at once', async () => {
    const panel = await panelOf(FILMS);
    const first = await companion();
    const ready = await built(first, panel.url);
    const { indexId } = ready;
    await first.app.close();
    withoutRules(indexFileOf(folder, indexId));

    // The next release: it is known and searched, and no build starts by itself.
    const second = await companion();
    const asked = panel.asked.length;
    expect(await statusOf(second, indexId)).toEqual(ready);
    expect(await namesIn(second, indexId)).toEqual(['Le Phare Gris']);
    expect((await pageOf(second, `${indexId}/categories/movie/1`)).statusCode).toBe(200);
    expect(panel.asked).toHaveLength(asked);
    expect(await healthOf(second)).toMatchObject({ indexes: 1, indexBuilds: 0 });

    // A device asks: long before the 6 h, one build, during which the old one still answers.
    const { builtAt, counts } = ready;
    const refresh = await build(second, panel.url);
    expect(refresh.statusCode).toBe(202);
    expect(refresh.json()).toMatchObject({ state: 'building', builtAt, counts });
    expect(await namesIn(second, indexId)).toEqual(['Le Phare Gris']);
    await expect.poll(async () => (await statusOf(second, indexId)).state, SOON).toBe('ready');
    // The new one says its rules, in memory and to the start after.
    expect((await build(second, panel.url)).statusCode).toBe(200);
    await second.app.close();
    expect((await build(await companion(), panel.url)).statusCode).toBe(200);
  });

  it('N1 an index of format 1 answers until a build has made another, however long that takes', async () => {
    let answer: (res: ServerResponse) => void = (res) => {
      res.end(JSON.stringify(FILMS.get_vod_streams));
    };
    const panel = await panelOf({ ...FILMS, get_vod_streams: (res) => answer(res) });
    const first = await companion();
    const ready = await built(first, panel.url);
    const { indexId, builtAt, counts } = ready;
    const path = indexFileOf(folder, indexId);
    await first.app.close();
    asFormat1(path);
    const old = readFileSync(path);
    const isThere = async (test: TestApp) => {
      expect(await namesIn(test, indexId)).toEqual(['Le Phare Gris']);
      expect((await pageOf(test, `${indexId}/categories/movie/1`)).statusCode).toBe(200);
      expect((await titlesOf(test, indexId)).statusCode).toBe(404);
      expect(readFileSync(path).equals(old)).toBe(true);
    };

    // The release with the facts starts: its clean-up knows the file, and asks the provider nothing.
    const second = await companion();
    const asked = panel.asked.length;
    expect(await statusOf(second, indexId)).toEqual(ready);
    await isThere(second);
    expect(panel.asked).toHaveLength(asked);

    // The build that a device asks for fails, and the companion starts again.
    answer = (res) => res.writeHead(401).end();
    expect((await build(second, panel.url)).json()).toMatchObject({ state: 'building', builtAt });
    await isThere(second);
    await expect.poll(async () => (await statusOf(second, indexId)).state, SOON).toBe('failed');
    await isThere(second);
    await second.app.close();
    const third = await companion();
    await isThere(third);

    // Another build ends well: only now is the old one gone.
    answer = (res) => res.end(JSON.stringify(FILMS.get_vod_streams));
    expect(await built(third, panel.url)).toMatchObject({ state: 'ready', counts });
    expect(await namesIn(third, indexId)).toEqual(['Le Phare Gris']);
    const made = await openIndexFile(path);
    expect(made).toMatchObject({ ok: true, value: { header: { format: 2 } } });
    expect(made.ok && made.value.facts?.years).toHaveLength(2);
    expect((await titlesOf(third, indexId)).json()).toMatchObject({ total: 2 });
    expect([...second.lines, ...third.lines].join('\n')).not.toContain('index file lost');
  });

  it('a build that ended the whole companion rests after the next start', async () => {
    const panel = await panelOf({ ...FILMS, get_vod_streams: hang });
    const first = await companion();
    const { indexId } = (await build(first, panel.url)).json<IndexStatus>();
    // As the kernel or V8 leaves it: nothing runs after it.
    const [part = ''] = readdirSync(folder);
    expect(part).toBe(`${indexId}.part`);
    await first.app.close();
    writeFileSync(join(folder, part), '');

    const second = await companion();
    const failed: { state: string; error: ErrorCode } = { state: 'failed', error: 'UNKNOWN' };
    expect((await build(second, panel.url)).json()).toEqual({ indexId, ...failed });
    expect(readdirSync(folder)).toEqual([]);
    later = REST_MS;
    expect((await build(second, panel.url)).statusCode).toBe(202);
  });

  it('M13 a build asked for is a use: its file stays another 30 days', async () => {
    const { url } = await panelOf(FILMS);
    const first = await companion();
    const { indexId } = await built(first, url);
    await first.app.close();
    const path = indexFileOf(folder, indexId);
    const day = 24 * 60 * 60_000;
    const weeksAgo = (Date.now() - 29 * day) / 1000;
    utimesSync(path, weeksAgo, weeksAgo);
    const second = await companion();
    await build(second, url);
    await second.app.close();
    later = 2 * day;
    expect(await healthOf(await companion())).toMatchObject({ indexes: 1 });
    utimesSync(path, weeksAgo, weeksAgo);
    expect(await healthOf(await companion())).toMatchObject({ indexes: 0 });
    expect(filesIn(folder)).toEqual([]);
  });

  it('M15 the companion stops at once during a build, and leaves no part', async () => {
    const panel = await panelOf({ ...FILMS, get_vod_streams: hang });
    const test = await companion();
    const { indexId } = (await build(test, panel.url)).json<IndexStatus>();
    await expect.poll(async () => (await statusOf(test, indexId)).step, SOON).toBe('movie');
    const from = performance.now();
    await test.app.close();
    expect(performance.now() - from).toBeLessThan(1_000);
    expect(readdirSync(folder)).toEqual([]);
    await expect.poll(() => panel.connections().open, SOON).toBe(0);
    expect(linesOf(test).at(-1)).toMatchObject({
      level: 'info',
      msg: 'index build ended',
      ...{ index: indexId.slice(0, 8), ok: false, step: 'movie', stopped: true },
    });
  });

  it('M18 the capabilities say searchIndex (CMP-03b) and titles (US-64), in a folder that nobody made for it', async () => {
    mkdirSync(join(folder, 'more'));
    const test = await companion({ SALON_INDEX_DIR: join(folder, 'more', 'index') });
    const { features } = (await ask(test.app, { url: '/api/v1/capabilities' })).json<{
      features: unknown;
    }>();
    expect(features).toMatchObject({ handoff: true, searchIndex: true, titles: true });
    // It is there now, and nobody else's to read.
    expect(readdirSync(join(folder, 'more'))).toEqual(['index']);
  });
});

describe('POST /index/:indexId/search', () => {
  it('S8 answers what the contract says, from the index a build made', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    const answer = await search(test, indexId);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['cache-control']).toBe('no-store');
    const results = parseWith(SearchResultsSchema, answer.json());
    expect(results).toEqual({
      ok: true,
      value: {
        scope: 'full',
        groups: {
          live: [],
          movie: [
            {
              ...{ kind: 'movie', id: '1', name: 'Le Phare Gris', title: 'Le Phare Gris' },
              ...{ categoryIds: ['1'], container: 'mkv', langTags: ['fr'], rank: 2 },
            },
          ],
          series: [],
        },
      },
    });
    // Nothing is dropped on the way: the answer is the contract and no more.
    expect(results.ok && results.value).toStrictEqual(answer.json());
    expect(await namesIn(test, indexId, { excludeCategoryIds: { movie: ['1'] } })).toEqual([]);
  });

  it('S9 searches the last good index while a build runs, after it failed and once stopped', async () => {
    let answer: Lists['get_vod_streams'];
    const panel = await panelOf({
      ...FILMS,
      get_vod_streams: (res) =>
        typeof answer === 'function' ? answer(res) : res.end(JSON.stringify(FILMS.get_vod_streams)),
    });
    const test = await companion();
    const { indexId } = await built(test, panel.url);
    const states: string[] = [];
    const searched = async () => {
      states.push((await statusOf(test, indexId)).state);
      expect(await namesIn(test, indexId)).toEqual(['Le Phare Gris']);
    };
    answer = hang;
    later = REUSE_MS;
    await build(test, panel.url);
    await expect.poll(async () => (await statusOf(test, indexId)).step, SOON).toBe('movie');
    await searched();
    await cancel(test, indexId);
    await searched();
    later += REST_MS;
    answer = (res) => res.writeHead(401).end();
    expect(await built(test, panel.url)).toMatchObject({ error: 'AUTH_REFUSED' });
    await searched();
    expect(states).toEqual(['building', 'failed', 'failed']);
  });

  it('S19 a name that the provider cut in the middle of an emoji costs nobody the index', async () => {
    const cut = 'Le Phare Gris \ud83d';
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: [film(1, cut), film(2, 'Phare\ud83d'), film(3, 'Le Phare de Brume')],
    });
    const test = await companion();
    const { indexId } = await built(test, url);
    for (let turn = 0; turn < 2; turn += 1) {
      expect(await namesIn(test, indexId)).toHaveLength(3);
      expect(await namesIn(test, indexId, { q: 'phare gris' })).toEqual([cut]);
    }
    expect((await statusOf(test, indexId)).state).toBe('ready');
  });

  it('S10 404 for an index nobody built, its first build included, and for what is no index ID', async () => {
    const { url } = await panelOf({ ...FILMS, get_vod_streams: hang });
    const test = await companion();
    const { indexId } = (await build(test, url)).json<IndexStatus>();
    for (const id of [indexId, 'a'.repeat(32), 'A'.repeat(32), 'builds', '..%2f..%2fpasswd']) {
      const answer = await search(test, id);
      expect([answer.statusCode, answer.json()]).toEqual([404, { error: 'not-found' }]);
    }
  });

  it('S10 a damaged index is gone, and the next request for a build makes another', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    const path = indexFileOf(folder, indexId);
    writeFileSync(path, readFileSync(path).subarray(0, -1));
    expect((await search(test, indexId)).statusCode).toBe(404);
    expect((await get(test, indexId)).statusCode).toBe(404);
    expect(filesIn(folder)).toEqual([]);
    expect((await build(test, url)).statusCode).toBe(202);
    await expect.poll(() => namesIn(test, indexId), SOON).toEqual(['Le Phare Gris']);
  });

  it('S11 the next search after a new build finds what the new one holds', async () => {
    let films = FILMS.get_vod_streams as readonly object[];
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: (res) => res.end(JSON.stringify(films)),
    });
    const test = await companion();
    const { indexId } = await built(test, url);
    expect(await namesIn(test, indexId)).toEqual(['Le Phare Gris']);
    films = [film(9, 'Le Phare Bleu')];
    later = REUSE_MS;
    await built(test, url);
    expect(await namesIn(test, indexId)).toEqual(['Le Phare Bleu']);
    expect(await healthOf(test)).toMatchObject({ residentIndexes: 1 });
  });

  it('S12 400 names the fields only, 413 above 64 KB, and 6,000 hidden categories fit', async () => {
    const test = await companion();
    const refused = await search(test, 'a'.repeat(32), {
      ...searchFor('x'.repeat(101)),
      ...{ kinds: ['radio'], limitPerKind: 51 },
    });
    expect([refused.statusCode, refused.json()]).toEqual([
      400,
      { error: 'invalid-body', fields: ['q', 'kinds', 'limitPerKind'] },
    ]);
    const movie = Array.from({ length: 6_000 }, (_, at) => `${1_000_000 + at}`);
    const hidden = searchFor('phare', { excludeCategoryIds: { movie } });
    expect(JSON.stringify(hidden).length).toBeGreaterThan(59_000);
    expect((await search(test, 'a'.repeat(32), hidden)).statusCode).toBe(404);
    const large = { ...hidden, more: 'x'.repeat(SEARCH_BODY_LIMIT) };
    const answer = await search(test, 'a'.repeat(32), large);
    expect([answer.statusCode, answer.json()]).toEqual([413, { error: 'body-too-large' }]);
  });

  it('S13 1,800 searches a minute from one device, which its other requests do not count for', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    // A letter a second in twenty accounts takes 1,200 of them.
    expect(SEARCHES_PER_MINUTE).toBe(1_800);
    expect(limitOf(await search(test, indexId))).toEqual([SEARCHES_PER_MINUTE, 1_799]);
    expect((await get(test, indexId)).statusCode).toBe(200);
    expect(limitOf(await search(test, indexId))).toEqual([SEARCHES_PER_MINUTE, 1_798]);
    const other = await post(test, `${indexId}/search`, searchFor('phare'), TAILNET_CLIENT);
    expect(limitOf(other)).toEqual([SEARCHES_PER_MINUTE, 1_799]);
  });

  it('S14 a search is a use: its file stays another 30 days', async () => {
    const { url } = await panelOf(FILMS);
    const first = await companion();
    const { indexId } = await built(first, url);
    await first.app.close();
    const path = indexFileOf(folder, indexId);
    const weeksAgo = Date.now() / 1000 - 29 * 24 * 60 * 60;
    utimesSync(path, weeksAgo, weeksAgo);
    const second = await companion();
    await search(second, indexId);
    await expect.poll(() => statSync(path).mtimeMs / 1000, SOON).toBeGreaterThan(weeksAgo + 1);
  });

  it('S15 the log holds the index and the time, never the query nor a title', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    const before = test.lines.length;
    await search(test, indexId, searchFor('phare gris'));
    await search(test, indexId, { ...searchFor('phare gris'), kinds: 'phare gris' });
    const lines = test.lines.slice(before);
    expect(lines).toHaveLength(3);
    expect(linesOf(test).at(-1)).toMatchObject({
      ...{ level: 'info', msg: 'index opened', index: indexId.slice(0, 8) },
      ...{ ms: expect.any(Number) as number, bytes: expect.any(Number) as number },
    });
    expect(foundIn(lines.join('\n'), ['phare', 'gris', 'bridge', indexId])).toEqual([]);
  });

  it('S16 what is in memory makes room for a build, but not on production', async () => {
    const good = await panelOf(FILMS);
    const slow = await panelOf({ get_live_categories: hang });
    const test = await companion();
    const { indexId } = await built(test, good.url);
    await search(test, indexId);
    expect(await healthOf(test)).toMatchObject({ residentIndexes: 1, residentIndexMb: 0 });
    await test.app.close();
    // The same titles as another account's.
    const other = 'b'.repeat(32) as IndexId;
    copyFileSync(indexFileOf(folder, indexId), indexFileOf(folder, other));

    const next = await companion();
    const searchBoth = async (from: TestApp) => {
      for (const id of [indexId, other]) {
        expect(await namesIn(from, id)).toEqual(['Le Phare Gris']);
      }
    };
    await searchBoth(next);
    expect(await healthOf(next)).toMatchObject({ indexBuilds: 0, residentIndexes: 2 });
    await build(next, slow.url);
    expect(await healthOf(next)).toMatchObject({ indexBuilds: 1, residentIndexes: 0 });
    await searchBoth(next);
    expect(await healthOf(next)).toMatchObject({ indexBuilds: 1, residentIndexes: 1 });
    await next.app.close();

    // Its guard refuses this machine, so that build ends by itself.
    const prod = await companion({ SALON_INSTANCE: 'prod' });
    await search(prod, indexId);
    await build(prod, slow.url);
    await searchBoth(prod);
    expect(await healthOf(prod)).toMatchObject({ residentIndexes: 2 });
  });
});

describe('what a route opens of an index', () => {
  it('S20 a search without a word opens it whole, for the first letter; not beside a build without room', async () => {
    const good = await panelOf(FILMS);
    const slow = await panelOf({ get_live_categories: hang });
    const test = await companion();
    const { indexId } = await built(test, good.url);
    const nothing = searchFor('', { kinds: [] });
    const openings = (): string[] =>
      linesOf(test).flatMap(({ msg, ...fields }) =>
        msg === 'index opened' ? [String(fields['for'])] : [],
      );
    const answer = await search(test, indexId, nothing);
    expect([answer.statusCode, answer.json()]).toEqual([200, { scope: 'full', groups: {} }]);
    expect(openings()).toEqual(['search']);
    expect(await namesIn(test, indexId)).toEqual(['Le Phare Gris']);
    expect(openings()).toEqual(['search']);

    await build(test, slow.url);
    expect(await healthOf(test)).toMatchObject({ indexBuilds: 1, residentIndexes: 0 });
    for (const request of [nothing, searchFor(' - ', { kinds: ['movie'] })]) {
      const { statusCode, json } = await search(test, indexId, request);
      const groups = Object.fromEntries(request.kinds.map((kind) => [kind, []]));
      expect([statusCode, json()]).toEqual([200, { scope: 'full', groups }]);
    }
    expect(await healthOf(test)).toMatchObject({ residentIndexes: 0 });
    expect((await search(test, 'a'.repeat(32), nothing)).statusCode).toBe(404);
    // A text is another matter: it is answered, whatever that takes.
    expect(await namesIn(test, indexId)).toEqual(['Le Phare Gris']);
    expect(openings()).toEqual(['search', 'search']);
  });

  it('S18 the pages and the rail its titles alone, which twenty accounts need, a search its words', async () => {
    const { url } = await panelOf(FILMS);
    const first = await companion();
    const { indexId } = await built(first, url);
    await first.app.close();
    // The same titles for each route, in an index of its own that nothing has opened.
    const [one, two, three, four] = ['1', '2', '3', '4'].map((digit) => digit.repeat(32)) as [
      ...[string, string, string, string],
    ];
    for (const id of [one, two, three, four]) {
      copyFileSync(indexFileOf(folder, indexId), indexFileOf(folder, id as IndexId));
    }

    const test = await companion();
    const answers = [
      await titlesOf(test, one),
      await post(test, `${two}/shelves`, ALL_FILMS),
      await pageOf(test, `${three}/categories/movie/1`),
      await search(test, four),
    ];
    expect(answers.map(({ statusCode }) => statusCode)).toEqual([200, 200, 200, 200]);
    const openings = linesOf(test).filter(({ msg }) => msg === 'index opened');
    expect(openings.map((line) => [line['index'], line['for']])).toEqual([
      [one.slice(0, 8), 'titles'],
      [two.slice(0, 8), 'titles'],
      [three.slice(0, 8), 'titles'],
      [four.slice(0, 8), 'search'],
    ]);
  });
});

describe('POST /index/:indexId/titles', () => {
  it('P6 answers from the index a build made, with source.invalid for the account’s host', async () => {
    const host = 'localhost';
    const films = [
      film(1, `Le Phare Gris (${host})`, { stream_icon: `http://${host}/1.png`, rating: '7.5' }),
      film(2, 'Paper Bridge', {
        stream_icon: `http://images.example/r?url=http%3A%2F%2F${host}%2F2.png`,
      }),
    ];
    const panel = await panelOf({ ...FILMS, get_vod_streams: films });
    const test = await companion();
    const { indexId, builtAt } = await built(test, `http://${host}:${panel.port}`);
    const answer = await titlesOf(test, indexId);
    expect(answer.json<TitlesPage>()).toMatchObject({
      items: [
        {
          name: 'Le Phare Gris (source.invalid)',
          image: 'http://source.invalid/1.png',
          rating: 7.5,
        },
        { image: 'http://images.example/r?url=http%3A%2F%2Fsource.invalid%2F2.png' },
      ],
      ...{ total: 2, builtAt },
    });
    expect(foundIn(answer.body, [host, '127.0.0.1', LOGIN.username, LOGIN.password])).toEqual([]);
  });
});

describe('GET /index/:indexId/categories/:kind/:categoryId/items', () => {
  /** 1,203 films of category 1 in the provider's order, the newest last, and one in category 2. */
  const LONG: Lists = {
    get_vod_categories: [
      { category_id: '1', category_name: 'FR | Phares' },
      { category_id: '2', category_name: 'EN | Bridges' },
      { category_id: '3', category_name: 'Empty' },
    ],
    get_vod_streams: [
      ...Array.from({ length: 1_203 }, (_, at) => film(at, `Phare ${at}`, { added: `${at + 1}` })),
      film(5_000, 'Paper Bridge', { category_id: '2' }),
    ],
  };

  it('P3 answers what the contract says, from the index a build made', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    const answer = await pageOf(test, `${indexId}/categories/movie/1`);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['cache-control']).toBe('no-store');
    const page: CategoryItemsPage = {
      items: ['Le Phare Gris', 'Paper Bridge'].map((name, at) => ({
        ...{ kind: 'movie', id: String(at + 1), name, title: name },
        ...{ categoryIds: ['1'], container: 'mkv' },
      })),
      total: 2,
    };
    expect(answer.json()).toStrictEqual(page);
  });

  it('P4 page after page is the whole category once, in the provider’s order', async () => {
    const { url } = await panelOf(LONG);
    const test = await companion();
    const { indexId } = await built(test, url);
    const ids: string[] = [];
    const sizes: number[] = [];
    for (let offset = 0; offset <= 1_500; offset += 500) {
      const answer = await pageOf(test, `${indexId}/categories/movie/1`, offset);
      const { items, total } = answer.json<CategoryItemsPage>();
      expect(total).toBe(1_203);
      sizes.push(items.length);
      ids.push(...items.map(({ id }) => id));
    }
    expect(sizes).toEqual([500, 500, 203, 0]);
    expect(ids).toEqual(Array.from({ length: 1_203 }, (_, at) => String(at)));
    const one = await pageOf(test, `${indexId}/categories/movie/1`, 700, 1);
    expect(one.json<CategoryItemsPage>().items.map(({ name }) => name)).toEqual(['Phare 700']);
  });

  /** Every category's list as a device has it: from the provider itself, and from the index. */
  async function bothLists(url: string, secrets: typeof LOGIN) {
    const test = await companion();
    const { indexId } = await built(test, url, secrets);
    const log = { debug: hang, info: hang, warn: hang, error: hang };
    const clock = { now: Date.now, monotonic: Date.now, after: () => hang };
    const http: HttpTransport = {
      kind: 'fetch',
      canSetRestrictedHeaders: false,
      async send({ url: asked }) {
        const answer = await fetch(asked);
        return { status: answer.status, finalUrl: asked, text: () => answer.text() };
      },
    };
    const provider = createXtreamProvider(
      { config: { baseUrl: url }, secrets },
      { http, log, clock, role: 'device', maxCategoryBytes: 32_000_000 },
    );
    const listRefused = createIndexPages({
      http: deviceOf(test),
      place: () => ({ baseUrl: '/api/v1', indexId }),
      sourceKey: provider.sourceKey,
      maxCategoryBytes: 32_000_000,
      log,
    });
    const own: Record<string, ItemSummary[]> = {};
    const indexed: typeof own = {};
    for (const kind of CATALOGUE_KINDS) {
      for (const { id } of await provider.listCategories(kind)) {
        const items: ItemSummary[] = [];
        for await (const page of provider.listItems(kind, id)) items.push(...page);
        own[`${kind} ${id}`] = items;
        indexed[`${kind} ${id}`] = (await listRefused(kind, id, {})) ?? [];
      }
    }
    return { own, indexed };
  }

  it('P4 a device reads the provider’s own list from it, title by title', async () => {
    const mock = await startMockProvider({ catalogue: 'a' });
    undo.push(() => mock.close());
    const { own, indexed } = await bothLists(mock.url, mock.credentials);
    expect(indexed).toEqual(own);
    expect(Object.values(own).flat().length).toBeGreaterThan(10);
  });

  it('P4 a film in two categories has first the one it is read from, as the provider’s list has', async () => {
    const films = [
      film(1, 'Le Phare Gris', { category_ids: [1] }),
      film(2, 'Paper Bridge', { category_ids: [1, 2] }),
      film(3, 'Harbour Lanterns', { category_id: '3', category_ids: [3, 1, 2] }),
    ] as readonly { readonly category_ids: readonly number[] }[];
    const { url } = await panelOf({
      ...LONG,
      // As a panel does: the whole list for a build, one category's for a device.
      get_vod_streams: (res) => {
        const asked = new URL(res.req.url ?? '', 'http://panel.example').searchParams;
        const id = asked.get('category_id');
        const list = films.filter((one) => id === null || one.category_ids.includes(Number(id)));
        res.end(JSON.stringify(list));
      },
    });
    const { own, indexed } = await bothLists(url, LOGIN);
    const idsIn = (category: string) => indexed[category]?.map((one) => one.categoryIds);
    expect(idsIn('movie 1')).toEqual([['1'], ['1', '2'], ['1', '3', '2']]);
    expect(idsIn('movie 2')).toEqual([
      ['2', '1'],
      ['2', '3', '1'],
    ]);
    expect(idsIn('movie 3')).toEqual([['3', '1', '2']]);
    expect(indexed).toEqual(own);
  });

  it('P5 a category without titles, or that the index doesn’t know, has none', async () => {
    const { url } = await panelOf(LONG);
    const test = await companion();
    const { indexId } = await built(test, url);
    for (const category of ['movie/3', 'movie/99', 'live/1', 'series/2', 'movie/1%2F2']) {
      const answer = await pageOf(test, `${indexId}/categories/${category}`);
      expect([answer.statusCode, answer.json()], category).toEqual([200, { items: [], total: 0 }]);
    }
  });

  it('P6 404 without an index or for no kind; 400 names the numbers that are wrong', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    for (const path of ['a'.repeat(32), 'A'.repeat(32), 'builds'].map((id) => `${id}/categories`)) {
      const answer = await pageOf(test, `${path}/movie/1`);
      expect([answer.statusCode, answer.json()], path).toEqual([404, { error: 'not-found' }]);
    }
    expect((await pageOf(test, `${indexId}/categories/radio/1`)).statusCode).toBe(404);
    for (const [offset, limit, fields] of [
      [-1, 500, ['offset']],
      [0, 501, ['limit']],
      ['', 0, ['offset', 'limit']],
    ] as const) {
      const answer = await pageOf(test, `${indexId}/categories/movie/1`, offset, limit);
      expect([answer.statusCode, answer.json()]).toEqual([400, { error: 'invalid-body', fields }]);
    }
  });

  it('P7 1,800 pages a minute from one device, and its searches are counted apart', async () => {
    const { url } = await panelOf(FILMS);
    const test = await companion();
    const { indexId } = await built(test, url);
    expect(PAGES_PER_MINUTE).toBe(1_800);
    const page = () => pageOf(test, `${indexId}/categories/movie/1`);
    expect(limitOf(await page())).toEqual([PAGES_PER_MINUTE, 1_799]);
    expect((await search(test, indexId)).statusCode).toBe(200);
    expect(limitOf(await page())).toEqual([PAGES_PER_MINUTE, 1_798]);
  });

  it('P8 a page is a use, and the log holds neither a title nor the category', async () => {
    const { url } = await panelOf({
      get_vod_categories: [{ category_id: '7001', category_name: 'FR | Phares' }],
      get_vod_streams: [film(1, 'Le Phare Gris', { category_id: '7001' })],
    });
    const first = await companion();
    const { indexId } = await built(first, url);
    await first.app.close();
    const path = indexFileOf(folder, indexId);
    const weeksAgo = Date.now() / 1000 - 29 * 24 * 60 * 60;
    utimesSync(path, weeksAgo, weeksAgo);
    const second = await companion();
    const before = second.lines.length;
    await pageOf(second, `${indexId}/categories/movie/7001`);
    await expect.poll(() => statSync(path).mtimeMs / 1000, SOON).toBeGreaterThan(weeksAgo + 1);
    const lines = second.lines.slice(before).join('\n');
    expect(lines).toContain('/categories/:kind/:categoryId/items');
    expect(foundIn(lines, ['phare', 'gris', '7001', indexId])).toEqual([]);
  });
});
