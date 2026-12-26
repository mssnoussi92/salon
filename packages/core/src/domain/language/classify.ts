// The content-language classifier (CORE-18a; ADR-0019 §1; 03 §3.4.1, §4.10): a pure function of a
// category's name, its kind and the keyword rules. It runs in the data worker when the category
// lists load (about 350 names) and, from v0.2, in the companion at index build time, so both tag
// every category the same way. It brings every rule along: what the screens read an item's name with
// is name-reader.ts alone, so import this one only from code that loads later.
//
// The rule kinds apply in ADR-0019 §1's order, on the normalised words of the name:
// 1. markers: anywhere; a marker consumes its words, so "English Sub" gives `sub`, not `en`; in a
//    category's name one that is denied is none (`غير مترجم`, not subtitled; US-72 PR 2c);
// 2. prefix: the name's first word, when it is the only word before the first prefix separator,
//    has 2–3 letters and is in the table (`FR | …`, `AR: …`, `DE - …`); a category's code may be
//    written in other ways too, last included (category-code.ts; CORE-18c);
// 3. language words, in either script;
// 4. country names, for live categories only, and only when no first code or language word matched;
// 5. script: a category's name in Arabic letters is Arabic when nothing above matched, unless it has
//    letters of another language or a word that says otherwise (CORE-18c).
// Where rules 1 to 4 found nothing, some words that say less count, before rule 5: a region or a subject
// of one language, the month of Ramadan in a list of series, a region of others (`AS | …`).
// Each part of a bilingual name (`French Movies | أفلام فرنسية`) is matched on its own: a phrase
// never spans two parts, and the tags of all parts are merged. When no rule fires the result is "not
// sure": no tag is ever guessed.
//
// `other` alone hides a category, so what stands beside it is looked at again. A list of films or of
// series that is named in Arabic is for people who read Arabic, dubbed or subtitled, whatever country
// it is from (`مسلسلات تركية`): it is `ar` too. So is `TR • EXAMPLE AR`, and `DE • EXAMPLE FR` is `fr`
// too. A live channel speaks its country's language: there the code is right.
//
// The words no rule consumed are returned too (`unclaimed`), with the places the others name
// (`places`): both feed matching across accounts (ADR-0020 §2; CORE-19b).
import { LANG_TAGS, type CatalogueKind, type LangTag } from '../catalogue.ts';
import { ARABIC_WORD, NOT_ARABIC_LETTER } from './arabic-letters.ts';
import {
  codesAmong,
  compileCategoryCodes,
  firstCodesOf,
  firstRegionOf,
  keyOf,
  lastCodeOf,
  type CategoryCodes,
  type CategoryCodesFound,
} from './category-code.ts';
import {
  claim,
  longestAt,
  phrasesOf,
  phraseTable,
  prefixOf,
  scan,
  startReading,
  wordOf,
  type NameWord,
  type Phrase,
  type PhraseTable,
  type Reading,
} from './name-reader.ts';
import { withPlainLetters } from './plain-letters.ts';
import type {
  CategoryClassification,
  CategoryNameRules,
  ContentLanguageRules,
  LanguageRuleMatch,
} from './types.ts';

interface CompiledRules {
  readonly markers: PhraseTable;
  /** Markers that a word denies. */
  readonly notMarkers: PhraseTable;
  readonly words: PhraseTable;
  readonly countries: PhraseTable;
  /** Those of another language than Arabic, for a name in Arabic letters. */
  readonly foreignCountries: PhraseTable;
  readonly codes: CategoryCodes<Phrase>;
  readonly subjects: PhraseTable;
  /** Folded, as every set below. */
  readonly ramadan: ReadonlySet<string>;
  /** Not before a dash inside a word. */
  readonly articles: ReadonlySet<string>;
  readonly several: ReadonlySet<string>;
  /** By the code as the rules write it. */
  readonly doubtful: ReadonlyMap<string, ReadonlySet<string>>;
  /** In an Arabic name, they say that what it holds isn't. */
  readonly notArabic: ReadonlySet<string>;
}

/** What rule 5 finds: no phrase of the rules. */
const IN_ARABIC: Phrase = { words: [], tag: 'ar', text: '' };
const OF_RAMADAN: Phrase = { words: [], tag: 'ar', text: 'Ramadan' };

/** The three parts of a place's line, each as phrases: codes, names, words. */
type PlacePhrases = readonly [codes: Phrase[], names: Phrase[], words: Phrase[]];

function placePhrases(places: CategoryNameRules['places']): PlacePhrases {
  const parts: PlacePhrases = [[], [], []];
  for (const tag of LANG_TAGS) {
    for (const line of (places as Partial<Record<LangTag, readonly string[]>>)[tag] ?? []) {
      const [codes = '', names = '', words = ''] = line.split(';').map((part) => part.trim());
      const lists = [codes.split(' '), names.split(', '), words.split(', ')];
      const id = keyOf(lists.flat().find((text) => text !== '') ?? '');
      const place = id === tag ? {} : { place: id };
      lists.forEach((texts, at) => {
        for (const text of texts) {
          if (text !== '') parts[at]?.push({ words: keyOf(text).split(' '), tag, text, ...place });
        }
      });
    }
  }
  return parts;
}

const byKey = (phrases: readonly Phrase[]): Map<string, Phrase> =>
  new Map(phrases.map((phrase) => [phrase.words.join(' '), phrase]));
const keysOf = (texts: readonly string[]): ReadonlySet<string> => new Set(texts.map(keyOf));

const compiledRules = new WeakMap<ContentLanguageRules, CompiledRules>();

/** The rules once normalised, cached per rules object: the data is the same for every name. */
function compile(rules: ContentLanguageRules): CompiledRules {
  let compiled = compiledRules.get(rules);
  if (compiled === undefined) {
    const { categories } = rules;
    const [codes, names, placeWords] = placePhrases(categories.places);
    const withCode = new Set(codes.map(({ place, tag }) => place ?? tag));
    const coded = names.filter(({ place, tag }) => withCode.has(place ?? tag));
    const words = byKey(placeWords);
    for (const phrase of phrasesOf(rules.words)) {
      const key = phrase.words.join(' ');
      // A word of no line is a language of its own.
      if (!words.has(key)) words.set(key, { ...phrase, place: key });
    }
    const regions = phrasesOf({ other: categories.leads.elsewhere });
    const elsewhere = regions.map((phrase) => ({
      ...phrase,
      place: regions[0]?.words[0] as string,
    }));
    compiled = {
      markers: phraseTable([...phrasesOf(rules.markers), ...phrasesOf(categories.markers)]),
      notMarkers: phraseTable(phrasesOf(categories.notMarkers)),
      words: phraseTable([...words.values()]),
      countries: phraseTable(names),
      foreignCountries: phraseTable(names.filter(({ tag }) => tag !== 'ar')),
      codes: compileCategoryCodes(categories, byKey(codes), byKey(coded), byKey(elsewhere)),
      subjects: phraseTable(phrasesOf(categories.subjects)),
      ramadan: keysOf(categories.ramadan),
      articles: keysOf(categories.articles),
      several: keysOf(categories.several),
      doubtful: new Map(
        Object.entries(categories.doubtful).map(([code, before]) => [code, keysOf(before)]),
      ),
      notArabic: keysOf(categories.notArabic),
    };
    compiledRules.set(rules, compiled);
  }
  return compiled;
}

/** One name while it is read. */
interface CategoryName {
  readonly name: string;
  readonly kind: CatalogueKind;
  /** Its folded words, as `reading.words` has them. */
  readonly folded: readonly string[];
  readonly reading: Reading;
  readonly rules: CompiledRules;
}

const isOther = ({ tag }: { readonly tag: LangTag }): boolean => tag === 'other';
/** A tag that says which language the sound is, one of the household's. */
const isSpoken = ({ tag }: { readonly tag: LangTag }): boolean => tag !== 'other' && tag !== 'sub';
/** Of what is read, `other` is all there is, subtitles apart. */
const isOnlyOther = ({ matched }: Reading): boolean =>
  matched.some(isOther) && !matched.some(isSpoken);

const isAnyOf = (word: NameWord, words: ReadonlySet<string> | undefined): boolean =>
  words !== undefined && word.forms.some((form) => words.has(form));

/** Codes of `other` alone, where the name says that there is more, or something else. */
function isInDoubt(
  { reading: { words, by }, rules }: CategoryName,
  { codes, at }: CategoryCodesFound<Phrase>,
): boolean {
  if (!codes.every(isOther)) return false;
  if (words.some((word, k) => by[k] === undefined && isAnyOf(word, rules.several))) return true;
  const before = words.slice(0, Math.max(...at));
  return codes.some(({ text }) => before.some((word) => isAnyOf(word, rules.doubtful.get(text))));
}

/** Rule 2: claims the codes, unless they are in doubt. */
function readCodes(from: CategoryName, found: CategoryCodesFound<Phrase> | undefined): boolean {
  const { reading } = from;
  // A marker has the words first: `AR DUB | …`.
  if (found === undefined || found.at.some((at) => reading.by[at] !== undefined)) return false;
  if (isInDoubt(from, found)) return false;
  // `VOD | FR | Sports` is `FR | Sports`; but `Films FR` is `FR | Films`, not `FR` alone.
  const hasMore = reading.words.length > found.at.length + found.kindAt.length;
  const claimed = hasMore ? [...found.at, ...found.kindAt] : found.at;
  found.codes.forEach((code, k) => {
    claim(reading, 'prefix', code, k === 0 ? claimed : []);
  });
  return true;
}

/** A dash inside a word: `Es-Example`, not `ES - Example`. */
const isInsideWord = (name: string, at: number): boolean =>
  name.charAt(at) === '-' && /\S/.test(name.charAt(at - 1)) && /\S/.test(name.charAt(at + 1));

/** The code first, as version 1 reads it. */
function firstPrefixOf(
  { name, folded, reading, rules }: CategoryName,
  shared: ContentLanguageRules,
): CategoryCodesFound<Phrase> | undefined {
  const prefix = prefixOf(name, reading, shared);
  if (prefix === undefined) return undefined;
  const code = folded[0] as string;
  if (rules.articles.has(code) && isInsideWord(name, prefix.end)) return undefined;
  return { codes: [rules.codes.codes.get(code) ?? prefix.phrase], at: [0], kindAt: [] };
}

/** Rule 2, wherever the code stands. True when it stands first. */
function readAllCodes(from: CategoryName, shared: ContentLanguageRules): boolean {
  const { name, kind, folded, reading, rules } = from;
  const isFirst =
    readCodes(from, firstCodesOf(name, kind, folded, rules.codes)) ||
    readCodes(from, firstPrefixOf(from, shared));
  if (isFirst && kind === 'live') return true;
  if (!isFirst && !readCodes(from, lastCodeOf(name, folded, rules.codes))) return false;
  // `TR • EXAMPLE AR`, `EXAMPLE FR EXAMPLE NL`: the household's code counts wherever it stands.
  if (isOnlyOther(reading)) {
    const isFree = (code: Phrase, at: number): boolean =>
      isSpoken(code) && reading.by[at] === undefined;
    readCodes(from, codesAmong(name, folded, rules.codes, isFree));
  }
  return isFirst;
}

const NUMBER = /^[0-9]+$/;

/** While the markers are read: these words are none of theirs. */
const DENIED: LanguageRuleMatch = { rule: 'marker', tag: 'other', phrase: '' };

/** Rule 1, and whether a marker is denied: its words then stay, for whatever reads the name next. */
function readMarkers(reading: Reading, { markers, notMarkers }: CompiledRules): boolean {
  const { words, by } = reading;
  const denied = words.flatMap((_, at) =>
    (longestAt(notMarkers, at, reading)?.words ?? []).map((_word, k) => at + k),
  );
  for (const at of denied) by[at] = DENIED;
  scan('marker', markers, reading);
  for (const at of denied) by[at] = undefined;
  return denied.length > 0;
}

/** Rule 5: is the name Arabic by its letters alone? */
function isInArabic({ name, reading, rules }: CategoryName): boolean {
  let count = 0;
  for (const word of reading.words) {
    const text = wordOf(word);
    if (ARABIC_WORD.test(text)) count += 1;
    else if (!NUMBER.test(text) && !rules.codes.qualities.has(text)) return false;
    if (isAnyOf(word, rules.notArabic)) return false;
  }
  return count > 0 && !NOT_ARABIC_LETTER.test(name);
}

/** Has it a word in Arabic, a marker's (`[مترجم]`) apart? */
const hasArabic = ({ name, folded, reading }: CategoryName): boolean =>
  folded.some((word, at) => ARABIC_WORD.test(word) && reading.by[at]?.rule !== 'marker') &&
  !NOT_ARABIC_LETTER.test(name);

const YEAR = /^(?:19|20)[0-9]{2}$/;

/** `Ramadan 2026`, `Ramadan Egypt`, in a list of series; not `Ramadan Turkey`. */
function readRamadan({ folded, reading, rules }: CategoryName): void {
  if (!folded.some((word) => rules.ramadan.has(word))) return;
  const tags = folded.map((_, at) => longestAt(rules.countries, at, reading)?.tag ?? '');
  if (tags.some((tag) => tag !== '' && tag !== 'ar')) return;
  if (tags.includes('ar')) scan('country', rules.countries, reading);
  else if (folded.some((word) => YEAR.test(word))) claim(reading, 'word', OF_RAMADAN, []);
}

/** What counts when no rule fired, and before the script: a subject, Ramadan, a region. */
function readLast(from: CategoryName): void {
  const { name, kind, folded, reading, rules } = from;
  const { matched } = reading;
  for (let at = 0; at < folded.length && matched.length === 0; at += 1) {
    const subject = longestAt(rules.subjects, at, reading);
    if (subject !== undefined) claim(reading, 'word', subject, []);
  }
  if (matched.length === 0 && kind === 'series') readRamadan(from);
  // Beside an Arabic word, a region says too little to hide a live category.
  if (matched.length === 0 && (kind !== 'live' || !hasArabic(from))) {
    readCodes(from, firstRegionOf(name, folded, rules.codes));
  }
}

/** Rule 5. What isn't subtitled or dubbed is foreign, so such a name isn't Arabic by its letters. */
function readScript(from: CategoryName, isDenied: boolean): void {
  const { kind, reading, rules } = from;
  if (reading.matched.length === 0) {
    if (isDenied || !isInArabic(from)) return;
    // Rule 4 is for live, and has been there: `أفلام الهند`.
    scan('country', rules.foreignCountries, reading);
    claim(reading, 'script', IN_ARABIC, []);
  } else if (kind !== 'live' && isOnlyOther(reading) && hasArabic(from)) {
    claim(reading, 'script', IN_ARABIC, []);
  }
}

function read(name: string, kind: CatalogueKind, shared: ContentLanguageRules): Reading {
  const rules = compile(shared);
  const reading = startReading(name, shared);
  const from: CategoryName = { name, kind, folded: reading.words.map(wordOf), reading, rules };
  const { matched } = reading;

  const isDenied = readMarkers(reading, rules);
  const hasFirst = readAllCodes(from, shared);
  scan('word', rules.words, reading);
  if (kind === 'live' && !hasFirst && !matched.some((m) => m.rule === 'word')) {
    scan('country', rules.countries, reading);
  }
  if (matched.length === 0) readLast(from);
  if (shared.categories.readsScript) readScript(from, isDenied);
  return reading;
}

/**
 * Whether a word of the name says that its list isn't Arabic, without saying which language it is
 * (`أفلام أجنبية`, foreign films; `أفلام آسيوية`). The words of `but` don't count. It gives no tag.
 */
export function saysNotArabic(
  name: string,
  rules: ContentLanguageRules,
  but: readonly string[],
): boolean {
  const { words } = startReading(withPlainLetters(name), rules);
  const { notArabic } = compile(rules);
  return words.some((word) => isAnyOf(word, notArabic) && !isAnyOf(word, keysOf(but)));
}

/**
 * Tags one category (ADR-0019 §1): `{ tags, matched, notSure, unclaimed, places }`. Pure: the
 * same name, kind and rules always give the same result. `rules` is normally `CONTENT_LANGUAGE_RULES`.
 *
 *   classifyCategory('English Sub', 'series', CONTENT_LANGUAGE_RULES).tags      // ['sub']
 *   classifyCategory('Tunisia تونس', 'live', CONTENT_LANGUAGE_RULES).tags       // ['ar']
 *   classifyCategory('Kids', 'movie', CONTENT_LANGUAGE_RULES).notSure          // true
 *   classifyCategory('FR | Sports News', 'live', CONTENT_LANGUAGE_RULES).unclaimed
 *   // ['sports', 'news']
 *   classifyCategory('TR | Sports', 'live', CONTENT_LANGUAGE_RULES).places     // ['tr']
 */
export function classifyCategory(
  name: string,
  kind: CatalogueKind,
  rules: ContentLanguageRules,
): CategoryClassification {
  const { words, by, matched, places } = read(withPlainLetters(name), kind, rules);
  const found = new Set(matched.map((m) => m.tag));
  const tags = LANG_TAGS.filter((tag) => found.has(tag));
  const unclaimed = words.filter((_, at) => by[at] === undefined).map(wordOf);
  return { tags, matched, notSure: tags.length === 0, unclaimed, places: [...places].sort() };
}
