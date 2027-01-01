// SEC-08 (FND-08): planted content must fail the scan, placeholders must pass it. Every value
// below is invented; token-shaped strings are assembled at run time so this file holds none.
// The repository mode (OD-12) allowlists this file: its LAN addresses, tailnet names, home
// folders and e-mail addresses are planted on purpose.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  iconHashes,
  main,
  mainPush,
  REPO_ALLOWED_FILES,
  scanRepo,
  scanTree,
  type Finding,
  type Target,
} from './sec08-scan.ts';

const PLANTED_HOST = 'planted-host.sec08-test.net';
const FAKE_USER = 'fake-user';
const FAKE_PASS = 'fake-pass-123';
/** TMDB's logo, as it is in the app: the one image of others' that a build may hold (ADR-0001 §1). */
const TMDB_LOGO = readFileSync(
  new URL('../packages/ui/src/features/settings/tmdb-logo.svg', import.meta.url),
);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48]);

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'salon-sec08-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(files: Record<string, string | Buffer>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

function scan(files: Record<string, string | Buffer>, target: Target, icons = new Set<string>()) {
  write(Object.fromEntries(Object.entries(files).map(([path, c]) => [`tree/${path}`, c])));
  return scanTree(join(root, 'tree'), target, { relativeTo: root, icons });
}

const rules = (findings: readonly Finding[]) => findings.map((f) => f.rule);

function repoScan(files: Record<string, string | Buffer>) {
  write(files);
  return scanRepo(root, Object.keys(files));
}

/** git in the temporary folder, without the repository variables a pre-push hook exports. */
function git(...args: string[]): string {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.trim();
}

describe('scanTree: planted content fails', () => {
  it.each<[string, string, Finding['rule']]>([
    [
      'a fake credential in an Xtream stream path',
      `"http://provider.example:8080/live/${FAKE_USER}/${FAKE_PASS}/1234.ts"`,
      'credential',
    ],
    [
      'a fake credential in a query string',
      `"/player_api.php?username=${FAKE_USER}&password=${FAKE_PASS}"`,
      'credential',
    ],
    [
      'a fake credential in a URL',
      `"http://${FAKE_USER}:${FAKE_PASS}@provider.example/"`,
      'credential',
    ],
    ['a fake credential field', `{"user_info":{"password":"${FAKE_PASS}"}}`, 'credential'],
    ['a fake secret in an env line', `SALON_QA_PASS=${FAKE_PASS}\n`, 'credential'],
    ['a planted host in a URL', `fetch("http://${PLANTED_HOST}:8080/player_api.php")`, 'host'],
    [
      'a planted host in a host field',
      `{"server_info":{"url":"${PLANTED_HOST}","port":"8080"}}`,
      'host',
    ],
    ['a planted e-mail address', `"someone@${PLANTED_HOST}"`, 'host'],
    ['another path on an allowed identifier host', 'fetch("https://aomedia.org/x")', 'host'],
    ['a LAN address', 'const server = "192.168.1.23";', 'private-address'],
    ['a tailnet address', 'const server = "100.101.102.103";', 'private-address'],
    ['a tailnet name', 'const server = "salon.fake-tailnet.ts.net";', 'tailnet-name'],
    ['an inlined image', 'a{background:url(data:image/png;base64,AAAA)}', 'image'],
    ['an IPTV playlist entry', '#EXTINF:-1 tvg-id="x" group-title="Example",Example\n', 'playlist'],
  ])('%s', (_name, content, rule) => {
    expect(rules(scan({ 'a.js': content }, 'fixtures'))).toContain(rule);
    expect(rules(scan({ 'b.js': content }, 'dist'))).toContain(rule);
  });

  it.each([
    ['GitHub', () => `gh${'p_'}${'A'.repeat(36)}`],
    ['private key', () => `-----BEGIN ${'OPENSSH PRIVATE'} KEY-----`],
    ['JWT', () => `eyJ${'a'.repeat(10)}.eyJ${'b'.repeat(10)}.${'c'.repeat(10)}`],
    ['Tailscale', () => `tskey-${'auth'}-${'k'.repeat(12)}`],
  ])('a %s token format', (_name, token) => {
    expect(rules(scan({ 'a.json': `{"note":"${token()}"}` }, 'fixtures'))).toEqual([
      'secret-token',
    ]);
  });

  it('names the file, the line and the column, never the matched text', () => {
    const [finding] = scan({ 'dir/a.js': `one\ntwo http://${PLANTED_HOST}/x` }, 'dist');
    expect(finding).toEqual({
      file: join('tree', 'dir', 'a.js'),
      line: 2,
      column: 5,
      rule: 'host',
      detail: 'a host that is not on the allowlist (•••.net)',
    });
  });

  it('reads .gz files unpacked', () => {
    const findings = scan({ 'a.js.gz': gzipSync(`"http://${PLANTED_HOST}/"`) }, 'dist');
    expect(rules(findings)).toEqual(['host']);
  });

  it('finds playlist files and catalogue data in the build only', () => {
    const playlist = '#EXTM3U\n#EXTINF:2.000,\nsegment-0.ts\n';
    const records = '[{"stream_id":1},{"stream_id":2},{"stream_id":3}]';
    const sentinel = '{"generator":{"name":"salon-synthetic-catalogue"}}';
    const files = { 'p.m3u8': playlist, 'r.json': records, 's.json': sentinel };
    expect(rules(scan(files, 'dist')).sort()).toEqual(['catalogue', 'catalogue', 'playlist']);
    rmSync(join(root, 'tree'), { recursive: true });
    expect(scan(files, 'fixtures')).toEqual([]);
  });
});

describe('scanTree: images', () => {
  it("accepts an image in the build only when it is one of the app's own icons", () => {
    write({ 'icons/app.png': PNG });
    const icons = iconHashes([join(root, 'icons'), join(root, 'missing')]);
    expect(scan({ 'assets/app-x1.png': PNG }, 'dist', icons)).toEqual([]);
    expect(rules(scan({ 'assets/logo.png': Buffer.concat([PNG, PNG]) }, 'dist', icons))).toEqual([
      'image',
    ]);
  });

  it("accepts TMDB's logo in the build, by its hash, gzipped too", () => {
    const files = { 'assets/tmdb-logo-x1.svg': TMDB_LOGO, 'b.svg.gz': gzipSync(TMDB_LOGO) };
    expect(scan(files, 'dist')).toEqual([]);
  });

  it("refuses TMDB's logo with one byte changed, another logo of its name, and it in the fixtures", () => {
    const text = TMDB_LOGO.toString('utf8');
    const other = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h9v9H0z"/></svg>';
    const changed = {
      'recoloured/tmdb-logo-x1.svg': text.replace('#90cea1', '#90cea2'),
      'newline/tmdb-logo-x1.svg': `${text}\n`,
      'newline/tmdb-logo-x1.svg.gz': gzipSync(`${text}\n`),
      'other/tmdb-logo-x1.svg': other,
      'other/tmdb-logo-x1.png': PNG,
    };
    expect(rules(scan(changed, 'dist'))).toEqual(['image', 'image', 'image', 'image', 'image']);
    rmSync(join(root, 'tree'), { recursive: true });
    expect(rules(scan({ 'tmdb-logo.svg': TMDB_LOGO }, 'fixtures'))).toEqual(['image']);
  });

  it('rejects any image in the fixtures, by extension or by content', () => {
    expect(rules(scan({ 'a.png': PNG, 'b.bin': PNG, 'c.jpg': 'x' }, 'fixtures'))).toEqual([
      'image',
      'image',
      'image',
    ]);
  });

  it('recognises JPEG, GIF, WebP and AVIF content', () => {
    const files = {
      'a.bin': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]),
      'b.bin': Buffer.from('GIF89a\0'),
      'c.bin': Buffer.from('RIFF\0\0\0\0WEBPVP8 \0'),
      'd.bin': Buffer.from('\0\0\0\x1cftypavif\0'),
    };
    expect(rules(scan(files, 'fixtures'))).toEqual(['image', 'image', 'image', 'image']);
  });

  it('also reads an SVG as text', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><image href="http://${PLANTED_HOST}/x.png"/></svg>`;
    expect(rules(scan({ 'a.svg': svg }, 'dist'))).toEqual(['image', 'host']);
  });

  it('skips other binary files and node_modules', () => {
    const binary = Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`http://${PLANTED_HOST}/`)]);
    const files = { 'a.ts': binary, 'node_modules/x/a.js': `"http://${PLANTED_HOST}/"` };
    expect(scan(files, 'fixtures')).toEqual([]);
  });
});

describe('scanTree: placeholders and ordinary code pass', () => {
  it.each([
    'http://provider.example:8080/live/USER/PASS/1234.ts',
    '/player_api.php?username=USER&password=PASS&action=get_live_streams',
    '{"user_info":{"username":"USER","password":"PASS","auth":1}}',
    '{"username":"USER_2","password":"PASS_2"}',
    'redacted: /live/U•••/•••/123.m3u8 and http://U•••:•••@provider.example/',
    'const p = { password: "", label: "Mot de passe", username: "Username" };',
    'const url = `${base}/live/${user}/${pass}/${id}.ts?password=${pass}`;',
    'SALON_QA_USER=@@SALON_QA_USER@@\nSALON_QA_PASS=\n',
    'the address looks like http://provider.example:8080. Edit it.',
    'http://<lan-address>:8080/ and http://salon.<tailnet>.ts.net:8080/',
    'ns="http://www.w3.org/2000/svg" m="http://www.w3.org/1998/Math/MathML"',
    'let r=`http://www.w3.org/ns/ttml#styling`;e.emsg="https://aomedia.org/emsg/ID3"',
    'https://image.tmdb.org/t/p/w185/x.jpg https://www.apache.org/licenses/LICENSE-2.0',
    'http://localhost:8899/ http://127.0.0.1/ http://[::1]:8899/ http://203.0.113.7/',
    'http://images.example/poster/1.jpg http://example.com/ http://x.invalid/',
    "const w = { pass: 'OK', fail: 'failed' }; // a test-result map",
    'icon@2x.png salon-companion@prod.service user@provider.example',
    'allowed ranges: 100.64.0.0/10, 192.168.0.0/16; versions 10.29.8 and 1.2.3.4',
    'const tag = "#EXTM3U"; if (line.startsWith("#EXTINF:")) parse(line);',
    '{ stream_id: Number(raw.stream_id), category_id: 0 }',
    'const pattern = /^https?:\\/\\//; const prefix = "http://"; const t = `http://${host}/`;',
  ])('%s', (content) => {
    expect(scan({ 'a.js': content }, 'dist')).toEqual([]);
  });

  it('passes an HLS media playlist in the fixtures (synthetic test media)', () => {
    expect(scan({ 'media/a.m3u8': '#EXTM3U\n#EXTINF:2.000,\nsegment-0.ts\n' }, 'fixtures')).toEqual(
      [],
    );
  });
});

describe('scanRepo: household details fail (OD-12)', () => {
  it.each<[string, string, Finding['rule']]>([
    ['a LAN address', 'ssh root@192.168.7.23', 'private-address'],
    ['a LAN address in a URL', 'open http://10.1.2.3:8080/', 'private-address'],
    ['a tailnet address', 'peer 100.101.102.103', 'private-address'],
    ['a LAN network', 'LAN_CIDR=192.168.7.0/24', 'private-address'],
    ['a narrower part of the tailnet range', 'allow 100.64.0.0/16', 'private-address'],
    ['a tailnet name', 'http://salon.fake-tailnet.ts.net/', 'tailnet-name'],
    ['a bare tailnet suffix', 'MagicDNS suffix tail1234.ts.net', 'tailnet-name'],
    ['a Linux home folder', 'see /home/alice/projects/x', 'home-path'],
    ['a home folder without a slash after it', 'HOME=/home/alice', 'home-path'],
    ['a macOS home folder', '"/Users/alice/Library"', 'home-path'],
    ['a home folder in a file URL', 'file:///home/alice/x.txt', 'home-path'],
    ['an e-mail address', 'mail someone@mail.sec08-test.net', 'email'],
    ['a mailto link', '<a href="mailto:someone@mail.sec08-test.net">', 'email'],
    [
      "an e-mail address in a link's query string",
      'https://forum.sec08-test.net/u?mail=jane.doe@mail.sec08-test.net',
      'email',
    ],
    [
      "an e-mail address in a link's fragment",
      'https://forum.sec08-test.net/u#jane.doe@mail.sec08-test.net',
      'email',
    ],
    ["an e-mail address as an http link's user", 'https://jane@mail.sec08-test.net/x', 'email'],
    ["an e-mail address as an ftp link's user", 'ftp://jane@mail.sec08-test.net/x', 'email'],
    ['an e-mail address as an smtp link', 'smtp://jane.doe@mail.sec08-test.net', 'email'],
    [
      'an e-mail address in the path of a link of another scheme',
      'ftp://files.sec08-test.net/jane.doe@mail.sec08-test.net',
      'email',
    ],
    [
      'an e-mail address after a link host that is not a path',
      'https://forum.sec08-test.net,jane.doe@mail.sec08-test.net/',
      'email',
    ],
  ])('%s', (_name, content, rule) => {
    expect(rules(repoScan({ 'docs/a.md': content }))).toEqual([rule]);
  });

  it('names the file, the line and the column, never the matched text', () => {
    expect(repoScan({ 'infra/a.sh': '#!/bin/sh\nssh deploy@10.1.2.3 true\n' })).toEqual([
      {
        file: 'infra/a.sh',
        line: 2,
        column: 12,
        rule: 'private-address',
        detail: 'a LAN or tailnet IPv4 address',
      },
    ]);
    expect(repoScan({ 'b.md': 'someone@mail.sec08-test.net' })[0]?.detail).toBe(
      'an e-mail address at •••.net',
    );
  });

  it("skips the scanner's own tests and allows only a LAN address in the scrubber's tests", () => {
    const planted = 'peer 192.168.7.23, mail someone@mail.sec08-test.net';
    const findings = repoScan({
      'tools/sec08-scan.test.ts': planted,
      'packages/ui/src/features/diagnostics/scrub.test.ts': planted,
      'docs/other.test.ts': planted,
    });
    expect(findings.map((f) => `${f.file} ${f.rule}`)).toEqual([
      'packages/ui/src/features/diagnostics/scrub.test.ts email',
      'docs/other.test.ts private-address',
      'docs/other.test.ts email',
    ]);
  });

  it('allows only files that exist in the repository', () => {
    const repo = fileURLToPath(new URL('..', import.meta.url));
    for (const { path } of REPO_ALLOWED_FILES)
      expect(existsSync(join(repo, path)), path).toBe(true);
  });

  it('skips binary files, symbolic links and files missing from the work tree', () => {
    write({
      'media/a.bin': Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(' 192.168.7.23')]),
      'planted.md': 'peer 192.168.7.23',
    });
    symlinkSync(join(root, 'planted.md'), join(root, 'link.md'));
    expect(scanRepo(root, ['media/a.bin', 'link.md', 'gone.md'])).toEqual([]);
  });
});

describe('scanRepo: placeholders and generic values pass', () => {
  it.each([
    'PVE_HOST=<pve1-address> CT_IP=<salon-address> GW=<router-address> LAN_CIDR=<lan-subnet>',
    'http://<lan-address>:8080/, http://salon.<tailnet>.ts.net/ and http://salon.TAILNET.ts.net/',
    'a bare MagicDNS suffix such as tailXXXX.ts.net',
    'whole ranges: 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 100.64.0.0/10',
    'documentation addresses 192.0.2.11, 198.51.100.7 and 203.0.113.0/24; loopback 127.0.0.1',
    'the emulator host 10.0.2.2, the tailnet resolver 100.100.100.100, a FRITZ!Box at 169.254.1.1',
    'versions 10.29.8, Chrome/120.0.0.0 and 1.2.3.4',
    '/home/deploy/.ssh /home/runner/work /home/USER/.cache /home/USER2/x ~/.config /home/<name>/',
    "import { summaryOf } from '../home/rows.ts'; features/home/rows.ts ct/salon/home/deploy",
    'https://example.com/home/alice and the route #/home/alice',
    'Co-Authored-By: Claude <noreply@anthropic.com>, 1+someone@users.noreply.github.com',
    'git@github.com:owner/repo.git owner@example.com user@provider.example',
    'salon-companion@prod.service icon@2x.png',
    'a list message https://lore.sec08-test.net/20251119.1-1-a.b@sec08-test.net/',
    'a list message with a query HTTP://lore.sec08-test.net/all/1.a@sec08-test.net/?q=1#m',
  ])('%s', (content) => {
    expect(repoScan({ 'docs/a.md': content })).toEqual([]);
  });
});

let out: string;
let err: string;
function captureOutput(): void {
  out = '';
  err = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    err += String(chunk);
    return true;
  });
}

// The pushes themselves, by git and through the hook, are in git-hooks/pre-push.test.ts.
describe('mainPush: every commit that a push would publish (CHORE-SEC-22)', () => {
  const ZERO = '0'.repeat(40);
  const ADDRESS = '192.168.7.23';
  let remote: string;

  beforeEach(() => {
    captureOutput();
    remote = mkdtempSync(join(tmpdir(), 'salon-sec08-remote-'));
    git('init', '-q', '--bare', remote);
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'test');
    git('config', 'user.email', '1+someone@users.noreply.github.com');
    commit({ 'a.md': 'one\n' });
    git('push', '-q', remote, 'main');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(remote, { recursive: true, force: true });
  });

  /** Commits these files and gives the first figures of the commit, as a finding shows them. */
  function commit(files: Record<string, string | Buffer>, ...args: string[]): string {
    write(files);
    git('add', '-A');
    git('commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'test', ...args);
    return git('rev-parse', 'HEAD').slice(0, 12);
  }
  function scanRefs(...refs: string[]): number {
    const lines = refs.map((ref) => `${ref} ${git('rev-parse', ref)} refs/heads/x ${ZERO}\n`);
    return mainPush([remote], root, lines.join(''));
  }
  /** The findings printed, once it is sure that none of them prints what it found. */
  function findings(): string[] {
    expect(err).not.toMatch(/192\.168|alice|jane|laptop|sec08-test/);
    return err.split('\n').flatMap((line) => (line.startsWith('  ') ? [line.trim()] : []));
  }

  it('names the commit, the file and the rule, also when a later commit removes the text', () => {
    const id = commit({ 'docs/a.md': `one\nssh root@${ADDRESS}\n`, 'b.md': '/home/alice/x' });
    commit({ 'docs/a.md': 'one\n', 'b.md': '' });
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([
      `${id}  b.md:1:1  home-path`,
      `${id}  docs/a.md:2:10  private-address`,
    ]);
    expect(err).toContain('one more commit that removes the text is not enough');
  });

  it('counts what it read, and reads nothing for a deleted ref', () => {
    commit({ 'b.md': 'x' });
    commit({ 'b.md': 'y', 'c.md': 'x' });
    expect(scanRefs('main')).toBe(0);
    expect(out).toContain('clean (2 new commits, 3 versions of files)');
    expect(mainPush([remote], root, `(delete) ${ZERO} refs/heads/x ${'1'.repeat(40)}\n`)).toBe(0);
    expect(out).toContain('clean (0 new commits, 0 versions of files)');
  });

  it("reads the files of a merge that are none of its parents', and no others", () => {
    git('checkout', '-q', '-b', 'x');
    commit({ 'a.md': 'x\n' });
    git('checkout', '-q', 'main');
    commit({ 'a.md': 'main\n', 'main.md': `peer ${ADDRESS}` });
    git('push', '-q', remote, 'main');
    git('checkout', '-q', 'x');
    git('merge', '-q', '-s', 'ours', '--no-commit', 'main');
    write({ 'a.md': `x and main, ${ADDRESS}\n`, 'main.md': `peer ${ADDRESS}` });
    const id = commit({});
    expect(scanRefs('x')).toBe(1);
    expect(findings()).toEqual([`${id}  a.md:1:13  private-address`]);
  });

  it('reads the messages', () => {
    const id = commit(
      {},
      '-m',
      `Seen on ${ADDRESS}`,
      '-m',
      'Reported-by: jane@mail.sec08-test.net',
    );
    commit({}, '-m', 'Co-Authored-By: Claude <noreply@anthropic.com>');
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([
      `${id}  the commit's message:3:9  private-address`,
      `${id}  the commit's message:5:14  email`,
    ]);
  });

  it.each(['jane@mail.sec08-test.net', 'jane@laptop', 'jane@laptop.local', 'jane'])(
    'refuses the author or committer %s',
    (address) => {
      const author = commit({}, `--author=x <${address}>`);
      git('config', 'user.email', address);
      const committer = commit({}, '--author=x <noreply@github.com>');
      git('config', 'user.email', '1+someone@users.noreply.github.com');
      const both = commit({}, `--author=x <${address}>`);
      expect(scanRefs('main')).toBe(1);
      expect(findings()).toEqual(
        [author, committer, both].map((id) => `${id}  the commit's header  email`),
      );
    },
  );

  it.each(['noreply@github.com', 'noreply@anthropic.com', 'test@example.invalid', ''])(
    'lets the author <%s> through',
    (address) => {
      commit({}, `--author=x <${address}>`);
      expect(scanRefs('main')).toBe(0);
    },
  );

  it("reads a file's name without printing it, and what the file holds", () => {
    const id = commit({ [`notes-${ADDRESS}.md`]: 'see /home/alice/x' });
    const file = git('rev-parse', `HEAD:notes-${ADDRESS}.md`).slice(0, 12);
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([
      `${id}  a file's name  private-address`,
      `${id}  (file ${file}):1:5  home-path`,
    ]);
  });

  it("reads a submodule's path, not its content", () => {
    git('update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},sub/${ADDRESS}`);
    git('commit', '-q', '--no-gpg-sign', '-m', 'test');
    const id = git('rev-parse', 'HEAD').slice(0, 12);
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([`${id}  a file's name  private-address`]);
  });

  it.each<[string, string, string, string[]]>([
    ['a host', PLANTED_HOST, `"http://${PLANTED_HOST}/x"`, ["a file's name  host", 'host']],
    ['a host and its port', `${PLANTED_HOST}:8080`, 'fine', ["a file's name  host"]],
    ["a part of a host's name", 'Planted-Host', `"http://${PLANTED_HOST}/x"`, ['host']],
    ['a user name', FAKE_USER, `{"username":"${FAKE_USER}"}`, ['credential']],
    ['a person', 'alice', 'see /home/alice/x and http://provider.example/', ['home-path']],
  ])("never prints a fixture's folder that is named after %s", (_name, folder, content, rule) => {
    const path = `packages/test-fixtures/${folder}/a.json`;
    commit({ [path]: content });
    const file = git('rev-parse', `HEAD:${path}`).slice(0, 12);
    expect(scanRefs('main')).toBe(1);
    const lines = findings();
    expect(lines).toHaveLength(rule.length);
    for (const [i, end] of rule.entries()) expect(lines[i]).toMatch(new RegExp(`${end}$`));
    expect(lines.at(-1)?.includes(`(file ${file}):1:`)).toBe(content !== 'fine');
    expect(err.toLowerCase()).not.toContain(folder.toLowerCase());
  });

  it("prints a fixture's path when it tells nothing", () => {
    const id = commit({ 'packages/test-fixtures/provider.example/a.json': `peer ${ADDRESS}` });
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([
      `${id}  packages/test-fixtures/provider.example/a.json:1:6  private-address`,
    ]);
  });

  it('reads UTF-16, and refuses a text file that it can not read', () => {
    const text = `\ufeffone\npeer ${ADDRESS}\n`;
    const id = commit({
      'a.md': Buffer.from(text, 'utf16le'),
      'b.md': Buffer.from(text, 'utf16le').swap16(),
      'c.md': Buffer.from(text.slice(1), 'utf16le'),
      'd.ts': Buffer.from(`\0 peer ${ADDRESS}`),
      Caddyfile: Buffer.from(`\0 peer ${ADDRESS}`),
      'e.webp': Buffer.from(`\0 peer ${ADDRESS}`),
    });
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([
      `${id}  Caddyfile:1:1  unreadable`,
      `${id}  a.md:2:6  private-address`,
      `${id}  b.md:2:6  private-address`,
      `${id}  c.md:1:1  unreadable`,
      `${id}  d.ts:1:1  unreadable`,
    ]);
  });

  it('refuses a badly formed author', () => {
    const tree = git('rev-parse', 'HEAD^{tree}');
    write({ '.git/raw': `tree ${tree}\nauthor jane@laptop\ncommitter x <> 1 +0000\n\ntest\n` });
    const id = git('hash-object', '-t', 'commit', '-w', '--literally', '.git/raw');
    expect(mainPush([remote], root, `x ${id} refs/heads/x ${ZERO}\n`)).toBe(1);
    expect(findings()).toEqual([`${id.slice(0, 12)}  the commit's header  email`]);
  });

  it('prints no control character of a name', () => {
    commit({ 'a\n\u001b[2J\u009bb.md': `peer ${ADDRESS}` });
    expect(scanRefs('main')).toBe(1);
    expect(err).toContain('  a??[2J?b.md:1:6  private-address\n');
  });

  it("reads an annotated tag, a tag of it, and the ref's name", () => {
    git('tag', '-a', 'v1', '-m', `built on ${ADDRESS}`);
    git('tag', '-a', 'v2', '-m', 'fine', 'v1');
    const id = git('rev-parse', 'v1').slice(0, 12);
    expect(scanRefs('v2')).toBe(1);
    expect(findings()).toEqual([`${id}  the tag's message:1:10  private-address`]);
    err = '';
    const head = git('rev-parse', 'HEAD');
    const line = `HEAD^{/two words} ${head} refs/heads/fix-${ADDRESS} ${ZERO}\n`;
    expect(mainPush([remote], root, line)).toBe(1);
    expect(findings()).toEqual([`${head.slice(0, 12)}  the ref's name  private-address`]);
  });

  it("reads a link's target, and skips binary files and the files with planted values", () => {
    symlinkSync('/home/alice/notes.md', join(root, 'link.md'));
    const id = commit({
      'a.bin': Buffer.from(`\0 peer ${ADDRESS}`),
      'tools/sec08-scan.test.ts': `peer ${ADDRESS}`,
    });
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([`${id}  link.md:1:1  home-path`]);
  });

  it("applies the fixtures' rules to the fixtures", () => {
    const planted = `{"password":"${FAKE_PASS}"}`;
    const id = commit({
      'packages/test-fixtures/a.json.gz': gzipSync(planted),
      'packages/test-fixtures/b.png': PNG,
      'docs/a.json': planted,
    });
    expect(scanRefs('main')).toBe(1);
    expect(findings()).toEqual([
      `${id}  packages/test-fixtures/a.json.gz:1:2  credential`,
      `${id}  packages/test-fixtures/b.png:1:1  image`,
    ]);
  });

  it('reads what is pushed, not what git replace shows instead', () => {
    commit({ 'b.md': `peer ${ADDRESS}` });
    write({ 'clean.md': 'fine' });
    git('replace', git('rev-parse', 'HEAD:b.md'), git('hash-object', '-w', 'clean.md'));
    expect(scanRefs('main')).toBe(1);
  });

  it('believes the remote, not the tracking refs, about what it has', () => {
    commit({ 'b.md': `peer ${ADDRESS}` });
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('update-ref', 'refs/remotes/archive/main', 'HEAD');
    expect(scanRefs('main')).toBe(1);
    git('push', '-q', remote, 'main:refs/pull/1/head');
    expect(scanRefs('main')).toBe(0);
  });

  it('reads more, not less, when the remote has commits that are not here', () => {
    commit({ 'b.md': 'x' });
    git('push', '-q', remote, 'main');
    git('reset', '-q', '--hard', 'HEAD~1');
    git('reflog', 'expire', '--expire=now', '--all');
    git('gc', '-q', '--prune=now');
    commit({ 'c.md': 'x' });
    expect(scanRefs('main')).toBe(0);
    expect(out).toContain('clean (2 new commits, 2 versions of files)');
  });

  it("answers 2, never clean, when it can't read what is pushed", () => {
    const blob = git('rev-parse', 'HEAD:a.md');
    for (const line of [
      `refs/heads/x ${'1'.repeat(40)} refs/heads/x ${ZERO}\n`, // no such object
      `refs/tags/x ${blob} refs/tags/x ${ZERO}\n`,
      'refs/heads/x\n',
    ]) {
      expect(mainPush([remote], root, line)).toBe(2);
    }
    const line = `x ${git('rev-parse', 'HEAD')} refs/heads/x ${ZERO}\n`;
    expect(mainPush([`${remote}-gone`], root, line)).toBe(2);
    expect(err).toContain('git ls-remote failed');
    expect(mainPush([], root, '')).toBe(2);
    expect(mainPush([''], root, '')).toBe(2);
    expect(out).toBe('');
  });
});

describe('main', () => {
  beforeEach(captureOutput);
  afterEach(() => vi.restoreAllMocks());

  it('rejects unknown arguments', () => {
    expect(main(['everything'], root)).toBe(2);
    expect(main(['dist', 'fixtures'], root)).toBe(2);
    expect(err).toContain('usage');
  });

  it('repo: scans the tracked files only', () => {
    git('init', '-q');
    write({ 'docs/a.md': 'http://<salon-address>/', 'notes.txt': 'peer 192.168.7.23' });
    git('add', 'docs/a.md');
    expect(main(['repo'], root)).toBe(0);
    expect(out).toContain('SEC-08 repo: clean (1 tracked files)');
  });

  it('repo: fails on a tracked household detail without printing it', () => {
    git('init', '-q');
    write({ 'docs/a.md': 'one\nssh root@192.168.7.23\nmail someone@mail.sec08-test.net\n' });
    git('add', '.');
    expect(main(['repo'], root)).toBe(1);
    expect(err).toContain('docs/a.md:2:10  private-address');
    expect(err).toContain('docs/a.md:3:6  email');
    expect(err).toContain('OD-12');
    expect(err).not.toContain('192.168.7.23');
    expect(err).not.toContain('sec08-test');
  });

  it('repo: needs a git work tree', () => {
    expect(main(['repo'], root)).toBe(2);
    expect(err).toContain('not a git work tree');
  });

  it('asks for a build when a part of it is missing', () => {
    expect(main([], root)).toBe(2);
    expect(err).toContain('dist/web is missing; run `pnpm build`');
    write({ 'dist/web/index.html': '<!doctype html><title>Salon</title>' });
    expect(main(['dist'], root)).toBe(2);
    expect(err).toContain('dist/android is missing; run `pnpm build`');
    write({ 'dist/android/index.html': '<!doctype html><title>Salon</title>' });
    expect(main(['dist'], root)).toBe(2);
    expect(err).toContain('dist/companion is missing; run `pnpm build`');
  });

  it('passes a clean build and clean fixtures', () => {
    write({
      'dist/web/index.html': '<!doctype html><title>Salon</title>',
      'dist/android/index.html': '<!doctype html><title>Salon</title>',
      'dist/companion/server.mjs': 'export {};',
      // The packages name their own home pages; they come from the lockfile, not from us.
      'dist/companion/node_modules/a/index.js': `// http://${PLANTED_HOST}/`,
      'packages/test-fixtures/a.json': '{"url":"provider.example"}',
    });
    expect(main([], root)).toBe(0);
    expect(main(['dist'], root)).toBe(0);
    expect(main(['fixtures'], root)).toBe(0);
    expect(out).toContain(
      'SEC-08: clean (dist/web, dist/android, dist/companion, packages/test-fixtures)',
    );
  });

  it('fails on a planted credential and a planted host without printing either', () => {
    write({
      'dist/web/assets/a.js': `fetch("http://${PLANTED_HOST}/")`,
      'dist/android/assets/a.js': `fetch("http://${PLANTED_HOST}/")`,
      'dist/companion/server.mjs': `fetch("http://${PLANTED_HOST}/")`,
      'packages/test-fixtures/xtream/a.json': `{"username":"${FAKE_USER}","password":"${FAKE_PASS}"}`,
    });
    expect(main([], root)).toBe(1);
    expect(err).toContain(`${join('dist', 'web', 'assets', 'a.js')}:1:8  host`);
    expect(err).toContain(`${join('dist', 'android', 'assets', 'a.js')}:1:8  host`);
    expect(err).toContain(`${join('dist', 'companion', 'server.mjs')}:1:8  host`);
    expect(err).toContain(
      `${join('packages', 'test-fixtures', 'xtream', 'a.json')}:1:2  credential`,
    );
    expect(err).not.toContain(PLANTED_HOST);
    expect(err).not.toContain(FAKE_USER);
    expect(err).not.toContain(FAKE_PASS);
    expect(main(['fixtures'], root)).toBe(1);
  });
});
