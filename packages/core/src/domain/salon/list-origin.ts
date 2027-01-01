// Where the films and the series of a list were made, by the list's name (US-74; ADR-0024 §1.1, "The
// fallback"): for a title that the film database doesn't know. The home server's alone.
//
//   originOfList('AR | افلام مصرية', 'movie')     // groups ['ar'], places ['egypt']
//   originOfList('AR | مسلسلات تركية', 'series')  // groups ['turkish']
//   originOfList('FR | ACTION', 'movie')          // groups ['fr']
//   originOfList('AR | Subtitled', 'movie')       // none
//
// The language rules know the languages, the codes and the countries. What is here is what each says of
// a film's origin, and a few words that name no language (`Bollywood`). A list's country counts, which
// for its language it doesn't (ADR-0019 §1, rule 4): `Films Korea` may be dubbed, and is made in Korea.
import type { CatalogueKind, LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { startReading } from '../language/name-reader.ts';
import { withPlainLetters } from '../language/plain-letters.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { foldWords } from '../text/normalise.ts';
import type { CountryId } from './about.ts';
import {
  ARAB_PLACES,
  ORIGIN_GROUPS,
  type ArabPlace,
  type Origin,
  type OriginGroup,
} from './origins.ts';
import { readName } from './read.ts';

/** By the language rules' places (`CategoryClassification.places`). Any other says `other`, or `ar`. */
export const LIST_PLACES: Readonly<Partial<Record<OriginGroup, readonly string[]>>> = {
  en: ['uk', 'us', 'ie', 'sco', 'wales', 'au', 'nz'],
  turkish: ['tr'],
  asian: ['cn', 'tw', 'hk', 'jp', 'kr', 'th', 'vn', 'ph', 'idn', 'mys', 'sg', 'as'],
  indian: ['in', 'pk', 'bd', 'lk', 'np', 'punjabi', 'urdu', 'tamil', 'telugu', 'malayalam'],
  spanish: [
    ...['es', 'lat', 'mx', 'arg', 'col', 'chl', 'peru', 'ven', 'ecuador', 'bolivia', 'uru'],
    ...['paraguay', 'cuba'],
  ],
};

/** One word each. Those of a people or a cinema that are no language, so the language rules tag none. */
const WORDS: Readonly<Partial<Record<OriginGroup, readonly string[]>>> = {
  en: [
    ...['Hollywood', 'American', 'Américain', 'Américains', 'Américaine', 'Américaines', 'British'],
    ...['هوليوود', 'هوليود', 'أمريكي', 'أميركي', 'بريطاني'],
  ],
  asian: [
    ...['Asia', 'Asian', 'Asie', 'Asiatique', 'Asiatiques', 'Anime', 'Animes', 'KDrama', 'KDramas'],
    ...['آسيا', 'آسيوي', 'أسيوي', 'أنمي', 'تايلندي', 'فيتنامي', 'فلبيني', 'إندونيسي', 'ماليزي'],
  ],
  indian: ['Bollywood', 'بوليوود', 'بوليود', 'أوردو', 'بنغالي', 'تاميلي'],
  spanish: ['Mexican', 'Mexicain', 'Mexicains', 'لاتيني', 'مكسيكي', 'أرجنتيني', 'كولومبي'],
};
let groupOfWord: ReadonlyMap<string, OriginGroup> | undefined;
const wordTable = (): ReadonlyMap<string, OriginGroup> =>
  (groupOfWord ??= new Map(
    ORIGIN_GROUPS.flatMap((group) =>
      (WORDS[group] ?? []).flatMap(foldWords).map((word) => [word, group] as const),
    ),
  ));

const PLACE_OF: Readonly<Partial<Record<CountryId, ArabPlace>>> = {
  eg: 'egypt',
  tn: 'tunisia',
  ...{ sa: 'gulf', ae: 'gulf', qa: 'gulf', kw: 'gulf', bh: 'gulf', om: 'gulf', gulf: 'gulf' },
  ...{ sy: 'levant', lb: 'levant' },
};

/** What a list's name says of its titles. */
export interface ListOrigin extends Origin {
  /** The name says that they are from elsewhere, maybe without saying where (`CategoryAbout.foreign`). */
  readonly isForeign: boolean;
}

const AS_TAGS = ['ar', 'fr', 'en'] as const satisfies readonly (LangTag & OriginGroup)[];
const groupsOfTags = (tags: readonly LangTag[]): ReadonlySet<OriginGroup> =>
  new Set(AS_TAGS.filter((tag) => tags.includes(tag)));
/** What the language rules tag `other`, by the name of a group. */
const ELSEWHERE = ['turkish', 'asian', 'indian', 'spanish'] as const;

/** The groups that a name says by a country, a people or the language of one country. */
function groupsSaid(name: string, kind: CatalogueKind): Set<OriginGroup> {
  const whole = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
  // The words that are left, as if they were of a channels' list: there the rules know the countries.
  const left = classifyCategory(whole.unclaimed.join(' '), 'live', CONTENT_LANGUAGE_RULES);
  const said = new Set<OriginGroup>();
  for (const { rule, tag } of left.matched) {
    const group = AS_TAGS.find((one) => one === tag);
    if (rule === 'country' && group !== undefined) said.add(group);
  }
  const places = [...whole.places, ...left.places];
  for (const group of ORIGIN_GROUPS) {
    if (LIST_PLACES[group]?.some((place) => places.includes(place)) === true) said.add(group);
  }
  for (const { forms } of startReading(withPlainLetters(name), CONTENT_LANGUAGE_RULES).words) {
    for (const form of forms) {
      const group = wordTable().get(form);
      if (group !== undefined) said.add(group);
    }
  }
  const isOther = whole.tags.includes('other') || left.tags.includes('other');
  if (isOther && !ELSEWHERE.some((group) => said.has(group))) said.add('other');
  return said;
}

/** Without the languages that one only reads or hears there. */
const madeIn = (
  groups: ReadonlySet<OriginGroup>,
  tags: readonly LangTag[],
  isForeign: boolean,
): readonly OriginGroup[] => {
  const isSubtitled = tags.includes('sub');
  const isArabic = !isSubtitled && !isForeign && !tags.includes('dub-ar');
  return ORIGIN_GROUPS.filter(
    (group) =>
      groups.has(group) && (group !== 'ar' || isArabic) && (group !== 'fr' || !isSubtitled),
  );
};

/**
 * - A country, a people or the language of one country says more than the list's own language: `FR |
 *   Turkish` and `AR | Turkish` are Turkish.
 * - A list with subtitles is neither in Arabic nor in French: that is what one reads (`FR | VOSTFR`).
 *   One dubbed into Arabic, or foreign by its name, isn't Arabic (OD-34).
 */
export function originOfList(name: string, kind: CatalogueKind): ListOrigin {
  const { langTags: tags, reading } = readName(name, kind);
  const isForeign = reading.foreign === true;
  const said = groupsSaid(name, kind);
  if (reading.countries.length > 0) said.add('ar');
  const groups = madeIn(said.size > 0 ? said : groupsOfTags(tags), tags, isForeign);
  const places = new Set(reading.countries.map((id) => PLACE_OF[id] ?? 'elsewhere'));
  return {
    groups,
    places: groups.includes('ar') ? ARAB_PLACES.filter((place) => places.has(place)) : [],
    isForeign,
  };
}

/**
 * What all the lists of a title say of it. `tags`: the title's, as its chips have them: those of its
 * lists, and those of its own name. They count alone when no list says a group. A title that one list,
 * or its name, says to be subtitled, dubbed into Arabic or foreign isn't made Arabic by another list.
 */
export function originAmong(lists: readonly ListOrigin[], tags: readonly LangTag[]): Origin {
  const said = new Set(lists.flatMap(({ groups }) => groups));
  const isForeign = lists.some((list) => list.isForeign);
  const groups = madeIn(said.size > 0 ? said : groupsOfTags(tags), tags, isForeign);
  const places = new Set(groups.includes('ar') ? lists.flatMap((list) => list.places) : []);
  return { groups, places: ARAB_PLACES.filter((place) => places.has(place)) };
}
