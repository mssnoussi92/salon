// AND-00 (never merged): the whole session on an emulator, with a robot in the person's place. Its
// figures mean nothing; it shows that every step runs, and that the awkward cases are harmless:
// the person stops in the middle, the screen goes dark, the network drops, the app is already
// there, the TV is started again and part 2 comes a day later, part 3 brings another build of the
// app, parts 4 to 6 follow with the same one, everything is removed at the end.
//   node tools/android-measure/dry-run.ts --apk <file> --out <folder> [--port 5554] [--full]
// It talks to an emulator only, and reaches it as measure.ts reaches the TV: by address.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_FILES, Adb, PACKAGE, PUSHED, READERS, TV_DIR, sleep } from './adb.ts';
import { parseReport } from './table.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    apk: { type: 'string' },
    out: { type: 'string' },
    port: { type: 'string', default: '5554' },
    full: { type: 'boolean', default: false },
  },
});
if (values.apk === undefined || values.out === undefined) throw new Error('--apk and --out');
const apk = values.apk;
const out = resolve(values.out);
mkdirSync(join(out, 'screens'), { recursive: true });
const adb = new Adb(`emulator-${values.port}`);
/** The emulator's adb port is its console port plus one: the "TV's address" typed at the question. */
const address = `127.0.0.1:${String(Number(values.port) + 1)}`;

const began = Date.now();
const log = (text: string): void =>
  console.log(`[${String(Math.round((Date.now() - began) / 1000)).padStart(5)} s] ${text}`);
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

/** The owner's command, with the address and no other answer (an empty one is a no); what it prints is shown and kept. */
function measure(...args: readonly string[]): Promise<{ code: number; text: string }> {
  const all = [join(HERE, 'measure.ts'), '--out', out, ...args];
  if (!values.full) all.push('--short');
  return new Promise((done) => {
    const child = spawn(process.execPath, all, { stdio: ['pipe', 'pipe', 'pipe'] });
    let text = '';
    const show = (piece: Buffer): void => {
      text += piece.toString();
      process.stdout.write(piece);
    };
    child.stdout.on('data', show);
    child.stderr.on('data', show);
    child.stdin.end(`${address}\n`);
    child.on('close', (code) => done({ code: code ?? 1, text }));
  });
}
const screen = (name: string): void => {
  writeFileSync(join(out, 'screens', `${name}.png`), adb.bytes(['exec-out', 'screencap', '-p']));
};
const KEYS = { home: 3, back: 4, up: 19, down: 20, right: 22, ok: 23, sleep: 223, wake: 224 };
const key = (code: number): void => {
  adb.shell(`input keyevent ${String(code)}`);
};
const steps = (part = '1'): string => adb.shell(`cat ${TV_DIR}/part${part}.done 2>/dev/null`);
const current = (): string =>
  adb.shell(`tail -n 4 ${TV_DIR}/state.log 2>/dev/null | grep -v '^---' | tail -n 1`);
const settings = (): string =>
  ['global', 'secure', 'system'].map((space) => adb.shell(`settings list ${space}`)).join('\n');

async function until(what: string, seconds: number, look: () => boolean): Promise<boolean> {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (look()) {
      log(`ok   ${what}`);
      return true;
    }
    await sleep(1_000);
  }
  check(false, `${what} (waited ${String(seconds)} s; the app's last word: ${current()})`);
  return false;
}

/** Answers what the TV asks, as a person with the remote would; `turn` may do something else. */
async function person(
  over: () => boolean,
  turn?: (list: number) => Promise<boolean>,
): Promise<void> {
  const last = (): ReturnType<typeof parseReport>[number] | undefined =>
    parseReport(adb.shell(`tail -n 400 ${TV_DIR}/report.jsonl 2>/dev/null`))
      .filter((line) => line.what === 'prompt')
      .at(-1);
  // A former session's last question isn't for this one.
  let seen = last()?.t ?? 0;
  let lists = 0;
  while (!over()) {
    const prompt = last();
    if (prompt !== undefined && prompt.t !== seen) {
      seen = prompt.t;
      if (prompt.wants === 'arrows') {
        lists += 1;
        for (let press = 0; press < 8; press += 1) key(KEYS.down);
        for (let press = 0; press < 3; press += 1) key(KEYS.up);
        await sleep(1_500);
        screen(`feel-${String(lists)}`);
        if (turn !== undefined && (await turn(lists))) return;
        key(KEYS.ok);
      } else if (prompt.wants === 'choice') {
        screen('question');
        key(KEYS.right);
      } else if (prompt.wants === 'key') key(Number(prompt.code));
      else {
        screen('ready');
        key(KEYS.ok);
      }
    }
    await sleep(500);
  }
}

async function session(
  turn?: (list: number) => Promise<boolean>,
): Promise<{ code: number; text: string }> {
  let ended = false;
  const running = measure('--apk', apk).finally(() => {
    ended = true;
  });
  await person(() => ended, turn);
  return running;
}

/** Android's own switch, as after a power cut; the emulator's address answers again after it. */
async function restart(): Promise<void> {
  adb.run(['reboot']);
  await sleep(15_000);
  await until(
    'the TV has started again',
    300,
    () => adb.shell('getprop sys.boot_completed') === '1',
  );
  await sleep(15_000);
}

// An emulator that kept something of a former dry run starts clean.
adb.end();
adb.run(['uninstall', PACKAGE]);
adb.shell(`rm -rf ${TV_DIR}`);
const before = settings();

if (!values.full) {
  // As some makers do. The level is lost when the TV starts again, so part 2 runs without it.
  adb.shell('setprop log.tag S');
  log(`the TV's log is silenced: ${adb.shell('getprop log.tag') === 'S' ? 'yes' : 'refused'}`);
  log('== Part 2 before anything else');
  const early = await measure('--part', '2');
  check(early.code === 1 && early.text.includes('commence par'), 'it says where to start');

  log('== The session, left with Home at the first list');
  let asked = false;
  const left = await session(() => {
    asked = true;
    key(KEYS.home);
    return Promise.resolve(true);
  });
  check(asked, 'the first list was shown');
  check(
    left.code === 1 && left.text.includes('Interrompu'),
    'the command says that it was stopped',
  );
  check(adb.part('1') === '', 'part 1 did not start');
  if (!asked) process.exit(1);
}

log('== The session, the app already there or not; the network drops at the first list');
const whole = await session(async (list) => {
  if (!values.full && list === 1) {
    adb.host('disconnect', address);
    await sleep(6_000);
  }
  return false;
});
check(whole.code === 0, 'the session ends with part 1 started');
// Without a session nothing else can be tried.
if (whole.code !== 0) process.exit(1);
check(!whole.text.includes(address), 'the address is never printed');
const partOne = Date.now();

if (!values.full) {
  await until('part 1 reaches its second step', 180, () => steps().includes('cold-1'));
  adb.host('kill-server');
  log('adb is cut for 25 s');
  await sleep(25_000);
  await until('part 1 went on without adb', 60, () => steps().includes('cold-2'));
  // Android ends a log reader that is too slow: both of ours, here.
  adb.signal('KILL', READERS);

  log('== Back in the middle of a step');
  await until('the page is measured', 180, () =>
    /focus-page-list-false-\d+ running/.test(current()),
  );
  await sleep(4_000);
  screen('focus-page-list');
  key(KEYS.back);
  await until('Back stops part 1', 30, () => adb.part('1') === 'stopped');
  check(!steps().includes('focus-page-list-false'), 'the stopped step is not counted as done');

  log('== The screen goes dark');
  let kept = steps();
  await measure('--part', '1');
  await until('part 1 runs again', 60, () => / running/.test(current()));
  key(KEYS.sleep);
  await until('a dark screen stops part 1', 40, () => adb.part('1') === 'stopped');
  const dark = await measure('--part', '1');
  check(dark.code === 1 && dark.text.includes('éteint'), 'the command says that the screen is off');
  key(KEYS.wake);
  await sleep(4_000);

  log('== Another app is opened between two steps');
  await measure('--part', '1');
  await sleep(3_000);
  adb.shell('am start -a android.settings.SETTINGS');
  await until('another app stops part 1', 60, () => adb.part('1') === 'stopped');
  key(KEYS.home);
  await sleep(2_000);
  check(steps().startsWith(kept), 'nothing that was done is lost');
  kept = steps();
  await measure('--part', '1');
  const twice = await measure('--part', '1');
  check(twice.code === 1 && twice.text.includes('déjà'), 'a part is never started twice');
  // A reader that is there and hears nothing: the rest of part 1 does without them.
  adb.signal('STOP', READERS);
}

const shots = new Set<string>();
await until('part 1 ends', values.full ? 7_200 : 2_400, () => {
  const step = /^\S+?-((?:focus|agree|steady|zaps|trips)\S*)-\d+ running/.exec(current())?.[1];
  if (step !== undefined && !shots.has(step)) {
    shots.add(step);
    screen(step);
    log(step);
  }
  return ['done', 'partial', 'stopped', 'cut'].includes(adb.part('1'));
});
check(adb.part('1') === 'done', 'part 1 is complete');
log(`part 1 took ${String(Math.round((Date.now() - partOne) / 60_000))} min`);
if (!values.full) {
  log('== The three videos again, as when the lost frames are near the limit');
  const complete = steps().split('\n').sort().join();
  await measure('--part', '1', '--again');
  check(!steps().includes('steady-'), 'the videos are to be done again');
  await until('the videos end', 600, () => adb.part('1') !== 'running');
  check(
    adb.part('1') === 'done' && steps().split('\n').sort().join() === complete,
    'part 1 is complete again',
  );
}
check((await measure('--collect')).code === 0, 'the table of part 1');
if (!values.full) {
  const kept = steps();
  const over = await measure('--apk', apk);
  check(
    over.code === 0 && over.text.includes('Tout recommencer') && steps() === kept,
    'the first command run again asks before it erases, and no answer is a no',
  );
}

if (!values.full) {
  log('== A day later: the TV was switched off, part 2, stopped with Home, then again');
  await restart();
  // A day more on the emulator's clock, where its image lets the shell do it.
  const tomorrow = adb.shell('date -d @$(($(date +%s) + 86400)) +%m%d%H%M%Y.%S');
  const moved = adb.shell(
    `su 0 settings put global auto_time 0 && su 0 date ${tomorrow} > /dev/null && echo yes`,
  );
  log(`one day more on the clock: ${moved}`);
  log(`the emulator's day: ${adb.shell('date +%F')}`);
  const kept = steps();
  await measure('--part', '2');
  await until('part 2 runs', 120, () => /long-\d+ running/.test(current()));
  await sleep(8_000);
  key(KEYS.home);
  await until('Home stops part 2', 30, () => adb.part('2') === 'stopped');
  check(kept.includes('trips') && steps() === kept, 'part 1 is still complete');

  log('== The TV loses its power in part 2');
  await measure('--part', '2');
  await until('part 2 runs', 120, () => /long-\d+ running/.test(current()));
  await restart();
  check(adb.part('2') === 'cut', 'part 2 is known to be cut');
}
await measure('--part', '2');
const partTwo = Date.now();
await until('part 2 ends', values.full ? 9_000 : 600, () =>
  ['done', 'partial', 'stopped', 'cut'].includes(adb.part('2')),
);
check(adb.part('2') === 'done', 'part 2 is complete');
log(`part 2 took ${String(Math.round((Date.now() - partTwo) / 60_000))} min`);

log('== Part 3: another build of the app is there, or none; stopped with Back, then whole');
const former = steps() + steps('2');
adb.run(['uninstall', PACKAGE]);
const third = await measure('--part', '3', '--apk', apk);
check(
  third.code === 0 && third.text.includes('Application installée'),
  'the app is installed again',
);
await until('the bare page is measured', 240, () => /idle-bare-\d+ running/.test(current()));
await sleep(4_000);
key(KEYS.back);
await until('Back stops part 3', 30, () => adb.part('3') === 'stopped');
const fourth = await measure('--part', '3', '--apk', apk);
check(
  fourth.code === 0 && !fourth.text.includes('Application installée'),
  'the app that is there is kept',
);
const partThree = Date.now();
/** Waits for the end of a part that needs nobody, with a picture of each step at its start and later. */
async function alone(part: string, seconds: number): Promise<void> {
  let step = { name: '', since: 0, shot: false };
  await until(`part ${part} ends`, seconds, () => {
    const [, of, name] = /^(\d)-(\S+)-\d+ running/.exec(current()) ?? [];
    if (of === part && name !== undefined) {
      if (name !== step.name) {
        step = { name, since: Date.now(), shot: false };
        screen(`part${part}-${name}`);
        log(name);
      } else if (!step.shot && Date.now() - step.since > 25_000) {
        step.shot = true;
        screen(`part${part}-${name}-later`);
      }
    }
    return ['done', 'partial', 'stopped', 'cut'].includes(adb.part(part));
  });
}
await alone('3', 2_100);
log(`part 3 took ${String(Math.round((Date.now() - partThree) / 60_000))} min`);
check(adb.part('3') === 'done', 'part 3 is complete');
const nine = ['signin', 'film-page', 'idle-page', 'film-native', 'idle-native'].concat([
  'idle-bare',
  'film-bare',
  'idle-light',
  'film-light',
]);
check(
  steps('3').split('\n').sort().join() === nine.sort().join(),
  'each of its nine steps is done, once',
);
check(steps() + steps('2') === former, 'parts 1 and 2 are still complete');

log('== Part 4: the rebuilt page, whole');
const fifth = await measure('--part', '4', '--apk', apk);
check(
  fifth.code === 0 && !fifth.text.includes('Application installée'),
  'part 4 keeps the app that is there',
);
const partFour = Date.now();
await alone('4', 2_100);
log(`part 4 took ${String(Math.round((Date.now() - partFour) / 60_000))} min`);
check(adb.part('4') === 'done', 'part 4 is complete');
const rebuilt = ['signin', 'idle-next', 'film-next', 'film-none', 'film-flat'].concat([
  'film-bare',
  'film-page',
  'rail-next',
  'rail-page',
  'idle-bare',
  'idle-page',
]);
check(
  steps('4').split('\n').sort().join() === rebuilt.sort().join(),
  'each of its eleven steps is done, once',
);

log('== Part 5: the rebuilt page for the long run');
await measure('--part', '5', '--apk', apk);
const partFive = Date.now();
await alone('5', values.full ? 9_000 : 600);
log(`part 5 took ${String(Math.round((Date.now() - partFive) / 60_000))} min`);
check(adb.part('5') === 'done' && steps('5').includes('long'), 'part 5 is complete');
check(steps() + steps('2') === former, 'parts 1 and 2 are complete, as before');

log('== Part 6: what is left open');
await measure('--part', '6', '--apk', apk);
const partSix = Date.now();
await alone('6', 2_100);
log(`part 6 took ${String(Math.round((Date.now() - partSix) / 60_000))} min`);
check(adb.part('6') === 'done', 'part 6 is complete');
const open = ['signin', 'over-quiet', 'over-read', 'over-none'].concat([
  'rail-fast',
  'rail-slow',
  'pictures-next',
  'pictures-nopics',
]);
check(
  steps('6').split('\n').sort().join() === open.sort().join(),
  'each of its eight steps is done, once',
);

log('== The end');
// An installation that was cut leaves the app's file behind.
adb.shell(`touch ${PUSHED}`);
check((await measure('--remove')).code === 0, 'the table, then the app is removed');
const table = readFileSync(join(out, 'public/resultat.txt'), 'utf8');
const full = readFileSync(join(out, 'resultat-complet.txt'), 'utf8');
const [, floor = '', later = '', last = ''] = table.split(/^Part 3: |^Parts 4 and 5: |^Part 6: /m);
check(floor !== '' && !floor.includes('not measured'), 'the table of part 3 has all its figures');
check(
  later !== '' && !later.includes('not measured'),
  'the table of parts 4 and 5 has all its figures',
);
check(last !== '' && !last.includes('not measured'), 'the table of part 6 has all its figures');
check(!full.includes(address) && !table.includes(address), 'no address in the tables');
check(/\d+\.\d+\.\d+\.\d+/.test(full), 'the full table has the exact WebView version');
check(!/\d+\.\d+\.\d+\.\d+/.test(table), 'the public one has not');
check(!adb.shell('pm list packages').includes(PACKAGE), 'no app is left');
check(adb.shell(`ls -d ${TV_DIR} ${PUSHED} ${APP_FILES} 2>/dev/null`) === '', 'no file is left');
check(adb.shell('getprop log.tag.SalonState') === '', 'the log level is as before');
// A helper that was just born when the others were ended may live for a last look at the log.
const left = (): string => adb.shell(`ps -A -o ARGS | grep -E 'on-tv[.]sh|${READERS}'`);
if (!(await until('nothing runs any more', 15, () => !adb.busy() && left() === ''))) log(left());
const now = new Set(settings().split('\n'));
const changed = before
  .split('\n')
  .filter((line) => !now.has(line) && !line.startsWith('auto_time='));
log(`settings of the TV that are not as before: ${changed.join(' ') || 'none'}`);
if (failures.length > 0) {
  console.error(`\n${String(failures.length)} failed:\n${failures.join('\n')}`);
  process.exit(1);
}
log('the dry run is complete');
process.exit(0);
