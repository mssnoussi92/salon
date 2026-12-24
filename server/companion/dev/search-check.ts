// `pnpm build:test && pnpm companion:search` (CORE-16): Search in a real browser, before it has a
// screen. The test build's data worker under the server's CSP, the companion of `companion:dev`, and
// the mock provider with its three accounts, all on loopback: the first is in use, the second is slow,
// the third refuses the companion's build. It prints how long each text took, and exits 1 when the
// cards aren't the right ones. What it checks in more detail, on every pull request: ./search.test.ts.
//
//   pnpm companion:search --slower 6     the page's thread slowed six times, about a TV's
import { spawn, type ChildProcess } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build } from 'rolldown';
import { startDev } from './dev.ts';
import type { Asked } from './search-page.ts';

const repo = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const WEB = repo('dist/web');
const FRENCH = 'film etrange';
const ARABIC = 'قناه مثال الاولي';
/** The film's copy in the third account is of a category that names a country, not a language. */
const FILM = 'Example Le Film Étrange';
const CHANNEL = 'AR: قناة مثال الأولى HD';

interface Login {
  readonly baseUrl: string;
  readonly username: string;
  readonly password: string;
}

/** `pnpm mock:provider --accounts a,b,c`, on free ports. */
async function startAccounts(): Promise<{
  readonly child: ChildProcess;
  readonly logins: Login[];
}> {
  const cli = repo('packages/test-fixtures/mock-provider/cli.ts');
  const child = spawn(process.execPath, [cli, '--accounts', 'a,b,c', '--port', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  // Also when the check itself is stopped.
  process.once('exit', () => child.kill());
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1));
  let said = '';
  for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
    said += String(chunk);
    const lines = said.matchAll(/^mock provider: (http:\S+) .*account (\S+) \/ (\S+);/gm);
    const logins = [...lines].map(([, baseUrl = '', username = '', password = '']) => ({
      ...{ baseUrl, username, password },
    }));
    if (logins.length === 3) return { child, logins };
  }
  throw new Error('the mock provider did not start');
}

const tell = async ({ baseUrl }: Login, scenario: string, options: object): Promise<void> => {
  const body = JSON.stringify({ scenario, options });
  const { ok } = await fetch(`${baseUrl}/__mock/use`, { method: 'POST', body });
  if (!ok) throw new Error('the mock provider refused a scenario');
};

/** The test build with the check's own page in it. */
async function pageIn(dir: string): Promise<string> {
  cpSync(WEB, dir, { recursive: true });
  await build({
    input: fileURLToPath(new URL('./search-page.ts', import.meta.url)),
    output: { file: join(dir, 'search-page.js'), format: 'iife' },
    logLevel: 'warn',
  });
  writeFileSync(
    join(dir, 'search-page.html'),
    '<!doctype html><title>Salon</title><script src="/search-page.js"></script>',
  );
  const worker = readdirSync(join(dir, 'assets')).find((name) => /^data-worker.*\.js$/.test(name));
  if (worker === undefined) throw new Error('no data worker in dist/web');
  return `/assets/${worker}`;
}

async function check(slower: number): Promise<boolean> {
  const undo: (() => unknown)[] = [];
  try {
    const dir = mkdtempSync(join(tmpdir(), 'salon-search-'));
    undo.push(() => {
      rmSync(dir, { recursive: true, force: true });
    });
    const worker = await pageIn(dir);
    const { child, logins } = await startAccounts();
    undo.push(() => child.kill());
    const dev = await startDev({ port: 0, dir, companion: true, log: { write: () => true } });
    let isUp = true;
    const stopCompanion = async (): Promise<void> => {
      if (isUp) await dev.close();
      isUp = false;
    };
    undo.push(stopCompanion);
    const browser = await chromium.launch();
    undo.push(() => browser.close());
    const page = await browser.newPage();
    const broken: string[] = [];
    page.on('pageerror', ({ name }) => broken.push(name));
    page.on('console', (line) => {
      if (/Content Security Policy/.test(line.text())) broken.push('CSP');
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slower });
    await page.goto(`${dev.origins[0]}/search-page.html`);
    const call = <T>(name: string, ...given: unknown[]): Promise<T> =>
      page.evaluate(`salonSearch.${name}(...${JSON.stringify(given)})`);

    let isRight = true;
    const ask = async (when: string, text: string, cards: readonly string[]): Promise<void> => {
      const got = await call<Asked>('ask', text);
      const isSame = JSON.stringify(got.cards) === JSON.stringify(cards);
      isRight &&= isSame;
      const times = `first ${String(got.firstMs)} ms, all ${String(got.allMs)} ms`;
      const what = isSame ? '' : `  WRONG: ${JSON.stringify(got.cards)}`;
      process.stdout.write(`${when}: ${times}; line ${got.line}${what}\n`);
    };

    await call('start', worker, logins);
    await call('openFilms', 1, 'French');
    await call('openFilms', 2, 'France');
    const [, slow, refused] = logins as [Login, Login, Login];
    await tell(slow, 'ok', { route: 'get_vod_streams', latencyMs: 8_000, times: 1 });
    await tell(refused, 'refused-login', { route: 'api' });
    await call('open');
    await call('builds', 'rest', 'running', 'waiting');
    await ask('French, one index of three', FRENCH, [`${FILM} 1 2`, `${FILM} 3`]);
    await call('builds', 'rest', 'rest', 'gave-up');
    await ask('Arabic, two indexes and one refused', ARABIC, [`${CHANNEL} 1 2`]);
    await ask('French, the same', FRENCH, [`${FILM} 1 2`, `${FILM} 3`]);
    await stopCompanion();
    // Nobody has opened an Arabic category on this device.
    await ask('Arabic, the companion just gone', ARABIC, []);
    await ask('French, without it', FRENCH, ['EXAMPLE LE FILM ETRANGE 2018 2', `${FILM} 3`]);
    if (broken.length > 0) process.stdout.write(`the page: ${broken.join(', ')}\n`);
    return isRight && broken.length === 0;
  } finally {
    for (const one of undo.reverse()) await one();
  }
}

const mode = (): unknown => {
  const file = join(WEB, 'version.json');
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as { mode?: unknown }).mode
    : '';
};
const { values } = parseArgs({ options: { slower: { type: 'string', default: '1' } } });
if (mode() === 'test') {
  process.exitCode = (await check(Number(values.slower))) ? 0 : 1;
} else {
  process.stderr.write('companion:search: no test build here; run `pnpm build:test` first\n');
  process.exitCode = 1;
}
