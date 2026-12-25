// What reads a name, whatever the name is (CORE-18a, CORE-18c; ADR-0019 §1): the folded words, the
// phrases found among them, and the first two rule kinds, the markers and the leading code, in version
// 1's form. An item's name is read with this alone (`readItemSignals`), and it is all that the screens
// need: the countries and the other rules of a category's name are classify.ts's, which loads later.
import { LANG_TAGS, type LangTag } from '../catalogue.ts';
import { foldWords, withoutArticle } from '../text/normalise.ts';
import type {
  LanguagePhrases,
  LanguageRuleKind,
  LanguageRuleMatch,
  NameRules,
  NameWordReading,
} from './types.ts';

/** The folded feminine ending: ة becomes ه (ADR-0019 §7). */
const FEMININE = '\u0647';

/** A prefix is 2–3 Latin letters once normalised. */
const PREFIX_CODE = /^[a-z]{2,3}$/;

export interface Phrase {
  readonly words: readonly string[];
  readonly tag: LangTag;
  /** As written in the rules. */
  readonly text: string;
  /** The country or the language, when the tag doesn't say it (`CategoryClassification.places`). */
  readonly place?: string;
}

/** Phrases by their first word, longest first. */
export type PhraseTable = ReadonlyMap<string, readonly Phrase[]>;

interface CompiledNameRules {
  readonly markers: PhraseTable;
  readonly prefixes: ReadonlyMap<string, Phrase>;
}

/** A word of the name, with the forms it may match. */
export interface NameWord {
  /** The folded word, then without ال, then without the feminine ending, then both. */
  readonly forms: readonly string[];
  /** Which part of a bilingual name it is in. */
  readonly part: number;
}

/** Per word of the name, the match that consumed it (`undefined`: none yet). */
type Consumed = (LanguageRuleMatch | undefined)[];

/** What the rules read in one name. */
export interface Reading {
  readonly words: readonly NameWord[];
  readonly by: Consumed;
  /** Every rule that fired, in the order the rules applied. */
  readonly matched: LanguageRuleMatch[];
  readonly places: Set<string>;
}

export function phrasesOf<T extends LangTag>(phrases: LanguagePhrases<T>): Phrase[] {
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

export function phraseTable(phrases: readonly Phrase[]): PhraseTable {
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

const compiledRules = new WeakMap<NameRules, CompiledNameRules>();

/** The rules once normalised, cached per rules object: the data is the same for every name. */
function compileNameRules(rules: NameRules): CompiledNameRules {
  let compiled = compiledRules.get(rules);
  if (compiled === undefined) {
    compiled = {
      markers: phraseTable(phrasesOf(rules.markers)),
      prefixes: prefixTable(rules.prefixes),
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

/** The name's words, and nothing read yet. */
export function startReading(name: string, rules: NameRules): Reading {
  const words: NameWord[] = [];
  splitOn(name, rules.partSeparators).forEach((part, index) => {
    for (const word of foldWords(part)) words.push({ forms: formsOf(word), part: index });
  });
  return { words, by: [], matched: [], places: new Set() };
}

/** The folded word itself: the first of its forms. */
export const wordOf = (word: NameWord): string => word.forms[0] as string;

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

/** Rule 2 as version 1 has it: the code that the name starts with, and where its separator is. */
export function prefixOf(
  name: string,
  { words, by }: Reading,
  rules: NameRules,
): { readonly phrase: Phrase; readonly end: number } | undefined {
  // The table first: most names don't start with a code, and then the separator check (which folds
  // the start of the name again) is skipped.
  const first = words[0];
  const phrase = compileNameRules(rules).prefixes.get(first === undefined ? '' : wordOf(first));
  if (phrase === undefined || by[0] !== undefined) return undefined;
  const end = prefixEnd(name, rules.prefixSeparators);
  return end < 0 ? undefined : { phrase, end };
}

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

export function longestAt(
  table: PhraseTable,
  at: number,
  { words, by }: Reading,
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

/** Notes that a rule fired, and the words it consumes. */
export function claim(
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
export function scan(rule: LanguageRuleKind, table: PhraseTable, reading: Reading): void {
  const { words, by } = reading;
  for (let at = 0; at < words.length; at += 1) {
    if (by[at] !== undefined) continue;
    const phrase = longestAt(table, at, reading);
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

/**
 * What an item's name takes from the rules (ADR-0020 §2.2; CORE-19b): its folded words, each with the
 * marker or the leading prefix code that consumed it. Language words and country names are never read
 * here: a title keeps them ("The French Film" keeps "french" and gives no `fr`).
 *
 *   readItemSignals('FR: Channel A HD', NAME_RULES)
 *   // [{ word: 'fr', match: { rule: 'prefix', tag: 'fr', phrase: 'FR' } }, { word: 'channel' },
 *   //  { word: 'a' }, { word: 'hd' }]
 */
export function readItemSignals(name: string, rules: NameRules): readonly NameWordReading[] {
  const reading = startReading(name, rules);
  scan('marker', compileNameRules(rules).markers, reading);
  const prefix = prefixOf(name, reading, rules);
  if (prefix !== undefined) claim(reading, 'prefix', prefix.phrase, [0]);
  return reading.words.map((word, at) => {
    const match = reading.by[at];
    return match === undefined ? { word: wordOf(word) } : { word: wordOf(word), match };
  });
}
