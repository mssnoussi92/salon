// Helpers for the source finder's specs (CORE-19c), imported by tests only. Placeholders only
// (AGENTS.md rule 2): provider.example, USER, PASS, "Example" nicknames.
//
// The finder reads what the app would: the real data runtime (the Xtream source, a
// CatalogueRepository per session over the in-memory `salon-cache`, the one scheduler, the byte
// guard) behind the in-process RPC, as the main thread reaches the worker, with CORE-19a's pool
// opening the sessions. Each account is its own panel on provider.example (port 8080 + n), with
// USER/PASS for account 1 and USER<n>/PASS<n> for the others; the transport answers each one from
// the catalogue the test gives it (QA-02b's, which only a test file may import) and records every
// request without its URL.
import {
  flush,
  RecordingLogger,
  testClock,
  type TestClock,
} from '../../data/catalogue.test-support.ts';
import {
  createCategoryTagger,
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type Account,
  type AccountId,
  type AccountStatus,
  type CatalogueKind,
  type CategoryTagger,
  type ErrorCode,
  type ItemSummary,
  type SourceSecrets,
} from '../../domain/index.ts';
import {
  MB,
  writable,
  type Clock,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type Logger,
  type RequestPriority,
  type WritableStore,
} from '../../ports/index.ts';
import { connectDataClient, serveDataClient, type RemoteDataClient } from '../../rpc/index.ts';
import { createInProcessChannel } from '../../rpc/in-process.ts';
import { createDataRuntime } from '../../worker/runtime.ts';
import { gatedStorage } from '../../worker/worker.test-support.ts';
import { ACTIVE } from '../accounts/accounts.test-support.ts';
import { countdownOf } from '../accounts/countdown.ts';
import type { AccountView } from '../accounts/types.ts';
import { createSourceFinder } from './finder.ts';
import { createSourceSessionPool } from './pool.ts';
import { accountOf, nameOf } from './sources.test-support.ts';
import type {
  FinderLimits,
  SourceFinder,
  SourceFinderDeps,
  SourceSessionPool,
  TitleIndex,
} from './types.ts';

export { nameOf };

/** What account `n`'s panel answers to an action (undefined: `[]`). */
type PanelAnswer = (
  n: number,
  action: string,
  params: Readonly<Record<string, string | undefined>>,
  now: number,
) => unknown;

/** One request as a panel saw it. Never its URL: it holds the credentials. */
interface PanelRequest {
  /** The account's number. */
  readonly n: number;
  /** The action, then the category or the item it names: `get_live_streams:6210`. */
  readonly call: string;
  /** An item list that names no category: a whole catalogue (never from a device). */
  readonly whole: boolean;
  readonly priority: RequestPriority | undefined;
  aborted: boolean;
  /** Monotonic ms: when it was sent, and when it ended. */
  readonly from: number;
  to?: number;
}

const ITEM_LISTS = ['get_live_streams', 'get_vod_streams', 'get_series'];

/** The query of a panel URL (`player_api.php?username=…&action=…`), decoded. */
function queryOf(url: string): Readonly<Record<string, string | undefined>> {
  const query: Record<string, string> = {};
  for (const pair of (url.split('?')[1] ?? '').split('&')) {
    const [name = '', value = ''] = pair.split('=');
    if (name !== '')
      query[decodeURIComponent(name)] = decodeURIComponent(value.replace(/\+/g, ' '));
  }
  return query;
}

/** Account `n`'s number from the user name its panel was sent. */
const accountOfUser = (username: string | undefined): number =>
  username === 'USER' ? 1 : Number(username?.slice(4));

/**
 * The panels of every account: answers from `answer`, past-the-limit categories, failures, and
 * requests held until `release()`. An aborted request rejects with AppFailure(UNKNOWN, op), as the
 * web transport does.
 */
class PanelsTransport implements HttpTransport {
  readonly kind = 'fetch';
  readonly canSetRestrictedHeaders = false;
  readonly requests: PanelRequest[] = [];
  /** `<n>:<categoryId>`: past any device's limit. */
  readonly tooLarge = new Set<string>();
  /** `<n>:<action>`: the panel fails with `failWith`. */
  readonly failing = new Set<string>();
  failWith: ErrorCode = 'PROVIDER_DOWN';
  /** How long account `n`'s panel takes; `never`: silent, `refused`: nobody is there. Default: at once. */
  pace: (n: number) => number | 'never' | 'refused' = () => 0;
  /** Then how long an answer takes to come whole, by account and call. Default: at once. */
  bodyPace: (n: number, call: string) => number = () => 0;
  /** Requests wait while it is set, until `release()`. */
  holding = false;
  private held: { readonly record: PanelRequest; readonly go: () => void }[] = [];

  private readonly answer: PanelAnswer;
  private readonly clock: TestClock;

  constructor(answer: PanelAnswer, clock: TestClock) {
    this.answer = answer;
    this.clock = clock;
  }

  send(request: HttpRequest): Promise<HttpResponse> {
    const params = queryOf(request.url);
    const n = accountOfUser(params['username']);
    const action = params['action'] ?? '';
    const target =
      params['category_id'] ?? params['series_id'] ?? params['vod_id'] ?? params['stream_id'];
    const record: PanelRequest = {
      n,
      call: target === undefined ? action : `${action}:${target}`,
      whole: ITEM_LISTS.includes(action) && (params['category_id'] ?? '') === '',
      priority: request.priority,
      aborted: false,
      from: this.clock.monotonic(),
    };
    this.requests.push(record);
    const pace = this.pace(n);
    const run = (): Promise<HttpResponse> => {
      if (request.signal?.aborted === true) return Promise.reject(fail('UNKNOWN', request.op));
      if (this.failing.has(`${String(n)}:${action}`)) {
        return Promise.reject(fail(this.failWith, request.op));
      }
      const category = params['category_id'];
      if (request.maxBytes !== undefined && this.tooLarge.has(`${String(n)}:${category ?? ''}`)) {
        return Promise.reject(
          fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: request.maxBytes + 1 }),
        );
      }
      const body = JSON.stringify(this.answer(n, action, params, this.clock.now()) ?? []);
      const bodyMs = this.bodyPace(n, record.call);
      const left = record.from + (request.timeoutMs ?? 10_000) - this.clock.monotonic();
      const end = (): string => {
        record.to = this.clock.monotonic();
        return body;
      };
      return Promise.resolve({
        status: 200,
        finalUrl: request.url,
        text: () =>
          bodyMs === 0
            ? Promise.resolve(end())
            : this.after(Math.min(bodyMs, left), request, record).then(() => {
                if (bodyMs > left) throw fail('PROVIDER_UNREACHABLE', request.op);
                return end();
              }),
      });
    };
    const gone = (): Promise<never> => Promise.reject(fail('PROVIDER_UNREACHABLE', request.op));
    const ended = (answer: Promise<HttpResponse>): Promise<HttpResponse> =>
      answer.catch((caught: unknown) => {
        record.to = this.clock.monotonic();
        throw caught;
      });
    if (pace === 'refused') return ended(gone());
    if (pace === 'never') {
      // As the web transport ends a request nobody answers: at its time limit.
      return ended(this.after(request.timeoutMs ?? 10_000, request, record).then(gone));
    }
    if (pace !== 0) return ended(this.after(pace, request, record).then(run));
    if (!this.holding) return ended(run());
    return new Promise<HttpResponse>((resolve, reject) => {
      const signal = request.signal;
      const onAbort = (): void => {
        record.aborted = true;
        this.held = this.held.filter((entry) => entry.go !== go);
        reject(fail('UNKNOWN', request.op));
      };
      const go = (): void => {
        signal?.removeEventListener('abort', onAbort);
        run().then(resolve, reject);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.held.push({ record, go });
    });
  }

  /** `ms` later; an aborted request rejects at once. */
  private after(ms: number, { op, signal }: HttpRequest, record: PanelRequest): Promise<void> {
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        cancel();
        record.aborted = true;
        record.to = this.clock.monotonic();
        reject(fail('UNKNOWN', op));
      };
      const cancel = this.clock.after(ms, () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Answers every request held now, or account `n`'s only. */
  release(n?: number): void {
    const held = this.held.filter(({ record }) => n === undefined || record.n === n);
    this.held = this.held.filter((entry) => !held.includes(entry));
    for (const entry of held) entry.go();
  }

  /** The requests waiting now, as `<n>:<call>`. */
  pending(): string[] {
    return this.held.map(({ record }) => `${String(record.n)}:${record.call}`);
  }
}

/** The statuses a test gives an account; the others are ACTIVE. */
export const EXPIRED: AccountStatus = { ...ACTIVE, state: 'expired' };
export const BANNED: AccountStatus = { ...ACTIVE, state: 'banned' };
export const DISABLED: AccountStatus = { ...ACTIVE, state: 'disabled' };
export const UNKNOWN_STATUS: AccountStatus = { state: 'unknown', checkedAt: ACTIVE.checkedAt };

export interface FinderSetup {
  readonly answer: PanelAnswer;
  /** The saved accounts (1 to 99) in saved order; account 1 is the active one. Default 1, 2, 3. */
  readonly accounts?: readonly number[];
  readonly statuses?: Readonly<Record<number, AccountStatus>>;
  readonly limits?: Partial<FinderLimits>;
  /** What each library shows (CORE-20). Default: all of it. */
  readonly choices?: SourceFinderDeps['choices'];
  /** The accounts' indexes on the home server (CORE-21). Default: none. */
  readonly index?: (parts: { readonly clock: Clock; readonly log: Logger }) => TitleIndex;
  /** What plays or starts (CORE-21b). Default: nothing does. */
  readonly playback?: SourceFinderDeps['playback'];
  /** Accounts on another one's server, by number: `{ 3: 2 }`. Default: each on its own. */
  readonly servers?: Readonly<Record<number, number>>;
  /** What tags the categories. Default: the rules of the app. */
  readonly tagger?: CategoryTagger;
  /** The secrets are read some microtasks later, as from a real store. Default: at once. */
  readonly slowSecrets?: boolean;
}

/** `rules`, by default the languages' alone, which can't be loaded until `works` is true (CORE-18c). */
export function lateTagger(rules = createCategoryTagger()): CategoryTagger & { works: boolean } {
  const late = {
    version: rules.version,
    works: false,
    load: () => (late.works ? rules.load() : Promise.reject(new Error('not here'))),
  };
  return late;
}

export interface TestFinder {
  readonly finder: SourceFinder;
  readonly pool: SourceSessionPool;
  readonly client: RemoteDataClient;
  readonly transport: PanelsTransport;
  readonly clock: TestClock;
  /** The finder's own logger. */
  readonly log: RecordingLogger;
  readonly secrets: Map<AccountId, SourceSecrets>;
  /** The finder's holds as `hold:<purpose>:<n>` and their releases as `release:<n>`. */
  readonly holds: string[];
  readonly views: WritableStore<readonly AccountView[]>;
  id(n: number): AccountId;
  record(n: number): Account;
  /** Account 1's item as its screen read it (that category's contents, cached). */
  item(kind: CatalogueKind, categoryId: string, id: string): Promise<ItemSummary>;
  /** Account `n`'s requests, as `<call>`. */
  sent(n: number): string[];
  /** Forgets the requests and the holds seen so far. */
  clear(): void;
  close(): void;
}

function recordOf(n: number, order: number, server: number): Account {
  const port = 8080 + server;
  const sourceKey = sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port });
  return {
    ...accountOf(n),
    config: { baseUrl: `http://provider.example:${String(port)}` },
    sourceKey,
    libraryKey: libraryKeyOf(sourceKey),
    order,
    isActive: n === 1,
  };
}

function viewOf(account: Account, status: AccountStatus, now: number): AccountView {
  return {
    id: account.id,
    sourceType: account.sourceType,
    nickname: account.nickname,
    maskedHost: 'http://pro•••:8080',
    order: account.order,
    isActive: account.isActive,
    status,
    countdown: countdownOf(status, now),
    checkError: null,
    checking: false,
  };
}

/**
 * The finder over the pool, the RPC and the runtime, account 1 active (its `active` hold open)
 * with its three category lists read, as Home and the sections leave them.
 */
export async function setupFinder(setup: FinderSetup): Promise<TestFinder> {
  const clock = testClock();
  const transport = new PanelsTransport(setup.answer, clock);
  const runtime = createDataRuntime({
    tagger: setup.tagger ?? createCategoryTagger(),
    transport,
    clock,
    log: new RecordingLogger(),
    storage: gatedStorage(),
    limits: { maxCategoryBytes: 4 * MB },
    random: () => 0,
  });
  const { port1, port2 } = createInProcessChannel();
  const server = serveDataClient(port2, runtime);
  const client = connectDataClient(port1);

  const saved = setup.accounts ?? [1, 2, 3];
  const records = new Map<AccountId, Account>();
  const secrets = new Map<AccountId, SourceSecrets>();
  saved.forEach((n, index) => {
    const account = recordOf(n, index + 1, setup.servers?.[n] ?? n);
    records.set(account.id, account);
    const suffix = n === 1 ? '' : String(n);
    secrets.set(account.id, { username: `USER${suffix}`, password: `PASS${suffix}` });
  });
  const id = (n: number): AccountId => accountOf(n).id;
  const record = (n: number): Account => {
    const account = records.get(id(n));
    if (account === undefined) throw new Error(`account ${String(n)} is not saved`);
    return account;
  };
  const views = writable<readonly AccountView[]>(
    saved.map((n) => viewOf(record(n), setup.statuses?.[n] ?? ACTIVE, clock.now())),
  );

  const pool = createSourceSessionPool({
    data: client,
    secrets: {
      async get(accountId) {
        if (setup.slowSecrets === true) await flush(50);
        return secrets.get(accountId);
      },
    },
    account: (accountId) => records.get(accountId),
    clock,
    log: new RecordingLogger(),
  });
  const holds: string[] = [];
  const log = new RecordingLogger();
  const finder = createSourceFinder({
    pool: {
      async hold(accountId, purpose, op) {
        holds.push(`hold:${purpose}:${nameOf(accountId)}`);
        const held = await pool.hold(accountId, purpose, op);
        return {
          ...held,
          release: () => {
            holds.push(`release:${nameOf(accountId)}`);
            held.release();
          },
        };
      },
    },
    data: client,
    accounts: views,
    account: (accountId) => records.get(accountId),
    clock,
    log,
    ...(setup.limits === undefined ? {} : { limits: setup.limits }),
    ...(setup.choices === undefined ? {} : { choices: setup.choices }),
    ...(setup.index === undefined ? {} : { index: setup.index({ clock, log }) }),
    ...(setup.playback === undefined ? {} : { playback: setup.playback }),
  });

  await pool.hold(id(1), 'active', 'start');
  for (const kind of ['live', 'movie', 'series'] as const) {
    await client.catalogue(id(1)).categories(kind);
  }
  transport.requests.length = 0;

  return {
    finder,
    pool,
    client,
    transport,
    clock,
    log,
    secrets,
    holds,
    views,
    id,
    record,
    async item(kind, categoryId, itemId) {
      const items = await client.catalogue(id(1)).items(kind, categoryId);
      const found = items.data.find((item) => item.id === itemId);
      if (found === undefined) throw new Error(`no item ${itemId} in ${categoryId}`);
      return found;
    },
    sent: (n) => transport.requests.filter((r) => r.n === n).map((r) => r.call),
    clear() {
      transport.requests.length = 0;
      holds.length = 0;
    },
    close() {
      finder.forget();
      pool.dispose();
      server.close();
      client.close();
    },
  };
}
