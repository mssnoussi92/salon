// The companion's settings, from the environment (CMP-01; docs/06 §3.5, §4.2). systemd reads them
// from /etc/salon/<instance>.env, which infra/render.sh writes; README.md lists the variables. None
// is a secret: two name the file that holds one. A wrong value stops the start: the error names the
// variable, never its value (it holds the household's addresses and tailnet name).
import { accessSync, constants, existsSync, mkdirSync, opendirSync, readFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import { isAbsolute } from 'node:path';

/** `dev` is the laptop (`pnpm companion:dev`); the server has the other two (ADR-0010 §1). */
const INSTANCES = ['prod', 'staging', 'dev'] as const;
type Instance = (typeof INSTANCES)[number];

export interface CompanionConfig {
  readonly instance: Instance;
  readonly listenHost: string;
  readonly listenPort: number;
  /** The proxy whose X-Forwarded-For names the client: Caddy, on loopback (ADR-0016 §1). */
  readonly trustedProxies: readonly string[];
  readonly lan: BlockList;
  readonly tailnet: BlockList;
  /** Lower case, `:80` removed: how a browser writes this channel's hosts (docs/06 §4.2). */
  readonly allowedHosts: ReadonlySet<string>;
  /** In the file's order: the LAN origin first, then the tailnet's short name and its aliases. */
  readonly appOrigins: readonly string[];
  /** The search indexes (CMP-03a): their folder, the room they may take, the key of their IDs. */
  readonly index: {
    readonly dir: string;
    readonly budgetBytes: number;
    readonly hmacKey: Buffer;
  };
  /** The film database (CMP-06): only with SALON_TMDB=1. Its key may still be missing. */
  readonly tmdb?: { readonly tokenFile: string };
}

export class ConfigError extends Error {
  constructor(problems: readonly string[]) {
    super(problems.join('; '));
    this.name = 'ConfigError';
  }
}

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

/** Whether the list holds this address. An IPv4 address written as IPv6 (`::ffff:…`) counts too. */
export function inNetworks(list: BlockList, address: string): boolean {
  const family = isIP(address);
  return family !== 0 && list.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

export function isLoopback(address: string): boolean {
  return inNetworks(LOOPBACK, address);
}

/** `Host` as compared: names are case-insensitive, and port 80 is the default of plain HTTP. */
export function normaliseHost(host: string): string {
  return host.toLowerCase().replace(/:80$/, '');
}

/** An allowlist this wide would let the internet in: a typo, not a household. */
const WIDEST_PREFIX = 8;

function parseNetworks(cidrs: readonly string[]): BlockList | undefined {
  const list = new BlockList();
  for (const cidr of cidrs) {
    const [address = '', length = '', ...rest] = cidr.split('/');
    const family = isIP(address);
    const prefix = /^\d{1,3}$/.test(length) ? Number(length) : -1;
    if (rest.length > 0 || family === 0) return undefined;
    if (prefix < WIDEST_PREFIX || prefix > (family === 6 ? 128 : 32)) return undefined;
    list.addSubnet(address, prefix, family === 6 ? 'ipv6' : 'ipv4');
  }
  return list;
}

/** Made at the first start: on the server, systemd makes only the folder around it (docs/06 §3.5). */
function openFolder(path: string): string | undefined {
  try {
    if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
    opendirSync(path).closeSync();
    accessSync(path, constants.W_OK);
    return path;
  } catch {
    return undefined;
  }
}

/** Runbook E2 makes keys of 32 bytes. `createHmac` takes an empty one, and anyone could sign too. */
const SHORTEST_KEY = 32;

function readKey(path: string): Buffer | undefined {
  try {
    const key = readFileSync(path);
    return key.length >= SHORTEST_KEY ? key : undefined;
  } catch {
    return undefined;
  }
}

/** Exactly an origin, `http://<host>[:<port>]`: what a browser sends in `Origin`. */
function isOrigin(text: string): boolean {
  return /^https?:\/\//.test(text) && URL.canParse(text) && new URL(text).origin === text;
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>): CompanionConfig {
  const problems: string[] = [];

  /** The value of a required variable as `parse` reads it; `fallback` keeps the types simple. */
  function read<T>(
    name: string,
    fallback: T,
    want: string,
    parse: (text: string) => T | undefined,
  ): T {
    const text = env[name]?.trim() ?? '';
    const value = text === '' ? undefined : parse(text);
    if (value !== undefined) return value;
    problems.push(text === '' ? `${name} is missing` : `${name} is not ${want}`);
    return fallback;
  }
  /** A comma-separated list with at least one entry, each of which passes `valid`. */
  function readList(name: string, want: string, valid: (entry: string) => boolean) {
    return read<readonly string[]>(name, [], want, (text) => {
      const entries = text
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '');
      return entries.length > 0 && entries.every(valid) ? entries : undefined;
    });
  }
  /** Absent, empty or 0: off, and the name of the key's file isn't read either. */
  function readTmdb(): Pick<CompanionConfig, 'tmdb'> {
    if ((env['SALON_TMDB']?.trim() ?? '') === '') return {};
    const on = read('SALON_TMDB', false, '0 or 1', (text) =>
      text === '1' ? true : text === '0' ? false : undefined,
    );
    if (!on) return {};
    const tokenFile = read('SALON_TMDB_TOKEN_FILE', '', 'the whole path of a file', (text) =>
      isAbsolute(text) ? text : undefined,
    );
    return { tmdb: { tokenFile } };
  }
  const readNetworks = (name: string) =>
    read(name, new BlockList(), 'a list of networks (a.b.c.d/len)', (text) =>
      parseNetworks(text.split(',').map((entry) => entry.trim())),
    );

  const config: CompanionConfig = {
    instance: read<Instance>('SALON_INSTANCE', 'dev', INSTANCES.join(' or '), (text) =>
      INSTANCES.find((name) => name === text),
    ),
    // Loopback only: X-Forwarded-For is believed because nothing but Caddy can connect.
    listenHost: read('SALON_LISTEN_HOST', '', 'a loopback address', (text) =>
      isLoopback(text) ? text : undefined,
    ),
    listenPort: read('SALON_LISTEN_PORT', 0, 'a port (0: any free one)', (text) =>
      /^\d{1,5}$/.test(text) && Number(text) <= 65_535 ? Number(text) : undefined,
    ),
    trustedProxies: readList('SALON_TRUSTED_PROXY', 'a list of loopback addresses', isLoopback),
    lan: readNetworks('SALON_LAN_CIDRS'),
    tailnet: readNetworks('SALON_TAILNET_CIDRS'),
    allowedHosts: new Set(
      readList('SALON_ALLOWED_HOSTS', 'a list of host[:port]', (entry) =>
        isOrigin(`http://${normaliseHost(entry)}`),
      ).map(normaliseHost),
    ),
    appOrigins: readList(
      'SALON_APP_ORIGINS',
      'a list of origins (http://<host>[:<port>])',
      isOrigin,
    ),
    index: {
      dir: read('SALON_INDEX_DIR', '', 'a folder this user can write in', openFolder),
      budgetBytes: read('SALON_INDEX_DISK_BUDGET_MB', 0, 'a number of MB, from 1', (text) =>
        /^[1-9]\d{0,5}$/.test(text) ? Number(text) * 1024 * 1024 : undefined,
      ),
      hmacKey: read(
        'SALON_INDEX_HMAC_KEY_FILE',
        Buffer.alloc(0),
        `a file this user can read, with a key of ${String(SHORTEST_KEY)} bytes or more`,
        readKey,
      ),
    },
    ...readTmdb(),
  };
  if (problems.length > 0) throw new ConfigError(problems);
  return config;
}
