// Helpers of the companion's tests: a staging configuration with documentation addresses, the lines
// it logs, and requests as Caddy passes them on (loopback, X-Forwarded-For set to the client).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { createApp, type AppOptions } from './app.ts';
import type { BuildInfo } from './build-info.ts';
import { loadConfig } from './config.ts';

export const LAN_CLIENT = '192.0.2.50';
/** In 100.64.0.0/10 and nobody's device: Tailscale's own resolver, the same in every tailnet. */
export const TAILNET_CLIENT = '100.100.100.100';
export const OUTSIDER = '203.0.113.9';
export const LAN_HOST = '192.0.2.11:8080';

/** Stands for /var/lib/salon/<instance> and its key, in every companion a process of tests starts. */
const STATE = mkdtempSync(join(tmpdir(), 'salon-companion-state-'));
const KEY = join(STATE, 'index-hmac.key');
writeFileSync(KEY, Buffer.alloc(32, 7));
process.once('exit', () => {
  rmSync(STATE, { recursive: true, force: true });
});

/** What infra/render.sh writes to /etc/salon/staging.env, with RFC 5737 addresses. */
export const STAGING_ENV = {
  SALON_INSTANCE: 'staging',
  SALON_LISTEN_HOST: '127.0.0.1',
  SALON_LISTEN_PORT: '8788',
  SALON_LAN_CIDRS: '192.0.2.0/24',
  SALON_TAILNET_CIDRS: '100.64.0.0/10,fd7a:115c:a1e0::/48',
  SALON_ALLOWED_HOSTS: `${LAN_HOST},salon:8080,salon.tailnet.example:8080`,
  SALON_APP_ORIGINS: `http://${LAN_HOST},http://salon:8080,http://salon.tailnet.example:8080`,
  SALON_TRUSTED_PROXY: '127.0.0.1',
  SALON_INDEX_DIR: join(STATE, 'index'),
  SALON_INDEX_DISK_BUDGET_MB: '200',
  SALON_INDEX_HMAC_KEY_FILE: KEY,
} as const;

export const BUILD: BuildInfo = { version: '0.2.0', buildId: '20261221-1000-abcdef1' };

export interface TestApp {
  readonly app: FastifyInstance;
  readonly lines: string[];
  /** The request lines, parsed. */
  readonly requests: () => Record<string, unknown>[];
}

export async function testApp(options: Partial<AppOptions> = {}): Promise<TestApp> {
  const lines: string[] = [];
  const app = await createApp({
    config: loadConfig(STAGING_ENV),
    build: BUILD,
    log: { write: (line) => lines.push(line) },
    ...options,
  });
  return {
    app,
    lines,
    requests: () =>
      lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter(({ msg }) => msg === 'request'),
  };
}

export interface Ask extends Omit<InjectOptions, 'headers'> {
  /** The client's address, as Caddy writes it. */
  readonly from?: string;
  readonly headers?: Record<string, string>;
}

/** A request through Caddy: from a LAN client to the staging site unless the test says otherwise. */
export function ask(
  app: FastifyInstance,
  { from = LAN_CLIENT, headers = {}, ...rest }: Ask,
): Promise<LightMyRequestResponse> {
  return app.inject({
    remoteAddress: '127.0.0.1',
    headers: { host: LAN_HOST, 'x-forwarded-for': from, ...headers },
    ...rest,
  });
}
