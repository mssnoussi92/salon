// AND-00 (docs/briefs/AND-00.md; branch exp/and-00-measure-tv, never merged): the one command.
//   node tools/android-measure/measure.ts --apk <file> --out <folder outside the repository>
//        asks for the TV's address, installs, prepares, waits for the person, starts part 1
//   … --out <folder> --part 1        starts part 1 again (the missing steps only)
//   … --out <folder> --part 1 --again  the three videos only: the lost frames were near the limit
//   … --out <folder> --part 2        starts the 2-hour run, when the person chooses
//   … --out <folder> --collect       fetches the files and prints the table
//   … --out <folder> --remove        the same, then uninstalls the app and disconnects
//   --serial emulator-5554           an emulator instead of an address; --short: the dry run
//   --pair                           Android's own wireless pairing (an address and a code)
// It is the person who starts it. What it prints for them is in French. The TV's address is asked
// for, never written: not in a file, not on the command line, and adb's texts say <tv>.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_FILES, Adb, PACKAGE, TV_DIR, sleep } from './adb.ts';
import { Results, print } from './table.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({
  options: {
    apk: { type: 'string' },
    out: { type: 'string' },
    serial: { type: 'string' },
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

if (values.out === undefined) stop('Il manque --out <dossier, hors du dépôt>.');
const out = resolve(values.out);
const inside = relative(resolve(HERE, '../..'), out);
if (!inside.startsWith('..')) stop('--out doit être un dossier hors du dépôt.');
mkdirSync(out, { recursive: true });

// ---- Which device

async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(question);
  terminal.close();
  return answer.trim();
}

async function connect(): Promise<Adb> {
  if (values.serial !== undefined) return new Adb(values.serial);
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
  say(`WebView de la télé : ${version ?? 'version inconnue'}`);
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

const short = values.short ? ' short' : '';
const command = (part: string): string => `sh ${TV_DIR}/on-tv.sh ${part}${short}`;

/** Nothing is replaced or erased under a part that runs. */
function free(adb: Adb): void {
  if (adb.shell('ps -A -o ARGS').includes('on-tv.sh')) {
    stop('Une partie tourne déjà. Pour l’arrêter : Accueil ou Retour sur la télécommande.');
  }
}

/** The part goes on by itself on the TV, the laptop may be closed. */
async function start(adb: Adb, part: string): Promise<void> {
  free(adb);
  adb.run(['push', join(HERE, 'on-tv.sh'), `${TV_DIR}/on-tv.sh`]);
  adb.shell(`rm -f ${TV_DIR}/part${part}.state`);
  if (values.again) adb.shell(`sed -i '/^steady-/d' ${TV_DIR}/part1.done`);
  adb.shell(`nohup setsid ${command(part)} > ${TV_DIR}/part${part}.txt 2>&1 < /dev/null &`);
  for (let tries = 0; tries < 20; tries += 1) {
    await sleep(500);
    if (adb.part(part) === 'running') return;
  }
  stop(`La partie ${part} n'a pas démarré.`);
}

async function session(adb: Adb, apk: string): Promise<void> {
  await allowed(adb);
  free(adb);
  webview(adb);
  sleepSettings(adb);
  adb.shell(`rm -rf ${TV_DIR}; mkdir -p ${TV_DIR}`);
  install(adb, apk);
  adb.run(['push', join(HERE, 'on-tv.sh'), `${TV_DIR}/on-tv.sh`]);
  const since = Date.now();
  say("L'application se prépare toute seule sur la télé. Ne touche à rien.");
  await adb.follow(command('setup'));
  const results = await fetch_(adb);
  for (const name of ['setup-facts', 'setup-signin', 'setup-checks']) {
    if (results.token(name) === null) {
      stop(
        `L'étape ${name} a échoué. Dis-le-nous : ${results.events().join(', ') || 'aucune raison donnée'}`,
      );
    }
  }
  say(`Prête (${seconds(since)}). Regarde la télé et prends ta télécommande : elle te guide.`);
  await adb.follow(command('feel'));
  if ((await fetch_(adb)).token('feel-feel') === null) {
    stop('Interrompu. Relance la même commande quand tu veux.');
  }
  await start(adb, '1');
  say(
    [
      '',
      'La partie 1 tourne sur la télé : environ 40 minutes (50 si la télé est lente), sans le son.',
      "- Tu peux fermer l'ordinateur. Tu peux aussi reprendre la télé quand tu veux : Accueil ou Retour arrête la mesure.",
      '- Arrêtée ? La même commande avec --part 1 (sans --apk) refait seulement ce qui manque.',
      '- Finie ? Avec --collect, tu vois les résultats.',
    ].join('\n'),
  );
}

// ---- The results

async function fetch_(adb: Adb): Promise<Results> {
  const raw = join(out, 'raw');
  mkdirSync(raw, { recursive: true });
  const pull = (from: string, to: string): string => {
    const answer = adb.run(['pull', from, join(raw, to)], 120_000);
    return answer.ok ? readFileSync(join(raw, to), 'utf8') : '';
  };
  let report = pull(`${APP_FILES}/report.jsonl`, 'report.jsonl');
  if (report === '') {
    // The TV refuses the app's folder: Logcat holds the same lines, as far back as it goes.
    report = adb.shell('logcat -d -v raw -s SalonMeasure:I');
    writeFileSync(join(raw, 'report.jsonl'), report);
    say("(Le dossier de l'application est fermé sur cette télé : résultats lus dans Logcat.)");
  }
  return Promise.resolve(new Results(report, pull(`${TV_DIR}/samples.txt`, 'samples.txt')));
}

async function collect(adb: Adb): Promise<void> {
  await allowed(adb);
  const results = await fetch_(adb);
  const rows = results.rows();
  const events = results.events();
  const text = print(rows, events);
  writeFileSync(join(out, 'result.txt'), `${text}\n`);
  writeFileSync(join(out, 'result.json'), `${JSON.stringify({ rows, events }, null, 2)}\n`);
  say(text);
  const words: Record<string, string> = {
    done: 'complète',
    running: 'en cours',
    stopped: 'arrêtée, à relancer',
    '': 'pas encore lancée',
  };
  say(`\nPartie 1 : ${words[adb.part('1')] ?? '?'}. Partie 2 : ${words[adb.part('2')] ?? '?'}.`);
  say(`Résultats : ${join(out, 'result.txt')}`);
}

function remove(adb: Adb): void {
  adb.shell(`am force-stop ${PACKAGE}`);
  adb.run(['uninstall', PACKAGE]);
  adb.shell(`rm -rf ${TV_DIR}`);
  if (values.serial === undefined) adb.host('disconnect');
  say(
    "L'application est effacée. Sur la télé, remets « Économiseur d'énergie » comme avant et, si tu veux, coupe « Débogage USB ».",
  );
}

const adb = await connect();
if (values.collect || values.remove) {
  await collect(adb);
  if (values.remove) remove(adb);
} else if (values.part !== undefined) {
  if (values.part !== '1' && values.part !== '2') stop('--part 1 ou --part 2.');
  await allowed(adb);
  await start(adb, values.part);
  say(
    values.part === '1'
      ? 'La partie 1 reprend : seulement ce qui manque. Accueil ou Retour l’arrête.'
      : 'La partie 2 tourne : 2 heures, sans le son. Accueil ou Retour l’arrête ; il faudra alors la refaire en entier.',
  );
} else {
  if (values.apk === undefined) stop('Il manque --apk <fichier>.');
  await session(adb, resolve(values.apk));
}
process.exit(0);
