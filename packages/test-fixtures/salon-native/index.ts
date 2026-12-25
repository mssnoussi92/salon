// @salon/test-fixtures/salon-native: the fake Android app of the `SalonNative` bridge (AND-01;
// ADR-0021 §5, §10; core/ports/native.ts), for unit tests and for Playwright. Test code only, no
// Node built-ins. `messages.json`, beside it, holds one sample of each message and the refused ones:
// the Kotlin tests read the same file.
export {
  FAKE_FACTS,
  createFakeSalonNative,
  type FakeNativePlayer,
  type FakeSalonNative,
  type FakeSalonNativeOptions,
} from './fake.ts';
export { installFakeSalonNative, type BrowserPage } from './playwright.ts';
