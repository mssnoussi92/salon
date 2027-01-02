// Where the films and the series of a list were made, by the list's name (US-74; ADR-0024 §1.1, "The
// fallback"): for a title that the film database doesn't know. The home server's alone.
//
//   originOfList('AR | افلام مصرية', 'movie')     // groups ['ar'], places ['egypt']
//   originOfList('AR | مسلسلات تركية', 'series')  // groups ['turkish']
//   originOfList('FR | ACTION', 'movie')          // groups ['fr']
//   originOfList('AR | DUBBED', 'movie')          // none, and never Arabic
//
// The language rules know the codes and the countries: what each says of a film's origin is here. The
// peoples, the cinemas (`Bollywood`) and the words for "dubbed" and "subtitled" are origin-words.ts's: no change there
// touches a list's language, which what devices have kept is made by. A list's country counts, which for
// its language it doesn't (ADR-0019 §1, rule 4): `Films Korea` may be dubbed, and is made in Korea.
import type { CatalogueKind, LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import {
  phrasesOf,
  phraseTable,
  scan,
  startReading,
  type PhraseTable,
} from '../language/name-reader.ts';
import { withPlainLetters } from '../language/plain-letters.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import type { CountryId } from './about.ts';
import {
  INTO_ANOTHER_LANGUAGE,
  languagePhrases,
  LIST_MARKERS,
  peoplePhrases,
  withAnd,
  type OriginPhrase,
} from './origin-words.ts';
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

const PLACE_OF: Readonly<Partial<Record<CountryId, ArabPlace>>> = {
  eg: 'egypt',
  tn: 'tunisia',
  ...{ sa: 'gulf', ae: 'gulf', qa: 'gulf', kw: 'gulf', bh: 'gulf', om: 'gulf', gulf: 'gulf' },
  ...{ sy: 'levant', lb: 'levant' },
};

interface Tables {
  readonly markers: PhraseTable;
  readonly peoples: PhraseTable;
  readonly languages: PhraseTable;
}
/** What a phrase says is its `place`; its tag is of no use here. */
const tableOf = (phrases: readonly OriginPhrase<string>[]): PhraseTable =>
  phraseTable(phrases.map(({ words, says }) => ({ words, tag: 'other', text: '', place: says })));
let compiled: Tables | undefined;
/** `tableOf`'s, but for the tag: markers like the others, that say whose language one hears or reads. */
const phrasesInTheirLanguage = () =>
  Object.entries(INTO_ANOTHER_LANGUAGE).flatMap(([tag, wordsOf]) =>
    Object.entries(wordsOf).flatMap(([place, words]) =>
      phrasesOf({ [tag]: words }).map((phrase) => ({ ...phrase, place })),
    ),
  );
const tables = (): Tables =>
  (compiled ??= {
    markers: phraseTable([
      ...phrasesOf(CONTENT_LANGUAGE_RULES.markers),
      ...phrasesOf(CONTENT_LANGUAGE_RULES.categories.markers),
      ...phrasesOf({
        sub: LIST_MARKERS.sub.flatMap(withAnd),
        'dub-ar': LIST_MARKERS['dub-ar'].flatMap(withAnd),
        other: LIST_MARKERS.other.flatMap(withAnd),
      }),
      ...phrasesInTheirLanguage(),
    ]),
    peoples: tableOf(peoplePhrases()),
    languages: tableOf(languagePhrases()),
  });

/** What a list's name says of its titles. */
export interface ListOrigin extends Origin {
  /**
   * Where they weren't made, whatever the title's other lists say: one only reads or hears that
   * language there, or the name says that they are from elsewhere (`CategoryAbout.foreign`). Never
   * `other`: that they aren't in one of its languages says nothing of the rest.
   */
  readonly notIn: readonly OriginGroup[];
}

const AS_TAGS = ['ar', 'fr', 'en'] as const satisfies readonly (LangTag & OriginGroup)[];
const groupsOfTags = (tags: readonly LangTag[]): readonly OriginGroup[] =>
  AS_TAGS.filter((tag) => tags.includes(tag));
/** What the language rules tag `other`, by the name of a group. */
const ELSEWHERE = ['turkish', 'asian', 'indian', 'spanish'] as const;

const isPlace = (said: string): said is ArabPlace =>
  (ARAB_PLACES as readonly string[]).includes(said);

/** What the words of a name say, its markers first: `English Sub` isn't English. */
function readWords(name: string) {
  const { markers, peoples, languages } = tables();
  const reading = startReading(withPlainLetters(name), CONTENT_LANGUAGE_RULES);
  scan('marker', markers, reading);
  const marks = new Set(reading.matched.map(({ tag }) => tag));
  const into = ORIGIN_GROUPS.filter((group) => reading.places.has(group));
  const saidBy = (table: PhraseTable): readonly string[] => {
    reading.places.clear();
    scan('word', table, reading);
    return [...reading.places];
  };
  const said = saidBy(peoples);
  return {
    isSubtitled: marks.has('sub'),
    isDubbed: marks.has('dub-ar'),
    into,
    peoples: ORIGIN_GROUPS.filter((group) => said.includes(group)),
    places: said.filter(isPlace),
    languages: saidBy(languages) as readonly OriginGroup[],
  };
}

/** The groups that a name says by a country, a people or the language of one country. */
function groupsSaid(
  name: string,
  kind: CatalogueKind,
  peoples: readonly OriginGroup[],
): Set<OriginGroup> {
  const whole = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
  // The words that are left, as if they were of a channels' list: there the rules know the countries.
  const left = classifyCategory(whole.unclaimed.join(' '), 'live', CONTENT_LANGUAGE_RULES);
  const said = new Set(peoples);
  for (const { rule, tag } of left.matched) {
    const group = AS_TAGS.find((one) => one === tag);
    if (rule === 'country' && group !== undefined) said.add(group);
  }
  const places = [...whole.places, ...left.places];
  for (const group of ORIGIN_GROUPS) {
    if (LIST_PLACES[group]?.some((place) => places.includes(place)) === true) said.add(group);
  }
  const isOther = whole.tags.includes('other') || left.tags.includes('other');
  if (isOther && !ELSEWHERE.some((group) => said.has(group))) said.add('other');
  return said;
}

/**
 * - A country, a people or the language of one country says more than the list's own language: `FR |
 *   Turkish` and `AR | Turkish` are Turkish. Then a language in a word says more than one in a code:
 *   `AR | English` is English.
 * - A list with subtitles is neither in Arabic nor in French: that is what one reads (`FR | VOSTFR`).
 *   A dubbed one isn't in Arabic, nor in the French or the English that it says: that is what one hears
 *   (`AR | DUBBED`, `FR | Doublé`). Nor is either of the language that its word for it is in, whatever
 *   else it says (`TR | Türkçe Dublaj`, `TR | Altyazılı`). One that is foreign by its name isn't Arabic
 *   either (OD-34).
 * - Where that word is in a language of `other`, only the list's own country goes: `PL | Napisy` says no
 *   group, and a people that the name says stays (`GERMANY | Italian OmU`), as does what the title's
 *   other lists say. Known limit: `PL | Polish Napisy` is `other`, since one people is like another here.
 */
export function originOfList(name: string, kind: CatalogueKind): ListOrigin {
  const { langTags: tags, reading } = readName(name, kind);
  const words = readWords(name);
  const isSubtitled = words.isSubtitled || tags.includes('sub');
  const isDubbed = words.isDubbed || tags.includes('dub-ar');
  const notIn = new Set<OriginGroup>();
  if (isSubtitled || isDubbed || reading.foreign === true) notIn.add('ar');
  if (isSubtitled) notIn.add('fr');
  const isIntoArabic = tags.includes('ar') || tags.includes('dub-ar');
  if (isDubbed && !isIntoArabic) for (const group of groupsOfTags(tags)) notIn.add(group);
  for (const group of words.into) if (group !== 'other') notIn.add(group);
  const isOwnCountryAlone = words.into.includes('other') && !words.peoples.includes('other');

  const said = groupsSaid(name, kind, words.peoples);
  const places = new Set<ArabPlace>([
    ...reading.countries.map((id) => PLACE_OF[id] ?? 'elsewhere'),
    ...words.places,
  ]);
  if (places.size > 0) said.add('ar');
  // Beside a marker, a language is the subtitles' or the dubbing's.
  const spoken = isSubtitled || isDubbed ? [] : words.languages;
  const groups = [said, new Set(spoken), new Set(groupsOfTags(tags))].find(({ size }) => size > 0);
  const isOut = (group: OriginGroup): boolean =>
    notIn.has(group) || (group === 'other' && isOwnCountryAlone);
  const madeIn = ORIGIN_GROUPS.filter((group) => groups?.has(group) === true && !isOut(group));
  return {
    groups: madeIn,
    places: madeIn.includes('ar') ? ARAB_PLACES.filter((place) => places.has(place)) : [],
    notIn: ORIGIN_GROUPS.filter((group) => notIn.has(group)),
  };
}

/**
 * What all the lists of a title say of it. `tags`: the title's, as its chips have them: those of its
 * lists, and those of its own name. They count alone when no list says a group. A title that one list,
 * or its name, says to be subtitled, dubbed or foreign isn't made Arabic by another list.
 */
export function originAmong(lists: readonly ListOrigin[], tags: readonly LangTag[]): ListOrigin {
  const notIn = new Set(lists.flatMap((list) => list.notIn));
  if (tags.includes('sub') || tags.includes('dub-ar')) notIn.add('ar');
  if (tags.includes('sub')) notIn.add('fr');
  const said = lists.flatMap((list) => list.groups);
  const from = said.length > 0 ? said : groupsOfTags(tags);
  const groups = ORIGIN_GROUPS.filter((group) => from.includes(group) && !notIn.has(group));
  const places = new Set(groups.includes('ar') ? lists.flatMap((list) => list.places) : []);
  return {
    groups,
    places: ARAB_PLACES.filter((place) => places.has(place)),
    notIn: ORIGIN_GROUPS.filter((group) => notIn.has(group)),
  };
}

/**
 * Whether a film made there (`originOf`) is one that lists which say this may hold (CMP-08; ADR-0024 §9):
 * for a title that nothing but its name tells from another of that name.
 *
 * - A list that says where its films are from holds no others: an Arabic one only Arabic films, an
 *   Egyptian one none that is Tunisian alone.
 * - French is said of what one hears: a list `FR | ACTION` holds dubbed American films too.
 * - One with subtitles, or dubbed, that says nothing else: a film of any other language than those it
 *   can't be of (`AR | DUBBED`: not Arabic).
 * - Lists that say nothing, or a film of no known language: nobody can say.
 */
export function mayHold(said: ListOrigin, made: Origin): boolean {
  if (made.groups.length === 0) return false;
  if (made.groups.some((group) => said.notIn.includes(group))) return false;
  if (said.groups.length === 0) return said.notIn.length > 0;
  const isDubbed = said.groups.includes('fr') && made.groups.includes('en');
  if (!isDubbed && !made.groups.some((group) => said.groups.includes(group))) return false;
  const isSomewhere = said.places.length > 0 && made.places.length > 0;
  return !isSomewhere || made.places.some((place) => said.places.includes(place));
}
