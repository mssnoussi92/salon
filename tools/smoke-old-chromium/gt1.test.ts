import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CdpClient } from './cdp.ts';
import { FakeKeyPage, type FakeKeyPageOptions } from './fake-key-page.ts';
import { checkKeys, chromeArgs, main, parseDevToolsActivePort, runGt1 } from './gt1.ts';
import type { DispatchKeyEventParams } from './keys.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A CDP client wired to a simulated browser that shows one key page. */
function simulatedBrowser(options: FakeKeyPageOptions = {}) {
  const page = new FakeKeyPage(options);
  const calls: string[] = [];
  const answer = (method: string, params: Record<string, unknown>): Record<string, unknown> => {
    switch (method) {
      case 'Target.createTarget':
        return { targetId: 'T1' };
      case 'Target.attachToTarget':
        return { sessionId: 'S1' };
      case 'Runtime.evaluate':
        return { result: { value: page.evaluate(String(params.expression)) } };
      case 'Input.dispatchKeyEvent':
        page.dispatch(params as unknown as DispatchKeyEventParams);
        return {};
      default:
        throw new Error(`unexpected ${method}`);
    }
  };
  const client: CdpClient = new CdpClient({
    send: (message) => {
      const { id, method, params } = JSON.parse(message) as {
        id: number;
        method: string;
        params: Record<string, unknown>;
      };
      calls.push(method);
      queueMicrotask(() => client.receive(JSON.stringify({ id, result: answer(method, params) })));
    },
    close: () => undefined,
  });
  return { client, calls };
}

describe('checkKeys (against a simulated browser)', () => {
  it('passes a Chromium 79 that delivers every key', async () => {
    const { client, calls } = simulatedBrowser();
    const results = await checkKeys(client, 'http://127.0.0.1:1/');
    expect(results.map((result) => [result.label, result.pass])).toEqual([
      ['navigator.userAgent is Chrome/79', true],
      ['ArrowUp', true],
      ['ArrowDown', true],
      ['ArrowLeft', true],
      ['ArrowRight', true],
      ['Enter', true],
      ['LG Back (461)', true],
      ['no CSP violation', true],
    ]);
    expect(calls.slice(0, 2)).toEqual(['Target.createTarget', 'Target.attachToTarget']);
    expect(calls.filter((method) => method === 'Input.dispatchKeyEvent')).toHaveLength(12);
  });

  it('fails another engine version', async () => {
    const { client } = simulatedBrowser({ userAgent: 'Mozilla/5.0 HeadlessChrome/80.0.1.0' });
    const [userAgent] = await checkKeys(client, 'http://127.0.0.1:1/');
    expect(userAgent).toMatchObject({ pass: false, detail: 'Mozilla/5.0 HeadlessChrome/80.0.1.0' });
  });

  it('fails keys that lose their keyup', async () => {
    const { client } = simulatedBrowser({ dropKeyUp: true });
    const results = await checkKeys(client, 'http://127.0.0.1:1/');
    expect(results.filter((result) => !result.pass).map((result) => result.label)).toEqual([
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Enter',
      'LG Back (461)',
    ]);
  });
});

describe('chromeArgs', () => {
  const args = chromeArgs('/tmp/profile');

  it('runs headless with remote debugging on a free local port and its own profile', () => {
    expect(args).toEqual(
      expect.arrayContaining([
        '--headless',
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
        '--user-data-dir=/tmp/profile',
      ]),
    );
    expect(args.at(-1)).toBe('about:blank');
  });

  it('turns off everything that would reach the network on its own', () => {
    for (const flag of [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-breakpad',
      '--disable-domain-reliability',
      '--safebrowsing-disable-auto-update',
      '--no-pings',
    ]) {
      expect(args).toContain(flag);
    }
  });

  it('needs --no-sandbox: the sandboxed GPU process crashes on the laptop (GZ-04)', () => {
    expect(args).toContain('--no-sandbox');
  });
});

describe('parseDevToolsActivePort', () => {
  it('builds the browser endpoint from the port and the path', () => {
    expect(parseDevToolsActivePort('38365\n/devtools/browser/ed4d94c9\n')).toBe(
      'ws://127.0.0.1:38365/devtools/browser/ed4d94c9',
    );
  });

  it('waits for a complete file', () => {
    expect(parseDevToolsActivePort('')).toBeUndefined();
    expect(parseDevToolsActivePort('38365')).toBeUndefined();
    expect(parseDevToolsActivePort('38365\n')).toBeUndefined();
    expect(parseDevToolsActivePort('x\n/devtools/browser/1')).toBeUndefined();
  });
});

describe('runGt1', () => {
  it('reports a browser that exits at start, with its last stderr lines, and cleans up', async () => {
    const before = readdirSync(tmpdir()).filter((name) => name.startsWith('salon-chromium79-'));
    // Node refuses Chromium's flags and exits at once: a stand-in for a browser that won't start.
    const error = await runGt1(process.execPath).then(
      () => undefined,
      (failure: unknown) => failure as Error,
    );
    expect(error?.message).toMatch(/^Chromium ended before DevTools was ready \(exit \d+\)/);
    expect(error?.message).toContain('browser stderr (last lines):');
    const after = readdirSync(tmpdir()).filter((name) => name.startsWith('salon-chromium79-'));
    expect(after).toEqual(before);
  });

  it('reports a binary that cannot be started', async () => {
    await expect(runGt1('/nonexistent/salon-test/chrome')).rejects.toThrow(
      /^Chromium ended before DevTools was ready \(spawn \/nonexistent\/salon-test\/chrome ENOENT\)/,
    );
  });
});

describe('main', () => {
  it('takes no arguments', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await expect(main(['--keep'])).resolves.toBe(2);
    expect(stderr).toHaveBeenCalledWith('usage: node tools/smoke-old-chromium/gt1.ts\n');
  });
});
