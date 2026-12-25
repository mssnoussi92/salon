// The tags in a raw name (US-29b): title-rules.ts compiled, a text cut into words, and the tags those
// words are. Which place in the name a text stands in is clean-title.ts's; here it is a `reach`.
import { LANG_TAGS, type LangTag } from '../catalogue.ts';
import type { LanguagePhrases } from '../language/types.ts';
import { foldWords, withoutArticle } from './normalise.ts';
import { TITLE_RULES, type TitleRules } from './title-rules.ts';

/** How far from brackets a tag may stand and still go; each reach includes the ones before it. */
export const REACH = {
  /** In brackets: nobody writes a title there. */
  closed: 0,
  /** Alone between separators, pipes among them. */
  separated: 1,
  /** At the end of the title, with no separator. */
  atTheEnd: 2,
  /** And at its start. */
  atBothEnds: 3,
} as const;
type Reach = (typeof REACH)[keyof typeof REACH];

interface TagPhrase {
  /** Folded, in order. */
  readonly words: readonly string[];
  /** `language`: a code or a language word; `label`: a quality, version or dubbing word. */
  readonly kind: 'marker' | 'language' | 'label';
  readonly tag?: LangTag;
  readonly reach: Reach;
  /** Outside brackets, only in capitals. */
  readonly capitals: boolean;
  /** At the end with no separator, only after two title words or more. */
  readonly afterTwoWords: boolean;
}

export interface TagRules {
  /** By first word, longest first. */
  readonly phrases: ReadonlyMap<string, readonly TagPhrase[]>;
  /** Every word of a phrase that may go outside brackets: most names end on none. */
  readonly openWords: ReadonlySet<string>;
  readonly leadingWords: ReadonlySet<string>;
  readonly beforeYear: ReadonlySet<string>;
  readonly beforeDate: ReadonlySet<string>;
  readonly tellApart: ReadonlySet<string>;
  readonly yearMin: number;
  readonly yearMax: number;
  readonly addedFrom: number;
  readonly addedUntil: number;
}

export interface NameWord {
  /** Folded (ADR-0019 §7 steps 1–7). */
  readonly word: string;
  readonly start: number;
  readonly end: number;
  readonly capitals: boolean;
}

/** A phrase found in a text, and where. */
export interface FoundTag {
  readonly phrase: TagPhrase;
  readonly start: number;
  readonly end: number;
}

/** What the words of a tag stand between: spaces, dashes, pipes, dots, slashes, U+E000–2 (cuts). */
const WORD = /[^\s\u2010-\u2015\u2212|\u2502\u2503\u2758\u00A6\uFF5C\uE000-\uE002_/\\+.,&-]+/g;

/** Folds to itself in lower case: most words, and folding is most of the work. */
const PLAIN = /^[A-Za-z0-9]+$/;

/** The folded feminine ending: ة becomes ه (ADR-0019 §7). */
const FEMININE = '\u0647';

const compiled = new WeakMap<TitleRules, TagRules>();

const keyOf = (text: string): string => foldWords(text).join(' ');
const keysOf = (texts: readonly string[]): Set<string> => new Set(texts.map(keyOf));

function eachPhrase(
  phrases: LanguagePhrases<LangTag>,
  visit: (text: string, tag: LangTag) => void,
): void {
  for (const tag of LANG_TAGS) for (const text of phrases[tag] ?? []) visit(text, tag);
}

/** Every phrase of the rules by its folded text. The first writer wins: a marker before a code. */
function phrasesOf(rules: TitleRules): Map<string, TagPhrase> {
  const reaches = new Map<string, Reach>();
  for (const text of rules.betweenSeparators) reaches.set(keyOf(text), REACH.separated);
  for (const text of rules.atTheEnd) reaches.set(keyOf(text), REACH.atTheEnd);
  for (const text of rules.atBothEnds) reaches.set(keyOf(text), REACH.atBothEnds);
  const inCapitals = keysOf(rules.inCapitals);
  const afterTwoWords = keysOf(rules.afterTwoWords);
  const soundLanguages = new Map<string, LangTag>();
  eachPhrase(rules.soundLanguages, (text, tag) => soundLanguages.set(keyOf(text), tag));

  const all = new Map<string, TagPhrase>();
  const add = (text: string, kind: TagPhrase['kind'], tag?: LangTag, code = false): void => {
    const key = keyOf(text);
    if (key === '' || all.has(key)) return;
    all.set(key, {
      words: key.split(' '),
      kind,
      ...(tag === undefined ? {} : { tag }),
      reach: reaches.get(key) ?? (code ? REACH.separated : REACH.closed),
      capitals: code || inCapitals.has(key),
      afterTwoWords: afterTwoWords.has(key),
    });
  };
  const addLabel = (text: string): void => add(text, 'label', soundLanguages.get(keyOf(text)));
  eachPhrase(rules.language.markers, (text, tag) => add(text, 'marker', tag));
  eachPhrase(rules.markers, (text, tag) => add(text, 'marker', tag));
  rules.match.versionWords.forEach(addLabel);
  rules.match.qualityWords.forEach(addLabel);
  rules.qualityWords.forEach(addLabel);
  rules.dubWords.forEach(addLabel);
  eachPhrase(rules.language.prefixes, (text, tag) => add(text, 'language', tag, true));
  eachPhrase(rules.language.words, (text, tag) => add(text, 'language', tag));
  return all;
}

/** The rules once folded, cached per rules object. */
export function tagRulesOf(rules: TitleRules): TagRules {
  const known = compiled.get(rules);
  if (known !== undefined) return known;
  const phrases = new Map<string, TagPhrase[]>();
  const openWords = new Set<string>();
  for (const phrase of phrasesOf(rules).values()) {
    const first = phrase.words[0] as string;
    const list = phrases.get(first);
    if (list === undefined) phrases.set(first, [phrase]);
    else list.push(phrase);
    if (phrase.reach > REACH.closed) for (const word of phrase.words) openWords.add(word);
  }
  for (const list of phrases.values()) list.sort((a, b) => b.words.length - a.words.length);
  const made: TagRules = {
    phrases,
    openWords,
    leadingWords: keysOf(rules.leadingWords),
    beforeYear: keysOf(rules.beforeYear),
    beforeDate: keysOf(rules.beforeDate),
    tellApart: keysOf(rules.tellApart),
    yearMin: rules.match.yearMin,
    yearMax: rules.match.yearMax,
    addedFrom: rules.addedFrom,
    addedUntil: rules.addedUntil,
  };
  compiled.set(rules, made);
  return made;
}

/** The words of a text, folded, with their places in it. */
export function nameWordsOf(text: string): NameWord[] {
  const words: NameWord[] = [];
  WORD.lastIndex = 0;
  for (let found = WORD.exec(text); found !== null; found = WORD.exec(text)) {
    const [raw] = found;
    const start = found.index;
    const capitals = raw === raw.toUpperCase();
    const end = start + raw.length;
    if (PLAIN.test(raw)) words.push({ word: raw.toLowerCase(), start, end, capitals });
    else for (const word of foldWords(raw)) words.push({ word, start, end, capitals });
  }
  return words;
}

/**
 * A word, and its forms without the feminine ending (مترجمة) and, in brackets only, without the
 * article ال: `[العربية]` is a language, but "قبعة المترجم" ends on a person.
 */
function formsOf(word: string, closed: boolean): string[] {
  const forms = [word];
  const bare = closed ? withoutArticle(word) : undefined;
  if (bare !== undefined) forms.push(bare);
  for (const form of forms.slice()) {
    if (form.length > 2 && form.endsWith(FEMININE)) forms.push(form.slice(0, -1));
  }
  return forms;
}

/** The longest phrase at `at` that may stand there. */
function phraseAt(
  words: readonly NameWord[],
  at: number,
  reach: Reach,
  rules: TagRules,
): TagPhrase | undefined {
  const closed = reach === REACH.closed;
  const fits = (phrase: TagPhrase): boolean =>
    phrase.reach >= reach &&
    at + phrase.words.length <= words.length &&
    phrase.words.every((wanted, k) => {
      const word = words[at + k] as NameWord;
      return (
        (closed || !phrase.capitals || word.capitals) &&
        (k === 0 || formsOf(word.word, closed).includes(wanted))
      );
    });
  let best: TagPhrase | undefined;
  for (const form of formsOf((words[at] as NameWord).word, closed)) {
    const found = rules.phrases.get(form)?.find(fits);
    if (found !== undefined && found.words.length > (best?.words.length ?? 0)) best = found;
  }
  return best;
}

/** The tags of a text, in order; null when one of its words is not a tag, or it has no word. */
export function readTags(
  words: readonly NameWord[],
  reach: Reach,
  rules: TagRules,
): FoundTag[] | null {
  const tags: FoundTag[] = [];
  let at = 0;
  while (at < words.length) {
    const phrase = phraseAt(words, at, reach, rules);
    if (phrase === undefined) return null;
    const { start } = words[at] as NameWord;
    at += phrase.words.length;
    tags.push({ phrase, start, end: (words[at - 1] as NameWord).end });
  }
  return tags.length === 0 ? null : tags;
}

/** True when the word may be part of a tag outside brackets. */
export function isOpenWord(word: NameWord | undefined, rules: TagRules): boolean {
  return word !== undefined && formsOf(word.word, false).some((form) => rules.openWords.has(form));
}

/**
 * For each of the words of a search, folded: whether it is a tag, or part of one, that may go outside
 * brackets. In any case, because people type in lower case. So a tag that is also a word (`it`, `us`)
 * is one here: the caller must not take it for a tag only.
 *
 *   areTags(['larkhollow', 'full', 'hd', 'fr'])  // [false, true, true, true]
 */
export function areTags(words: readonly string[], rules: TitleRules = TITLE_RULES): boolean[] {
  const tagRules = tagRulesOf(rules);
  const typed = words.map((word): NameWord => ({ word, start: 0, end: 0, capitals: true }));
  const found = words.map(() => false);
  let at = 0;
  while (at < words.length) {
    const length = phraseAt(typed, at, REACH.separated, tagRules)?.words.length ?? 0;
    found.fill(true, at, at + length);
    at += Math.max(length, 1);
  }
  return found;
}
