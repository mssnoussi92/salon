// The fake Android app in a browser that Playwright drives (AND-01; ADR-0021 §10): the page finds
// `window.SalonNative` before its own first script, and the fake's rules stay in the test's process.
//
//   const app = createFakeSalonNative({ ui: 'tv' });
//   await installFakeSalonNative(page, app);            // before page.goto()
//   await page.goto('/');
//   app.back();
//
// `/native/` (every `GET`) isn't the bridge's: a test answers it with `page.route('**/native/**')`.
// Nothing here needs the page's CSP to give way: Playwright's own channel carries the messages.
import { SALON_NATIVE_GLOBAL, type SalonNativePort } from '@salon/core/ports';
import type { FakeSalonNative } from './fake.ts';

/** What this uses of Playwright's `Page`: this package doesn't depend on Playwright. */
export interface BrowserPage {
  exposeBinding(name: string, callback: (source: unknown, text: string) => void): Promise<unknown>;
  addInitScript(script: (names: Names) => void, names: Names): Promise<unknown>;
  evaluate(
    script: (message: { readonly names: Names; readonly text: string }) => void,
    message: { readonly names: Names; readonly text: string },
  ): Promise<unknown>;
}

interface Names {
  readonly port: string;
  readonly send: string;
}
const NAMES: Names = { port: SALON_NATIVE_GLOBAL, send: '__salonNativeSend' };

/** Runs in the page, before its scripts, in every document. It can use nothing from this file. */
function pageHalf(names: Names): void {
  const page = globalThis as unknown as Record<string, unknown>;
  // The real app gives the bridge to the main frame only.
  if (page['top'] !== page['self']) return;
  const send = page[names.send] as (text: string) => Promise<unknown>;
  const port: SalonNativePort = {
    onmessage: null,
    postMessage: (text) => void send(text),
  };
  Object.defineProperty(page, names.port, { value: port });
}

/** Runs in the page, for each message of the app. */
function deliver(message: { readonly names: Names; readonly text: string }): void {
  const page = globalThis as unknown as Record<string, SalonNativePort | undefined>;
  page[message.names.port]?.onmessage?.({ data: message.text });
}

export async function installFakeSalonNative(
  page: BrowserPage,
  app: FakeSalonNative,
): Promise<void> {
  const native = app.connect();
  // A page that is closing or loading again can't hear: the message is lost, as with a dead renderer.
  native.onmessage = ({ data }) => {
    page.evaluate(deliver, { names: NAMES, text: data }).catch(() => undefined);
  };
  await page.exposeBinding(NAMES.send, (_source, text) => native.postMessage(text));
  await page.addInitScript(pageHalf, NAMES);
}
