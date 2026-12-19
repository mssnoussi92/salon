// @salon/test-fixtures: provider fixtures for tests, never bundled (04 §1.7, §6.3; depcruise
// `fixtures-in-tests-only`). Node only (it reads files); `@salon/test-fixtures/transport` is the
// transport alone, without Node built-ins.
//
//   import { createFixtureTransport, fixtureRequest, FIXTURE_IDS } from '@salon/test-fixtures';
//   const http = createFixtureTransport();
//   const res = await http.send(fixtureRequest({ action: 'get_live_streams', category_id: FIXTURE_IDS.liveCategory }));
//
// The synthetic catalogue generator (QA-04) is `@salon/test-fixtures/generate-catalogue`.
export * from './content-languages.ts';
export * from './xtream/constants.ts';
export * from './xtream/manifest.ts';
export * from './xtream/node-store.ts';
export * from './xtream/transport.ts';
