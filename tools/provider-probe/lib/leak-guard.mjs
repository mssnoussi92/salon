// The leak guard: every text is scanned before it is printed or written. It looks for
// each value read from the account file (base URL, host, host:port, user name, password,
// and long values of lines it did not understand) and for "://". On a hit nothing is
// printed or written; the message names only the kind of value (exit code 3).

export class LeakError extends Error {
  constructor(kind) {
    super(`leak guard: the output would contain a ${kind}; nothing was printed or written`);
    this.name = 'LeakError';
    this.kind = kind;
  }
}

const ALNUM = /[A-Za-z0-9]/;
const CASE_INSENSITIVE = new Set(['base URL', 'host', 'host:port']);

/**
 * True if `needle` occurs in `hay` and is not glued to a letter or digit on an edge where
 * the needle itself starts or ends with a letter or digit. So the password "abc1" is found
 * in `"abc1"`, `=abc1&` or `abc1 `, but not inside "xabc1y". This keeps short numeric
 * values from matching the inside of larger numbers, and still catches every way a value
 * is embedded in a URL, a JSON string or a sentence.
 */
export function containsBounded(hay, needle) {
  if (!needle) return false;
  const startAlnum = ALNUM.test(needle[0]);
  const endAlnum = ALNUM.test(needle[needle.length - 1]);
  let from = 0;
  for (;;) {
    const i = hay.indexOf(needle, from);
    if (i < 0) return false;
    const before = i > 0 ? hay[i - 1] : '';
    const after = i + needle.length < hay.length ? hay[i + needle.length] : '';
    const okStart = !startAlnum || !before || !ALNUM.test(before);
    const okEnd = !endAlnum || !after || !ALNUM.test(after);
    if (okStart && okEnd) return true;
    from = i + 1;
  }
}

function variants(value) {
  const out = new Set([value]);
  try {
    out.add(encodeURIComponent(value));
  } catch {
    /* lone surrogate: keep the raw form */
  }
  out.add(JSON.stringify(value).slice(1, -1)); // as it would appear inside a JSON string
  out.add(new URLSearchParams({ v: value }).toString().slice(2)); // form encoding (space as +)
  return [...out].filter(Boolean);
}

/** Returns the kind of the first value found, "URL" for "://", or null. */
export function findLeak(text, secrets) {
  const hay = String(text);
  const lower = hay.toLowerCase();
  for (const s of secrets) {
    if (!s || !s.value) continue;
    const ci = CASE_INSENSITIVE.has(s.kind);
    for (const v of variants(String(s.value))) {
      if (ci ? containsBounded(lower, v.toLowerCase()) : containsBounded(hay, v)) return s.kind;
    }
  }
  if (hay.includes('://')) return 'URL';
  return null;
}

/** Returns a guard function: guard(text) returns text, or throws LeakError. */
export function makeGuard(secrets) {
  const list = (secrets || []).filter((s) => s && s.value);
  return (text) => {
    const kind = findLeak(text, list);
    if (kind) throw new LeakError(kind);
    return text;
  };
}
