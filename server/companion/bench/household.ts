// `pnpm build && pnpm companion:household` (CMP-08): a person types a word, letter by letter, in a
// household of twenty accounts. How long until the first account's answer and until the last one's, of the
// real companion over its API, four requests at a time as a device asks them (core/app/search). It is held
// to two cores, as the home server's container has. Nothing is judged: it says what a letter takes.
//
//   the first letter   of a companion that has just started, so that every file is opened; three starts,
//                      and three more where Search had asked for the indexes a second before the letter
//   the next ones      the median of five times each word, and the longest
//
// Linux only (/proc, taskset). It asks nothing but the companion that it starts.
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { Agent, request, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { setTimeout as pause } from 'node:timers/promises';
import type { IndexId } from '@salon/core/domain';
import type { SearchRequest } from '@salon/core/ports';
import { LAN_HOST } from '../src/env.test-support.ts';
import { indexFileOf } from '../src/modules/search-index/index-file.ts';
import { writeHousehold } from './household-files.ts';
import { residentsOf } from './index-driver.ts';
import { peakDuring, startCompanion, stop, type Companion } from './processes.ts';

const ACCOUNTS = 20;
/** Different ones: the others are copies, which the companion can't know. */
const MADE = 5;
/** `SEARCH_LIMITS.accountsAtOnce` of the device. */
const AT_ONCE = 4;
const STARTS = 3;
const ROUNDS = 5;
/** Many titles at first, then few; a word with a typing mistake to look for, an article, and a tag. */
const WORDS = ['montrai', 'المدينة', 'le grand br', 'chanson 4k'];

const startsOf = (word: string): string[] =>
  Array.from(word, (_, at) => word.slice(0, at + 1)).filter((text) => !text.endsWith(' '));
const median = (values: readonly number[]): number =>
  values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

const HIDDEN = Array.from({ length: 40 }, (_, at) => String(at * 3));
const requestOf = (q: string): SearchRequest => ({
  ...{ q, kinds: ['live', 'movie', 'series'], includeAdultItems: false, limitPerKind: 50 },
  excludeCategoryIds: { live: HIDDEN, movie: HIDDEN, series: HIDDEN },
});
/** What Search asks as it opens (`NO_TEXT` of core/app/search). */
const NO_TEXT: SearchRequest = {
  ...{ q: '', kinds: [], excludeCategoryIds: {}, includeAdultItems: false, limitPerKind: 1 },
};
const AHEAD_MS = 1_000;

const agent = new Agent({ keepAlive: true });
let asked = 0;
async function search({ port }: Companion, indexId: string, q: string): Promise<void> {
  const headers = {
    host: LAN_HOST,
    // A hundred devices in turn: one alone has its limit.
    'x-forwarded-for': `192.0.2.${String(100 + (asked++ % 100))}`,
    'content-type': 'application/json',
  };
  const path = `/api/v1/index/${indexId}/search`;
  const call = request({ agent, host: '127.0.0.1', port, path, method: 'POST', headers });
  call.end(JSON.stringify(q === '' ? NO_TEXT : requestOf(q)));
  const [answer] = (await once(call, 'response')) as [IncomingMessage];
  await buffer(answer);
  if (answer.statusCode !== 200) throw new Error(`a search: ${String(answer.statusCode)}`);
}

/** Asks every account; when the first has answered, and the last. */
async function askAll(companion: Companion, ids: readonly string[], q: string) {
  const from = performance.now();
  const left = [...ids];
  let first = 0;
  const askNext = async (): Promise<void> => {
    for (let id = left.shift(); id !== undefined; id = left.shift()) {
      await search(companion, id, q);
      first ||= performance.now() - from;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, askNext));
  return { first, last: performance.now() - from };
}

async function startOnTwoCores(state: string): Promise<Companion> {
  const companion = await startCompanion(state);
  execFileSync('taskset', ['-a', '-c', '-p', '0,1', String(companion.process.pid)]);
  await pause(1_500);
  return companion;
}

const state = mkdtempSync(join(tmpdir(), 'salon-household-'));
try {
  const folder = join(state, 'index');
  mkdirSync(folder);
  const made = await writeHousehold(folder, MADE);
  const ids = made.map(({ indexId }) => indexId);
  for (let at = MADE; at < ACCOUNTS; at += 1) {
    const copy = `c${String(at).padStart(31, '0')}` as IndexId;
    copyFileSync(indexFileOf(folder, ids[at % MADE] as IndexId), indexFileOf(folder, copy));
    ids.push(copy);
  }
  const titles = (made.reduce((sum, one) => sum + one.titles, 0) * ACCOUNTS) / MADE;
  console.log(`${String(ACCOUNTS)} accounts, ${String(titles)} titles`);

  const ms = (values: readonly number[]): string =>
    `${median(values).toFixed(0)} ms, the longest ${Math.max(...values).toFixed(0)}`;
  type Times = Awaited<ReturnType<typeof askAll>>;
  const sayFirst = (when: string, times: readonly Times[]): void => {
    console.log(`the first letter ${when}: the first account ${ms(times.map((one) => one.first))}`);
    console.log(`  the last one ${ms(times.map((one) => one.last))}`);
  };

  const ahead: { readonly opening: Times; readonly letter: Times }[] = [];
  for (let start = 0; start < STARTS; start += 1) {
    const companion = await startOnTwoCores(state);
    const [opening] = await Promise.all([askAll(companion, ids, ''), pause(AHEAD_MS)]);
    ahead.push({ opening, letter: await askAll(companion, ids, 'm') });
    await stop(companion.process);
  }
  sayFirst(
    `${String(AHEAD_MS)} ms after Search opened`,
    ahead.map(({ letter }) => letter),
  );
  console.log(`  opening them all: ${ms(ahead.map(({ opening }) => opening.last))}`);

  const cold: Times[] = [];
  for (let start = 1; start < STARTS; start += 1) {
    const companion = await startOnTwoCores(state);
    cold.push(await askAll(companion, ids, 'm'));
    await stop(companion.process);
  }
  const companion = await startOnTwoCores(state);
  const idle = await peakDuring(companion, pause(500));
  cold.push(await askAll(companion, ids, 'm'));
  sayFirst('of all, nothing opened', cold);

  const all: number[] = [];
  for (const word of WORDS) {
    const line: string[] = [];
    for (const text of startsOf(word)) {
      const lasts: number[] = [];
      for (let round = 0; round < ROUNDS; round += 1) {
        lasts.push((await askAll(companion, ids, text)).last);
      }
      all.push(...lasts);
      line.push(median(lasts).toFixed(0));
    }
    console.log(`${word}: the last account, letter by letter, ${line.join(' ')} ms`);
  }
  console.log(`every letter but the first, the last account: ${ms(all)}`);
  const after = await peakDuring(companion, pause(2_000));
  console.log(
    `${String(await residentsOf(companion))} indexes in memory, ${(after - idle).toFixed(0)} MB above idle`,
  );
  await stop(companion.process);
} finally {
  rmSync(state, { recursive: true, force: true });
}
process.exit(0);
