// What a profile's rules say this device can't play (CORE-20). Apart from select.ts, which the first
// download has: only the chunks that choose between a title's copies need it.
import type { CapabilityProfile } from '../ports/capabilities.ts';
import { selectRule, type MediaFacts } from './select.ts';

/**
 * The profile's own rule says that this device doesn't play it: nothing in the app does, another app
 * comes first, or its badge says so. The rules alone, never a learned failure, which is about a whole
 * container (`CopyChoice.cannotPlay`), nor a warning ("Likely no sound").
 */
export function ruledOut(
  profile: CapabilityProfile,
  media: MediaFacts,
  engineMajor: number,
): boolean {
  const rule = selectRule(profile, media, engineMajor);
  const first = rule?.routes[0];
  return first === undefined || first.via === 'external' || rule?.badge === 'format-unsupported';
}
