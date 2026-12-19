// Parses the QA account file (docs/07 §9.4) as plain text. The file is never sourced,
// executed or printed; values stay in memory and feed the leak guard.
//
// The rule: an account only ever uses the lines it declares itself. Nothing is inherited,
// shared or guessed, so a mistyped key or suffix can stop an account but never hand it
// another account's server, user name or password. --check-file names the account number,
// line numbers and key names (never a value) so the owner can fix the file. Accepted key
// names (case-insensitive), each with an optional suffix _1.._9 or 1..9:
//   base URL  SALON_QA_BASE_URL | SALON_QA_SERVER
//   user      SALON_QA_USER     | SALON_QA_USERNAME
//   password  SALON_QA_PASS     | SALON_QA_PASSWORD
//
// 1. Accounts. Suffixed keys: one account per suffix. Unsuffixed keys: one account per
//    block, a block being consecutive unsuffixed key lines (a blank line, a comment, a
//    suffixed key or a line not understood ends it).
// 2. An account runs only with its own server line, user name line and password line (the
//    same suffix, or in its own block), each exactly once and not empty, and a server value
//    that parses as http(s)://host[:port] with a real host. An account without a server
//    line of its own is "no server", even when the file holds a single base URL (docs/07
//    §9.4's SALON_QA_USER_2 needs its own SALON_QA_BASE_URL_2 line).
// 3. A field twice in one account is "key repeated": it never runs (a mistyped suffix, or
//    two unsuffixed accounts with no blank line between them).
// 4. Credentials in a get.php URL fill an account only when it has neither a user name nor
//    a password line, or when its user name line equals the URL's (and its password line,
//    if any, the URL's). Otherwise it is "credentials conflict": it never runs.
// 5. An account with the same panel, user name and password as an earlier one is a
//    duplicate: it never runs (a refused login would be sent twice).
// 6. Every value in the file joins the leak guard: recognised lines, lines not understood,
//    and KEY=value text in comments (whole comment lines and trailing comments).

// The account suffix is 1..9, with or without an underscore: SALON_QA_SERVER_2 and
// SALON_QA_SERVER2 both mean account 2 (the owner's file uses the second form).
const KEY_RE = /^SALON_QA_(BASE_URL|SERVER|USERNAME|USER|PASSWORD|PASS)(?:_?([1-9]))?$/i;
const FIELD = {
  BASE_URL: 'base',
  SERVER: 'base',
  USER: 'user',
  USERNAME: 'user',
  PASS: 'pass',
  PASSWORD: 'pass',
};
const FIELDS = ['base', 'user', 'pass'];
const FIELD_NAME = { base: 'server', user: 'user name', pass: 'password' };
// The key names --check-file suggests for a missing line: the docs/07 §9.4 names when the
// account already uses them, else the template names.
const KEY_NAME = {
  short: { base: 'SALON_QA_BASE_URL', user: 'SALON_QA_USER', pass: 'SALON_QA_PASS' },
  long: { base: 'SALON_QA_SERVER', user: 'SALON_QA_USERNAME', pass: 'SALON_QA_PASSWORD' },
};
const SHORT_WORDS = new Set(['BASE_URL', 'USER', 'PASS']);
const LINE_RE = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;
// The key of a line not understood is printed only when it starts with SALON_, or when it
// is a known field word in any case (`username=`, `Url=`). Any other key could be a user
// name typed as `NAME=PASS`: the guard holds values, not keys, so it is never printed.
const PRINTABLE_KEY_RE = /^SALON_[A-Z0-9_]{1,58}$/i;
const KNOWN_FIELD_KEY_RE =
  /^(?:salon_qa_)?(?:url|base_?url|server|host|hostname|port|dns|portal|panel|user|user_?name|login|pass|password|passwd|pwd|account|name|email|m3u|m3u_?url|xtream)(?:_?[1-9])?$/i;
// On a line not understood or in a comment, the host forms of a value join the guard when
// its key names a server, when the value looks like a host (a dotted name or address, or a
// name with a port), or when it starts like a mistyped URL (`http//…`, `http:/…`).
const SERVER_WORD_KEY_RE =
  /^(?:salon_(?:qa_)?)?(?:url|base_?url|server|host|hostname|dns|domain|portal|panel|m3u|m3u_?url|xtream)(?:_?[1-9])?$/i;
const HOST_SHAPED_RE =
  /^(?:[a-z0-9-]+\.)+[a-z0-9-]+(?::\d{1,5})?(?:\/\S*)?$|^[a-z0-9.-]+:\d{1,5}(?:\/\S*)?$|^\[[0-9a-f:.]+\](?::\d{1,5})?(?:\/\S*)?$/i;
const MISTYPED_URL_RE = /^[a-z][a-z0-9+.-]*:?\/+/i;
const URL_IN_TEXT_RE = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;
// KEY=value text inside a comment (`# SALON_QA_SERVER_2=…`, `# old pass=…`).
const KV_IN_TEXT_RE = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*("[^"]*"|'[^']*'|[^\s"']+)/g;
// Values the parser does not use join the leak guard only from this length on, so that
// small numbers (a port, a flag) cannot collide with line numbers or counts.
const MIN_UNKNOWN_SECRET = 4;

// A base URL: http(s)://host[:port][/path]. Without a scheme the value must be
// host[:port][/path] ("http//x" and "http:/x" are mistyped schemes, not hosts). A real host
// is a dotted name, an IPv4 or bracketed IPv6 address, or localhost.
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
const NO_SCHEME_RE = /^(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?(?:[/?#]\S*)?$/i;
const REAL_HOST_RE =
  /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|\[[0-9a-f:.]+\])$/;

/**
 * Splits a raw value into the value (quotes removed) and a trailing comment. The value is
 * null when the quotes are malformed.
 */
export function splitValue(raw) {
  const v = raw.trim();
  const q = v[0];
  if (q === '"' || q === "'") {
    let out = '';
    for (let i = 1; i < v.length; i++) {
      const c = v[i];
      if (q === '"' && c === '\\' && i + 1 < v.length && (v[i + 1] === '"' || v[i + 1] === '\\')) {
        out += v[i + 1];
        i++;
        continue;
      }
      if (c === q) {
        const rest = v.slice(i + 1).trim();
        return rest === '' || rest.startsWith('#')
          ? { value: out, comment: rest }
          : { value: null, comment: '' };
      }
      out += c;
    }
    return { value: null, comment: '' }; // no closing quote
  }
  const hash = v.search(/\s#/);
  return hash >= 0
    ? { value: v.slice(0, hash).trim(), comment: v.slice(hash).trim() }
    : { value: v, comment: '' };
}

/** Removes optional quotes and an unquoted trailing comment. Returns null if malformed. */
export function unquote(raw) {
  return splitValue(raw).value;
}

const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Parses a base URL value. Never throws. `ok` only for http(s) with a real host. */
export function parseBase(value) {
  const raw = String(value || '').trim();
  if (!raw) return { ok: false, empty: true };
  const explicit = SCHEME_RE.test(raw);
  let u;
  try {
    u = new URL(explicit ? raw : 'http://' + raw);
  } catch {
    return { ok: false };
  }
  // user:password@ and username/password in the query: always guarded
  const creds = {
    infoUser: u.username ? decode(u.username) : null,
    infoPass: u.password ? decode(u.password) : null,
    urlUser: u.searchParams.get('username') || null,
    urlPass: u.searchParams.get('password') || null,
  };
  const scheme = u.protocol.slice(0, -1);
  const host = u.hostname.toLowerCase();
  if (
    (scheme !== 'http' && scheme !== 'https') ||
    (!explicit && !NO_SCHEME_RE.test(raw)) ||
    !REAL_HOST_RE.test(host)
  )
    return { ok: false, ...creds };
  const port = u.port || (scheme === 'http' ? '80' : '443');
  const path = u.pathname
    .replace(/\/+(player_api\.php|get\.php|xmltv\.php)$/i, '')
    .replace(/\/+$/, '');
  return {
    ok: true,
    scheme,
    schemeAssumed: !explicit,
    host,
    port,
    hostPort: `${host}:${port}`,
    origin: `${scheme}://${u.host.toLowerCase()}`,
    base: `${scheme}://${u.host.toLowerCase()}${path}`,
    hasPath: path !== '',
    panelKey: `${scheme}|${host}|${port}`,
    ...creds,
  };
}

/** Every form a base URL value could show up as in an output. */
function baseSecrets(raw, b) {
  const out = [{ kind: 'base URL', value: String(raw).trim() }];
  const hostForms = (p) => [
    { kind: 'base URL', value: p.base },
    { kind: 'base URL', value: p.origin },
    { kind: 'host', value: p.host },
    { kind: 'host:port', value: p.hostPort },
  ];
  if (b.ok) out.push(...hostForms(b));
  else {
    // a mistyped scheme ("http//host:port"): the host behind it is guarded too
    const rest = String(raw).trim().replace(MISTYPED_URL_RE, '');
    const p = rest !== String(raw).trim() ? parseBase(rest) : { ok: false };
    if (p.ok) out.push(...hostForms(p).filter((x) => x.value.length >= MIN_UNKNOWN_SECRET));
  }
  if (b.urlUser) out.push({ kind: 'user name', value: b.urlUser });
  if (b.urlPass) out.push({ kind: 'password', value: b.urlPass });
  if (b.infoUser) out.push({ kind: 'user name', value: b.infoUser });
  if (b.infoPass) out.push({ kind: 'password', value: b.infoPass });
  return out;
}

const kindOf = (field) =>
  field === 'base' ? 'base URL' : field === 'user' ? 'user name' : 'password';

/**
 * @param {string} text the file content
 * @returns {{accounts: object[], panels: object[], repeatedKeys: object[], notUnderstood: {line:number,key?:string}[], secrets: {kind:string,value:string}[]}}
 */
export function parseAccountFile(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, '')
    .split('\n');
  const secrets = [];
  const notUnderstood = [];
  const groups = new Map(); // '_N' for a suffix, 'block K' for an unsuffixed block
  let block = null; // the open unsuffixed block
  let blockCount = 0;

  const guardLong = (v) => {
    if (v && v.length >= MIN_UNKNOWN_SECRET)
      secrets.push({ kind: 'value from the account file', value: v });
  };
  const guardUrls = (t) => {
    for (const url of t.match(URL_IN_TEXT_RE) || [])
      secrets.push(...baseSecrets(url, parseBase(url)));
  };
  // A value the parser does not use (a line not understood, a comment): the value, any URL
  // in it, and its host forms when it may name a server.
  const guardLoose = (v, serverKey = false) => {
    const bare = v.replace(/^["']|["']$/g, '');
    guardLong(v);
    if (bare !== v) guardLong(bare);
    guardUrls(v);
    if (
      !v.includes('://') &&
      (serverKey || HOST_SHAPED_RE.test(bare) || MISTYPED_URL_RE.test(bare))
    )
      secrets.push(
        ...baseSecrets(bare, parseBase(bare)).filter(
          (x) => String(x.value).length >= MIN_UNKNOWN_SECRET,
        ),
      );
  };
  // Free text (a comment, a line not understood): each KEY=value in it (a line commented
  // out, a note) and each URL.
  const guardText = (t) => {
    const body = t.replace(/^#+\s*/, '');
    const whole = LINE_RE.exec(body);
    if (whole) {
      const v = unquote(whole[2]);
      guardLoose(v === null ? whole[2].trim() : v, isServerKey(whole[1]));
    }
    for (const kv of body.matchAll(KV_IN_TEXT_RE)) guardLoose(kv[2], isServerKey(kv[1]));
    guardUrls(body);
  };

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const t = raw.replace(/\r$/, '').trim();
    if (t === '') {
      block = null;
      return;
    }
    if (t.startsWith('#')) {
      block = null;
      guardText(t);
      return;
    }
    const m = LINE_RE.exec(t);
    if (!m) {
      // Not understood, but still guarded: the line itself, any KEY=value and URL inside it.
      block = null;
      notUnderstood.push({ line: lineNo });
      guardLoose(t);
      guardText(t);
      return;
    }
    const km = KEY_RE.exec(m[1]);
    const { value, comment } = splitValue(m[2]);
    if (comment) guardText(comment);
    if (!km || value === null) {
      block = null;
      const key = m[1];
      const printable = PRINTABLE_KEY_RE.test(key) || KNOWN_FIELD_KEY_RE.test(key);
      notUnderstood.push(printable ? { line: lineNo, key } : { line: lineNo });
      guardLoose(value === null ? m[2].trim() : value, isServerKey(key));
      return;
    }
    const field = FIELD[km[1].toUpperCase()];
    const suffix = km[2] ? Number(km[2]) : null;
    let id;
    if (suffix !== null) {
      id = `_${suffix}`;
      block = null;
    } else {
      if (block === null) block = `block ${++blockCount}`;
      id = block;
    }
    let g = groups.get(id);
    if (!g) {
      g = {
        id,
        suffix,
        block: suffix === null ? blockCount : null,
        firstLine: lineNo,
        fields: { base: [], user: [], pass: [] },
        shortNames: false,
      };
      groups.set(id, g);
    }
    // An empty value counts as absent, but its line still belongs to the account.
    g.fields[field].push({ value, line: lineNo, key: m[1].toUpperCase() });
    if (SHORT_WORDS.has(km[1].toUpperCase())) g.shortNames = true;
    // Every value joins the guard, repeats included.
    if (value !== '')
      secrets.push(
        ...(field === 'base'
          ? baseSecrets(value, parseBase(value))
          : [{ kind: kindOf(field), value }]),
      );
  });

  const slots = [...groups.values()];
  // Account numbers: file order; by suffix when every account is suffixed.
  const allSuffixed = slots.every((s) => s.suffix !== null);
  slots.sort((a, b) => (allSuffixed ? a.suffix - b.suffix : a.firstLine - b.firstLine));

  const present = (g, f) => g.fields[f].some((e) => e.value !== '');
  // The field's value when its key appears exactly once with a value, else null.
  const single = (g, f) =>
    g.fields[f].length === 1 && g.fields[f][0].value !== '' ? g.fields[f][0].value : null;
  const firstLine = (g, f) => (g.fields[f].length ? g.fields[f][0].line : null);

  const accounts = slots.map((g, i) => {
    const repeatedKeys = FIELDS.filter((f) => g.fields[f].length > 1).map((f) => ({
      field: FIELD_NAME[f],
      keys: [...new Set(g.fields[f].map((e) => e.key))],
      lines: g.fields[f].map((e) => e.line),
    }));
    const keyRepeated = repeatedKeys.length > 0;
    // 2. The account's own server line, and nothing else.
    const baseValue = single(g, 'base');
    const parsed = baseValue !== null ? parseBase(baseValue) : { ok: false };
    let user = single(g, 'user');
    let pass = single(g, 'pass');
    // 4. Credentials in the account's own get.php URL.
    let credentialsFromUrl = false;
    let credentialsConflict = false;
    if (!keyRepeated && parsed.ok && (parsed.urlUser || parsed.urlPass)) {
      if (!present(g, 'user') && !present(g, 'pass')) {
        user = parsed.urlUser;
        pass = parsed.urlPass;
        credentialsFromUrl = true;
      } else if (
        user !== null &&
        user === parsed.urlUser &&
        (pass === null || !parsed.urlPass || pass === parsed.urlPass)
      ) {
        if (pass === null && parsed.urlPass) {
          pass = parsed.urlPass;
          credentialsFromUrl = true;
        }
      } else credentialsConflict = true;
    }
    // Fields no line (and no URL) provides; a conflict is reported as such instead.
    const missing = [
      !present(g, 'base') && 'server',
      !credentialsConflict && !user && !present(g, 'user') && 'user name',
      !credentialsConflict && !pass && !present(g, 'pass') && 'password',
    ].filter(Boolean);
    const runnable = Boolean(parsed.ok && user && pass && !keyRepeated && !credentialsConflict);
    return {
      n: i + 1,
      label: `account-${i + 1}`,
      layout: g.suffix !== null ? `suffix _${g.suffix}` : `block ${g.block}`,
      suffix: g.suffix,
      keyNames: g.shortNames ? KEY_NAME.short : KEY_NAME.long,
      lines: { base: firstLine(g, 'base'), user: firstLine(g, 'user'), pass: firstLine(g, 'pass') },
      repeatedKeys,
      hasBaseUrl: present(g, 'base'),
      keyRepeated,
      credentialsConflict,
      duplicateOf: null,
      hasUser: Boolean(user) || present(g, 'user'),
      hasPass: Boolean(pass) || present(g, 'pass'),
      missing,
      credentialsFromUrl,
      baseUrlParses: Boolean(parsed.ok),
      baseUrlDoesNotParse: baseValue !== null && !parsed.ok,
      scheme: parsed.ok ? parsed.scheme : null,
      schemeAssumed: parsed.ok ? parsed.schemeAssumed : null,
      baseHasPath: parsed.ok ? parsed.hasPath : null,
      complete: runnable,
      notRunBecause: [],
      // in memory only, never serialised into output
      secret: {
        base: parsed.ok ? parsed.base : null,
        parsed,
        user: user || null,
        pass: pass || null,
      },
      panel: null,
    };
  });

  // 5. Duplicates: the same panel, user name and password as an earlier account.
  const seen = new Map();
  for (const a of accounts) {
    if (!a.complete) continue;
    const k = JSON.stringify([a.secret.parsed.panelKey, a.secret.user, a.secret.pass]);
    if (seen.has(k)) {
      a.duplicateOf = seen.get(k);
      a.complete = false;
    } else seen.set(k, a.label);
  }

  for (const a of accounts) {
    a.notRunBecause = [
      a.keyRepeated && 'key repeated',
      a.credentialsConflict && 'credentials conflict',
      a.duplicateOf && `duplicate of ${a.duplicateOf}`,
      ...a.missing.map((f) => `no ${f}`),
      a.baseUrlDoesNotParse && 'base URL does not parse',
    ].filter(Boolean);
    // An account that could pair values from different accounts keeps no value at all.
    if (a.keyRepeated || a.credentialsConflict || a.duplicateOf)
      a.secret = { base: null, parsed: { ok: false }, user: null, pass: null };
  }

  // Panels: equal scheme + host + port. Labels panel-A, panel-B, ... in account order.
  const panels = [];
  const byKey = new Map();
  for (const a of accounts) {
    if (!a.secret.parsed.ok) continue;
    const key = a.secret.parsed.panelKey;
    if (!byKey.has(key)) {
      const p = { panel: `panel-${String.fromCharCode(65 + byKey.size)}`, accounts: [] };
      byKey.set(key, p);
      panels.push(p);
    }
    byKey.get(key).accounts.push(a.n);
    a.panel = byKey.get(key).panel;
  }

  return {
    accounts,
    panels,
    repeatedKeys: accounts.flatMap((a) => a.repeatedKeys.map((r) => ({ account: a.label, ...r }))),
    notUnderstood,
    secrets: secrets.filter((s) => s.value),
  };
}

function isServerKey(key) {
  const km = KEY_RE.exec(key);
  return km ? FIELD[km[1].toUpperCase()] === 'base' : SERVER_WORD_KEY_RE.test(key);
}

const lineList = (ls) =>
  ls.length === 1
    ? `line ${ls[0]}`
    : `lines ${ls.slice(0, -1).join(', ')} and ${ls[ls.length - 1]}`;

/** The key name an owner would write for a field of this account. */
const keyFor = (a, field) => {
  const f = FIELDS.find((k) => FIELD_NAME[k] === field);
  return a.suffix !== null ? `${a.keyNames[f]}_${a.suffix}` : a.keyNames[f];
};

/** The --check-file report: structure only, never a value. */
export function checkFileReport(parsed, fileMode) {
  const perm = fileMode & 0o777;
  const warnings = [];
  const notes = [];
  const accts = parsed.accounts;
  const named = (a) => `${a.label} (${a.layout})`;
  if (perm !== 0o600)
    warnings.push(`file mode is ${perm.toString(8).padStart(4, '0')}, expected 0600`);

  // A key repeated within one account: name the lines, the keys, and the accounts that lack
  // that field (a line meant for one of them probably carries the wrong suffix).
  for (const a of accts.filter((x) => x.keyRepeated)) {
    const where = a.repeatedKeys
      .map((r) => {
        const lacking = accts
          .filter((b) => b !== a && b.missing.includes(r.field))
          .map((b) => `${named(b)} has no ${keyFor(b, r.field)} line`);
        return `${r.keys.join(' / ')} on ${lineList(r.lines)}${lacking.length ? ` (${lacking.join('; ')})` : ''}`;
      })
      .join('; ');
    const fix =
      a.suffix !== null
        ? 'fix the suffix of the line that belongs to another account'
        : 'put a blank line between accounts, or give each account its own suffix _1.._9';
    warnings.push(
      `${named(a)}: a key appears more than once in one account: ${where}; a line may belong to another account, so ${a.label} is not run (${fix})`,
    );
  }
  for (const a of accts.filter((x) => x.credentialsConflict))
    warnings.push(
      `${named(a)}: its server URL (line ${a.lines.base}) carries a user name or password, and its user name or password lines (${[a.lines.user, a.lines.pass].filter((l) => l !== null).join(', ')}) don't match it or stand without a user name line; not run (keep the credentials in one place: the URL or the lines)`,
    );
  for (const a of accts.filter((x) => x.duplicateOf))
    warnings.push(
      `${named(a)} has the same panel, user name and password as ${a.duplicateOf}; not run twice (remove one of them)`,
    );
  // A missing field: no line at all, or only an empty one (`SALON_QA_SERVER_2=`).
  const lack = (a, f) => {
    const line = a.lines[FIELDS.find((k) => FIELD_NAME[k] === f)];
    return line === null
      ? `no ${f} line (${keyFor(a, f)})`
      : `an empty ${f} line (${keyFor(a, f)}, line ${line})`;
  };
  for (const a of accts.filter((x) => !x.keyRepeated && !x.credentialsConflict && x.missing.length))
    warnings.push(
      `${named(a)}: ${a.missing.map((f) => lack(a, f)).join(', ')}; not run` +
        (a.missing.includes('server')
          ? ' (every account needs its own server line, also on the same panel as another account; a server line is never taken from another account)'
          : ''),
    );
  for (const a of accts.filter((x) => x.baseUrlDoesNotParse))
    warnings.push(
      `${named(a)}: the server value on line ${a.lines.base} is not an http or https address with a real host name (check the scheme, the two slashes after it, and the host); not run`,
    );

  const renumbered = accts.filter((a) => a.suffix !== null && a.suffix !== a.n);
  if (renumbered.length)
    notes.push(
      `account numbers are not the suffixes (${renumbered.map((a) => `${a.label} is suffix _${a.suffix}`).join(', ')}); use the account-N numbers with --account`,
    );
  const complete = accts.filter((a) => a.complete).length;
  if (!complete) warnings.push('no complete account (base URL, user name and password)');
  return {
    schema: 'salon-provider-probe-check-file/5',
    mode: 'check-file',
    connectsToNothing: true,
    fileMode: perm.toString(8).padStart(4, '0'),
    fileModeOk: perm === 0o600,
    accountsRecognised: accts.length,
    completeAccounts: complete,
    accounts: accts.map((a) => ({
      account: a.label,
      layout: a.layout,
      complete: a.complete,
      notRunBecause: a.notRunBecause,
      lines: a.lines,
      repeatedKeys: a.repeatedKeys,
      hasBaseUrl: a.hasBaseUrl,
      keyRepeated: a.keyRepeated,
      credentialsConflict: a.credentialsConflict,
      duplicateOf: a.duplicateOf,
      hasUser: a.hasUser,
      hasPass: a.hasPass,
      credentialsFromUrl: a.credentialsFromUrl,
      baseUrlParses: a.baseUrlParses,
      scheme: a.scheme,
      schemeAssumed: a.schemeAssumed,
      baseHasPath: a.baseHasPath,
      panel: a.panel,
    })),
    panels: parsed.panels.map((p) => ({ panel: p.panel, accounts: p.accounts })),
    notUnderstood: parsed.notUnderstood,
    repeatedKeys: parsed.repeatedKeys,
    warnings,
    notes,
  };
}
