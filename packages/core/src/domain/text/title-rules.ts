// The clean-title rules, v6 (US-29b; PRD US-29 AC1, MOV-05). DATA: the words `cleanTitle` takes off a
// film's or a series' raw name, and where in the name it may take them. The PO tunes it in a data PR
// with names in clean-title.names.ts, bumping `dataVersion`: the lists a device has saved are then
// cleaned again, from their raw names (core/data/catalogue-repository.ts). Bump it too when the code
// beside this file gives another title. Languages, markers and quality words only, never a real title,
// provider or service (ADR-0001).
//
// The words themselves are mostly not here: the language codes, the markers and the language words
// are the classifier's (ADR-0019 §1), the quality and version words are matching's (ADR-0020 §2.2),
// so the lists, the chips, the matching across accounts and the titles know the same words. This
// file adds the few they lack, and says WHERE each may go. A word that says nothing here, like every
// language word, goes only in brackets: a new word in the other files can never eat a title.
//
// Left out on purpose, because no document names them (docs/briefs/US-29b.md §11): source words
// (WEB-DL, BluRay, CAM), codes of services and collections, country names. A year without brackets
// goes only where the provider's own year field says the same (OD-19), or alone in the last field when
// that field is empty (OD-34): clean-title.ts.
import type { LangTag } from '../catalogue.ts';
import type { LanguagePhrases, LanguageWords, MarkerTag } from '../language/types.ts';
import { LANGUAGE_WORDS } from '../language/words.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import type { MatchRules } from '../matching/types.ts';

export interface TitleRules {
  readonly dataVersion: number;
  /** Its codes, markers and language words are title tags (ADR-0019 §1). Not its country names. */
  readonly language: LanguageWords;
  /** Its quality and version words are title tags, and its years are a title's (ADR-0020 §2.2). */
  readonly match: MatchRules;

  /** Subtitle and dubbing markers the classifier doesn't know: they give the same tags. */
  readonly markers: LanguagePhrases<MarkerTag>;
  /** Quality words matching doesn't know. */
  readonly qualityWords: readonly string[];
  /** Dubbed into another language than Arabic, or without saying which. */
  readonly dubWords: readonly string[];
  /** The version and dubbing words that name the sound's language, for the chips. */
  readonly soundLanguages: LanguagePhrases<LangTag>;

  /** Never part of a title: taken at both ends, with no separator (`4K Title`, `Title 4K`). */
  readonly atBothEnds: readonly string[];
  /** Taken at the end with no separator (`Title HD`), or alone between separators. */
  readonly atTheEnd: readonly string[];
  /** Taken only when alone between separators (`Title - SUB`), as the language codes are. */
  readonly betweenSeparators: readonly string[];
  /** Also words of a title: outside brackets, taken in capitals only. Codes are too. */
  readonly inCapitals: readonly string[];
  /** Also a title's last word: taken there only after two words or more (`شاي مترجم` stays). */
  readonly afterTwoWords: readonly string[];
  /** Codes that tell two series of one name apart: after a title, `(US)` and ` - UK HD` keep them. */
  readonly tellApart: readonly string[];
  /** Words that want one after them: a tag right after one stays (`A Village in HD`). */
  readonly leadingWords: readonly string[];
  /** Words that want a year after them, besides those: `أغاني عام 2019` stays. */
  readonly beforeYear: readonly string[];
  /** Words that want a date after them, besides both: `Larkhollow Since 12/2025` stays. */
  readonly beforeDate: readonly string[];
  /** The first year of an added date (`12/2025`): an earlier one is the title's (`[06/1944]`). */
  readonly addedFrom: number;
  /**
   * The last one, so also of a year of two digits (`[18.12.25]`). A list can't have added a film in
   * a year to come, and a title may name one (`Quill 10/2077`, `Quill [11.22.63]`). Some years ahead,
   * because changing it cleans every cached list again.
   */
  readonly addedUntil: number;
}

export const TITLE_RULES: TitleRules = {
  dataVersion: 6,
  language: LANGUAGE_WORDS,
  match: MATCH_RULES,

  markers: {
    sub: [
      'English Subs',
      'Eng Subs',
      'مترجم عربي',
      'مترجم للعربية',
      'مترجم بالعربية',
      'Sous-titré',
      'Sous-titrée',
      'Altyazılı',
      'ALTYAZILI', // capitals fold to another letter than the dotless ı
      'Türkçe Altyazılı',
      'TÜRKÇE ALTYAZILI',
    ],
    'dub-ar': ['مدبلج للعربية', 'مدبلج بالعربية', 'مدبلج عربي'],
  },
  qualityWords: ['480p', '576p', 'HDR10', 'H.264', 'H.265', 'Full HD', 'Ultra HD'],
  dubWords: ['Dub', 'Dubbed', 'Doublé', 'Doublée', 'Dublaj', 'Türkçe Dublaj'],
  soundLanguages: { fr: ['VF', 'VFF', 'VFQ', 'TRUEFRENCH'], other: ['Türkçe Dublaj'] },

  atBothEnds: [
    '4K',
    'FHD',
    'UHD',
    'QHD',
    'HEVC',
    'H264',
    'H265',
    'H.264',
    'H.265',
    'x264',
    'x265',
    '480p',
    '576p',
    '720p',
    '1080p',
    '1080i',
    '2160p',
    '50fps',
    '60fps',
    'VOSTFR',
    'TRUEFRENCH',
  ],
  atTheEnd: [
    'SD',
    'HD',
    'HDR',
    'HDR10',
    '8K',
    'Full HD',
    'Ultra HD',
    'UltraHD',
    'MULTI',
    'VF',
    'VFF',
    'VFQ',
    'VOST',
    'English Sub',
    'English Subs',
    'Eng Sub',
    'Eng Subs',
    'EN Sub',
    'Arabic Sub',
    'AR Sub',
    'French Sub',
    'FR Sub',
    'Multi-Sub',
    'Multi-Subs',
    'MultiSub',
    'مترجم',
    'مترجم عربي',
    'Altyazılı',
    'ALTYAZILI',
    'Türkçe Altyazılı',
    'TÜRKÇE ALTYAZILI',
    'مدبلج',
    'مدبلج عربي',
    'MODBLJ',
    'Modablaj',
    '[AR-DUB]',
    'Arabic Dub',
    'Arabic Dubbed',
    'Türkçe Dublaj',
  ],
  betweenSeparators: [
    'VO',
    'Sub',
    'Subs',
    'Subbed',
    'Subtitled',
    'Subtitles',
    'Sous-titré',
    'Sous-titrée',
    'مترجم للعربية',
    'مترجم بالعربية',
    'مدبلج للعربية',
    'مدبلج بالعربية',
    'Dub',
    'Dubbed',
    'Doublé',
    'Doublée',
    'Dublaj',
  ],
  inCapitals: ['Sub', 'Subs', 'MULTI', 'VF', 'VFF', 'VFQ', 'VO', 'Dub'],
  afterTwoWords: ['مترجم', 'مترجم عربي', 'مدبلج عربي'],
  tellApart: ['US', 'USA', 'UK'],
  leadingWords: [
    'the',
    'an',
    'in',
    'of',
    'for',
    'with',
    'and',
    'or',
    'from',
    'le',
    'la',
    'les',
    'un',
    'une',
    'des',
    'du',
    'de',
    'en',
    'et',
    'ou',
    'avec',
    'pour',
    'sans',
    'في',
    'من',
    've',
    'ile',
  ],
  beforeYear: ['year', 'année', 'عام', 'العام', 'سنة', 'السنة'],
  beforeDate: [
    'since',
    'until',
    'before',
    'after',
    'issue',
    'vol',
    'depuis',
    'avant',
    'après',
    'numéro',
    'منذ',
    'قبل',
    'بعد',
    'حتى',
  ],
  addedFrom: 2015,
  addedUntil: 2035,
};
