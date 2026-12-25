import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError, inNetworks, loadConfig, normaliseHost } from './config.ts';
import { STAGING_ENV, TAILNET_CLIENT } from './test-support.ts';

/** The message of the ConfigError these variables give; any other result fails the test. */
function refusal(env: Record<string, string>): string {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  throw new Error('loadConfig took it');
}

describe('loadConfig', () => {
  it('reads what infra/render.sh writes for an instance', () => {
    const config = loadConfig(STAGING_ENV);
    expect(config).toMatchObject({
      instance: 'staging',
      listenHost: '127.0.0.1',
      listenPort: 8788,
      trustedProxies: ['127.0.0.1'],
      appOrigins: [
        'http://192.0.2.11:8080',
        'http://salon:8080',
        'http://salon.tailnet.example:8080',
      ],
    });
    expect([...config.allowedHosts]).toEqual([
      '192.0.2.11:8080',
      'salon:8080',
      'salon.tailnet.example:8080',
    ]);
    expect(inNetworks(config.lan, '192.0.2.200')).toBe(true);
    expect(inNetworks(config.lan, TAILNET_CLIENT)).toBe(false);
    expect(inNetworks(config.tailnet, TAILNET_CLIENT)).toBe(true);
    expect(inNetworks(config.tailnet, '100.63.255.255')).toBe(false);
    expect(inNetworks(config.tailnet, '100.128.0.0')).toBe(false);
    expect(inNetworks(config.tailnet, 'fd7a:115c:a1e0:ab12::1')).toBe(true);
    expect(inNetworks(config.tailnet, 'fd7b::1')).toBe(false);
  });

  it('writes hosts as browsers send them: lower case, no :80', () => {
    const { allowedHosts } = loadConfig({
      ...STAGING_ENV,
      SALON_ALLOWED_HOSTS: '192.0.2.11, Salon:80 ,',
    });
    expect([...allowedHosts]).toEqual(['192.0.2.11', 'salon']);
    expect(normaliseHost('SALON:8080')).toBe('salon:8080');
  });

  it('names every missing variable at once', () => {
    expect(refusal({}).split('; ').sort()).toEqual(
      Object.keys(STAGING_ENV)
        .map((name) => `${name} is missing`)
        .sort(),
    );
  });

  it.each([
    ['SALON_INSTANCE', 'production', 'prod or staging or dev'],
    // Anything else could be reached past Caddy, with an X-Forwarded-For of the client's own.
    ['SALON_LISTEN_HOST', '0.0.0.0', 'a loopback address'],
    ['SALON_LISTEN_HOST', '192.0.2.11', 'a loopback address'],
    ['SALON_LISTEN_PORT', '99999', 'a port'],
    ['SALON_LISTEN_PORT', 'http', 'a port'],
    ['SALON_TRUSTED_PROXY', '192.0.2.1', 'a list of loopback addresses'],
    ['SALON_LAN_CIDRS', '192.0.2.0', 'a list of networks'],
    ['SALON_LAN_CIDRS', '192.0.2.0/33', 'a list of networks'],
    ['SALON_LAN_CIDRS', '0.0.0.0/0', 'a list of networks'],
    ['SALON_LAN_CIDRS', '192.0.2.0/24,', 'a list of networks'],
    ['SALON_TAILNET_CIDRS', '::/0', 'a list of networks'],
    ['SALON_ALLOWED_HOSTS', 'http://salon', 'a list of host[:port]'],
    ['SALON_ALLOWED_HOSTS', 'salon/path', 'a list of host[:port]'],
    ['SALON_ALLOWED_HOSTS', ',', 'a list of host[:port]'],
    ['SALON_APP_ORIGINS', 'http://salon/', 'a list of origins'],
    ['SALON_APP_ORIGINS', 'http://salon:80', 'a list of origins'],
    ['SALON_APP_ORIGINS', 'null', 'a list of origins'],
  ])('refuses %s=%s without printing the value', (name, value, want) => {
    const message = refusal({ ...STAGING_ENV, [name]: value });
    expect(message).toContain(`${name} is not ${want}`);
    expect(message.split('; ')).toHaveLength(1);
    // Up to four letters ("http", "::/0") may be in the message itself.
    expect(value.length > 4 && message.includes(value)).toBe(false);
  });
});

describe('the settings of the search indexes (CMP-03a, M16)', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'salon-config-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  const withIndex = (name: string, value: string) =>
    refusal({ ...STAGING_ENV, [`SALON_INDEX_${name}`]: value });
  const NO_FOLDER = 'SALON_INDEX_DIR is not a folder this user can write in';
  const NO_KEY =
    'SALON_INDEX_HMAC_KEY_FILE is not a file this user can read, with a key of 32 bytes or more';

  it('gives the folder, which it makes, the budget in bytes and the key', () => {
    const dir = join(folder, 'index');
    const { index } = loadConfig({ ...STAGING_ENV, SALON_INDEX_DIR: dir });
    const hmacKey = readFileSync(STAGING_ENV.SALON_INDEX_HMAC_KEY_FILE);
    expect(index).toEqual({ dir, budgetBytes: 200 * 1024 * 1024, hmacKey });
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    // One that is there stays as it is.
    writeFileSync(join(dir, 'a file'), '');
    loadConfig({ ...STAGING_ENV, SALON_INDEX_DIR: dir });
    expect(readdirSync(dir)).toEqual(['a file']);
  });

  it('refuses a folder with none around it, and one that is a file', () => {
    expect(withIndex('DIR', join(folder, 'none', 'index'))).toBe(NO_FOLDER);
    writeFileSync(join(folder, 'file'), '');
    expect(withIndex('DIR', join(folder, 'file'))).toBe(NO_FOLDER);
  });

  // A process that may write everywhere has no such folder.
  it.skipIf(process.getuid?.() === 0)('refuses a folder it cannot write in', () => {
    const dir = join(folder, 'index');
    mkdirSync(dir);
    chmodSync(dir, 0o500);
    expect(withIndex('DIR', dir)).toBe(NO_FOLDER);
  });

  it.each(['0', '-1', '1.5', '200 MB', '1e3', '0200'])('refuses a budget of %s', (budget) => {
    expect(withIndex('DISK_BUDGET_MB', budget)).toMatch(
      /^SALON_INDEX_DISK_BUDGET_MB is not a number of MB, from 1$/,
    );
  });

  it('refuses no key, an empty one and a short one, and takes one of 32 bytes', () => {
    const file = join(folder, 'index-hmac.key');
    expect(withIndex('HMAC_KEY_FILE', file)).toBe(NO_KEY);
    expect(withIndex('HMAC_KEY_FILE', folder)).toBe(NO_KEY);
    for (const length of [0, 1, 31]) {
      writeFileSync(file, Buffer.alloc(length, 1));
      expect(withIndex('HMAC_KEY_FILE', file), String(length)).toBe(NO_KEY);
    }
    writeFileSync(file, Buffer.alloc(32, 1));
    const { index } = loadConfig({ ...STAGING_ENV, SALON_INDEX_HMAC_KEY_FILE: file });
    expect(index.hmacKey).toHaveLength(32);
  });
});

describe('the film database (CMP-06)', () => {
  const FILE = '/etc/salon/secrets/staging/tmdb.token';
  const withTmdb = (more: Record<string, string>) => ({ ...STAGING_ENV, ...more });

  it.each([
    ['absent', {}],
    ['empty', { SALON_TMDB: '', SALON_TMDB_TOKEN_FILE: FILE }],
    ['0', { SALON_TMDB: '0', SALON_TMDB_TOKEN_FILE: 'not a path' }],
  ])('is off when SALON_TMDB is %s, as before it was there', (_name, more) => {
    expect(loadConfig(withTmdb(more))).not.toHaveProperty('tmdb');
  });

  it('is on with 1, whether or not the key is there', () => {
    const { tmdb } = loadConfig(withTmdb({ SALON_TMDB: '1', SALON_TMDB_TOKEN_FILE: FILE }));
    expect(tmdb).toEqual({ tokenFile: FILE });
  });

  it('refuses another switch, and 1 without the name of the file', () => {
    expect(refusal(withTmdb({ SALON_TMDB: 'yes' }))).toBe('SALON_TMDB is not 0 or 1');
    expect(refusal(withTmdb({ SALON_TMDB: '1' }))).toBe('SALON_TMDB_TOKEN_FILE is missing');
    // A key put there by mistake isn't printed.
    expect(refusal(withTmdb({ SALON_TMDB: '1', SALON_TMDB_TOKEN_FILE: 'a.key.here' }))).toBe(
      'SALON_TMDB_TOKEN_FILE is not the whole path of a file',
    );
  });
});

describe('inNetworks', () => {
  it('takes an IPv4 address written as IPv6, and refuses what is not an address', () => {
    const { lan } = loadConfig(STAGING_ENV);
    expect(inNetworks(lan, '::ffff:192.0.2.7')).toBe(true);
    expect(inNetworks(lan, '::ffff:203.0.113.7')).toBe(false);
    for (const text of ['', 'unknown', '192.0.2.7:1234', '192.0.2.7, 192.0.2.8']) {
      expect(inNetworks(lan, text)).toBe(false);
    }
  });
});
