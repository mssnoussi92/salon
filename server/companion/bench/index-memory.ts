// `pnpm companion:memory` (QA-15; ADR-0011 §6, 04 §6.8, gate G20): the memory of the real companion
// process against its budget: idle, during an index build of the QA-04 catalogue served by the mock
// provider, with one resident index, and the time to reload one. Exit 1 above any limit.
//
//   pnpm build && pnpm companion:memory
//
// Linux only (/proc). It takes no address: nothing but the mock it starts can be asked.
import { setTimeout as pause } from 'node:timers/promises';
import { judge } from './budget.ts';
import { stubDriver } from './index-driver.ts';
import { peakDuring, startCompanion, startMock, stop, type Companion } from './processes.ts';

/** 71,234 films, 8,573 series and 6,000 channels: with fewer the measures would mean nothing. */
const TITLES = 85_807;
/** How long memory takes to settle after a start or a load, and how long it is then watched. */
const SETTLE_MS = 3_000;
const WATCH_MS = 1_000;
/** Everything together: past it something hangs. */
const GIVE_UP_MS = 110_000;

async function settled(companion: Companion): Promise<number> {
  await pause(SETTLE_MS);
  return peakDuring(companion, pause(WATCH_MS));
}

function complete(what: string, rows: number): void {
  if (rows !== TITLES) throw new Error(`${what}: ${String(rows)} titles, not ${String(TITLES)}`);
}

async function main(): Promise<number> {
  const started = performance.now();
  const driver = await stubDriver();
  const mock = await startMock();
  let companion: Companion | undefined;
  const cleanUp = async () => {
    if (companion !== undefined) await stop(companion.process);
    await stop(mock.child);
    driver.close();
  };
  const giveUp = setTimeout(() => {
    process.stderr.write(`companion memory: not done after ${String(GIVE_UP_MS / 1000)} s\n`);
    void cleanUp().then(() => process.exit(1));
  }, GIVE_UP_MS);

  try {
    companion = await startCompanion(driver.nodeArgs);
    const idleMb = await settled(companion);
    const building = driver.build(companion, mock.account);
    const buildPeakMb = await peakDuring(companion, building);
    complete('the build', (await building).rows);
    await stop(companion.process);

    // A new process, so that what the build left behind doesn't count as the index.
    companion = await startCompanion(driver.nodeArgs);
    const before = await settled(companion);
    const loads: number[] = [];
    const load = async (into: Companion) => {
      const { rows, ms } = await driver.load(into);
      complete('the rows file', rows);
      loads.push(ms);
      return (await settled(into)) - before;
    };
    const residentIndexMb = await load(companion);
    await load(companion); // another account's index, in place of the one before
    const replacedMb = await load(companion);

    const { ok, lines } = judge({
      idleMb: Math.max(idleMb, before),
      buildPeakMb,
      residentIndexMb,
      // The fastest: a busy machine makes one slow, a slower rows file makes all three slow.
      reloadMs: Math.min(...loads),
    });
    process.stdout.write(
      `companion memory (ADR-0011 §6), ${String(TITLES)} titles, build and index: STUB\n  ` +
        `${lines.join('\n  ')}\n` +
        `reloads: ${loads.map((ms) => ms.toFixed(0)).join(', ')} ms\n` +
        `not judged: ${replacedMb.toFixed(0)} MB above idle once an index replaced another; ` +
        `${((performance.now() - started) / 1000).toFixed(0)} s in all\n`,
    );
    return ok ? 0 : 1;
  } finally {
    clearTimeout(giveUp);
    await cleanUp();
  }
}

process.exitCode = await main();
