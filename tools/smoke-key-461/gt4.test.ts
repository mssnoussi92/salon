import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeKeyPage } from '../smoke-old-chromium/fake-key-page.ts';
import { PAGE_EXPRESSIONS } from '../smoke-old-chromium/key-page.ts';
import { DPAD_KEYS, pressParams, type KeyLogEntry } from '../smoke-old-chromium/keys.ts';
import {
  BACK_KEY_NAMES,
  SYNTHETIC_461,
  keyboardBackResult,
  main,
  runChecks,
  syntheticResult,
  type KeyCheckPage,
  type KeySession,
} from './gt4.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A simulated Playwright page: page.keyboard knows the D-pad and Enter and refuses other names,
 * as Playwright 1.65.1's US layout does; the synthetic fallback logs an untrusted keydown.
 */
function simulatedPage(options: { cdpDeliversKeys?: boolean } = {}) {
  const fake = new FakeKeyPage({ userAgent: 'HeadlessChrome/159.0.8154.6' });
  let detached = false;
  const page: KeyCheckPage = {
    keyboard: {
      press: (name) => {
        const spec = DPAD_KEYS.find((candidate) => candidate.key === name);
        if (spec === undefined)
          return Promise.reject(new Error(`keyboard.press: Unknown key: "${name}"`));
        for (const params of pressParams(spec)) fake.dispatch(params);
        return Promise.resolve();
      },
    },
    evaluate: (expression) => {
      if (expression !== SYNTHETIC_461) return Promise.resolve(fake.evaluate(expression));
      fake.log.push({
        type: 'keydown',
        key: 'GoBack',
        code: '',
        keyCode: 461,
        which: 461,
        isTrusted: false,
      });
      return Promise.resolve(fake.evaluate(PAGE_EXPRESSIONS.takeLog));
    },
  };
  const session: KeySession = {
    send: (_method, params) => {
      if (options.cdpDeliversKeys !== false) fake.dispatch(params);
      return Promise.resolve({});
    },
    detach: () => {
      detached = true;
      return Promise.resolve();
    },
  };
  return { page, openSession: () => Promise.resolve(session), isDetached: () => detached };
}

describe('runChecks (against a simulated Playwright page)', () => {
  it('passes when the CDP session delivers 461, and records the INFO lines', async () => {
    const { page, openSession, isDetached } = simulatedPage();
    const results = await runChecks(page, openSession);
    expect(
      results.map((result) => [result.label, result.info === true ? 'INFO' : result.pass]),
    ).toEqual([
      ['page.keyboard ArrowUp', true],
      ['page.keyboard ArrowDown', true],
      ['page.keyboard ArrowLeft', true],
      ['page.keyboard ArrowRight', true],
      ['page.keyboard Enter', true],
      ['page.keyboard can name keyCode 461', 'INFO'],
      ['CDP Input.dispatchKeyEvent LG Back (461)', true],
      ['CDP Input.dispatchKeyEvent LG Back (461) with key "GoBack"', true],
      ['fallback: synthetic KeyboardEvent with keyCode 461', 'INFO'],
      ['no CSP violation', true],
    ]);
    expect(isDetached()).toBe(true);
  });

  it('fails when the CDP key path delivers nothing', async () => {
    const { page, openSession } = simulatedPage({ cdpDeliversKeys: false });
    const results = await runChecks(page, openSession);
    const cdp = results.filter((result) => result.label.startsWith('CDP '));
    expect(cdp.map((result) => [result.pass, result.detail])).toEqual([
      [false, 'no keydown event; no keyup event'],
      [false, 'no keydown event; no keyup event'],
    ]);
  });
});

const BACK_DOWN: KeyLogEntry = {
  type: 'keydown',
  key: 'GoBack',
  code: '',
  keyCode: 461,
  which: 461,
  isTrusted: false,
};

describe('keyboardBackResult', () => {
  it('records that page.keyboard refused every Back name (INFO, never the verdict)', () => {
    const outcomes = new Map(
      BACK_KEY_NAMES.map((name) => [
        name,
        new Error(`keyboard.press: Unknown key: "${name}"\nmore`),
      ]),
    );
    expect(keyboardBackResult(outcomes)).toEqual({
      label: 'page.keyboard can name keyCode 461',
      pass: false,
      info: true,
      detail:
        'no; GoBack: refused (keyboard.press: Unknown key: "GoBack"); BrowserBack: refused (keyboard.press: Unknown key: "BrowserBack"); Unidentified: refused (keyboard.press: Unknown key: "Unidentified")',
    });
  });

  it('notices a Playwright that learns a name for 461', () => {
    const result = keyboardBackResult(
      new Map<string, KeyLogEntry[] | Error>([
        ['GoBack', [BACK_DOWN, { ...BACK_DOWN, type: 'keyup' }]],
        ['BrowserBack', [{ ...BACK_DOWN, keyCode: 166 }]],
        ['Unidentified', []],
      ]),
    );
    expect(result.pass).toBe(true);
    expect(result.detail).toBe(
      'yes; GoBack: sent keyCode 461/461; BrowserBack: sent keyCode 166; Unidentified: sent keyCode nothing',
    );
  });
});

describe('syntheticResult', () => {
  it('records what the page saw and the limits of a script-made event', () => {
    const result = syntheticResult([BACK_DOWN]);
    expect(result).toMatchObject({ pass: true, info: true });
    expect(result.detail).toContain(
      'the page saw keydown key="GoBack" keyCode=461 isTrusted=false',
    );
    expect(result.detail).toContain('isTrusted tells it apart');
  });

  it('records a page that saw nothing', () => {
    expect(syntheticResult([])).toMatchObject({ pass: false, info: true });
    expect(syntheticResult([]).detail).toMatch(/^the page saw nothing;/);
  });
});

describe('SYNTHETIC_461', () => {
  it('dispatches one keydown with the legacy keyCode and which members, then takes the log', () => {
    const dispatched: { type: string; init: Record<string, unknown> }[] = [];
    class KeyboardEvent {
      constructor(type: string, init: Record<string, unknown>) {
        dispatched.push({ type, init });
      }
    }
    const window = { __salonKeyLog: ['entry'], dispatchEvent: () => true };
    const log: unknown = runInNewContext(SYNTHETIC_461, { window, KeyboardEvent });
    expect(dispatched).toEqual([
      {
        type: 'keydown',
        init: { key: 'GoBack', keyCode: 461, which: 461, bubbles: true, cancelable: true },
      },
    ]);
    expect(log).toEqual(['entry']);
    expect(window.__salonKeyLog).toEqual([]);
  });
});

describe('main', () => {
  it('takes no arguments', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await expect(main(['--headed'])).resolves.toBe(2);
    expect(stderr).toHaveBeenCalledWith('usage: node tools/smoke-key-461/gt4.ts\n');
  });
});

describe("runGt4 without Playwright's browser", () => {
  // Playwright reads PLAYWRIGHT_BROWSERS_PATH when it is first imported, so this runs `main` in a
  // child Node with an empty browsers folder (a clean clone before `playwright install`).
  const script = `import { main } from ${JSON.stringify(new URL('./gt4.ts', import.meta.url).href)};
const code = await main([]);
process.stdout.write('ACTIVE ' + JSON.stringify(process.getActiveResourcesInfo()) + '\\n');
process.exitCode = code;`;

  it('fails fast with exit 2, closes the key page and lets the process end', () => {
    const browsers = mkdtempSync(join(tmpdir(), 'salon-gt4-no-browser-'));
    try {
      const run = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
        encoding: 'utf8',
        env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsers },
        timeout: 20_000,
      });
      // Not killed by the timeout: nothing (no key page server) kept the process alive.
      expect(run.signal).toBeNull();
      expect(run.status).toBe(2);
      expect(run.stderr).toContain(
        "GT-4 (Playwright delivers keyCode 461) ERROR: browserType.launch: Executable doesn't exist",
      );
      const active: unknown = JSON.parse(/^ACTIVE (.*)$/m.exec(run.stdout)?.[1] ?? 'null');
      expect(Array.isArray(active)).toBe(true);
      expect(active).not.toContain('TCPServerWrap');
    } finally {
      rmSync(browsers, { recursive: true, force: true });
    }
  });
});
