// The browser's half of the fake (AND-01), with a stand-in for Playwright's `Page` that runs the two
// functions in this process, as text: they may use nothing of their file. The real browser: by hand,
// in the pull request.
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { createFakeSalonNative, installFakeSalonNative, type BrowserPage } from './index.ts';

interface Tab {
  readonly window: Record<string, unknown>;
  readonly page: BrowserPage;
  readonly open: () => void;
}
/** `frame`: a document inside another one. */
function tab(frame = false): Tab {
  const scripts: string[] = [];
  const window: Record<string, unknown> = {};
  window['self'] = window;
  window['top'] = frame ? {} : window;
  const callOf = (script: unknown, given: unknown): string =>
    `(${String(script)})(${JSON.stringify(given)})`;
  return {
    window,
    page: {
      exposeBinding(name, callback) {
        window[name] = (text: string) => Promise.resolve(callback({}, text));
        return Promise.resolve();
      },
      addInitScript(script, names) {
        scripts.push(callOf(script, names));
        return Promise.resolve();
      },
      evaluate(script, message) {
        runInNewContext(callOf(script, message), window);
        return Promise.resolve();
      },
    },
    open() {
      for (const script of scripts) runInNewContext(script, window);
    },
  };
}
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};
const HELLO = JSON.stringify({
  type: 'hello',
  id: 1,
  protocol: { oldest: 1, newest: 1 },
  buildId: 'b1',
});

describe('installFakeSalonNative', () => {
  it('gives the page its window.SalonNative, both ways', async () => {
    const app = createFakeSalonNative();
    const { window, page, open } = tab();
    await installFakeSalonNative(page, app);
    open();
    const heard = runInNewContext(
      `const heard = [];
       SalonNative.onmessage = ({ data }) => heard.push(JSON.parse(data).type);
       SalonNative.postMessage(${JSON.stringify(HELLO)});
       heard`,
      window,
    ) as string[];
    await settle();
    app.back();
    await settle();
    expect([...heard]).toEqual(['hello.ok', 'insets', 'back']);
  });

  it('gives a frame inside the page nothing', async () => {
    const { window, page, open } = tab(true);
    await installFakeSalonNative(page, createFakeSalonNative());
    open();
    expect(window['SalonNative']).toBeUndefined();
  });

  it('a page that can’t hear any more breaks nothing', async () => {
    const app = createFakeSalonNative();
    const { page } = tab();
    const closed: BrowserPage = { ...page, evaluate: () => Promise.reject(new Error('closed')) };
    await installFakeSalonNative(closed, app);
    app.say({ type: 'back' });
    await settle();
    expect(app.left).toBe(false);
  });
});
