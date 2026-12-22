// Clean titles (US-29b; PRD US-29 AC1, AC3, AC4, MOV-05; ADR-0019 §5): what a film's or a series' raw
// name says once its language codes, its subtitle and dubbing markers, its quality tags and the year
// in brackets are taken off. One pure function, `cleanTitle`, for the data worker and, from v0.2,
// the companion. The words, and where each may go, are data (title-rules.ts).
//
// The rule is about WHERE a word stands, not only which word it is, because titles use the same
// words ("The French Teapot", "A Village in HD"). Something goes only when it is:
// 1. in brackets or between pipes, and everything there is a tag, or a year: `[4K]`, `|AR|`, `(2019)`;
// 2. alone between two separators (a pipe, a colon after it, a dash with a space, a bracket taken
//    off), and everything there is a tag: `FR - `, `EN: `, ` - VOSTFR`;
// 3. at the end, or for a few words at the start, with no separator: `… VOSTFR HD`, `4K …`.
// Anything else is title and stays as the provider wrote it. In doubt the text is kept: a tag too
// many is untidy, a word too few is another film. A name with nothing to take off comes back as it
// is, and so does a name that is nothing but tags (AC4).
//
// Each step puts a mark (`CUT`) where it took something off, so the text beside it is known to stand
// next to a tag; the steps run again until nothing goes, then the text is closed over the marks.
// Engine floor (03 §1.3): explicit code points, no Unicode property escapes, no lookbehind.
import { LANG_TAGS, type LangTag } from '../catalogue.ts';
import { foldWords } from './normalise.ts';
import { TITLE_RULES, type TitleRules } from './title-rules.ts';
import {
  isOpenWord,
  nameWordsOf,
  REACH,
  readTags,
  tagRulesOf,
  type FoundTag,
  type NameWord,
  type Reach,
  type TagRules,
} from './title-tags.ts';

/** A raw name, read. */
export interface CleanTitle {
  /** The raw name itself when nothing was taken off; never empty unless the raw name is. */
  readonly title: string;
  /** The year in brackets, when the name has one. */
  readonly year?: number;
  /** The quality, version and dubbing tags taken off, as the provider wrote them, in name order. */
  readonly tags: readonly string[];
  /**
   * The languages the text taken off names, in `LANG_TAGS` order: they join the item's category tags
   * for its chips (ADR-0019 §5).
   */
  readonly langTags: readonly LangTag[];
}

/** One name being cleaned: what was taken off so far. */
interface Cleaning {
  readonly rules: TagRules;
  /** The one year that goes: the last in brackets. */
  readonly year: number | undefined;
  readonly langTags: Set<LangTag>;
  readonly tags: string[];
}

/** A longer name is no title: it comes back as it is, so no name can keep the worker busy. */
const MAX_LENGTH = 300;

/** Stands where something was taken off: a private-use character, removed from raw names first. */
const CUT = '\uE000';
/** `|` and what providers draw one with (│ ┃ ❘ ¦ ｜), for a character class. */
const PIPES = '|\\u2502\\u2503\\u2758\\u00A6\\uFF5C';
/** The hyphen and the dashes, to end a character class: a hyphen elsewhere is a range. */
const DASHES = '\\u2010-\\u2015\\u2212-';

/** Controls that place text left or right (a cut could part a pair), zero-width space, U+E000. */
const INVISIBLE = /[\u200B\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF\uE000]/g;
/** Brackets with none inside; the pair is checked apart. */
const BRACKETS = /([([{])([^()[\]{}]*)([)\]}])/g;
const CLOSING: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };
/** `|AR|`: pipes right against the text, used as brackets. */
const PIPED = new RegExp(
  `(^|[\\s${CUT}${PIPES}])[${PIPES}]([^\\s${CUT}${PIPES}](?:[^${CUT}${PIPES}]*[^\\s${CUT}${PIPES}])?)[${PIPES}](?=[\\s${CUT}${PIPES}]|$)`,
  'g',
);
/** Brackets that hold nothing, or nothing any more. */
const BLANK = new RegExp(`^[\\s${CUT}.,/${PIPES}${DASHES}]*$`);
/** Parts of a name, and what is between them. */
const BETWEEN_PARTS = new RegExp(`([${CUT}${PIPES}])`);
/** Never inside a tag that stands without brackets: `Life in HD!`. */
const PUNCTUATION = /[!?;:,'"’“”«»()[\]{}&]/;
const YEAR = /^[0-9]{4}$/;

/** A dash that separates has a space, or an end of the text, on one side at least. */
const DASH = `(?:\\s[${DASHES}]+|[${DASHES}]+(?=[\\s${CUT}]|$))`;
/** A part up to its first separator: what it starts with, then the field. */
const FIRST_FIELD = new RegExp(`^([\\s:${DASHES}]*)(.*?)\\s*(?::|${DASH})`);
/** A part, and its field after the last dash. */
const LAST_FIELD = new RegExp(`^(.*)${DASH}\\s*(.*?)[\\s:${DASHES}]*$`);

const SEPARATOR = `(?:[\\s:${PIPES}]|[${DASHES}]+(?=[\\s:${CUT}${PIPES}]|$))`;
/** A cut with the spaces, separators and cuts around it. */
const AROUND_CUTS = new RegExp(`${SEPARATOR}*${CUT}(?:${CUT}|${SEPARATOR})*`, 'g');
const FIRST_SEPARATOR = new RegExp(`(\\s?)([:${PIPES}]|[${DASHES}]+)`);
/** Separators at the ends of a title, once something was taken off beside them. */
const LEFT_OVER = new RegExp(
  `^[\\s:${PIPES}]+|(?:[\\s:;,${PIPES}]|\\s[${DASHES}]+(?=\\s|$))+$`,
  'g',
);

/** Runs `take` on what each pair of brackets, and each pair of tight pipes, holds. */
function replaceClosed(name: string, take: (inner: string, round: boolean) => boolean): string {
  return name
    .replace(BRACKETS, (whole: string, open: string, inner: string, close: string) =>
      CLOSING[open] === close && take(inner, open === '(') ? CUT : whole,
    )
    .replace(PIPED, (whole: string, ahead: string, inner: string) =>
      take(inner, false) ? ahead + CUT : whole,
    );
}

/** The year brackets hold, and the tags beside it; undefined when they hold anything else. */
function readYear(
  words: readonly NameWord[],
  rules: TagRules,
): { readonly year: number; readonly tags: readonly FoundTag[] } | undefined {
  const isYear = ({ word }: NameWord): boolean =>
    YEAR.test(word) && Number(word) >= rules.yearMin && Number(word) <= rules.yearMax;
  const [found, ...more] = words.filter(isYear);
  if (found === undefined || more.length > 0) return undefined;
  const year = Number(found.word);
  if (words.length === 1) return { year, tags: [] };
  const tags = readTags(
    words.filter((word) => word !== found),
    REACH.closed,
    rules,
  );
  return tags === null ? undefined : { year, tags };
}

/** The last year in brackets: `Larkhollow (1931) (2014)` is of 2014, and keeps its 1931. */
function lastYear(name: string, rules: TagRules): number | undefined {
  let year: number | undefined;
  replaceClosed(name, (inner) => {
    year = readYear(nameWordsOf(inner), rules)?.year ?? year;
    return false;
  });
  return year;
}

/**
 * Notes tags as taken off `text`. Beside a marker, a language is the subtitles' or the dubbing's
 * (`FR Subs`, `[مترجم عربي]`), not the sound's: it gives no tag of its own.
 */
function note(cleaning: Cleaning, tags: readonly FoundTag[], text: string): void {
  const marked = tags.some(({ phrase }) => phrase.kind === 'marker');
  for (const { phrase, start, end } of tags) {
    if (phrase.kind === 'label') cleaning.tags.push(text.slice(start, end));
    if (phrase.tag !== undefined && !(marked && phrase.kind === 'language')) {
      cleaning.langTags.add(phrase.tag);
    }
  }
}

/** True, and noted, when `text` is nothing but tags that may stand there. */
function takes(
  cleaning: Cleaning,
  text: string,
  words: readonly NameWord[],
  reach: Reach,
): boolean {
  if (reach !== REACH.closed && PUNCTUATION.test(text)) return false;
  const tags = readTags(words, reach, cleaning.rules);
  if (tags === null) return false;
  note(cleaning, tags, text);
  return true;
}

/** `(US)`, ` - UK`: after a title, a code that tells two series of one name apart. */
function tellsApart(words: readonly NameWord[], rules: TagRules): boolean {
  return words.length === 1 && rules.tellApart.has((words[0] as NameWord).word);
}

/** Rule 1: true when what brackets or tight pipes hold goes, and they with it. */
function takesClosed(cleaning: Cleaning, inner: string, round: boolean): boolean {
  if (BLANK.test(inner)) return true;
  const words = nameWordsOf(inner);
  const dated = readYear(words, cleaning.rules);
  if (dated !== undefined) {
    if (dated.year !== cleaning.year) return false;
    note(cleaning, dated.tags, inner);
    return true;
  }
  if (round && tellsApart(words, cleaning.rules)) return false;
  return takes(cleaning, inner, words, REACH.closed);
}

/** `Title VOSTFR HD`: the longest run of tags at the end whose first may stand there by itself. */
function cutEnd(cleaning: Cleaning, part: string, words: readonly NameWord[]): string | undefined {
  const { rules } = cleaning;
  let from = words.length;
  while (isOpenWord(words[from - 1], rules)) from -= 1;
  for (let at = Math.max(from, 1); at < words.length; at += 1) {
    const { start } = words[at] as NameWord;
    const before = words[at - 1] as NameWord;
    const run = part.slice(start);
    if (!/^[^+&]*\s$/.test(part.slice(before.end, start)) || PUNCTUATION.test(run)) continue;
    if (rules.leadingWords.has(before.word)) continue;
    const tags = readTags(words.slice(at), REACH.separated, rules);
    if (tags === null) continue;
    const { phrase } = tags[0] as FoundTag;
    if (phrase.reach < REACH.atTheEnd || (phrase.afterTwoWords && at < 2)) continue;
    note(cleaning, tags, part);
    return part.slice(0, start) + CUT;
  }
  return undefined;
}

/** `4K Title`: the same at the start, for the words no title starts with. */
function cutStart(
  cleaning: Cleaning,
  part: string,
  words: readonly NameWord[],
): string | undefined {
  const { rules } = cleaning;
  let to = 0;
  while (isOpenWord(words[to], rules)) to += 1;
  for (let at = Math.min(to, words.length - 1); at > 0; at -= 1) {
    const { end } = words[at - 1] as NameWord;
    if (part.charAt(end) !== ' ' || PUNCTUATION.test(part.slice(0, end))) continue;
    const tags = readTags(words.slice(0, at), REACH.separated, rules);
    if (tags === null || (tags[tags.length - 1] as FoundTag).phrase.reach < REACH.atBothEnds) {
      continue;
    }
    note(cleaning, tags, part);
    return CUT + part.slice(end);
  }
  return undefined;
}

/** Rules 2 and 3 on one part; `piped` when a pipe is on one side of it. */
function cleanPart(cleaning: Cleaning, part: string, piped: boolean, isFirst: boolean): string {
  const { rules } = cleaning;
  const words = nameWordsOf(part);
  const stays = !piped && !isFirst && tellsApart(words, rules);
  if (!stays && takes(cleaning, part, words, piped ? REACH.closed : REACH.separated)) return CUT;

  // A field of tags, or a run of them, starts or ends on a word of one: most parts do neither.
  const takesField = (field: string): boolean =>
    takes(cleaning, field, nameWordsOf(field), REACH.separated);
  if (isOpenWord(words[0], rules)) {
    const first = FIRST_FIELD.exec(part);
    if (first !== null && takesField(first[2] as string)) return CUT + part.slice(first[0].length);
  }
  if (isOpenWord(words[words.length - 1], rules)) {
    const last = LAST_FIELD.exec(part);
    if (last !== null) {
      const [, title, field] = last as unknown as readonly [string, string, string];
      if (!tellsApart(nameWordsOf(field), rules) && takesField(field)) return title + CUT;
    }
  }
  return cutEnd(cleaning, part, words) ?? cutStart(cleaning, part, words) ?? part;
}

function cleanParts(cleaning: Cleaning, name: string): string {
  // Odd places hold the pipe or the cut between two parts.
  const parts = name.split(BETWEEN_PARTS);
  const isPipe = (at: number): boolean => parts[at] !== undefined && parts[at] !== CUT;
  return parts
    .map((part, at) =>
      at % 2 === 1 ? part : cleanPart(cleaning, part, isPipe(at - 1) || isPipe(at + 1), at === 0),
    )
    .join('');
}

/** Closes the text over its cuts: one space, or the first separator when one still divides. */
function closeCuts(text: string): string {
  return text
    .replace(AROUND_CUTS, (around: string, at: number) => {
      const after = at + around.length;
      if (at === 0 || after === text.length) return '';
      const separator = FIRST_SEPARATOR.exec(around);
      if (separator === null) return /[.,;!?)]/.test(text.charAt(after)) ? '' : ' ';
      const [, space, mark] = separator as unknown as readonly [string, string, string];
      return mark === ':' && space === '' ? ': ' : ` ${mark} `;
    })
    .replace(LEFT_OVER, '');
}

/** The tags once each, in the order the name has them. */
function inNameOrder(tags: readonly string[], name: string): string[] {
  const byKey = new Map<string, string>();
  for (const tag of tags.slice().sort((a, b) => name.indexOf(a) - name.indexOf(b))) {
    const key = foldWords(tag).join(' ');
    if (!byKey.has(key)) byKey.set(key, tag);
  }
  return Array.from(byKey.values());
}

/**
 * The clean title of a film's or a series' raw name (PRD US-29 AC1), with the year in brackets and
 * the tags taken off. The raw name comes back untouched when it has none, and when it is nothing
 * else (AC4). Pure; `rules` defaults to the shipped ones.
 *
 *   cleanTitle('FR - Le Phare de Brumeval (2019) 4K')
 *   // { title: 'Le Phare de Brumeval', year: 2019, tags: ['4K'], langTags: ['fr'] }
 *   cleanTitle('A Village in HD')
 *   // { title: 'A Village in HD', tags: [], langTags: [] }
 *
 * Not for live channels: their quality words tell two copies of one channel apart.
 */
export function cleanTitle(raw: string, rules: TitleRules = TITLE_RULES): CleanTitle {
  const untouched: CleanTitle = { title: raw, tags: [], langTags: [] };
  if (raw.length > MAX_LENGTH) return untouched;
  const name = raw.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const tagRules = tagRulesOf(rules);
  const cleaning: Cleaning = {
    rules: tagRules,
    year: lastYear(name, tagRules),
    langTags: new Set(),
    tags: [],
  };

  let text = name;
  let before: string;
  do {
    before = text;
    text = replaceClosed(text, (inner, round) => takesClosed(cleaning, inner, round));
    text = cleanParts(cleaning, text);
  } while (text !== before);
  if (text === name) return untouched;

  const title = closeCuts(text);
  if (foldWords(title).length === 0) return untouched;
  const { year, langTags, tags } = cleaning;
  return {
    title,
    ...(year === undefined ? {} : { year }),
    tags: inNameOrder(tags, name),
    langTags: LANG_TAGS.filter((tag) => langTags.has(tag)),
  };
}
