// @salon/test-fixtures/mock-provider: the mock Xtream provider (QA-02; 04 §6.4). Node only, test
// code only (depcruise `fixtures-in-tests-only`). See server.ts for what it serves and
// media/README.md for the synthetic media.
//
//   import { startMockProvider } from '@salon/test-fixtures/mock-provider';
//   const mock = await startMockProvider({ holdMs: 3_000 });
//   const res = await fetch(mock.streamUrl('movie', '92001', 'mp4'), { redirect: 'manual' });
//
// From the command line: `pnpm mock:provider [--port 8899] [--scenario slow] ...` (cli.ts).
export {
  CORS_MODES,
  DEFAULT_CONFIG,
  FIXTURE_ROUTES,
  type CorsMode,
  type MockConfig,
} from './config.ts';
export { SECOND_STREAM_MODES, type MockStreamRecord, type SecondStream } from './streams.ts';
export {
  MOCK_DEFAULT_PORT,
  MOCK_HOSTS,
  MockProvider,
  startMockProvider,
  type MockCounters,
  type MockHost,
  type MockProviderOptions,
  type MockRequestRecord,
  type MockState,
} from './server.ts';
