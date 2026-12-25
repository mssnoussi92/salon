// Helpers of the companion's tests: a staging configuration with documentation addresses, the lines
// it logs, and requests as Caddy passes them on (loopback, X-Forwarded-For set to the client).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll } from 'vitest';
import { createApp, type AppOptions } from './app.ts';
import type { BuildInfo } from './build-info.ts';
import { loadConfig } from './config.ts';
import { LAN_CLIENT, LAN_HOST, stagingEnv } from './env.test-support.ts';

export { LAN_CLIENT, LAN_HOST };
/** In 100.64.0.0/10 and nobody's device: Tailscale's own resolver, the same in every tailnet. */
export const TAILNET_CLIENT = '100.100.100.100';
export const OUTSIDER = '203.0.113.9';

const state = mkdtempSync(join(tmpdir(), 'salon-companion-state-'));
afterAll(() => {
  rmSync(state, { recursive: true, force: true });
});
/** The same folder for every companion of a file of tests. */
export const STAGING_ENV = stagingEnv(state);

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

/**
 * A route's limit for the client that asked, and what is left of it. Where the limit is hundreds of
 * requests, a test reads it here and doesn't use it up; what the one too many gets is in app.test.ts.
 */
export const limitOf = ({ headers }: LightMyRequestResponse): [limit: number, left: number] => [
  Number(headers['x-ratelimit-limit']),
  Number(headers['x-ratelimit-remaining']),
];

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
