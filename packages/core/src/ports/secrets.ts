// Where account credentials live (03 §3.4.7, §5.6; ADR-0007 §6; ACC-15). Contract file (CORE-01):
// a change needs an ADR. The type name `SecretStore` is a storage sink for the lint rule
// `salon/no-raw-stream-url-log` (FND-05): keep it.
import type { AccountId, SourceSecrets } from '../domain/index.ts';

export interface SecretStore {
  /**
   * Web (v0.1): `salon-library/secrets` for the app's origin, no in-page encryption (the key would
   * sit next to the data, PRD S2). The Android app: the Keystore, through `secrets.*`
   * (ports/native.ts; AND-03b).
   */
  readonly protection: 'origin-storage' | 'os-keystore';
  get(id: AccountId): Promise<SourceSecrets | undefined>;
  set(id: AccountId, secrets: SourceSecrets): Promise<void>;
  delete(id: AccountId): Promise<void>;
  /** "Remove all accounts from this device". */
  clear(): Promise<void>;
}
