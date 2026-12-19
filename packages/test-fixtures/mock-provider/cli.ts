// `pnpm mock:provider`: the mock Xtream provider on a loopback port until Ctrl+C (QA-02).
//
//   pnpm mock:provider                          http://127.0.0.1:8899, account USER / PASS
//   pnpm mock:provider --port 0 --scenario slow --hold-ms 30000 --cors api-only
//
// It prints the address and nothing per request (no URL is ever printed).
import { parseArgs } from 'node:util';
import { FIXTURE_SCENARIOS, isFixtureScenario } from '../src/xtream/responder.ts';
import { CORS_MODES, parseConfigPatch } from './config.ts';
import {
  MOCK_DEFAULT_PORT,
  MOCK_HOSTS,
  startMockProvider,
  type MockHost,
  type MockProviderOptions,
} from './server.ts';
import { SECOND_STREAM_MODES } from './streams.ts';

export const USAGE = `usage: pnpm mock:provider [options]
  --port <n>             port on the loopback address (default ${MOCK_DEFAULT_PORT}; 0: any free port)
  --host <name>          ${MOCK_HOSTS.join(' | ')} (default 127.0.0.1)
  --scenario <name>      every request starts with this scenario: ${FIXTURE_SCENARIOS.join(', ')}
  --cors <mode>          ${CORS_MODES.join(' | ')} (default on)
  --second-stream <how>  ${SECOND_STREAM_MODES.join(' | ')} (default refuse-403)
  --max-connections <n>  streams the account may hold at once (default 1)
  --hold-ms <n>          how long a stream keeps its slot after its last request (default 0)
  --token-ttl-ms <n>     a token unused this long is refused (default 0: never)
  --redirect-host <h>    same | other: the 302 goes to the other loopback name (default same)
  --huge-mb <n>          size of the huge category in MiB (default 40)
Control API: GET /__mock/state, POST /__mock/use, /__mock/config, /__mock/reset (see server.ts).
`;

function integer(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new TypeError(`--${name} must be a whole number`);
  return Number(value);
}

/** The options for `startMockProvider`, or `help`. Throws a TypeError on a bad argument. */
export function parseCliArgs(args: readonly string[]): MockProviderOptions | 'help' {
  const { values } = parseArgs({
    args: [...args],
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      port: { type: 'string' },
      host: { type: 'string' },
      scenario: { type: 'string' },
      cors: { type: 'string' },
      'second-stream': { type: 'string' },
      'max-connections': { type: 'string' },
      'hold-ms': { type: 'string' },
      'token-ttl-ms': { type: 'string' },
      'redirect-host': { type: 'string' },
      'huge-mb': { type: 'string' },
    },
  });
  if (values.help === true) return 'help';
  const host = values.host ?? '127.0.0.1';
  if (!(MOCK_HOSTS as readonly string[]).includes(host)) {
    throw new TypeError(`--host must be one of ${MOCK_HOSTS.join(', ')}`);
  }
  const scenario = values.scenario;
  if (scenario !== undefined && !isFixtureScenario(scenario)) {
    throw new TypeError('--scenario: unknown scenario');
  }
  const config = parseConfigPatch(
    Object.fromEntries(
      Object.entries({
        cors: values.cors,
        secondStream: values['second-stream'],
        maxConnections: integer(values['max-connections'], 'max-connections'),
        holdMs: integer(values['hold-ms'], 'hold-ms'),
        tokenTtlMs: integer(values['token-ttl-ms'], 'token-ttl-ms'),
        redirectHost: values['redirect-host'],
      }).filter(([, value]) => value !== undefined),
    ),
  );
  const hugeMb = integer(values['huge-mb'], 'huge-mb');
  return {
    ...config,
    port: integer(values.port, 'port') ?? MOCK_DEFAULT_PORT,
    host: host as MockHost,
    ...(scenario === undefined ? {} : { scenario }),
    ...(hugeMb === undefined ? {} : { hugeMinBytes: hugeMb * 1024 * 1024 }),
  };
}

async function main(args: readonly string[]): Promise<number> {
  let options: MockProviderOptions | 'help';
  try {
    options = parseCliArgs(args);
  } catch (error) {
    process.stderr.write(`mock provider: ${(error as Error).message}\n${USAGE}`);
    return 2;
  }
  if (options === 'help') {
    process.stdout.write(USAGE);
    return 0;
  }
  const mock = await startMockProvider(options);
  process.stdout.write(
    `mock provider: ${mock.url} (account USER / PASS; state at ${mock.url}/__mock/state). ` +
      'Ctrl+C stops it.\n',
  );
  await new Promise<void>((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
  await mock.close();
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
