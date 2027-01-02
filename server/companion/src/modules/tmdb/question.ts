// What TMDB is asked about a title (CMP-06, CMP-08; US-73 AC1, AC2; docs/briefs/CMP-06.md §3, CMP-08.md
// §3.1): pure. The words of the title, its year or its TMDB number, and the language to answer in:
// nothing else of it leaves the house, not its category, its account or its provider.
import {
  foldWords,
  titleFactsOf,
  type CardItem,
  type ItemSummary,
  type LangTag,
  type SmartKind,
} from '@salon/core/domain';
import { yearByte } from '../search-index/facts.ts';
import type { Listed } from '../search-index/fill-file.ts';
import { bareOf, isArabic, saysEnough, type BareTitle } from './title-words.ts';

/**
 * The languages that a title is looked for in: those of the household. TMDB's search looks at every
 * title that a film has, in any language, but gives back only two of them: the original one, and the
 * one in the language it is asked in. The match compares these two, so a French or an Arabic title of
 * an American film is recognised only when the question says so.
 */
type TmdbLanguage = 'ar-SA' | 'fr-FR' | 'en-US';

export interface TmdbQuestion {
  readonly kind: SmartKind;
  /** The words of the title, as two copies of a film are compared (`titleFactsOf`, US-71). */
  readonly words: string;
  /**
   * There when the title holds words that such a comparison passes over: `It: Larkhollow` may be
   * Larkhollow in Italian, or a film of that name. Both are the title asked about.
   */
  readonly alsoWords?: string;
  readonly year?: number;
  readonly by:
    | { readonly number: number }
    /** `text`: the title without its year, codes and quality marks. `languages`: one after the other. */
    | { readonly text: string; readonly languages: readonly TmdbLanguage[] };
  /**
   * With a name alone, and with a series' name: what this copy's lists say, which a film of that name
   * has to agree with, and a series that began in another year (answer.ts). Never asked, and no part of
   * what the answer is kept by: that is the same for all.
   */
  readonly listed?: Listed;
}

/** Neither a year nor a number says which film of that name it is. */
export const isNameAlone = ({ by, year }: TmdbQuestion): boolean =>
  'text' in by && year === undefined;

/**
 * By a name and a year, where the match was stricter until `CMP-08`'s last step: a name in Arabic
 * letters, and a series. A "nothing" from before is asked once more (cache.ts).
 */
export const isWiderNow = ({ by, year, kind, words }: TmdbQuestion): boolean =>
  'text' in by && year !== undefined && (kind === 'series' || isArabic(words));

/**
 * The one quality mark that is a word of titles too: a list's `The Backup Plan` isn't `The Plan` of
 * the same year. So a title that has it is all its words, and a copy that is marked so finds nothing.
 */
const MARK_AND_WORD = 'backup';

/** Without the year that a list, or TMDB, writes in the title itself. A title that is a year stays. */
export function withoutYear(words: readonly string[], year: number | undefined): readonly string[] {
  const at = words.lastIndexOf(String(year));
  return at < 0 || words.length === 1 ? words : words.toSpliced(at, 1);
}

/** Longer is no title, and an address has a limit too. */
const MOST_LETTERS = 250;

/**
 * How the language of a title is known, in this order:
 *
 * 1. Arabic letters: Arabic, whatever its category says.
 * 2. Other letters: what its name says (`FR - …`, `VF`), else its category, when that is one of
 *    French and English. Arabic says nothing here: a title in Latin letters in an Arabic list is a
 *    foreign film's, or an Arabic name spelled out.
 * 3. Neither, or both: not known. English first, then French (look-up.ts says when).
 */
function languagesOf(title: string, tags: readonly LangTag[]): readonly TmdbLanguage[] {
  if (isArabic(title)) return ['ar-SA'];
  const isFrench = tags.includes('fr');
  if (isFrench !== tags.includes('en')) return [isFrench ? 'fr-FR' : 'en-US'];
  return ['en-US', 'fr-FR'];
}

/** The title as its list shows it, with only the words that `words` kept: `L’Été` stays `L’Été`. */
function textOf(title: string, words: string): string {
  const kept = new Set(words.split(' '));
  return title
    .split(/\s+/)
    .flatMap((part) => {
      const own = foldWords(part);
      const left = own.filter((word) => kept.has(word));
      if (left.length === 0) return [];
      return left.length === own.length ? part : left;
    })
    .join(' ');
}

/** Whether the lists say anything that a film can agree with. */
const isSaid = ({ said }: Listed): boolean => said.groups.length + said.notIn.length > 0;

/**
 * What can be asked about a title, in this order: by the provider's number, then by its name, with its
 * year when it has one. The second is for a number that TMDB doesn't confirm (answer.ts), and is the
 * same question as that of a copy without one. Without a year the name has to say enough, and the lists
 * something (`listed`; absent, such a title isn't looked for). None: no word of the title is left, or
 * nothing would say which film it is. `categoryTags`: of its categories.
 *
 * What is searched is the bare name (title-words.ts): TMDB has no title with a season's number.
 */
export function questionsOf(
  item: CardItem & Pick<ItemSummary, 'tmdbId'>,
  categoryTags: readonly LangTag[],
  listed?: Listed,
): readonly TmdbQuestion[] {
  const { kind, title, tmdbId } = item;
  if (kind !== 'movie' && kind !== 'series') return [];
  const facts = titleFactsOf(item, categoryTags);
  if (facts === null) return [];
  const { key, year } = facts;
  const whole = withoutYear(foldWords(title), year);
  const all = whole.join(' ');
  const words = whole.includes(MARK_AND_WORD) ? all : key;
  const asked = {
    kind,
    words,
    ...(all === words ? {} : { alsoWords: all }),
    ...(year === undefined ? {} : { year }),
  };
  const byNumber = tmdbId === undefined ? [] : [{ ...asked, by: { number: tmdbId } }];
  const bare = bareOf(words.split(' '), kind);
  const text = textOf(title, bare.words.join(' '));
  if (text.length > MOST_LETTERS) return byNumber;
  const by = { text, languages: languagesOf(text, facts.langFacts) };
  if (year !== undefined) {
    const ofSeries = kind === 'series' && listed !== undefined ? { listed } : {};
    return [...byNumber, { ...asked, by, ...ofSeries }];
  }
  if (listed === undefined || !isSaid(listed) || !saysEnough(bare.words)) return byNumber;
  const nameOf = (title: BareTitle): string =>
    [...title.words, ...(title.part > 1 ? [String(title.part)] : [])].join(' ');
  const [name, also] = [nameOf(bare), nameOf(bareOf(whole, kind))];
  const alone = { kind, words: name, ...(also === name ? {} : { alsoWords: also }) };
  return [...byNumber, { ...alone, by, listed }];
}

/**
 * Whether the number led to a film of the year beside the title's: no other is let through
 * (look-up.ts). `itsYear`: as `yearByte` has it.
 */
export const isOfYearBeside = ({ by, year }: TmdbQuestion, itsYear: number): boolean =>
  'number' in by && year !== undefined && itsYear !== yearByte(year);
