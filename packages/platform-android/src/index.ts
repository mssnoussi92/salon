// @salon/platform-android: the page's side of the Android app (AND-03; ADR-0021 §3 to §6), over the
// contract of core/ports/native.ts. Only the Android composition imports it (03 §3.1 rule 4): nothing
// of it is in the web's build.
export * from './bridge/index.ts';
export * from './http/index.ts';
export * from './input/index.ts';
export * from './lifecycle/index.ts';
export * from './player/index.ts';
export * from './server/index.ts';
export * from './library/index.ts';
export * from './secrets/index.ts';
