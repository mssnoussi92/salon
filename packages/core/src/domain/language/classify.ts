// The content-language classifier (CORE-18a; ADR-0019 §1; 03 §3.4.1, §4.10): a pure function of a
// category's name, its kind and the keyword rules. It runs in the data worker when the category
// lists load (about 350 names) and, from v0.2, in the companion at index build time, so both tag
// every category the same way.
//
// The rule kinds apply in ADR-0019 §1's order, on the normalised words of the name:
// 1. markers: anywhere; a marker consumes its words, so "English Sub" gives `sub`, not `en`;
// 2. prefix: the name's first word, when it is the only word before the first prefix separator,
//    has 2–3 letters and is in the table (`FR | …`, `AR: …`, `DE - …`);
// 3. language words, in either script;
// 4. country names, for live categories only, and only when no prefix or language word matched.
// Each part of a bilingual name (`French Movies | أفلام فرنسية`) is matched on its own: a phrase
// never spans two parts, and the tags of all parts are merged. Arabic script alone is never a
// signal. When no rule fires the result is "not sure": no tag is ever guessed.
import { LANG_TAGS, type CatalogueKind, type LangTag } from '../catalogue.ts';
import { foldWords, withoutArticle } from '../text/normalise.ts';
import type {
  CategoryClassification,
  ContentLanguageRules,
  LanguagePhrases,
  LanguageRuleKind,
  LanguageRuleMatch,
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

function phraseTable<T extends LangTag>(phrases: LanguagePhrases<T>): PhraseTable {
  const table = new Map<string, Phrase[]>();
  for (const phrase of phrasesOf(phrases)) {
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
    compiled = {
      prefixSeparators: rules.prefixSeparators,
      partSeparators: rules.partSeparators,
      markers: phraseTable(rules.markers),
      prefixes: prefixTable(rules.prefixes),
      words: phraseTable(rules.words),
      countries: phraseTable(rules.countries),
    };
    compiledRules.set(rules, compiled);
  }
  return compiled;
}

function formsOf(word: string): string[] {
  const forms = [word];
  const bare = withoutArticle(word);
  if (bare !== undefined) forms.push(bare);
  for (const form of forms.slice()) {
    if (form.length > 2 && form.endsWith(FEMININE)) forms.push(form.slice(0, -1));
  }
  return forms;
}

function splitOn(text: string, separators: readonly string[]): string[] {
  let parts = [text];
  for (const separator of separators) {
    if (separator === '') continue;
    parts = parts.flatMap((part) => part.split(separator));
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
 * True when exactly one word comes before the first prefix separator, ignoring separators the name
 * starts with (`|FR| …`). That word is then the name's first word.
 */
function hasPrefixWord(name: string, separators: readonly string[]): boolean {
  const isSeparator = (char: string): boolean => char.trim() === '' || separators.includes(char);
  let start = 0;
  while (start < name.length && isSeparator(name.charAt(start))) start += 1;
  for (let end = start; end < name.length; end += 1) {
    if (separators.includes(name.charAt(end))) {
      return foldWords(name.slice(start, end)).length === 1;
    }
  }
  return false;
}

function fits(phrase: Phrase, at: number, words: readonly NameWord[], used: boolean[]): boolean {
  const n = phrase.words.length;
  if (at + n > words.length) return false;
  const part = (words[at] as NameWord).part;
  for (let k = 0; k < n; k += 1) {
    const word = words[at + k] as NameWord;
    if (used[at + k] === true || word.part !== part) return false;
    if (!word.forms.includes(phrase.words[k] as string)) return false;
  }
  return true;
}

function longestAt(
  table: PhraseTable,
  at: number,
  words: readonly NameWord[],
  used: boolean[],
): Phrase | undefined {
  let best: Phrase | undefined;
  for (const form of (words[at] as NameWord).forms) {
    for (const phrase of table.get(form) ?? []) {
      if (best !== undefined && phrase.words.length <= best.words.length) break;
      if (fits(phrase, at, words, used)) best = phrase;
    }
  }
  return best;
}

/** Matches one phrase table along the name, left to right; matched words are consumed. */
function scan(
  rule: LanguageRuleKind,
  table: PhraseTable,
  words: readonly NameWord[],
  used: boolean[],
  matched: LanguageRuleMatch[],
): void {
  for (let at = 0; at < words.length; at += 1) {
    if (used[at] === true) continue;
    const phrase = longestAt(table, at, words, used);
    if (phrase === undefined) continue;
    for (let k = 0; k < phrase.words.length; k += 1) used[at + k] = true;
    matched.push({ rule, tag: phrase.tag, phrase: phrase.text });
    at += phrase.words.length - 1;
  }
}

/**
 * Tags one category (ADR-0019 §1): `{ tags, matched, notSure }`. Pure: the same name, kind and rules
 * always give the same result. `rules` is normally `CONTENT_LANGUAGE_RULES`.
 *
 *   classifyCategory('English Sub', 'series', CONTENT_LANGUAGE_RULES).tags      // ['sub']
 *   classifyCategory('Tunisia تونس', 'live', CONTENT_LANGUAGE_RULES).tags       // ['ar']
 *   classifyCategory('Kids', 'movie', CONTENT_LANGUAGE_RULES).notSure          // true
 */
export function classifyCategory(
  name: string,
  kind: CatalogueKind,
  rules: ContentLanguageRules,
): CategoryClassification {
  const compiled = compile(rules);
  const words = nameWords(name, compiled);
  const used: boolean[] = [];
  const matched: LanguageRuleMatch[] = [];

  scan('marker', compiled.markers, words, used, matched);

  const first = words[0];
  if (first !== undefined && used[0] !== true && hasPrefixWord(name, compiled.prefixSeparators)) {
    const prefix = compiled.prefixes.get(first.forms[0] as string);
    if (prefix !== undefined) {
      used[0] = true;
      matched.push({ rule: 'prefix', tag: prefix.tag, phrase: prefix.text });
    }
  }

  scan('word', compiled.words, words, used, matched);

  if (kind === 'live' && !matched.some((m) => m.rule === 'prefix' || m.rule === 'word')) {
    scan('country', compiled.countries, words, used, matched);
  }

  const found = new Set(matched.map((m) => m.tag));
  const tags = LANG_TAGS.filter((tag) => found.has(tag));
  return { tags, matched, notSure: tags.length === 0 };
}
