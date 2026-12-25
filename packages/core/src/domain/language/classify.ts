// The content-language classifier (CORE-18a; ADR-0019 §1; 03 §3.4.1, §4.10): a pure function of a
// category's name, its kind and the keyword rules. It runs in the data worker when the category
// lists load (about 350 names) and, from v0.2, in the companion at index build time, so both tag
// every category the same way.
//
// The rule kinds apply in ADR-0019 §1's order, on the normalised words of the name:
// 1. markers: anywhere; a marker consumes its words, so "English Sub" gives `sub`, not `en`;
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
// The words no rule consumed are returned too (`unclaimed`), with the places the others name
// (`places`), and `readItemSignals` runs the first two rule kinds alone on an item's name: both feed
// matching across accounts (ADR-0020 §2; CORE-19b).
import { LANG_TAGS, type CatalogueKind, type LangTag } from '../catalogue.ts';
import { foldWords, withoutArticle } from '../text/normalise.ts';
import {
  compileCategoryCodes,
  firstCodesOf,
  firstRegionOf,
  keyOf,
  lastCodeOf,
  type CategoryCodes,
  type CategoryCodesFound,
} from './category-code.ts';
import { withPlainLetters } from './plain-letters.ts';
import type {
  CategoryClassification,
  CategoryNameRules,
  ContentLanguageRules,
  LanguagePhrases,
  LanguageRuleKind,
  LanguageRuleMatch,
  NameWordReading,
} from './types.ts';

/** The folded feminine ending: ة becomes ه (ADR-0019 §7). */
const FEMININE = '\u0647';

/** A prefix is 2–3 Latin letters once normalised. */
const PREFIX_CODE = /^[a-z]{2,3}$/;

interface Phrase {
  readonly words: readonly string[];
  readonly tag: LangTag;
  /** As written in the rules. */
  readonly text: string;
  /** The country or the language, when the tag doesn't say it (`CategoryClassification.places`). */
  readonly place?: string;
}

/** Phrases by their first word, longest first. */
type PhraseTable = ReadonlyMap<string, readonly Phrase[]>;

interface CompiledRules {
  readonly prefixSeparators: readonly string[];
  readonly partSeparators: readonly string[];
  readonly markers: PhraseTable;
  readonly prefixes: ReadonlyMap<string, Phrase>;
  readonly words: PhraseTable;
  readonly countries: PhraseTable;
  readonly categoryCodes: CategoryCodes<Phrase>;
  readonly subjects: PhraseTable;
  readonly ramadan: ReadonlySet<string>;
  /** Folded: not before a dash inside a word, in a category's name. */
  readonly articles: ReadonlySet<string>;
  readonly readsScript: boolean;
  /** Folded: in an Arabic name, they say that what it holds isn't. */
  readonly notArabic: ReadonlySet<string>;
}

/** A word of the name, with the forms it may match. */
interface NameWord {
  /** The folded word, then without ال, then without the feminine ending, then both. */
  readonly forms: readonly string[];
  /** Which part of a bilingual name it is in. */
  readonly part: number;
}

/** What rule 5 finds: no phrase of the rules. */
const IN_ARABIC: Phrase = { words: [], tag: 'ar', text: '' };
const OF_RAMADAN: Phrase = { words: [], tag: 'ar', text: 'Ramadan' };

const compiledRules = new WeakMap<ContentLanguageRules, CompiledRules>();

function phrasesOf<T extends LangTag>(phrases: LanguagePhrases<T>): Phrase[] {
  const out: Phrase[] = [];
  for (const tag of LANG_TAGS) {
    const list = (phrases as LanguagePhrases<LangTag>)[tag];
    if (list === undefined) continue;
    for (const text of list) {
      const words = foldWords(text);
      if (words.length > 0) out.push({ words, tag, text });
    }
  }
  return out;
}

function phraseTable(phrases: readonly Phrase[]): PhraseTable {
  const table = new Map<string, Phrase[]>();
  for (const phrase of phrases) {
    const first = phrase.words[0] as string;
    const list = table.get(first);
    if (list === undefined) table.set(first, [phrase]);
    else list.push(phrase);
  }
  for (const list of table.values()) list.sort((a, b) => b.words.length - a.words.length);
  return table;
}

function prefixTable<T extends LangTag>(phrases: LanguagePhrases<T>): Map<string, Phrase> {
  const table = new Map<string, Phrase>();
  for (const phrase of phrasesOf(phrases)) {
    const code = phrase.words[0] as string;
    if (phrase.words.length === 1 && PREFIX_CODE.test(code) && !table.has(code)) {
      table.set(code, phrase);
    }
  }
  return table;
}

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
          if (text !== '') parts[at]?.push({ words: foldWords(text), tag, text, ...place });
        }
      });
    }
  }
  return parts;
}

const byKey = (phrases: readonly Phrase[]): Map<string, Phrase> =>
  new Map(phrases.map((phrase) => [phrase.words.join(' '), phrase]));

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
      prefixSeparators: rules.prefixSeparators,
      partSeparators: rules.partSeparators,
      markers: phraseTable(phrasesOf(rules.markers)),
      prefixes: prefixTable(rules.prefixes),
      words: phraseTable([...words.values()]),
      countries: phraseTable(names),
      categoryCodes: compileCategoryCodes(categories, byKey(codes), byKey(coded), byKey(elsewhere)),
      subjects: phraseTable(phrasesOf(categories.subjects)),
      ramadan: new Set(categories.ramadan.map(keyOf)),
      articles: new Set(categories.articles.map(keyOf)),
      readsScript: categories.readsScript,
      notArabic: new Set(categories.notArabic.map(keyOf)),
    };
    compiledRules.set(rules, compiled);
  }
  return compiled;
}

function formsOf(word: string): string[] {
  const forms = [word];
  const bare = withoutArticle(word);
  if (bare !== undefined) forms.push(bare);
  const count = forms.length;
  for (let at = 0; at < count; at += 1) {
    const form = forms[at] as string;
    if (form.length > 2 && form.endsWith(FEMININE)) forms.push(form.slice(0, -1));
  }
  return forms;
}

function splitOn(text: string, separators: readonly string[]): string[] {
  let parts = [text];
  for (const separator of separators) {
    // Most names hold no separator: skip the copy (keying a 5,000-item category reads every name).
    if (separator === '' || text.indexOf(separator) < 0) continue;
    const next: string[] = [];
    for (const part of parts) for (const piece of part.split(separator)) next.push(piece);
    parts = next;
  }
  return parts;
}

function nameWords(name: string, rules: CompiledRules): NameWord[] {
  const words: NameWord[] = [];
  splitOn(name, rules.partSeparators).forEach((part, index) => {
    for (const word of foldWords(part)) words.push({ forms: formsOf(word), part: index });
  });
  return words;
}

/**
 * Where the first prefix separator is, when exactly one word comes before it, ignoring separators the
 * name starts with (`|FR| …`); else -1. That word is then the name's first word.
 */
function prefixEnd(name: string, separators: readonly string[]): number {
  const isSeparator = (char: string): boolean => char.trim() === '' || separators.includes(char);
  let start = 0;
  while (start < name.length && isSeparator(name.charAt(start))) start += 1;
  for (let end = start; end < name.length; end += 1) {
    if (separators.includes(name.charAt(end))) {
      return foldWords(name.slice(start, end)).length === 1 ? end : -1;
    }
  }
  return -1;
}

/** A dash inside a word: `Es-Example`, not `ES - Example`. */
const isInsideWord = (name: string, at: number): boolean =>
  name.charAt(at) === '-' && /\S/.test(name.charAt(at - 1)) && /\S/.test(name.charAt(at + 1));

/** Per word of the name, the match that consumed it (`undefined`: none yet). */
type Consumed = (LanguageRuleMatch | undefined)[];

function fits(phrase: Phrase, at: number, words: readonly NameWord[], by: Consumed): boolean {
  const n = phrase.words.length;
  if (at + n > words.length) return false;
  const part = (words[at] as NameWord).part;
  for (let k = 0; k < n; k += 1) {
    const word = words[at + k] as NameWord;
    if (by[at + k] !== undefined || word.part !== part) return false;
    if (!word.forms.includes(phrase.words[k] as string)) return false;
  }
  return true;
}

function longestAt(
  table: PhraseTable,
  at: number,
  words: readonly NameWord[],
  by: Consumed,
): Phrase | undefined {
  let best: Phrase | undefined;
  for (const form of (words[at] as NameWord).forms) {
    for (const phrase of table.get(form) ?? []) {
      if (best !== undefined && phrase.words.length <= best.words.length) break;
      if (fits(phrase, at, words, by)) best = phrase;
    }
  }
  return best;
}

/** What the rules read in one name. */
interface Reading {
  readonly words: readonly NameWord[];
  readonly by: Consumed;
  /** Every rule that fired, in the order the rules applied. */
  readonly matched: LanguageRuleMatch[];
  readonly places: Set<string>;
}

/** Notes that a rule fired, and the words it consumes. */
function claim(
  { by, matched, places }: Reading,
  rule: LanguageRuleKind,
  phrase: Phrase,
  at: readonly number[],
): void {
  const match: LanguageRuleMatch = { rule, tag: phrase.tag, phrase: phrase.text };
  for (const place of at) by[place] = match;
  matched.push(match);
  if (phrase.place !== undefined) places.add(phrase.place);
}

/** Matches one phrase table along the name, left to right; matched words are consumed. */
function scan(rule: LanguageRuleKind, table: PhraseTable, reading: Reading): void {
  const { words, by } = reading;
  for (let at = 0; at < words.length; at += 1) {
    if (by[at] !== undefined) continue;
    const phrase = longestAt(table, at, words, by);
    if (phrase === undefined) continue;
    claim(
      reading,
      rule,
      phrase,
      phrase.words.map((_, k) => at + k),
    );
    at += phrase.words.length - 1;
  }
}

/** The folded word itself: the first of its forms. */
const wordOf = (word: NameWord): string => word.forms[0] as string;

/** Rule 2 as version 1 has it, for a category and for an item. */
function readPrefix(
  name: string,
  reading: Reading,
  rules: CompiledRules,
  isCategory: boolean,
): boolean {
  // The table first: most names don't start with a code, and then the separator check (which folds
  // the start of the name again) is skipped.
  const first = reading.words[0];
  const code = first === undefined ? '' : wordOf(first);
  const prefix = rules.prefixes.get(code);
  if (prefix === undefined || reading.by[0] !== undefined) return false;
  const end = prefixEnd(name, rules.prefixSeparators);
  if (end < 0) return false;
  if (isCategory && rules.articles.has(code) && isInsideWord(name, end)) return false;
  claim(reading, 'prefix', rules.categoryCodes.codes.get(code) ?? prefix, [0]);
  return true;
}

/** Rule 2 as version 2 adds to it, for a category. */
function readCodes(reading: Reading, found: CategoryCodesFound<Phrase> | undefined): boolean {
  // A marker has the words first: `AR DUB | …`.
  if (found === undefined || found.at.some((at) => reading.by[at] !== undefined)) return false;
  // `VOD | FR | Sports` is `FR | Sports`; but `Films FR` is `FR | Films`, not `FR` alone.
  const hasMore = reading.words.length > found.at.length + found.kindAt.length;
  const claimed = hasMore ? [...found.at, ...found.kindAt] : found.at;
  found.codes.forEach((code, k) => {
    claim(reading, 'prefix', code, k === 0 ? claimed : []);
  });
  return true;
}

/**
 * Letters that Arabic doesn't have, in the blocks of its script: Persian, Urdu, Kurdish and others
 * write them, the Persian yeh and kaf among them, which the normaliser folds.
 */
const NOT_ARABIC_LETTER =
  /[\u063B-\u063F\u066E-\u066F\u0672-\u06D3\u06D5\u06EE-\u06EF\u06FA-\u06FF\u0750-\u077F\u08A0-\u08D2\uFB50-\uFDFF\uFE70-\uFEFC]/;
const ARABIC_WORD = /^[\u0621-\u063A\u0641-\u064A]{2,}$/;
const NUMBER = /^[0-9]+$/;

/** Rule 5: is the name Arabic by its letters alone? */
function isInArabic(name: string, { words, by }: Reading, rules: CompiledRules): boolean {
  let count = 0;
  for (const [at, word] of words.entries()) {
    const text = wordOf(word);
    if (ARABIC_WORD.test(text)) count += 1;
    else if (!NUMBER.test(text) && !rules.categoryCodes.qualities.has(text)) return false;
    if (word.forms.some((form) => rules.notArabic.has(form))) return false;
    // A country says nothing of a film's language (rule 4), but it may be another one than Arabic.
    if ((longestAt(rules.countries, at, words, by)?.tag ?? 'ar') !== 'ar') return false;
  }
  return count > 0 && !NOT_ARABIC_LETTER.test(name);
}

const YEAR = /^(?:19|20)[0-9]{2}$/;

/** `Ramadan 2026`, `Ramadan Egypt`, in a list of series; not `Ramadan Turkey`. */
function readRamadan(reading: Reading, rules: CompiledRules): void {
  const { words, by } = reading;
  if (!words.some((word) => rules.ramadan.has(wordOf(word)))) return;
  const tags = words.map((_, at) => longestAt(rules.countries, at, words, by)?.tag ?? '');
  if (tags.some((tag) => tag !== '' && tag !== 'ar')) return;
  if (tags.includes('ar')) scan('country', rules.countries, reading);
  else if (words.some((word) => YEAR.test(wordOf(word)))) claim(reading, 'word', OF_RAMADAN, []);
}

/** What counts when no rule fired, and before the script: a subject, Ramadan, a region. */
function readLast(
  name: string,
  kind: CatalogueKind,
  folded: readonly string[],
  reading: Reading,
  rules: CompiledRules,
): void {
  const { words, by, matched } = reading;
  for (let at = 0; at < words.length && matched.length === 0; at += 1) {
    const subject = longestAt(rules.subjects, at, words, by);
    if (subject !== undefined) claim(reading, 'word', subject, []);
  }
  if (matched.length === 0 && kind === 'series') readRamadan(reading, rules);
  // Beside an Arabic word, a region says too little to hide the category.
  if (matched.length === 0 && !folded.some((word) => ARABIC_WORD.test(word))) {
    readCodes(reading, firstRegionOf(name, folded, rules.categoryCodes));
  }
}

/** Rules 1 and 2 (markers, then the prefix) and, for a category (`all`), the others. */
function read(
  name: string,
  kind: CatalogueKind,
  rules: ContentLanguageRules,
  all: boolean,
): Reading {
  const compiled = compile(rules);
  const words = nameWords(name, compiled);
  const reading: Reading = { words, by: [], matched: [], places: new Set() };
  const { matched } = reading;

  scan('marker', compiled.markers, reading);
  if (!all) {
    readPrefix(name, reading, compiled, false);
    return reading;
  }

  const folded = words.map(wordOf);
  const codes = compiled.categoryCodes;
  const hasFirst =
    readCodes(reading, firstCodesOf(name, kind, folded, codes)) ||
    readPrefix(name, reading, compiled, true);
  if (!hasFirst) readCodes(reading, lastCodeOf(name, folded, codes));
  scan('word', compiled.words, reading);
  if (kind === 'live' && !hasFirst && !matched.some((m) => m.rule === 'word')) {
    scan('country', compiled.countries, reading);
  }
  if (matched.length === 0) readLast(name, kind, folded, reading, compiled);
  if (matched.length === 0 && compiled.readsScript && isInArabic(name, reading, compiled)) {
    claim(reading, 'script', IN_ARABIC, []);
  }
  return reading;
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
  const { words, by, matched, places } = read(withPlainLetters(name), kind, rules, true);
  const found = new Set(matched.map((m) => m.tag));
  const tags = LANG_TAGS.filter((tag) => found.has(tag));
  const unclaimed = words.filter((_, at) => by[at] === undefined).map(wordOf);
  return { tags, matched, notSure: tags.length === 0, unclaimed, places: [...places].sort() };
}

/**
 * What an item's name takes from the classifier (ADR-0020 §2.2; CORE-19b): its folded words, each
 * with the marker or the leading prefix code that consumed it. Language words and country names are
 * never read here: a title keeps them ("The French Film" keeps "french" and gives no `fr`).
 *
 *   readItemSignals('FR: Channel A HD', CONTENT_LANGUAGE_RULES)
 *   // [{ word: 'fr', match: { rule: 'prefix', tag: 'fr', phrase: 'FR' } }, { word: 'channel' },
 *   //  { word: 'a' }, { word: 'hd' }]
 */
export function readItemSignals(
  name: string,
  rules: ContentLanguageRules,
): readonly NameWordReading[] {
  // The kind only matters to country names, which an item's name never reads.
  const { words, by } = read(name, 'movie', rules, false);
  return words.map((word, at) => {
    const match = by[at];
    return match === undefined ? { word: wordOf(word) } : { word: wordOf(word), match };
  });
}
