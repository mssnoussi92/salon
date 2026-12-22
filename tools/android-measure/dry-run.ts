// AND-00 (never merged): the whole session on an emulator, with a robot in the person's place. Its
// figures mean nothing; it shows that every step runs, that a part can be stopped by using the TV
// and started again, and that a part goes on when adb is cut.
//   node tools/android-measure/dry-run.ts --apk <file> --out <folder> [--serial …] [--full]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_FILES, Adb, TV_DIR, sleep } from './adb.ts';
import { parseReport } from './table.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    apk: { type: 'string' },
    out: { type: 'string' },
    serial: { type: 'string', default: 'emulator-5554' },
    full: { type: 'boolean', default: false },
  },
});
if (values.apk === undefined || values.out === undefined) throw new Error('--apk and --out');
const out = resolve(values.out);
mkdirSync(join(out, 'screens'), { recursive: true });
const adb = new Adb(values.serial);
const began = Date.now();
const log = (text: string): void =>
  console.log(`[${String(Math.round((Date.now() - began) / 1000)).padStart(5)} s] ${text}`);
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

function measure(...args: readonly string[]): Promise<number> {
  const all = [join(HERE, 'measure.ts'), '--serial', values.serial, '--out', out, ...args];
  if (!values.full) all.push('--short');
  return new Promise((done) => {
    const child = spawn(process.execPath, all, { stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('exit', (code) => done(code ?? 1));
  });
}
const screen = (name: string): void => {
  writeFileSync(join(out, 'screens', `${name}.png`), adb.bytes(['exec-out', 'screencap', '-p']));
};
const key = (code: number, long = false): void => {
  adb.shell(`input keyevent ${long ? '--longpress ' : ''}${String(code)}`);
};
const report = (): ReturnType<typeof parseReport> =>
  parseReport(adb.shell(`tail -n 400 ${APP_FILES}/report.jsonl 2>/dev/null`));

async function until(what: string, seconds: number, look: () => boolean): Promise<boolean> {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (look()) return true;
    await sleep(1_000);
  }
  check(false, `${what} (waited ${String(seconds)} s)`);
  return false;
}

/** Answers what the TV asks, as a person with the remote would. */
async function person(over: () => boolean): Promise<void> {
  let seen = 0;
  let lists = 0;
  while (!over()) {
    const prompt = report()
      .filter((line) => line.what === 'prompt')
      .at(-1);
    if (prompt !== undefined && prompt.t !== seen) {
      seen = prompt.t;
      if (prompt.wants === 'arrows') {
        lists += 1;
        for (let press = 0; press < 8; press += 1) key(20);
        for (let press = 0; press < 3; press += 1) key(19);
        await sleep(1_500);
        screen(`feel-${String(lists)}`);
        key(23);
      } else if (prompt.wants === 'choice') {
        if (lists > 0) screen('question');
        key(22);
      } else if (prompt.wants === 'key') key(Number(prompt.code));
      else key(23);
    }
    await sleep(500);
  }
}

const steps = (): string => adb.shell(`cat ${TV_DIR}/part1.done 2>/dev/null`);
const current = (): string => adb.shell(`cat ${APP_FILES}/state 2>/dev/null`);

log('the session: install, prepare, the person, part 1');
let ended = false;
const session = measure('--apk', values.apk).finally(() => {
  ended = true;
});
await person(() => ended);
check((await session) === 0, 'the session ends with part 1 started');

if (!values.full) {
  await until('part 1 reaches its second step', 180, () => steps().includes('cold-1'));
  adb.host('kill-server');
  log('adb cut for 25 s');
  await sleep(25_000);
  adb.host('start-server');
  await adb.follow('true');
  await until('part 1 went on without adb', 60, () => steps().includes('cold-2'));
  await until('the page is measured', 180, () =>
    /focus-page-list-false-\d+ running/.test(current()),
  );
  screen('focus-page-list');
  key(4);
  await until('Back stops part 1', 30, () => adb.part('1') === 'stopped');
  check(!steps().includes('focus-page-list-false'), 'the stopped step is not counted as done');
  const kept = steps();
  await measure('--part', '1');
  check(steps().startsWith(kept), 'part 1 starts again with what was missing');
}

const shots = new Set<string>();
const partOne = Date.now();
await until('part 1 ends', values.full ? 7_200 : 2_400, () => {
  const step = /^\S+-((?:focus|steady|zaps|trips)\S*)-\d+ running/.exec(current())?.[1];
  if (step !== undefined && !shots.has(step)) {
    shots.add(step);
    screen(step);
    log(step);
  }
  return adb.part('1') === 'done' || adb.part('1') === 'stopped';
});
check(adb.part('1') === 'done', 'part 1 is complete');
log(`part 1 took ${String(Math.round((Date.now() - partOne) / 60_000))} min from here`);

if (!values.full) {
  await measure('--part', '2');
  await until('part 2 runs', 120, () => /long-\d+ running/.test(current()));
  await sleep(8_000);
  key(3);
  await until('Home stops part 2', 30, () => adb.part('2') === 'stopped');
  check(steps().includes('zaps'), 'part 1 is still complete');
}
await measure('--part', '2');
const partTwo = Date.now();
await until('part 2 ends', values.full ? 9_000 : 600, () =>
  ['done', 'stopped'].includes(adb.part('2')),
);
check(adb.part('2') === 'done', 'part 2 is complete');
log(`part 2 took ${String(Math.round((Date.now() - partTwo) / 60_000))} min`);

check((await measure('--collect')) === 0, 'the table');
check((await measure('--remove')) === 0, 'the app is removed');
check(!adb.shell('pm list packages').includes('household.salon'), 'nothing is left installed');
check(adb.shell(`ls ${TV_DIR} 2>&1`).includes('No such file'), 'nothing is left in the TV');
if (failures.length > 0) {
  console.error(`\n${String(failures.length)} failed:\n${failures.join('\n')}`);
  process.exit(1);
}
log('the dry run is complete');
process.exit(0);
