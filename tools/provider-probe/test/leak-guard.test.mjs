import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { findLeak, makeGuard, LeakError, containsBounded } from '../lib/leak-guard.mjs';
import { parseAccountFile } from '../lib/account-file.mjs';
import { startMock } from './mock-xtream.mjs';
import { runOnMock, runFolders, tempDir, writeAccountFile, runProbe } from './helpers.mjs';

const secrets = parseAccountFile(
  'SALON_QA_SERVER=http://Provider.Example:8080\nSALON_QA_USERNAME=qa.user\nSALON_QA_PASSWORD=p@ss w"rd\n',
).secrets;

test('finds every kind of value from the account file', () => {
  assert.equal(findLeak('{"x":"qa.user"}', secrets), 'user name');
  assert.equal(findLeak('error at provider.example', secrets), 'host');
  assert.equal(findLeak('PROVIDER.EXAMPLE', secrets), 'host'); // hosts are case-insensitive
  assert.equal(findLeak('provider.example:8080', secrets), 'host'); // the host kind is checked first
  assert.equal(findLeak('p@ss w"rd', secrets), 'password');
  assert.equal(findLeak('?password=p%40ss%20w%22rd', secrets), 'password'); // URL-encoded
  assert.equal(findLeak('{"v":"p@ss w\\"rd"}', secrets), 'password'); // JSON-escaped
  assert.equal(findLeak('password=p%40ss+w%22rd', secrets), 'password'); // form-encoded
  assert.equal(findLeak('see http:// anything', []), 'URL');
  assert.equal(findLeak('{"ok":true,"count":3}', secrets), null);
});

test('host:port is its own kind when the host alone is not in the list', () => {
  assert.equal(
    findLeak('x provider.example:8080 y', [{ kind: 'host:port', value: 'provider.example:8080' }]),
    'host:port',
  );
  assert.equal(
    findLeak('base http://provider.example:8080', [
      { kind: 'base URL', value: 'http://provider.example:8080' },
    ]),
    'base URL',
  );
});

test('numbers inside larger numbers are not hits; a standalone number is', () => {
  assert.equal(containsBounded('"bytes": 41234567', '123456'), false);
  assert.equal(containsBounded('"bytes": 123456,', '123456'), true);
  assert.equal(containsBounded('"x":"123456"', '123456'), true);
  assert.equal(containsBounded('abc', ''), false);
});

test('makeGuard throws a LeakError that names only the kind', () => {
  const guard = makeGuard(secrets);
  assert.equal(guard('fine'), 'fine');
  assert.throws(
    () => guard('user qa.user here'),
    (e) => e instanceof LeakError && e.kind === 'user name' && !e.message.includes('qa.user'),
  );
});

const mock = await startMock({ accounts: [{ user: 'account-1', pass: 'PASS-leak' }] });
after(() => mock.close());

test('CLI: a run whose output would contain the user name stops with exit 3 and writes nothing', async (t) => {
  // The user name equals the label "account-1", so the very first progress line would leak it.
  const r = await runOnMock(t, mock, [{ user: 'account-1', pass: 'PASS-leak' }]);
  assert.equal(r.code, 3);
  assert.equal(r.stdout, '');
  assert.match(
    r.stderr,
    /leak guard: the output would contain a user name; nothing was printed or written/,
  );
  assert.ok(!r.stderr.includes('PASS-leak'));
  assert.deepEqual(runFolders(r.out), []);
});

test('CLI: --check-file stops with exit 3 if its report would contain a value', async (t) => {
  const dir = tempDir(t);
  // a password equal to the label "panel-A" would appear in the report
  const file = writeAccountFile(
    dir,
    'SALON_QA_SERVER=http://provider.example\nSALON_QA_USERNAME=USER\nSALON_QA_PASSWORD=panel-A\n',
  );
  const r = await runProbe(['--check-file', '--account-file', file], { home: dir });
  assert.equal(r.code, 3);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /would contain a password/);
});
