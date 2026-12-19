import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { PAGE_CSP, PAGE_EXPRESSIONS, PAGE_HTML, PAGE_SCRIPT, startKeyPage } from './key-page.ts';

describe('the key page server', () => {
  it('serves the page and its script on 127.0.0.1 with the CSP, and nothing else', async () => {
    const page = await startKeyPage();
    try {
      expect(page.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);

      const html = await fetch(page.url);
      expect(html.status).toBe(200);
      expect(html.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(html.headers.get('content-security-policy')).toBe(PAGE_CSP);
      expect(await html.text()).toBe(PAGE_HTML);

      const script = await fetch(new URL('/keys.js', page.url));
      expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
      expect(await script.text()).toBe(PAGE_SCRIPT);

      const missing = await fetch(new URL('/favicon.ico', page.url));
      expect(missing.status).toBe(404);
      await missing.text();
      const post = await fetch(page.url, { method: 'POST' });
      expect(post.status).toBe(404);
      await post.text();
    } finally {
      await page.close();
    }
    await expect(fetch(page.url)).rejects.toThrow();
  });

  it('has no inline script, only script-src self (03 §7.3)', () => {
    expect(PAGE_HTML).toContain('<script src="/keys.js"></script>');
    expect(PAGE_HTML.match(/<script/g)).toHaveLength(1);
    expect(PAGE_HTML).not.toContain('style=');
    expect(PAGE_CSP).toContain("default-src 'none'");
    expect(PAGE_CSP).toContain("script-src 'self'");
  });
});

/** Runs the page script against a minimal window and returns it. */
function runPageScript() {
  const listeners = new Map<string, (event: unknown) => void>();
  const documentListeners = new Map<string, () => void>();
  const window: Record<string, unknown> = {
    addEventListener: (type: string, listener: (event: unknown) => void, capture: boolean) => {
      expect(capture).toBe(true);
      listeners.set(type, listener);
    },
  };
  const document = {
    addEventListener: (type: string, listener: () => void) => documentListeners.set(type, listener),
  };
  runInNewContext(PAGE_SCRIPT, { window, document });
  return { window, listeners, documentListeners };
}

describe('the key page script', () => {
  it('records keydown and keyup, counts CSP violations and says it is ready', () => {
    const { window, listeners, documentListeners } = runPageScript();
    expect(window.__salonKeyPageReady).toBe(true);
    expect([...listeners.keys()]).toEqual(['keydown', 'keyup']);

    const event = { key: '', code: '', keyCode: 461, which: 461, isTrusted: true };
    listeners.get('keydown')?.({ type: 'keydown', ...event });
    listeners.get('keyup')?.({ type: 'keyup', ...event, key: undefined });
    expect(window.__salonKeyLog).toEqual([
      { type: 'keydown', ...event },
      { type: 'keyup', ...event, key: 'undefined' },
    ]);

    documentListeners.get('securitypolicyviolation')?.();
    expect(window.__salonCspViolations).toBe(1);
  });

  it('empties the log when the check takes it', () => {
    const { window, listeners } = runPageScript();
    listeners.get('keydown')?.({
      type: 'keydown',
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      isTrusted: true,
    });
    const taken: unknown = runInNewContext(PAGE_EXPRESSIONS.takeLog, { window });
    expect(taken).toHaveLength(1);
    expect(window.__salonKeyLog).toEqual([]);
  });
});
