// The Android composition in happy-dom, against the fake app (AND-03): app.ts with android/platform.ts
// in the place that vite.android.config.ts gives it. The data worker is a stand-in that answers one thing:
// where a film is.
// The built page is tried in a real Chromium, with the app's CSP, by hand (docs/briefs/AND-03.md §7).
import { BOOT_MARKER_KEY } from '@salon/core/app';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemSummary,
} from '@salon/core/domain';
import { NATIVE_PROTOCOL, type PlayContext, type SalonNativePort } from '@salon/core/ports';
import {
  FAKE_FACTS,
  createFakeSalonNative,
  type FakeSalonNativeOptions,
} from '@salon/test-fixtures/salon-native';
import { NATIVE_ANSWER_MS } from '@salon/platform-android';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../accounts.test-support.ts';
import type { App } from '../app.ts';
import type * as Web from '../platform/index.ts';
import { screenName, warmUpScreens, WELCOME } from '../screens.test-support.ts';
import * as android from './platform.ts';
import { startAndroid } from './start.ts';

// The Android app's words and rows: read as the modules load, so before them (ui/src/assets.d.ts).
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));
vi.mock('../platform/index.ts', () => import('./platform.ts'));
vi.mock('../platform/companion-base.ts', () => import('./platform.ts'));
warmUpScreens();

let app: App | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
});

type Listener = (event: { readonly data: unknown }) => void;

/** What this page asked through `/native/`, and how many workers it made, so far. */
let requests: string[] = [];
let workers = 0;

const FILM = 'http://provider.example:8080/movie/USER/PASS/1.mkv';

/** The worker's answer to the one call it knows (CORE-02's wire format). */
function whereFilmsAre(message: unknown): object | undefined {
  const { kind, id, method } = message as { kind?: unknown; id?: unknown; method?: unknown };
  return kind === 'call' && method === 'resolvePlayback'
    ? { rpc: 1, kind: 'result', id, value: { url: FILM, mode: 'vod', container: 'mkv' } }
    : undefined;
}

async function start(
  options: FakeSalonNativeOptions = {},
  language = 'en-GB',
  between: (app: SalonNativePort) => SalonNativePort | undefined = (same) => same,
) {
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const native = createFakeSalonNative(options);
  requests = [];
  workers = 0;
  vi.stubGlobal('fetch', (input: string) => {
    requests.push(input);
    return Promise.resolve(new Response('', { status: 404 }));
  });
  const history = {
    state: null,
    length: 1,
    pushState: vi.fn(),
    replaceState: vi.fn(),
    go: vi.fn(),
  };
  const said: Listener[] = [];
  const reload = vi.fn();
  const worker = (data: unknown): void => said.forEach((listener) => listener({ data }));
  app = await startAndroid({
    browser: {
      window,
      document,
      location: { hash: '', port: '', search: '', reload },
      history,
      navigator: { language, userAgent: 'Chrome/120.0.0.0', onLine: true },
      screen: { width: 1920, height: 1080 },
      crypto,
    },
    port: between(native.connect()),
    buildId: 'test',
    storage: createMemoryStorage(),
    worker: () => {
      workers += 1;
      return {
        postMessage: (message: unknown) => {
          const answer = whereFilmsAre(message);
          if (answer !== undefined) setTimeout(() => worker(answer), 0);
        },
        addEventListener: (type: string, listener: (...args: never[]) => void) => {
          if (type === 'message') said.push(listener as unknown as Listener);
        },
        removeEventListener: () => undefined,
      };
    },
  });
  return { native, history, reload, worker, root };
}

it('has every piece that the web has, of the same type', async () => {
  const same: typeof Web = android;
  const web = await vi.importActual<typeof Web>('../platform/index.ts');
  for (const name of Object.keys(web)) expect(Object.keys(same)).toContain(name);
});

it.each(['tv', 'touch'] as const)('opens the web’s screens on a %s, by the app', async (ui) => {
  const { native, history, worker } = await start({ ui });
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  expect(app?.ui.mode.get()).toBe(ui);
  expect(native.heard[0]).toMatchObject({ type: 'hello', protocol: NATIVE_PROTOCOL });
  // The app gives Back: no history trap.
  expect(history.pushState).not.toHaveBeenCalled();
  // No home server: nothing is asked, by either way.
  expect(app?.companion.capabilities.get()).toBeNull();
  expect(requests).toEqual([]);
  worker({ salonNativeAbort: '01ab-1' });
  expect(native.heard[native.heard.length - 1]).toMatchObject({ type: 'http.abort' });
  expect(native.refused).toEqual([]);
});

const film = (id: string): PlayContext & { readonly item: ItemSummary } => ({
  accountId: accountIdFromBytes(new Array<number>(16).fill(1)),
  item: {
    kind: 'movie',
    id,
    name: 'Example',
    title: 'Example',
    categoryIds: ['1'],
    container: 'mkv',
  },
  itemKey: itemKeyOf(
    libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 })),
    'movie',
    id,
  ),
});

it('plays with the app’s own player, one film after the other, and lets go of the last', async () => {
  const { native } = await start();
  const state = () => app?.playback.state.get();
  await app?.playback.play(film('1'));
  await vi.waitFor(() => expect(state()).toMatchObject({ s: 'playing', muted: false }));
  expect(native.heard).toContainEqual(
    expect.objectContaining({ type: 'player.load', url: FILM, mode: 'vod', container: 'mkv' }),
  );
  await app?.playback.play(film('2'));
  await vi.waitFor(() => expect(native.player.history).toEqual(['open 1', 'close 1', 'open 2']));
  await vi.waitFor(() => expect(state()).toMatchObject({ s: 'playing' }));
  await app?.playback.stop('back');
  expect(native.player.history).toEqual(['open 1', 'close 1', 'open 2', 'close 2']);
  expect(native.refused).toEqual([]);
  // The page's own `<video>` has nothing to do here.
  expect([...document.querySelectorAll('video')].filter((v) => v.hasAttribute('src'))).toEqual([]);
});

it('says where the picture is before any film, and keeps clear of what the app says is covered', async () => {
  const margin = (side: string) =>
    document.documentElement.style.getPropertyValue(`--inset-${side}`);
  const { native } = await start({
    ui: 'touch',
    insets: { top: 90, right: 0, bottom: 60, left: 0 },
  });
  const said = native.heard.map(({ type }) => type).filter((type) => type.startsWith('player.'));
  expect(said).toEqual(['player.layout']);
  expect(native.heard).toContainEqual(
    expect.objectContaining({ type: 'player.layout', rect: null, fit: 'contain' }),
  );
  expect(['top', 'right', 'bottom', 'left'].map(margin)).toEqual([
    '90.00px',
    '0.00px',
    '60.00px',
    '0.00px',
  ]);
  // The player's screen has the app's place, and no `<video>`.
  const picture = app?.shell.context.video;
  expect(picture?.element).toBeNull();
  expect(picture?.under).toBeDefined();
  expect(native.refused).toEqual([]);
  await app?.stop();
  expect(margin('top')).toBe('');
});

it('draws on the seek bar what the app holds of this film, and nothing of the one before', async () => {
  const { native } = await start();
  const held = app?.shell.context.video.under?.buffered;
  const time = (seq: number, toSec: number): void =>
    native.say({ type: 'player.time', seq, sec: 10, buffered: { fromSec: 0, toSec } });
  expect(held?.length).toBe(0);
  await app?.playback.play(film('1'));
  time(1, 75);
  await vi.waitFor(() => expect([held?.length, held?.end(0)]).toEqual([1, 75]));

  await app?.playback.play(film('2'));
  await vi.waitFor(() => expect(native.player.open?.seq).toBe(2));
  expect(held?.length).toBe(0);
  // A late word of the first film is not this one's.
  time(1, 90);
  time(2, 30);
  await vi.waitFor(() => expect([held?.length, held?.end(0)]).toEqual([1, 30]));
  await app?.playback.stop('back');
  expect(held?.length).toBe(0);
  await app?.stop();
});

it('says in Diagnostics what the app said of the device, and asks the page nothing', async () => {
  const { native } = await start({ ui: 'tv' });
  const asks = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType');
  app?.shell.context.navigation.navigate('/diagnostics');
  const page = () => document.body.textContent ?? '';
  await vi.waitFor(() => expect(page()).toContain('What this device plays'));
  const { app: version, sdkInt } = FAKE_FACTS.tv;
  expect(page()).toContain(`${version.versionName} (${String(version.versionCode)})`);
  expect(page()).toContain(`Android API ${String(sdkInt)}`);
  expect(page()).not.toMatch(/hls\.js|browser isn’t sure/);
  expect(asks).not.toHaveBeenCalled();
  expect(native.refused).toEqual([]);
});

it('waits for a far seek as for any other wait', async () => {
  vi.useFakeTimers();
  try {
    const starting = start();
    await vi.advanceTimersByTimeAsync(1_000);
    const { native } = await starting;
    void app?.playback.play(film('1'));
    await vi.advanceTimersByTimeAsync(1_000);
    native.player.time(10, 5400);
    await vi.advanceTimersByTimeAsync(0);
    app?.playback.seekTo(4000);
    native.player.stall();
    // The web opens the film again after 3 s.
    await vi.advanceTimersByTimeAsync(9_000);
    expect(native.player.sec).toBe(4000);
    expect(native.player.history).toEqual(['open 1']);
  } finally {
    vi.useRealTimers();
  }
});

it('knows from `hello.ok` what this device can’t play', async () => {
  const sayOf = (codecs: { readonly video?: string; readonly audio?: string }) =>
    app?.shell.context.services.playability?.playability(film('1').item, { codecs }).badge;
  await start({ ui: 'touch' });
  expect(sayOf({ audio: 'eac3' })).toBe('no-sound-likely');
  await app?.stop();
  document.body.replaceChildren();
  // The same phone with a soundbar that takes it, and no MPEG-2.
  await start({ ui: 'touch', facts: { ...FAKE_FACTS.touch, outputs: { audio: ['eac3'] } } });
  expect(sayOf({ audio: 'eac3' })).toBeNull();
  expect(sayOf({ video: 'mpeg2video' })).toBe('format-unsupported');
});

it('leaves at once when Back has nowhere to go, without a question (05 §5.2 row 10)', async () => {
  const { native } = await start();
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  expect(native.left).toBe(false);
  native.back();
  await vi.waitFor(() => expect(native.left).toBe(true));
  expect(document.body.textContent).not.toContain('Leave Salon?');
});

it('asks the home server that this device keeps, through the app, at every start', async () => {
  localStorage.setItem(BOOT_MARKER_KEY, JSON.stringify({ v: 1, installId: 'x' }));
  localStorage.setItem(android.SERVER_KEY, 'http://salon.example:8080');
  for (let turn = 0; turn < 2; turn += 1) {
    await start();
    expect(android.WEB_COMPANION_BASE_URL).toBe('http://salon.example:8080/api/v1');
    await vi.waitFor(() => expect(requests).toEqual(['/native/']));
    await app?.stop();
    app = undefined;
    document.body.replaceChildren();
  }
});

it('forgets the home server with the rest, after Reset app', async () => {
  localStorage.setItem(android.SERVER_KEY, 'http://salon.example:8080');
  await start();
  expect(android.WEB_COMPANION_BASE_URL).toBe('');
  expect(localStorage.getItem(android.SERVER_KEY)).toBeNull();
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  expect(requests).toEqual([]);
});

it.each([
  ['tv', 'Receive from my phone'],
  ['touch', 'Receive from another device'],
] as const)(
  'a %s without a home server: “%s” leads to its address, which is kept, and Salon starts again',
  async (ui, receive) => {
    const { reload } = await start({ ui });
    await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
    const button = (label: string) =>
      vi.waitFor(() => {
        const found = [...document.querySelectorAll('button')].find((b) => b.textContent === label);
        if (found === undefined) throw new Error(`no "${label}"`);
        return found;
      });
    (await button(receive)).click();
    const input = await vi.waitFor(() => {
      const found = document.querySelector('input');
      if (found === null) throw new Error('no field');
      return found;
    });
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
      const url = new Headers(init.headers).get('X-Salon-Url') ?? '';
      requests.push(`${path} ${url}`);
      const body = JSON.stringify({
        apiVersion: 1,
        buildId: 'test',
        serverTime: 0,
        features: {
          handoff: true,
          searchIndex: false,
          relay: false,
          sync: false,
          catalogueCache: false,
          qaSink: false,
        },
        appOrigins: {},
      });
      const headers = { 'X-Salon-Status': '200', 'X-Salon-Final-Url': url };
      return Promise.resolve(new Response(body, { status: 200, headers }));
    });
    input.value = 'salon.example';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    (await button('Use this server')).click();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1), { timeout: 3_000 });
    expect(requests).toEqual([
      '/native/ http://salon.example/api/v1/capabilities',
      '/native/ https://salon.example/api/v1/capabilities',
    ]);
    expect(localStorage.getItem(android.SERVER_KEY)).toBe('http://salon.example');
  },
);

/** The bridge, whose answers wait until `open` says so. */
function held(app: SalonNativePort, open: Promise<void>): SalonNativePort {
  const page: SalonNativePort = { onmessage: null, postMessage: (text) => app.postMessage(text) };
  app.onmessage = (event) => void open.then(() => page.onmessage?.(event));
  return page;
}

it('asks nothing through the app, and makes no worker, before `hello.ok`', async () => {
  localStorage.setItem(BOOT_MARKER_KEY, JSON.stringify({ v: 1, installId: 'x' }));
  localStorage.setItem(android.SERVER_KEY, 'http://salon.example:8080');
  let open = (): void => undefined;
  const answered = new Promise<void>((resolve) => {
    open = resolve;
  });
  const started = start({}, 'en-GB', (bridge) => held(bridge, answered));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect([requests, workers]).toEqual([[], 0]);
  open();
  await started;
  await vi.waitFor(() => expect([requests, workers]).toEqual([['/native/'], 1]));
});

const key = (): HTMLButtonElement | null => document.querySelector('button');

it('says that the app must be updated, in the device’s language; OK or Back leaves', async () => {
  const { oldest, newest } = NATIVE_PROTOCOL;
  const old = { protocol: { oldest: newest + 1, newest: newest + 1 + oldest } };
  for (const way of ['key', 'back'] as const) {
    const { native, root } = await start({ ...old, ui: 'touch' }, 'fr-FR');
    expect(app).toBeUndefined();
    expect(root.textContent).toContain('Salon doit être mis à jour');
    expect(document.documentElement.lang).toBe('fr');
    expect(document.documentElement.dataset['ui']).toBe('touch');
    // A remote has one thing to press, and it is there from the start.
    expect(document.activeElement).toBe(key());
    if (way === 'key') key()?.click();
    else native.back();
    await vi.waitFor(() => expect(native.left).toBe(true));
    root.remove();
  }
});

it('tries again when the app gives no answer it can read', async () => {
  const { root, reload } = await start({}, 'en-GB', () => ({
    onmessage: null,
    postMessage: () => {
      throw new Error('gone');
    },
  }));
  expect(app).toBeUndefined();
  expect(root.textContent).toContain('Salon can’t start');
  expect(document.activeElement).toBe(key());
  key()?.click();
  expect(reload).toHaveBeenCalledTimes(1);
});

/** `hello.ok`, as an app that leaves one of the contract's fields out says it. */
function unreadable(app: SalonNativePort): SalonNativePort {
  const page: SalonNativePort = { onmessage: null, postMessage: (text) => app.postMessage(text) };
  app.onmessage = ({ data }) => page.onmessage?.({ data: data.replace('"decoders"', '"other"') });
  return page;
}

it('leaves by Back from "Salon can’t start" when `hello.ok` can’t be read', async () => {
  const { native, root } = await start({}, 'en-GB', unreadable);
  expect(root.textContent).toContain('Salon can’t start');
  expect(native.left).toBe(false);
  native.back();
  await vi.waitFor(() => expect(native.left).toBe(true));
});

it('leaves by Back from "Salon can’t start" when `hello.ok` comes too late', async () => {
  vi.useFakeTimers();
  try {
    let open = (): void => undefined;
    const answered = new Promise<void>((resolve) => {
      open = resolve;
    });
    const started = start({}, 'en-GB', (bridge) => held(bridge, answered));
    await vi.advanceTimersByTimeAsync(NATIVE_ANSWER_MS);
    const late = await started;
    expect(late.root.textContent).toContain('Salon can’t start');
    open();
    await vi.advanceTimersByTimeAsync(0);
    expect(late.native.left).toBe(false);
    late.native.back();
    await vi.advanceTimersByTimeAsync(0);
    expect(late.native.left).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('sends to the app when it is opened outside it: words alone, and nothing is asked', async () => {
  const { root } = await start({}, 'en-GB', () => undefined);
  expect(app).toBeUndefined();
  expect(root.textContent).toContain('Open the Salon app');
  expect(key()).toBeNull();
  expect([requests, workers]).toEqual([[], 0]);
});
