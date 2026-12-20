// `pnpm mock:provider`: the mock Xtream provider on a loopback port until Ctrl+C (QA-02).
//
//   pnpm mock:provider                          http://127.0.0.1:8899, account USER / PASS
//   pnpm mock:provider --port 0 --scenario slow --hold-ms 30000 --cors api-only
//   pnpm mock:provider --catalogue b            account b's catalogue alone, account USER2 / PASS2
//   pnpm mock:provider --accounts a,b,c         three accounts on 8899, 8900, 8901 (QA-02b)
//
// It prints each address and account, and nothing per request (no URL is ever printed).
import { parseArgs } from 'node:util';
import {
  MOCK_ACCOUNT_CATALOGUES,
  MOCK_CATALOGUES,
  isMockCatalogueName,
  type MockCatalogueName,
} from '../accounts/catalogues.ts';
import { FIXTURE_SCENARIOS, isFixtureScenario } from '../src/xtream/responder.ts';
import { CORS_MODES, parseConfigPatch } from './config.ts';
import {
  MOCK_DEFAULT_PORT,
  MOCK_HOSTS,
  MOCK_PROVIDER_CATALOGUES,
  isMockProviderCatalogue,
  startMockAccounts,
  startMockProvider,
  type MockHost,
  type MockProvider,
  type MockProviderOptions,
} from './server.ts';
import { SECOND_STREAM_MODES } from './streams.ts';

export const USAGE = `usage: pnpm mock:provider [options]
  --port <n>             port on the loopback address (default ${MOCK_DEFAULT_PORT}; 0: any free port)
  --host <name>          ${MOCK_HOSTS.join(' | ')} (default 127.0.0.1)
  --catalogue <name>     ${MOCK_PROVIDER_CATALOGUES.join(' | ')} (default standard): what it serves;
                         a, b, c are the several-accounts catalogues, each with its own account
  --accounts <list>      one mock per account catalogue, e.g. a,b,c, on --port, --port + 1, …
                         (every other option applies to each)
  --scenario <name>      every request starts with this scenario: ${FIXTURE_SCENARIOS.join(', ')}
  --cors <mode>          ${CORS_MODES.join(' | ')} (default on)
  --second-stream <how>  ${SECOND_STREAM_MODES.join(' | ')} (default refuse-403)
  --max-connections <n>  streams the account may hold at once (default 1)
  --hold-ms <n>          how long a stream keeps its slot after its last request (default 0)
  --token-ttl-ms <n>     a token unused this long is refused (default 0: never)
  --redirect-host <h>    same | other: the 302 goes to the other loopback name (default same)
  --huge-mb <n>          size of the huge category in MiB (default 40)
Control API: GET /__mock/state, POST /__mock/use, /__mock/config, /__mock/reset (see server.ts),
on each mock's own port. Several accounts: see mock-provider/README.md.
`;

/** What the command line asks for: one mock's options, and with `--accounts` one per catalogue. */
export type CliOptions = MockProviderOptions & {
  readonly accounts?: readonly MockCatalogueName[];
};

function integer(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new TypeError(`--${name} must be a whole number`);
  return Number(value);
}

/** `a,b,c`: each account catalogue once. */
function accountList(value: string): MockCatalogueName[] {
  const names = value.split(',').map((name) => name.trim());
  if (!names.every(isMockCatalogueName) || new Set(names).size !== names.length) {
    throw new TypeError(`--accounts takes ${MOCK_CATALOGUES.join(', ')}, each once, with commas`);
  }
  return names;
}

/** The options for `startMockProvider`, or `help`. Throws a TypeError on a bad argument. */
export function parseCliArgs(args: readonly string[]): CliOptions | 'help' {
  const { values } = parseArgs({
    args: [...args],
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      port: { type: 'string' },
      host: { type: 'string' },
      catalogue: { type: 'string' },
      accounts: { type: 'string' },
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
  const catalogue = values.catalogue;
  if (catalogue !== undefined && !isMockProviderCatalogue(catalogue)) {
    throw new TypeError(`--catalogue must be one of ${MOCK_PROVIDER_CATALOGUES.join(', ')}`);
  }
  if (catalogue !== undefined && values.accounts !== undefined) {
    throw new TypeError('give --catalogue or --accounts, not both');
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
    ...(catalogue === undefined ? {} : { catalogue }),
    ...(values.accounts === undefined ? {} : { accounts: accountList(values.accounts) }),
  };
}

/** The line printed for one mock: its address, catalogue and placeholder account. */
export function describeMock(
  mock: Pick<MockProvider, 'url' | 'catalogue' | 'credentials'>,
): string {
  const { username, password } = mock.credentials;
  const label =
    mock.catalogue === 'standard' ? '' : ` "${MOCK_ACCOUNT_CATALOGUES[mock.catalogue].label}"`;
  return (
    `mock provider: ${mock.url} (catalogue ${mock.catalogue}${label}, account ${username} / ` +
    `${password}; state at ${mock.url}/__mock/state)\n`
  );
}

async function main(args: readonly string[]): Promise<number> {
  let options: CliOptions | 'help';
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
  const { accounts, ...one } = options;
  const mocks =
    accounts === undefined
      ? [await startMockProvider(one)]
      : await startMockAccounts(accounts, one);
  for (const mock of mocks) process.stdout.write(describeMock(mock));
  process.stdout.write('Ctrl+C stops it.\n');
  await new Promise<void>((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
  await Promise.all(mocks.map((mock) => mock.close()));
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
