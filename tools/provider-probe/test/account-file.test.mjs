import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAccountFile,
  checkFileReport,
  unquote,
  splitValue,
  parseBase,
} from '../lib/account-file.mjs';

const summary = (p) =>
  p.accounts.map((a) => ({
    n: a.n,
    layout: a.layout,
    complete: a.complete,
    user: a.secret.user,
    pass: a.secret.pass,
    base: a.secret.base,
    panel: a.panel,
  }));
const state = (p) => p.accounts.map((a) => [a.label, a.layout, a.complete, a.notRunBecause]);
const guarded = (p) => p.secrets.map((s) => s.value);

test('docs/07 §9.4 names: SALON_QA_USER_2 / SALON_QA_PASS_2 need their own SALON_QA_BASE_URL_2 line', () => {
  const head = [
    'SALON_QA_BASE_URL=http://provider.example:8080',
    'SALON_QA_USER=USER',
    'SALON_QA_PASS=PASS',
  ];
  // Without it, account 2 has no server: it never runs, even though the file holds a
  // single base URL (nothing is inherited).
  const p = parseAccountFile(
    [...head, 'SALON_QA_USER_2=USER2', 'SALON_QA_PASS_2=PASS2'].join('\n'),
  );
  assert.deepEqual(summary(p), [
    {
      n: 1,
      layout: 'block 1',
      complete: true,
      user: 'USER',
      pass: 'PASS',
      base: 'http://provider.example:8080',
      panel: 'panel-A',
    },
    {
      n: 2,
      layout: 'suffix _2',
      complete: false,
      user: 'USER2',
      pass: 'PASS2',
      base: null,
      panel: null,
    },
  ]);
  assert.deepEqual(p.accounts[1].notRunBecause, ['no server']);
  assert.deepEqual(p.panels, [{ panel: 'panel-A', accounts: [1] }]);
  const r = checkFileReport(p, 0o100600);
  assert.deepEqual(r.warnings, [
    'account-2 (suffix _2): no server line (SALON_QA_BASE_URL_2); not run (every account needs its own server line, also on the same panel as another account; a server line is never taken from another account)',
  ]);
  // With its own SALON_QA_BASE_URL_2 line it runs, on the same panel.
  const q = parseAccountFile(
    [
      ...head,
      'SALON_QA_BASE_URL_2=http://provider.example:8080',
      'SALON_QA_USER_2=USER2',
      'SALON_QA_PASS_2=PASS2',
    ].join('\n'),
  );
  assert.deepEqual(
    q.accounts.map((a) => [a.label, a.complete, a.secret.user, a.secret.base]),
    [
      ['account-1', true, 'USER', 'http://provider.example:8080'],
      ['account-2', true, 'USER2', 'http://provider.example:8080'],
    ],
  );
  assert.deepEqual(q.panels, [{ panel: 'panel-A', accounts: [1, 2] }]);
  assert.deepEqual(checkFileReport(q, 0o100600).warnings, []);
});

test('template names SALON_QA_SERVER / USERNAME / PASSWORD', () => {
  const p = parseAccountFile(
    'SALON_QA_SERVER=http://provider.example:8080\nSALON_QA_USERNAME=USER\nSALON_QA_PASSWORD=PASS\n',
  );
  assert.equal(p.accounts.length, 1);
  assert.equal(p.accounts[0].complete, true);
  assert.equal(p.accounts[0].secret.user, 'USER');
});

test('numeric suffixes _1.._9, five accounts on two panels, in file order', () => {
  const lines = [];
  for (let i = 1; i <= 5; i++) {
    lines.push(`SALON_QA_SERVER_${i}=http://${i <= 3 ? 'provider.example:8080' : 'other.example'}`);
    lines.push(`SALON_QA_USERNAME_${i}=U${i}`);
    lines.push(`SALON_QA_PASSWORD_${i}=P${i}`);
  }
  const p = parseAccountFile(lines.join('\n'));
  assert.equal(p.accounts.length, 5);
  assert.ok(p.accounts.every((a) => a.complete));
  assert.deepEqual(
    p.accounts.map((a) => a.secret.user),
    ['U1', 'U2', 'U3', 'U4', 'U5'],
  );
  assert.deepEqual(p.panels, [
    { panel: 'panel-A', accounts: [1, 2, 3] },
    { panel: 'panel-B', accounts: [4, 5] },
  ]);
});

test('a suffix without the underscore (SALON_QA_SERVER2) is the same key as SALON_QA_SERVER_2', () => {
  // The owner's layout: one unsuffixed block, then accounts 2..5 suffixed without "_".
  const lines = [
    '# header',
    'SALON_QA_SERVER=http://provider.example:8080',
    'SALON_QA_USERNAME=U1',
    'SALON_QA_PASSWORD=P1',
  ];
  for (let i = 2; i <= 5; i++) {
    lines.push('');
    lines.push(`SALON_QA_SERVER${i}=http://other${i}.example:8080`);
    lines.push(`SALON_QA_USERNAME${i}=U${i}`);
    lines.push(`SALON_QA_PASSWORD${i}=P${i}`);
  }
  const p = parseAccountFile(lines.join('\n'));
  assert.equal(p.accounts.length, 5);
  assert.ok(p.accounts.every((a) => a.complete));
  assert.deepEqual(
    p.accounts.map((a) => [a.secret.user, a.secret.pass, a.secret.base]),
    [1, 2, 3, 4, 5].map((i) => [
      `U${i}`,
      `P${i}`,
      i === 1 ? 'http://provider.example:8080' : `http://other${i}.example:8080`,
    ]),
  );
  assert.deepEqual(p.notUnderstood ?? [], []);
});

test('SALON_QA_SERVER_2 and SALON_QA_SERVER2 in one file are one field written twice: key repeated', () => {
  const p = parseAccountFile(
    [
      'SALON_QA_SERVER_2=http://a.example',
      'SALON_QA_SERVER2=http://b.example',
      'SALON_QA_USERNAME2=U',
      'SALON_QA_PASSWORD_2=P',
    ].join('\n'),
  );
  const [a] = p.accounts;
  assert.equal(a.complete, false);
  assert.equal(a.keyRepeated, true);
  assert.equal(a.secret.base, null);
});

test('unsuffixed accounts: a blank line or a comment between them; without one, a key repeats and nothing runs', () => {
  const accounts = [
    ['SALON_QA_SERVER=http://provider.example:8080', 'SALON_QA_USERNAME=A', 'SALON_QA_PASSWORD=a'],
    ['SALON_QA_SERVER=http://provider.example:8080', 'SALON_QA_USER=B', 'SALON_QA_PASS=b'], // USER = USERNAME
    ['SALON_QA_USERNAME=C', 'SALON_QA_PASSWORD=c'], // no server of its own: never runs
  ];
  const p = parseAccountFile(accounts.map((a) => a.join('\n')).join('\n\n# next\n'));
  assert.deepEqual(
    p.accounts.map((a) => [a.layout, a.secret.user, a.secret.pass, a.complete, a.notRunBecause]),
    [
      ['block 1', 'A', 'a', true, []],
      ['block 2', 'B', 'b', true, []],
      ['block 3', 'C', 'c', false, ['no server']],
    ],
  );
  // The same lines with no separator: one block where every key repeats. Not split by guess.
  const q = parseAccountFile(accounts.flat().join('\n'));
  assert.equal(q.accounts.length, 1);
  const [a] = q.accounts;
  assert.equal(a.keyRepeated, true);
  assert.equal(a.complete, false);
  assert.deepEqual(a.secret, { base: null, parsed: { ok: false }, user: null, pass: null });
  assert.deepEqual(
    a.repeatedKeys.map((r) => [r.field, r.keys, r.lines]),
    [
      ['server', ['SALON_QA_SERVER'], [1, 4]],
      ['user name', ['SALON_QA_USERNAME', 'SALON_QA_USER'], [2, 5, 7]],
      ['password', ['SALON_QA_PASSWORD', 'SALON_QA_PASS'], [3, 6, 8]],
    ],
  );
  const r = checkFileReport(q, 0o100600);
  assert.ok(
    r.warnings.some(
      (w) =>
        w.startsWith('account-1 (block 1): a key appears more than once') &&
        w.includes('SALON_QA_SERVER on lines 1 and 4') &&
        w.includes('put a blank line between accounts'),
    ),
    JSON.stringify(r.warnings),
  );
});

test('quotes, export prefix, comments, CRLF, inline comments and a BOM', () => {
  const text =
    '\uFEFF# QA accounts\r\nexport SALON_QA_SERVER="http://provider.example:8080"\r\n  SALON_QA_USERNAME = \'USER\'  # trial 1\r\nSALON_QA_PASSWORD="pa ss\\"word" # quoted\r\n\r\n';
  const p = parseAccountFile(text);
  assert.equal(p.accounts.length, 1);
  const a = p.accounts[0];
  assert.equal(a.secret.base, 'http://provider.example:8080');
  assert.equal(a.secret.user, 'USER');
  assert.equal(a.secret.pass, 'pa ss"word');
  assert.equal(p.notUnderstood.length, 0);
});

test('junk lines are reported by line number, unknown upper-case keys by name, never values', () => {
  const p = parseAccountFile(
    [
      'SALON_QA_SERVER=http://provider.example:8080', // 1
      'this line is junk', // 2
      'SALON_QA_HOST=provider.example', // 3: unknown upper-case key
      'someuser=somepassword', // 4: lower-case "key" is withheld (could be a user name)
      'SALON_QA_USERNAME="unclosed', // 5: malformed quote
      'SALON_QA_USERNAME=USER', // 6
      'SALON_QA_PASSWORD=PASS', // 7
      'http://provider.example:8080/get.php?username=U&password=P', // 8: not KEY=VALUE shaped
      'TRIALUSER7=trialpass7', // 9: an upper-case user name typed as NAME=PASS: withheld
      'export MYKEY=value', // 10: not SALON_ and not a field word: withheld
    ].join('\n'),
  );
  assert.deepEqual(p.notUnderstood, [
    { line: 2 },
    { line: 3, key: 'SALON_QA_HOST' },
    { line: 4 },
    { line: 5, key: 'SALON_QA_USERNAME' },
    { line: 8 },
    { line: 9 },
    { line: 10 },
  ]);
  // line 1 is a block of its own (line 2 ends it); lines 6-7 are another block
  assert.deepEqual(state(p), [
    ['account-1', 'block 1', false, ['no user name', 'no password']],
    ['account-2', 'block 2', false, ['no server']],
  ]);
  // unknown values of 4+ characters join the leak guard, quotes stripped too
  const values = guarded(p);
  for (const v of ['somepassword', 'provider.example', 'trialpass7', 'unclosed'])
    assert.ok(values.includes(v), v);
  // a URL on a junk line still feeds the guard: host and the credentials in its query
  assert.ok(p.secrets.some((s) => s.kind === 'user name' && s.value === 'U'));
  assert.ok(p.secrets.some((s) => s.kind === 'password' && s.value === 'P'));
});

test('a key repeated within a suffix: the account never runs and keeps no value', () => {
  const p = parseAccountFile(
    'SALON_QA_SERVER_1=http://provider.example\nSALON_QA_USERNAME_1=A\nSALON_QA_USERNAME_1=B\nSALON_QA_PASSWORD_1=x\n',
  );
  const [a] = p.accounts;
  assert.equal(a.complete, false);
  assert.equal(a.keyRepeated, true);
  assert.deepEqual(a.notRunBecause, ['key repeated']);
  assert.equal(a.secret.user, null);
  assert.deepEqual(p.repeatedKeys, [
    { account: 'account-1', field: 'user name', keys: ['SALON_QA_USERNAME_1'], lines: [2, 3] },
  ]);
  // both values still feed the leak guard
  const values = guarded(p);
  assert.ok(values.includes('A') && values.includes('B'));
});

test('empty values count as absent: an empty server line is "no server"', () => {
  const p = parseAccountFile(
    'SALON_QA_SERVER=http://provider.example\nSALON_QA_USERNAME=USER\nSALON_QA_PASSWORD=\n',
  );
  assert.equal(p.accounts[0].complete, false);
  assert.equal(p.accounts[0].hasPass, false);
  assert.deepEqual(p.accounts[0].notRunBecause, ['no password']);
  // An empty SALON_QA_SERVER_2= is "to fill in": account 2 never runs, although the file
  // holds one base URL.
  const q = parseAccountFile(
    [
      'SALON_QA_SERVER_1=http://provider.example:8080',
      'SALON_QA_USERNAME_1=fakeuser1',
      'SALON_QA_PASSWORD_1=fakepass1',
      'SALON_QA_SERVER_2=',
      'SALON_QA_USERNAME_2=fakeuser2',
      'SALON_QA_PASSWORD_2=fakepass2',
    ].join('\n'),
  );
  assert.deepEqual(state(q), [
    ['account-1', 'suffix _1', true, []],
    ['account-2', 'suffix _2', false, ['no server']],
  ]);
  assert.equal(q.accounts[1].lines.base, 4);
  assert.equal(q.accounts[1].hasBaseUrl, false);
  assert.equal(q.accounts[1].secret.parsed.ok, false);
  assert.ok(
    checkFileReport(q, 0o100600).warnings[0].startsWith(
      'account-2 (suffix _2): an empty server line (SALON_QA_SERVER_2, line 4); not run',
    ),
  );
  // an empty server line and a filled one in the same account: the key repeats
  const r = parseAccountFile(
    'SALON_QA_SERVER_1=\nSALON_QA_SERVER_1=http://provider.example\nSALON_QA_USERNAME_1=U\nSALON_QA_PASSWORD_1=P\n',
  );
  assert.deepEqual(r.accounts[0].notRunBecause, ['key repeated']);
});

test('a get.php style URL in the server key fills a missing user name and password', () => {
  const p = parseAccountFile(
    'SALON_QA_SERVER=http://provider.example:8080/get.php?username=USER&password=PASS&type=m3u_plus\n',
  );
  const a = p.accounts[0];
  assert.equal(a.complete, true);
  assert.equal(a.credentialsFromUrl, true);
  assert.equal(a.secret.base, 'http://provider.example:8080');
  assert.ok(p.secrets.some((s) => s.kind === 'password' && s.value === 'PASS'));
});

test('base URL parsing: http(s) with a real host; mistyped schemes do not parse', () => {
  assert.equal(parseBase('provider.example:8080').scheme, 'http');
  assert.equal(parseBase('provider.example:8080').schemeAssumed, true);
  assert.equal(parseBase('https://provider.example/').base, 'https://provider.example');
  assert.equal(parseBase('https://provider.example/').hostPort, 'provider.example:443');
  for (const ok of [
    'http://provider.example',
    'HTTP://Provider.Example:8080/',
    'http://127.0.0.1:8080',
    '127.0.0.1:8080',
    'http://[::1]:8080',
    'localhost:8080',
    'http://provider.example:8080/player_api.php',
    'provider.example:8080/get.php?username=U&password=P',
  ])
    assert.equal(parseBase(ok).ok, true, ok);
  for (const bad of [
    '',
    '   ',
    'http://',
    'ftp://provider.example',
    'http//provider.example:8080', // a colon missing
    'http:/provider.example:8080', // a slash missing
    'https//provider.example',
    'https:provider.example',
    'http:://provider.example',
    '//provider.example',
    'http://provider', // a single label is not a real host
    'provider',
    'http://http//provider.example',
    'http://provider.example:99999',
    'provider example',
  ])
    assert.equal(parseBase(bad).ok, false, bad);
  assert.equal(parseBase('').empty, true);
});

test('unquote and splitValue', () => {
  assert.equal(unquote(' "a b" '), 'a b');
  assert.equal(unquote("'x#y'"), 'x#y');
  assert.equal(unquote('x#y'), 'x#y'); // no space before #: part of the value
  assert.equal(unquote('x #y'), 'x');
  assert.equal(unquote('"open'), null);
  assert.equal(unquote('"a" trailing'), null);
  assert.deepEqual(splitValue('x # old pass=y'), { value: 'x', comment: '# old pass=y' });
  assert.deepEqual(splitValue('"a b" # c'), { value: 'a b', comment: '# c' });
  assert.deepEqual(splitValue('plain'), { value: 'plain', comment: '' });
});

test('checkFileReport holds structure only', () => {
  const p = parseAccountFile(
    'SALON_QA_SERVER=https://provider.example:8443\nSALON_QA_USERNAME=fakeuser1\nSALON_QA_PASSWORD=fakepass1\nSALON_QA_USERNAME_2=fakeuser2\n',
  );
  const r = checkFileReport(p, 0o100644);
  assert.equal(r.schema, 'salon-provider-probe-check-file/5');
  assert.equal(r.fileMode, '0644');
  assert.equal(r.fileModeOk, false);
  assert.ok(r.warnings.some((w) => w.includes('0644')));
  assert.equal(r.accountsRecognised, 2);
  assert.equal(r.completeAccounts, 1);
  assert.equal(r.accounts[0].scheme, 'https');
  assert.equal(r.accounts[1].hasPass, false);
  const text = JSON.stringify(r);
  for (const v of ['provider.example', '8443', 'fakeuser', 'fakepass', '://'])
    assert.ok(!text.includes(v), v);
  // the missing lines are named by their keys, never by a value
  assert.ok(
    r.warnings.some((w) =>
      w.startsWith(
        'account-2 (suffix _2): no server line (SALON_QA_SERVER_2), no password line (SALON_QA_PASSWORD_2); not run',
      ),
    ),
    JSON.stringify(r.warnings),
  );
  // no field the inheritance rules used to need
  for (const k of [
    'baseUrlInherited',
    'baseUrlAmbiguous',
    'layoutAmbiguous',
    'suffixLinesTogether',
    'suffixLayout',
    'distinctBaseUrls',
    'baseUrlsOnLinesNotUnderstood',
    'sharedBaseUrlLines',
  ])
    assert.ok(!text.includes(k), k);
});

// ------------------------------------------------------------------ never another account's server
// Placeholder hosts and fake values only. `who` shows which values each account would use.

const who = (p) =>
  p.accounts.map((a) => ({
    user: a.secret.user,
    pass: a.secret.pass,
    host: a.secret.parsed.ok ? a.secret.parsed.host : null,
    complete: a.complete,
    notRunBecause: a.notRunBecause,
  }));

test('a blank line or a comment ends a block: account 2 never takes another account server', () => {
  for (const sep of ['', '# account', '   ']) {
    const p = parseAccountFile(
      [
        'SALON_QA_SERVER=http://panel-a.example',
        'SALON_QA_USERNAME=u1',
        'SALON_QA_PASSWORD=p1',
        sep,
        'SALON_QA_USERNAME=u2', // no server of its own
        'SALON_QA_PASSWORD=p2',
        sep,
        'SALON_QA_SERVER=http://panel-b.example',
        'SALON_QA_USERNAME=u3',
        'SALON_QA_PASSWORD=p3',
      ].join('\n'),
    );
    const w = who(p);
    assert.equal(w.length, 3, JSON.stringify(sep));
    assert.deepEqual(w[0], {
      user: 'u1',
      pass: 'p1',
      host: 'panel-a.example',
      complete: true,
      notRunBecause: [],
    });
    assert.equal(w[1].host, null);
    assert.equal(w[1].complete, false);
    assert.deepEqual(w[1].notRunBecause, ['no server']);
    assert.deepEqual(w[2], {
      user: 'u3',
      pass: 'p3',
      host: 'panel-b.example',
      complete: true,
      notRunBecause: [],
    });
  }
});

test('an account without a server line never runs, with one base URL in the file or several', () => {
  const three = [
    'SALON_QA_SERVER_1=http://panel-a.example',
    'SALON_QA_USERNAME_1=u1',
    'SALON_QA_PASSWORD_1=p1',
    'SALON_QA_SERVER_2=http://panel-b.example',
    'SALON_QA_USERNAME_2=u2',
    'SALON_QA_PASSWORD_2=p2',
    'SALON_QA_USERNAME_3=u3',
    'SALON_QA_PASSWORD_3=p3',
  ];
  for (const lines of [three, three.slice(0, 3).concat(three.slice(6))]) {
    const p = parseAccountFile(lines.join('\n'));
    const last = p.accounts[p.accounts.length - 1];
    assert.equal(last.complete, false);
    assert.deepEqual(last.notRunBecause, ['no server']);
    assert.equal(last.secret.parsed.ok, false); // no host at all: nothing can be sent
    assert.equal(last.panel, null);
    assert.ok(p.accounts.slice(0, -1).every((a) => a.complete));
  }
});

test('unsuffixed accounts with no blank line between them never run, whatever the order', () => {
  // Read naively, each of these pairs a value with the wrong account: a missing user line
  // (u2 with p1), a server written after one account and before the next, a missing server.
  const layouts = {
    'missing user line': [
      'SALON_QA_SERVER=http://panel-a.example',
      'SALON_QA_PASSWORD=p1',
      'SALON_QA_USERNAME=u2',
      'SALON_QA_PASSWORD=p2',
      'SALON_QA_USERNAME=u3',
      'SALON_QA_PASSWORD=p3',
    ],
    'different order': [
      'SALON_QA_SERVER=http://panel-a.example',
      'SALON_QA_USERNAME=u1',
      'SALON_QA_PASSWORD=p1',
      'SALON_QA_USERNAME=u2',
      'SALON_QA_PASSWORD=p2',
      'SALON_QA_SERVER=http://panel-b.example',
      'SALON_QA_USERNAME=u3',
      'SALON_QA_PASSWORD=p3',
    ],
    'server last': [
      'SALON_QA_USERNAME=u1',
      'SALON_QA_PASSWORD=p1',
      'SALON_QA_SERVER=http://panel-a.example',
      'SALON_QA_USERNAME=u2',
      'SALON_QA_PASSWORD=p2',
      'SALON_QA_SERVER=http://panel-b.example',
    ],
    'one base URL, the second account without a server': [
      'SALON_QA_SERVER=http://panel-a.example',
      'SALON_QA_USERNAME=u1',
      'SALON_QA_PASSWORD=p1',
      'SALON_QA_USERNAME=u2',
      'SALON_QA_PASSWORD=p2',
    ],
  };
  for (const [label, lines] of Object.entries(layouts)) {
    const p = parseAccountFile(lines.join('\n'));
    assert.equal(p.accounts.length, 1, label);
    assert.equal(p.accounts[0].keyRepeated, true, label);
    assert.equal(p.accounts[0].complete, false, label);
    assert.equal(p.accounts[0].secret.user, null, label);
  }
  // With blank lines the accounts are explicit, and each is judged on its own lines only:
  // account-1 has no user name, accounts 2 and 3 no server. Nothing runs.
  const t = layouts['missing user line'];
  const q = parseAccountFile([t[0], t[1], '', t[2], t[3], '', t[4], t[5]].join('\n'));
  assert.deepEqual(
    who(q).map((a) => [a.host, a.complete, a.notRunBecause]),
    [
      ['panel-a.example', false, ['no user name']],
      [null, false, ['no server']],
      [null, false, ['no server']],
    ],
  );
});

test('unseparated accounts after a comment, nothing, or a mistyped server line: nothing runs, no value in the report', () => {
  const rest = [
    'SALON_QA_USERNAME=fakeuser1',
    'SALON_QA_PASSWORD=fakepass1',
    'SALON_QA_SERVER=http://fake-y.example:8080',
    'SALON_QA_USERNAME=fakeuser2',
    'SALON_QA_PASSWORD=fakepass2',
    'SALON_QA_SERVER=http://fake-z.example:8080',
    'SALON_QA_USERNAME=fakeuser3',
    'SALON_QA_PASSWORD=fakepass3',
  ];
  for (const first of [
    ['# fake accounts'],
    [],
    ['SERVER=http://fake-x.example:8080'],
    ['SERVER=fake-x.example:8080'],
  ]) {
    const p = parseAccountFile([...first, ...rest].join('\n'));
    const label = JSON.stringify(first);
    assert.equal(p.accounts.length, 1, label);
    assert.ok(
      p.accounts.every((a) => a.keyRepeated && !a.complete),
      label,
    );
    const r = checkFileReport(p, 0o100600);
    assert.equal(r.completeAccounts, 0, label);
    assert.ok(
      r.warnings.some(
        (w) =>
          w.startsWith('account-1 (block 1): a key appears more than once') &&
          w.includes('put a blank line between accounts'),
      ),
      `${label}: ${JSON.stringify(r.warnings)}`,
    );
    const text = JSON.stringify(r);
    for (const v of ['fake-x', 'fake-y', 'fake-z', 'fakeuser', 'fakepass', '8080', '://'])
      assert.ok(!text.includes(v), `${label}: ${v}`);
  }
});

test('round-4 repro: a mistyped server key on the same host and another port leaves account 2 with no server', () => {
  // SALON_QA_SERVER_22 (a doubled digit) and SALON_QA_SEVRER_2 are lines not understood.
  // Before, account 2 inherited account 1's base URL (same host, other port) and its
  // credentials went to that panel. Now it has no server and never runs.
  for (const typo of [
    'SALON_QA_SERVER_22=http://provider.example:2095',
    'SALON_QA_SEVRER_2=http://provider.example:2095',
    'SALON_QA_SEVRER_2=provider.example:2095',
    'SALON_QA_SERVER_22=https://provider.example',
    'server2=http://provider.example:2095',
    'SALON_QA_SEVRER_2=http://provider.example:8080/other',
    'SALON_QA_SEVRER_2=http://provider.example:8080', // even the very same base URL
  ]) {
    const p = parseAccountFile(
      [
        'SALON_QA_SERVER_1=http://provider.example:8080',
        'SALON_QA_USERNAME_1=fakeuser1',
        'SALON_QA_PASSWORD_1=fakepass1',
        typo,
        'SALON_QA_USERNAME_2=fakeuser2',
        'SALON_QA_PASSWORD_2=fakepass2',
      ].join('\n'),
    );
    assert.deepEqual(
      state(p),
      [
        ['account-1', 'suffix _1', true, []],
        ['account-2', 'suffix _2', false, ['no server']],
      ],
      typo,
    );
    assert.equal(p.accounts[1].secret.parsed.ok, false, typo);
    assert.deepEqual(p.panels, [{ panel: 'panel-A', accounts: [1] }], typo);
    assert.equal(p.notUnderstood.length, 1, typo);
    assert.equal(p.notUnderstood[0].line, 4, typo);
    // the host and host:port on that line join the guard
    const values = guarded(p);
    assert.ok(values.includes('provider.example'), typo);
    const r = checkFileReport(p, 0o100600);
    assert.equal(r.completeAccounts, 1, typo);
    assert.deepEqual(
      r.warnings,
      [
        'account-2 (suffix _2): no server line (SALON_QA_SERVER_2); not run (every account needs its own server line, also on the same panel as another account; a server line is never taken from another account)',
      ],
      typo,
    );
    const text = JSON.stringify(r);
    for (const v of ['provider.example', '2095', '8080', 'fakeuser', 'fakepass', '://'])
      assert.ok(!text.includes(v), `${typo}: ${v}`);
  }
  assert.ok(
    guarded(
      parseAccountFile('SALON_QA_SEVRER_2=http://provider.example:2095\nSALON_QA_USERNAME_2=u\n'),
    ).includes('provider.example:2095'),
  );
});

test('a value on a line not understood is never used by an account, and joins the guard', () => {
  for (const junk of [
    'SERVER=http://panel-b.example',
    'url=panel-b.example:8080',
    'see http://panel-b.example/get.php',
    'SALON_QA_SERVER="http://panel-b.example', // broken quote
    'SALON_QA_SEVRER=panel-b.example:8080', // a mistyped server key
    'notes=panel-b.example', // any key, a host-shaped value
    'see http://panel-a.example/get.php', // the same host as the recognised one
  ]) {
    const p = parseAccountFile(
      [
        junk,
        'SALON_QA_USERNAME=u1',
        'SALON_QA_PASSWORD=p1',
        '',
        'SALON_QA_SERVER=http://panel-a.example',
        'SALON_QA_USERNAME=u2',
        'SALON_QA_PASSWORD=p2',
      ].join('\n'),
    );
    const w = who(p);
    assert.equal(w[0].complete, false, junk);
    assert.deepEqual(w[0].notRunBecause, ['no server'], junk);
    assert.equal(w[0].host, null, junk);
    assert.equal(w[1].complete, true, junk);
    const host = junk.includes('panel-a') ? 'panel-a.example' : 'panel-b.example';
    assert.ok(guarded(p).includes(host), junk);
  }
});

test('a mistyped scheme on a server line does not parse: the account never runs', () => {
  for (const bad of [
    'http//other.example:8080',
    'http:/other.example:8080',
    'https//other.example',
    'http://other', // a single label
  ]) {
    const p = parseAccountFile(
      [
        'SALON_QA_SERVER_1=http://provider.example:8080',
        'SALON_QA_USERNAME_1=fakeuser1',
        'SALON_QA_PASSWORD_1=fakepass1',
        `SALON_QA_SERVER_2=${bad}`,
        'SALON_QA_USERNAME_2=fakeuser2',
        'SALON_QA_PASSWORD_2=fakepass2',
      ].join('\n'),
    );
    assert.deepEqual(
      state(p)[1],
      ['account-2', 'suffix _2', false, ['base URL does not parse']],
      bad,
    );
    assert.equal(p.accounts[1].secret.parsed.ok, false, bad);
    assert.equal(p.accounts[1].panel, null, bad);
    const r = checkFileReport(p, 0o100600);
    assert.deepEqual(
      r.warnings,
      [
        'account-2 (suffix _2): the server value on line 4 is not an http or https address with a real host name (check the scheme, the two slashes after it, and the host); not run',
      ],
      bad,
    );
    const text = JSON.stringify(r);
    for (const v of ['other', 'provider.example', 'fakeuser', 'fakepass', '://'])
      assert.ok(!text.includes(v), `${bad}: ${v}`);
    // the raw value and the host behind a mistyped scheme are guarded
    assert.ok(guarded(p).includes(bad), bad);
    if (bad.includes('other.example')) assert.ok(guarded(p).includes('other.example'), bad);
  }
});

test('a server line in a block of its own is an account with no user name or password; no other account takes it', () => {
  const lines = ['SALON_QA_SERVER=http://provider.example:8080'];
  for (const i of [1, 2, 3])
    lines.push(`SALON_QA_USERNAME_${i}=U${i}`, `SALON_QA_PASSWORD_${i}=P${i}`);
  const p = parseAccountFile(lines.join('\n'));
  assert.deepEqual(state(p), [
    ['account-1', 'block 1', false, ['no user name', 'no password']],
    ['account-2', 'suffix _1', false, ['no server']],
    ['account-3', 'suffix _2', false, ['no server']],
    ['account-4', 'suffix _3', false, ['no server']],
  ]);
  assert.ok(p.accounts.slice(1).every((a) => !a.secret.parsed.ok));
  const r = checkFileReport(p, 0o100600);
  assert.equal(r.completeAccounts, 0);
  assert.ok(r.warnings.includes('no complete account (base URL, user name and password)'));
});

test('user:password@ in a base URL joins the leak guard as a user name and a password', () => {
  const p = parseAccountFile(
    'SALON_QA_SERVER=http://info%2Duser:info%40pass@provider.example:8080\nSALON_QA_USERNAME=USER\nSALON_QA_PASSWORD=PASS\n',
  );
  assert.equal(p.accounts[0].complete, true);
  assert.equal(p.accounts[0].secret.base, 'http://provider.example:8080');
  assert.ok(p.secrets.some((s) => s.kind === 'user name' && s.value === 'info-user'));
  assert.ok(p.secrets.some((s) => s.kind === 'password' && s.value === 'info@pass'));
  // and on a line it did not understand
  const q = parseAccountFile('see http://junk-user:junk-pass@provider.example/x\n');
  assert.ok(q.secrets.some((s) => s.kind === 'user name' && s.value === 'junk-user'));
  assert.ok(q.secrets.some((s) => s.kind === 'password' && s.value === 'junk-pass'));
});

test('KEY=value text in comments joins the guard and never makes an account', () => {
  const p = parseAccountFile(
    [
      '# SALON_QA_SERVER_2=http://commented.example:2095', // 1: a line commented out
      '#SALON_QA_USERNAME_2="commented user"', // 2
      '#   export SALON_QA_PASSWORD_2=commentedpass', // 3
      '# old ones: user=olduser9 pass=oldpass9 host=old-host.example:8000', // 4: a note
      'SALON_QA_SERVER_1=http://provider.example:8080', // 5
      'SALON_QA_USERNAME_1=fakeuser1 # was user=formeruser1', // 6: a trailing comment
      "SALON_QA_PASSWORD_1='fakepass1' # was pass=formerpass1", // 7
      'notes: spare pass=junkpass1 and http://junk.example/x', // 8: not understood
    ].join('\n'),
  );
  assert.deepEqual(state(p), [['account-1', 'suffix _1', true, []]]);
  assert.deepEqual(p.notUnderstood, [{ line: 8 }]);
  const values = guarded(p);
  for (const v of [
    'http://commented.example:2095',
    'commented.example',
    'commented.example:2095',
    'commented user',
    'commentedpass',
    'olduser9',
    'oldpass9',
    'old-host.example',
    'old-host.example:8000',
    'formeruser1',
    'formerpass1',
    'junkpass1',
    'junk.example',
  ])
    assert.ok(values.includes(v), v);
  const text = JSON.stringify(checkFileReport(p, 0o100600));
  for (const v of ['commented', 'old', 'former', 'junk', 'fake', 'provider.example', '://'])
    assert.ok(!text.includes(v), v);
});

test('--check-file names the key of a lower-case line when it is a known field word', () => {
  const p = parseAccountFile(
    [
      'url=http://provider.example', // 1
      'Username=someone', // 2
      'password=secret-ish', // 3
      'pass_2=secret-two', // 4
      'someuser=somepassword', // 5: not a field word, withheld
    ].join('\n'),
  );
  assert.deepEqual(p.notUnderstood, [
    { line: 1, key: 'url' },
    { line: 2, key: 'Username' },
    { line: 3, key: 'password' },
    { line: 4, key: 'pass_2' },
    { line: 5 },
  ]);
});

test('a file mixing an unsuffixed block with _1.._n: a note names the account numbers', () => {
  const p = parseAccountFile(
    [
      'SALON_QA_SERVER=http://provider.example',
      'SALON_QA_USERNAME=U0',
      'SALON_QA_PASSWORD=P0',
      '',
      'SALON_QA_SERVER_1=http://provider.example',
      'SALON_QA_USERNAME_1=U1',
      'SALON_QA_PASSWORD_1=P1',
      'SALON_QA_SERVER_2=http://provider.example',
      'SALON_QA_USERNAME_2=U2',
      'SALON_QA_PASSWORD_2=P2',
    ].join('\n'),
  );
  assert.deepEqual(
    p.accounts.map((a) => [a.label, a.layout, a.secret.user, a.complete]),
    [
      ['account-1', 'block 1', 'U0', true],
      ['account-2', 'suffix _1', 'U1', true],
      ['account-3', 'suffix _2', 'U2', true],
    ],
  );
  const r = checkFileReport(p, 0o100600);
  // a note, not a warning: the file is valid, only the numbers differ
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.notes, [
    'account numbers are not the suffixes (account-2 is suffix _1, account-3 is suffix _2); use the account-N numbers with --account',
  ]);
});

// ------------------------------------------------------------------ suffix typos (rounds 3 and 4)
// Placeholder hosts and fake values only. Every case: the accounts a typo could mispair
// never run, and the report names accounts, lines and keys, never a value.

const FAKE_TYPO_VALUES = ['panel-b', 'panel-c', 'fu2', 'fp2', 'fu3', 'fp3', '://'];
const report = (lines) => {
  const p = parseAccountFile(lines.join('\n'));
  const r = checkFileReport(p, 0o100600);
  const text = JSON.stringify(r);
  for (const v of FAKE_TYPO_VALUES) assert.ok(!text.includes(v), v);
  return { p, r };
};

test('(a) PASSWORD_3 typed for PASSWORD_2: _3 has a repeated key, _2 no password; neither runs', () => {
  const { p, r } = report([
    'SALON_QA_SERVER_2=http://panel-b.example', // 1
    'SALON_QA_USERNAME_2=fu2', // 2
    'SALON_QA_PASSWORD_3=fp2', // 3: a typo for _2
    'SALON_QA_SERVER_3=http://panel-c.example', // 4
    'SALON_QA_USERNAME_3=fu3', // 5
    'SALON_QA_PASSWORD_3=fp3', // 6
  ]);
  assert.deepEqual(state(p), [
    ['account-1', 'suffix _2', false, ['no password']],
    ['account-2', 'suffix _3', false, ['key repeated']],
  ]);
  assert.ok(p.accounts.every((a) => !a.complete));
  assert.equal(p.accounts[1].secret.user, null);
  assert.equal(r.completeAccounts, 0);
  assert.ok(
    r.warnings.includes(
      'account-2 (suffix _3): a key appears more than once in one account: SALON_QA_PASSWORD_3 on lines 3 and 6 (account-1 (suffix _2) has no SALON_QA_PASSWORD_2 line); a line may belong to another account, so account-2 is not run (fix the suffix of the line that belongs to another account)',
    ),
    JSON.stringify(r.warnings),
  );
  assert.ok(
    r.warnings.includes('account-1 (suffix _2): no password line (SALON_QA_PASSWORD_2); not run'),
  );
  // every value, the repeated one included, still feeds the leak guard
  for (const v of ['fp2', 'fp3', 'panel-b.example', 'panel-c.example'])
    assert.ok(guarded(p).includes(v), v);
});

test('(b) a mistyped first SERVER_3, then the real SERVER_3: nothing runs', () => {
  const lines = (hostB, hostC) => [
    `SALON_QA_SERVER_3=http://${hostB}`, // 1: a typo for _2
    'SALON_QA_USERNAME_2=fu2', // 2
    'SALON_QA_PASSWORD_2=fp2', // 3
    `SALON_QA_SERVER_3=http://${hostC}`, // 4
    'SALON_QA_USERNAME_3=fu3', // 5
    'SALON_QA_PASSWORD_3=fp3', // 6
  ];
  const { p, r } = report(lines('panel-b.example', 'panel-c.example'));
  assert.deepEqual(state(p), [
    ['account-1', 'suffix _2', false, ['no server']],
    ['account-2', 'suffix _3', false, ['key repeated']],
  ]);
  assert.equal(r.completeAccounts, 0);
  // the warning points at the mistyped line: account-1 lacks the server the repeat holds
  assert.ok(
    r.warnings.some((w) =>
      w.includes(
        'SALON_QA_SERVER_3 on lines 1 and 4 (account-1 (suffix _2) has no SALON_QA_SERVER_2 line)',
      ),
    ),
    JSON.stringify(r.warnings),
  );
  // both hosts are guarded, as hosts and as host:port
  for (const v of [
    'panel-b.example',
    'panel-b.example:80',
    'panel-c.example',
    'panel-c.example:80',
  ])
    assert.ok(guarded(p).includes(v), v);
  // the same typo with both lines on one host: still nothing runs
  const same = parseAccountFile(lines('panel-b.example', 'panel-b.example').join('\n'));
  assert.ok(same.accounts.every((a) => !a.complete));
  assert.deepEqual(same.accounts[0].notRunBecause, ['no server']);
});

test('(c) USERNAME_3 typed for USERNAME_2: nothing runs', () => {
  const { p, r } = report([
    'SALON_QA_SERVER_2=http://panel-b.example', // 1
    'SALON_QA_USERNAME_3=fu2', // 2: a typo for _2
    'SALON_QA_PASSWORD_2=fp2', // 3
    'SALON_QA_SERVER_3=http://panel-c.example', // 4
    'SALON_QA_USERNAME_3=fu3', // 5
    'SALON_QA_PASSWORD_3=fp3', // 6
  ]);
  assert.deepEqual(state(p), [
    ['account-1', 'suffix _2', false, ['no user name']],
    ['account-2', 'suffix _3', false, ['key repeated']],
  ]);
  assert.equal(r.completeAccounts, 0);
  assert.ok(
    r.warnings.some(
      (w) =>
        w.includes('SALON_QA_USERNAME_3 on lines 2 and 5') &&
        w.includes('account-1 (suffix _2) has no SALON_QA_USERNAME_2 line'),
    ),
  );
});

test('any one line with a mistyped suffix stops the account it left; --check-file warns', () => {
  // Every field of a two-account file, moved to the other suffix, to a third suffix, or
  // to no suffix: the account that lost the line never runs, and nothing runs with a
  // value from another account.
  const base = (i) => [
    [`SALON_QA_SERVER_${i}`, `http://panel-${i === 2 ? 'b' : 'c'}.example`],
    [`SALON_QA_USERNAME_${i}`, `fu${i}`],
    [`SALON_QA_PASSWORD_${i}`, `fp${i}`],
  ];
  const all = [...base(2), ...base(3)];
  for (let k = 0; k < all.length; k++) {
    for (const to of ['_2', '_3', '_7', '']) {
      const lines = all.map(([key, v], j) =>
        j === k ? `${key.replace(/_\d$/, to)}=${v}` : `${key}=${v}`,
      );
      if (lines[k] === `${all[k][0]}=${all[k][1]}`) continue; // not a change
      const p = parseAccountFile(lines.join('\n'));
      const label = `${lines[k]}`;
      const from = all[k][0].slice(-2);
      const lost = p.accounts.find((a) => a.layout === `suffix ${from}`);
      assert.equal(lost.complete, false, label);
      // every account that runs uses only values written under its own suffix
      for (const a of p.accounts.filter((x) => x.complete)) {
        const s = a.suffix;
        assert.equal(a.secret.user, `fu${s}`, label);
        assert.equal(a.secret.pass, `fp${s}`, label);
        assert.equal(a.secret.parsed.host, `panel-${s === 2 ? 'b' : 'c'}.example`, label);
      }
      assert.notDeepEqual(checkFileReport(p, 0o100600).warnings, [], label);
    }
  }
});

test('known limit: two mistakes that complete each other are not caught; the first still warns', () => {
  // PASSWORD_2 typed as PASSWORD_3, and _3 written without a password line of its own:
  // _3 reads (panel-c, fu3, fp2). The parser can't tell this from a valid _3 whose
  // password line comes first. _2 lost its password, so --check-file warns about it, and
  // README step 1 runs nothing while a warning stands.
  const { p, r } = report([
    'SALON_QA_SERVER_2=http://panel-b.example',
    'SALON_QA_USERNAME_2=fu2',
    'SALON_QA_PASSWORD_3=fp2',
    'SALON_QA_SERVER_3=http://panel-c.example',
    'SALON_QA_USERNAME_3=fu3',
  ]);
  assert.deepEqual(state(p), [
    ['account-1', 'suffix _2', false, ['no password']],
    ['account-2', 'suffix _3', true, []],
  ]);
  assert.deepEqual(r.warnings, [
    'account-1 (suffix _2): no password line (SALON_QA_PASSWORD_2); not run',
  ]);
});

test('suffixed accounts each with their own server line run in any order, grouped by field included', () => {
  const lines = (order) =>
    order.map(
      ([f, i]) =>
        `SALON_QA_${f}_${i}=${f === 'SERVER' ? `http://panel-${i % 2}.example` : `fake${f}${i}`}`,
    );
  const byAccount = [1, 2, 3].flatMap((i) => [
    ['SERVER', i],
    ['USERNAME', i],
    ['PASSWORD', i],
  ]);
  const byField = ['SERVER', 'USERNAME', 'PASSWORD'].flatMap((f) => [1, 2, 3].map((i) => [f, i]));
  for (const order of [byAccount, byField, [...byField].reverse()]) {
    const p = parseAccountFile(lines(order).join('\n'));
    assert.ok(p.accounts.every((a) => a.complete));
    assert.deepEqual(
      p.accounts.map((a) => [a.secret.user, a.secret.pass, a.secret.parsed.host]),
      [1, 2, 3].map((i) => [`fakeUSERNAME${i}`, `fakePASSWORD${i}`, `panel-${i % 2}.example`]),
    );
    const r = checkFileReport(p, 0o100600);
    assert.deepEqual([r.warnings, r.notes], [[], []]);
  }
  // one password line missing: only that account stops
  const slip = parseAccountFile(
    lines(byField.filter(([f, i]) => !(f === 'PASSWORD' && i === 2))).join('\n'),
  );
  assert.deepEqual(
    slip.accounts.map((a) => [a.complete, a.notRunBecause]),
    [
      [true, []],
      [false, ['no password']],
      [true, []],
    ],
  );
});

// ------------------------------------------------------------------ credentials in a URL, duplicates

test('a get.php URL with a user line fills the password only when the users match', () => {
  const url =
    'SALON_QA_SERVER=http://provider.example:8080/get.php?username=urluser&password=urlpass';
  const run = (...rest) => parseAccountFile([url, ...rest].join('\n')).accounts[0];
  // both lines missing: filled from the URL
  let a = run();
  assert.deepEqual(
    [a.complete, a.credentialsFromUrl, a.secret.user, a.secret.pass],
    [true, true, 'urluser', 'urlpass'],
  );
  // the URL's user on the user line: the password comes from the URL
  a = run('SALON_QA_USERNAME=urluser');
  assert.deepEqual([a.complete, a.credentialsFromUrl, a.secret.pass], [true, true, 'urlpass']);
  // both lines, equal to the URL's: fine
  a = run('SALON_QA_USERNAME=urluser', 'SALON_QA_PASSWORD=urlpass');
  assert.deepEqual([a.complete, a.credentialsFromUrl], [true, false]);
  // anything else: never the URL's password with another user name
  for (const rest of [
    ['SALON_QA_USERNAME=lineuser'],
    ['SALON_QA_PASSWORD=linepass'], // a password line without a user line
    ['SALON_QA_USERNAME=urluser', 'SALON_QA_PASSWORD=linepass'], // the passwords differ
  ]) {
    a = run(...rest);
    const label = rest.join();
    assert.equal(a.complete, false, label);
    assert.equal(a.credentialsConflict, true, label);
    assert.deepEqual(a.notRunBecause, ['credentials conflict'], label);
    assert.equal(a.secret.user, null, label);
  }
  const r = checkFileReport(
    parseAccountFile([url, 'SALON_QA_USERNAME=lineuser'].join('\n')),
    0o100600,
  );
  assert.ok(r.warnings.some((w) => w.startsWith('account-1 (block 1): its server URL (line 1)')));
  const text = JSON.stringify(r);
  for (const v of ['urluser', 'urlpass', 'lineuser', 'provider.example'])
    assert.ok(!text.includes(v), v);
});

test('an account with the same panel, user name and password as an earlier one never runs', () => {
  const p = parseAccountFile(
    [
      'SALON_QA_SERVER_1=http://provider.example:8080',
      'SALON_QA_USERNAME_1=fakeuser1',
      'SALON_QA_PASSWORD_1=fakepass1',
      'SALON_QA_SERVER_2=http://PROVIDER.example:8080/', // the same panel, written differently
      'SALON_QA_USERNAME_2=fakeuser1',
      'SALON_QA_PASSWORD_2=fakepass1',
      'SALON_QA_SERVER_3=http://provider.example:8080',
      'SALON_QA_USERNAME_3=fakeuser1',
      'SALON_QA_PASSWORD_3=otherpass', // another password: not a copy
    ].join('\n'),
  );
  assert.deepEqual(
    p.accounts.map((a) => [a.label, a.complete, a.duplicateOf]),
    [
      ['account-1', true, null],
      ['account-2', false, 'account-1'],
      ['account-3', true, null],
    ],
  );
  assert.deepEqual(p.accounts[1].notRunBecause, ['duplicate of account-1']);
  const r = checkFileReport(p, 0o100600);
  assert.ok(
    r.warnings.includes(
      'account-2 (suffix _2) has the same panel, user name and password as account-1; not run twice (remove one of them)',
    ),
  );
  assert.equal(r.completeAccounts, 2);
});

test('checkFileReport gives each account the line numbers of its own fields only', () => {
  const p = parseAccountFile(
    [
      '# QA', // 1
      'SALON_QA_BASE_URL=http://provider.example:8080', // 2
      'SALON_QA_USER=USER', // 3
      'SALON_QA_PASS=PASS', // 4
      '', // 5
      'SALON_QA_PASS_2=P2', // 6
      'SALON_QA_USER_2=U2', // 7
    ].join('\n'),
  );
  const r = checkFileReport(p, 0o100600);
  assert.deepEqual(
    r.accounts.map((a) => a.lines),
    [
      { base: 2, user: 3, pass: 4 },
      { base: null, user: 7, pass: 6 },
    ],
  );
  assert.deepEqual(
    r.accounts.map((a) => [a.hasBaseUrl, a.complete]),
    [
      [true, true],
      [false, false],
    ],
  );
});
