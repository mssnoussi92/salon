// The words of a title, without what only a list writes beside them, and Arabic words whichever way
// they are spelled (CMP-08; US-73 AC1; docs/briefs/CMP-08.md §3.1): pure. For the match alone. What two
// copies of a film are compared by (`titleFactsOf`, US-71) and what a search finds (ADR-0019 §7) stay as
// they are: these know no more than one way of writing أ إ آ ا, ى ي and ة ه.
//
//   `مسلسل منارة الضباب الموسم الثاني`, `منارة ضباب`   // one name
//   `منارة الضباب الجزء الثاني`, `منارة الضباب 2`       // one film, and not `منارة الضباب`
import { foldWords, withoutArticle, type SmartKind } from '@salon/core/domain';

const ARABIC_LETTER = /[\u0620-\u064A\u066E-\u06D3]/;
export const isArabic = (text: string): boolean => ARABIC_LETTER.test(text);

/** In front of a name, as `foldWords` leaves them: film, play; series, programme. */
const KIND_WORDS: Readonly<Record<SmartKind, readonly string[]>> = {
  movie: ['فيلم', 'فلم', 'مسرحيه'],
  series: ['مسلسل', 'برنامج', 'مسرحيه'],
};
/** At its end: the whole of it is there. */
const WHOLE = ['كامل', 'كامله', 'كاملا'];

/** Before a number, or after the name as `s02`, `م2`. */
const SEASON = ['الموسم', 'موسم', 'م', 'season', 'saison', 'temporada', 'staffel', 'sezon'];
const SHORT_SEASON = /^[sم]0?\d{1,2}$/;
/** Of a series it is a season. */
const PART = ['الجزء', 'جزء', 'ج'];
const SHORT_PART = /^ج(\d{1,2})$/;

/** First to tenth, without their article. */
const ORDINALS = [
  ...['اول', 'ثاني', 'ثالث', 'رابع', 'خامس', 'سادس', 'سابع', 'ثامن', 'تاسع', 'عاشر'],
];
const TEN_MORE = 'عشر';
const LAST = 'اخير';

interface Place {
  /** 0: the last one, whichever it is. */
  readonly number: number;
  /** How many words say it. */
  readonly length: number;
}

function numberAt(words: readonly string[], at: number): Place | undefined {
  const word = words[at] ?? '';
  if (/^\d{1,2}$/.test(word)) return { number: Number(word), length: 1 };
  const bare = withoutArticle(word) ?? word;
  if (bare === LAST) return { number: 0, length: 1 };
  const isOverTen = words[at + 1] === TEN_MORE;
  const place = bare === 'حادي' && isOverTen ? 0 : ORDINALS.indexOf(bare);
  if (place < 0) return undefined;
  return { number: place + 1 + (isOverTen ? 10 : 0), length: isOverTen ? 2 : 1 };
}

/** A season or a part that the words say from there on. */
function placeAt(words: readonly string[], at: number, kind: SmartKind): Place | undefined {
  const word = words[at] as string;
  const [, part] = SHORT_PART.exec(word) ?? [];
  if (part !== undefined) return { number: Number(part), length: 1 };
  if (kind === 'series' && SHORT_SEASON.test(word)) return { number: 0, length: 1 };
  if (!PART.includes(word) && !(kind === 'series' && SEASON.includes(word))) return undefined;
  const next = numberAt(words, at + 1);
  // The last part of a film is a film that only its own words tell.
  if (next === undefined || (kind === 'movie' && next.number === 0)) return undefined;
  return { number: next.number, length: next.length + 1 };
}

export interface BareTitle {
  /** One at least, when there was one. */
  readonly words: readonly string[];
  /** Of a film in several, from 2 on; else 1. */
  readonly part: number;
}

/** `words`: of `foldWords`. */
export function bareOf(words: readonly string[], kind: SmartKind): BareTitle {
  const isNamed = words.length > 1 && KIND_WORDS[kind].includes(words[0] as string);
  const all = isNamed ? words.slice(1) : words;
  const left: string[] = [];
  let part = 1;
  for (let at = 0; at < all.length;) {
    const place = left.length === 0 ? undefined : placeAt(all, at, kind);
    if (place === undefined) left.push(all[at] as string);
    else if (kind === 'movie') part = Math.max(1, place.number);
    at += place?.length ?? 1;
  }
  if (left.length > 1 && WHOLE.includes(left.at(-1) as string)) left.pop();
  // `باب الريح 2`: of a series a season, of a film the same as its second part.
  const last = left.at(-1) ?? '';
  if (left.length > 1 && part === 1 && /^\d{1,2}$/.test(last) && isArabic(left.join(' '))) {
    left.pop();
    if (kind === 'movie') part = Math.max(1, Number(last));
  }
  return { words: left, part };
}

/** The article, after an "and" or `عبد` too; never that of `الله`. */
const ARTICLE = /^(و?(?:عبد)?)ال(?!له$)(?=..)/;
const SPELLINGS: Readonly<Record<string, string>> = {
  ...{ ؤ: 'و', ئ: 'ي', ء: '', ڤ: 'ف', پ: 'ب', چ: 'ج', گ: 'ك' },
};
const plainOf = (word: string): string =>
  word.replace(ARTICLE, '$1').replace(/[ؤئءڤپچگ]/g, (letter) => SPELLINGS[letter] as string);

/**
 * Two names with the same one are one name, however a list or TMDB writes it. Arabic ones have neither
 * article nor spaces: `عبد الله` and `عبدالله`, `و الذئب` and `والذئب`.
 */
export function closeKeyOf(words: readonly string[], kind: SmartKind): string {
  const bare = bareOf(words, kind);
  const name = isArabic(bare.words.join(' '))
    ? bare.words.map(plainOf).join('')
    : bare.words.join(' ');
  return bare.part > 1 ? `${name} ${String(bare.part)}` : name;
}

/** A word as far as everybody writes it alike: up to a hamza, a first ا, or a last ه or ي. */
function sureStartOf(word: string): string {
  const article = /^و?ال(?=..)/.exec(word)?.[0].length ?? 0;
  if (word[article] === 'ا') return word.slice(0, article);
  return word.replace(/[ؤئء].*$|[هي]$/, '');
}

/** With the one hamza that `foldWords` leaves, in the place of those that it folds. */
const spelledOf = (text: string): readonly string[] =>
  foldWords(text.normalize('NFC').replace(/[أإآٱ]/g, 'ء'));
const isSteady = (word: string): boolean => word.length > 1 && sureStartOf(word) === word;

/** Whether everybody writes an Arabic name alike: one search of it has then said all there is. */
export const hasOneSpelling = (text: string): boolean => spelledOf(text).every(isSteady);

/**
 * For a second search of an Arabic name that hasn't: only the words that everybody writes alike, since
 * nothing says that TMDB's search knows `أسرار` from `اسرار`. Without any, the longest start of one: its
 * search finds the words that begin so (UNVERIFIED). Undefined: no start says enough.
 */
export function steadyOf(text: string): string | undefined {
  const words = spelledOf(text);
  const steady = words.filter(isSteady);
  if (steady.length > 0) return steady.join(' ');
  const [longest = ''] = words.map(sureStartOf).sort((a, b) => b.length - a.length);
  return longest.replace(ARTICLE, '$1').length >= 3 ? longest : undefined;
}

/** Too small to tell one film from another. */
const SMALL = new Set([
  ...['the', 'and', 'for', 'from', 'with', 'you', 'her', 'his', 'les', 'des', 'une', 'dans', 'sur'],
  ...['pour', 'avec', 'der', 'die', 'das', 'und', 'los', 'las', 'del', 'من', 'في', 'على', 'علي'],
  ...[
    'الي',
    'عن',
    'مع',
    'يا',
    'ما',
    'لا',
    'هو',
    'هي',
    'انا',
    'انت',
    'هذا',
    'هذه',
    'او',
    'ابو',
    'بن',
  ],
]);

/**
 * Whether a name alone can say which film it is: two words that tell something. Not one word, nor
 * numbers; what several films share, only TMDB can say.
 */
export function saysEnough(words: readonly string[]): boolean {
  const telling = words.filter((word) => {
    if (SMALL.has(word) || /^\d+$/.test(word)) return false;
    return isArabic(word) ? (withoutArticle(word) ?? word).length >= 2 : word.length >= 3;
  });
  return new Set(telling).size >= 2;
}
