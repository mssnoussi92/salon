// Search on a device, end to end (CORE-16; US-37, US-69): the app's own services (./search-device.ts)
// and data worker, the companion behind `pnpm companion:dev`, the mock provider's three accounts, all
// over HTTP on loopback. The first is in use, the second is slow, and the third refuses the companion's
// build. In a browser with the test build's worker, and timed: ./search-check.ts. The rules one by one,
// on a fake clock: packages/core/src/app/search/search-service.test.ts. Placeholders and invented
// names only.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCategoryTagger, fail } from '@salon/core/domain';
import type { HttpTransport } from '@salon/core/ports';
import { serveDataWorker } from '@salon/core/worker';
import { startMockAccounts, type MockProvider } from '@salon/test-fixtures/mock-provider';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../../../packages/core/src/data/memory-storage.test-support.ts';
import { systemClock } from '../src/modules/search-index/clock.ts';
import { startDev, type DevServer } from './dev.ts';
import { cardsIn, startDevice, type SearchDevice } from './search-device.ts';

/** Three builds one after another: from source they outlast it on a busy machine. */
vi.mock(import('node:worker_threads'), async (original) => {
  const { withReleaseWorker } =
    await import('../src/modules/search-index/release-worker.test-support.ts');
  return withReleaseWorker(await original());
});

vi.setConfig({ testTimeout: 120_000 });
/** Until it is so: the time only ends a hang. */
const SOON = { timeout: 50_000, interval: 20 };
/** Without the accent, as people type; and with other letters than the catalogues'. */
const FRENCH = 'film etrange';
const ARABIC = 'قناه مثال الاولي';

const undo: (() => unknown)[] = [];
let mocks: MockProvider[];
let dev: DevServer;

/** Any status is an answer, everything else is a failure without one: platform-web's rule. */
const http: HttpTransport = {
  kind: 'fetch',
  canSetRestrictedHeaders: false,
  async send({ url, method = 'GET', headers = {}, body = null, timeoutMs, signal, op }) {
    // Ten times what the app gives: its limits are for a network, and this machine may be busy.
    const limit = AbortSignal.timeout(10 * timeoutMs);
    const signals = signal === undefined ? [limit] : [limit, signal];
    try {
      const answer = await fetch(url, { method, headers, body, signal: AbortSignal.any(signals) });
      const text = await answer.text();
      return { status: answer.status, finalUrl: url, text: () => Promise.resolve(text) };
    } catch {
      throw fail(signal?.aborted === true ? 'UNKNOWN' : 'PROVIDER_UNREACHABLE', op);
    }
  },
};

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'salon-search-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Salon</title>');
  undo.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  mocks = await startMockAccounts(['a', 'b', 'c']);
  for (const mock of mocks) undo.push(() => mock.close());
  dev = await startDev({ port: 0, dir, companion: true, log: { write: () => true } });
  undo.push(() => dev.close());
});
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

/** The device, its data worker at the other end of a real message port. */
async function device(): Promise<SearchDevice> {
  const { port1, port2 } = new MessageChannel();
  serveDataWorker(port2, {
    tagger: createCategoryTagger(),
    transport: http,
    clock: systemClock,
    storage: createMemoryStorage(),
  });
  const started = await startDevice({
    worker: port1,
    storage: createMemoryStorage(),
    http,
    baseUrl: `${dev.origins[0]}/api/v1`,
    clock: systemClock,
    logins: mocks.map(({ url: baseUrl, credentials }) => ({ baseUrl, ...credentials })),
    // The companion answers a device 300 times a minute: at 50 ms, a busy machine used them up.
    limits: { pollMs: 200 },
    pages: { stayMs: 50 },
  });
  undo.push(() => {
    started.stop();
    port1.close();
  });
  return started;
}

it('three accounts, one slow and one refused, in French and in Arabic, then without the companion', async () => {
  const t = await device();
  // Opened on this device before: the second's and the third's French films.
  expect(await t.openFilms(1, 'French')).toBeGreaterThan(0);
  expect(await t.openFilms(2, 'France')).toBeGreaterThan(0);
  mocks[1]?.use('ok', { route: 'get_vod_streams', latencyMs: 4_000, times: 1 });
  mocks[2]?.use('refused-login', { route: 'api' });
  const visit = t.search.open();
  expect(visit.line.get()).toEqual({ say: 'soon', wait: 'minutes' });

  // The first index is there, the second is being built.
  const [first, second, third] = t.ids;
  const builds = (): string[] => t.indexes.plan.get().map(({ phase }) => phase.at);
  await expect.poll(builds, SOON).toEqual(['rest', 'running', 'waiting']);
  visit.type(FRENCH);
  visit.submit();
  const cards = (): string[] => cardsIn(t, visit.view.get());
  const answered = (query: string) =>
    expect
      .poll(() => [visit.view.get().query, visit.view.get().busy], SOON)
      .toEqual([query, false]);
  await answered(FRENCH);
  // One film for one year, as in Movies, though "France …" says no language (ADR-0020 §13.1).
  expect(cards()).toEqual(['Example Le Film Étrange 1 2 3']);
  expect(visit.line.get()).toEqual({ say: 'soon-for', count: 2 });

  // The second's comes, and the third's never does: its provider said no.
  await expect.poll(builds, SOON).toEqual(['rest', 'rest', 'gave-up']);
  expect(visit.line.get()).toEqual({ say: 'limited-for', count: 1, accountId: third });
  expect([first, second].every((id) => id !== undefined && t.indexes.refOf(id) !== null)).toBe(
    true,
  );
  // A channel of the third was never opened here: the other two have it.
  visit.type(ARABIC);
  await answered(ARABIC);
  expect(cards()).toEqual(['AR: قناة مثال الأولى HD 1 2']);

  // Without the companion: what was opened on this device, and the line says it.
  await dev.close();
  visit.type(FRENCH);
  await answered(FRENCH);
  expect(cards()).toEqual(['EXAMPLE LE FILM ETRANGE 2018 2 3']);
  expect(visit.line.get()).toEqual({ say: 'limited' });
  visit.close();

  const said = JSON.stringify(t.log());
  expect(said).toContain('search: answered');
  expect(said).not.toMatch(/etrange|Étrange|مثال|USER|PASS|127\.0\.0\.1|Example/);
  // Whole lists were asked by the server alone, and no stream by anybody.
  expect(mocks.map((mock) => mock.counters().streamRequests)).toEqual([0, 0, 0]);
});

it('a smart category asks for the three indexes itself, and reads one list of the two that come (US-64)', async () => {
  const t = await device();
  mocks[2]?.use('refused-login', { route: 'api' });
  const filter = { v: 1, kind: 'movie', languages: ['fr'] } as const;
  const visit = t.smart.open({ id: 'own-a', name: 'Evenings', filter });
  expect(visit.state.get()).toEqual({ s: 'loading' });
  await expect.poll(() => visit.state.get(), SOON).toEqual({ s: 'preparing' });

  const third = { say: 'limited-for', count: 1, accountId: t.ids[2] };
  await expect.poll(() => visit.line.get(), SOON).toEqual(third);
  const cards = (): string[] => {
    const now = visit.state.get();
    return now.s === 'ready' ? cardsIn(t, now) : [now.s];
  };
  // Newest first, and one film for one year; nobody has opened a category on this device.
  await expect
    .poll(cards, SOON)
    .toEqual([
      'Example Grand Film 1 2',
      'Example Le Film Étrange 1 2',
      'Example Voyage 1',
      'Example Petit Film 1',
      'Example Film Seul 1',
      'Example Petit Film 2',
      'Example Night Story 2',
      'EXAMPLE VOYAGE 2',
    ]);
  expect(visit.state.get()).toMatchObject({ s: 'ready', waiting: 0, end: 'whole' });
  visit.close();

  const said = JSON.stringify(t.log());
  expect(said).toContain('smart: the accounts have answered');
  expect(said).not.toMatch(/Evenings|USER|PASS|127\.0\.0\.1|Example/);
  expect(mocks.map((mock) => mock.counters().streamRequests)).toEqual([0, 0, 0]);
});
