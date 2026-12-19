// Helpers for the fetch transport tests (CORE-04d; 04 §6.3), which run in a real Chromium against
// QA-02's mock provider. The provider runs in Node, started by the platform-web project's Vitest
// global setup (`packages/test-fixtures/mock-provider/vitest-global-setup.ts`) as the `fetch` suite;
// the browser drives it through its control API. The page and the mock are different origins
// (`localhost` and `127.0.0.1`), so every request is a real CORS one. Placeholders only: the mock's
// account is USER / PASS on a loopback address. Imported by tests only.
import { AppFailure, type AppError } from '@salon/core/domain';
import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A mock provider's base URL per suite (`http://127.0.0.1:<port>`). */
    mockProviders: Readonly<Record<string, string>>;
  }
}

/** The mock's counters (QA-02 `MockCounters`) the fetch tests read. */
export interface PanelCounters {
  readonly apiRequests: number;
  readonly preflights: number;
}

/** A rule for `use()`: a named scenario or a custom reply, with `UseOptions` (QA-02). */
export type PanelRule =
  | { readonly scenario: string; readonly options?: Readonly<Record<string, unknown>> }
  | {
      readonly reply: Readonly<Record<string, unknown>>;
      readonly options?: Readonly<Record<string, unknown>>;
    };

export class MockPanel {
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  /** The mock the global setup started for `suite`. */
  static of(suite: string): MockPanel {
    const url = inject('mockProviders')[suite];
    if (url === undefined) throw new Error(`no mock provider for the suite ${suite}`);
    return new MockPanel(url);
  }

  /** A `player_api.php` URL with the placeholder account, as the Xtream source builds it. */
  apiUrl(params: Readonly<Record<string, string>> = {}): string {
    const query = new URLSearchParams({ username: 'USER', password: 'PASS', ...params });
    return `${this.url}/player_api.php?${query.toString()}`;
  }

  /** A stream URL with the placeholder account: the panel answers 302 to a fresh token. */
  streamUrl(kind: 'live' | 'movie' | 'series', id: string, ext: string): string {
    return `${this.url}/${kind}/USER/PASS/${id}.${ext}`;
  }

  async counters(): Promise<PanelCounters> {
    const res = await fetch(`${this.url}/__mock/state`);
    // The control API's own JSON (QA-02 MockState); the fields read here are declared above.
    return ((await res.json()) as { readonly counters: PanelCounters }).counters;
  }

  reset(): Promise<void> {
    return this.post('reset', {});
  }

  configure(patch: Readonly<Record<string, unknown>>): Promise<void> {
    return this.post('config', patch);
  }

  use(rule: PanelRule): Promise<void> {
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

/** The AppError a promise rejects with; throws if it resolves or rejects with anything else. */
export async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}
