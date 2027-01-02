// `pnpm companion:films` (CMP-06; ADR-0011 §6; docs/briefs/CMP-06.md §5, §8): a pass of the film
// database beside a household that searches, in the real companion process: its memory, and the limits
// of a search, of a page of titles, of the rail by origin (CMP-08) and of an index opened again; then the
// memory of a build that comes after it. Exit 1 above any limit.
//
//   pnpm build && pnpm companion:films [--household] [--no-people]
//
// Five accounts have 133,647 invented films and series, as many as the five measured (docs/09 §2.7).
// Most were asked about before, so the whole cache is there, and every file is written again when the
// stretch starts and once more at its end. What is left takes it about two minutes. The cache is as
// large as the whole household's (CMP-08): answers about 400,000 titles, and beside them the file of
// the release before with its own. `--household`: 600,000 titles in twenty accounts, each in the cache but
// for the few that are left, so that a stretch has the most to write again.
//
// What the pages ask about people (UI-23) is there in full when the stretch starts, as after a week of
// pages (fill-people.ts). `--no-people`: nobody asks about them, to know what they add.
//
// The build is the release's own code in bundles of this file's: the server with the notice, and the
// stretch's worker with an agent that connects to the stand-in (film-server.ts). Nothing leaves this
// machine. Linux only (/proc).
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import {
  itemTitleOf,
  type Category,
  type IndexId,
  type ItemSummary,
  type SmartKind,
} from '@salon/core/domain';
import { build } from 'rolldown';
import { serverConfig, stretchConfig, workerConfig } from '../rolldown.config.ts';
import { createIndexFileMaker, indexFileOf } from '../src/modules/search-index/index-file.ts';
import { CACHE_FILES, openTmdbCache } from '../src/modules/tmdb/cache.ts';
import { questionsOf } from '../src/modules/tmdb/question.ts';
import { BUDGET } from './budget.ts';
import {
  askShelves,
  askTitles,
  buildIndex,
  FILTERS,
  FILM_RAIL,
  openedOn,
  PAGE,
  queriesFrom,
  RAILS,
  searchIndex,
  someoneIn,
  titlesOf,
  type AskedRail,
} from './index-driver.ts';
import {
  peakDuring,
  startCompanion,
  startPanel,
  startUntil,
  stop,
  type Account,
  type Companion,
} from './processes.ts';

const isHousehold = process.argv.includes('--household');
const withPeople = !process.argv.includes('--no-people');
const TITLES = isHousehold ? 600_000 : 133_647;
/** Of all titles: one large account, as measured, and the smaller ones. */
const SHARES = isHousehold
  ? [0.14, ...Array.from({ length: 19 }, () => 0.86 / 19)]
  : [0.5, 0.2, 0.15, 0.1, 0.05];
/** Of other accounts too, as counted on 2026-12-26; then those that the release before kept. */
const CACHED = Math.max(400_000, TITLES);
const KEPT_BEFORE = 132_390;
/** So many were never asked about; half have a number that isn't confirmed: at 4 a second, 112 s. */
const LEFT = 300;
const GIVE_UP_MS = isHousehold ? 800_000 : 400_000;
/** What the baseline takes, without the film database. */
const ALONE_MS = 15_000;
const SETTLE_MS = 3_000;

/** Of films, which come after the series: some of them are in each account. */
const FILM_IDS = Array.from({ length: 2_000 }, (_, at) => String(TITLES - at));

/** Of each kind in an account: as the names of lists say where their titles were made, or don't. */
const LISTS = 200;
const LIST_NAMES = [
  ...['AR | New', 'AR | Egyptian', 'AR | Tunisian Series', 'AR | Khaliji', 'AR | DUBBED'],
  ...['FR | Action', 'FR | VOSTFR', 'FR | Séries Turques', 'EN | Netflix', 'ASIA | Korean'],
  ...['ES | Estrenos', '4K UHD', 'Collection'],
] as const;
const CATEGORIES: readonly Category[] = (['movie', 'series'] as const).flatMap((kind: SmartKind) =>
  Array.from({ length: LISTS }, (_, at) => ({
    ...{ kind, id: String(at), order: at, adult: false, langTags: [] },
    name: `${LIST_NAMES[at % LIST_NAMES.length] as string} ${String(at)}`,
  })),
);
/** What the film database says of most titles, language and country: every group, every region. */
const MADE_IN = [
  ...[['ar', 'EG'] as const, ['ar', 'TN'] as const, ['ar', 'SA'] as const, ['ar', 'SY'] as const],
  ...[['fr', 'FR'] as const, ['en', 'US'] as const, ['tr', 'TR'] as const, ['ko', 'KR'] as const],
  ...[['hi', 'IN'] as const, ['es', 'MX'] as const, ['it', 'IT'] as const],
];

/** From a program of the fixtures', as the benchmark's panels are: no code of theirs is imported here. */
function inventedTitles(): ItemSummary[] {
  const program = new URL('../../../packages/test-fixtures/bench/film-titles.ts', import.meta.url);
  const args = [fileURLToPath(program), String(TITLES)];
  const said = execFileSync(process.execPath, args, { maxBuffer: 64 * 1024 * 1024 });
  const named = JSON.parse(said.toString('utf8')) as [kind: 'movie' | 'series', name: string][];
  return named.map(([kind, name], at) => {
    const { year = 2020, ...title } = itemTitleOf(name);
    return {
      kind,
      ...{ id: String(at + 1), name, ...title, year, addedAt: 1_700_000_000_000 + at },
      categoryIds: [String(at % LISTS)],
      ...(at % 2 === 0 ? { tmdbId: 2_000_000_000 + at } : {}),
    };
  });
}

/** The accounts' index files; gives their IDs. */
async function putIndexes(dir: string, titles: readonly ItemSummary[]): Promise<IndexId[]> {
  // Films and series in each: every account takes its share of both.
  const shareOf = (at: number): number => {
    // In another order than the kinds, which come in turn.
    const place = ((at * 7_919) % TITLES) / TITLES;
    let end = 0;
    const found = SHARES.findIndex((share) => place < (end += share));
    return found < 0 ? SHARES.length - 1 : found;
  };
  const makers = SHARES.map(() => createIndexFileMaker(CATEGORIES));
  for (const [at, title] of titles.entries()) {
    makers[shareOf(at)]?.add(title.kind === 'series' ? 'series' : 'movie', title);
  }
  const ids: IndexId[] = [];
  for (const [at, maker] of makers.entries()) {
    const id = at.toString(16).padStart(32, '0') as IndexId;
    await maker.write(indexFileOf(dir, id), Date.now());
    ids.push(id);
  }
  return ids;
}

/**
 * The answers about all of them but `LEFT`: comedies, each of a year, an origin, a vote and a number of
 * its own, every third one nothing. Then those about titles that no file here has, and the file of the
 * release before: 16 bytes each, cache.ts.
 */
async function putAnswers(file: string, before: string, titles: readonly ItemSummary[]) {
  const cache = await openTmdbCache(file, Date.now);
  const every = Math.floor(titles.length / LEFT);
  const facts = {
    ...{ genres: 0b100, year: 121, rating: 7200, votes: 300 },
    ...{ language: 'en', countries: ['US'], tmdbId: 1, imdbId: 1 },
  };
  const factsOf = (at: number) => {
    const [language, country] = MADE_IN[at % MADE_IN.length] as (typeof MADE_IN)[number];
    return {
      ...{ ...facts, language, countries: [country], year: 60 + (at % 68) },
      ...{ rating: 5_000 + ((at * 7) % 4_500), votes: 200 + (at % 9_000) },
      tmdbId: 1 + ((at * 7_919) % 1_400_000),
    };
  };
  for (const [at, title] of titles.entries()) {
    if (at % every === 0) continue;
    const its = at % 3 === 0 ? null : factsOf(at);
    for (const question of questionsOf(title, [])) cache.set(question, its);
  }
  for (let at = titles.length; at < CACHED; at += 1) {
    cache.set({ kind: 'movie', words: `film ${String(at)}`, by: { number: at } }, facts);
  }
  await cache.save();

  const records = randomBytes(KEPT_BEFORE * 16);
  for (let at = 0; at < records.length; at += 16) {
    records.writeUInt16LE(Math.floor(Date.now() / 86_400_000), at + 8);
    records.writeUInt8(1, at + 12);
  }
  const header = Buffer.from('SALTMDB1--------');
  header.writeUInt32LE(KEPT_BEFORE, 8);
  header.writeUInt32LE(crc32(records), 12);
  writeFileSync(before, Buffer.concat([header, records]));
}

/** The release's code, but for the address its worker connects to. */
async function buildBundles(out: string, port: string, ca: string): Promise<string> {
  const pathOf = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  const to = JSON.stringify({ host: '127.0.0.1', port: Number(port), ca });
  const entry = join(out, 'entry.ts');
  mkdirSync(out);
  writeFileSync(
    entry,
    `import { Agent } from 'node:https';
import { workStretch } from ${JSON.stringify(pathOf('../src/modules/tmdb/work-stretch.ts'))};
await workStretch(new Agent({ keepAlive: true, maxSockets: 1, ...${to} }));
`,
  );
  const into = (config: typeof stretchConfig, file: string) =>
    build({ ...config, output: { format: 'esm', file: join(out, file) } });
  const fillPeople = pathOf('./fill-people.ts');
  const server = serverConfig(true);
  const define = {
    ...server.transform?.define,
    FILM_SERVER: to,
    WITH_PEOPLE: JSON.stringify(withPeople),
  };
  await into(
    {
      ...server,
      transform: { ...server.transform, define },
      plugins: [
        {
          name: 'fill-people',
          // The two that `fill-people.ts` stands for, and itself asks for.
          resolveId: (id, importer) =>
            importer !== fillPeople && /^\.\/.*\b(people|passes)\.ts$/.test(id) ? fillPeople : null,
        },
      ],
    },
    'server.mjs',
  );
  await into(workerConfig, 'index-worker.mjs');
  await into({ ...stretchConfig, input: entry }, 'tmdb-worker.mjs');
  const dist = fileURLToPath(new URL('../../../dist/companion', import.meta.url));
  symlinkSync(join(dist, 'node_modules'), join(out, 'node_modules'));
  writeFileSync(join(out, 'version.json'), '{"version":"0.0.0","buildId":"bench"}');
  return join(out, 'server.mjs');
}

const percentile = (values: readonly number[], share: number): number =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * share) - 1] ?? Number.NaN;

interface Used {
  readonly peakMb: number;
  /** Once it is over, with the same indexes in memory. */
  readonly afterMb: number;
  /** Of a build that starts then, as large as the largest account measured, with searches beside it. */
  readonly buildMb: number;
  readonly searches: number[];
  readonly pages: number[];
  /** Of films and of series, by origin: by the names of the lists before a stretch, sorted after it. */
  readonly rails: number[];
  /** How many of those were of a sorted index. */
  readonly sorted: number;
  /** Of an actor's films, in a sorted index (UI-23). */
  readonly actors: number[];
  /** Of the companion's own line for each index that it opened. */
  readonly openings: number[];
  /** The line of the stretch, when there was one. */
  readonly stretch: Readonly<Record<string, unknown>> | undefined;
}

/** The one that runs, for whoever ends the benchmark before its time. */
let companion: Companion | undefined;

/** A person searches in each account and opens a category, until the stretch or the time is over. */
async function useIt(
  bundle: string,
  state: string,
  ids: readonly IndexId[],
  account: Account,
  more: Readonly<Record<string, string>>,
  ms: number,
): Promise<Used> {
  const running = await startCompanion(state, bundle, more);
  companion = running;
  try {
    const searches: number[] = [];
    const pages: number[] = [];
    const rails: number[] = [];
    let sorted = 0;
    const actors: number[] = [];
    let theirs: Awaited<ReturnType<typeof someoneIn>> | undefined;
    const openings: number[] = [];
    let stretch: Used['stretch'];
    let turns: (at: number) => Promise<void> = () => Promise.resolve();
    let rest = '';
    running.process.stdout?.on('data', (chunk: Buffer) => {
      const lines = `${rest}${chunk.toString('utf8')}`.split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        const { msg, ...fields } = JSON.parse(line) as Record<string, unknown>;
        if (msg === 'index opened') openings.push(Number(fields['ms']));
        if (msg === 'film database stretch ended') stretch = fields;
      }
    });
    const until = performance.now() + ms;
    const work = async (): Promise<void> => {
      const first = ids[0] as IndexId;
      const found: string[] = [];
      for (const word of ['a', 'l', 'm', 'the', 'ا', 'ال']) {
        found.push(...titlesOf((await searchIndex(running, first, word, {})).results));
      }
      const queries = queriesFrom(found, 100);
      const turn = async (at: number): Promise<void> => {
        const id = ids[at % ids.length] as IndexId;
        const query = queries[at % queries.length] as string;
        searches.push((await searchIndex(running, id, query, {})).ms);
        const asked = FILTERS[FILTERS.length - 1] as (typeof FILTERS)[number];
        const { total, ms } = await askTitles(running, id, asked, 0, {});
        const last = await askTitles(running, id, asked, Math.max(0, total - PAGE), {});
        pages.push(ms, last.ms);
        const { rail, ms: railMs } = await askShelves(
          running,
          id,
          // Not the same rail each time that an account has its turn.
          RAILS[Math.floor(at / ids.length) % RAILS.length] as AskedRail,
          {},
        );
        rails.push(railMs);
        if (rail.isSorted) {
          sorted += 1;
          theirs ??= await someoneIn(running, id, FILM_IDS);
          actors.push((await askTitles(running, id, theirs, 0, {})).ms);
        }
        const entries = openedOn((await askShelves(running, id, FILM_RAIL, {})).rail);
        const entry = entries[at % entries.length];
        if (entry === undefined) throw new Error('a rail without an entry to open');
        const opened = await askTitles(running, id, entry, 0, {});
        pages.push(opened.ms);
        await pause(50);
      };
      turns = turn;
      for (let at = 0; stretch === undefined && performance.now() < until; at += 1) await turn(at);
      // Each file was written again a moment ago: they are opened again now.
      for (let at = 0; at < 2 * ids.length; at += 1) await turn(at);
    };
    const peakMb = await peakDuring(running, work());
    await pause(SETTLE_MS);
    const afterMb = await peakDuring(running, pause(1_000));
    let isBuilding = true;
    const building = buildIndex(running, account).finally(() => (isBuilding = false));
    const beside = async (): Promise<void> => {
      for (let at = 0; isBuilding; at += 1) await turns(at);
    };
    const measured = {
      ...{ searches: [...searches], pages: [...pages], openings: [...openings] },
      ...{ rails: [...rails], sorted, actors: [...actors] },
    };
    const buildMb = await peakDuring(running, Promise.all([building, beside()]));
    return { peakMb, afterMb, buildMb, ...measured, stretch };
  } finally {
    await stop(running.process);
  }
}

const inMs = (values: readonly number[]): string =>
  `P95 ${percentile(values, 0.95).toFixed(0)}, longest ${Math.max(...values).toFixed(0)} ms ` +
  `(${String(values.length)})`;
const lineOf = (
  name: string,
  { peakMb, afterMb, buildMb, searches, pages, rails, sorted, actors, openings }: Used,
): string =>
  `${name}: ${peakMb.toFixed(0)} MB at the peak, ${afterMb.toFixed(0)} after it, ${buildMb.toFixed(0)} in a build that follows; searches ${inMs(searches)}; pages ${inMs(pages)}; ` +
  `rails ${inMs(rails)}, ${String(sorted)} of them sorted; ` +
  (actors.length === 0 ? '' : `an actor’s films ${inMs(actors)}; `) +
  `indexes opened ${inMs(openings)}\n`;

async function main(): Promise<number> {
  const base = mkdtempSync(join(tmpdir(), 'salon-film-pass-'));
  const { child: films, match } = await startUntil(
    /^film server: (\d+) (\S+);/m,
    [fileURLToPath(new URL('./film-server.ts', import.meta.url))],
    {},
  );
  const panel = await startPanel('large-account');
  const cleanUp = async (): Promise<void> => {
    if (companion !== undefined) await stop(companion.process);
    await stop(films);
    await stop(panel.child);
    rmSync(base, { recursive: true, force: true });
  };
  const giveUp = setTimeout(() => {
    process.stderr.write(`companion films: not done after ${String(GIVE_UP_MS / 1000)} s\n`);
    process.exitCode = 1;
    void cleanUp().then(() => process.exit());
  }, GIVE_UP_MS);
  try {
    const [, port = '', ca = ''] = match;
    const certificate = Buffer.from(ca, 'base64').toString('utf8');
    const bundle = await buildBundles(join(base, 'bundle'), port, certificate);
    for (const folder of ['index', 'tmdb']) mkdirSync(join(base, folder));
    const titles = inventedTitles();
    const ids = await putIndexes(join(base, 'index'), titles);
    const alone = await useIt(bundle, base, ids, panel.account, {}, ALONE_MS);

    // The build's own: with it there, the next one would have nothing to do.
    for (const name of readdirSync(join(base, 'index'))) {
      if (!ids.some((id) => name.startsWith(id))) rmSync(join(base, 'index', name));
    }
    const [cacheFile, before] = CACHE_FILES.map((name) => join(base, 'tmdb', name)) as [
      string,
      string,
    ];
    mkdirSync(join(base, 'tmdb'), { recursive: true });
    await putAnswers(cacheFile, before, titles);
    const keyFile = join(base, 'tmdb.token');
    writeFileSync(keyFile, 'KEY-PART-1.KEY-PART-2.KEY-PART-3\n');
    const settings = { SALON_TMDB: '1', SALON_TMDB_TOKEN_FILE: keyFile };
    const during = await useIt(bundle, base, ids, panel.account, settings, GIVE_UP_MS);

    const { asked, matched, written, why } = during.stretch ?? {};
    // A stretch that did less than it should would measure nothing.
    const hasFilled = Number(asked) >= LEFT && matched !== 0 && Number(written) > 0;
    const isWhole = why === 'done' && hasFilled && alone.sorted === 0 && during.sorted > 0;
    const isOk =
      isWhole &&
      Math.max(during.peakMb, during.buildMb) <= BUDGET.buildPeakMb &&
      percentile(during.searches, 0.95) <= BUDGET.searchP95Ms &&
      percentile(during.pages, 0.95) <= BUDGET.titlesP95Ms &&
      percentile(during.actors, 0.95) <= BUDGET.titlesP95Ms &&
      [alone, during].every(({ rails }) => percentile(rails, 0.95) <= BUDGET.titlesP95Ms) &&
      Math.max(...during.openings) <= BUDGET.reloadMs;
    process.stdout.write(
      `companion films (ADR-0011 §6), ${String(titles.length)} titles in ${String(ids.length)} ` +
        `accounts: ${isOk ? 'ok' : 'ABOVE'}\n` +
        `limits: ${String(BUDGET.buildPeakMb)} MB; ${String(BUDGET.searchP95Ms)}, ` +
        `${String(BUDGET.titlesP95Ms)} and ${String(BUDGET.reloadMs)} ms\n` +
        lineOf('alone', alone) +
        lineOf('beside a stretch', during) +
        `the cache ${(statSync(cacheFile).size / 1024 / 1024).toFixed(1)} MB; ` +
        `the stretch ${JSON.stringify(during.stretch)}\n`,
    );
    return isOk ? 0 : 1;
  } finally {
    clearTimeout(giveUp);
    await cleanUp();
  }
}

process.exitCode = await main();
