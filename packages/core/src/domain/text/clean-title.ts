// Clean titles (US-29b; PRD US-29 AC1, AC3, AC4, MOV-05; ADR-0019 §5): what a film's or a series' raw
// name says once its language codes, its subtitle and dubbing markers, its quality tags and the year
// in brackets are taken off. One pure function, `cleanTitle`, for the data worker and, from v0.2,
// the companion. The words, and where each may go, are data (title-rules.ts).
//
// The rule is about WHERE a word stands, not only which word it is, because titles use the same
// words ("The French Teapot", "A Village in HD"). Something goes only when it is:
// 1. in brackets, and everything there is a tag, or a year: `[4K]`, `(French)`, `(2019)`;
// 2. alone between two separators (a pipe, a colon after it, a dash with a space, a bracket taken
//    off), and everything there is a tag: `FR - `, `EN: `, `|AR|`, ` - VOSTFR`;
// 3. at the end, or for a few words at the start, with no separator: `… VOSTFR HD`, `4K …`;
// 4. the year the provider's own field gives, after the title: `… 2021`, ` - 2018`, `| 2021 |` (OD-19);
//    when that field gives none, a year alone after the last dash or pipe: `… - 2026` (OD-34);
// 5. a date that somebody added to the list with the film: `[18-12]`, `… 12/2025` (see `isAddedDate`).
// Before all that the marks around the name go: `Larkhollow ✅✅` (marks.ts, a channel's too).
// Anything else is title and stays as the provider wrote it. In doubt the text is kept: a tag too
// many is untidy, a word too few is another film. A name with nothing to take off comes back as it
// is, and so does a name that is nothing but tags (AC4).
//
// A title may be one word that is also a code or a language (docs/briefs/US-29b.md §5). Nobody
// writes a title in brackets, but anybody may write one between pipes: there a code goes in capitals
// only and a language word never. In capitals too, only the first code before a title is the prefix
// (ADR-0019 §1): in `EN | IT | …` the second may be the title, and stays.
//
// Each step puts a mark (`CUT`, or `LANGUAGE_CUT`) where it took something off, so the text beside it
// is known to stand next to a tag; the steps run again until nothing goes, then the text is closed
// over the marks.
// Engine floor (03 §1.3): explicit code points, no Unicode property escapes, no lookbehind.
import { LANG_TAGS, type LangTag } from '../catalogue.ts';
import { DASHES, MAX_LENGTH, PIPES, withoutMarks } from './marks.ts';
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
  type TagRules,
} from './title-tags.ts';

/** A raw name, read. */
export interface CleanTitle {
  /** The raw name itself when nothing was taken off; never empty unless the raw name is. */
  readonly title: string;
  /** The year taken off: the one in brackets, else the one without (rule 4). */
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
  /**
   * The year that goes without brackets: the provider's own, else the one of the last field. None when a
   * year in brackets goes: the other one is the title's then (`Larkhollow Gala 2021 (2021)`).
   */
  readonly bareYear: string | undefined;
  readonly langTags: Set<LangTag>;
  readonly tags: string[];
  /** A code went that stood in no brackets: were it the title, only codes would be left. */
  bareCode: boolean;
}

/** Where a part of a name stands. */
interface Place {
  /** A pipe is on one side of it. */
  readonly piped: boolean;
  /** Nothing is before it, not even a mark. */
  readonly isFirst: boolean;
  /** Title is before it: more than codes that stayed. */
  readonly afterTitle: boolean;
  /** A language went before it and no title is between: a code here may be the title. */
  readonly afterLanguage: boolean;
  /** What is after it: a pipe or a mark, the next part, and so on. */
  readonly after: readonly string[];
}

/** Stands where something was taken off: a private-use character, removed from raw names first. */
const CUT = '\uE000';
/** The same, where what went names the sound's language. */
const LANGUAGE_CUT = '\uE001';
/** The same, for a year that stood in no brackets. */
const YEAR_CUT = '\uE002';
/** The marks, for a character class. */
const CUTS = '\\uE000-\\uE002';

/** Controls that place text left or right (a cut could part a pair), zero-width space, the marks. */
const INVISIBLE = /[\u200B\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF\uE000-\uE002]/g;
/** Brackets with none inside; the pair is checked apart. */
const BRACKETS = /([([{])([^()[\]{}]*)([)\]}])/g;
const CLOSING: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };
/** `|AR|`, `|2019|`: pipes right against the text, used as brackets. */
const PIPED = new RegExp(
  `(^|[\\s${CUTS}${PIPES}])[${PIPES}]([^\\s${CUTS}${PIPES}](?:[^${CUTS}${PIPES}]*[^\\s${CUTS}${PIPES}])?)[${PIPES}](?=[\\s${CUTS}${PIPES}]|$)`,
  'g',
);
/** Brackets that hold nothing, or nothing any more. */
const BLANK = new RegExp(`^[\\s${CUTS}.,/${PIPES}${DASHES}]*$`);
/** Parts of a name, and what is between them. */
const BETWEEN_PARTS = new RegExp(`([${CUTS}${PIPES}])`);
const PIPE_AT_END = new RegExp(`[${PIPES}]$`);
/** The last field, when it has four characters: `… - 2026`, `| … | 2026 |`. */
const LAST_OF_FOUR = new RegExp(`(?:\\s[${DASHES}]+|[${PIPES}])\\s*(\\S{4})\\s*[${PIPES}]?$`);
/** Marks inside a tag: `Full [FR] HD`. */
const MARKS_INSIDE = new RegExp(`\\s*[${CUTS}][\\s${CUTS}]*`, 'g');
/** Never inside a tag that stands without brackets: `Life in HD!`. */
const PUNCTUATION = /[!?;:,'"’“”«»()[\]{}&]/;
const YEAR = /^[0-9]{4}$/;

/** A dash that separates has a space, or an end of the text, on one side at least. */
const DASH = `(?:\\s[${DASHES}]+|[${DASHES}]+(?=[\\s${CUTS}]|$))`;
/** A part up to its first separator: what it starts with, then the field. */
const FIRST_FIELD = new RegExp(`^([\\s:${DASHES}]*)(.*?)\\s*(?::|${DASH})`);
/** A part, its last dash, and the field after it. */
const LAST_FIELD = new RegExp(`^(.*)(${DASH}\\s*)(.*?)[\\s:${DASHES}]*$`);
const DIVIDED = new RegExp(DASH);
/** What may stand before a year or a date in no brackets, back to the word before it, and after it. */
const BEFORE_YEAR = new RegExp(`^[^+&]*\\s[${DASHES}]*$`);
const AFTER_YEAR = new RegExp(`^[\\s${DASHES}]*$`);

const SEPARATOR = `(?:[\\s:${PIPES}]|[${DASHES}]+(?=[\\s:${CUTS}${PIPES}]|$))`;
/** A cut with the spaces, separators and cuts around it. */
const AROUND_CUTS = new RegExp(`${SEPARATOR}*[${CUTS}](?:[${CUTS}]|${SEPARATOR})*`, 'g');
const FIRST_SEPARATOR = new RegExp(`(\\s?)([:${PIPES}]|[${DASHES}]+)`);
/** Separators at the ends of a title, once something was taken off beside them. */
const LEFT_OVER = new RegExp(
  `^[\\s:${PIPES}]+|(?:[\\s:;,${PIPES}]|\\s[${DASHES}]+(?=\\s|$))+$`,
  'g',
);

/** What brackets, or tight pipes, become; undefined when they stay. `open` is `|` for a pipe. */
type Take = (inner: string, open: string) => string | undefined;

/** Runs `take` on what each pair of brackets, and each pair of tight pipes, holds. */
function replaceClosed(name: string, take: Take): string {
  return name
    .replace(BRACKETS, (whole: string, open: string, inner: string, close: string) =>
      CLOSING[open] === close ? (take(inner, open) ?? whole) : whole,
    )
    .replace(PIPED, (whole: string, ahead: string, inner: string) => {
      const left = take(inner, '|');
      return left === undefined ? whole : ahead + left;
    });
}

const isDay = (word: string): boolean => /^(?:0[1-9]|[12][0-9]|3[01])$/.test(word);
const isMonth = (word: string): boolean => /^(?:0[1-9]|1[0-2])$/.test(word);
const isAddedYear = (word: string, { addedFrom, addedUntil }: TagRules): boolean =>
  YEAR.test(word) && Number(word) >= addedFrom && Number(word) <= addedUntil;

/** The tags brackets or tight pipes hold, and the year; undefined when they hold anything else. */
function readClosed(
  inner: string,
  open: string,
  rules: TagRules,
): { readonly year?: number; readonly tags: readonly FoundTag[] } | undefined {
  const words = nameWordsOf(inner);
  const isYear = ({ word }: NameWord): boolean =>
    YEAR.test(word) && Number(word) >= rules.yearMin && Number(word) <= rules.yearMax;
  const [found, ...more] = words.filter(isYear);
  if (more.length > 0) return undefined;
  const others = words.filter((word) => word !== found);
  const tags = readTags(others, open === '|' ? REACH.separated : REACH.closed, rules);
  if (found === undefined) return tags === null ? undefined : { tags };
  if (tags === null && others.length > 0) return undefined;
  return { year: Number(found.word), tags: tags ?? [] };
}

/** The last year in brackets: `Larkhollow (1931) (2014)` is of 2014, and keeps its 1931. */
function lastYear(name: string, rules: TagRules): number | undefined {
  let year: number | undefined;
  replaceClosed(name, (inner, open) => {
    year = readClosed(inner, open, rules)?.year ?? year;
    return undefined;
  });
  return year;
}

/**
 * The year alone in the last field of a name whose provider gives none in its own (OD-34). Up to the
 * last one that a list can have: `Larkhollow - 2077` is a title. None when an earlier year ends the
 * title before it: the two are a run (`Larkhollow 2018 - 2021`). A title that is a year has no run.
 */
function fieldYear(name: string, { yearMin, addedUntil }: TagRules): number | undefined {
  const last = LAST_OF_FOUR.exec(name);
  const [field] = nameWordsOf(last?.[1] ?? '');
  if (last === null || field === undefined || !YEAR.test(field.word)) return undefined;
  const year = Number(field.word);
  if (year < yearMin || year > addedUntil) return undefined;
  const before = nameWordsOf(name.slice(0, last.index));
  const from = before.length > 1 ? (before[before.length - 1]?.word ?? '') : '';
  const isRun = YEAR.test(from) && Number(from) >= yearMin && Number(from) < year;
  return isRun ? undefined : year;
}

/**
 * What stands between the words of a date: one sign, the same one all along. None when a word has
 * more against it than its digits (`12/2025!`).
 */
function jointOf(text: string, words: readonly NameWord[]): string | undefined {
  if (words.some(({ word, start, end }) => end - start !== word.length)) return undefined;
  const joints = words
    .slice(1)
    .map(({ start }, k) => text.slice((words[k] as NameWord).end, start));
  return joints.every((joint) => joint === joints[0]) ? joints[0] : undefined;
}

/**
 * Rule 5 in brackets: a day and a month, a month and a year, or all three, and nothing else. Never
 * one that may be the title's, or a part of it (`9/11`, `24/7`, `1/2`, `16/9`, `10-12`):
 * - each number has its two digits, and the year is one when a list may have added a film: not
 *   1944, and not 2077 or `63`, which a title may name;
 * - without a year only in square brackets, where a list writes its own words, and only when the
 *   first number is the larger: `[10-12]` may be the parts or the ages 10 to 12, `[18-12]` can't;
 * - so are a year of two digits, and a month and a year without a slash.
 */
function isAddedDate(inner: string, open: string, rules: TagRules): boolean {
  const words = nameWordsOf(inner);
  const joint = jointOf(inner, words);
  const [first, last] = [words[0], words[words.length - 1]];
  if (joint === undefined || !/^[/.-]$/.test(joint) || first === undefined || last === undefined) {
    return false;
  }
  if (inner.slice(0, first.start).trim() !== '' || inner.slice(last.end).trim() !== '')
    return false;
  const [a = '', b = '', c = ''] = words.map(({ word }) => word);
  const isLoose = open === '[' || open === '{';
  if (words.length === 2) {
    if (isMonth(a) && isAddedYear(b, rules)) return isLoose || joint === '/';
    return isLoose && isDay(a) && isMonth(b) && a > b;
  }
  if (words.length !== 3) return false;
  if (isAddedYear(a, rules)) return isMonth(b) && isDay(c);
  const isYear = isAddedYear(c, rules) || (isLoose && isAddedYear(`20${c}`, rules));
  return isYear && ((isDay(a) && isMonth(b)) || (isMonth(a) && isDay(b)));
}

/** A tag as the provider wrote it, with no mark inside. */
function textOf({ start, end }: FoundTag, text: string): string {
  return text.slice(start, end).replace(MARKS_INSIDE, ' ');
}

/**
 * The tags that name the sound's language. Beside a marker, a language is the subtitles' or the
 * dubbing's (`FR Subs`, `[AR DUB]`): it gives no tag of its own, and is no title either.
 */
function languagesOf(tags: readonly FoundTag[]): readonly FoundTag[] {
  const marked = tags.some(({ phrase }) => phrase.kind === 'marker');
  return marked ? [] : tags.filter(({ phrase }) => phrase.kind === 'language');
}

/** `(US)`, ` - UK`: after a title, the codes that tell two series of one name apart. */
function tellingApart(tags: readonly FoundTag[], rules: TagRules): readonly FoundTag[] {
  return languagesOf(tags).filter(({ phrase }) => rules.tellApart.has(phrase.words.join(' ')));
}

/** Notes tags as taken off `text`, and gives the mark that stands for them. */
function note(cleaning: Cleaning, tags: readonly FoundTag[], text: string): string {
  const languages = languagesOf(tags);
  for (const tag of tags) {
    const { kind, tag: language } = tag.phrase;
    if (kind === 'label') cleaning.tags.push(textOf(tag, text));
    if (language !== undefined && (kind !== 'language' || languages.length > 0)) {
      cleaning.langTags.add(language);
    }
  }
  return languages.length > 0 ? LANGUAGE_CUT : CUT;
}

/** Rule 1: what stands in the place of brackets or tight pipes; undefined when they stay. */
function cutClosed(cleaning: Cleaning, inner: string, open: string): string | undefined {
  const { rules } = cleaning;
  if (BLANK.test(inner) || isAddedDate(inner, open, rules)) return CUT;
  const found = readClosed(inner, open, rules);
  if (found === undefined || (found.year !== undefined && found.year !== cleaning.year)) {
    return undefined;
  }
  const { tags } = found;
  const kept = open === '(' ? tellingApart(tags, rules) : [];
  if (kept.length > 0 && kept.length === tags.length && found.year === undefined) return undefined;
  const gone = tags.filter((tag) => !kept.includes(tag));
  const mark = note(cleaning, gone, inner);
  // `(US 2019)`: the code stays in its brackets.
  return kept.length === 0 ? mark : `(${kept.map((tag) => textOf(tag, inner)).join(' ')})`;
}

/**
 * Rules 2 and 3: what stands in the place of a text that is nothing but `tags`; undefined when it
 * stays. `mayStay`: a code that tells two series apart does. `mayBeTitle`: so does any code.
 */
function cutTags(
  cleaning: Cleaning,
  tags: readonly FoundTag[],
  text: string,
  mayStay: boolean,
  mayBeTitle: boolean,
): string | undefined {
  const kept = mayStay ? tellingApart(tags, cleaning.rules) : [];
  const gone = tags.filter((tag) => !kept.includes(tag));
  const languages = languagesOf(gone);
  if (gone.length === 0 || (mayBeTitle && languages.length > 0)) return undefined;
  // `EN - US`: two fields, and the second may be the title.
  const run = text.slice((tags[0] as FoundTag).start, (tags[tags.length - 1] as FoundTag).end);
  if (languages.length > 1 && DIVIDED.test(run)) return undefined;
  if (languages.length > 0) cleaning.bareCode = true;
  const mark = note(cleaning, gone, text);
  if (kept.length === 0) return mark;
  return `${mark} ${kept.map((tag) => textOf(tag, text)).join(' ')} ${mark}`;
}

/** The tags of a text that stands in no brackets; null when it holds anything else. */
function readField(text: string, words: readonly NameWord[], rules: TagRules): FoundTag[] | null {
  return PUNCTUATION.test(text) ? null : readTags(words, REACH.separated, rules);
}

/** True when a text holds more than tags. */
function isTitle(text: string, words: readonly NameWord[], rules: TagRules): boolean {
  return words.length > 0 && readField(text, words, rules) === null;
}

/** `Title VOSTFR HD`: the longest run of tags at the end whose first may stand there by itself. */
function cutEnd(cleaning: Cleaning, part: string, words: readonly NameWord[]): string | undefined {
  const { rules } = cleaning;
  let from = words.length;
  while (isOpenWord(words[from - 1], rules)) from -= 1;
  for (let at = Math.max(from, 1); at < words.length; at += 1) {
    const { start } = words[at] as NameWord;
    const before = words[at - 1] as NameWord;
    if (!/^[^+&]*\s$/.test(part.slice(before.end, start))) continue;
    if (rules.leadingWords.has(before.word)) continue;
    const tags = readField(part.slice(start), words.slice(at), rules);
    if (tags === null) continue;
    const { phrase } = tags[0] as FoundTag;
    if (phrase.reach < REACH.atTheEnd || (phrase.afterTwoWords && at < 2)) continue;
    const left = cutTags(cleaning, tags, part, true, false);
    if (left !== undefined) return part.slice(0, start) + left;
  }
  return undefined;
}

/** `4K Title`: the same at the start, for the words no title starts with. */
function cutStart(
  cleaning: Cleaning,
  part: string,
  words: readonly NameWord[],
  { afterTitle, afterLanguage }: Place,
): string | undefined {
  const { rules } = cleaning;
  let to = 0;
  while (isOpenWord(words[to], rules)) to += 1;
  for (let at = Math.min(to, words.length - 1); at > 0; at -= 1) {
    const { end } = words[at - 1] as NameWord;
    if (part.charAt(end) !== ' ') continue;
    const tags = readField(part.slice(0, end), words.slice(0, at), rules);
    if (tags === null || (tags[tags.length - 1] as FoundTag).phrase.reach < REACH.atBothEnds) {
      continue;
    }
    const left = cutTags(cleaning, tags, part, afterTitle, afterLanguage);
    if (left !== undefined) return left + part.slice(end);
  }
  return undefined;
}

/** True for a text that is the year and nothing else. */
function isYearAlone(text: string | undefined, year: string): boolean {
  const words = text === undefined ? [] : nameWordsOf(text);
  return words.length === 1 && (words[0] as NameWord).word === year;
}

/**
 * Whether the words from `at` on, a year or a date, may go without brackets: they end their part, title
 * is before them, and the word before them doesn't call for them (`Class of 2021`).
 */
function mayGo(
  { leadingWords, beforeYear }: TagRules,
  part: string,
  words: readonly NameWord[],
  at: number,
  { afterTitle }: Place,
): boolean {
  if (!AFTER_YEAR.test(part.slice((words[words.length - 1] as NameWord).end))) return false;
  const before = words[at - 1];
  if (before === undefined) return afterTitle;
  const { word, end } = before;
  return (
    !leadingWords.has(word) &&
    !beforeYear.has(word) &&
    BEFORE_YEAR.test(part.slice(end, (words[at] as NameWord).start))
  );
}

/**
 * Rule 4: the year without brackets at the end of a part, with title before it. One that another
 * follows is the title's (`Larkhollow 2071 - 2071`).
 */
function cutYear(
  { rules, bareYear }: Cleaning,
  part: string,
  words: readonly NameWord[],
  place: Place,
): string | undefined {
  const last = words[words.length - 1] as NameWord;
  // Four characters: nothing stands against the digits (`2021!`).
  if (bareYear === undefined || last.word !== bareYear || last.end - last.start !== 4) {
    return undefined;
  }
  if (!mayGo(rules, part, words, words.length - 1, place)) return undefined;
  const { after } = place;
  if (after[0] === YEAR_CUT || isYearAlone(after[1], bareYear)) return undefined;
  return part.slice(0, last.start) + YEAR_CUT + part.slice(last.end);
}

/** Rule 5 without brackets: a month and a year, `12/2025`. A whole date there may be the title's. */
function cutDate(
  { rules }: Cleaning,
  part: string,
  words: readonly NameWord[],
  place: Place,
): string | undefined {
  const date = words.slice(-2);
  const [month, year] = date;
  if (month === undefined || year === undefined || jointOf(part, date) !== '/') return undefined;
  if (!isMonth(month.word) || !isAddedYear(year.word, rules)) return undefined;
  const before = words[words.length - 3]?.word ?? '';
  if (rules.beforeDate.has(before) || !mayGo(rules, part, words, words.length - 2, place)) {
    return undefined;
  }
  return part.slice(0, month.start) + CUT + part.slice(year.end);
}

/** Rules 2 to 5 on one part: the part itself when all of it stays. */
function cleanPart(
  cleaning: Cleaning,
  part: string,
  words: readonly NameWord[],
  place: Place,
): string {
  const { rules } = cleaning;
  const { piped, isFirst, afterTitle, afterLanguage } = place;
  // Between pipes, commas divide codes: `| FR, EN |`.
  const all = readField(piped ? part.replace(/,/g, ' ') : part, words, rules);
  if (all !== null) {
    const whole = cutTags(cleaning, all, part, !piped && !isFirst, afterLanguage);
    if (whole !== undefined) return whole;
  }

  const cutField = (field: string, mayStay: boolean, mayBeTitle: boolean): string | undefined => {
    const tags = readField(field, nameWordsOf(field), rules);
    return tags === null ? undefined : cutTags(cleaning, tags, field, mayStay, mayBeTitle);
  };

  // A field of tags, or a run of them, starts or ends on a word of one: most parts do neither.
  if (isOpenWord(words[0], rules)) {
    const first = FIRST_FIELD.exec(part);
    if (first !== null) {
      const left = cutField(first[2] as string, !piped && afterTitle, afterLanguage);
      if (left !== undefined) return left + part.slice(first[0].length);
    }
  }
  if (isOpenWord(words[words.length - 1], rules)) {
    const last = LAST_FIELD.exec(part);
    if (last !== null) {
      const [, title, dash, field] = last as unknown as readonly [string, string, string, string];
      const left = cutField(
        field,
        true,
        afterLanguage && !isTitle(title, nameWordsOf(title), rules),
      );
      // A code that stays keeps its dash: `Title - UK HD`.
      if (left !== undefined) return title + (left.length === 1 ? '' : dash) + left;
    }
  }
  return (
    cutEnd(cleaning, part, words) ??
    cutStart(cleaning, part, words, place) ??
    cutYear(cleaning, part, words, place) ??
    cutDate(cleaning, part, words, place) ??
    part
  );
}

/** Each part from the left, until all of it stays: what is before the next one is known to be. */
function cleanParts(cleaning: Cleaning, name: string): string {
  // Odd places hold the pipe or the mark between two parts.
  const rest = name.split(BETWEEN_PARTS);
  let done = '';
  let afterTitle = false;
  while (rest.length > 0) {
    const part = rest.shift() as string;
    const words = nameWordsOf(part);
    if (words.length > 0) {
      const cleaned = cleanPart(cleaning, part, words, {
        piped: PIPE_AT_END.test(done) || PIPE_AT_END.test(rest[0] ?? ''),
        isFirst: done === '',
        afterTitle,
        afterLanguage: !afterTitle && done.includes(LANGUAGE_CUT),
        after: rest,
      });
      if (cleaned !== part) {
        rest.unshift(...cleaned.split(BETWEEN_PARTS));
        continue;
      }
      // `EN | FR | IT | …`: a code that stayed may be a tag, so the next one may be the title.
      afterTitle = afterTitle || isTitle(part, words, cleaning.rules);
    }
    done += part + (rest.shift() ?? '');
  }
  return done;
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
  // A tag that had another inside (`Full [FR] HD`) is found by its first word.
  const placeOf = (tag: string): number =>
    name.indexOf(name.includes(tag) ? tag : (tag.split(' ')[0] as string));
  const byKey = new Map<string, string>();
  for (const tag of tags.slice().sort((a, b) => placeOf(a) - placeOf(b))) {
    const key = foldWords(tag).join(' ');
    if (!byKey.has(key)) byKey.set(key, tag);
  }
  return Array.from(byKey.values());
}

/**
 * The clean title of a film's or a series' raw name (PRD US-29 AC1), with the year in brackets and
 * the tags taken off. The raw name comes back untouched when it has none, and when it is nothing
 * else (AC4). `providerYear` is the year the provider's own field gives for the item: a year without
 * brackets goes when it is that one (OD-19), or, when the field gives none, when it is alone after the
 * last dash or pipe (OD-34). Pure; `rules` defaults to the shipped ones.
 *
 *   cleanTitle('FR - Le Phare de Brumeval (2019) 4K')
 *   // { title: 'Le Phare de Brumeval', year: 2019, tags: ['4K'], langTags: ['fr'] }
 *   cleanTitle('Two Spoons North 2021 4K', 2021)
 *   // { title: 'Two Spoons North', year: 2021, tags: ['4K'], langTags: [] }
 *   cleanTitle('Two Spoons North - 2021')
 *   // { title: 'Two Spoons North', year: 2021, tags: [], langTags: [] }
 *   cleanTitle('A Village in HD')
 *   // { title: 'A Village in HD', tags: [], langTags: [] }
 *   cleanTitle('Quillsnout ✅✅ [18-12]')
 *   // { title: 'Quillsnout', tags: [], langTags: [] }
 *
 * Never on a title it gave: a second code or a second year, kept the first time, would go. Keep the
 * raw name for that. Not for live channels, whose quality words tell two copies of one apart:
 * `channelTitleOf` (channel-name.ts).
 */
export function cleanTitle(
  raw: string,
  providerYear?: number,
  rules: TitleRules = TITLE_RULES,
): CleanTitle {
  const only = (title: string): CleanTitle => ({ title, tags: [], langTags: [] });
  if (raw.length > MAX_LENGTH) return only(raw);
  const bare = withoutMarks(raw);
  const name = bare.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const tagRules = tagRulesOf(rules);
  const closedYear = lastYear(name, tagRules);
  const bareYear =
    closedYear === undefined ? (providerYear ?? fieldYear(name, tagRules)) : undefined;
  const cleaning: Cleaning = {
    rules: tagRules,
    year: closedYear,
    bareYear: bareYear?.toString(),
    langTags: new Set(),
    tags: [],
    bareCode: false,
  };

  const cutPairs = (text: string): string =>
    replaceClosed(text, (inner, open) => cutClosed(cleaning, inner, open));
  let text = cleanParts(cleaning, cutPairs(name));
  // Brackets around what went may go now: `[FR (VOSTFR)]`.
  for (let next = cutPairs(text); next !== text; next = cutPairs(text)) {
    text = cleanParts(cleaning, next);
  }
  if (text === name) return only(bare);

  // A mark may have stood beside what went: `Larkhollow 4K ✅ Multi`.
  const title = withoutMarks(closeCuts(text));
  const left = nameWordsOf(title);
  // `EN | IT`: only codes are left, and which one was the title nobody can tell. `4K (US)`: none was.
  const inDoubt = cleaning.bareCode || title.startsWith('(');
  if (left.length === 0 || (inDoubt && readTags(left, REACH.separated, tagRules) !== null)) {
    return only(raw);
  }
  const { langTags, tags } = cleaning;
  const year = closedYear ?? (text.includes(YEAR_CUT) ? bareYear : undefined);
  return {
    title,
    ...(year === undefined ? {} : { year }),
    tags: inNameOrder(tags, name),
    langTags: LANG_TAGS.filter((tag) => langTags.has(tag)),
  };
}
