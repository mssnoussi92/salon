// An index's name (CMP-03a; ADR-0011 §1; US-37 AC4): an HMAC with this instance's own key, so the
// file and the device's record say nothing of the provider or the user, and nobody can try hosts and
// user names against them.
//
// Whether two accounts of one panel have the same stream IDs was never measured (G0-9, docs/09), so
// the login names the index: a replaced trial account gets a build of its own. Should G0-9 pass, a
// second rule names it by the host and the fingerprint of the category lists. The first word keeps
// the two rules' names apart, and a device keeps whatever ID the last answer gave.
import { createHmac } from 'node:crypto';
import { parseIndexId, type IndexId, type SourceKey } from '@salon/core/domain';

export function indexIdOf(key: Buffer, sourceKey: SourceKey, username: string): IndexId {
  const named = JSON.stringify(['login', sourceKey, username]);
  const id = parseIndexId(createHmac('sha256', key).update(named).digest('hex').slice(0, 32));
  if (id === null) throw new RangeError('indexIdOf: not 32 hex characters');
  return id;
}
