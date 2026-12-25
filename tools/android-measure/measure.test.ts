import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

// The owner's command itself, in a home folder of its own, with a fake adb first on the PATH.
const HERE = fileURLToPath(new URL('.', import.meta.url));
const ADDRESS = 'tv.example:40123';
const DIR = '/data/local/tmp/salon-measure';
const done = (token: string): string =>
  `${JSON.stringify({ t: 1, token, step: 'x', what: 'state', value: 'done' })}\n`;
const PREPARED = ['setup-facts-1', 'setup-signin-1', 'setup-checks-1'].map(done).join('');
/** The TV's own folder after part 1. */
const FINISHED: Readonly<Record<string, string>> = {
  'report.jsonl': PREPARED,
  'partfeel.done': 'feel\n',
  'part1.done': 'cold-1\n',
  'part1.state': 'done',
};

/** What fake-adb.sh plays. */
interface Tv {
  readonly link: 'none' | 'unauthorized' | 'offline' | 'device';
  /** Is there a TV at this address? */
  readonly reachable: boolean;
  /** Does it know the computer already? */
  readonly knows: boolean;
  /** The person says yes at the n-th look; null: never. */
  readonly yesAfter: number | null;
  /** So many connections find it still waking up. */
  readonly asleep: number;
  readonly files: Readonly<Record<string, string>>;
  readonly app: boolean;
  /** What sha256sum says of the app that is there. */
  readonly sum: string;
  /** The build number of the app that --apk brings. */
  readonly version: number;
  /** The TV refuses to uninstall. */
  readonly keepsApp: boolean;
  /** How each part ends; one that isn't here never starts. */
  readonly ends: Readonly<Record<string, string>>;
  readonly report: string;
}
const ENDS = {
  setup: 'done',
  feel: 'done',
  1: 'running',
  2: 'running',
  3: 'running',
  4: 'running',
  5: 'running',
  6: 'running',
};
const KNOWN: Tv = {
  link: 'none',
  reachable: true,
  knows: true,
  yesAfter: null,
  asleep: 0,
  files: {},
  app: false,
  sum: '',
  version: 5,
  keepsApp: false,
  ends: ENDS,
  report: PREPARED + done('feel-feel-1'),
};

let home = '';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'measure-'));
  mkdirSync(join(home, 'bin'));
  symlinkSync(join(HERE, 'fake-adb.sh'), join(home, 'bin/adb'));
  writeFileSync(join(home, 'salon-measure.apk'), '');
});
afterEach(() => {
  rmSync(home, { recursive: true });
});

interface Run {
  readonly code: number | null;
  readonly text: string;
  readonly calls: readonly string[];
  readonly files: readonly string[];
  readonly app: boolean;
}
function run(scene: Partial<Tv>, answers: string, ...args: readonly string[]): Run {
  const tv = { ...KNOWN, ...scene };
  const folder = mkdtempSync(join(home, 'fake-'));
  mkdirSync(join(folder, 'tv'));
  const files: Record<string, string | null> = {
    link: tv.link,
    reachable: tv.reachable ? '' : null,
    knows: tv.knows ? '' : null,
    'yes-after': tv.yesAfter === null ? null : String(tv.yesAfter),
    asleep: String(tv.asleep),
    app: tv.app ? tv.sum : null,
    version: String(tv.version),
    'keeps-app': tv.keepsApp ? '' : null,
    report: tv.report,
    ...Object.fromEntries(Object.entries(tv.ends).map(([part, end]) => [`ends-${part}`, end])),
    ...Object.fromEntries(Object.entries(tv.files).map(([name, text]) => [`tv/${name}`, text])),
  };
  for (const [name, text] of Object.entries(files)) {
    if (text !== null) writeFileSync(join(folder, name), text);
  }
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(HERE, 'measure.ts'), ...args],
    {
      encoding: 'utf8',
      input: `${ADDRESS}\n${answers}`,
      env: {
        HOME: home,
        PATH: `${join(home, 'bin')}:/usr/bin:/bin`,
        FAKE_TV: folder,
        SALON_MEASURE_PACE: '0',
      },
    },
  );
  const text = stdout + stderr;
  // Whatever happens: never the address, never the home folder.
  expect(text).not.toContain('tv.example');
  expect(text).not.toContain(home);
  return {
    code: status,
    text,
    calls: readFileSync(join(folder, 'calls'), 'utf8').split('\n'),
    files: readdirSync(join(folder, 'tv')),
    app: existsSync(join(folder, 'app')),
  };
}
const bare = (scene: Partial<Tv>, answers: string): Run =>
  run(scene, answers, '--apk', join(home, 'salon-measure.apk'));
const count = (calls: readonly string[], verb: string): number =>
  calls.filter((call) => call.split(' ')[0] === verb).length;

describe('the TV and the computer', () => {
  test('the first time: the TV asks, the person says yes', () => {
    const { code, text, calls } = run(
      { knows: false, yesAfter: 3, files: FINISHED },
      '',
      '--collect',
    );
    expect(text).toContain('La télé pose une question');
    expect(code).toBe(0);
    expect(count(calls, 'connect')).toBe(1);
  });

  test('the person says no, or nothing: it was asked once, and says how to be asked again', () => {
    const { code, text, calls } = run({ knows: false }, '', '--collect');
    expect(code).toBe(1);
    expect(text).toContain('Relance la même commande : la télé repose la question.');
    expect(count(calls, 'connect')).toBe(1);
  });

  test('the question is gone: the command run again brings it back', () => {
    const former = { link: 'unauthorized', knows: false, yesAfter: 2, files: FINISHED } as const;
    const { code, text, calls } = run(former, '', '--collect');
    expect(text).toContain('La télé pose une question');
    expect(code).toBe(0);
    expect(count(calls, 'disconnect')).toBe(1);
  });

  test('already allowed: no question, and a link that is there is kept', () => {
    for (const link of ['none', 'device'] as const) {
      const { code, text, calls } = run({ link, files: FINISHED }, '', '--collect');
      expect(code).toBe(0);
      expect(text).not.toContain('pose une question');
      expect(count(calls, 'disconnect')).toBe(link === 'none' ? 1 : 0);
    }
  });

  test('a wrong address: an error at once, the address first', () => {
    const { code, text } = run({ reachable: false }, '', '--collect');
    expect(code).toBe(1);
    expect(text).toContain('La télé ne répond pas (failed to connect');
    expect(text.indexOf("L'adresse est-elle la bonne")).toBeLessThan(text.indexOf('Débogage USB'));
  });

  test('a TV that is waking up is waited for; one that sleeps is said to', () => {
    const waking = run({ asleep: 2, files: FINISHED }, '', '--collect');
    expect(waking.code).toBe(0);
    expect(waking.text).toContain('La télé ne répond pas encore. Je réessaie.');
    const asleep = run({ asleep: 1_000 }, '', '--collect');
    expect(asleep.code).toBe(1);
    expect(asleep.text).toContain('Allume-la avec la télécommande');
  });
});

describe('the session', () => {
  test('goes on to part 1', () => {
    const { code, text } = bare({}, '');
    expect(text).toContain('La partie 1 tourne sur la télé');
    expect(text).not.toContain('Tout recommencer');
    expect(code).toBe(0);
  });

  test.each(['', 'non\n', 'on verra\n'])('results are there, the answer is %j: kept', (answer) => {
    const { code, text, files } = bare({ files: FINISHED }, answer);
    expect(text).toContain('La télé garde déjà des résultats. Tout recommencer ? (oui / non)');
    for (const option of ['--part 1', '--part 2', '--collect']) expect(text).toContain(option);
    expect(code).toBe(0);
    expect(files).toEqual(Object.keys(FINISHED).sort());
    expect(readFileSync(join(home, 'salon-mesure/raw/report.jsonl'), 'utf8')).toBe(PREPARED);
  });

  test('results are there, the answer is yes: they are on the computer first', () => {
    const { code, calls } = bare({ files: FINISHED }, 'oui\n');
    expect(code).toBe(0);
    const at = (what: string): number => calls.findIndex((call) => call.includes(what));
    expect(at('report.jsonl')).toBeLessThan(at('rm -rf'));
    const folder = join(home, 'salon-mesure');
    const former = readdirSync(folder).find((name) => name.startsWith('raw-')) ?? '';
    expect(readdirSync(join(folder, former)).sort()).toEqual([
      'public-resultat.json',
      'public-resultat.txt',
      'report.jsonl',
      'resultat-complet.json',
      'resultat-complet.txt',
    ]);
  });

  test('a key that opens another app during the try-out: --part 1 goes round it', () => {
    const { code, text } = bare({ ends: { ...ENDS, feel: 'stopped' }, report: PREPARED }, '');
    expect(code).toBe(1);
    expect(text).toContain('Si une touche a ouvert autre chose');
    expect(text).toContain('--part 1');
  });

  test('a part that does not start: what to do next', () => {
    const { code, text } = bare({ ends: {} }, '');
    expect(code).toBe(1);
    expect(text).toContain("La préparation n'a pas démarré. Relance la même commande.");
  });
});

describe('part 3', () => {
  const READY = { ...FINISHED, 'partsetup.done': 'facts\nsignin\nchecks\n' };
  const third = (scene: Partial<Tv>): Run =>
    run(scene, '', '--part', '3', '--apk', join(home, 'salon-measure.apk'));

  test('another app is there: replaced, and what was measured stays on both sides', () => {
    const { code, text, calls, files } = third({ files: READY, app: true });
    expect(text).toContain('La partie 3 tourne');
    expect(code).toBe(0);
    const at = (what: string): number => calls.findIndex((call) => call.includes(what));
    expect(at('pull')).toBeLessThan(at('uninstall'));
    expect(at('uninstall')).toBeLessThan(at('install --no-streaming'));
    expect(calls.join('\n')).not.toContain('rm -rf');
    expect(files).toEqual(expect.arrayContaining(Object.keys(READY)));
    expect(readFileSync(join(home, 'salon-mesure/raw/report.jsonl'), 'utf8')).toBe(PREPARED);
  });

  test('the same app is there: nothing is installed again', () => {
    const sum = spawnSync('sha256sum', [join(home, 'salon-measure.apk')], { encoding: 'utf8' });
    const { code, calls } = third({ files: READY, app: true, sum: sum.stdout });
    expect(code).toBe(0);
    expect(calls.join('\n')).not.toContain('install --no-streaming');
  });

  test('the app of parts 1 and 2 cannot do it', () => {
    const { code, text } = third({ files: READY, version: 1 });
    expect(code).toBe(1);
    expect(text).toContain("elle n'a pas la partie 3");
  });

  test('files of another day on the computer are kept beside the new ones', () => {
    const raw = join(home, 'salon-mesure/raw');
    mkdirSync(raw, { recursive: true });
    writeFileSync(join(raw, 'report.jsonl'), done('1-another-day-1'));
    expect(run({ files: FINISHED }, '', '--collect').code).toBe(0);
    const former = readdirSync(join(home, 'salon-mesure')).find((name) => name.startsWith('raw-'));
    expect(
      readFileSync(join(home, 'salon-mesure', former ?? '', 'report.jsonl'), 'utf8'),
    ).toContain('another-day');
    expect(readFileSync(join(raw, 'report.jsonl'), 'utf8')).toBe(PREPARED);
  });
});

describe('parts 4 and 5', () => {
  const READY = {
    ...FINISHED,
    'partsetup.done': 'facts\nsignin\nchecks\n',
    'part3.done': 'signin\nfilm-bare\n',
  };
  const run4 = (part: string, scene: Partial<Tv>): Run =>
    run(scene, '', '--part', part, '--apk', join(home, 'salon-measure.apk'));

  test.each([
    ['4', '30 minutes au plus'],
    ['5', '2 heures'],
    ['6', '30 minutes au plus'],
  ])('part %s: the new app takes the place of the one that is there', (part, words) => {
    const { code, text, calls, files } = run4(part, { files: READY, app: true });
    expect(text).toContain(`La partie ${part} tourne : ${words}`);
    expect(code).toBe(0);
    expect(calls.join('\n')).toContain('install --no-streaming');
    // The account goes with the former app: each of these parts signs in again.
    for (const of of ['3', '4', '5', '6']) {
      expect(calls.join('\n')).toContain(`/^signin$/d' ${DIR}/part${of}.done`);
    }
    expect(files).toEqual(expect.arrayContaining(Object.keys(READY)));
  });

  test.each([
    ['of part 3 does not know the rebuilt page', 2],
    ['of before has the held arrow of before', 3],
  ])('the app %s', (_why, version) => {
    const { code, text } = run4('4', { files: READY, version });
    expect(code).toBe(1);
    expect(text).toContain("elle n'a pas la partie 4");
  });

  test('the app of part 5 does not know part 6', () => {
    const { code, text } = run4('6', { files: READY, version: 4 });
    expect(code).toBe(1);
    expect(text).toContain("elle n'a pas la partie 6");
  });

  test('--collect says how each part that was started ended', () => {
    const files = { ...READY, 'part4.state': 'done', 'part5.state': 'stopped' };
    const { text } = run({ files }, '', '--collect');
    expect(text).toContain('Partie 4 : complète. Partie 5 : arrêtée, à relancer.');
    expect(text).not.toContain('Partie 3 :');
  });
});

describe('the end', () => {
  test('the files are shown from the home folder', () => {
    const { text } = run({ files: FINISHED }, '', '--collect');
    expect(text).toContain('À nous envoyer : salon-mesure/public/resultat.txt');
  });

  test('erased: the app, its files, the pushed file; then what to switch off', () => {
    const { code, text, calls, app } = run({ files: FINISHED, app: true }, '', '--remove');
    expect(code).toBe(0);
    expect(app).toBe(false);
    expect(calls.join('\n')).toContain(`rm -rf ${DIR} ${DIR}.apk`);
    expect(text).toMatch(/L'application est effacée[^]*Débogage USB[^]*Économiseur d'énergie/);
  });

  test('an app that stays is said to stay', () => {
    const { code, text } = run({ files: FINISHED, app: true, keepsApp: true }, '', '--remove');
    expect(code).toBe(1);
    expect(text).toContain("L'application est encore sur la télé");
    expect(text).not.toContain('est effacée');
  });

  test('nothing could be read: it asks before it erases', () => {
    const { code, text, app } = run({ app: true }, '', '--remove');
    expect(code).toBe(1);
    expect(text).toContain('Rien n’est effacé');
    expect(app).toBe(true);
  });
});
