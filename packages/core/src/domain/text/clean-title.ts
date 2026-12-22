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
// 4. the year the provider's own field gives, after the title: `… 2021`, ` - 2018`, `| 2021 |` (OD-19).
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
  /** The year taken off: the one in brackets, else the provider's own where the name repeats it. */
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
   * The provider's own year, which goes without brackets too. None when a year in brackets goes: the
   * other one is the title's then (`Larkhollow Gala 2021 (2021)`).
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

/** A longer name is no title: it comes back as it is, so no name can keep the worker busy. */
const MAX_LENGTH = 300;

/** Stands where something was taken off: a private-use character, removed from raw names first. */
const CUT = '\uE000';
/** The same, where what went names the sound's language. */
const LANGUAGE_CUT = '\uE001';
/** The same, for a year that stood in no brackets. */
const YEAR_CUT = '\uE002';
/** The marks, for a character class. */
const CUTS = '\\uE000-\\uE002';
/** `|` and what providers draw one with (│ ┃ ❘ ¦ ｜), for a character class. */
const PIPES = '|\\u2502\\u2503\\u2758\\u00A6\\uFF5C';
/** The hyphen and the dashes, to end a character class: a hyphen elsewhere is a range. */
const DASHES = '\\u2010-\\u2015\\u2212-';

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
/** What may stand before a year in no brackets, back to the word before it, and what after it. */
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
  if (BLANK.test(inner)) return CUT;
  const { rules } = cleaning;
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
 * Rule 4: the provider's own year at the end of a part, with title before it. One that another
 * follows is the title's (`Larkhollow 2071 - 2071`), and so is one its word calls for (`Class of 2021`).
 */
function cutYear(
  { rules, bareYear }: Cleaning,
  part: string,
  words: readonly NameWord[],
  { afterTitle, after }: Place,
): string | undefined {
  const last = words[words.length - 1] as NameWord;
  // Four characters: nothing stands against the digits (`2021!`).
  if (bareYear === undefined || last.word !== bareYear || last.end - last.start !== 4) {
    return undefined;
  }
  const before = words[words.length - 2];
  if (before === undefined) {
    if (!afterTitle) return undefined;
  } else if (
    rules.leadingWords.has(before.word) ||
    rules.beforeYear.has(before.word) ||
    !BEFORE_YEAR.test(part.slice(before.end, last.start))
  ) {
    return undefined;
  }
  if (!AFTER_YEAR.test(part.slice(last.end))) return undefined;
  if (after[0] === YEAR_CUT || isYearAlone(after[1], bareYear)) return undefined;
  return part.slice(0, last.start) + YEAR_CUT + part.slice(last.end);
}

/** Rules 2 to 4 on one part: the part itself when all of it stays. */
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
 * else (AC4). `providerYear` is the year the provider's own field gives for the item: only then does
 * a year without brackets go, and only that one (OD-19). Pure; `rules` defaults to the shipped ones.
 *
 *   cleanTitle('FR - Le Phare de Brumeval (2019) 4K')
 *   // { title: 'Le Phare de Brumeval', year: 2019, tags: ['4K'], langTags: ['fr'] }
 *   cleanTitle('Two Spoons North 2021 4K', 2021)
 *   // { title: 'Two Spoons North', year: 2021, tags: ['4K'], langTags: [] }
 *   cleanTitle('A Village in HD')
 *   // { title: 'A Village in HD', tags: [], langTags: [] }
 *
 * Never on a title it gave: a second code or a second year, kept the first time, would go. Keep the
 * raw name for that. Not for live channels: their quality words tell two copies of one apart.
 */
export function cleanTitle(
  raw: string,
  providerYear?: number,
  rules: TitleRules = TITLE_RULES,
): CleanTitle {
  const untouched: CleanTitle = { title: raw, tags: [], langTags: [] };
  if (raw.length > MAX_LENGTH) return untouched;
  const name = raw.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const tagRules = tagRulesOf(rules);
  const closedYear = lastYear(name, tagRules);
  const cleaning: Cleaning = {
    rules: tagRules,
    year: closedYear,
    bareYear: closedYear === undefined ? providerYear?.toString() : undefined,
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
  if (text === name) return untouched;

  const title = closeCuts(text);
  const left = nameWordsOf(title);
  // `EN | IT`: only codes are left, and which one was the title nobody can tell. `4K (US)`: none was.
  const inDoubt = cleaning.bareCode || title.startsWith('(');
  if (left.length === 0 || (inDoubt && readTags(left, REACH.separated, tagRules) !== null)) {
    return untouched;
  }
  const { langTags, tags } = cleaning;
  const year = closedYear ?? (text.includes(YEAR_CUT) ? providerYear : undefined);
  return {
    title,
    ...(year === undefined ? {} : { year }),
    tags: inNameOrder(tags, name),
    langTags: LANG_TAGS.filter((tag) => langTags.has(tag)),
  };
}
