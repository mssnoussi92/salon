// What depends on where the app runs (AND-03; ADR-0021 §2): app.ts takes it from here, and from
// nowhere else. On the web this file only passes on, so it adds nothing to the download. The Android
// build puts android/platform.ts in its place (vite.android.config.ts), with the same names and types
// (android/start.test.ts holds it to them).
export { createCompanionClient, createLibrarySecretStore } from '@salon/core/app';
export {
  CAPABILITY_TABLE,
  KEY_MAP_TABLE,
  capabilityProfileFor,
  keyMapFor,
} from '@salon/core/capabilities';
export {
  createHlsjsEngineFactory,
  createHtml5EngineFactory,
  createWebExternalPlayer,
  createWebLifecycle,
} from '@salon/platform-web';
export { createInputSource, createShell } from '@salon/ui';
export { WEB_COMPANION_BASE_URL } from './companion-base.ts';
export { webDevice } from './device.ts';
export { createFetchTransport } from './page-transport.ts';
