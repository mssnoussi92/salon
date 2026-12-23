// `pnpm companion:memory` (QA-15, CMP-03a, CMP-03b; ADR-0011 §2, §6, 04 §6.8, gate G20): the memory
// and the searches of the real companion process against their limits, all of it over its API: idle;
// an index build; a hundred searches in five accounts; as many indexes in memory as it keeps; and a
// build beside them, as staging has it. Exit 1 above any limit.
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
import type { IndexId } from '@salon/core/domain';
import { indexFileOf, readIndexHeader } from '../src/modules/search-index/index-file.ts';
import { judge } from './budget.ts';
import {
  buildIndex,
  queriesFrom,
  residentsOf,
  searchIndex,
  titlesOf,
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
const GIVE_UP_MS = 180_000;

/** A household's accounts: each search asks every one of them (OD-14, OD-15). */
const ACCOUNTS = 5;
/** More than the companion keeps in memory. */
const TOO_MANY = 12;
const SEARCHES = 100;
/** The start of many a title, in the languages of the household. */
const FIRST_WORDS = ['a', 'l', 'm', 'p', 's', 'le', 'the', 'ا', 'م', 'ال'];

async function settled(companion: Companion): Promise<number> {
  await pause(SETTLE_MS);
  return peakDuring(companion, pause(WATCH_MS));
}

const percentile = (values: readonly number[], share: number): number =>
  values.slice().sort((a, b) => a - b)[Math.ceil(values.length * share) - 1] ?? Number.NaN;

/** A third of the categories. */
async function hiddenIn(file: string): Promise<Hidden> {
  const header = await readIndexHeader(file);
  if (!header.ok) throw new Error(`the index file: ${header.error}`);
  const { categories } = header.value;
  const third = categories.filter((_, at) => at % 3 === 0);
  const idsOf = (kind: string) => third.filter((one) => one.kind === kind).map(({ id }) => id);
  return { live: idsOf('live'), movie: idsOf('movie'), series: idsOf('series') };
}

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
    const accounts = Array.from({ length: TOO_MANY }, (_, at) => at.toString(16).padStart(32, '0'));
    const fileOf = (id: string) => indexFileOf(join(state, 'index'), id as IndexId);
    for (const id of accounts.slice(1)) copyFileSync(first.file, fileOf(id));
    renameSync(first.file, fileOf(accounts[0] as string));
    const fileMb = statSync(fileOf(accounts[0] as string)).size / 1024 / 1024;
    const hidden = await hiddenIn(fileOf(accounts[0] as string));

    // A new process, so that what the build left behind doesn't count as an index.
    companion = await startCompanion(state);
    const running = companion;
    const before = await settled(running);
    const all: Searched[] = [];
    const search = async (id: string, q: string): Promise<Searched> => {
      const searched = await searchIndex(running, id, q, hidden);
      all.push(searched);
      return searched;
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
    const householdMb = (await settled(running)) - before;
    // As many as it keeps, all of them in use.
    for (const id of accounts) await search(id, 'pa');
    const kept = await residentsOf(running);
    for (let times = 0; times < 3 * SEARCHES; times += 1) {
      const id = accounts[TOO_MANY - 1 - (times % kept)] as string;
      await search(id, queries[times % SEARCHES] as string);
    }
    const residentIndexesMb = (await settled(running)) - before;

    // Staging has no room for both: what was in memory must be gone when the build needs it, and
    // stay so while a person goes on searching.
    let isBuilding = true;
    const second = build(running).finally(() => (isBuilding = false));
    let during = 0;
    while (isBuilding) {
      await everywhere(household, queries[during % SEARCHES] as string);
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
      answerKb: Math.max(...all.map(({ bytes }) => bytes)) / 1000,
    });
    const inMs = (times: readonly number[]) => times.map((ms) => ms.toFixed(0)).join(', ');
    process.stdout.write(
      `companion memory and search (ADR-0011 §2, §6), ${name}, ${String(expected)} titles\n  ` +
        `${lines.join('\n  ')}\n` +
        `build peaks: ${first.peakMb.toFixed(0)} MB alone, ${besideMb.toFixed(0)} MB with ` +
        `${String(during)} searches in ${String(ACCOUNTS)} accounts meanwhile\n` +
        `reloads: ${inMs(reloads)} ms; searches: P50 ${inMs([percentile(times, 0.5)])}, ` +
        `longest ${inMs([Math.max(...times)])} ms\n` +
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
