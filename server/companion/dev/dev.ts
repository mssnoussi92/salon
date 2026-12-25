// `pnpm companion:dev`: the built web app and the companion on this laptop, joined as Caddy joins
// them on the server, for the screens that need `/api/*` (CMP-01; README.md, "On the laptop").
//
//   pnpm build:test && pnpm companion:dev     http://127.0.0.1:4180 and http://localhost:4180
//   pnpm companion:dev --no-companion         /api/* answers 404, as on a server without one
//
// The two addresses are two origins with separate storage: one plays the TV, the other the phone.
// The companion runs from source, in this process. The pages get the server's CSP, read from the
// Caddyfile. Loopback only, and nothing is logged about a request but the companion's own lines.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { LogSink } from '../src/log.ts';
import { start, type RunningCompanion } from '../src/start.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const CADDYFILE = join(REPO, 'infra/ct/salon/etc/caddy/Caddyfile');
const LOOPBACK = '127.0.0.1';
export const DEFAULT_PORT = 4180;

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

export interface DevOptions {
  /** 0: any free port. */
  readonly port: number;
  /** A web build: index.html, version.json, assets/. */
  readonly dir: string;
  readonly companion: boolean;
  readonly log: LogSink;
}

export interface DevServer {
  /** The page's two addresses. */
  readonly origins: readonly [string, string];
  close(): Promise<void>;
}

/** The app's CSP as the server sends it (03 §7.3), so a page that breaks it breaks here too. */
export function appCsp(caddyfile: string): string {
  const csp = /^\s*header @app Content-Security-Policy "([^"]+)"$/m.exec(caddyfile)?.[1];
  if (csp === undefined) throw new Error('no @app Content-Security-Policy in the Caddyfile');
  return csp;
}

/** What the server's env file holds, for this page's own two origins and a folder of its own. */
function companionEnv(port: number, state: string): Record<string, string> {
  const key = join(state, 'index-hmac.key');
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  const hosts = [`${LOOPBACK}:${String(port)}`, `localhost:${String(port)}`];
  return {
    SALON_INSTANCE: 'dev',
    SALON_LISTEN_HOST: LOOPBACK,
    SALON_LISTEN_PORT: '0',
    // Loopback stands for the LAN, so 127.0.0.1 is the `lan` origin and localhost the `tailnet` one.
    SALON_LAN_CIDRS: '127.0.0.0/8',
    SALON_TAILNET_CIDRS: '100.64.0.0/10',
    SALON_ALLOWED_HOSTS: hosts.join(','),
    SALON_APP_ORIGINS: hosts.map((host) => `http://${host}`).join(','),
    SALON_TRUSTED_PROXY: LOOPBACK,
    SALON_INDEX_DIR: join(state, 'index'),
    SALON_INDEX_DISK_BUDGET_MB: '200',
    SALON_INDEX_HMAC_KEY_FILE: key,
  };
}

/** The file a path names, as Caddy maps it: `/r/<buildId>/…` and `/…` are both this one build. */
function fileFor(dir: string, path: string): string | undefined {
  let name: string;
  try {
    name = decodeURIComponent(path.replace(/^\/r\/[^/]+\//, '/'));
  } catch {
    return undefined;
  }
  const file = resolve(dir, `.${name === '/' ? '/index.html' : name}`);
  if (!file.startsWith(resolve(dir) + sep)) return undefined;
  return existsSync(file) && statSync(file).isFile() ? file : undefined;
}

/** `/api/*` to the companion, with the headers Caddy sets. */
function proxy(incoming: IncomingMessage, answer: ServerResponse, port: number): void {
  const upstream = request(
    {
      host: LOOPBACK,
      port,
      method: incoming.method,
      path: incoming.url,
      headers: {
        ...incoming.headers,
        'x-forwarded-for': incoming.socket.remoteAddress,
        'x-forwarded-host': incoming.headers.host,
        'x-forwarded-proto': 'http',
      },
    },
    (from) => {
      // What these say is of its own connection, which it keeps longer than this server does its: a
      // device that was told so could ask on one that is just being closed. Caddy leaves them out too.
      delete from.headers.connection;
      delete from.headers['keep-alive'];
      answer.writeHead(from.statusCode ?? 502, from.headers);
      from.pipe(answer);
    },
  );
  upstream.on('error', () => {
    if (!answer.headersSent) answer.writeHead(502);
    answer.end();
  });
  incoming.pipe(upstream);
}

export async function startDev({ port, dir, companion, log }: DevOptions): Promise<DevServer> {
  const csp = appCsp(readFileSync(CADDYFILE, 'utf8'));
  let api: RunningCompanion | undefined;
  /** The search indexes, for as long as this runs. */
  let state: string | undefined;

  const server = createServer((incoming, answer) => {
    const path = (incoming.url ?? '/').replace(/[?#].*$/, '');
    answer.setHeader('Content-Security-Policy', csp);
    answer.setHeader('Referrer-Policy', 'no-referrer');
    answer.setHeader('X-Content-Type-Options', 'nosniff');
    if (companion && path.startsWith('/api/')) {
      // Until the companion listens, what Caddy says: a 404 would mean that there is none.
      if (api === undefined) answer.writeHead(502).end();
      else proxy(incoming, answer, api.port);
      return;
    }
    const file = fileFor(dir, path);
    if (file === undefined) {
      answer.writeHead(404).end();
      return;
    }
    answer.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    answer.setHeader('Cache-Control', 'no-cache');
    answer.end(readFileSync(file));
  });
  await new Promise<void>((done, failed) => {
    server.once('error', failed);
    server.listen(port, LOOPBACK, done);
  });
  const bound = (server.address() as AddressInfo).port;
  if (companion) {
    state = mkdtempSync(join(tmpdir(), 'salon-companion-dev-'));
    api = await start({
      env: companionEnv(bound, state),
      log,
      versionFile: new URL('./version.json', import.meta.url), // none: the build is `dev`
    });
  }
  return {
    origins: [`http://${LOOPBACK}:${String(bound)}`, `http://localhost:${String(bound)}`],
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await api?.close();
      if (state !== undefined) rmSync(state, { recursive: true, force: true });
    },
  };
}

export async function main(args: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      port: { type: 'string', default: String(DEFAULT_PORT) },
      dir: { type: 'string', default: join(REPO, 'dist/web') },
      'no-companion': { type: 'boolean', default: false },
    },
  });
  if (!existsSync(join(values.dir, 'index.html'))) {
    process.stderr.write('companion:dev: no web build here; run `pnpm build:test` first\n');
    return 1;
  }
  const companion = !values['no-companion'];
  const dev = await startDev({
    port: Number(values.port),
    dir: values.dir,
    companion,
    log: process.stdout,
  });
  const stop = () => void dev.close().then(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  process.stdout.write(
    `Salon on ${dev.origins.join(' and ')} (two origins, separate storage)\n` +
      `/api/* ${companion ? 'goes to the companion, from source' : 'answers 404'}. ` +
      `Stop with Ctrl+C or kill ${String(process.pid)}.\n`,
  );
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
