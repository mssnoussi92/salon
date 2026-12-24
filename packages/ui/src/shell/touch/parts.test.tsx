// The touch stage and the arch window's picture come in chunks of their own; one that didn't load is
// asked for again the next time (CHORE-SHELL-17). Each test has its own copy of the modules, with the
// chunk's import refused once. In the build a chunk's stylesheet can fail too, and goes past a handler
// on the `import()` itself: eslint.config.js refuses that shape. Placeholders only.
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppContext } from '../types.ts';

const STAGE = './touch-stage.tsx';
const PICTURE = './window-picture.tsx';

let asked = 0;
/** The chunk's import: the first one fails. */
function refuseOnce(chunk: string, exports: object): void {
  vi.doMock(chunk, () => {
    asked += 1;
    if (asked === 1) throw new Error('not loaded');
    return exports;
  });
}

beforeEach(() => {
  asked = 0;
  vi.resetModules();
});
afterEach(() => {
  vi.doUnmock(STAGE);
  vi.doUnmock(PICTURE);
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('the stage: one load for the page, asked for again after it failed', async () => {
  const TitleLine = (): null => null;
  refuseOnce(STAGE, { TitleLine });
  const { loadTouchStage, touchStage } = await import('./entry.ts');
  const [one, two] = [loadTouchStage(), loadTouchStage()];
  expect(two).toBe(one);
  await expect(one).rejects.toThrow();
  expect(touchStage.get()).toBeNull();
  await Promise.all([loadTouchStage(), loadTouchStage()]);
  expect(touchStage.get()?.TitleLine).toBe(TitleLine);
  await loadTouchStage();
  expect(asked).toBe(2);
});

it('the window: flat, with its words, when its picture’s chunk fails; the next one asks again', async () => {
  // A phone held upright: no query matches.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  refuseOnce(PICTURE, { WindowPictureView: () => <i>picture</i> });
  // The copies of this test's own window: its hooks and its context.
  const { h, render } = await import('preact');
  const { act } = await import('preact/test-utils');
  const { AppContextProvider } = await import('../context.ts');
  const { Window } = await import('./window.tsx');
  const app = { ui: { mode: writable('touch') } } as unknown as AppContext;
  const words = async (): Promise<string> => {
    const host = document.createElement('div');
    document.body.append(host);
    const picture = { kind: 'ornament', seed: 'Long Way' } as const;
    const node = h(Window, { size: 'home', picture }, 'The Long Way');
    await act(() => render(h(AppContextProvider, { value: app }, node), host));
    await vi.dynamicImportSettled();
    await act(() => undefined);
    return host.textContent ?? '';
  };
  expect(await words()).toBe('The Long Way');
  expect(await words()).toBe('pictureThe Long Way');
  // There now: the next window has it in its first render.
  expect(await words()).toBe('pictureThe Long Way');
  expect(asked).toBe(2);
});
