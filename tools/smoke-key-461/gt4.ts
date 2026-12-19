// GT-4 (GZ-04; docs/04 §6.5, §9.2): Playwright's CDP key path delivers keyCode 461 (the LG Back
// key) to the page. In Playwright's own Chromium it checks, on the local key page:
//   1. page.keyboard: the D-pad and Enter arrive (how the remote helper sends them);
//   2. page.keyboard has no key name that produces 461 (INFO);
//   3. a CDP session's Input.dispatchKeyEvent({ windowsVirtualKeyCode: 461 }) arrives as a trusted
//      keydown and keyup with keyCode 461, bare and with key "GoBack"; this is the GT-4 criterion;
//   4. the fallback, a synthetic KeyboardEvent, and what it lacks (INFO).
//
//   node tools/smoke-key-461/gt4.ts      (or: pnpm smoke:key-461)
//
// Needs Playwright's Chromium (`pnpm exec playwright install chromium`, toolchain-lock "Laptop
// setup"). Not part of `pnpm verify`. Exit 0 PASS, 1 FAIL, 2 error.
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { PAGE_EXPRESSIONS, startKeyPage, type KeyPage } from '../smoke-old-chromium/key-page.ts';
import {
  DPAD_KEYS,
  LG_BACK,
  LG_BACK_GO_BACK,
  checkPress,
  parseKeyLog,
  pressParams,
  type DispatchKeyEventParams,
  type KeyLogEntry,
} from '../smoke-old-chromium/keys.ts';
import { formatReport, type CheckResult } from '../smoke-old-chromium/report.ts';

export const TITLE = 'GT-4 (Playwright delivers keyCode 461)';

/** Names a remote helper might try for Back; Playwright's US keyboard layout knows none of them. */
export const BACK_KEY_NAMES = ['GoBack', 'BrowserBack', 'Unidentified'] as const;

/**
 * The fallback 04 §6.5 names, as page code: a synthetic keydown carrying keyCode 461 through the
 * legacy `keyCode`/`which` init members (Chromium honours them). Returns the page's log.
 */
export const SYNTHETIC_461 = `(function () {
  window.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'GoBack', keyCode: 461, which: 461, bubbles: true, cancelable: true
  }));
  return window.__salonKeyLog.splice(0, window.__salonKeyLog.length);
})()`;

/** What page.keyboard did with each Back key name: refused ("Unknown key"), or the events it sent. */
export function keyboardBackResult(
  outcomes: ReadonlyMap<string, KeyLogEntry[] | Error>,
): CheckResult {
  const parts = [...outcomes].map(([name, outcome]) =>
    outcome instanceof Error
      ? `${name}: refused (${outcome.message.split('\n')[0] ?? ''})`
      : `${name}: sent keyCode ${outcome.map((entry) => entry.keyCode).join('/') || 'nothing'}`,
  );
  const any461 = [...outcomes.values()].some(
    (outcome) => !(outcome instanceof Error) && outcome.some((entry) => entry.keyCode === 461),
  );
  return {
    label: 'page.keyboard can name keyCode 461',
    pass: any461,
    info: true,
    detail: `${any461 ? 'yes' : 'no'}; ${parts.join('; ')}`,
  };
}

/** The synthetic fallback, recorded with its limits (it is never a real key). */
export function syntheticResult(log: readonly KeyLogEntry[]): CheckResult {
  const entry = log[0];
  const seen =
    entry === undefined
      ? 'the page saw nothing'
      : `the page saw keydown key=${JSON.stringify(entry.key)} keyCode=${entry.keyCode} isTrusted=${String(entry.isTrusted)}`;
  return {
    label: 'fallback: synthetic KeyboardEvent with keyCode 461',
    pass: entry?.keyCode === 461,
    info: true,
    detail: `${seen}; a script-made event: no browser default action, a keyup only if the test sends one too, and isTrusted tells it apart`,
  };
}

/** The part of a Playwright `Page` the checks use (a fake in the unit tests). */
export interface KeyCheckPage {
  readonly keyboard: { press(key: string): Promise<void> };
  evaluate(expression: string): Promise<unknown>;
}

/** The part of a Playwright `CDPSession` the checks use. */
export interface KeySession {
  send(method: 'Input.dispatchKeyEvent', params: DispatchKeyEventParams): Promise<unknown>;
  detach(): Promise<void>;
}

async function takeLog(page: KeyCheckPage): Promise<KeyLogEntry[]> {
  return parseKeyLog(await page.evaluate(PAGE_EXPRESSIONS.takeLog));
}

/** Every GT-4 check on a loaded key page, in order. `openSession` opens a CDP session on it. */
export async function runChecks(
  page: KeyCheckPage,
  openSession: () => Promise<KeySession>,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const spec of DPAD_KEYS) {
    await page.keyboard.press(spec.key);
    const result = checkPress(spec, await takeLog(page));
    results.push({ ...result, label: `page.keyboard ${result.label}` });
  }

  const outcomes = new Map<string, KeyLogEntry[] | Error>();
  for (const name of BACK_KEY_NAMES) {
    try {
      await page.keyboard.press(name);
      outcomes.set(name, await takeLog(page));
    } catch (error) {
      outcomes.set(name, error as Error);
    }
  }
  results.push(keyboardBackResult(outcomes));

  const session = await openSession();
  for (const spec of [LG_BACK, LG_BACK_GO_BACK]) {
    for (const params of pressParams(spec)) await session.send('Input.dispatchKeyEvent', params);
    const result = checkPress(spec, await takeLog(page));
    results.push({ ...result, label: `CDP Input.dispatchKeyEvent ${result.label}` });
  }
  await session.detach();

  results.push(syntheticResult(parseKeyLog(await page.evaluate(SYNTHETIC_461))));
  const violations = await page.evaluate(PAGE_EXPRESSIONS.cspViolations);
  results.push({
    label: 'no CSP violation',
    pass: violations === 0,
    detail: `${String(violations)} violation(s)`,
  });
  return results;
}

/**
 * Runs GT-4 in Playwright's headless Chromium; returns the report. The browser starts first, so a
 * missing browser (no `playwright install` yet) fails before the key page opens a port; once both
 * run, `finally` closes them even if one close throws, and the process can end.
 */
export async function runGt4(): Promise<{ pass: boolean; text: string }> {
  const browser = await chromium.launch({ headless: true });
  let server: KeyPage | undefined;
  try {
    server = await startKeyPage();
    const page = await browser.newPage();
    await page.goto(server.url);
    await page.waitForFunction(PAGE_EXPRESSIONS.ready);
    const userAgent = String(await page.evaluate(PAGE_EXPRESSIONS.userAgent));
    const { version } = createRequire(import.meta.url)('playwright/package.json') as {
      version: string;
    };
    const header = `  playwright ${version}, browser ${browser.version()}\n  user agent ${userAgent}\n`;
    const report = formatReport(
      TITLE,
      await runChecks(page, () => page.context().newCDPSession(page)),
    );
    return { pass: report.pass, text: header + report.text };
  } finally {
    try {
      await browser.close();
    } finally {
      await server?.close();
    }
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  if (argv.length > 0) {
    process.stderr.write('usage: node tools/smoke-key-461/gt4.ts\n');
    return 2;
  }
  process.stdout.write(`${TITLE}\n`);
  try {
    const report = await runGt4();
    process.stdout.write(report.text);
    return report.pass ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${TITLE} ERROR: ${(error as Error).message}\n`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
