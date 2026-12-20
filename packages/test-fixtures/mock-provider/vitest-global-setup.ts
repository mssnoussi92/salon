// The mock provider for browser tests (PLY-01c's engine contract tests, 03 §8.3; CORE-04d's fetch
// transport tests, 04 §6.3; CORE-07c's data worker): a Vitest global setup, named in the
// platform-web project of vitest.config.ts. It starts one mock per suite on an ephemeral loopback
// port, so test files running side by side never share counters, and gives their base URLs to the
// browser as `inject('mockProviders')[suite]`; the tests drive each mock through its control API.
// Stopped when the run ends. Node only, test code only.
import type { TestProject } from 'vitest/node';
import { startMockProvider, type MockProvider, type MockProviderOptions } from './server.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A mock provider's base URL per suite (`http://127.0.0.1:<port>`). */
    mockProviders: Readonly<Record<string, string>>;
  }
}

/**
 * One mock each: the html5 and hlsjs engine contracts (PLY-01c, PLY-01d), the PlaybackController
 * over each, US-47's release acceptance, the fetch transport, the data worker (CORE-07c), and the
 * whole web app (WSK-01's smoke test).
 */
export const MOCK_SUITES = [
  'html5',
  'html5-controller',
  'hlsjs',
  'hlsjs-controller',
  'release',
  'fetch',
  'data-worker',
  'web-app',
] as const;
type MockSuite = (typeof MOCK_SUITES)[number];

/**
 * A suite's start options. `fetch`, `data-worker` and `web-app`: a 6 MB huge category, above
 * OD-08's starting TV byte guard of 4 MB (ADR-0004 §7) and quicker to build than the default 40 MiB
 * (built once for all three).
 */
const HUGE_6MB: MockProviderOptions = { hugeMinBytes: 6_000_000 };
const SUITE_OPTIONS: Readonly<Partial<Record<MockSuite, MockProviderOptions>>> = {
  fetch: HUGE_6MB,
  'data-worker': HUGE_6MB,
  'web-app': HUGE_6MB,
};

/** What the setup needs of Vitest's TestProject. */
export type ProvidingProject = Pick<TestProject, 'provide'>;

export default async function setup(project: ProvidingProject): Promise<() => Promise<void>> {
  const started: MockProvider[] = [];
  const close = async (): Promise<void> => {
    await Promise.all(started.map((mock) => mock.close()));
  };
  const urls: Record<string, string> = {};
  try {
    for (const suite of MOCK_SUITES) {
      const mock = await startMockProvider(SUITE_OPTIONS[suite]);
      started.push(mock);
      urls[suite] = mock.url;
    }
  } catch (error) {
    await close();
    throw error;
  }
  project.provide('mockProviders', urls);
  return close;
}
