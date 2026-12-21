// Each playback and catalogue condition through the fixture panel (US-51b; 07 §4.3 row 46; PRD
// US-51, §5.5; 03 §6.1–§6.3): the Xtream provider over FixtureTransport, which answers as the mock
// provider does, in process (QA-01b's scenarios `offline`, `unreachable`, `timeout`,
// `server-error`, `refused-login` and the account fixtures `active`, `expired`, `disabled`,
// `banned`), behind the real RequestScheduler. A list or a film page rejects with its AppError; the
// real failure classifier, with the provider's own account check, turns a stream the mock refuses
// (403), lost (404), broken (503) or one the device can't decode into the player's. Each AppError
// then goes through the table as its screen shows it: the condition, the actions the screen can
// offer in their order, the facts its words use (the account check's expiry and screens), the
// offline wait. The words in English and French are the UI's (ui/features/errors). Placeholders
// only (AGENTS.md rule 2): the panel is provider.example, the account USER / PASS.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AccountStatus, AppError } from '../../domain/index.ts';
import { writable, type EngineError, type SourceProvider } from '../../ports/index.ts';
import { createFailureClassifier } from '../playback/classify.ts';
import { film, vodContext } from '../playback/testing/fixtures.ts';
import { describeError, type ErrorAction, type ErrorContext } from './table.ts';

/** FixtureTransport's `use`, as the provider tests call it. */
interface FixtureTransport {
  use(scenario: string, options?: { readonly status?: number }): void;
}

/** The test-fixtures harness (packages/test-fixtures/src/xtream/harness.ts), as this test uses it. */
interface Harness {
  setupProvider(): {
    readonly clock: { advance(ms: number): Promise<void> };
    readonly transport: FixtureTransport;
    readonly provider: SourceProvider;
  };
  failureOf(promise: Promise<unknown>): Promise<AppError>;
  collect(pages: AsyncIterable<unknown>): Promise<unknown>;
}

let harness: Harness;
beforeAll(async () => {
  // Test files may import the fixtures (depcruise `fixtures-in-tests-only`); read at run time, as
  // the UI's tests read QA-04's catalogue, so the core's types don't take in Node's.
  harness = await vi.importActual<Harness>('../../../../test-fixtures/src/xtream/harness.ts');
});

/** The fixture panel's movie category and a film in it. */
const VOD_CATEGORY = '9201';
const FILM_ID = '92001';

/** What each screen can do (browse's grid, the film and series pages, the player's panel). */
const SCREEN: Readonly<Record<'list' | 'detail' | 'player', readonly ErrorAction[]>> = {
  list: ['retry', 'back'],
  detail: ['retry', 'back'],
  player: ['open-external', 'retry', 'back'],
};

/** The actions `error` shows on `screen`, in the table's order. */
function shown(
  error: AppError,
  screen: keyof typeof SCREEN,
  context: ErrorContext = {},
): ErrorAction[] {
  return describeError(error, context).actions.filter((action) => SCREEN[screen].includes(action));
}

/** A list call under `scenario`, past the scheduler's retries: what the grid shows. */
async function listFailure(scenario: string, status?: number): Promise<AppError> {
  const { clock, provider, transport } = harness.setupProvider();
  transport.use(scenario, status === undefined ? {} : { status });
  const failure = harness.failureOf(harness.collect(provider.listItems('movie', VOD_CATEGORY)));
  // Long enough for every retry (1, 2, 4 s) of a 30-s list call (03 §6.2).
  await clock.advance(4 * 30_000 + 10_000);
  return failure;
}

/** A start the engine reports as `engine`, classified with the panel's account check. */
async function startFailure(
  engine: EngineError,
  scenario: string,
  online = true,
): Promise<{ error: AppError; status: AccountStatus | null }> {
  const { clock, provider, transport } = harness.setupProvider();
  if (scenario !== 'ok') transport.use(scenario);
  let status: AccountStatus | null = null;
  const classify = createFailureClassifier({
    online: writable(online),
    // The session's `refreshStatus(id, 'play-refused')`: the header shows what it read.
    check: async (_id, signal) => {
      status = await provider.checkAccount({ signal });
      return status;
    },
  });
  const ctx = vodContext(film(FILM_ID, 'mkv'));
  const result = classify({ phase: 'start', engine }, ctx, new AbortController().signal);
  await clock.advance(20_000);
  return { error: await result, status };
}

describe('the catalogue conditions, from the fixture panel to the grid and the detail pages', () => {
  it('device offline: Try again, and again by itself once the device is back (03 §6.1)', async () => {
    const error = await listFailure('offline');
    expect(error).toEqual({ code: 'DEVICE_OFFLINE', op: 'load-category' });
    const description = describeError(error);
    expect(description.condition).toBe('device-offline');
    expect(description.whenOnline).toBe(true);
    expect(shown(error, 'list')).toEqual(['retry']);
  });

  it('provider unreachable, or no answer in time: Try again, nothing by itself', async () => {
    for (const scenario of ['unreachable', 'timeout']) {
      const error = await listFailure(scenario);
      expect(error.code, scenario).toBe('PROVIDER_UNREACHABLE');
      const description = describeError(error);
      expect(description.condition).toBe('provider-unreachable');
      expect(description.place).toBe('area');
      expect(description.whenOnline).toBe(false);
      expect(shown(error, 'list')).toEqual(['retry']);
    }
  });

  it('provider down: its status for the words, Try again only, no retry by itself', async () => {
    for (const status of [503, 521]) {
      const error = await listFailure('server-error', status);
      expect(error).toEqual({ code: 'PROVIDER_DOWN', op: 'load-category', httpStatus: status });
      const description = describeError(error);
      expect(description.facts.httpStatus).toBe(status);
      expect(description.autoRetry).toBeNull();
      expect(description.whenOnline).toBe(false);
      expect(shown(error, 'list')).toEqual(['retry']);
    }
  });

  it('a login the provider refuses on a list: the account’s condition, Try again', async () => {
    const error = await listFailure('refused-login');
    expect(error.code).toBe('AUTH_REFUSED');
    expect(describeError(error).condition).toBe('login-refused');
    // Replace (US-08), Switch account (US-07) and Check account (US-50) show once they are built.
    expect(shown(error, 'list')).toEqual(['retry']);
  });

  it('a film page whose details the provider can’t give: Try again (the page has its Back)', async () => {
    const { clock, provider, transport } = harness.setupProvider();
    transport.use('server-error');
    if (provider.getMovieDetail === undefined) throw new Error('the Xtream provider has details');
    const failure = harness.failureOf(provider.getMovieDetail(FILM_ID));
    await clock.advance(30_000);
    const error = await failure;
    expect(error).toEqual({ code: 'PROVIDER_DOWN', op: 'load-detail', httpStatus: 503 });
    expect(describeError(error).place).toBe('area');
    expect(shown(error, 'detail')).toEqual(['retry']);
  });
});

describe('the playback conditions, from the mock’s stream answers to the player’s panel', () => {
  it('account busy: the stream refused (403) while the account is Active; one retry after 3 s', async () => {
    const { error, status } = await startFailure({ kind: 'http', httpStatus: 403 }, 'ok');
    expect(error).toEqual({ code: 'ACCOUNT_BUSY', op: 'play', httpStatus: 403 });
    expect(status?.state).toBe('active');
    const maxConnections = status?.maxConnections;
    if (maxConnections === undefined) throw new Error('the mock reports the screens it allows');
    expect(maxConnections).toBe(1);
    const description = describeError(error, { maxConnections });
    expect(description.condition).toBe('account-busy');
    expect(description.autoRetry).toEqual({ afterMs: 3000, times: 1 });
    expect(description.facts.maxConnections).toBe(1);
    expect(shown(error, 'player')).toEqual(['retry', 'back']);
    // US-51 AC2: Switch account where another saved account is Active (US-07 passes it).
    expect(describeError(error, { canSwitch: true }).actions).toEqual([
      'retry',
      'switch-account',
      'back',
    ]);
  });

  it('a film that fails on html5 with no status, the account Active (BUG-PLY-13): this video isn’t playing, Try again, Back', async () => {
    const { error, status } = await startFailure({ kind: 'network', mediaErrorCode: 4 }, 'ok');
    expect(status?.state).toBe('active');
    expect(error).toMatchObject({ code: 'STREAM_FAILED', op: 'play' });
    expect(describeError(error, { container: 'mp4' }).condition).toBe('stream-failed');
    expect(describeError(error, { live: true }).condition).toBe('channel-failed');
    expect(shown(error, 'player')).toEqual(['retry', 'back']);
  });

  it('account expired: the date the account check read, for the words', async () => {
    const { error, status } = await startFailure({ kind: 'network' }, 'expired');
    expect(error.code).toBe('ACCOUNT_EXPIRED');
    expect(status?.state).toBe('expired');
    const expiresAt = status?.expiresAt;
    if (typeof expiresAt !== 'number') throw new Error('the expired fixture has a date');
    const description = describeError(error, { expiresAt });
    expect(description.condition).toBe('account-expired');
    expect(description.facts.expiresAt).toBe(expiresAt);
    expect(shown(error, 'player')).toEqual(['retry', 'back']);
  });

  it('account disabled or banned: "Account disabled"', async () => {
    for (const scenario of ['disabled', 'banned']) {
      const { error } = await startFailure({ kind: 'network' }, scenario);
      expect(error.code, scenario).toBe('ACCOUNT_DISABLED');
      expect(describeError(error).condition).toBe('account-disabled');
    }
  });

  it('title removed: the stream answers 404, Back only', async () => {
    const { error } = await startFailure({ kind: 'http', httpStatus: 404 }, 'ok');
    expect(error).toEqual({ code: 'TITLE_REMOVED', op: 'play', httpStatus: 404 });
    expect(describeError(error).condition).toBe('title-removed');
    expect(shown(error, 'player')).toEqual(['back']);
  });

  it('provider down: the stream answers 503, or the account check finds it down', async () => {
    const stream = await startFailure({ kind: 'http', httpStatus: 503 }, 'ok');
    expect(stream.error).toEqual({ code: 'PROVIDER_DOWN', op: 'play', httpStatus: 503 });
    expect(shown(stream.error, 'player')).toEqual(['retry', 'back']);
    const check = await startFailure({ kind: 'network' }, 'server-error');
    expect(check.error.code).toBe('PROVIDER_DOWN');
    const unreachable = await startFailure({ kind: 'network' }, 'unreachable');
    expect(unreachable.error.code).toBe('PROVIDER_UNREACHABLE');
    expect(describeError(unreachable.error).place).toBe('play');
  });

  it('device offline: Play shows it, and plays again by itself once the device is back', async () => {
    const { error, status } = await startFailure({ kind: 'network' }, 'ok', false);
    expect(error).toEqual({ code: 'DEVICE_OFFLINE', op: 'play' });
    // Offline: the classifier sends nothing, not even the account check.
    expect(status).toBeNull();
    expect(describeError(error).whenOnline).toBe(true);
    expect(shown(error, 'player')).toEqual(['retry', 'back']);
  });

  it('a format this device can’t play: its container, another app, Try here anyway, Back', async () => {
    const { error } = await startFailure({ kind: 'format', mediaErrorCode: 4 }, 'ok');
    expect(error).toEqual({ code: 'FORMAT_UNSUPPORTED', op: 'play' });
    const description = describeError(error, { container: 'mkv' });
    expect(description.condition).toBe('format-unsupported');
    expect(description.facts.container).toBe('mkv');
    expect(shown(error, 'player')).toEqual(['open-external', 'retry', 'back']);
  });

  it('keeps every Details line free of the account, the host and a stream path (US-51 AC3)', async () => {
    const errors = [
      (await startFailure({ kind: 'http', httpStatus: 403 }, 'ok')).error,
      (await startFailure({ kind: 'network' }, 'expired')).error,
      await listFailure('server-error', 521),
      await listFailure('refused-login'),
    ];
    for (const error of errors) {
      expect(describeError(error).details).not.toMatch(
        /USER|PASS|provider\.example|\/movie\/|\/live\//,
      );
    }
  });
});
