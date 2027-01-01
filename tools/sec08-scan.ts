// tools/sec08-scan: the content-free check SEC-08 (PRD US-59 AC1–AC2; ADR-0001 §1; docs/04 §7.6
// G11; FND-08). It fails when the web build or the test fixtures hold
//   - a host that is not on ALLOWED_HOSTS (in a URL, an e-mail address or a host field), a private
//     or tailnet IPv4 address, or a tailnet name (*.ts.net),
//   - something that looks like a credential: a user name or password in a URL, an Xtream stream
//     path or query, a credential field, a secret in an env line, a known token or key format,
//   - an image other than the app's own icons and ALLOWED_IMAGES (build) or any image at all
//     (fixtures),
//   - playlist data, or catalogue data in the build.
// The `repo` mode is the privacy check of the public repository (OD-12, CHORE-PUBLIC-1): every
// tracked text file (git ls-files) must be free of household details, that is LAN and tailnet
// IPv4 addresses, private networks narrower than their whole range, tailnet names that are not
// placeholders, home-folder paths and e-mail addresses outside a short allowlist.
// A finding names the file, the position and the rule, never the matched text: a real credential
// or host must not reach a terminal or a CI log (AGENTS.md rules 2 and 12).
//
//   node tools/sec08-scan.ts            the build (dist/web, dist/android and dist/companion, without
//                                       the companion's node_modules) and the fixtures; build first
//   node tools/sec08-scan.ts fixtures   the fixtures only (pnpm verify:fast, the pre-push hook)
//   node tools/sec08-scan.ts dist       the build only
//   node tools/sec08-scan.ts repo       every tracked file, privacy rules only (pnpm sec08:repo)
//   node tools/sec08-scan.ts push <address>   every commit that a push to this remote would
//                                       publish, in the repository of the current folder; the
//                                       pre-push hook gives it git's lines on stdin (CHORE-SEC-22)
// Exit code: 0 clean, 1 findings, 2 usage error, missing folder, no git work tree or git failed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export type Target = 'dist' | 'fixtures';
export type RuleId =
  | 'host'
  | 'private-address'
  | 'tailnet-name'
  | 'credential'
  | 'secret-token'
  | 'image'
  | 'playlist'
  | 'catalogue'
  | 'home-path'
  | 'email'
  | 'unreadable';

/** The rules of the repository scan (`repo`, OD-12). */
type RepoRule = Extract<RuleId, 'private-address' | 'tailnet-name' | 'home-path' | 'email'>;
const REPO_RULES: readonly RepoRule[] = ['private-address', 'tailnet-name', 'home-path', 'email'];

export interface Finding {
  /**
   * Relative to the folder given to `scanTree`'s `relativeTo` (the repository root in the CLI), or
   * HIDDEN_PATH.
   */
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule: RuleId;
  /** What was found, without the matched text. */
  readonly detail: string;
}

interface AllowedHost {
  readonly host: RegExp;
  /** When set, the URL's path must match too. */
  readonly path?: RegExp;
  readonly why: string;
}

/** The only hosts a build or a fixture may name (PRD US-59 AC1). Additions need a reviewed PR. */
export const ALLOWED_HOSTS: readonly AllowedHost[] = [
  {
    host: /(^|\.)(example|invalid|test|localhost)$/,
    why: 'reserved names (RFC 2606, RFC 6761): provider.example, images.example',
  },
  { host: /(^|\.)example\.(com|net|org)$/, why: 'reserved example domains (RFC 2606)' },
  { host: /^(127(\.\d{1,3}){3}|\[::1\])$/, why: 'loopback' },
  {
    host: /^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/,
    why: 'documentation addresses (RFC 5737)',
  },
  { host: /^image\.tmdb\.org$/, why: 'TMDB poster sizes the app rewrites (PRD US-59 AC1, MOV-06)' },
  {
    host: /^www\.w3\.org$/,
    path: /^\/(2000\/svg|1999\/xlink|1999\/xhtml|1998\/Math\/MathML|XML\/1998\/namespace)$/,
    why: 'XML namespace names in the UI runtime; never fetched',
  },
  {
    host: /^www\.w3\.org$/,
    path: /^\/ns\/ttml#styling$/,
    why: 'the TTML styling namespace hls.js reads IMSC subtitles with (PLY-01d); never fetched',
  },
  {
    host: /^aomedia\.org$/,
    path: /^\/emsg\/ID3$/,
    why: 'the ID3-in-emsg scheme identifier hls.js matches in fMP4 (PLY-01d); never fetched',
  },
  {
    host: /^(www\.)?(apache\.org|opensource\.org|mozilla\.org)$/,
    path: /^\/(licenses|MPL)\//i,
    why: 'licence texts (PRD US-59 AC1)',
  },
];

interface AllowedImage {
  /** SHA-256 of the whole file: one changed byte makes it another image. */
  readonly sha256: string;
  readonly why: string;
}

/** The images in a build that aren't the app's own icons, each by its hash. Additions need an ADR. */
export const ALLOWED_IMAGES: readonly AllowedImage[] = [
  {
    sha256: '8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c',
    why: "TMDB's logo, in About, which its terms ask for (ADR-0001 §1, OD-29; US-73 AC6)",
  },
];

/** The app's own icons, by content: with ALLOWED_IMAGES, the only images a build may hold. */
export const ICON_ROOTS: readonly string[] = ['apps/web/public', 'packages/ui/src/icons'];
/**
 * The web app, the Android app's page (AND-03) and the companion server (CMP-01), whose node_modules are
 * the lockfile's packages.
 */
export const DIST_DIRS: readonly string[] = ['dist/web', 'dist/android', 'dist/companion'];
export const FIXTURE_DIRS: readonly string[] = ['packages/test-fixtures'];

const SKIPPED_DIRS = new Set(['node_modules', '.git']);
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg|tiff?|heic|jxl)$/i;
/**
 * "TLDs" that are really file extensions or systemd unit types, so `icon@2x.png` and
 * `salon-companion@prod.service` aren't read as e-mail addresses.
 */
const FILE_EXTENSIONS = new Set(
  (
    'png jpg jpeg gif svg webp avif ico js mjs cjs ts tsx css json html map md txt xml yaml yml ' +
    'gz br woff woff2 ttf otf mp4 mkv m3u m3u8 service timer socket target'
  ).split(' '),
);

// ---- values -------------------------------------------------------------------------------------

/** Placeholders the docs allow, redacted values, code templates and field labels. */
function isPlaceholder(value: string): boolean {
  return (
    value === '' ||
    // AGENTS.md rule 2: USER, PASS (and USER_2, PASS_2 for a second account)
    /^(USER|PASS)(_?\d+)?$/.test(value) ||
    // redacted (SEC-02 shows U•••/•••) or masked
    value.includes('•') ||
    /^\*+$/.test(value) ||
    // a template (`${user}`, {{user}}), a <placeholder> or an infra @@PLACEHOLDER@@
    /\$\{|\{\{/.test(value) ||
    /^<[^<>]+>$/.test(value) ||
    /^@@[A-Z0-9_]+@@$/.test(value) ||
    // a label or a field name used as a value
    /^(user(name)?|login|pass(word)?|secret|token|identifiant|utilisateur)$/i.test(value)
  );
}

/** Interface text such as "Mot de passe" is not a secret: credentials hold no white space. */
function isCredentialLike(value: string): boolean {
  return !isPlaceholder(value) && !/\s/.test(value);
}

function hostAllowed(host: string, path = ''): boolean {
  return ALLOWED_HOSTS.some(
    (entry) => entry.host.test(host) && (entry.path === undefined || entry.path.test(path)),
  );
}

/** "a.b.example.net" → "•••.net": enough to tell findings apart, too little to leak. */
function maskHost(host: string): string {
  const dot = host.lastIndexOf('.');
  return dot > 0 && !/^\d+$/.test(host.slice(dot + 1)) ? `•••${host.slice(dot)}` : '•••';
}

// ---- text rules ---------------------------------------------------------------------------------

interface Hit {
  readonly index: number;
  readonly rule: RuleId;
  readonly detail: string;
  /** What was found, so that nothing printed holds it by accident: see `findingsIn`. */
  readonly found: readonly string[];
}

/** A host, and those of its parts that would tell it: tv.a-provider.example, a-provider. */
function hostParts(host: string): string[] {
  const labels = host.split('.').slice(0, -1);
  return [host, ...labels.filter((label) => label.length > 3)];
}
/** An e-mail address, its mailbox and its host. */
function emailParts(address: string): string[] {
  const at = address.lastIndexOf('@');
  return [address, address.slice(0, at), ...hostParts(address.slice(at + 1))];
}

const URL_PATTERN = /\b([a-z][a-z0-9+.-]{1,15}):\/\/([^\s/?#'"`<>\\(){},;|^]*)([^\s'"`<>\\]*)/gi;
const XTREAM_PATH = /\/(?:live|movie|series|timeshift)\/([^/\s'"`?#<>]+)\/([^/\s'"`?#<>]+)\/\d/gi;
const CREDENTIAL_QUERY = /[?&](?:username|password|user|pass|pwd)=([^&\s'"`#<>]*)/gi;
// Specific names only: `pass`, `login`, `token` or `secret` alone are common in ordinary code,
// such as a test-result map { pass: 'OK' }.
const CREDENTIAL_FIELD =
  /["']?\b(?:username|user_name|password|passwd|client_secret|api_?key|access_?token|auth_?token|refresh_?token)["']?\s*[:=]\s*(["'`])((?:(?!\1)[^\\\n]|\\.){0,200})\1/gi;
const ENV_SECRET =
  /^[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]*(?:USER|PASS|PASSWORD|SECRET|TOKEN|API_KEY)[A-Z0-9_]*[ \t]*=[ \t]*(\S*)/gm;
const TOKEN_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{22,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{35}/g,
  /\btskey-[a-z]+-[A-Za-z0-9-]{6,}/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];
const EMAIL = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})\b/g;
const HOST_FIELD =
  /["']?\b(?:url|host|hostname|domain|server|server_url|base_url|baseurl|dns|portal)["']?\s*:\s*["'`]([a-z0-9.-]+\.[a-z0-9-]+)(?::\d+)?["'`]/gi;
/** RFC 1918, link-local and the tailnet range 100.64.0.0/10. */
const PRIVATE_IPV4_BODY =
  /(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2})/
    .source;
/** A private address; CIDR notation is not an address. */
const PRIVATE_IPV4 = new RegExp(`(?<![\\d.])${PRIVATE_IPV4_BODY}(?!\\d|\\.\\d|\\/\\d)`, 'g');
const TAILNET_NAME = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\b/gi;
const DATA_IMAGE = /data:image\//gi;
const IPTV_ENTRY = /#EXTINF:-?\d[^\n]*?\b(?:tvg-[a-z]+|group-title)=/g;
const CATALOGUE_RECORD = /["']?\b(?:stream_id|series_id|category_id)["']?\s*:\s*["']?\d/g;
const CATALOGUE_SENTINEL = /salon-synthetic-catalogue/g;
/** A build may name these keys in parsing code, but not hold records: more than this is data. */
const CATALOGUE_RECORD_LIMIT = 2;

function* matches(pattern: RegExp, text: string): Generator<RegExpExecArray> {
  pattern.lastIndex = 0;
  // Every pattern above matches at least one character, so lastIndex always moves on.
  for (let m = pattern.exec(text); m !== null; m = pattern.exec(text)) yield m;
}

function urlHits(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of matches(URL_PATTERN, text)) {
    const authority = m[2] ?? '';
    const at = authority.lastIndexOf('@');
    const userinfo = at >= 0 ? authority.slice(0, at) : '';
    // A sentence may end right after the URL: "http://provider.example:8080."
    const hostport = authority.slice(at + 1).replace(/\.+$/, '');
    const host = (
      hostport.startsWith('[')
        ? hostport.slice(0, hostport.indexOf(']') + 1)
        : hostport.replace(/:\d*$/, '').replace(/\.$/, '')
    ).toLowerCase();
    if (userinfo.includes(':')) {
      const [user = '', pass = ''] = userinfo.split(':');
      if (isCredentialLike(user) || isCredentialLike(pass)) {
        hits.push({
          index: m.index,
          rule: 'credential',
          detail: 'a user name or password in a URL',
          found: [user, pass],
        });
      }
    }
    if (host === '' || !/^[a-z0-9.\-_[\]:]+$/.test(host)) continue; // a template or not a host
    // The host runs into a <placeholder>, as in http://salon.<tailnet>.ts.net (AGENTS.md rule 2).
    if (text.charAt(m.index + (m[1] ?? '').length + 3 + authority.length) === '<') continue;
    if (!hostAllowed(host, m[3] ?? '')) {
      hits.push({
        index: m.index,
        rule: 'host',
        detail: `a host that is not on the allowlist (${maskHost(host)})`,
        found: hostParts(host),
      });
    }
  }
  return hits;
}

function credentialHits(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of matches(XTREAM_PATH, text)) {
    if (isCredentialLike(m[1] ?? '') || isCredentialLike(m[2] ?? '')) {
      hits.push({
        index: m.index,
        rule: 'credential',
        detail: 'an Xtream stream path with a user name or password',
        found: [m[1] ?? '', m[2] ?? ''],
      });
    }
  }
  for (const m of matches(CREDENTIAL_QUERY, text)) {
    if (isCredentialLike(m[1] ?? '')) {
      hits.push({
        index: m.index,
        rule: 'credential',
        detail: 'a user name or password in a query string',
        found: [m[1] ?? ''],
      });
    }
  }
  for (const m of matches(CREDENTIAL_FIELD, text)) {
    if (isCredentialLike(m[2] ?? '')) {
      hits.push({
        index: m.index,
        rule: 'credential',
        detail: 'a credential field with a value',
        found: [m[2] ?? ''],
      });
    }
  }
  for (const m of matches(ENV_SECRET, text)) {
    const value = (m[1] ?? '').replace(/^["']|["']$/g, '');
    if (isCredentialLike(value)) {
      hits.push({
        index: m.index,
        rule: 'credential',
        detail: 'a secret in an environment line',
        found: [value],
      });
    }
  }
  for (const pattern of TOKEN_PATTERNS) {
    for (const m of matches(pattern, text)) {
      hits.push({
        index: m.index,
        rule: 'secret-token',
        detail: 'a token or private key format',
        found: [m[0]],
      });
    }
  }
  return hits;
}

function addressHits(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of matches(EMAIL, text)) {
    const domain = (m[1] ?? '').toLowerCase();
    const tld = domain.slice(domain.lastIndexOf('.') + 1);
    if (!FILE_EXTENSIONS.has(tld) && !hostAllowed(domain)) {
      hits.push({
        index: m.index,
        rule: 'host',
        detail: `an e-mail address at ${maskHost(domain)}`,
        found: emailParts(m[0]),
      });
    }
  }
  for (const m of matches(HOST_FIELD, text)) {
    const host = (m[1] ?? '').toLowerCase();
    if (!hostAllowed(host)) {
      hits.push({
        index: m.index,
        rule: 'host',
        detail: `a host field outside the allowlist (${maskHost(host)})`,
        found: hostParts(host),
      });
    }
  }
  for (const m of matches(PRIVATE_IPV4, text)) {
    hits.push({
      index: m.index,
      rule: 'private-address',
      detail: 'a LAN or tailnet IPv4 address',
      found: [m[0]],
    });
  }
  for (const m of matches(TAILNET_NAME, text)) {
    hits.push({
      index: m.index,
      rule: 'tailnet-name',
      detail: 'a tailnet name (*.ts.net)',
      found: hostParts(m[0]),
    });
  }
  return hits;
}

function contentHits(text: string, target: Target): Hit[] {
  const hits: Hit[] = [];
  for (const m of matches(DATA_IMAGE, text)) {
    hits.push({
      index: m.index,
      rule: 'image',
      detail: 'an image inlined as a data: URL',
      found: [],
    });
  }
  for (const m of matches(IPTV_ENTRY, text)) {
    hits.push({ index: m.index, rule: 'playlist', detail: 'an IPTV playlist entry', found: [] });
  }
  if (target === 'dist') {
    if (/^﻿?\s*#EXTM3U/.test(text)) {
      hits.push({
        index: text.indexOf('#'),
        rule: 'playlist',
        detail: 'a playlist file',
        found: [],
      });
    }
    const records = [...matches(CATALOGUE_RECORD, text)];
    if (records.length > CATALOGUE_RECORD_LIMIT) {
      hits.push({
        index: records[0]?.index ?? 0,
        rule: 'catalogue',
        detail: `catalogue records (${records.length})`,
        found: [],
      });
    }
    for (const m of matches(CATALOGUE_SENTINEL, text)) {
      hits.push({
        index: m.index,
        rule: 'catalogue',
        detail: 'synthetic catalogue data from the fixtures',
        found: [],
      });
    }
  }
  return hits;
}

/** Every rule over one text, sorted by position. */
export function scanText(text: string, target: Target): Hit[] {
  return [
    ...urlHits(text),
    ...credentialHits(text),
    ...addressHits(text),
    ...contentHits(text, target),
  ].sort((a, b) => a.index - b.index);
}

// ---- files --------------------------------------------------------------------------------------

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) yield* walk(path);
    } else if (entry.isFile()) {
      yield path;
    }
  }
}

function isImage(path: string, bytes: Buffer): boolean {
  if (IMAGE_EXTENSIONS.test(path)) return true;
  const head = bytes.subarray(0, 12);
  return (
    head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
    head.subarray(0, 4).toString('latin1') === 'GIF8' ||
    (head.subarray(0, 4).toString('latin1') === 'RIFF' &&
      head.subarray(8, 12).toString('latin1') === 'WEBP') ||
    /^ftypavi[fs]$/.test(head.subarray(4, 12).toString('latin1'))
  );
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

const isAllowedImage = (hash: string) => ALLOWED_IMAGES.some((image) => image.sha256 === hash);

/** Content hashes of every file under the icon folders that exist. */
export function iconHashes(roots: readonly string[]): Set<string> {
  const hashes = new Set<string>();
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const path of walk(root)) hashes.add(sha256(readFileSync(path)));
  }
  return hashes;
}

function position(text: string, index: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) {
    line++;
    start = i + 1;
  }
  return { line, column: index - start + 1 };
}

/** The text of a file, or undefined for a binary one (media and the like). */
function textOf(bytes: Buffer): string | undefined {
  // UTF-16, known by its mark: ff fe, or fe ff with the bytes of each pair the other way round.
  const mark = bytes.toString('latin1', 0, 2);
  if (mark !== '\xff\xfe' && mark !== '\xfe\xff') {
    return bytes.subarray(0, 8000).includes(0) ? undefined : bytes.toString('utf8');
  }
  const pairs = Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2)));
  const text = (mark === '\xff\xfe' ? pairs : pairs.swap16()).toString('utf16le');
  return text.slice(0, 8000).includes('\0') ? undefined : text;
}

const HIDDEN_PATH = '(a path that holds what was found)';

/** The findings in one file. Its path is shown unless it holds what was found, as a folder may. */
function findingsIn(file: string, text: string, hits: readonly Hit[]): Finding[] {
  const path = file.toLowerCase();
  const holds = (value: string) => value !== '' && path.includes(value.toLowerCase());
  const shown = hits.some(({ found }) => found.some(holds)) ? HIDDEN_PATH : file;
  return hits.map(({ index, rule, detail }) => ({
    file: shown,
    ...position(text, index),
    rule,
    detail,
  }));
}

/** The build's or the fixtures' rules over one file (a .gz file is read unpacked). */
function scanTreeFile(
  file: string,
  raw: Buffer,
  target: Target,
  icons: ReadonlySet<string>,
): Finding[] {
  const findings: Finding[] = [];
  const bytes = file.endsWith('.gz') ? gunzipSync(raw) : raw;
  const name = file.replace(/\.gz$/, '');
  if (isImage(name, bytes)) {
    const image = { file, line: 1, column: 1, rule: 'image' } as const;
    if (target === 'fixtures') {
      findings.push({ ...image, detail: 'an image in the fixtures' });
    } else {
      const hash = sha256(bytes);
      if (!icons.has(hash) && !isAllowedImage(hash)) {
        findings.push({ ...image, detail: "an image that is not one of the app's own icons" });
      }
    }
    if (!name.toLowerCase().endsWith('.svg')) return findings;
  }
  const text = textOf(bytes);
  if (text !== undefined) findings.push(...findingsIn(file, text, scanText(text, target)));
  return findings;
}

/** Scans every file under `dir` (node_modules and .git skipped; .gz files are read unpacked). */
export function scanTree(
  dir: string,
  target: Target,
  options: { relativeTo: string; icons: ReadonlySet<string> },
): Finding[] {
  const findings: Finding[] = [];
  for (const path of walk(dir)) {
    const file = relative(options.relativeTo, path);
    findings.push(...scanTreeFile(file, readFileSync(path), target, options.icons));
  }
  return findings;
}

// ---- the repository: household details (OD-12) ------------------------------------------------

interface AllowedFile {
  /** Relative to the repository root, with forward slashes, as git ls-files prints it. */
  readonly path: string;
  readonly rules: readonly RepoRule[];
  readonly why: string;
}

/** Files that hold planted values on purpose. Additions need a reviewed PR, as ALLOWED_HOSTS. */
export const REPO_ALLOWED_FILES: readonly AllowedFile[] = [
  {
    path: 'tools/sec08-scan.test.ts',
    rules: REPO_RULES,
    why: "the scanner's own planted values, every one invented",
  },
  {
    path: 'packages/ui/src/features/diagnostics/scrub.test.ts',
    rules: ['private-address'],
    why: 'the Diagnostics scrubber must mask a LAN address (US-52a)',
  },
];

/** Private addresses that are the same everywhere, so they name no household. */
const KNOWN_PRIVATE_ADDRESSES = new Set([
  '10.0.2.2', // the Android emulator's alias for the host's loopback
  '169.254.1.1', // the fallback address of every FRITZ!Box
  '100.100.100.100', // Tailscale's DNS resolver, the same in every tailnet
]);
/** A private network in CIDR notation; its whole range (10.0.0.0/8, …) names no household. */
const PRIVATE_CIDR = new RegExp(`(?<![\\d.])(${PRIVATE_IPV4_BODY})\\/(\\d{1,2})(?!\\d)`, 'g');
const WHOLE_PRIVATE_RANGES = new Set([
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
  '100.64.0.0/10',
]);
/**
 * The tailnet labels the docs use as placeholders: salon.TAILNET.ts.net, tailXXXX.ts.net. The
 * pattern never matches salon.<tailnet>.ts.net, whose label is not a name.
 */
const TAILNET_PLACEHOLDER = /^(?:tailnet|tailx+)$/i;
/**
 * An absolute home folder, /home/<name> or /Users/<name>, also in a file:// URL. A relative path
 * (features/home/rows.ts), a URL path or a hash route (#/home/…) is not one.
 */
const HOME_PATH = /(?:(?<=file:\/\/)|(?<![\w.~#/-]))\/(?:home|Users)\/([A-Za-z0-9._-]+)/g;
/** Names that are nobody's: the CT's deploy user, GitHub's runner and the USER placeholder. */
const GENERIC_HOME = /^(?:deploy|runner|user(?:name)?|USER(?:_?\d+)?)$/;
/** Commit trailers' no-reply addresses and the git SSH user: no person's mailbox. */
const ALLOWED_EMAILS = new Set(['noreply@anthropic.com', 'noreply@github.com', 'git@github.com']);
const ALLOWED_EMAIL_DOMAIN = /(^|\.)users\.noreply\.github\.com$/;

interface RepoHit extends Hit {
  readonly rule: RepoRule;
}

/**
 * Where each http(s) link's path lies in the text: from the end of the authority to the first ? or
 * #. An address-shaped part there, such as a mailing-list message id, is not a mailbox. The
 * userinfo, the host, the query string, the fragment and links of any other scheme are not paths.
 */
function linkPaths(text: string): Array<readonly [number, number]> {
  const paths: Array<readonly [number, number]> = [];
  for (const m of matches(URL_PATTERN, text)) {
    const scheme = m[1] ?? '';
    const rest = m[3] ?? '';
    // After the authority a path starts with '/' (RFC 3986 path-abempty); anything else is not one.
    if (!/^https?$/i.test(scheme) || !rest.startsWith('/')) continue;
    const start = m.index + scheme.length + '://'.length + (m[2] ?? '').length;
    const end = rest.search(/[?#]/);
    paths.push([start, start + (end < 0 ? rest.length : end)]);
  }
  return paths;
}

/** The household-detail rules over one text, sorted by position. */
function repoHits(text: string): RepoHit[] {
  const hits: RepoHit[] = [];
  for (const m of matches(PRIVATE_IPV4, text)) {
    if (!KNOWN_PRIVATE_ADDRESSES.has(m[0])) {
      hits.push({
        index: m.index,
        rule: 'private-address',
        detail: 'a LAN or tailnet IPv4 address',
        found: [m[0]],
      });
    }
  }
  for (const m of matches(PRIVATE_CIDR, text)) {
    if (!WHOLE_PRIVATE_RANGES.has(m[0])) {
      hits.push({
        index: m.index,
        rule: 'private-address',
        detail: 'a LAN or tailnet network',
        found: [m[1] ?? ''],
      });
    }
  }
  for (const m of matches(TAILNET_NAME, text)) {
    const labels = m[0].split('.');
    if (!TAILNET_PLACEHOLDER.test(labels[labels.length - 3] ?? '')) {
      hits.push({
        index: m.index,
        rule: 'tailnet-name',
        detail: 'a tailnet name (*.ts.net)',
        found: hostParts(m[0]),
      });
    }
  }
  for (const m of matches(HOME_PATH, text)) {
    if (!GENERIC_HOME.test(m[1] ?? '')) {
      hits.push({
        index: m.index,
        rule: 'home-path',
        detail: "a home folder with a person's name",
        found: [m[1] ?? ''],
      });
    }
  }
  const paths = linkPaths(text);
  for (const m of matches(EMAIL, text)) {
    const address = m[0].toLowerCase();
    const domain = (m[1] ?? '').toLowerCase();
    const end = m.index + m[0].length;
    if (
      FILE_EXTENSIONS.has(domain.slice(domain.lastIndexOf('.') + 1)) ||
      hostAllowed(domain) ||
      ALLOWED_EMAILS.has(address) ||
      ALLOWED_EMAIL_DOMAIN.test(domain) ||
      paths.some(([pathStart, pathEnd]) => m.index >= pathStart && end <= pathEnd)
    ) {
      continue;
    }
    hits.push({
      index: m.index,
      rule: 'email',
      detail: `an e-mail address at ${maskHost(domain)}`,
      found: emailParts(m[0]),
    });
  }
  return hits.sort((a, b) => a.index - b.index);
}

/** Process environment without git's repository variables (a hook exports GIT_DIR and more). */
function withoutGitVariables(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
}

/** The tracked files of the work tree at `repoRoot`, or undefined when it is not one. */
function trackedFiles(repoRoot: string): string[] | undefined {
  const run = spawnSync('git', ['ls-files', '-z'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: withoutGitVariables(),
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.status !== 0) return undefined;
  return run.stdout.split('\0').filter((path) => path !== '');
}

/** Names that say "text": by the extension, or without one (Caddyfile, .gitignore, a hook). */
const TEXT_NAME =
  /(?:^|\/)\.?[^/.]*$|\.(?:[cm]?[jt]sx?|json|map|css|html?|svg|xml|md|txt|ya?ml|toml|conf|env|example|fw|sh|py|kts?|java|properties|service|timer|socket|target|m3u8?|vtt|srt)$/i;

/** The household-detail rules over one file; `file` is its path from the repository root. */
function scanRepoFile(file: string, bytes: Buffer): Finding[] {
  const allowed = REPO_ALLOWED_FILES.find((entry) => entry.path === file)?.rules ?? [];
  if (REPO_RULES.every((rule) => allowed.includes(rule))) return [];
  const text = textOf(bytes);
  if (text === undefined) {
    if (!TEXT_NAME.test(file)) return [];
    const detail = "a text file that can't be read as text";
    return [{ file, line: 1, column: 1, rule: 'unreadable', detail }];
  }
  return findingsIn(
    file,
    text,
    repoHits(text).filter((hit) => !allowed.includes(hit.rule)),
  );
}

/**
 * Scans the given files (relative to `repoRoot`) with the household-detail rules. Files missing
 * from the work tree, symbolic links and binary files are skipped.
 */
export function scanRepo(repoRoot: string, files: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = join(repoRoot, file);
    if (!existsSync(path) || !lstatSync(path).isFile()) continue;
    findings.push(...scanRepoFile(file, readFileSync(path)));
  }
  return findings;
}

function mainRepo(repoRoot: string): number {
  const files = trackedFiles(repoRoot);
  if (files === undefined) {
    process.stderr.write('SEC-08 repo: not a git work tree (git ls-files failed)\n');
    return 2;
  }
  const findings = scanRepo(repoRoot, files);
  if (findings.length === 0) {
    process.stdout.write(`SEC-08 repo: clean (${files.length} tracked files)\n`);
    return 0;
  }
  const lines = findings.map((f) => `  ${f.file}:${f.line}:${f.column}  ${f.rule}  ${f.detail}`);
  process.stderr.write(
    `SEC-08 repo: ${findings.length} finding(s) in the tracked files\n${lines.join('\n')}\n` +
      'The repository is public (OD-12): no household details. Use the placeholders ' +
      '<lan-address>, <router-address>, <pve1-address>, <salon-address>, <lan-subnet>, ' +
      '<tailnet>, ~/ for a home folder and *.example addresses. The matched text is not printed.\n',
  );
  return 1;
}

// ---- a push: every commit it would publish (CHORE-SEC-22) ----------------------------------------
// The scans above read the files that are checked out. A push publishes more: the text that a later
// commit removes, and branches that aren't checked out. CI sees neither before it is public.

/** One of git's lines to the hook: <local ref> <id> <remote ref> <id>. The first may hold spaces. */
const PUSHED_REF = /^.* ([0-9a-f]{40,64}) (\S+) [0-9a-f]{40,64}$/;
/**
 * Who wrote a commit or a tag, also in the copy of a tag that a merge commit holds: the address, or
 * the whole line when it is badly formed.
 */
const IDENTITY = /^ ?(?:author|committer|tagger) (?:.*<(.*)>|(.*))/gm;
/** A folder named after a host, with or without its port. */
const HOST_FOLDER = /^((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+)(?:[:_]\d+)?$/i;

/** Git in `cwd`: its output, or an exception, so that what can't be read is never called clean. */
function git(
  cwd: string,
  args: readonly string[],
  input = '',
  // The objects as they are pushed, not what `git replace` shows instead of them.
  env: NodeJS.ProcessEnv = { ...withoutGitVariables(), GIT_NO_REPLACE_OBJECTS: '1' },
): Buffer {
  const run = spawnSync('git', args, {
    cwd,
    input,
    env,
    maxBuffer: Infinity,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  if (run.status !== 0) throw new Error(`git ${args[0] ?? ''} failed`);
  return run.stdout;
}

/** The objects with these ids, in this order; some at a time, so that they fit in memory. */
function* readObjects(
  cwd: string,
  ids: readonly string[],
): Generator<{ id: string; type: string; bytes: Buffer }> {
  for (let from = 0; from < ids.length; from += 500) {
    const some = ids.slice(from, from + 500);
    const out = git(cwd, ['cat-file', '--batch'], `${some.join('\n')}\n`);
    let at = 0;
    for (const id of some) {
      const start = out.indexOf('\n', at) + 1;
      // "<id> <type> <size>", or "<id> missing"
      const [, type, size] = out.toString('latin1', at, start - 1).split(' ');
      if (type === undefined || size === undefined) throw new Error('an object is missing');
      at = start + Number(size) + 1;
      yield { id, type, bytes: out.subarray(start, at - 1) };
    }
  }
}

/**
 * The commits that the remote at `address` says it has. Not the tracking refs: refs/remotes/origin/
 * may hold what was never pushed there, for example in the clone of a folder whose `origin` was
 * then changed. A commit that isn't here can't be left out of the scan: more is read, never less.
 */
function publishedCommits(cwd: string, address: string): string[] {
  // With the environment of the push, which may say how to reach the remote (GIT_SSH_COMMAND).
  const refs = git(cwd, ['ls-remote', '--', address], '', process.env).toString('latin1');
  const ids = new Set(refs.split('\n').flatMap((line) => line.split('\t')[0] || []));
  if (ids.size === 0) return [];
  // "<id> <type> <size>", or "<id> missing". A tag's commit has a line of its own in ls-remote.
  const here = git(cwd, ['cat-file', '--batch-check'], `${[...ids].join('\n')}\n`);
  return [...here.toString('latin1').matchAll(/^(\S+) commit /gm)].map(([, id = '']) => id);
}

function isFixture(path: string): boolean {
  return FIXTURE_DIRS.some((dir) => path.startsWith(`${dir}/`));
}

/** The rules over a path itself: a fixture's may not name a host either. */
function pathHits(path: string): Hit[] {
  if (!isFixture(path)) return repoHits(path);
  const hits = [...repoHits(path), ...scanText(path, 'fixtures')];
  for (const folder of path.split('/').slice(0, -1)) {
    const host = HOST_FOLDER.exec(folder)?.[1]?.toLowerCase();
    if (host !== undefined && !hostAllowed(host)) {
      hits.push({ index: 0, rule: 'host', detail: 'a folder named after a host', found: [host] });
    }
  }
  return hits;
}

/** Is this address nobody's mailbox and no computer's name (user@laptop)? */
function isPublicIdentity(address: string): boolean {
  const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase();
  return (
    address === '' ||
    ALLOWED_EMAILS.has(address.toLowerCase()) ||
    ALLOWED_EMAIL_DOMAIN.test(domain) ||
    hostAllowed(domain)
  );
}

/** Everything that pushing these refs to `address` would publish, as printable lines. */
function scanPush(
  cwd: string,
  address: string,
  refLines: string,
): { commits: number; files: number; findings: string[] } {
  // A Set: an author who is also the committer is one finding.
  const findings = new Set<string>();
  const add = (id: string, where: string, rule: RuleId) =>
    findings.add(`${id.slice(0, 12)}  ${where}  ${rule}`);

  const tips: string[] = [];
  for (const line of refLines.split('\n').filter((text) => text !== '')) {
    const [, id, ref] = PUSHED_REF.exec(line) ?? [];
    if (id === undefined || ref === undefined) throw new Error("a line on stdin isn't git's");
    if (/^0+$/.test(id)) continue; // a deleted ref
    tips.push(id);
    for (const hit of repoHits(ref)) add(id, "the ref's name", hit.rule);
  }
  if (tips.length === 0) return { commits: 0, files: 0, findings: [] };

  /** The text of a commit or a tag: its header (who, when), an empty line, its message. */
  const scanHeaderAndMessage = (id: string, type: string, text: string) => {
    const end = text.includes('\n\n') ? text.indexOf('\n\n') : text.length;
    const header = text.slice(0, end);
    const message = text.slice(end + 2);
    for (const hit of repoHits(header)) add(id, `the ${type}'s header`, hit.rule);
    for (const [, address, line = ''] of matches(IDENTITY, header)) {
      if (!isPublicIdentity(address ?? line)) add(id, `the ${type}'s header`, 'email');
    }
    for (const hit of repoHits(message)) {
      const { line, column } = position(message, hit.index);
      add(id, `the ${type}'s message:${line}:${column}`, hit.rule);
    }
  };

  // An annotated tag is an object of its own, and may name another tag.
  for (let ids = tips; ids.length > 0;) {
    const tagged: string[] = [];
    for (const { id, type, bytes } of readObjects(cwd, ids)) {
      if (type === 'commit') continue;
      const text = bytes.toString('utf8');
      const target = type === 'tag' ? /^object ([0-9a-f]+)\n/.exec(text)?.[1] : undefined;
      if (target === undefined) throw new Error("a pushed ref isn't a commit");
      scanHeaderAndMessage(id, type, text);
      tagged.push(target);
    }
    ids = tagged;
  }

  const revisions = [...tips, ...publishedCommits(cwd, address).map((id) => `^${id}`)];
  const commits = git(cwd, ['rev-list', '--reverse', '--stdin'], `${revisions.join('\n')}\n`)
    .toString('latin1')
    .split('\n')
    .slice(0, -1);
  for (const { id, type, bytes } of readObjects(cwd, commits)) {
    scanHeaderAndMessage(id, type, bytes.toString('utf8'));
  }

  // -c: of a merge, the files that are like none of its parents'. The others are a parent's, which
  // is on the remote already or among these commits.
  const diff = ['diff-tree', '--stdin', '-r', '-c', '--root', '--no-renames', '--raw', '-z'];
  const words = git(cwd, diff, `${commits.join('\n')}\n`)
    .toString('utf8')
    .split('\0');
  const files = new Map<string, { commit: string; path: string; id: string }>();
  for (let i = 0, commit = ''; i < words.length; i++) {
    const word = words[i] ?? '';
    if (!word.startsWith(':')) {
      commit = word;
      continue;
    }
    // One colon, mode and id per parent, then the mode and the id of the result, the status; the
    // path is the next word.
    const parents = word.search(/[^:]/);
    const fields = word.slice(parents).split(' ');
    const mode = fields[parents];
    const id = fields[2 * parents + 1] ?? '';
    const path = words[++i] ?? '';
    if (mode === '000000') continue; // deleted
    const key = `${id} ${path}`;
    if (files.has(key)) continue;
    for (const hit of pathHits(path)) add(commit, "a file's name", hit.rule);
    // Of a submodule only the name is here: its content is a commit of another repository.
    if (mode !== '160000') files.set(key, { commit, path, id });
  }

  const entries = [...files.values()];
  let next = 0;
  for (const { bytes } of readObjects(
    cwd,
    entries.map(({ id }) => id),
  )) {
    const { commit, path, id } = entries[next++] as (typeof entries)[number];
    const found = scanRepoFile(path, bytes);
    if (isFixture(path)) found.push(...scanTreeFile(path, bytes, 'fixtures', new Set()));
    if (found.length === 0) continue;
    // Neither what was found nor a control character goes to the terminal with the path. The file's
    // own id tells which one it is: git show <id>.
    const hidden = pathHits(path).length > 0 || found.some(({ file }) => file === HIDDEN_PATH);
    const shown = hidden ? `(file ${id.slice(0, 12)})` : path.replace(/\p{C}/gu, '?');
    for (const { line, column, rule } of found) add(commit, `${shown}:${line}:${column}`, rule);
  }
  return { commits: commits.length, files: entries.length, findings: [...findings] };
}

export function mainPush(args: readonly string[], cwd: string, refLines: string): number {
  const [address = ''] = args;
  if (args.length !== 1 || address === '') {
    process.stderr.write("usage: node tools/sec08-scan.ts push <address>, git's lines on stdin\n");
    return 2;
  }
  let result: ReturnType<typeof scanPush>;
  try {
    result = scanPush(cwd, address, refLines);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    process.stderr.write(`SEC-08 push: can't read what is pushed: ${reason}\n`);
    return 2;
  }
  const { commits, files, findings } = result;
  if (findings.length === 0) {
    process.stdout.write(
      `SEC-08 push: clean (${commits} new commits, ${files} versions of files)\n`,
    );
    return 0;
  }
  process.stderr.write(
    `SEC-08 push: ${findings.length} finding(s) in what this push would publish\n` +
      `${findings.map((finding) => `  ${finding}\n`).join('')}` +
      'The repository is public (OD-12), and every commit of a push can be read by anyone: one ' +
      'more commit that removes the text is not enough. Rewrite the commits that hold it (git ' +
      'commit --amend, or git reset --soft and commit again). The matched text is not printed.\n',
  );
  return 1;
}

// ---- command line -------------------------------------------------------------------------------

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export function main(args: readonly string[], repoRoot: string = REPO_ROOT): number {
  const scope = args[0] ?? 'all';
  if (args.length > 1 || !['all', 'dist', 'fixtures', 'repo'].includes(scope)) {
    process.stderr.write(
      'usage: node tools/sec08-scan.ts [all|dist|fixtures|repo|push <address>]\n',
    );
    return 2;
  }
  if (scope === 'repo') return mainRepo(repoRoot);
  const trees: { dir: string; target: Target }[] = [];
  if (scope !== 'fixtures') {
    for (const dir of DIST_DIRS) {
      const dist = join(repoRoot, dir);
      if (!existsSync(dist) || !statSync(dist).isDirectory()) {
        process.stderr.write(`SEC-08: ${dir} is missing; run \`pnpm build\` first\n`);
        return 2;
      }
      trees.push({ dir: dist, target: 'dist' });
    }
  }
  if (scope !== 'dist') {
    for (const dir of FIXTURE_DIRS) {
      const path = join(repoRoot, dir);
      if (existsSync(path)) trees.push({ dir: path, target: 'fixtures' });
    }
  }
  const icons = iconHashes(ICON_ROOTS.map((root) => join(repoRoot, root)));
  const findings = trees.flatMap(({ dir, target }) =>
    scanTree(dir, target, { relativeTo: repoRoot, icons }),
  );
  const scanned = trees.map(({ dir }) => relative(repoRoot, dir)).join(', ');
  if (findings.length === 0) {
    process.stdout.write(`SEC-08: clean (${scanned})\n`);
    return 0;
  }
  const lines = findings.map((f) => `  ${f.file}:${f.line}:${f.column}  ${f.rule}  ${f.detail}`);
  process.stderr.write(
    `SEC-08: ${findings.length} finding(s) in ${scanned}\n${lines.join('\n')}\n` +
      'The build and the fixtures must stay content-free (PRD US-59, ADR-0001); placeholders are ' +
      'USER, PASS and *.example hosts. The matched text is not printed.\n',
  );
  return 1;
}

if (import.meta.main) {
  const [scope, ...rest] = process.argv.slice(2);
  process.exitCode =
    scope === 'push'
      ? mainPush(rest, process.cwd(), readFileSync(0, 'utf8'))
      : main(process.argv.slice(2));
}
