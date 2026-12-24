// "Salon (essai)" on an emulator (branch exp/and-test-shell, never merged): installs the app, gives
// it the address of a test build of Salon on this machine, signs in to a mock account and goes
// round with the remote's keys, then looks at what Android wrote in its log.
//   node apps/android-test-shell/check/robot.mjs --apk <file> --out <folder>
// It talks to the emulator on port 5554 only. Everything it shows is invented.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { apk: { type: 'string' }, out: { type: 'string' } } });
const out = resolve(values.out);
mkdirSync(join(out, 'screens'), { recursive: true });

const APP = 'household.salon.tvtest';
/** This machine, as every Android emulator calls it. */
const HOST = [10, 0, 2, 2].join('.');
const [WEB, DOOR, MOCK] = [4180, 4181, 9100];
const ADDRESS = `http://${HOST}:${DOOR}`;
const PROVIDER = `http://${HOST}:${MOCK}`;
const KEY = {
  home: 3,
  back: 4,
  up: 19,
  down: 20,
  left: 21,
  right: 22,
  ok: 23,
  enter: 66,
  sleep: 223,
  wake: 224,
};

const began = Date.now();
const failures = [];
function log(text) {
  const line = `[${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s] ${text}`;
  console.log(line);
  appendFileSync(join(out, 'robot.txt'), `${line}\n`);
}
function check(ok, what) {
  log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
  return ok;
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- adb ----

function adb(args, encoding = 'utf8') {
  return new Promise((done) => {
    const options = { encoding, timeout: 90_000, maxBuffer: 256 * 1024 * 1024 };
    execFile('adb', ['-s', 'emulator-5554', ...args], options, (_error, stdout, stderr) => {
      done(encoding === 'utf8' ? `${stdout}${stderr}`.trim() : stdout);
    });
  });
}
const shell = (command) => adb(['shell', command]);
async function key(name, wait = 700) {
  await shell(`input keyevent ${KEY[name] ?? name}`);
  await sleep(wait);
}
async function keys(...names) {
  for (const name of names) await key(name);
}
let shots = 0;
async function shot(name) {
  shots += 1;
  const file = `${String(shots).padStart(2, '0')}-${name}.png`;
  writeFileSync(join(out, 'screens', file), await adb(['exec-out', 'screencap', '-p'], 'buffer'));
  log(`     picture ${file}`);
}
/** Every text on the screen, in order: the page's too, as a screen reader would get them. */
async function texts() {
  const xml = await adb(['exec-out', 'uiautomator', 'dump', '/dev/tty']);
  return [...xml.matchAll(/ text="([^"]*)"[^>]*? content-desc="([^"]*)"/g)]
    .map(([, text, description]) => text || description)
    .filter((text) => text !== '')
    .map((text) => text.replaceAll('&amp;', '&').replaceAll('&#10;', ' '));
}
async function sees(pattern, seconds, what) {
  const end = Date.now() + seconds * 1000;
  let last = [];
  while (Date.now() < end) {
    last = await texts();
    if (last.some((text) => pattern.test(text))) return check(true, what);
    await sleep(700);
  }
  log(`     on the screen: ${last.slice(0, 30).join(' | ').slice(0, 600)}`);
  return check(false, what);
}
const inFront = async () =>
  /mCurrentFocus=.*household\.salon\.tvtest/.test(
    await shell('dumpsys window | grep mCurrentFocus'),
  );
/** Android holds the screen on for the window that asks for it. */
const awake = async () =>
  /SCREEN_BRIGHT_WAKE_LOCK\s+'WindowManager'/.test(await shell('dumpsys power'));
const keyboard = async () =>
  (await shell('dumpsys input_method | grep -o "mInputShown=[a-z]*"')).includes('=true');
const start = (more = '') => shell(`am start -n ${APP}/.MainActivity ${more}`);

/** Whether the picture moves: the mock's films count the seconds in a square on the right. */
async function moves() {
  const grab = () => adb(['exec-out', 'screencap'], 'buffer');
  const one = await grab();
  await sleep(1_300);
  const two = await grab();
  const [width, height] = [one.readUInt32LE(0), one.readUInt32LE(4)];
  const head = one.length - width * height * 4;
  let changed = 0;
  let seen = 0;
  for (let y = Math.round(height * 0.36); y < height * 0.62; y += 4) {
    for (let x = Math.round(width * 0.8); x < width * 0.9; x += 4) {
      const at = head + (y * width + x) * 4;
      seen += 1;
      const apart = [0, 1, 2].some((c) => Math.abs(one[at + c] - two[at + c]) > 12);
      if (apart) changed += 1;
    }
  }
  const share = Math.round((changed / seen) * 1000) / 10;
  log(`     ${share} % of the seconds' square changed in 1.3 s`);
  return share > 0.2;
}

// ---- This machine: Salon behind a door that can be closed, and the mock provider ----

function run(...args) {
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  process.on('exit', () => child.kill());
}
run('server/companion/dev/dev.ts', '--port', String(WEB));
const mockCli = 'packages/test-fixtures/mock-provider/cli.ts';
run(mockCli, '--accounts', 'a,b', '--port', String(MOCK));

/** The dev server answers `/api/*` to its own two names only: the door gives it one of them. */
const door = createServer((incoming, answer) => {
  const headers = { ...incoming.headers, host: `127.0.0.1:${WEB}` };
  if (headers.origin !== undefined) headers.origin = `http://127.0.0.1:${WEB}`;
  const upstream = request(
    { host: '127.0.0.1', port: WEB, method: incoming.method, path: incoming.url, headers },
    (from) => {
      answer.writeHead(from.statusCode, from.headers);
      from.pipe(answer);
    },
  );
  upstream.on('error', () => answer.destroy());
  incoming.pipe(upstream);
});
const openDoor = () => new Promise((done) => door.listen(DOOR, '127.0.0.1', done));
async function closeDoor() {
  door.closeAllConnections();
  await new Promise((done) => door.close(done));
}
const mock = async (path, body) => {
  const init = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) };
  return (await fetch(`http://127.0.0.1:${MOCK}/__mock/${path}`, init)).json();
};
const counters = async () => (await mock('state')).counters;

/** Presses a key and says how long the provider still had a connection after it. */
async function freed(name, what) {
  const before = await counters();
  const pressed = Date.now();
  await shell(`input keyevent ${KEY[name]}`);
  let last = before;
  let freeAt;
  while (Date.now() - pressed < 8_000) {
    last = await counters();
    if (last.openConnections > 0) freeAt = undefined;
    else freeAt ??= Date.now();
    await sleep(100);
  }
  const asked = last.lastStreamRequestAt - pressed;
  const seconds = (ms) => (ms / 1000).toFixed(1);
  const free = freeAt === undefined ? 'never' : `${seconds(freeAt - pressed)} s`;
  log(`     connections before: ${before.openConnections}; none after ${free}; the last request`);
  log(`     for a stream came ${seconds(asked)} s after the key`);
  check(freeAt !== undefined && freeAt - pressed <= 2_000 && asked <= 2_000, what);
}

// ---- The round ----

await openDoor();
await sleep(3_000);
await adb(['uninstall', APP]);
await adb(['logcat', '-G', '16M']);
await adb(['logcat', '-c']);
const installed = await adb(['install', values.apk]);
if (!check(/Success/.test(installed), 'the app installs')) process.exit(1);
log(`     ${await shell('dumpsys package com.google.android.webview | grep -m1 versionName')}`);

log('== Without an address');
await start();
await sleep(4_000);
await shot('no-address');
log(`     the TV's keyboard is there: ${await keyboard()}`);
const type = async (text) => {
  await shell(`input text '${text}'`);
  await sleep(800);
};
await type(`${HOST}:4199`);
if (await keyboard()) await key('back');
await shot('no-address-typed');
await keys('down', 'ok');
await sees(/ne répond pas à cette adresse/, 30, 'a wrong address is told in plain words');
await shot('wrong-address');
await keys('back');
await sleep(1_000);
if (await inFront()) await key('back');
check(!(await inFront()), 'Back leaves our own screen');
await shell(`pm clear ${APP}`);

log('== With an address');
log(`     ${await start(`--es address ${ADDRESS}`)}`);
for (const name of ['start-1', 'start-2', 'start-3']) await shot(name);
await sees(/Add an account|Ajouter un compte/, 60, 'Salon opens on its welcome');
await shot('welcome');
await keys('down', 'ok');
await sleep(1_500);
await shot('account-form');
for (const [name, text] of [
  ['server', PROVIDER],
  ['username', 'USER'],
  ['password', 'PASS'],
]) {
  if (name === 'server') {
    await key('ok');
    await sleep(1_500);
  }
  const there = await keyboard();
  log(`     ${name}: the TV's keyboard is there: ${there}`);
  await shot(`typing-${name}`);
  await type(text);
  // The keyboard would take the arrows and OK for itself: closed first, as a person's "next" does.
  if (there) await key('back');
  await key('enter', 1_200);
}
await shot('account-filled');
await key('ok', 3_000);
await shot('account-checked');
await key('ok', 3_000);
await shot('languages');
await key('ok', 4_000);
await sees(/Settings|Réglages/, 30, 'signed in: Home');
await shot('home');
check(!(await awake()), 'nothing plays: the TV may sleep');

log('== Around, by keys');
await keys('up', 'right');
await sleep(1_500);
await shot('live');
await keys('ok', 'down', 'down');
await shot('live-list');
await key('ok', 6_000);
await shot('channel');
check(await moves(), 'the channel moves');
check(await awake(), 'the TV stays awake while a channel plays');
await key(166, 2_000);
await shot('channel-plus');
await key(167, 2_000);
await shot('channel-minus');
await key(85, 1_500);
await shot('play-pause');
await key(85, 3_000);
await freed('home', 'Home from a channel: the provider is free within 2 s');
check(!(await inFront()), 'Home shows the TV');
await start();
await sleep(3_000);
await shot('channel-after-home');
check(await inFront(), 'the app comes back');

log('== Back, step by step');
for (const name of ['back-1', 'back-2', 'back-3', 'back-4']) {
  await key('back', 1_800);
  await shot(name);
  if (!check(await inFront(), `${name}: still in Salon`)) await start();
}

/** A new start, on the account that is kept: the focus is on Home's first card. */
async function fresh() {
  await shell(`am force-stop ${APP}`);
  await start();
  await sees(/Settings|Réglages/, 40, 'a new start opens Home, without the address');
  await sleep(1_500);
}

log('== A film');
await mock('config', { longFilm: true, mediaBytesPerSec: 15_000 });
await fresh();
await keys('up', 'right', 'right');
await sleep(1_500);
await key('ok');
await shot('films');
await keys('right', 'ok');
await sleep(2_500);
await shot('film');
await key('ok', 9_000);
await shot('film-plays');
check(await moves(), 'the film moves');
await freed('home', 'Home from a film: the provider is free within 2 s');
await start();
await sleep(2_500);
await shot('film-after-home');
await key('ok', 6_000);
await freed('sleep', 'the TV goes to standby: the provider is free within 2 s');
await key('wake', 4_000);
if (!(await inFront())) await start();
await sleep(2_000);
await shot('film-after-standby');
await fresh();
await keys('up', 'right', 'right');
await sleep(1_500);
await keys('ok', 'right', 'ok');
await sleep(2_500);
await key('ok', 6_000);
await shell('input keyevent 4 4 4');
await sleep(3_000);
await shot('three-quick-backs');
check(await inFront(), 'three quick Backs leave the player, not the app');
await mock('config', { longFilm: false, mediaBytesPerSec: 0 });

log('== The key test');
await fresh();
await keys('up', 'right', 'right', 'right', 'right', 'ok');
await keys('down', 'down', 'down', 'down', 'down', 'right', 'ok');
await sleep(2_500);
await key('down', 1_500);
await shot('diagnostics');
await key('ok', 1_500);
const REMOTE = [
  ['DPAD_UP', 19],
  ['DPAD_DOWN', 20],
  ['DPAD_LEFT', 21],
  ['DPAD_RIGHT', 22],
  ['DPAD_CENTER', 23],
  ['ENTER', 66],
  ['CHANNEL_UP', 166],
  ['CHANNEL_DOWN', 167],
  ['LAST_CHANNEL', 229],
  ['GUIDE', 172],
  ['CAPTIONS', 175],
  ['INFO', 165],
  ['MENU', 82],
  ['MEDIA_AUDIO_TRACK', 222],
  ['MEDIA_PLAY_PAUSE', 85],
  ['MEDIA_PLAY', 126],
  ['MEDIA_PAUSE', 127],
  ['MEDIA_STOP', 86],
  ['MEDIA_REWIND', 89],
  ['MEDIA_FAST_FORWARD', 90],
  ['MEDIA_NEXT', 87],
  ['MEDIA_PREVIOUS', 88],
  ['PROG_RED', 183],
  ['PROG_GREEN', 184],
  ['PROG_YELLOW', 185],
  ['PROG_BLUE', 186],
  ...[...'0123456789'].map((digit) => [digit, 7 + Number(digit)]),
];
// The lines aren't in what `texts` reads: the pictures have them, the newest first. No more than 24
// keys fit on the screen, so the test is opened twice.
for (const [index, [name, code]] of REMOTE.entries()) {
  if (index === 20) {
    await key('back', 1_500);
    await key('ok', 1_500);
  }
  await key(code, 500);
  if (index % 10 === 9) await shot(`key-test-to-${name}`);
  if (!(await inFront())) {
    log(`     ${name} left the app`);
    await start();
    await sleep(1_500);
  }
}
await shot('key-test-end');
log(
  `     keys this Android keeps for itself: ${await shell('dumpsys window policy | grep -A8 mKeyMapping')}`,
);
await key('back', 1_500);
await shot('key-test-over');
check(await inFront(), 'Back ends the key test');

log('== Quitter');
await fresh();
await keys('right', 'left');
await key('back', 1_800);
await shot('leave');
await key('right');
await shot('leave-go');
await key('ok', 2_500);
check(!(await inFront()), 'Leave closes the app');

log("== The page's process dies, as when memory is short");
await fresh();
for (const time of [1, 2, 3]) {
  const found = await shell('ps -A -o PID,NAME | grep -i sandboxed_process');
  log(`     ${found.split('\n').length} page process(es): ${found.replaceAll(/\s+/g, ' ')}`);
  const pid = found.trim().split(/\s+/)[0];
  log(`     ${await shell(`su 0 kill -9 ${pid}`)}`);
  await sleep(500);
  if ((await shell(`ps -p ${pid} -o PID=`)).trim() === pid) {
    log(`     not dead yet: ${await shell(`am crash ${pid}`)}`);
  }
  await sleep(6_000);
  await shot(`renderer-${time}`);
  check(await inFront(), `the app survives, time ${time}`);
}
await sees(/L’affichage s’est arrêté/, 10, 'the third time, it says so instead');
await key('ok', 5_000);
await sees(/Settings|Réglages/, 30, 'and it can try again');

log('== The server is off, then the provider');
await closeDoor();
await shell(`am force-stop ${APP}`);
await start();
await sees(/Salon ne répond pas\./, 40, 'a server that is off is told in plain words');
await shot('server-off');
await openDoor();
await key('ok', 5_000);
await sees(/Settings|Réglages/, 30, 'Réessayer opens Salon');
await mock('config', { busy: true });
await keys('up', 'right');
await sleep(1_000);
await key('ok');
await key('ok', 6_000);
await shot('provider-refuses');
await mock('config', { busy: false, accountState: 'expired' });
await fresh();
await sleep(5_000);
await shot('account-expired');

log("== Android's log");
const words = await adb(['logcat', '-d', '-b', 'all']);
const told = [HOST, `:${DOOR}`, `:${MOCK}`, 'username=', '/USER', 'PASS/', 'player_api'];
for (const word of told) {
  const lines = words.split('\n').filter((line) => line.includes(word));
  check(lines.length === 0, `"${word === HOST ? 'the address' : word}" is not in Logcat`);
  for (const line of lines.slice(0, 5)) log(`     ${line.slice(0, 300)}`);
}
const pid = (await shell(`pidof ${APP}`)).trim();
const ours = words.split('\n').filter((line) => pid !== '' && line.includes(` ${pid} `));
writeFileSync(join(out, 'logcat-of-the-app.txt'), `${ours.slice(-300).join('\n')}\n`);
const crashes = words
  .split('\n')
  .filter((line) => /Process: household\.salon\.tvtest,|ANR in household/.test(line));
check(crashes.length === 0, 'no crash');
log(`     memory: ${(await shell(`dumpsys meminfo ${APP} | grep "TOTAL PSS"`)).trim()}`);

log(failures.length === 0 ? 'all well' : `${failures.length} failed:\n${failures.join('\n')}`);
process.exit(failures.length === 0 ? 0 : 1);
