// A build on the mock provider and on small panels, through the real guard (CMP-03a; DESIGN.md §5,
// §9; B1 to B9, B15 and B18; N6 and N8 of US-64). Its worker is in run-build.test.ts. Invented names
// only.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AppError } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { startMockProvider, type MockProvider } from '@salon/test-fixtures/mock-provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIONS,
  actionsOf,
  encodingsOf,
  film,
  FILMS,
  foundIn,
  startLists,
  textOfFile,
  type Lists,
} from './build.test-support.ts';
import { buildIndex, type BuildOrder } from './build.ts';
import { systemClock } from './clock.ts';
import { openIndexFile, type OpenIndex } from './index-file.ts';
import { namesOf, type Panel } from './outbound.test-support.ts';
import { createOutboundTransport, LIST_TIMEOUT_MS, SMALL_TIMEOUT_MS } from './outbound.ts';
import { ITEMS_PER_BLOCK } from './rows.ts';
import type * as Zlib from 'node:zlib';
import type * as IndexFileModule from './index-file.ts';
import { BUILD_STEPS, type BuildNews, type BuildStep } from './types.ts';
import type { Unbroken } from './worker-end.ts';

/** What the disk says instead of writing the file. */
const disk = vi.hoisted((): { error: NodeJS.ErrnoException | undefined } => ({ error: undefined }));
vi.mock(import('./index-file.ts'), async (original) => {
  const real: typeof IndexFileModule = await original();
  const createIndexFileMaker: typeof real.createIndexFileMaker = (...given) => {
    const maker = real.createIndexFileMaker(...given);
    const write: typeof maker.write = (...to) =>
      disk.error === undefined ? maker.write(...to) : Promise.reject(disk.error);
    return { ...maker, write };
  };
  return { ...real, createIndexFileMaker };
});

/** Each gzip or gunzip stream made: whether it was `unbroken`, as a worker needs it (B18). */
const streams = vi.hoisted((): { isUnbroken: boolean; made: boolean[] } => ({
  isUnbroken: false,
  made: [],
}));
vi.mock(import('node:zlib'), async (original) => {
  const real: typeof Zlib = await original();
  const noted =
    <Given extends unknown[], Made>(make: (...given: Given) => Made) =>
    (...given: Given): Made => {
      streams.made.push(streams.isUnbroken);
      return make(...given);
    };
  return { ...real, createGunzip: noted(real.createGunzip), gzipSync: noted(real.gzipSync) };
});
const unbroken: Unbroken = (make) => {
  streams.isUnbroken = true;
  try {
    return make();
  } finally {
    streams.isUnbroken = false;
  }
};

const HOST = 'provider.example';
/** A host that a log line holds anyway: the name of an operation. */
const LOGGED_HOST = 'load-category';
/** Both are 8 characters or longer, and the password has something to encode. */
const LOGIN = { username: 'USERNAME-ONE', password: 'PASS word/é&1' };
const WORDS = [HOST, LOGIN.username, LOGIN.password];

vi.setConfig({ testTimeout: 30_000 });
const undo: (() => unknown)[] = [];
let partFile: string;
beforeEach(() => {
  const folder = mkdtempSync(join(tmpdir(), 'salon-build-'));
  undo.push(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  partFile = join(folder, 'x.part');
  disk.error = undefined;
});
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

/** The scheduler's retries come at once; a list has as long as the guard gives it, or `listMs`. */
const hurried = (listMs = LIST_TIMEOUT_MS): Clock => ({
  ...systemClock,
  after: (ms, fn) =>
    systemClock.after(ms === LIST_TIMEOUT_MS ? listMs : ms >= SMALL_TIMEOUT_MS ? ms : 0, fn),
});

interface Given extends Partial<BuildOrder> {
  readonly allowLoopback?: boolean;
  /** The guard's limit for an answer, where 100 MB would only take time. */
  readonly maxBytes?: number;
  /** For a list that never comes, and no other: a busy machine is slow with one that does. */
  readonly listMs?: number;
  /** How much memory there is at each step. */
  readonly roomAt?: (step: BuildStep | undefined) => number;
}

async function build(
  baseUrl: string,
  { allowLoopback = true, maxBytes, listMs, roomAt = () => Infinity, ...order }: Given = {},
  onNews: (news: BuildNews) => void = () => undefined,
) {
  const news: BuildNews[] = [];
  const steps = () => news.flatMap((one) => (one.type === 'step' ? [one.step] : []));
  const room = (): number => roomAt(steps().at(-1));
  const clock = hurried(listMs);
  const guard = createOutboundTransport({
    rule: { ownNetworks: [new BlockList()], allowLoopback },
    clock,
    addressesOf: namesOf({ [HOST]: ['127.0.0.1'], [LOGGED_HOST]: ['127.0.0.1'] }).addressesOf,
    room,
    unbroken,
  });
  const end = await buildIndex(
    { type: 'xtream', config: { baseUrl }, secrets: LOGIN, partFile, index: INDEX, ...order },
    {
      transport:
        maxBytes === undefined
          ? guard
          : { ...guard, send: (request) => guard.send({ ...request, maxBytes }) },
      clock,
      room,
      unbroken,
      say(one) {
        news.push(one);
        onNews(one);
      },
    },
  );
  return {
    end,
    news,
    steps: steps(),
    lines: news.flatMap((one) => (one.type === 'log' && one.message !== READ ? [one] : [])),
    /** What the build says of the titles of a kind (N8). */
    told: news.flatMap((one) => (one.type === 'log' && one.message === READ ? [one] : [])),
  };
}
const READ = 'index titles read';
const INDEX = '3f2a9c01';

async function panelOf(lists: Lists): Promise<Panel & { readonly url: string }> {
  const panel = await startLists(lists);
  undo.push(panel.close);
  return { ...panel, url: `http://${HOST}:${panel.port}` };
}

async function mock(): Promise<MockProvider> {
  const started = await startMockProvider({ catalogue: 'a' });
  undo.push(() => started.close());
  return started;
}

async function opened(): Promise<OpenIndex> {
  const index = await openIndexFile(partFile);
  if (!index.ok) throw new Error(index.error);
  return index.value;
}

/** The names in the file, in their order. */
async function namesIn(index: OpenIndex): Promise<string[]> {
  const { live, movie, series } = index.header.counts;
  const all = Array.from({ length: live + movie + series }, (_, at) => at);
  const items = await index.itemsAt(all);
  if (!items.ok) throw new Error(items.error);
  return items.value.map(({ name }) => name);
}

describe('a build on the mock provider', () => {
  it('B1 asks for the categories, then one whole list after another, and opens no stream', async () => {
    const provider = await mock();
    const before = Date.now();
    const { end } = await build(provider.url, { secrets: { ...provider.credentials } });
    expect(provider.requests().map(({ call, params }) => [call, params])).toEqual(
      ACTIONS.map((action) => [action, { action }]),
    );
    expect(provider.streams()).toEqual([]);
    expect(provider.counters().streamRequests).toBe(0);

    const { header } = await opened();
    const { builtAt, rules, counts } = header;
    expect(end).toEqual({ ok: true, builtAt, rules, counts, skipped: 0 });
    expect(header.builtAt).toBeGreaterThanOrEqual(before);
    expect(Math.min(...Object.values(header.counts))).toBeGreaterThan(0);
  });

  it('B3 tells its steps in order, the last one before the file is written', async () => {
    const provider = await mock();
    const written: boolean[] = [];
    const secrets = { ...provider.credentials };
    const { steps } = await build(provider.url, { secrets }, ({ type }) => {
      if (type === 'step') written.push(existsSync(partFile));
    });
    expect(steps).toEqual(BUILD_STEPS);
    expect(written).toEqual(BUILD_STEPS.map(() => false));
    expect(existsSync(partFile)).toBe(true);
  });
});

describe('the lists', () => {
  it('B2 does not ask for the list of a kind that has no category, and counts 0', async () => {
    const panel = await panelOf(FILMS);
    const { end, steps } = await build(panel.url);
    expect(actionsOf(panel)).toEqual([...ACTIONS.slice(0, 3), 'get_vod_streams']);
    expect(steps).toEqual(['categories', 'movie', 'saving']);
    expect(end).toMatchObject({ ok: true, counts: { live: 0, movie: 2, series: 0 } });
  });

  it('B6 gives each category its language tags and the number of its titles', async () => {
    const { url } = await panelOf({
      get_live_categories: [{ category_id: '1', category_name: 'Tunisia تونس' }],
      get_live_streams: [film(9, 'نوفا بريفو')],
      get_vod_categories: [
        { category_id: '1', category_name: 'Films VOSTFR' },
        { category_id: '2', category_name: 'FR | Phares' },
        { category_id: '3', category_name: 'Lanterns' },
      ],
      get_vod_streams: [
        film(1, 'Le Phare Gris', { category_ids: [1, 2] }),
        film(2, 'Paper Bridge', { category_id: '2' }),
      ],
    });
    await build(url);
    const { categories } = (await opened()).header;
    expect(categories.map(({ kind, id, langTags, items }) => [kind, id, langTags, items])).toEqual([
      ['live', '1', ['ar'], 1],
      ['movie', '1', ['sub'], 1],
      ['movie', '2', ['fr'], 2],
      ['movie', '3', [], 0],
    ]);
  });

  it('skips a broken entry, and counts it, as in the app', async () => {
    const { url } = await panelOf({
      get_vod_categories: [{ category_id: '1', category_name: 'Phares' }, { category_id: '2' }],
      get_vod_streams: [film(1, 'Le Phare Gris'), null, film(1, 'the same ID'), film(2, '')],
    });
    const { end, lines } = await build(url);
    expect(end).toMatchObject({ ok: true, counts: { movie: 1 }, skipped: 4 });
    expect(lines.map(({ level, fields }) => [level, fields['code'], fields['skipped']])).toEqual([
      ['warn', 'DATA_PARTIAL', 1],
      ['warn', 'DATA_PARTIAL', 3],
    ]);
  });
});

describe('the TMDB number of a title (CMP-06)', () => {
  // Pull request 4 of CMP-06 gives it a place in the file: a list of numbers, never the items.
  it('N6 is not in the items, which a device is sent as they are', async () => {
    const NUMBER = 2_000_000_001;
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: [film(1, 'Le Phare Gris', { tmdb: String(NUMBER) })],
    });
    const { end } = await build(url);
    expect(end).toMatchObject({ ok: true, counts: { movie: 1 } });
    const items = await (await opened()).itemsAt([0]);
    expect(items.ok && items.value.map(({ name }) => name)).toEqual(['Le Phare Gris']);
    expect(items.ok && items.value.filter((one) => 'tmdbId' in one)).toEqual([]);
    expect(foundIn(textOfFile(partFile), [String(NUMBER)])).toEqual([]);
  });
});

describe('what a smart category asks of the titles (US-64)', () => {
  const GENRES = 'Comedy, Drama';
  const LISTS: Lists = {
    get_live_categories: [{ category_id: '1', category_name: 'Lanterns' }],
    get_live_streams: [film(9, 'Lantern', { genre: GENRES })],
    get_vod_categories: [{ category_id: '1', category_name: 'FR | Phares' }],
    get_vod_streams: [
      film(1, 'Le Phare Gris (2019)', { genre: GENRES, rating: '8.1' }),
      film(2, 'Paper Bridge', { genre: 'Quillish', rating: '10', year: '1998' }),
      film(3, 'Moth', { genre: '', rating: '', rating_5based: 3.5 }),
      film(4, 'Bone'),
    ],
    get_series_categories: [{ category_id: '1', category_name: 'Moths' }],
    get_series: [{ series_id: 5, name: 'Moth Season', category_id: '1', genre: 'Western' }],
  };

  it('N6 a genre goes from the film and series lists into the facts, and no text of it into the file', async () => {
    const { url } = await panelOf(LISTS);
    await build(url);
    const { facts, itemsAt } = await opened();
    // No date: the provider's order, kind by kind.
    expect(facts).toEqual({
      ratings: Uint8Array.of(0, 81, 0, 70, 0, 0),
      years: Uint8Array.of(0, 2019 - 1899, 1998 - 1899, 0, 0, 0),
      languages: Uint8Array.of(0, 1, 1, 1, 1, 0),
      genres: Uint16Array.of(0, 0b100100, 0, 0, 0, 2 ** 15),
    });
    const items = await itemsAt([0, 1, 2, 3, 4, 5]);
    expect(items.ok && items.value.filter((one) => 'genre' in one)).toEqual([]);
    expect(foundIn(textOfFile(partFile), ['Comedy', 'Quillish', 'Western'])).toEqual([]);
  });

  it('N6 a genre that is the user name is no reason to leave a title out', async () => {
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: [film(1, 'Le Phare Gris', { genre: 'Aventure' }), film(2, 'Une Aventure')],
    });
    const secrets = { username: 'Aventure', password: LOGIN.password };
    const { end, news } = await build(url, { secrets });
    expect(end).toMatchObject({ counts: { movie: 1 }, skipped: 1 });
    expect((await opened()).facts?.genres).toEqual(Uint16Array.of(1));
    expect(foundIn(textOfFile(partFile) + JSON.stringify(news), ['Aventure'])).toEqual([]);
  });

  it('N8 the log says how many titles of each kind say something: numbers, and nothing else', async () => {
    const { url } = await panelOf(LISTS);
    const { told } = await build(url);
    expect(told.map(({ level, fields }) => ({ level, ...fields }))).toEqual([
      {
        ...{ level: 'info', index: INDEX, kind: 'movie', titles: 4 },
        ...{ rating: 3, ratingNotBelieved: 1, rating7: 2, rating8: 1 },
        ...{ year: 2, genre: 1, genreUnknown: 1, yearOfList: 0, genreOfList: 0, tmdbId: 0 },
      },
      {
        ...{ level: 'info', index: INDEX, kind: 'series', titles: 1 },
        ...{ rating: 0, ratingNotBelieved: 0, rating7: 0, rating8: 0 },
        ...{ year: 0, genre: 1, genreUnknown: 0, yearOfList: 0, genreOfList: 0, tmdbId: 0 },
      },
    ]);
    const words = [HOST, 'Phare', 'Moth', 'Quill', 'Comedy', 'Western', 'FR |', LOGIN.username];
    expect(foundIn(JSON.stringify(told), words)).toEqual([]);
  });

  it('N9 the name of a list gives its genre and its year to the titles that say none (US-72)', async () => {
    const { url } = await panelOf({
      get_vod_categories: [
        { category_id: '1', category_name: 'FR | Comédies' },
        { category_id: '2', category_name: 'EN | FILMS 2026' },
      ],
      get_vod_streams: [
        film(1, 'Le Phare Gris'),
        film(2, 'Une Lanterne (2019)', { genre: 'Drama' }),
        film(3, 'Paper Bridge', { category_id: '2', genre: 'Quillish' }),
        film(4, 'Harbour (1998)', { category_id: '2' }),
      ],
      get_series_categories: [{ category_id: '1', category_name: 'EN | War 2026' }],
      get_series: [{ series_id: 5, name: 'Moth Season', category_id: '1' }],
    });
    const { told } = await build(url);
    const { facts, itemsAt } = await opened();
    expect(facts?.genres).toEqual(Uint16Array.of(0b100, 0b100000, 0, 0, 2 ** 14));
    expect(facts?.years).toEqual(Uint8Array.of(0, 120, 127, 99, 0));
    expect(told.map(({ fields }) => fields)).toMatchObject([
      { kind: 'movie', year: 2, genre: 1, genreUnknown: 1, yearOfList: 1, genreOfList: 1 },
      { kind: 'series', year: 0, genre: 0, genreUnknown: 0, yearOfList: 0, genreOfList: 1 },
    ]);
    // Only to find it by: a device is sent what the provider says.
    const items = await itemsAt([2]);
    expect(items.ok && items.value.filter((one) => 'year' in one)).toEqual([]);
  });

  it('N8 says nothing of a kind without a title, nor of a list that failed', async () => {
    // The series have a category, so their list is read: it is empty.
    const films = await panelOf({
      ...FILMS,
      get_series_categories: [{ category_id: '1', category_name: 'Moths' }],
      get_series: [],
    });
    const read = await build(films.url);
    expect(read.steps).toContain('series');
    expect(read.told.map(({ fields }) => fields['kind'])).toEqual(['movie']);
    const { url } = await panelOf({ ...LISTS, get_series: (res) => res.writeHead(401).end() });
    const { end, told } = await build(url);
    expect(end.ok).toBe(false);
    expect(told.map(({ fields }) => fields['kind'])).toEqual(['movie']);
  });
});

describe('what the file holds of the account', () => {
  const hosts = encodingsOf(`http://${HOST}:8080/logo/1.png`);
  const inside = (text: string) => `http://images.example/resize?of=${text}`;
  /** In a text the panel wrote, and, in all but the first two, in the address of a picture. */
  const logins = [LOGIN.username, LOGIN.password].flatMap(encodingsOf);

  it('B4 leaves no host and no login of 8 characters or more in the unzipped file, whatever the panel put in its texts', async () => {
    const { url } = await panelOf({
      get_live_categories: [
        { category_id: '1', category_name: `## ${HOST.toUpperCase()} ##` },
        ...logins.map((login, at) => ({ category_id: `c${at}`, category_name: `for ${login}` })),
        { category_id: LOGIN.username, category_name: 'its ID' },
      ],
      get_live_streams: [
        film(1, `Welcome to ${HOST}`, { epg_channel_id: `one.${HOST}` }),
        film(2, 'its guide', { epg_channel_id: LOGIN.username }),
        film(3, 'its category', { category_id: LOGIN.username }),
      ],
      get_vod_categories: [{ category_id: '1', category_name: 'FR | Phares' }],
      get_vod_streams: [
        ...hosts.map((host, at) => film(100 + at, 'Le Phare Gris', { stream_icon: host })),
        ...hosts.map((host, at) => film(200 + at, 'Quill', { stream_icon: inside(host) })),
        ...hosts.map((host, at) => film(300 + at, `Moth ${host}`)),
        ...logins.map((login, at) => film(400 + at, 'Bone', { stream_icon: inside(login) })),
        ...logins.map((login, at) => film(500 + at, `Renew ${login} now`)),
        film(600, 'Paper Bridge', { title: `${LOGIN.password} 2019` }),
      ],
    });
    const { end, news } = await build(url);
    expect(end).toMatchObject({ ok: true });
    const text = textOfFile(partFile);
    // The file does hold what surrounded them.
    for (const word of ['Welcome to', 'Quill', 'images.example', 'source.invalid']) {
      expect(text).toContain(word);
    }
    expect(foundIn(text, WORDS)).toEqual([]);
    expect(foundIn(JSON.stringify([news, end]), WORDS)).toEqual([]);
  });

  it('B5 leaves out a title that holds the login, and counts it', async () => {
    const { url } = await panelOf({
      get_vod_categories: [
        { category_id: '1', category_name: 'Phares' },
        { category_id: '2', category_name: `For ${LOGIN.username}` },
      ],
      get_vod_streams: [
        film(1, 'Le Phare Gris'),
        ...logins.map((login, at) => film(10 + at, `Renew ${login} now`)),
        // A picture is no reason to lose its title: only the picture goes.
        film(2, 'Paper Bridge', { stream_icon: inside(encodingsOf(LOGIN.password)[3] ?? '') }),
        film(3, '100% Quill %E9'),
      ],
    });
    const { end } = await build(url);
    const names = ['Le Phare Gris', 'Paper Bridge', '100% Quill %E9'];
    expect(end).toMatchObject({ counts: { movie: names.length }, skipped: logins.length + 1 });
    const index = await opened();
    expect(await namesIn(index)).toEqual(names);
    expect(index.header.categories.map(({ id }) => id)).toEqual(['1']);
  });

  it('B5 a login of less than 8 characters can be a word, and hides no title', async () => {
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: [film(1, 'La Nuit Longue'), film(2, 'Phares')],
    });
    const { end } = await build(url, { secrets: { username: 'Longue', password: 'Phares' } });
    expect(end).toMatchObject({ counts: { movie: 2 }, skipped: 0 });
  });

  it('B5 a login of 7 characters hides nothing, one of 8 does', async () => {
    const { url } = await panelOf({
      get_vod_categories: [{ category_id: '1', category_name: 'Phares' }],
      get_vod_streams: [film(1, 'Le Lantern Noir'), film(2, 'Le Corridor Noir')],
    });
    const { end } = await build(url, { secrets: { username: 'Lantern', password: 'Corridor' } });
    expect(end).toMatchObject({ counts: { movie: 1 }, skipped: 1 });
    expect(await namesIn(await opened())).toEqual(['Le Lantern Noir']);
  });
});

describe('B7, B8 when a list fails, the build fails with it', () => {
  const failed = async (...given: Parameters<typeof build>): Promise<AppError> => {
    const { end, steps, news } = await build(...given);
    expect(steps).not.toContain('saving');
    expect(existsSync(partFile)).toBe(false);
    expect(foundIn(JSON.stringify([news, end]), WORDS)).toEqual([]);
    if (end.ok) throw new Error('it did not fail');
    return end.error;
  };
  /** Every list has something in it, and this one answers otherwise. */
  const instead = (action: keyof Lists, answer: Lists[keyof Lists]): Lists => ({
    ...FILMS,
    get_live_categories: [{ category_id: '1', category_name: 'Lanterns' }],
    get_live_streams: [film(9, 'Lantern')],
    get_series_categories: [{ category_id: '1', category_name: 'Moths' }],
    get_series: [{ series_id: 5, name: 'Moth Season' }],
    [action]: answer,
  });
  const status = (code: number, text?: string) => (res: ServerResponse) => {
    res.writeHead(code).end(text);
  };
  const block = (user: object) => (res: ServerResponse) => {
    res.end(JSON.stringify({ user_info: { auth: 1, status: 'Active', ...user } }));
  };

  it.each(ACTIONS)('B7 whichever it is: %s', async (action) => {
    const panel = await panelOf(instead(action, status(500)));
    const { code, httpStatus } = await failed(panel.url);
    expect([code, httpStatus]).toEqual(['PROVIDER_DOWN', 500]);
    // Asked again by the scheduler, and nothing after it.
    const upToIt = ACTIONS.slice(0, ACTIONS.indexOf(action));
    expect(actionsOf(panel)).toEqual([...upToIt, action, action, action, action]);
  });

  it('B8 no answer: PROVIDER_UNREACHABLE', async () => {
    const { url } = await panelOf(instead('get_vod_streams', () => undefined));
    const error = { code: 'PROVIDER_UNREACHABLE', op: 'load-category', details: 'timeout' };
    expect(await failed(url, { listMs: 100 })).toEqual(error);
  });

  it.each<[string, AppError['code'], Lists[keyof Lists], Partial<AppError>?]>([
    ['the connection is dropped', 'PROVIDER_UNREACHABLE', (res) => res.destroy()],
    ['503', 'PROVIDER_DOWN', status(503), { httpStatus: 503 }],
    ['429', 'PROVIDER_DOWN', status(429), { httpStatus: 429 }],
    ['401', 'AUTH_REFUSED', status(401), { httpStatus: 401 }],
    ['the login refused', 'AUTH_REFUSED', block({ auth: 0 })],
    ['an expired account', 'ACCOUNT_EXPIRED', block({ status: 'Expired' })],
    ['a disabled account', 'ACCOUNT_DISABLED', block({ status: 'Disabled' })],
    ['a page', 'NOT_XTREAM', status(200, '<html>PASS word</html>'), { details: 'html' }],
    ['no JSON', 'NOT_XTREAM', status(200, '[{'), { details: 'not-json' }],
  ])('B8 %s: %s', async (_what, code, answer, more = {}) => {
    const { url } = await panelOf(instead('get_vod_streams', answer));
    expect(await failed(url)).toEqual({ code, op: 'load-category', ...more });
  });

  it('B8 a name that does not exist, and an address that may not be asked: the same code', async () => {
    const op = 'load-categories';
    const code = 'PROVIDER_UNREACHABLE';
    expect(await failed('http://nowhere.example')).toEqual({ code, op });
    const { url, asked } = await panelOf(FILMS);
    // Only the log tells them apart (DESIGN.md §11).
    expect(await failed(url, { allowLoopback: false })).toEqual({
      code,
      op,
      details: 'not-allowed',
    });
    expect(asked).toEqual([]);
  });

  it('B8 a list larger than the guard lets in: CATEGORY_TOO_LARGE', async () => {
    const films = Array.from({ length: 100 }, (_, at) => film(at, 'Le Phare Gris'));
    const { url } = await panelOf(instead('get_vod_streams', films));
    expect(await failed(url, { maxBytes: 2_000 })).toMatchObject({ code: 'CATEGORY_TOO_LARGE' });
  });

  it('B8 more than the memory holds, a list or the matcher at the end: CATEGORY_TOO_LARGE', async () => {
    const tooHeavy = { code: 'CATEGORY_TOO_LARGE', op: 'load-category', details: 'too-heavy' };
    const { url } = await panelOf(FILMS);
    const inList = (step?: BuildStep): number => (step === 'movie' ? 100 : 10_000);
    expect(await failed(url, { roomAt: inList })).toMatchObject(tooHeavy);
    const atEnd = (step?: BuildStep): number => (step === 'saving' ? 100 : 10_000);
    const { end } = await build(url, { roomAt: atEnd });
    expect(end).toEqual({ ok: false, error: tooHeavy });
    expect(existsSync(partFile)).toBe(false);
    expect((await build(url, { roomAt: () => 10_000 })).end).toMatchObject({ ok: true });
  });

  it('B8 more categories than the file can say: CATEGORY_TOO_LARGE, and no list of titles is asked for', async () => {
    const many = Array.from({ length: 2_500 }, (_, at) => ({
      category_id: `${at}`,
      category_name: `Phare ${at} `.padEnd(1_000, 'x'),
    }));
    // Each list alone would fit.
    const lists = { ...instead('get_live_categories', many), get_vod_categories: many };
    const panel = await panelOf(lists);
    expect(await failed(panel.url)).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-categories',
      details: 'too-heavy',
    });
    expect(actionsOf(panel)).toEqual(ACTIONS.slice(0, 2));
    const one = await panelOf(instead('get_vod_categories', many));
    expect((await build(one.url)).end).toMatchObject({ ok: true });
  });

  it.each(['ENOSPC', 'EDQUOT', 'EACCES'])('B8 the disk refuses the file: %s', async (code) => {
    const { url } = await panelOf(FILMS);
    // Node's own words: a path, which is the index's ID.
    disk.error = Object.assign(new Error(`${code}: write '${partFile}'`), {
      code,
      syscall: 'write',
    });
    const { end, steps } = await build(url);
    expect(steps.at(-1)).toBe('saving');
    const expected = code === 'EACCES' ? 'UNKNOWN' : 'STORAGE_FULL';
    expect(end).toEqual({ ok: false, error: { code: expected, op: 'load-category' } });
  });

  it('B8 a login or an address nobody parsed is a failure, not a crash', async () => {
    expect(await failed('ftp://nowhere.example')).toMatchObject({ code: 'UNKNOWN' });
    expect(await failed('http://provider.example', { secrets: {} })).toMatchObject({
      code: 'UNKNOWN',
    });
  });
});

describe('B18 no stream that the end of the worker could cut in two', () => {
  it('is made outside of `unbroken`: one for each answer, and one for each part of the file', async () => {
    const zipped = (list: readonly unknown[]) => {
      const body = gzipSync(JSON.stringify(list));
      return (res: ServerResponse) => {
        res.setHeader('Content-Encoding', 'gzip').end(body);
      };
    };
    const many = Array.from({ length: ITEMS_PER_BLOCK + 1 }, (_, at) => film(at, `Phare ${at}`));
    const panel = await panelOf({
      get_live_categories: zipped([]),
      get_vod_categories: zipped(FILMS.get_vod_categories as readonly unknown[]),
      get_series_categories: zipped([]),
      get_vod_streams: zipped(many),
    });
    streams.made = [];
    expect((await build(panel.url)).end).toMatchObject({ ok: true });
    const { matcher, facts = {}, items } = (await opened()).header;
    const answers = actionsOf(panel).length;
    const parts = matcher.length + Object.keys(facts).length + items.length;
    expect([answers, items.length]).toEqual([4, 2]);
    expect(streams.made).toEqual(Array.from({ length: answers + parts }, () => true));
  });
});

describe('B9 an empty answer replaces no good index', () => {
  const NO_TITLE = {
    ok: false,
    error: { code: 'UNKNOWN', op: 'load-category', details: 'no-title' },
  };
  const EMPTY_FILMS: Lists = {
    ...FILMS,
    get_live_categories: [{ category_id: '1', category_name: 'Lanterns' }],
    get_live_streams: [film(9, 'Lantern')],
    get_vod_streams: [],
  };

  it('fails when the provider has no title at all', async () => {
    const nothing = await panelOf({});
    expect((await build(nothing.url)).end).toEqual(NO_TITLE);
    const onlyCategories = await panelOf({ ...FILMS, get_vod_streams: [] });
    expect((await build(onlyCategories.url)).end).toEqual(NO_TITLE);
    expect(existsSync(partFile)).toBe(false);
  });

  it('fails when a kind that has categories, and had titles in the last file, comes back empty', async () => {
    const { url } = await panelOf(EMPTY_FILMS);
    const last = { live: 1, movie: 71_234, series: 0 };
    const { end, steps } = await build(url, { last });
    expect(end).toEqual(NO_TITLE);
    expect(steps).toEqual(['categories', 'live', 'movie']);
    expect(existsSync(partFile)).toBe(false);
  });

  it('fails when a kind that had titles in the last file has no category any more', async () => {
    const panel = await panelOf(FILMS);
    const { end, steps } = await build(panel.url, { last: { live: 0, movie: 2, series: 3 } });
    expect(end).toMatchObject({ ok: false, error: { code: 'UNKNOWN', details: 'no-title' } });
    expect(steps).toEqual(['categories']);
    expect(actionsOf(panel)).toEqual(ACTIONS.slice(0, 3));
  });

  it.each([
    ['there is no last file', undefined],
    ['the last one had none either', { live: 1, movie: 0, series: 0 }],
  ])('takes the empty kind as it is when %s', async (_when, last) => {
    const { url } = await panelOf(EMPTY_FILMS);
    const { end } = await build(url, last === undefined ? {} : { last });
    expect(end).toMatchObject({ ok: true, counts: { live: 1, movie: 0, series: 0 } });
  });
});

describe('B15 masks the login and the host in the lines it sends to the log', () => {
  it('a login that is the name of what it asks for', async () => {
    let asked = 0;
    const films = FILMS.get_vod_streams as readonly unknown[];
    const { url } = await panelOf({
      ...FILMS,
      get_vod_streams: (res) => {
        asked += 1;
        if (asked === 1) res.writeHead(503).end();
        else res.end(JSON.stringify([...films, null]));
      },
    });
    const secrets = { username: 'get_vod_streams', password: 'load-category' };
    const { end, lines } = await build(url, { secrets });
    expect(end).toMatchObject({ ok: true, skipped: 1 });
    expect(lines).toEqual([
      {
        type: 'log',
        level: 'info',
        message: 'retrying a provider request',
        fields: expect.objectContaining({ endpoint: '•••', op: '•••', status: 503 }) as unknown,
      },
      {
        type: 'log',
        level: 'warn',
        message: 'skipped broken provider entries',
        fields: expect.objectContaining({ endpoint: '•••', op: '•••', skipped: 1 }) as unknown,
      },
    ]);
  });

  it('a host that is the name of what it does', async () => {
    const films = FILMS.get_vod_streams as readonly unknown[];
    const { port } = await panelOf({ ...FILMS, get_vod_streams: [...films, null] });
    const { end, lines } = await build(`http://${LOGGED_HOST}:${port}`);
    expect(end).toMatchObject({ ok: true, skipped: 1 });
    expect(lines.map(({ fields }) => fields)).toEqual([
      expect.objectContaining({ endpoint: 'get_vod_streams', op: '•••' }),
    ]);
  });
});
