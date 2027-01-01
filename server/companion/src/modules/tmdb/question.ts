// What TMDB is asked about a title (CMP-06; US-73 AC1, AC2; docs/briefs/CMP-06.md §3): pure. The
// words of the title, its year or its TMDB number, and the language to answer in: nothing else of it
// leaves the house, not its category, its account or its provider.
import {
  foldWords,
  titleFactsOf,
  type CardItem,
  type ItemSummary,
  type LangTag,
  type SmartKind,
} from '@salon/core/domain';
import { yearByte } from '../search-index/facts.ts';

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
}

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

const ARABIC_LETTER = /[\u0620-\u064A\u066E-\u06D3]/;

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
  if (ARABIC_LETTER.test(title)) return ['ar-SA'];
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

/**
 * What can be asked about a title, in this order: by the provider's number, then by its name, which
 * needs a year, since nothing else would say which film of that title it is. The second is for a
 * number that TMDB doesn't confirm (answer.ts), and is the same question as that of a copy without
 * one. None: no word of the title is left, or it has neither a number nor a year. `categoryTags`: of
 * its categories.
 */
export function questionsOf(
  item: CardItem & Pick<ItemSummary, 'tmdbId'>,
  categoryTags: readonly LangTag[],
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
  const text = textOf(title, words);
  if (year === undefined || text.length > MOST_LETTERS) return byNumber;
  return [...byNumber, { ...asked, by: { text, languages: languagesOf(text, facts.langFacts) } }];
}

/**
 * Whether the number led to a film of the year beside the title's: no other is let through
 * (look-up.ts). `itsYear`: as `yearByte` has it.
 */
export const isOfYearBeside = ({ by, year }: TmdbQuestion, itsYear: number): boolean =>
  'number' in by && year !== undefined && itsYear !== yearByte(year);
