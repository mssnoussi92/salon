// The Android app's pieces, under the names of ../platform/index.ts (AND-03; ADR-0021 §2 to §6). The
// Android build puts this file in that one's place (vite.android.config.ts), so app.ts is the same code
// in both. main.ts calls `enterApp` once, after `hello` and before startApp: nothing here works earlier.
//
// Not there yet: another app for a stream (AND-11).
import { BOOT_MARKER_KEY, createCompanionClient as createClient } from '@salon/core/app';
import {
  ANDROID_APP_CAPABILITY_TABLE as CAPABILITY_TABLE,
  ANDROID_APP_KEY_MAP_TABLE as KEY_MAP_TABLE,
  capabilityProfileFor as profileIn,
  keyMapFor as keyMapIn,
  withDeviceFacts,
} from '@salon/core/capabilities';
import {
  nativeDeviceFamily,
  type Clock,
  type ExternalPlayerPort,
  type NativeFacts,
  type PlayerEngineFactory,
} from '@salon/core/ports';
import {
  createMedia3EngineFactory,
  createNativeLifecycle,
  createNativeSecretStore,
  createNativeTransport,
  createRequestNames,
  createServerAddress,
  withNativeInput,
  type NativeBridge,
  type ServerAddress,
} from '@salon/platform-android';
import {
  createInputSource as createPageInput,
  createShell as createPageShell,
  type HomeServerAddress,
} from '@salon/ui';
import { createUnderlay, type Underlay } from '@salon/ui/underlay';
import { webDevice as deviceOfPage } from '../platform/device.ts';
import type * as Web from '../platform/index.ts';

export { CAPABILITY_TABLE, KEY_MAP_TABLE };

/** What `hello` gave. */
export interface NativeApp {
  readonly bridge: NativeBridge;
  readonly facts: Pick<NativeFacts, 'ui' | 'decoders' | 'outputs'>;
  readonly clock: Clock;
  readonly storage: () => Storage;
}

let entered:
  (NativeApp & { readonly names: () => string; readonly server: ServerAddress }) | undefined;

function app(): NonNullable<typeof entered> {
  if (entered === undefined) throw new Error('the Android app has not said hello');
  return entered;
}

/**
 * The home server, as it was typed on this device: `http://…/api/v1`. Empty without one, and then the
 * companion client below asks nothing, so nothing that needs a server shows. Read at the start: a new
 * address counts from the next one.
 */
export let WEB_COMPANION_BASE_URL = '';

const transport = (clock: Pick<Clock, 'after' | 'now'>, isOnline?: () => boolean) => {
  const { bridge, names } = app();
  return createNativeTransport({
    clock,
    names,
    abort: (request) => bridge.tell({ type: 'http.abort', request }),
    bridge,
    ...(isOnline === undefined ? {} : { isOnline }),
  });
};

/**
 * localStorage: the home server's address, beside `salon.boot` and not in it, because the eviction
 * canary writes that marker anew at each start with the fields it knows (CORE-08).
 */
export const SERVER_KEY = 'salon.server';

/** "Reset app" removes `salon.boot` (CORE-08 `forget`): a start without it forgets the address too. */
function keptServer(storage: NativeApp['storage']) {
  try {
    if (storage().getItem(BOOT_MARKER_KEY) === null) storage().removeItem(SERVER_KEY);
  } catch {
    // Storage switched off: read() below finds nothing.
  }
  return {
    read(): unknown {
      try {
        return storage().getItem(SERVER_KEY);
      } catch {
        return null;
      }
    },
    write(origin: string | undefined): boolean {
      try {
        if (origin === undefined) storage().removeItem(SERVER_KEY);
        else storage().setItem(SERVER_KEY, origin);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** The home server's page: its address, as typed here (05 §4.12.5). */
export function homeServer(restart: () => void): HomeServerAddress {
  const { server } = app();
  return {
    origin: () => server.origin(),
    use: (typed, signal) => server.use(typed, signal),
    forget: () => server.forget(),
    restart,
  };
}

export function enterApp(native: NativeApp): void {
  const kept = keptServer(native.storage);
  const names = createRequestNames(crypto.getRandomValues(new Uint8Array(8)));
  entered = {
    ...native,
    names,
    server: createServerAddress({
      http: {
        kind: 'native',
        canSetRestrictedHeaders: false,
        send: (r) => transport(native.clock).send(r),
      },
      kept,
    }),
  };
  WEB_COMPANION_BASE_URL = entered.server.companionBaseUrl() ?? '';
}

export const createCompanionClient: typeof Web.createCompanionClient = (deps) =>
  createClient({ ...deps, baseUrl: app().server.companionBaseUrl() });

/** The logins are in Android's Keystore (AND-03b); start.ts moves those an older build left in `db`. */
export const createLibrarySecretStore: typeof Web.createLibrarySecretStore = ({ db }) =>
  createNativeSecretStore({ bridge: app().bridge, db });

export const capabilityProfileFor: typeof Web.capabilityProfileFor = (
  device,
  table = CAPABILITY_TABLE,
) => withDeviceFacts(profileIn(device, table), app().facts);

export const keyMapFor: typeof Web.keyMapFor = (device, table = KEY_MAP_TABLE) =>
  keyMapIn(device, table);

export const createFetchTransport: typeof Web.createFetchTransport = ({ clock, isOnline }) =>
  transport(clock, isOnline);

/** What the app holds of the film: its engine says it, and the page's picture has it for the seek bar. */
let hold: Underlay['hold'] | undefined;

/** Not the web's two engines: every stream in the app goes through its one player (ADR-0021 §4). */
export const createHtml5EngineFactory: typeof Web.createHtml5EngineFactory = ({ clock }) =>
  createMedia3EngineFactory({ bridge: app().bridge, clock, loaded: (range) => hold?.(range) });
/** There is no second one: no row of the app's table names it. */
export const createHlsjsEngineFactory: typeof Web.createHlsjsEngineFactory =
  (): PlayerEngineFactory => ({
    id: 'hlsjs',
    presentation: 'embedded',
    isAvailable: () => false,
    create: () => Promise.reject(new Error('no such engine in the Android app')),
  });

export const createWebExternalPlayer: typeof Web.createWebExternalPlayer =
  (): ExternalPlayerPort => ({
    options: () => [],
    open: () => Promise.resolve('failed'),
  });

export const createWebLifecycle: typeof Web.createWebLifecycle = ({ window, navigator, log }) =>
  createNativeLifecycle({
    bridge: app().bridge,
    window,
    navigator,
    ...(log === undefined ? {} : { log }),
  });

/** Back comes from the app: the page's source is made without the history, so it sets no trap. */
export const createInputSource: typeof Web.createInputSource = ({ history, ...options }) => {
  void history;
  return withNativeInput(createPageInput(options), {
    bridge: app().bridge,
    clock: options.clock,
    ...(options.keyLog === undefined ? {} : { keyLog: options.keyLog }),
  });
};

/**
 * The app draws the picture under the page (AND-05a): the player's screen has a place for it, and the
 * `<video>` that app.ts makes never comes into the page. The app's engine asks for no place.
 */
export const createShell: typeof Web.createShell = (options) => {
  const { bridge } = app();
  const underlay = createUnderlay(
    (layout) => void bridge.tell({ type: 'player.layout', ...layout }),
  );
  const deaf = bridge.on('insets', (edges) => underlay.cover(edges));
  hold = (range) => underlay.hold(range);
  const shell = createPageShell({ ...options, video: underlay.video });
  return {
    ...shell,
    unmount() {
      shell.unmount();
      deaf();
      hold = undefined;
      underlay.dispose();
    },
  };
};

/** The family and the screens come from `hello`: the user agent has nothing of ours. */
export const webDevice: typeof Web.webDevice = (env) => {
  const { ui } = app().facts;
  return { ...deviceOfPage(env), family: nativeDeviceFamily(ui), uiModeHint: ui };
};
