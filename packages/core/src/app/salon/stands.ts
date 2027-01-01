// In which entries of Salon's own list a category stands, of the languages its name says (US-72, OD-34):
// the rail (./entries.ts) and the question to an index (./questions.ts) must agree, or a title would
// come back by the index into an entry that its list has left.
import { groupsOf, type Category, type SalonGroup } from '../../domain/index.ts';

/** The languages that its name says. Never empty. */
export const saidGroups = ({ about, langTags }: Category): readonly SalonGroup[] =>
  about?.groups ?? groupsOf(langTags);

/**
 * Those it stands in, of what its library shows (`isOn`): none when all are off. Under Arabic one looks
 * for Arabic films, so of films and series
 * - a list with subtitles stands under "Subtitled" alone;
 * - an Arabic list, or one that says no language, whose name says that its films are from elsewhere
 *   (`CategoryAbout.foreign`) leaves that place: for the other languages that its name says, or for
 *   "Other languages" when there are none.
 *
 * One that is dubbed into Arabic stays there. So does any while "Subtitled" is off: nothing is lost.
 */
export function standsIn(
  category: Category,
  isOn: (group: SalonGroup) => boolean,
): readonly SalonGroup[] {
  const { kind, langTags, about } = category;
  const groups = saidGroups(category).filter(isOn);
  if (kind === 'live' || langTags.includes('dub-ar')) return groups;
  if (groups.includes('sub')) return ['sub'];
  if (about?.foreign !== true || langTags.includes('sub')) return groups;
  const left = groups.filter((group) => group !== 'ar' && group !== 'unsaid');
  return left.length > 0 || groups.length === 0 ? left : ['other'];
}
