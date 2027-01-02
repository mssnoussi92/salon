// `pnpm companion:memory` (QA-15, CMP-03a, CMP-03b, US-64, US-72, US-74; ADR-0011 §2, §6, 04 §6.8, gate G20):
// the memory, the searches and the categories by title of the real companion process against their
// limits, all of it over its API: idle; an index build; a hundred searches in five accounts; the first
// and the last page of five smart categories in them, and of four of Salon's own, with a thousand lists
// named; the rails of films and series; as many indexes in memory as it keeps; an entry, then a rail,
// asked of 12 and of 22 accounts at once, and the rail once more after a search in all of them, and of a
// companion that has just started; and a build beside all that, as staging has it. Exit 1 above any limit.
//
//   pnpm build && pnpm companion:memory                     the QA-04 catalogue, from the mock provider
//   pnpm build && pnpm companion:memory --large-account     lists as large as the largest measured
//
// Linux only (/proc). It takes no address: nothing but the panel it starts can be asked.
import { copyFileSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import type { CatalogueKind, IndexId } from '@salon/core/domain';
import { fillIndexFile } from '../src/modules/search-index/fill-file.ts';
import { fillFileOf, indexFileOf, openIndexFile } from '../src/modules/search-index/index-file.ts';
import { judge } from './budget.ts';
import {
  askShelves,
  askTitles,
  buildIndex,
  entriesOf,
  filledUp,
  FILTERS,
  PAGE,
  queriesFrom,
  RAILS,
  residentsOf,
  searchIndex,
  titlesOf,
  type Asked,
  type AskedRail,
  type Hidden,
  type Searched,
} from './index-driver.ts';
import {
  PANELS,
  peakDuring,
  startCompanion,
  startPanel,
  stop,
  type Companion,
} from './processes.ts';

/** How long memory takes to settle after a start or a load, and how long it is then watched. */
const SETTLE_MS = 3_000;
const WATCH_MS = 1_000;
/** Everything together: past it something hangs. */
const GIVE_UP_MS = 300_000;

/** A household's accounts: each search asks every one of them (OD-14, OD-15). */
const ACCOUNTS = 5;
/** Households with more accounts than the companion keeps indexes in memory for a search. */
const MANY = [12, 22] as const;
/** Each of Salon's entries is opened twice in each of them. */
const OPENINGS = 8;
const SEARCHES = 100;
/** Of every filter in every account: a hundred first pages, and as many last ones; of Salon's entries, 80. */
const ROUNDS = 4;
/** The start of many a title, in the languages of the household. */
const FIRST_WORDS = ['a', 'l', 'm', 'p', 's', 'le', 'the', 'ا', 'م', 'ال'];

async function settled(companion: Companion): Promise<number> {
  await pause(SETTLE_MS);
  return peakDuring(companion, pause(WATCH_MS));
}

const percentile = (values: readonly number[], share: number): number =>
  values.slice().sort((a, b) => a - b)[Math.ceil(values.length * share) - 1] ?? Number.NaN;

/**
 * Of the categories that titles are in, a third to hide and every other one of films to ask for by its
 * name. Not of the header's: the mock provider's lists of categories are its small ones, and don't name
 * those of the QA-04 titles.
 */
async function listsIn(file: string): Promise<{ hidden: Hidden; named: readonly string[] }> {
  const index = await openIndexFile(file);
  if (!index.ok) throw new Error(`the index file: ${index.error}`);
  const { places } = index.value.rows;
  const idsOf = (kind: CatalogueKind, oneIn: number) => {
    const all = places.filter((one) => one.kind === kind).flatMap(({ categoryIds }) => categoryIds);
    return [...new Set(all)].filter((_, at) => at % oneIn === 0);
  };
  return {
    hidden: { live: idsOf('live', 3), movie: idsOf('movie', 3), series: idsOf('series', 3) },
    named: idsOf('movie', 2),
  };
}

const inMs = (times: readonly number[]) => times.map((ms) => ms.toFixed(0)).join(', ');
const spread = (times: readonly number[]) =>
  `P50 ${inMs([percentile(times, 0.5)])}, P95 ${inMs([percentile(times, 0.95)])}, ` +
  `longest ${inMs([Math.max(...times)])} ms`;

async function main(args: string[]): Promise<number> {
  const options = { 'large-account': { type: 'boolean', default: false } } as const;
  const { values } = parseArgs({ args, options });
  const name = values['large-account'] ? 'large-account' : 'qa-04';
  const { titles: expected } = PANELS[name];

  const started = performance.now();
  const state = mkdtempSync(join(tmpdir(), 'salon-companion-memory-'));
  const panel = await startPanel(name);
  let companion: Companion | undefined;
  const cleanUp = async () => {
    if (companion !== undefined) await stop(companion.process);
    await stop(panel.child);
    rmSync(state, { recursive: true, force: true });
  };
  const giveUp = setTimeout(() => {
    process.stderr.write(`companion memory: not done after ${String(GIVE_UP_MS / 1000)} s\n`);
    void cleanUp().then(() => process.exit(1));
  }, GIVE_UP_MS);

  /** Builds the account's index; its peak, and its file. */
  const build = async (into: Companion) => {
    const from = performance.now();
    const building = buildIndex(into, panel.account);
    const peakMb = await peakDuring(into, building);
    const ms = performance.now() - from;
    const { titles, indexId } = await building;
    if (titles !== expected) {
      throw new Error(`the build: ${String(titles)} titles, not ${String(expected)}`);
    }
    return { peakMb, ms, file: indexFileOf(join(state, 'index'), indexId as IndexId) };
  };

  try {
    companion = await startCompanion(state);
    const idleMb = await settled(companion);
    const first = await build(companion);
    await stop(companion.process);

    // The same titles in accounts of their own: a file doesn't say whose it is.
    const accounts = Array.from({ length: Math.max(...MANY) }, (_, at) =>
      at.toString(16).padStart(32, '0'),
    );
    const fileOf = (id: string) => indexFileOf(join(state, 'index'), id as IndexId);
    for (const id of accounts.slice(1)) copyFileSync(first.file, fileOf(id));
    renameSync(first.file, fileOf(accounts[0] as string));
    const fileMb = statSync(fileOf(accounts[0] as string)).size / 1024 / 1024;
    const { hidden, named } = await listsIn(fileOf(accounts[0] as string));

    /** The last of all their rails from a companion that has just started, and opens every file. */
    const firstRails = async (): Promise<number> => {
      const started = await startCompanion(state);
      companion = started;
      const from = performance.now();
      await Promise.all(
        accounts.map((id) => askShelves(started, id, RAILS[0] as AskedRail, hidden)),
      );
      const ms = performance.now() - from;
      await stop(started.process);
      return ms;
    };
    const firstAsBuilt = await firstRails();
    // As a stretch of the film database leaves them: no rail has to read the lists' names.
    const asBuilt = join(state, 'as-built');
    copyFileSync(fileOf(accounts[0] as string), asBuilt);
    const sorted = await fillIndexFile({
      ...{ dir: join(state, 'index'), indexId: accounts[0] as IndexId, known: () => undefined },
      ...{ now: () => Date.now(), signal: new AbortController().signal },
      unbroken: (make) => make(),
    });
    if (sorted === 'stopped' || !sorted.ok) throw new Error('the index file: not sorted');
    const filled = fillFileOf(join(state, 'index'), accounts[0] as IndexId);
    for (const id of accounts) copyFileSync(filled, fileOf(id));
    const firstSorted = await firstRails();
    for (const id of accounts) copyFileSync(asBuilt, fileOf(id));

    // A new process, so that what the build left behind doesn't count as an index.
    companion = await startCompanion(state);
    const running = companion;
    const before = await settled(running);
    const sizes: number[] = [];
    const search = async (id: string, q: string): Promise<Searched> => {
      const searched = await searchIndex(running, id, q, hidden);
      sizes.push(searched.bytes);
      return searched;
    };
    /** Whichever question's turn it is. */
    const page = async (id: string, turn: number, offset = 0, questions = FILTERS) => {
      const asked = questions[turn % questions.length] as Asked;
      const answered = await askTitles(running, id, asked, offset, hidden);
      sizes.push(answered.bytes);
      return answered;
    };
    /** By the names of the lists: no film database has been through these indexes. */
    const rail = async (id: string, turn: number): Promise<number> => {
      const asked = RAILS[turn % RAILS.length] as AskedRail;
      const { ms, bytes } = await askShelves(running, id, asked, hidden);
      sizes.push(bytes);
      return ms;
    };
    const everywhere = (ids: readonly string[], q: string) =>
      Promise.all(ids.map((id) => search(id, q)));

    const household = accounts.slice(0, ACCOUNTS);
    const reloads: number[] = [];
    for (const id of household) reloads.push((await search(id, 'pa')).ms);
    const titles: string[] = [];
    for (const word of FIRST_WORDS) {
      titles.push(...titlesOf((await search(household[0] as string, word)).results));
    }
    const queries = queriesFrom(titles, SEARCHES);
    const times: number[] = [];
    for (const [at, q] of queries.entries()) {
      times.push((await search(household[at % ACCOUNTS] as string, q)).ms);
    }
    const together: number[] = [];
    for (const q of queries.slice(0, 20)) {
      const from = performance.now();
      await everywhere(household, q);
      together.push(performance.now() - from);
    }
    /** The first page of each question in each account, and the last. */
    const pagesOf = async (questions: readonly Asked[]) => {
      const first: number[] = [];
      /** The furthest there is: the same pass from the start, then titles of the oldest blocks. */
      const last: number[] = [];
      const totals = new Set<number>();
      let largest = 0;
      for (let round = 0; round < ROUNDS * questions.length; round += 1) {
        for (const id of household) {
          const start = await page(id, round, 0, questions);
          const end = await page(id, round, Math.max(0, start.total - PAGE), questions);
          totals.add(start.total);
          first.push(start.ms);
          last.push(end.ms);
          largest = Math.max(largest, start.bytes, end.bytes);
        }
      }
      return { first, last, totals, largest };
    };
    const smart = await pagesOf(FILTERS);
    const entries = entriesOf(named);
    const salon = await pagesOf(entries);
    const rails: number[] = [];
    for (let round = 0; round < ROUNDS * RAILS.length; round += 1) {
      for (const id of household) rails.push(await rail(id, round));
    }
    const householdMb = (await settled(running)) - before;
    // As many as it keeps, all of them in use.
    for (const id of accounts) await search(id, 'pa');
    const kept = await residentsOf(running);
    for (let times = 0; times < 3 * SEARCHES; times += 1) {
      const id = accounts[accounts.length - 1 - (times % kept)] as string;
      await search(id, queries[times % SEARCHES] as string);
      await page(id, times);
      await rail(id, times);
    }
    let residentIndexesMb = (await settled(running)) - before;

    // An entry of a whole household, then its rail: an answer of each account, asked at once. The
    // companion keeps the titles of them all, and the words of fewer.
    const openings: string[] = [];
    const questions = {
      'an entry': async (id: string, round: number) => (await page(id, round, 0, entries)).ms,
      'a rail': rail,
    };
    for (const [what, answerOf] of Object.entries(questions)) {
      for (const count of MANY) {
        const all: number[] = [];
        const soonest: number[] = [];
        for (let round = 0; round < OPENINGS; round += 1) {
          const from = performance.now();
          const answers = accounts.slice(0, count).map((id) => answerOf(id, round));
          soonest.push(await Promise.race(answers));
          await Promise.all(answers);
          all.push(performance.now() - from);
        }
        const mb = (await settled(running)) - before;
        residentIndexesMb = Math.max(residentIndexesMb, mb);
        openings.push(
          `${what} of ${String(count)} accounts: the first answer P50 ` +
            `${inMs([percentile(soonest, 0.5)])} ms, the last ${spread(all)}, ` +
            `${mb.toFixed(0)} MB above idle`,
        );
      }
    }

    await everywhere(accounts, queries[0] as string);
    const railsFrom = performance.now();
    await Promise.all(accounts.map((id) => rail(id, 0)));
    openings.push(
      `a rail of ${String(accounts.length)} accounts right after a search in all of them: the last ` +
        `${inMs([performance.now() - railsFrom])} ms; the first time after a start: the last ` +
        `${inMs([firstSorted])} ms, and ${inMs([firstAsBuilt])} from files that only a build has made`,
    );

    // Staging has no room for both: what was in memory must be gone when the build needs it, and
    // stay so while a person goes on searching.
    let isBuilding = true;
    const second = build(running).finally(() => (isBuilding = false));
    let during = 0;
    while (isBuilding) {
      await everywhere(household, queries[during % SEARCHES] as string);
      await Promise.all(household.map((id) => page(id, during)));
      await Promise.all(household.map((id) => rail(id, during)));
      during += 1;
    }
    const { peakMb: besideMb } = await second;

    const { ok, lines } = judge({
      idleMb: Math.max(idleMb, before),
      buildPeakMb: Math.max(first.peakMb, besideMb),
      residentIndexesMb,
      // The fastest: a busy machine makes one slow, a slower file makes all of them slow.
      reloadMs: Math.min(...reloads),
      searchP95Ms: percentile(times, 0.95),
      // The rail too: it is one pass over the same rows, and has the same limit.
      titlesP95Ms: Math.max(
        ...[smart, salon].flatMap(({ first, last }) =>
          [first, last].map((ms) => percentile(ms, 0.95)),
        ),
        percentile(rails, 0.95),
      ),
      answerKb: Math.max(...sizes) / 1000,
    });
    process.stdout.write(
      `companion memory and search (ADR-0011 §2, §6), ${name}, ${String(expected)} titles\n  ` +
        `${lines.join('\n  ')}\n` +
        `build peaks: ${first.peakMb.toFixed(0)} MB alone, ${besideMb.toFixed(0)} MB with ` +
        `${String(during)} searches, pages of titles and rails in ${String(ACCOUNTS)} accounts ` +
        `meanwhile\n` +
        `reloads: ${inMs(reloads)} ms; searches: P50 ${inMs([percentile(times, 0.5)])}, ` +
        `longest ${inMs([Math.max(...times)])} ms\n` +
        [
          { what: 'smart categories', ...smart },
          { what: `Salon’s entries, ${String(filledUp(named).length)} lists named`, ...salon },
        ]
          .map(
            ({ what, first, last, totals, largest }) =>
              `${what}, of ${[...totals].join(', ')} titles: the first page ${spread(first)}; ` +
              `the last ${spread(last)}; the largest ${(largest / 1000).toFixed(0)} KB\n`,
          )
          .join('') +
        `rails of films and series: ${spread(rails)}\n` +
        `not judged, asked at once: ${openings.join('; ')}\n` +
        `not judged: ${String(ACCOUNTS)} accounts asked at once, P50 and P95 ` +
        `${inMs([percentile(together, 0.5), percentile(together, 0.95)])} ms; ` +
        `their indexes ${householdMb.toFixed(0)} MB above idle, and it keeps ${String(kept)}; ` +
        `the build ${(first.ms / 1000).toFixed(1)} s; the file ${fileMb.toFixed(1)} MB; ` +
        `${((performance.now() - started) / 1000).toFixed(0)} s in all\n`,
    );
    return ok ? 0 : 1;
  } finally {
    clearTimeout(giveUp);
    await cleanUp();
  }
}

process.exitCode = await main(process.argv.slice(2));
