// `pnpm companion:memory` (QA-15, CMP-03a; ADR-0011 §6, 04 §6.8, gate G20): the memory of the real
// companion process against its budget: idle, during an index build asked for over its API, with one
// resident index, and the time to reload one. Exit 1 above any limit.
//
//   pnpm build && pnpm companion:memory                     the QA-04 catalogue, from the mock provider
//   pnpm build && pnpm companion:memory --large-account     lists as large as the largest measured
//
// Linux only (/proc). It takes no address: nothing but the panel it starts can be asked.
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { judge } from './budget.ts';
import { buildIndex, bundleResident, openIndex } from './index-driver.ts';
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
const GIVE_UP_MS = 110_000;

async function settled(companion: Companion): Promise<number> {
  await pause(SETTLE_MS);
  return peakDuring(companion, pause(WATCH_MS));
}

async function main(args: string[]): Promise<number> {
  const options = { 'large-account': { type: 'boolean', default: false } } as const;
  const { values } = parseArgs({ args, options });
  const name = values['large-account'] ? 'large-account' : 'qa-04';
  const { titles: expected } = PANELS[name];
  const complete = (what: string, titles: number): void => {
    if (titles === expected) return;
    throw new Error(`${what}: ${String(titles)} titles, not ${String(expected)}`);
  };

  const started = performance.now();
  const state = mkdtempSync(join(tmpdir(), 'salon-companion-memory-'));
  const nodeArgs = await bundleResident(state);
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

  try {
    companion = await startCompanion(state);
    const idleMb = await settled(companion);
    const from = performance.now();
    const building = buildIndex(companion, panel.account);
    const buildPeakMb = await peakDuring(companion, building);
    const buildMs = performance.now() - from;
    const { titles, indexId } = await building;
    const file = join(state, 'index', `${indexId}.rows`);
    complete('the build', titles);
    await stop(companion.process);

    // A new process, so that what the build left behind doesn't count as the index.
    companion = await startCompanion(state, nodeArgs);
    const before = await settled(companion);
    const loads: number[] = [];
    const load = async (into: Companion) => {
      const opened = await openIndex(into, file);
      complete('the file', opened.titles);
      if (opened.found === 0) throw new Error('the file: a search finds nothing in it');
      loads.push(opened.ms);
      return (await settled(into)) - before;
    };
    const residentIndexMb = await load(companion);
    await load(companion); // another account's index, in place of the one before
    const replacedMb = await load(companion);

    const { ok, lines } = judge({
      idleMb: Math.max(idleMb, before),
      buildPeakMb,
      residentIndexMb,
      // The fastest: a busy machine makes one slow, a slower file makes all three slow.
      reloadMs: Math.min(...loads),
    });
    const fileMb = statSync(file).size / 1024 / 1024;
    process.stdout.write(
      `companion memory (ADR-0011 §6), ${name}, ${String(titles)} titles\n  ` +
        `${lines.join('\n  ')}\n` +
        `reloads: ${loads.map((ms) => ms.toFixed(0)).join(', ')} ms\n` +
        `not judged: the build ${(buildMs / 1000).toFixed(1)} s; the file ${fileMb.toFixed(1)} MB; ` +
        `${replacedMb.toFixed(0)} MB above idle once an index replaced another; ` +
        `${((performance.now() - started) / 1000).toFixed(0)} s in all\n`,
    );
    return ok ? 0 : 1;
  } finally {
    clearTimeout(giveUp);
    await cleanUp();
  }
}

process.exitCode = await main(process.argv.slice(2));
