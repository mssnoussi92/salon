// Whose list it is, by the language tags of its name (US-72; ADR-0024 §2). Apart from read.ts: the main
// thread needs it for a list that nobody has read yet, and none of the reader's words.
import type { LangTag } from '../catalogue.ts';
import { SALON_GROUPS, type SalonGroup } from './about.ts';

const GROUP_OF_TAG: { readonly [T in LangTag]: SalonGroup } = {
  ar: 'ar',
  'dub-ar': 'ar',
  fr: 'fr',
  en: 'en',
  sub: 'sub',
  other: 'other',
};

/** Whose list it is, by language tags: `other` only when they say nothing else. Never empty. */
export function groupsOf(tags: readonly LangTag[]): readonly SalonGroup[] {
  const said = new Set(tags.map((tag) => GROUP_OF_TAG[tag]));
  if (said.size === 0) return ['unsaid'];
  if (said.size > 1) said.delete('other');
  return SALON_GROUPS.filter((group) => said.has(group));
}
