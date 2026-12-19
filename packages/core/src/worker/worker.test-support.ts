// Helpers for the data worker's tests (CORE-07c): a raw transport that answers placeholder Xtream
// JSON, a storage whose open the test can hold, and the requests the main thread sends. Imported by
// tests only. Placeholders only (AGENTS.md rule 2).
import type { OpenSessionRequest } from '../data/index.ts';
import { createMemoryStorage, type MemoryStorage } from '../data/memory-storage.test-support.ts';
import { accountIdFromBytes, fail, libraryKeyOf, sourceKeyOf } from '../domain/index.ts';
import type { AccountId } from '../domain/index.ts';
import type {
  Db,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  StorageFactory,
} from '../ports/index.ts';

export const BASE = 'http://provider.example:8080';
export const USER = 'USER';
export const PASS = 'PASS';

export const A: AccountId = accountIdFromBytes(new Array<number>(16).fill(10));
export const B: AccountId = accountIdFromBytes(new Array<number>(16).fill(11));
const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

export function sessionRequest(
  accountId: AccountId,
  password = PASS,
  baseUrl = BASE,
): OpenSessionRequest {
  return {
    accountId,
    libraryKey: LIBRARY,
    sourceType: 'xtream',
    config: { baseUrl },
    secrets: { username: USER, password },
  };
}

/** `player_api.php` without an action: an active account with no expiry. */
const ACCOUNT_ANSWER = {
  user_info: { auth: 1, status: 'Active', exp_date: null, max_connections: '1' },
  server_info: { timestamp_now: 1_796_688_000 },
};

const FILM_CATEGORIES = [
  { category_id: '1', category_name: 'FR | Example Films', parent_id: 0 },
  { category_id: '2', category_name: 'Example Kids', parent_id: 0 },
];

const FILMS = [
  { stream_id: 101, name: 'Example Film', container_extension: 'mp4', category_id: '1' },
];

/**
 * Answers by action (and category): `''` is the account check. A category in `tooLarge` hits the
 * byte guard as the web transport would; `failing` makes every request fail with that code.
 */
export class PanelTransport implements HttpTransport {
  readonly kind = 'fetch';
  readonly canSetRestrictedHeaders = false;
  readonly requests: HttpRequest[] = [];
  readonly answers = new Map<string, unknown>([
    ['', ACCOUNT_ANSWER],
    ['get_vod_categories', FILM_CATEGORIES],
    ['get_vod_streams:1', FILMS],
  ]);

  send(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const query = new URL(request.url).searchParams;
    const category = query.get('category_id');
    const key = `${query.get('action') ?? ''}${category === null ? '' : `:${category}`}`;
    if (!this.answers.has(key)) return Promise.reject(fail('PROVIDER_DOWN', request.op));
    const body = JSON.stringify(this.answers.get(key));
    return Promise.resolve({
      status: 200,
      finalUrl: request.url,
      text: () => Promise.resolve(body),
    });
  }

  /** The actions asked for, in order (`''` for the account check). */
  actions(): string[] {
    return this.requests.map((r) => new URL(r.url).searchParams.get('action') ?? '');
  }
}

/** The in-memory storage, whose opens wait while `held` until `release()`, or fail while `failing`. */
export interface GatedStorage extends StorageFactory {
  readonly memory: MemoryStorage;
  held: boolean;
  failing: boolean;
  release(): void;
}

export function gatedStorage(): GatedStorage {
  const memory = createMemoryStorage();
  let waiting: (() => void)[] = [];
  const storage: GatedStorage = {
    memory,
    held: false,
    failing: false,
    release() {
      const go = waiting;
      waiting = [];
      for (const run of go) run();
    },
    open(name, version, upgrade): Promise<Db> {
      if (storage.failing) return Promise.reject(fail('STORAGE_LOST', 'start'));
      if (!storage.held) return memory.open(name, version, upgrade);
      return new Promise<void>((resolve) => waiting.push(resolve)).then(() =>
        memory.open(name, version, upgrade),
      );
    },
  };
  return storage;
}
