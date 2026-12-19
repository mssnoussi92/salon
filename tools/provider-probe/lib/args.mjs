// Command-line options. The help text contains no URL (the leak guard also scans it).

/** Bounds of --token-age-s (G0-5's single token sample). */
export const TOKEN_AGE_S = Object.freeze({ min: 30, max: 900 });

export const HELP = `provider-probe: G0a provider checks from the laptop (docs/07 GZ-03)

Usage
  node tools/provider-probe/probe.mjs [options]

Modes
  (default)             run the checks on every complete account in the file, one
                        request at a time: G0-13, G0-7, m-11, then once per panel
                        G0-6, G0-8 and G0-4 (one short stream chain), and G0-9
  --check-file          read the account file and print only its structure
                        (which fields are present and on which lines, panels,
                        lines not understood, and why an account can't run: no
                        server, user name or password line of its own, a key
                        repeated, a server value that doesn't parse, credentials
                        that conflict, a duplicate); warnings name the account,
                        line and key names to fix; connects to nothing, writes
                        nothing

Account file
  Every account needs its own server line, user name line and password line, each
  exactly once: the same suffix _1.._9 or 1..9 (SALON_QA_SERVER_2, SALON_QA_SERVER2 or SALON_QA_BASE_URL_2
  with SALON_QA_USER_2 and SALON_QA_PASS_2), or in its own block of unsuffixed
  lines with a blank line between accounts. Also on the same panel as another
  account: a server line is never taken from another account. See README.md
  --second-stream       G0-5 and GA-7: hold one live stream and start a second one,
                        then request the first stream's token URL once when it is
                        --token-age-s old. Needs a single --account N. Run it only
                        in a window when no device streams on that account
  --g0-14               laptop side of G0-14: user_info, a category list, user_info
                        again, while a device plays on the same account. Needs a
                        single --account N. Opens no stream

Options
  --account N[,M...]    only these accounts (numbered in file order; by suffix when
                        every account is suffixed). Never select an account whose
                        login was refused in an earlier run
  --token-age-s S       with --second-stream: age of the single token sample, ${TOKEN_AGE_S.min}
                        to ${TOKEN_AGE_S.max} s (default 300, the 5 min of US-46 AC2)
  --account-file PATH   default ~/.config/salon/qa-account.env (never printed)
  --out-dir DIR         default ~/.cache/salon/provider-probe; each run writes a new
                        <UTC yyyymmdd-hhmmss>/ folder (0700) with summary.json and
                        categories.json (0600)
  --test-timing         short waits for the mock server in tests; refused unless every
                        account is on a loopback address
  -h, --help            this text

Output
  The summary JSON goes to stdout and to the run folder. It holds counts, sizes,
  timings, HTTP status codes, booleans, category ids and allow-listed account fields;
  never a host, URL, user name, password, token, name or title. Accounts appear as
  account-1..N, panels as panel-A, panel-B...

Exit codes
  0 done   1 internal error   2 bad input   3 stopped by the leak guard
  4 partial (an account was refused, unreachable or incomplete, at login, at a
  later account check, or by a 401, 403 or 429 on any other API call)
`;

export class UsageError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'UsageError';
  }
}

export function parseArgs(argv) {
  const o = {
    help: false,
    checkFile: false,
    secondStream: false,
    g014: false,
    accounts: null, // null: every account; else account numbers, ascending, no repeats
    tokenAgeS: null,
    accountFile: null,
    outDir: null,
    testTiming: false,
  };
  const args = [...argv];
  const value = (flag, inline) => {
    if (inline !== undefined) return inline;
    if (!args.length || args[0].startsWith('--')) throw new UsageError(`${flag} needs a value`);
    return args.shift();
  };
  while (args.length) {
    const a = args.shift();
    const eq = a.indexOf('=');
    const flag = a.startsWith('--') && eq > 0 ? a.slice(0, eq) : a;
    const inline = a.startsWith('--') && eq > 0 ? a.slice(eq + 1) : undefined;
    switch (flag) {
      case '-h':
      case '--help':
        o.help = true;
        break;
      case '--check-file':
        o.checkFile = true;
        break;
      case '--second-stream':
        o.secondStream = true;
        break;
      case '--g0-14':
        o.g014 = true;
        break;
      case '--test-timing':
        o.testTiming = true;
        break;
      case '--account': {
        const v = value(flag, inline);
        if (!/^[1-9]\d?(?:,[1-9]\d?)*$/.test(v))
          throw new UsageError('--account needs numbers from 1 to 99, separated by commas');
        const set = new Set([...(o.accounts || []), ...v.split(',').map(Number)]);
        o.accounts = [...set].sort((a, b) => a - b);
        break;
      }
      case '--token-age-s': {
        const v = value(flag, inline);
        const n = /^\d{1,4}$/.test(v) ? Number(v) : NaN;
        if (!(n >= TOKEN_AGE_S.min && n <= TOKEN_AGE_S.max))
          throw new UsageError(
            `--token-age-s needs a number of seconds from ${TOKEN_AGE_S.min} to ${TOKEN_AGE_S.max}`,
          );
        o.tokenAgeS = n;
        break;
      }
      case '--account-file':
        o.accountFile = value(flag, inline);
        break;
      case '--out-dir':
        o.outDir = value(flag, inline);
        break;
      default:
        // never echo an unknown argument: it could be a pasted value
        throw new UsageError('unknown argument (see --help)');
    }
  }
  if (o.secondStream && o.g014)
    throw new UsageError('--second-stream and --g0-14 are separate runs');
  if ((o.secondStream || o.g014) && !(o.accounts && o.accounts.length === 1))
    throw new UsageError(
      `${o.secondStream ? '--second-stream' : '--g0-14'} needs a single --account N`,
    );
  if (o.checkFile && (o.secondStream || o.g014))
    throw new UsageError('--check-file connects to nothing; drop the other mode');
  if (o.tokenAgeS !== null && !o.secondStream)
    throw new UsageError('--token-age-s belongs to --second-stream');
  return o;
}
