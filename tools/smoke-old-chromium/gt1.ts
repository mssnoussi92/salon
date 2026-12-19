// GT-1 (GZ-04; docs/04 §9.2): the Chromium 79 snapshot runs headless and accepts CDP
// `Input.dispatchKeyEvent`. Launches the pinned build with remote debugging, opens the local key
// page through raw CDP, sends the D-pad, Enter and the LG Back key (461), and checks that the page
// saw each one with the right key and keyCode and that navigator.userAgent says Chrome/79.
//
//   node tools/smoke-old-chromium/gt1.ts      (or: pnpm smoke:old-chromium)
//
// The first run downloads the snapshot (~124 MB) into ~/.cache/salon/chromium-79/. Nightly only
// (QA-05 grows it into the self-test); it is not part of `pnpm verify`. Exit 0 PASS, 1 FAIL, 2 error.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectCdp, evaluate, type CdpClient } from './cdp.ts';
import { PAGE_EXPRESSIONS, startKeyPage } from './key-page.ts';
import { DPAD_KEYS, LG_BACK, checkPress, chromeMajor, parseKeyLog, pressParams } from './keys.ts';
import { formatReport, tildify, type CheckResult } from './report.ts';
import { CHROMIUM_79, ensureSnapshot } from './snapshot.ts';

export const TITLE = 'GT-1 (Chromium 79 headless, keys over CDP)';

/**
 * Headless, remote debugging on a free port, and nothing that phones home: a 2019 browser only
 * ever loads our 127.0.0.1 page. `--no-sandbox`: on the laptop (Linux Mint 22.3) Chromium 79's
 * sandboxed GPU process crashes until the browser quits, and with only `--disable-gpu-sandbox` the
 * sandboxed renderer never answers `Runtime.evaluate` (docs/qa/tooling-checks.md, GT-1).
 */
export function chromeArgs(profileDir: string): string[] {
  return [
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--disable-translate',
    '--disable-breakpad',
    '--disable-client-side-phishing-detection',
    '--disable-domain-reliability',
    '--safebrowsing-disable-auto-update',
    '--metrics-recording-only',
    '--no-pings',
    'about:blank',
  ];
}

/** The browser endpoint from Chromium's `DevToolsActivePort` file (port, then path). */
export function parseDevToolsActivePort(text: string): string | undefined {
  const [port, path] = text.split('\n').map((line) => line.trim());
  if (
    port === undefined ||
    !/^\d+$/.test(port) ||
    path === undefined ||
    !path.startsWith('/devtools/')
  ) {
    return undefined;
  }
  return `ws://127.0.0.1:${port}${path}`;
}

/** A started browser process: why it ended (if it did), its last stderr, and how to stop it. */
interface BrowserProcess {
  ended(): string | undefined;
  stderr(): string;
  /** Waits for the process to exit and close its stderr, killing it after 3 s. Idempotent. */
  stop(): Promise<void>;
}

function launch(chrome: string, args: readonly string[]): BrowserProcess {
  const child: ChildProcess = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let ended: string | undefined;
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-2_000);
  });
  const closed = new Promise<void>((resolve) => {
    child.once('close', (code: number | null, signal: string | null) => {
      ended ??= `exit ${code ?? signal ?? '?'}`;
      resolve();
    });
    child.once('error', (error) => {
      ended ??= error.message;
      resolve();
    });
  });
  // An unref'd timer: once the browser has closed, nothing waits for the rest of it.
  const within = (ms: number) =>
    Promise.race([closed.then(() => true), sleep(ms, false, { ref: false })]);
  return {
    ended: () => ended,
    stderr: () => stderr,
    stop: async () => {
      if (ended !== undefined || (await within(3_000))) return;
      child.kill('SIGKILL');
      await within(3_000);
    },
  };
}

async function waitForEndpoint(
  profileDir: string,
  browser: BrowserProcess,
  timeoutMs: number,
): Promise<string> {
  const file = join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ended = browser.ended();
    if (ended !== undefined) throw new Error(`Chromium ended before DevTools was ready (${ended})`);
    const endpoint = existsSync(file)
      ? parseDevToolsActivePort(readFileSync(file, 'utf8'))
      : undefined;
    if (endpoint !== undefined) return endpoint;
    await sleep(100);
  }
  throw new Error(`no DevToolsActivePort within ${timeoutMs} ms`);
}

async function waitForPage(cdp: CdpClient, sessionId: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await evaluate(cdp, sessionId, PAGE_EXPRESSIONS.ready)) === true) return;
    await sleep(100);
  }
  throw new Error(`the key page wasn't ready within ${timeoutMs} ms`);
}

/** The checks, once the browser is up: open the page, then user agent, each key, no CSP violation. */
export async function checkKeys(cdp: CdpClient, pageUrl: string): Promise<CheckResult[]> {
  const targetId = String((await cdp.send('Target.createTarget', { url: pageUrl })).targetId);
  const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const sessionId = String(attached.sessionId);
  await waitForPage(cdp, sessionId, 10_000);

  const userAgent = String(await evaluate(cdp, sessionId, PAGE_EXPRESSIONS.userAgent));
  const results: CheckResult[] = [
    {
      label: 'navigator.userAgent is Chrome/79',
      pass: chromeMajor(userAgent) === 79,
      detail: userAgent,
    },
  ];
  for (const spec of [...DPAD_KEYS, LG_BACK]) {
    for (const params of pressParams(spec)) {
      await cdp.send('Input.dispatchKeyEvent', params, sessionId);
    }
    results.push(
      checkPress(spec, parseKeyLog(await evaluate(cdp, sessionId, PAGE_EXPRESSIONS.takeLog))),
    );
  }
  const violations = await evaluate(cdp, sessionId, PAGE_EXPRESSIONS.cspViolations);
  results.push({
    label: 'no CSP violation',
    pass: violations === 0,
    detail: `${String(violations)} violation(s)`,
  });
  return results;
}

/** Runs GT-1 against the browser binary at `chrome`; returns the report. */
export async function runGt1(chrome: string): Promise<{ pass: boolean; text: string }> {
  const page = await startKeyPage();
  const profileDir = mkdtempSync(join(tmpdir(), 'salon-chromium79-'));
  const browser = launch(chrome, chromeArgs(profileDir));
  let cdp: CdpClient | undefined;
  try {
    cdp = await connectCdp(await waitForEndpoint(profileDir, browser, 20_000));
    const version = await cdp.send('Browser.getVersion');
    const header = `  browser   ${String(version.product)} (CDP ${String(version.protocolVersion)})\n`;
    const report = formatReport(TITLE, await checkKeys(cdp, page.url));
    await cdp.send('Browser.close').catch(() => undefined);
    return { pass: report.pass, text: header + report.text };
  } catch (error) {
    cdp?.close();
    await browser.stop();
    const stderr = browser.stderr().trim();
    const tail = stderr === '' ? '' : `\n  browser stderr (last lines):\n${stderr}`;
    throw new Error(`${(error as Error).message}${tail}`, { cause: error });
  } finally {
    cdp?.close();
    await browser.stop();
    rmSync(profileDir, { recursive: true, force: true });
    await page.close();
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  if (argv.length > 0) {
    process.stderr.write('usage: node tools/smoke-old-chromium/gt1.ts\n');
    return 2;
  }
  process.stdout.write(`${TITLE}\n`);
  try {
    const chrome = await ensureSnapshot({ log: (line) => process.stdout.write(`  ${line}\n`) });
    process.stdout.write(
      `  binary    ${tildify(chrome)}\n  snapshot  Chromium ${CHROMIUM_79.version}, r${CHROMIUM_79.revision}, sha256 ${CHROMIUM_79.sha256}\n`,
    );
    const report = await runGt1(chrome);
    process.stdout.write(report.text);
    return report.pass ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${TITLE} ERROR: ${(error as Error).message}\n`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
