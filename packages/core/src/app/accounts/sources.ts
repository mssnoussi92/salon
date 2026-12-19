// The source types the account services know (CORE-11a; 03 §3.4.2, §8.1). Only the pure half of
// each source is imported here (the address clean-up, the config and its SourceKey): the provider
// stays in the data runtime, out of the main thread's bundle.
import type { SourceType } from '../../domain/index.ts';
import {
  parseXtreamConfig,
  splitXtreamAccount,
  xtreamSourceKey,
} from '../../sources/xtream/config.ts';
import type { AccountSource } from './types.ts';

/** Xtream (v0.1): `{ baseUrl, username, password }` → `{ baseUrl }` and the two secrets. */
export const xtreamAccountSource: AccountSource = {
  type: 'xtream',
  split(form) {
    const parts = splitXtreamAccount(form);
    return parts.ok
      ? { ok: true, value: { config: parts.value.config, secrets: parts.value.secrets } }
      : parts;
  },
  read(config) {
    const parsed = parseXtreamConfig(config);
    if (!parsed.ok) return null;
    return { config: parsed.value, sourceKey: xtreamSourceKey(parsed.value) };
  },
};

/** The default list: Xtream only (v0.1; M3U and Stalker are Later). */
export const ACCOUNT_SOURCES: readonly AccountSource[] = [xtreamAccountSource];

export function sourceOf(
  sources: readonly AccountSource[],
  type: SourceType,
): AccountSource | undefined {
  return sources.find((source) => source.type === type);
}
