// AND-00 (docs/briefs/AND-00.md; branch exp/and-00-measure-tv, never merged): the one command.
//   node tools/android-measure/measure.ts [--apk <file>, or salon-measure.apk beside this script]
//        asks for the TV's address, installs, prepares, waits for the person, starts part 1
//   … --part 1            starts part 1 again (the missing steps only)
//   … --part 1 --again    the three videos only: the lost frames were near the limit
//   … --part 2            starts the 2-hour run, when the person chooses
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
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_FILES, Adb, PACKAGE, TV_DIR, sleep } from './adb.ts';
import { Results, major, print } from './table.ts';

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

// ---- Which device

async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(question);
  terminal.close();
  return answer.trim();
}

async function connect(): Promise<Adb> {
  if (values.pair) {
    const where = await ask("Adresse d'association affichée par la télé (avec son port) : ");
    const code = await ask('Code affiché par la télé : ');
    const paired = new Adb(where).host('pair', where, code);
    if (!/success/i.test(paired.text)) stop(`L'association a échoué : ${paired.text}`);
  }
  const typed = await ask('Adresse de la télé (Paramètres → Réseau) : ');
  if (typed === '') stop('Aucune adresse.');
  const address = typed.includes(':') ? typed : `${typed}:5555`;
  const adb = new Adb(address);
  const answer = adb.host('connect', address);
  if (!/connected to/i.test(answer.text)) {
    stop(
      [
        `La télé ne répond pas (${answer.text}).`,
        '- « Débogage USB » est-il activé ? Certaines télés ont en plus « Débogage réseau » ou « Débogage sans fil ».',
        "- Si la télé affiche une adresse d'association et un code, relance avec --pair.",
      ].join('\n'),
    );
  }
  return adb;
}

async function allowed(adb: Adb): Promise<void> {
  for (let tries = 0; tries < 60; tries += 1) {
    const state = adb.run(['get-state']).text;
    if (state === 'device') return;
    if (tries === 0) say('Sur la télé : réponds « Toujours autoriser cet ordinateur ».');
    await sleep(2_000);
  }
  stop("La télé n'a pas autorisé l'ordinateur.");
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
  const compiled = adb.shell(`cmd package compile -f -m speed-profile ${PACKAGE}`, 300_000);
  if (!compiled.includes('Success')) say(`(profil non compilé : ${compiled})`);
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
    ['setup', 'feel', '1', '2'].some((part) => adb.part(part) === 'running');
  // A part that was just stopped needs a second or two to put its things away.
  for (let tries = 0; tries < 15 && adb.busy() && !runs(); tries += 1) await sleep(1_000);
  if (adb.busy()) {
    stop('Une partie tourne déjà. Pour l’arrêter : Accueil ou Retour sur la télécommande.');
  }
  // A script that was killed leaves its two readers of the app's log behind.
  adb.shell("pkill -9 -f 'on-tv[.]sh'; pkill -9 -f 'logcat.*Salon[SM]'");
}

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
  stop(`La partie ${part} n'a pas démarré.`);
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

async function session(adb: Adb, apk: string): Promise<void> {
  await allowed(adb);
  await free(adb);
  webview(adb);
  sleepSettings(adb);
  adb.shell(`rm -rf ${TV_DIR}; mkdir -p ${TV_DIR}`);
  // A former session's files are kept beside the new ones.
  if (existsSync(join(out, 'raw')))
    renameSync(join(out, 'raw'), join(out, `raw-${String(Date.now())}`));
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
        ? 'Interrompu. Relance la même commande quand tu veux.'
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
  const pull = (from: string, to: string): string => {
    const answer = adb.run(['pull', from, join(raw, to)], 120_000);
    return answer.ok ? readFileSync(join(raw, to), 'utf8') : '';
  };
  let report = pull(`${TV_DIR}/report.jsonl`, 'report.jsonl');
  // A TV that keeps no log: the app's own folder, if this Android lets the shell read it.
  if (report === '') report = pull(`${APP_FILES}/report.jsonl`, 'report.jsonl');
  return new Results(report, pull(`${TV_DIR}/samples.txt`, 'samples.txt'));
}

async function collect(adb: Adb): Promise<boolean> {
  await allowed(adb);
  const results = await fetch_(adb);
  const events = results.events();
  if (results.token('setup-facts') === null) {
    say("Aucun résultat lu sur la télé. Les fichiers d'avant, s'il y en a, ne sont pas remplacés.");
    return false;
  }
  for (const [name, exact] of [
    ['resultat-complet', true],
    ['public/resultat', false],
  ] as const) {
    const rows = results.rows(exact);
    writeFileSync(join(out, `${name}.txt`), `${print(rows, events)}\n`);
    writeFileSync(join(out, `${name}.json`), `${JSON.stringify({ rows, events }, null, 2)}\n`);
  }
  say(print(results.rows(false), events));
  const words: Record<string, string> = {
    done: 'complète',
    running: 'en cours',
    stopped: 'arrêtée, à relancer',
    partial: 'finie, mais il manque une étape (à relancer une fois)',
    cut: 'coupée (la télé a redémarré ?), à relancer',
    '': 'pas encore lancée',
  };
  say(`\nPartie 1 : ${words[adb.part('1')] ?? '?'}. Partie 2 : ${words[adb.part('2')] ?? '?'}.`);
  say(`Tableau complet, à garder pour toi : ${join(out, 'resultat-complet.txt')}`);
  return true;
}

function remove(adb: Adb): void {
  adb.shell("pkill -9 -f 'on-tv[.]sh'; pkill -9 -f 'logcat.*Salon[SM]'");
  adb.shell(`am force-stop ${PACKAGE}`);
  adb.run(['uninstall', PACKAGE]);
  adb.shell(`rm -rf ${TV_DIR}`);
  adb.shell("setprop log.tag.SalonState ''; setprop log.tag.SalonMeasure ''");
  adb.leave();
  say(
    "L'application est effacée. Sur la télé, remets « Économiseur d'énergie » comme avant et, si tu veux, coupe « Débogage USB ».",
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
    if (!read && there && !/^o/i.test(await ask('Effacer quand même ? (oui / non) ')))
      stop('Rien n’est effacé.');
    remove(adb);
  }
} else if (values.part !== undefined) {
  if (values.part !== '1' && values.part !== '2') stop('--part 1 ou --part 2.');
  await allowed(adb);
  if (!adb.shell(`cat ${TV_DIR}/partsetup.done`).includes('checks')) {
    stop("L'application n'est pas prête sur cette télé : commence par la commande sans option.");
  }
  await start(adb, values.part);
  say(
    values.part === '1'
      ? 'La partie 1 reprend : seulement ce qui manque. Accueil ou Retour l’arrête.'
      : 'La partie 2 tourne : 2 heures, sans le son. Accueil ou Retour l’arrête ; il faudra alors la refaire en entier.',
  );
} else {
  await session(adb, apk);
}
process.exit(0);
