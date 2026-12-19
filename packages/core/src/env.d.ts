// The few web globals the core uses that the ES2020 lib doesn't declare (04 §1.3: core has no DOM
// lib; timers go through the Clock port). Contract file (CORE-01): changed only through a contract
// PR, and 03 §3.4.7 lists what it declares.
//
// Only what Chromium 79 offers. Left out on purpose, so core code can't use them: AbortSignal's
// `reason` and `throwIfAborted()` (Chromium 98, 100) and its statics `abort()`, `timeout()` and
// `any()` (there is no `AbortSignal` value here), `abort(reason)` (98), `URL.canParse()` and
// `URL.parse()` (120, 126), `URLSearchParams.size` (113) and the two-argument `has` and `delete`
// (117).
//
// How it merges. Only the core program loads this file (packages/core/tsconfig.json); a package
// that imports core source sees its own DOM lib or @types/node instead. A program that also loads
// the DOM or WebWorker lib still compiles, because:
// - an interface merges with the lib's (a method declared here becomes one more overload);
// - a constructor is a `declare var` with exactly the lib.dom type. `URL` is the exception: its
//   lib.dom type has newer statics, so it takes the lib's own type where that lib is loaded (the
//   `onmessage` test @types/node uses too) and the Chromium 79 subset otherwise.
// Checked with skipLibCheck off (tsconfig.base.json skips .d.ts files, this one included): ES2020
// alone, with DOM, with WebWorker, and with DOM plus @types/node all compile. @types/node without
// DOM doesn't merge (its URL, URLSearchParams and TextDecoder are classes, and its AbortSignal
// listeners take an event), so a Node-only program must never load this file.

/* eslint-disable no-var -- a global constructor is a `declare var`, or it can't merge with lib.dom */

/** The cancellation signal every I/O function takes (04 §7.3). */
interface AbortSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** Makes a signal: the worker side of an RPC, the scheduler, playback retries (03 §4.5). */
interface AbortController {
  readonly signal: AbortSignal;
  abort(): void;
}
declare var AbortController: {
  prototype: AbortController;
  new (): AbortController;
};

/** Query strings: provider API calls, URL clean-up in core/sources. */
interface URLSearchParams {
  append(name: string, value: string): void;
  delete(name: string): void;
  get(name: string): string | null;
  getAll(name: string): string[];
  has(name: string): boolean;
  set(name: string, value: string): void;
  sort(): void;
  toString(): string;
  forEach(callbackfn: (value: string, key: string, parent: URLSearchParams) => void): void;
}
declare var URLSearchParams: {
  prototype: URLSearchParams;
  new (init?: string[][] | Record<string, string> | string | URLSearchParams): URLSearchParams;
};

/** Parsing and cleaning a server address (the credential-free `sourceKey`). */
interface URL {
  hash: string;
  host: string;
  hostname: string;
  href: string;
  readonly origin: string;
  password: string;
  pathname: string;
  port: string;
  protocol: string;
  search: string;
  readonly searchParams: URLSearchParams;
  username: string;
  toString(): string;
  toJSON(): string;
}
declare var URL: typeof globalThis extends { onmessage: unknown; URL: infer T }
  ? T
  : { prototype: URL; new (url: string | URL, base?: string | URL): URL };

/** UTF-8 text from bytes: EPG text arrives base64-encoded (03 §3.4.2). */
interface TextDecoderOptions {
  fatal?: boolean;
  ignoreBOM?: boolean;
}
interface TextDecodeOptions {
  stream?: boolean;
}
interface TextDecoder {
  readonly encoding: string;
  decode(input?: ArrayBuffer | ArrayBufferView, options?: TextDecodeOptions): string;
}
declare var TextDecoder: {
  prototype: TextDecoder;
  new (label?: string, options?: TextDecoderOptions): TextDecoder;
};
