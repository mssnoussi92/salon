// @salon/core/ports: the interfaces adapters implement and services consume (03 §3.4.2–§3.4.8,
// §3.7, §6.6). TL-owned contract (07 §7.1): changed only through a contract PR, and a port change
// also needs an ADR (04 §7.3). Frozen on 2026-12-08 with the values of decisions-log OD-08: each
// value marked "OD-08 default; revisit after the owner's device test" is a starting value that the
// owner's test may change, as profile data (PLT-03) where it can be.
export * from './capabilities.ts';
export * from './clock.ts';
export * from './companion.ts';
export * from './device.ts';
export * from './external.ts';
export * from './http.ts';
export * from './input.ts';
export * from './launcher.ts';
export * from './lifecycle.ts';
export * from './logger.ts';
export * from './native.ts';
export * from './platform.ts';
export * from './playback.ts';
export * from './player.ts';
export * from './secrets.ts';
export * from './source.ts';
export * from './storage.ts';
export * from './store.ts';
