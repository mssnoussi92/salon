import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { startMock } from './mock-xtream.mjs';
import {
  runProbe,
  tempDir,
  writeAccountFile,
  runOnMock,
  runFolders,
  valuesFound,
} from './helpers.mjs';
import { runStamp } from '../lib/output.mjs';

// A fake file in an awkward layout: both naming schemes, suffixes, two unsuffixed blocks,
// an account without a server line, junk, quotes, CRLF, comments with values. Every value
// below must stay out of the output.
const FAKE_VALUES = [
  'fake-host-one.example',
  'fake-host-two.example',
  '8081',
  'fakeuserA',
  'fakepassA',
  'fakeuserB',
  'fakepassB',
  'fakeuserC',
  'fakepassC',
  'fakeuserD',
  'fakepassD',
  'junkvalue123',
  'unknownvalue',
  'commentedpass',
  'formerpass',
];
const FAKE_FILE = [
  '# fake QA accounts for tests',
  'SALON_QA_BASE_URL="http://fake-host-one.example:8081"',
  'SALON_QA_USER=fakeuserA',
  "SALON_QA_PASS='fakepassA'",
  'SALON_QA_USER_2=fakeuserB',
  'SALON_QA_PASS_2=fakepassB # second on the same panel',
  'export SALON_QA_SERVER_3=https://fake-host-two.example',
  'SALON_QA_USERNAME_3=fakeuserC',
  'SALON_QA_PASSWORD_3=fakepassC',
  'SALON_QA_SERVER=http://fake-host-one.example:8081',
  'SALON_QA_USERNAME=fakeuserD',
  'SALON_QA_PASSWORD=fakepassD # was pass=formerpass',
  'junkvalue123 without equals',
  'SALON_QA_OTHER=unknownvalue',
  '# SALON_QA_PASSWORD_2=commentedpass',
  '',
].join('\r\n');

test('--help prints usage and exits 0', async () => {
  const r = await runProbe(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Usage/);
  assert.match(r.stdout, /--check-file/);
  assert.match(r.stdout, /--second-stream/);
  assert.match(r.stdout, /Exit codes/);
  assert.ok(!r.stdout.includes('://'));
});

test('--check-file prints structure only, never a value from the file', async (t) => {
  const dir = tempDir(t);
  const file = writeAccountFile(dir, FAKE_FILE, 0o600);
  const r = await runProbe(['--check-file', '--account-file', file], { home: dir });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(valuesFound(r.stdout + r.stderr, [...FAKE_VALUES, '://', dir]), []);
  const rep = JSON.parse(r.stdout);
  assert.equal(rep.connectsToNothing, true);
  assert.equal(rep.fileModeOk, true);
  assert.equal(rep.accountsRecognised, 4);
  // account-2 (_2, the docs/07 §9.4 names) has no server line of its own: it never runs,
  // whatever base URLs the file holds.
  assert.equal(rep.completeAccounts, 3);
  assert.deepEqual(
    rep.accounts.map((a) => [a.account, a.layout, a.scheme, a.complete, a.notRunBecause]),
    [
      ['account-1', 'block 1', 'http', true, []],
      ['account-2', 'suffix _2', null, false, ['no server']],
      ['account-3', 'suffix _3', 'https', true, []],
      ['account-4', 'block 2', 'http', true, []],
    ],
  );
  assert.deepEqual(
    rep.accounts.map((a) => a.lines),
    [
      { base: 2, user: 3, pass: 4 },
      { base: null, user: 5, pass: 6 },
      { base: 7, user: 8, pass: 9 },
      { base: 10, user: 11, pass: 12 },
    ],
  );
  assert.deepEqual(rep.panels, [
    { panel: 'panel-A', accounts: [1, 4] },
    { panel: 'panel-B', accounts: [3] },
  ]);
  assert.deepEqual(rep.notUnderstood, [{ line: 13 }, { line: 14, key: 'SALON_QA_OTHER' }]);
  assert.deepEqual(rep.warnings, [
    'account-2 (suffix _2): no server line (SALON_QA_BASE_URL_2); not run (every account needs its own server line, also on the same panel as another account; a server line is never taken from another account)',
  ]);
});

test('--check-file warns about a file mode other than 0600 and exits 2 with no complete account', async (t) => {
  const dir = tempDir(t);
  const file = writeAccountFile(
    dir,
    'SALON_QA_SERVER=http://fake-host-one.example\nSALON_QA_USERNAME=fakeuserA\n',
    0o644,
  );
  const r = await runProbe(['--check-file', '--account-file', file], { home: dir });
  assert.equal(r.code, 2);
  const rep = JSON.parse(r.stdout);
  assert.equal(rep.fileMode, '0644');
  assert.ok(rep.warnings.some((w) => w.includes('expected 0600')));
  assert.equal(rep.accounts[0].hasPass, false);
  assert.deepEqual(valuesFound(r.stdout, ['fake-host-one.example', 'fakeuserA']), []);
});

test('bad input exits 2 and echoes nothing it was given', async (t) => {
  const dir = tempDir(t);
  const unknown = await runProbe(['--frobnicate=secret-ish']);
  assert.equal(unknown.code, 2);
  assert.ok(!unknown.stderr.includes('secret-ish'));
  const missing = await runProbe(['--account-file', join(dir, 'does-not-exist.env')], {
    home: dir,
  });
  assert.equal(missing.code, 2);
  assert.ok(!missing.stderr.includes(dir), 'the path is not printed');
  const defaultPath = await runProbe([], { home: dir }); // HOME is the temp dir: no file there
  assert.equal(defaultPath.code, 2);
  const file = writeAccountFile(dir, FAKE_FILE);
  const noSuch = await runProbe(['--account-file', file, '--account', '9'], { home: dir });
  assert.equal(noSuch.code, 2);
  // --test-timing is refused for a host that is not loopback, before any connection
  const notLoop = await runProbe(['--account-file', file, '--test-timing'], { home: dir });
  assert.equal(notLoop.code, 2);
  assert.match(notLoop.stderr, /only for loopback/);
  assert.deepEqual(
    valuesFound(
      unknown.stderr + missing.stderr + defaultPath.stderr + noSuch.stderr + notLoop.stderr,
      FAKE_VALUES,
    ),
    [],
  );
});

test('output: a new UTC-stamped folder (0700) with summary.json and categories.json (0600); stdout equals summary.json', async (t) => {
  const mock = await startMock({ accounts: [{ user: 'out-user', pass: 'out-pass' }] });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [{ user: 'out-user', pass: 'out-pass' }]);
  assert.equal(r.code, 0, r.stderr);
  const runs = runFolders(r.out);
  assert.equal(runs.length, 1);
  const [run] = runs;
  assert.match(run.name, /^\d{8}-\d{6}$/);
  assert.equal(run.dirMode, 0o700);
  assert.deepEqual(Object.keys(run.files).sort(), ['categories.json', 'summary.json']);
  for (const f of Object.values(run.files)) assert.equal(f.mode, 0o600);
  assert.equal(run.files['summary.json'].text, r.stdout);
  const cats = JSON.parse(run.files['categories.json'].text);
  assert.equal(cats.accounts['account-1'].vod['101'].items, 120);
  assert.ok(!r.stderr.includes(r.dir), 'the output path is not printed');
});

test('runStamp is UTC yyyymmdd-hhmmss', () => {
  assert.equal(runStamp(new Date(Date.UTC(2026, 11, 8, 3, 4, 5))), '20261208-030405');
});
