// The UI mode on the web, in happy-dom (US-15; NAV-13; 05 §3.1; 03 §5.2, §5.3): the owner's
// devices through PLT-03's user-agent table and the main pointer, `?ui=` kept for the tab's
// session, and the Settings choice stored as a `Setting` record in salon-library with its copy in
// `salon.boot`. The library is the real one on the in-memory storage, opened as the root opens it
// (the eviction canary writes `salon.boot`). User agents are the browsers' public formats.
import { BOOT_MARKER_KEY, createLogger, type BootStorage } from '@salon/core/app';
import { detectDevice } from '@salon/core/capabilities';
import { AppFailure, type AppError } from '@salon/core/domain';
import { LAUNCHER_UA_TOKEN } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { device, NOW, type Device } from './accounts.test-support.ts';
import { openAccountStorage } from './accounts.ts';
import {
  connectUiModeSetting,
  SESSION_UI_MODE_KEY,
  startUiMode,
  UI_MODE_SETTING,
  type UiModePage,
} from './ui-mode.ts';

/** Chrome on an Android phone (its reduced user agent), the Fold 4 folded. */
const ANDROID_PHONE =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
/** Chrome on a large Android screen, the Fold 4 unfolded: no `Mobile`. */
const ANDROID_TABLET =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
/** Chrome on Linux: the laptop, and the desktop site Chrome on a phone may ask for. */
const DESKTOP_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const LG_BROWSER =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager';
const LAUNCHER = `Mozilla/5.0 (Linux; Android 11; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 ${LAUNCHER_UA_TOKEN}`;
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

/** sessionStorage as a Map; `broken` makes the lookup throw (storage switched off). */
function sessionStore() {
  const items = new Map<string, string>();
  const state = { broken: false };
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  const lookup = () => {
    if (state.broken) throw new Error('storage switched off');
    return storage;
  };
  return { items, state, lookup };
}

type Session = ReturnType<typeof sessionStore>;

const NO_BOOT: BootStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

interface PageOptions {
  readonly search?: string;
  /** `(pointer: coarse)`; undefined: the page has no `matchMedia`. */
  readonly coarse?: boolean | 'throws';
  readonly session?: Session;
  readonly boot?: BootStorage;
}

function page(options: PageOptions = {}): UiModePage {
  const { coarse } = options;
  return {
    search: options.search ?? '',
    ...(coarse === undefined
      ? {}
      : {
          matchMedia: (query: string) => {
            if (coarse === 'throws') throw new Error('no media queries');
            return { matches: query === '(pointer: coarse)' && coarse };
          },
        }),
    session: (options.session ?? sessionStore()).lookup,
    boot: options.boot ?? NO_BOOT,
  };
}

/** The UI mode at start for a user agent, the root's step 2. */
const start = (userAgent: string, options: PageOptions = {}) =>
  startUiMode(page(options), detectDevice({ userAgent }));

describe('the owner’s devices: the user-agent table, then the main pointer (US-15 AC1)', () => {
  it.each([
    ['the Fold 4 folded, Chrome', ANDROID_PHONE, true, 'touch'],
    ['the Fold 4 unfolded, Chrome’s large-screen user agent', ANDROID_TABLET, true, 'touch'],
    ['the Fold 4 with Chrome’s desktop site', DESKTOP_CHROME, true, 'touch'],
    ['the laptop, Chrome and a touchpad', DESKTOP_CHROME, false, 'desktop'],
    ['the LG browser, its Magic Remote a pointer', LG_BROWSER, false, 'tv'],
    ['the CHiQ through the launcher', LAUNCHER, true, 'tv'],
    ['an iPhone', IPHONE, true, 'touch'],
  ] as const)('%s: %s', (_name, userAgent, coarse, mode) => {
    const ui = start(userAgent, { coarse });
    expect(ui.state.get()).toMatchObject({ mode, detected: mode, source: 'auto' });
    expect(ui.state.get().lowEffects).toBe(mode === 'tv');
  });

  it('a page without the pointer query, or whose query throws, has the table’s hint', () => {
    expect(start(ANDROID_PHONE).mode.get()).toBe('touch');
    expect(start(DESKTOP_CHROME).mode.get()).toBe('desktop');
    expect(start(DESKTOP_CHROME, { coarse: 'throws' }).mode.get()).toBe('desktop');
  });
});

describe('?ui= is kept for the tab’s session (US-15 AC2; 05 §5.7)', () => {
  it('?ui=tv wins, a load without it keeps it, ?ui=auto forgets it', () => {
    const session = sessionStore();
    const laptop = (search: string) => start(DESKTOP_CHROME, { coarse: false, search, session });

    expect(laptop('?ui=tv').state.get()).toMatchObject({ mode: 'tv', source: 'url' });
    expect(session.items.get(SESSION_UI_MODE_KEY)).toBe('tv');
    expect(laptop('').state.get()).toMatchObject({ mode: 'tv', source: 'url' });
    expect(laptop('?lang=pseudo').mode.get()).toBe('tv');

    expect(laptop('?ui=auto').state.get()).toMatchObject({ mode: 'desktop', source: 'auto' });
    expect(session.items.has(SESSION_UI_MODE_KEY)).toBe(false);
    expect(laptop('').mode.get()).toBe('desktop');
  });

  it('a value that isn’t a mode is ignored: the session’s mode, else the device’s', () => {
    const session = sessionStore();
    expect(start(ANDROID_PHONE, { coarse: true, search: '?ui=phone', session }).mode.get()).toBe(
      'touch',
    );
    session.items.set(SESSION_UI_MODE_KEY, 'desktop');
    expect(start(ANDROID_PHONE, { coarse: true, search: '?ui=TV', session }).mode.get()).toBe(
      'desktop',
    );
    session.items.set(SESSION_UI_MODE_KEY, 'phone');
    expect(start(ANDROID_PHONE, { coarse: true, session }).mode.get()).toBe('touch');
  });

  it('without sessionStorage this load’s ?ui= still applies, for this load only', () => {
    const session = sessionStore();
    session.state.broken = true;
    expect(start(DESKTOP_CHROME, { search: '?ui=touch', session }).mode.get()).toBe('touch');
    expect(start(DESKTOP_CHROME, { session }).mode.get()).toBe('desktop');
  });
});

/**
 * One start of the root's steps 2 and 4 on `on`: the UI mode, then the library. `opened` runs
 * between the library's opening and the UI mode's read of it.
 */
async function startOn(on: Device, options: PageOptions = {}, opened = (): void => undefined) {
  const log = createLogger({ thread: 'main', clock: on.clock });
  const ui = start(DESKTOP_CHROME, { coarse: false, boot: on.boot, ...options });
  const before = ui.state.get();
  const stored = await openAccountStorage({
    storage: on.memory,
    boot: on.boot,
    clock: on.clock,
    log,
    randomBytes: () => new Uint8Array(16).fill(7),
  });
  if (stored === undefined) throw new Error('the library did not open');
  opened();
  await connectUiModeSetting(ui, { db: stored.db, boot: on.boot, clock: on.clock, log });
  return { ui, before, log, db: stored.db };
}

const marker = (on: Device): Record<string, unknown> =>
  JSON.parse(on.boot.items.get(BOOT_MARKER_KEY) ?? 'null') as Record<string, unknown>;

const settings = (on: Device) => on.memory.rows('salon-library', 'settings');

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(caught instanceof AppFailure)) throw new Error('expected an AppFailure');
  return caught.error;
}

describe('the Settings choice: a Setting record, copied into salon.boot (03 §5.2, §5.3)', () => {
  it('is stored in both; the next start has it before the library opens (US-15 AC2)', async () => {
    const on = device();
    const first = await startOn(on);
    expect(first.ui.state.get()).toMatchObject({ mode: 'desktop', setting: 'auto' });

    await first.ui.choose('tv');
    expect(settings(on)).toEqual([{ key: UI_MODE_SETTING, value: 'tv', updatedAt: NOW }]);
    expect(marker(on)).toEqual({
      v: 1,
      installId: expect.any(String) as unknown,
      accounts: false,
      uiMode: 'tv',
    });

    const next = await startOn(on);
    expect(next.before).toMatchObject({ mode: 'tv', source: 'setting', lowEffects: true });
    expect(next.ui.state.get()).toMatchObject({ mode: 'tv', source: 'setting' });

    await next.ui.choose('auto');
    expect(settings(on)).toEqual([{ key: UI_MODE_SETTING, value: 'auto', updatedAt: NOW }]);
    expect(marker(on)).not.toHaveProperty('uiMode');
    expect(marker(on)).toHaveProperty('accounts', false);
    expect((await startOn(on)).before).toMatchObject({ mode: 'desktop', source: 'auto' });
  });

  it('the library holds the record: its value replaces a stale copy, which is mended', async () => {
    const on = device();
    await (await startOn(on)).ui.choose('touch');
    on.boot.items.set(BOOT_MARKER_KEY, JSON.stringify({ ...marker(on), uiMode: 'tv' }));

    const next = await startOn(on);
    expect(next.before.mode).toBe('tv');
    expect(next.ui.state.get()).toMatchObject({ mode: 'touch', source: 'setting' });
    expect(marker(on)).toHaveProperty('uiMode', 'touch');

    // No record: automatic, and the copy goes.
    await next.db.delete('settings', UI_MODE_SETTING);
    await startOn(on);
    expect(marker(on)).not.toHaveProperty('uiMode');
  });

  it('?ui= wins over the stored choice; a choice made then replaces it at once', async () => {
    const on = device();
    await (await startOn(on)).ui.choose('touch');
    const session = sessionStore();
    const tested = await startOn(on, { search: '?ui=tv', session });
    expect(tested.ui.state.get()).toMatchObject({ mode: 'tv', source: 'url', setting: 'touch' });

    await tested.ui.choose('desktop');
    expect(tested.ui.state.get()).toMatchObject({ mode: 'desktop', source: 'setting' });
    expect(session.items.has(SESSION_UI_MODE_KEY)).toBe(false);
    expect(marker(on)).toHaveProperty('uiMode', 'desktop');
  });

  it('without salon.boot (localStorage cleared or off), the record alone: no marker is made', async () => {
    const on = device();
    const { ui } = await startOn(on);
    on.boot.items.clear();
    await ui.choose('touch');
    expect(settings(on)).toEqual([{ key: UI_MODE_SETTING, value: 'touch', updatedAt: NOW }]);
    expect(on.boot.items.size).toBe(0);

    on.boot.broken = true;
    await ui.choose('tv');
    expect(settings(on)).toEqual([{ key: UI_MODE_SETTING, value: 'tv', updatedAt: NOW }]);
  });

  it('a failed write keeps the mode for the page and the copy as it was; the log has the code only', async () => {
    const on = device();
    const { ui, log } = await startOn(on);
    await ui.choose('touch');
    on.memory.quotaBytes = 0;

    const error = await failureOf(ui.choose('tv'));
    expect(error).toMatchObject({ code: 'STORAGE_FULL', op: 'save-settings' });
    expect(ui.mode.get()).toBe('tv');
    expect(marker(on)).toHaveProperty('uiMode', 'touch');
    const entry = log.entries().find((e) => e.message === 'ui mode: the setting was not saved');
    expect(entry?.fields).toEqual({ code: 'STORAGE_FULL' });
  });

  it('a record that can’t be read: salon.boot’s copy stays in use, and choices are still stored', async () => {
    const on = device();
    await (await startOn(on)).ui.choose('touch');
    const next = await startOn(on, {}, () => {
      on.memory.failReads = true;
    });
    expect(next.ui.state.get()).toMatchObject({ mode: 'touch', source: 'setting' });
    expect(next.log.entries().map((e) => e.message)).toContain('ui mode: the setting was not read');
    on.memory.failReads = false;
    await next.ui.choose('desktop');
    expect(settings(on)).toEqual([{ key: UI_MODE_SETTING, value: 'desktop', updatedAt: NOW }]);
  });
});
