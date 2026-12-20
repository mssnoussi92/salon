// @salon/test-fixtures/accounts: three overlapping placeholder catalogues for the several-accounts
// work (QA-02b; ADR-0020 §8), each served by its own mock provider (mock-provider/README.md).
// Test code only, no Node built-ins.
//
//   import { MOCK_ACCOUNT_CATALOGUES, copiesOf } from '@salon/test-fixtures/accounts';
//   copiesOf('info');   // a's 611001, b's 621001 and 621002, c's 631001
export {
  MOCK_ACCOUNT_CATALOGUES,
  MOCK_CASES,
  MOCK_CATALOGUES,
  copiesOf,
  episodeId,
  isMockCatalogueName,
  type MockAccountCatalogue,
  type MockCase,
  type MockCatalogueName,
  type MockCategory,
  type MockChannel,
  type MockCopy,
  type MockCredentials,
  type MockFilm,
  type MockItemKind,
  type MockShow,
} from './catalogues.ts';
export { accountFixtureStore, type AccountFixtureStoreOptions } from './store.ts';
export { accountAnswer, hasStream } from './xtream.ts';
