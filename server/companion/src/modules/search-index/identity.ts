// An index's name (CMP-03a; ADR-0011 §1; US-37 AC4): an HMAC with this instance's own key, so the
// file and the device's record say nothing of the provider or the user, and nobody can try hosts and
// user names against them.
//
// Whether two accounts of one panel have the same stream IDs was never measured (G0-9, docs/09), so
// the login names the index: a replaced trial account gets a build of its own. Should G0-9 pass, a
// second rule names it by the host and the fingerprint of the category lists. The first word keeps
// the two rules' names apart, and a device keeps whatever ID the last answer gave.
import { createHmac } from 'node:crypto';
import { parseIndexId, type IndexId, type SourceKey, type SourceSecrets } from '@salon/core/domain';

const sign = (key: Buffer, words: readonly unknown[]): string =>
  createHmac('sha256', key).update(JSON.stringify(words)).digest('hex');

export function indexIdOf(key: Buffer, sourceKey: SourceKey, username: string): IndexId {
  const id = parseIndexId(sign(key, ['login', sourceKey, username]).slice(0, 32));
  if (id === null) throw new RangeError('indexIdOf: not 32 hex characters');
  return id;
}

/** A provider's server, for its build of the day (server-days.ts): its own first word, so it is no index's. */
export const serverMarkOf = (key: Buffer, sourceKey: SourceKey): string =>
  sign(key, ['server', sourceKey]).slice(0, 32);

/**
 * Tells one login from another without keeping either: the index ID holds no password. In memory
 * only, while a build runs and for the rest after a refused one (builds.ts).
 */
export const loginMarkOf = (key: Buffer, { username, password }: SourceSecrets): string =>
  sign(key, ['refused', username, password]);
