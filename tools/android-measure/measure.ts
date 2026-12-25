// AND-00 (docs/briefs/AND-00.md; branch exp/and-00-measure-tv, never merged): the one command.
//   node tools/android-measure/measure.ts [--apk <file>, or salon-measure.apk beside this script]
//        asks for the TV's address, installs, prepares, waits for the person, starts part 1
//   … --part 1            starts part 1 again (the missing steps only)
//   … --part 1 --again    the three videos only: the lost frames were near the limit
//   … --part 2            starts the 2-hour run, when the person chooses
//   … --part 3 [--apk <file>]   how fast can a page be (30 minutes at most, nobody needed). Another
//        build on the TV is replaced by this one; the results of parts 1 and 2 are kept, on both
//   … --part 4 [--apk <file>]   the lists and walls drawn again for the TV (UI-21), as part 3
//   … --part 5 [--apk <file>]   the same page for 2 hours over the video, as part 2
//   … --part 6 [--apk <file>]   what 4 and 5 left open (UI-21b), as part 3
//   … --collect           fetches the files and prints the table
//   … --remove            the same, then uninstalls the app and disconnects
//   --out <folder>        in place of ~/salon-mesure; never inside a git repository
//   --pair                Android's own wireless pairing (an address and a code)
//   --short               the dry run's durations
// Two tables: resultat-complet.* with the exact versions and the codecs' names stays in that
// folder; public/resultat.* has major versions only and may be published. The screen shows the
// second one, so that a workflow's log or a copied terminal never tells more.
// It is the person who starts it. What it prints for them is in French. The TV's address is asked
// for, never written: not in a file, not on the command line, and adb's texts say <tv>.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_FILES, Adb, PACKAGE, PUSHED, TV_DIR, sleep } from './adb.ts';
import { Results, major, print, printFloor, printOpen, printRebuilt } from './table.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    apk: { type: 'string' },
    out: { type: 'string' },
    part: { type: 'string' },
    collect: { type: 'boolean', default: false },
    remove: { type: 'boolean', default: false },
    again: { type: 'boolean', default: false },
    pair: { type: 'boolean', default: false },
    short: { type: 'boolean', default: false },
  },
});

const say = (text: string): void => console.log(text);
function stop(text: string): never {
  console.error(`\n${text}`);
  process.exit(1);
}
const seconds = (since: number): string => `${String(Math.round((Date.now() - since) / 1000))} s`;

const out = resolve(values.out ?? join(homedir(), 'salon-mesure'));
for (let folder = out; folder !== dirname(folder); folder = dirname(folder)) {
  if (existsSync(join(folder, '.git'))) stop('--out doit être un dossier hors de tout dépôt git.');
}
mkdirSync(join(out, 'public'), { recursive: true });
/** A file of that folder as it is shown: from the person's own folder, whose name stays out. */
const shown = (file: string): string => {
  const path = relative(homedir(), join(out, file));
  return path.startsWith('..') ? join(basename(out), file) : path;
};

// ---- Which device

/** The answers of a robot, one a line; no answer is an empty one. */
let given: string[] | undefined;

async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    given ??= (await text(process.stdin)).split('\n');
    say(question);
    return given.shift()?.trim() ?? '';
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl+C leaves, without a word about the program's inside; Ctrl+D is an empty answer.
  terminal.on('SIGINT', () => process.exit(130));
  const nothing = new Promise<string>((done) => terminal.on('close', () => done('')));
  const answer = await Promise.race([terminal.question(question), nothing]);
  terminal.close();
  return answer.trim();
}
/** Anything else than a yes is a no. */
const agreed = async (question: string): Promise<boolean> =>
  /^o(ui)?$/i.test(await ask(`${question} (oui / non) `));

async function connect(): Promise<Adb> {
  if (values.pair) {
    const where = await ask(
      "Adresse d'association affichée par la télé, avec le code (entière) : ",
    );
    const code = await ask('Code affiché par la télé : ');
    const paired = new Adb(where).host('pair', where, code);
    if (!/success/i.test(paired.text)) stop(`L'association a échoué : ${paired.text}`);
  }
  const typed = (await ask('Adresse de la télé (entière, si elle finit par « : » et un nombre) : '))
    // A space slips in easily when one copies from a screen.
    .replaceAll(/\s/g, '');
  if (typed === '') stop('Aucune adresse.');
  const address = typed.includes(':') ? typed : `${typed}:5555`;
  const adb = new Adb(address);
  // A TV that waited for its answer too long doesn't ask again on the same connection.
  if (adb.run(['get-state'], 10_000).text !== 'device') adb.leave();
  const answer = adb.host('connect', address);
  // "failed to authenticate": it is there, and its question is on the screen (see `allowed`).
  if (!/connected to|failed to authenticate/i.test(answer.text)) {
    stop(
      [
        `La télé ne répond pas (${answer.text || 'aucune réponse'}).`,
        "- L'adresse est-elle la bonne ? La télé est-elle allumée, sur le même réseau que l'ordinateur ?",
        '- « Débogage USB » est-il activé ? Certaines télés ont en plus « Débogage réseau » ou « Débogage sans fil ».',
        '- La télé affiche une adresse avec un nombre à la fin (« :37123 ») ? Tape-la entière.',
        "- Elle affiche aussi un code d'association ? Relance avec --pair.",
      ].join('\n'),
    );
  }
  return adb;
}

/** Waits for the person's yes on the TV, or for a TV that is still waking up. */
async function allowed(adb: Adb): Promise<void> {
  let asks = false;
  for (let tries = 0; tries < 60; tries += 1) {
    const state = adb.run(['get-state'], 10_000).text;
    if (state === 'device') return;
    if (/unauthorized|authorizing/i.test(state)) {
      if (!asks) {
        say(
          'La télé pose une question : coche « Toujours autoriser sur cet ordinateur », puis OK. J’attends.',
        );
      }
      asks = true;
    } else if (tries % 5 === 4) {
      // Asleep or just switched on: a new connection. Never while it asks, it would ask twice.
      say('La télé ne répond pas encore. Je réessaie.');
      adb.there();
    }
    await sleep(2_000);
  }
  stop(
    asks
      ? "La télé n'a pas autorisé l'ordinateur. Relance la même commande : la télé repose la question."
      : 'La télé ne répond plus. Allume-la avec la télécommande, puis relance la même commande.',
  );
}

// ---- The first session

/** Android 11's WebView comes from the store: too old, it can be updated before anything else. */
function webview(adb: Adb): void {
  const text = adb.shell('dumpsys webviewupdate');
  const version = /Current WebView package[^:]*: \(([^,]+), ([\d.]+)/.exec(text)?.[2];
  say(`WebView de la télé : ${major(version ?? null) ?? 'version inconnue'}`);
  if (version !== undefined && Number.parseInt(version, 10) < 83) {
    stop(
      'Trop ancien (il faut 83). Sur la télé : Google Play → « Android System WebView » → Mettre à jour, puis relance.',
    );
  }
}

/** Read only: what may switch the TV off during the 2 hours. The person changes it, not we. */
function sleepSettings(adb: Adb): void {
  const read = (space: string, name: string): string => adb.shell(`settings get ${space} ${name}`);
  const attentive = Number(read('secure', 'attentive_timeout'));
  if (attentive > 0 && attentive < 3 * 3_600_000) {
    say(
      `Attention : l'économiseur d'énergie éteint la télé après ${String(Math.round(attentive / 60_000))} min sans télécommande. Mets-le sur « Jamais » pendant la mesure.`,
    );
  }
}

function install(adb: Adb, apk: string): void {
  adb.run(['uninstall', PACKAGE]);
  say("J'installe l'application. Si la télé pose une question à son sujet, accepte.");
  const since = Date.now();
  const answer = adb.run(['install', '--no-streaming', apk], 600_000);
  if (!answer.ok || !answer.text.includes('Success')) stop(`Installation refusée : ${answer.text}`);
  say(`Application installée (${seconds(since)}).`);
  // The profile that Compose ships with, compiled at once: Google's three steps for a sideloaded app.
  adb.shell(
    `am broadcast -a androidx.profileinstaller.action.INSTALL_PROFILE ${PACKAGE}/androidx.profileinstaller.ProfileInstallReceiver`,
  );
  adb.shell(`am force-stop ${PACKAGE}`);
  // Its account went away with the former one: parts 3 to 5 sign in again.
  for (const part of Object.keys(LOOKS_APP)) {
    adb.shell(`sed -i '/^signin$/d' ${TV_DIR}/part${part}.done 2>/dev/null`);
  }
  const compiled = adb.shell(`cmd package compile -f -m speed-profile ${PACKAGE}`, 300_000);
  if (!compiled.includes('Success')) say(`(profil non compilé : ${compiled})`);
}

/**
 * The parts that need no person, and the first app that knows the pages of each (build.gradle.kts): an
 * older one would show another page instead. App 3 has the rebuilt lists with their first held arrow.
 */
const LOOKS_APP: Readonly<Record<string, number>> = { 3: 2, 4: 4, 5: 4, 6: 5 };

/** These parts are for this very file: any other build on the TV is replaced, the results stay there. */
async function renew(adb: Adb, apk: string, part: string): Promise<void> {
  if (!existsSync(apk)) stop('Il manque le fichier de l’application : --apk <fichier>.');
  const sum = createHash('sha256').update(readFileSync(apk)).digest('hex');
  await free(adb);
  const installed = adb.shell(
    `sha256sum "$(pm path ${PACKAGE} | head -n 1 | cut -d : -f 2)" 2>/dev/null`,
  );
  if (!installed.startsWith(sum)) {
    // What the TV knows of parts 1 and 2 comes to the computer first.
    if (await tables(adb)) say(`Copiés sur l'ordinateur : ${shown('public/resultat.txt')}`);
    install(adb, apk);
  }
  const version = /versionCode=(\d+)/.exec(adb.shell(`dumpsys package ${PACKAGE}`))?.[1];
  if (Number(version ?? 0) < (LOOKS_APP[part] ?? 0)) {
    stop(`Ce fichier est l'application d'avant : elle n'a pas la partie ${part}.`);
  }
}

/** Before each thing that must be read right: a cut network is waited for, never misread. */
async function found(adb: Adb): Promise<void> {
  if (!(await adb.back())) {
    stop('La télé ne répond plus. Ce qui est fini est gardé : relance la même commande plus tard.');
  }
}

/** Nothing is replaced or erased under a part that runs. */
async function free(adb: Adb): Promise<void> {
  await found(adb);
  const runs = (): boolean =>
    ['setup', 'feel', '1', '2', '3', '4', '5', '6'].some((part) => adb.part(part) === 'running');
  // A part that was just stopped needs a second or two to put its things away.
  for (let tries = 0; tries < 15 && adb.busy() && !runs(); tries += 1) await sleep(1_000);
  if (adb.busy()) {
    stop('Une partie tourne déjà. Pour l’arrêter : Accueil ou Retour sur la télécommande.');
  }
  // A script that was killed leaves its two readers of the app's log behind.
  adb.end();
}

const NAMES: Readonly<Record<string, string>> = {
  setup: 'La préparation',
  feel: "L'essai avec la télécommande",
  1: 'La partie 1',
  2: 'La partie 2',
  3: 'La partie 3',
  4: 'La partie 4',
  5: 'La partie 5',
  6: 'La partie 6',
};

/** The part goes on by itself on the TV: the network may drop, the laptop may be closed. */
async function start(adb: Adb, part: string): Promise<void> {
  await free(adb);
  if (!adb.shell('dumpsys power').includes('mWakefulness=Awake')) {
    stop(
      "L'écran de la télé est éteint ou en veille. Appuie sur une touche de la télécommande, puis relance la même commande.",
    );
  }
  adb.run(['push', join(HERE, 'on-tv.sh'), `${TV_DIR}/on-tv.sh`]);
  adb.shell(`rm -f ${TV_DIR}/part${part}.state`);
  if (values.again) adb.shell(`sed -i '/^steady-/d' ${TV_DIR}/part1.done`);
  adb.shell(
    `nohup setsid sh ${TV_DIR}/on-tv.sh ${part}${values.short ? ' short' : ''} > ${TV_DIR}/part${part}.txt 2>&1 < /dev/null &`,
  );
  for (let tries = 0; tries < 20; tries += 1) {
    await sleep(500);
    if (adb.part(part) !== '') return;
  }
  const why = adb.shell(`tail -n 3 ${TV_DIR}/part${part}.txt 2>/dev/null`);
  stop(
    [
      `${NAMES[part] ?? 'La mesure'} n'a pas démarré. Relance la même commande.`,
      'Si ça recommence : éteins la télé, rallume-la, puis relance. Sinon, envoie-nous ce message.',
      ...(why === '' ? [] : [`(${why})`]),
    ].join('\n'),
  );
}

/** Waits for the end of a part, through any cut of the network: `done`, `stopped` or `cut`. */
async function ending(adb: Adb, part: string): Promise<string> {
  let lost = false;
  for (const end = Date.now() + 45 * 60_000; Date.now() < end; await sleep(2_000)) {
    if (!adb.there()) {
      if (!lost) say('(La télé ne répond plus. Elle continue toute seule, je réessaie.)');
      lost = true;
      continue;
    }
    if (lost) say('(La télé répond de nouveau.)');
    lost = false;
    const state = adb.part(part);
    if (state !== 'running' && state !== '') return state;
  }
  return 'cut';
}

/** The command was run again over finished results: they come to the laptop, then the person says. */
async function keep(adb: Adb): Promise<void> {
  const parts = ['part1', 'part2', 'partfeel'].map((part) => `${TV_DIR}/${part}.done`);
  if (adb.shell(`cat ${parts.join(' ')} 2>/dev/null`) === '') return;
  if (await tables(adb)) say(`Copiés sur l'ordinateur : ${shown('public/resultat.txt')}`);
  if (await agreed('La télé garde déjà des résultats. Tout recommencer ?')) return;
  say(
    [
      "Rien n'est effacé. La même commande avec :",
      '  --part 1    refait seulement ce qui manque à la partie 1',
      '  --part 2    lance les 2 heures',
      '  --collect   montre les résultats',
    ].join('\n'),
  );
  process.exit(0);
}

/** The raw files and their tables go to a folder of their own, dated: nothing is written over them. */
function setAside(): void {
  const former = join(out, `raw-${String(Date.now())}`);
  renameSync(join(out, 'raw'), former);
  for (const [name] of TABLES) {
    for (const file of [`${name}.txt`, `${name}.json`]) {
      if (existsSync(join(out, file)))
        renameSync(join(out, file), join(former, file.replace('/', '-')));
    }
  }
}

async function session(adb: Adb, apk: string): Promise<void> {
  await allowed(adb);
  await free(adb);
  await keep(adb);
  webview(adb);
  sleepSettings(adb);
  adb.shell(`rm -rf ${TV_DIR}; mkdir -p ${TV_DIR}`);
  // A former session's files, its tables too, are kept beside the new ones.
  if (existsSync(join(out, 'raw'))) setAside();
  install(adb, apk);
  const since = Date.now();
  say("L'application se prépare toute seule sur la télé. Ne touche à rien.");
  await start(adb, 'setup');
  const prepared = await ending(adb, 'setup');
  const results = await fetch_(adb);
  for (const name of ['setup-facts', 'setup-signin', 'setup-checks']) {
    if (results.token(name) === null) {
      stop(
        prepared === 'stopped'
          ? 'La télé a été utilisée pendant la préparation. Relance la même commande quand tu veux.'
          : `L'étape ${name} a échoué. Dis-le-nous : ${results.events().join(', ') || 'aucune raison donnée'}`,
      );
    }
  }
  say(`Prête (${seconds(since)}). Regarde la télé et prends ta télécommande : elle te guide.`);
  await start(adb, 'feel');
  const felt = await ending(adb, 'feel');
  const after = await fetch_(adb);
  if (after.token('feel-feel') === null) {
    stop(
      felt === 'stopped'
        ? "Interrompu. Si une touche a ouvert autre chose, ce n'est pas grave : lance la même commande avec --part 1. Sinon, relance la même commande."
        : [
            `Cet essai a échoué. Dis-le-nous : ${after.events().join(', ') || felt}`,
            'Relance la même commande. Si ça échoue encore, la mesure marche sans cet essai : --part 1.',
          ].join('\n'),
    );
  }
  say(
    [
      '',
      'La partie 1 tourne sur la télé : environ 40 minutes (50 si la télé est lente), sans le son.',
      "- Tu peux fermer l'ordinateur. Tu peux aussi reprendre la télé quand tu veux : Accueil ou Retour arrête la mesure.",
      '- Arrêtée ? La même commande avec --part 1 refait seulement ce qui manque.',
      '- Finie ? Avec --collect, tu vois les résultats.',
    ].join('\n'),
  );
}

// ---- The results

async function fetch_(adb: Adb): Promise<Results> {
  await found(adb);
  const raw = join(out, 'raw');
  mkdirSync(raw, { recursive: true });
  const next = join(raw, 'next');
  const pull = (from: string): string => {
    const answer = adb.run(['pull', from, next], 120_000);
    const text = answer.ok ? readFileSync(next, 'utf8') : '';
    rmSync(next, { force: true });
    return text;
  };
  let report = pull(`${TV_DIR}/report.jsonl`);
  // A TV that keeps no log: the app's own folder, if this Android lets the shell read it.
  if (report === '') report = pull(`${APP_FILES}/report.jsonl`);
  const samples = pull(`${TV_DIR}/samples.txt`);
  if (report === '') return new Results('', '');
  // The TV only ever adds to its files. If this isn't what we had and more, it has lost some of it:
  // what the computer has is kept beside the new files.
  const file = join(raw, 'report.jsonl');
  if (existsSync(file) && !report.startsWith(readFileSync(file, 'utf8').trimEnd())) {
    setAside();
    mkdirSync(raw);
  }
  writeFileSync(file, report);
  if (samples !== '') writeFileSync(join(raw, 'samples.txt'), samples);
  return new Results(report, samples);
}

const TABLES = [
  ['resultat-complet', true],
  ['public/resultat', false],
] as const;

/** Reads the TV's results and writes the two tables: true when there was something to read. */
async function tables(adb: Adb): Promise<boolean> {
  const results = await fetch_(adb);
  const events = results.events();
  if (results.token('setup-facts') === null) {
    say("Aucun résultat lu sur la télé. Les fichiers d'avant, s'il y en a, ne sont pas remplacés.");
    return false;
  }
  for (const [name, exact] of TABLES) {
    const rows = results.rows(exact);
    const floor = results.floor();
    const rebuilt = results.rebuilt();
    const open = results.open();
    const more = [
      ...(floor.length === 0 ? [] : [printFloor(floor)]),
      ...(rebuilt.length === 0 ? [] : [printRebuilt(rebuilt)]),
      ...(open.length === 0 ? [] : [printOpen(open)]),
    ];
    writeFileSync(
      join(out, `${name}.txt`),
      [print(rows, events), ...more].map((table) => `${table}\n`).join('\n'),
    );
    writeFileSync(
      join(out, `${name}.json`),
      `${JSON.stringify({ rows, events, part3: floor, part4: rebuilt, part6: open }, null, 2)}\n`,
    );
  }
  return true;
}

async function collect(adb: Adb): Promise<boolean> {
  await allowed(adb);
  if (!(await tables(adb))) return false;
  say(readFileSync(join(out, 'public/resultat.txt'), 'utf8'));
  const words: Record<string, string> = {
    done: 'complète',
    running: 'en cours',
    stopped: 'arrêtée, à relancer',
    partial: 'finie, mais il manque une étape (à relancer une fois)',
    cut: 'coupée (la télé a redémarré ?), à relancer',
    '': 'pas encore lancée',
  };
  const part = (name: string): string => `Partie ${name} : ${words[adb.part(name)] ?? '?'}.`;
  const later = Object.keys(LOOKS_APP).filter((name) => adb.part(name) !== '');
  say(['1', '2', ...later].map(part).join(' '));
  say(`À nous envoyer : ${shown('public/resultat.txt')}`);
  say(`À garder pour toi : ${shown('resultat-complet.txt')}`);
  return true;
}

/** Takes everything of ours away, then looks: it never says "erased" of something that is there. */
async function remove(adb: Adb): Promise<void> {
  adb.end();
  adb.shell(`am force-stop ${PACKAGE}`);
  adb.run(['uninstall', PACKAGE]);
  adb.shell(`rm -rf ${TV_DIR} ${PUSHED}`);
  adb.shell("setprop log.tag.SalonState ''; setprop log.tag.SalonMeasure ''");
  // One of the helpers may have been born while the others were ended.
  adb.end();
  await found(adb);
  const app = adb.shell(`pm path ${PACKAGE}; echo looked`);
  if (!app.includes('looked') || app.includes('package:')) {
    stop(
      "L'application est encore sur la télé. Relance la même commande avec --remove, ou efface-la sur la télé : Paramètres → Applis → « Salon (mesure) » → Désinstaller.",
    );
  }
  const files = adb.shell(`ls -d ${TV_DIR} ${PUSHED} 2>/dev/null`);
  if (files !== '') say(`(Des fichiers sont restés sur la télé : ${files.replaceAll('\n', ', ')})`);
  adb.leave();
  say(
    [
      '',
      "L'application est effacée. Sur la télé, il te reste deux choses à faire :",
      '- Coupe « Débogage USB » et, si tu l’avais activé, « Débogage réseau » ou « sans fil » : sinon la télé reste ouverte au réseau.',
      "- Remets « Économiseur d'énergie » comme avant.",
    ].join('\n'),
  );
}

// Before any question: this folder and these four files are all that the command needs.
const apk = resolve(values.apk ?? join(HERE, 'salon-measure.apk'));
const first = values.part === undefined && !values.collect && !values.remove;
if (first && !existsSync(apk)) stop('Il manque le fichier de l’application : --apk <fichier>.');

const adb = await connect();
if (values.collect || values.remove) {
  const read = await collect(adb);
  if (values.remove) {
    const there = adb.shell(`pm path ${PACKAGE}`).includes('package:');
    if (!read && there && !(await agreed('Effacer quand même ?'))) stop('Rien n’est effacé.');
    await remove(adb);
  }
} else if (values.part !== undefined) {
  const part = values.part;
  if (!['1', '2', '3', '4', '5', '6'].includes(part)) stop('--part 1, 2, 3, 4, 5 ou 6.');
  await allowed(adb);
  if (!adb.shell(`cat ${TV_DIR}/partsetup.done`).includes('checks')) {
    stop("L'application n'est pas prête sur cette télé : commence par la commande sans option.");
  }
  if (LOOKS_APP[part] !== undefined) await renew(adb, apk, part);
  await start(adb, part);
  const started: Record<string, string> = {
    1: 'La partie 1 reprend : seulement ce qui manque. Accueil ou Retour l’arrête.',
    2: 'La partie 2 tourne : 2 heures, sans le son. Accueil ou Retour l’arrête ; il faudra alors la refaire en entier.',
    3: 'La partie 3 tourne : 30 minutes au plus, sans le son, sans personne. Accueil ou Retour l’arrête ; relancée, elle fait seulement ce qui manque.',
    4: 'La partie 4 tourne : 30 minutes au plus, sans le son, sans personne. Accueil ou Retour l’arrête ; relancée, elle fait seulement ce qui manque.',
    5: 'La partie 5 tourne : 2 heures, sans le son. Accueil ou Retour l’arrête ; il faudra alors la refaire en entier.',
    6: 'La partie 6 tourne : 30 minutes au plus, sans le son, sans personne. Accueil ou Retour l’arrête ; relancée, elle fait seulement ce qui manque.',
  };
  say(started[part] ?? '');
} else {
  await session(adb, apk);
}
process.exit(0);
