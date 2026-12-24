// The content-language classifier (CORE-18a; ADR-0019 §1; 03 §3.4.1, §4.10): a pure function of a
// category's name, its kind and the keyword rules. It runs in the data worker when the category
// lists load (about 350 names) and, from v0.2, in the companion at index build time, so both tag
// every category the same way.
//
// The rule kinds apply in ADR-0019 §1's order, on the normalised words of the name:
// 1. markers: anywhere; a marker consumes its words, so "English Sub" gives `sub`, not `en`;
// 2. prefix: the name's first word, when it is the only word before the first prefix separator,
//    has 2–3 letters and is in the table (`FR | …`, `AR: …`, `DE - …`); a category's code may be
//    written in other ways too (category-code.ts; CORE-18c);
// 3. language words, in either script;
// 4. country names, for live categories only, and only when no prefix or language word matched.
// Each part of a bilingual name (`French Movies | أفلام فرنسية`) is matched on its own: a phrase
// never spans two parts, and the tags of all parts are merged. Arabic script alone is never a
// signal. When no rule fires the result is "not sure": no tag is ever guessed.
// The words no rule consumed are returned too (`unclaimed`), and `readItemSignals` runs the first
// two rule kinds alone on an item's name: both feed matching across accounts (ADR-0020 §2; CORE-19b).
import { LANG_TAGS, type CatalogueKind, type LangTag } from '../catalogue.ts';
import { foldWords, withoutArticle } from '../text/normalise.ts';
import { categoryCodeOf, compileCategoryCodes, type CategoryCodes } from './category-code.ts';
import type {
  CategoryClassification,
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
  /**
   * Its words stay in `unclaimed`: of version 2, and the tag says less than they do (`Serbia` and
   * `Croatia` are both `other`).
   */
  readonly stays?: boolean;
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
  /** Folded: codes that say all that their tag does. */
  readonly languageCodes: ReadonlySet<string>;
  /** Folded: not before a dash inside a word, in a category's name. */
  readonly articles: ReadonlySet<string>;
}

/** A word of the name, with the forms it may match. */
interface NameWord {
  /** The folded word, then without ال, then without the feminine ending, then both. */
  readonly forms: readonly string[];
  /** Which part of a bilingual name it is in. */
  readonly part: number;
}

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

/** The rules once normalised, cached per rules object: the data is the same for every name. */
function compile(rules: ContentLanguageRules): CompiledRules {
  let compiled = compiledRules.get(rules);
  if (compiled === undefined) {
    const { categories } = rules;
    const prefixes = prefixTable(rules.prefixes);
    const codes = new Map(prefixes);
    for (const code of phrasesOf(categories.codes)) codes.set(code.words.join(' '), code);
    compiled = {
      prefixSeparators: rules.prefixSeparators,
      partSeparators: rules.partSeparators,
      markers: phraseTable(phrasesOf(rules.markers)),
      prefixes,
      words: phraseTable(phrasesOf(rules.words)),
      countries: phraseTable([
        ...phrasesOf(rules.countries),
        ...phrasesOf(categories.countries).map((phrase) => ({ ...phrase, stays: true })),
      ]),
      categoryCodes: compileCategoryCodes(categories, codes),
      languageCodes: new Set(categories.languageCodes.flatMap(foldWords)),
      articles: new Set(categories.articles.flatMap(foldWords)),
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

/** Matches one phrase table along the name, left to right; matched words are consumed. */
function scan(
  rule: LanguageRuleKind,
  table: PhraseTable,
  words: readonly NameWord[],
  by: Consumed,
  matched: LanguageRuleMatch[],
): void {
  for (let at = 0; at < words.length; at += 1) {
    if (by[at] !== undefined) continue;
    const phrase = longestAt(table, at, words, by);
    if (phrase === undefined) continue;
    const match: LanguageRuleMatch = { rule, tag: phrase.tag, phrase: phrase.text };
    if (phrase.stays !== true) {
      for (let k = 0; k < phrase.words.length; k += 1) by[at + k] = match;
    }
    matched.push(match);
    at += phrase.words.length - 1;
  }
}

/** The folded word itself: the first of its forms. */
const wordOf = (word: NameWord): string => word.forms[0] as string;

/** Rule 2 as version 1 has it, for a category and for an item. */
function readPrefix(
  name: string,
  words: readonly NameWord[],
  by: Consumed,
  rules: CompiledRules,
  isCategory: boolean,
): LanguageRuleMatch | undefined {
  // The table first: most names don't start with a code, and then the separator check (which folds
  // the start of the name again) is skipped.
  const first = words[0];
  const prefix = first === undefined ? undefined : rules.prefixes.get(wordOf(first));
  if (prefix === undefined || by[0] !== undefined) return undefined;
  const end = prefixEnd(name, rules.prefixSeparators);
  if (end < 0) return undefined;
  if (isCategory && rules.articles.has(wordOf(first as NameWord)) && isInsideWord(name, end)) {
    return undefined;
  }
  const match: LanguageRuleMatch = { rule: 'prefix', tag: prefix.tag, phrase: prefix.text };
  by[0] = match;
  return match;
}

/** Rule 2 as version 2 adds to it, for a category: see `unclaimed` for the words that stay. */
function readCategoryCode(
  name: string,
  kind: CatalogueKind,
  words: readonly NameWord[],
  by: Consumed,
  rules: CompiledRules,
): LanguageRuleMatch | undefined {
  const found = categoryCodeOf(name, kind, words.map(wordOf), rules.categoryCodes);
  // A marker has the words first: `AR DUB | …`.
  if (found === undefined || found.at.some((at) => by[at] !== undefined)) return undefined;
  const { code, folded } = found;
  const match: LanguageRuleMatch = { rule: 'prefix', tag: code.tag, phrase: code.text };
  // On live, version 1 has `UK` as a country's name too, wherever it stands: it goes on claiming it.
  const isCountry =
    kind === 'live' &&
    (rules.countries.get(folded) ?? []).some((p) => p.words.length === 1 && p.stays !== true);
  if (isCountry || rules.languageCodes.has(folded)) {
    for (const at of [...found.idle, ...found.at]) by[at] = match;
  }
  return match;
}

/** What the rules read in one name. */
interface Reading {
  readonly words: readonly NameWord[];
  readonly by: Consumed;
  /** Every rule that fired, in the order the rules applied. */
  readonly matched: LanguageRuleMatch[];
}

/**
 * Rules 1 and 2 (markers, then the prefix) and, for a category (`all`), rules 3 and 4 (language
 * words, then country names on live only, when no prefix or language word matched).
 */
function read(
  name: string,
  kind: CatalogueKind,
  rules: ContentLanguageRules,
  all: boolean,
): Reading {
  const compiled = compile(rules);
  const words = nameWords(name, compiled);
  const by: Consumed = [];
  const matched: LanguageRuleMatch[] = [];

  scan('marker', compiled.markers, words, by, matched);

  const prefix =
    readPrefix(name, words, by, compiled, all) ??
    (all ? readCategoryCode(name, kind, words, by, compiled) : undefined);
  if (prefix !== undefined) matched.push(prefix);

  if (all) {
    scan('word', compiled.words, words, by, matched);
    if (kind === 'live' && !matched.some((m) => m.rule === 'prefix' || m.rule === 'word')) {
      scan('country', compiled.countries, words, by, matched);
    }
  }
  return { words, by, matched };
}

/**
 * Tags one category (ADR-0019 §1): `{ tags, matched, notSure, unclaimed }`. Pure: the same name,
 * kind and rules always give the same result. `rules` is normally `CONTENT_LANGUAGE_RULES`.
 *
 *   classifyCategory('English Sub', 'series', CONTENT_LANGUAGE_RULES).tags      // ['sub']
 *   classifyCategory('Tunisia تونس', 'live', CONTENT_LANGUAGE_RULES).tags       // ['ar']
 *   classifyCategory('Kids', 'movie', CONTENT_LANGUAGE_RULES).notSure          // true
 *   classifyCategory('FR | Sports News', 'live', CONTENT_LANGUAGE_RULES).unclaimed
 *   // ['sports', 'news']
 */
export function classifyCategory(
  name: string,
  kind: CatalogueKind,
  rules: ContentLanguageRules,
): CategoryClassification {
  const { words, by, matched } = read(name, kind, rules, true);
  const found = new Set(matched.map((m) => m.tag));
  const tags = LANG_TAGS.filter((tag) => found.has(tag));
  const unclaimed = words.filter((_, at) => by[at] === undefined).map(wordOf);
  return { tags, matched, notSure: tags.length === 0, unclaimed };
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
