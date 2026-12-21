// Helpers for the engine contract tests (PLY-01c; 03 §8.3), which run in a real Chromium against
// QA-02's mock provider. The provider runs in Node, started by the platform-web project's Vitest
// global setup (`packages/test-fixtures/mock-provider/vitest-global-setup.ts`), one per suite so
// test files never share its counters; the browser drives it through its control API
// (`/__mock/state`, `/use`, `/config`, `/reset`). Placeholders only: the mock's account is
// USER / PASS on a loopback address. Imported by tests only.
import { EngineFailure, type Clock, type EngineError, type VideoHost } from '@salon/core/ports';
import { expect, inject, vi } from 'vitest';
import { createVideoHost } from './video-host.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A mock provider's base URL per suite (`http://127.0.0.1:<port>`). */
    mockProviders: Readonly<Record<string, string>>;
  }
}

/** The mock's stream counters (QA-02 `StreamCounters`), as its control API returns them. */
export interface MockCounters {
  readonly streamStarts: number;
  readonly streamRefusals: number;
  readonly badTokens: number;
  readonly playRequests: number;
  readonly openConnections: number;
  readonly maxOpenConnections: number;
  readonly activeStreams: number;
  readonly maxActiveStreams: number;
  readonly rangeRequests: number;
  readonly mediaBytes: number;
  /** Every request on a stream's path, whatever the answer (US-47 AC4). */
  readonly streamRequests: number;
  /** The mock's wall-clock time of the last of those, and of the last stream answer that closed. */
  readonly lastStreamRequestAt: number | null;
  readonly lastStreamClosedAt: number | null;
}

interface MockStream {
  readonly token: string;
  readonly id: string;
  readonly ext: string;
  readonly requests: number;
  readonly open: number;
  /** The most answers it had open at once (BUG-SEEK-1: Chromium's own two requests of one stream). */
  readonly maxOpen: number;
}

/** One request as the mock logged it: never the URL. A stream's 302 has `kind`, `id`, `ext`; `/play/` has `token`, `file`. */
export interface MockRequest {
  readonly seq: number;
  readonly call: string;
  readonly params: Readonly<Record<string, string>>;
  /** Undefined while no answer was sent (a hung or dropped request). */
  readonly status?: number;
}

export interface MockState {
  readonly counters: MockCounters;
  readonly streams: readonly MockStream[];
  readonly requests: readonly MockRequest[];
}

/** A rule for `use()`: a named scenario or a custom reply, with `UseOptions` (QA-02). */
export type MockRule =
  | { readonly scenario: string; readonly options?: Readonly<Record<string, unknown>> }
  | {
      readonly reply: Readonly<Record<string, unknown>>;
      readonly options?: Readonly<Record<string, unknown>>;
    };

export class MockClient {
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  /** The mock the global setup started for `suite`. */
  static of(suite: string): MockClient {
    const url = inject('mockProviders')[suite];
    if (url === undefined) throw new Error(`no mock provider for the suite ${suite}`);
    return new MockClient(url);
  }

  /** A provider stream URL with the placeholder account, as `resolvePlayback` builds it. */
  streamUrl(kind: 'live' | 'movie' | 'series', id: string, ext: string): string {
    return `${this.url}/${kind}/USER/PASS/${id}.${ext}`;
  }

  async state(): Promise<MockState> {
    const res = await fetch(`${this.url}/__mock/state`);
    // The control API's own JSON (QA-02 MockState); the fields read here are declared above.
    return (await res.json()) as MockState;
  }

  async counters(): Promise<MockCounters> {
    return (await this.state()).counters;
  }

  reset(): Promise<void> {
    return this.post('reset', {});
  }

  configure(patch: Readonly<Record<string, unknown>>): Promise<void> {
    return this.post('config', patch);
  }

  use(rule: MockRule): Promise<void> {
    return this.post('use', rule);
  }

  private async post(path: string, body: unknown): Promise<void> {
    const res = await fetch(`${this.url}/__mock/${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`mock ${path}: ${String(res.status)}`);
  }
}

/**
 * Every answer the mock held open is closed: the streams let go of their connections. On a timeout
 * the failure shows the mock's last counters, streams and request log (ids, tokens, files, statuses;
 * never a URL), so a CI log tells which stream kept its connection and how far it got.
 */
export async function connectionsClosed(
  mock: MockClient,
  wait: { readonly timeout: number; readonly interval: number },
): Promise<void> {
  await vi.waitFor(async () => {
    const { counters, streams, requests } = await mock.state();
    const seen = JSON.stringify({ counters, streams, requests });
    expect(counters.openConnections, `a connection is still open: ${seen}`).toBe(0);
  }, wait);
}

/** Real time, as the composition root's browser clock gives it. */
export function realClock(): Clock {
  return {
    now: () => Date.now(),
    monotonic: () => performance.now(),
    after(ms, fn) {
      const timer = setTimeout(fn, ms);
      return () => {
        clearTimeout(timer);
      };
    },
  };
}

/** Did this window ever get a user activation? False when another origin's window can't be read. */
function wasActivated(win: Window): boolean {
  let activation: unknown;
  try {
    // navigator.userActivation: Chrome 72+; read without typing it, the floor's lint doesn't know it.
    activation = Reflect.get(win.navigator, 'userActivation');
  } catch {
    return false;
  }
  return (
    typeof activation === 'object' &&
    activation !== null &&
    Reflect.get(activation, 'hasBeenActive') === true
  );
}

/**
 * Did the test's frame, or a frame it is in, ever get a user activation? Chromium lets audible
 * media autoplay then: its policy counts every ancestor frame's activation. Each test file has its
 * own frame inside Vitest's page, so the frame's own flag misses the page's (PLY-01c flake).
 */
function pageWasActivated(): boolean {
  let win: Window = window;
  while (!wasActivated(win)) {
    if (win.parent === win) return false;
    win = win.parent;
  }
  return true;
}

/**
 * For the tests that need Chromium to refuse autoplay with sound. Any user activation of the page
 * lets it play. A failure screenshot gave one to the page and every frame in it, so the project
 * takes none (vitest.config.ts) and one failure can't fail the autoplay tests after it.
 */
export function assertAutoplayRefused(): void {
  if (pageWasActivated()) {
    throw new Error('the page was activated: Chromium no longer refuses autoplay with sound');
  }
}

/**
 * The app's worker and media policies (03 §7.3; the Caddyfile's `worker-src` and `media-src`). Its
 * other directives would refuse the test runner's own page.
 */
const APP_MEDIA_POLICY = "worker-src 'self'; media-src 'self' http: https: blob:";

/**
 * Puts the app's worker and media policies on this test file's frame for the rest of the file (a
 * policy can't be taken back), and pushes each violation it reports onto `violations`, as
 * `<directive> <blocked URI>`. Any violation fails the test that caused it (AGENTS.md rule 11):
 * the caller checks the list after each test. Returns the way to stop listening.
 */
export function watchAppMediaPolicy(violations: string[]): () => void {
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = APP_MEDIA_POLICY;
  document.head.append(policy);
  const onViolation = (event: SecurityPolicyViolationEvent): void => {
    violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
  };
  document.addEventListener('securitypolicyviolation', onViolation);
  return () => {
    document.removeEventListener('securitypolicyviolation', onViolation);
  };
}

/** Throws when `violations` holds any, and empties it: for each test's afterEach. */
export function assertNoViolation(violations: string[]): void {
  const seen = violations.splice(0);
  if (seen.length > 0) throw new Error(`CSP violations: ${seen.join(', ')}`);
}

/** The one `<video>` of a test, in the page, and its host. */
export interface TestVideo {
  readonly video: HTMLVideoElement;
  readonly host: VideoHost;
  remove(): void;
}

export function testVideo(): TestVideo {
  const video = document.createElement('video');
  document.body.appendChild(video);
  return {
    video,
    host: createVideoHost(video),
    remove: () => {
      video.removeAttribute('src');
      video.load();
      video.remove();
    },
  };
}

/**
 * Waits `ms` of real time. Only to show that nothing happens (no request after a release): every
 * wait for something to happen polls with `vi.waitFor` instead.
 */
export function quietFor(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** How a promise settled: 'resolved', or the EngineError it rejected with (null if none). */
export async function outcome(promise: Promise<unknown>): Promise<EngineError | 'resolved' | null> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof EngineFailure ? error.error : null;
  }
}
