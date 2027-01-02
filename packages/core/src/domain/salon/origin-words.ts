// The words of a list's name that say where its titles were made, or that one only hears or reads its
// language there (US-74; ADR-0024 §1.1): DATA, for list-origin.ts. Names of peoples, countries' cinemas
// and languages in French, English and Arabic; never a real list's name (ADR-0001).
//
// The names of the countries and the codes are the language rules' (`categories.places`). Left out on
// purpose, because their films are in several languages: Belgium, Switzerland, Canada, Africa, Europe.
import { foldWords } from '../text/normalise.ts';
import type { ArabPlace, OriginGroup } from './origins.ts';

/**
 * Adjectives as a dictionary has them: `formsOf` makes the other forms. `asIs`: words that have none, or
 * not the usual ones.
 */
interface People {
  readonly fr?: string;
  readonly en?: string;
  readonly ar?: string;
  readonly asIs?: string;
  readonly phrases?: readonly string[];
}

const wordsIn = (text: string): readonly string[] => text.split(' ').filter((word) => word !== '');

/** Masculine, feminine, and both plurals: the folded words lose the accents. */
const frenchForms = (word: string): readonly string[] => {
  const feminine = /[eéo]n$/.test(word) ? `${word}ne` : `${word}e`;
  if (word.endsWith('e')) return [word, `${word}s`];
  return word.endsWith('s')
    ? [word, feminine, `${feminine}s`]
    : [word, `${word}s`, feminine, `${feminine}s`];
};
/** The feminine ending and the article are the reader's (`NameWord.forms`). */
const arabicForms = (word: string): readonly string[] =>
  word.endsWith('ي') ? [word, `${word}ين`, `${word}ون`, `${word}ات`] : [word];

/** And each Arabic word with "and" joined to it: `تركية وكورية`. */
export const withAnd = (phrase: string): readonly string[] =>
  /^[\u0600-\u06FF]/.test(phrase) ? [phrase, `و${phrase}`, `وال${phrase}`] : [phrase];

const PEOPLES: Readonly<Partial<Record<OriginGroup | ArabPlace, People>>> = {
  en: {
    fr: 'américain britannique irlandais écossais gallois australien zélandais saxon',
    en: 'American British Irish Scottish Welsh Australian',
    ar: 'أمريكي أميركي بريطاني أيرلندي إيرلندي اسكتلندي ويلزي أسترالي نيوزيلندي',
    asIs: 'Hollywood Hollywoodien هوليوود هوليود أمريكان',
    phrases: ['New Zealand'],
  },
  turkish: {
    en: 'Turkish Turk',
    ar: 'تركي',
    asIs: 'Turc Turcs Turque Turques Türk Türkçe أتراك',
  },
  asian: {
    fr:
      'asiatique coréen japonais chinois cantonais taïwanais thaï thaïlandais vietnamien philippin ' +
      'indonésien malaisien singapourien cambodgien laotien birman mongol tibétain',
    en:
      'Asian Korean Japanese Chinese Cantonese Taiwanese Thai Vietnamese Filipino Indonesian ' +
      'Malaysian Singaporean Cambodian Khmer Laotian Burmese Mongolian Tibetan',
    ar:
      'آسيوي أسيوي كوري ياباني صيني تايواني تايلندي تايلاندي فيتنامي فلبيني إندونيسي ماليزي ' +
      'سنغافوري كمبودي لاوسي بورمي منغولي تبتي',
    asIs: 'Asia Asie آسيا Anime Animes أنمي KDrama KDramas CDrama CDramas JDrama JDramas',
    phrases: ['K-Drama', 'K-Dramas', 'C-Drama', 'C-Dramas', 'J-Drama', 'J-Dramas'],
  },
  indian: {
    fr: 'indien pakistanais bangladais lankais népalais tamoul',
    en: 'Indian Hindi Pakistani Bangladeshi Bengali Lankan Nepali Nepalese Punjabi Tamil Telugu Malayalam',
    ar: 'هندي باكستاني بنغالي بنغلاديشي سريلانكي نيبالي بنجابي تاميلي',
    asIs: 'Urdu Ourdou أوردو هنود Bollywood Tollywood Kollywood بوليوود بوليود',
  },
  spanish: {
    fr:
      'espagnol hispanique latin mexicain argentin colombien chilien péruvien vénézuélien équatorien ' +
      'bolivien uruguayen paraguayen cubain dominicain portoricain catalan basque galicien',
    en:
      'Spanish Hispanic Latin Latino Latina Mexican Argentinian Argentine Colombian Chilean Peruvian ' +
      'Venezuelan Ecuadorian Bolivian Uruguayan Paraguayan Cuban Dominican Catalan Basque Galician',
    ar: 'إسباني لاتيني مكسيكي أرجنتيني كولومبي تشيلي فنزويلي كوبي',
    asIs: 'Español Española Españoles Españolas',
    phrases: [
      ...['Latin American', 'South American', 'South America', 'Amérique du Sud', 'أمريكي لاتيني'],
      ...['Latino', 'Hispano', 'Sud'].flatMap((first) =>
        frenchForms('américain').map((last) => `${first}-${last}`),
      ),
    ],
  },
  other: {
    fr:
      'allemand autrichien italien portugais brésilien russe ukrainien polonais tchèque slovaque ' +
      'hongrois roumain bulgare albanais kosovar serbe croate bosniaque slovène macédonien ' +
      'yougoslave balkanique suédois norvégien danois finlandais islandais scandinave nordique letton ' +
      'néerlandais hollandais flamand lituanien estonien arménien géorgien azéri kazakh ouzbek ' +
      'kurde iranien persan israélien afghan somalien kabyle berbère',
    en:
      'German Austrian Italian Portuguese Brazilian Russian Ukrainian Polish Czech Slovak Hungarian ' +
      'Romanian Bulgarian Greek Albanian Kosovar Serbian Croatian Bosnian Slovenian Macedonian ' +
      'Yugoslav Swedish Norwegian Danish Finnish Icelandic Scandinavian Nordic Dutch Flemish ' +
      'Lithuanian Latvian Estonian Armenian Georgian Azeri Kazakh Uzbek Kurdish Iranian Persian ' +
      'Farsi Israeli Hebrew Afghan Somali Berber Kabyle Amazigh',
    ar:
      'ألماني نمساوي إيطالي برتغالي برازيلي روسي أوكراني بولندي تشيكي سلوفاكي مجري روماني ' +
      'بلغاري يوناني ألباني صربي كرواتي بوسني سلوفيني مقدوني سويدي نرويجي دنماركي فنلندي ' +
      'أيسلندي هولندي فلمنكي أرمني جورجي أذري كردي إيراني فارسي إسرائيلي عبري أفغاني ' +
      'صومالي أمازيغي قبائلي',
    asIs: 'Grec Grecs Grecque Grecques ألمان أكراد',
  },
  egypt: { fr: 'égyptien', en: 'Egyptian', ar: 'مصري' },
  tunisia: { fr: 'tunisien', en: 'Tunisian', ar: 'تونسي', asIs: 'توانسة' },
  gulf: {
    fr: 'saoudien émirati émirien qatari qatarien koweïtien bahreïni bahreïnien omanais',
    en: 'Khaliji Khaleeji Saudi Emirati Qatari Kuwaiti Bahraini Omani',
    ar: 'خليجي سعودي إماراتي قطري كويتي بحريني عماني',
    asIs: 'Gulf Golfe Khalij Khaleej خليج',
  },
  levant: {
    fr: 'syrien libanais levantin',
    en: 'Syrian Lebanese Levantine',
    ar: 'سوري لبناني شامي',
    asIs: 'Levant',
  },
  elsewhere: {
    fr: 'marocain algérien libyen mauritanien soudanais irakien iraquien jordanien palestinien yéménite',
    en: 'Moroccan Algerian Libyan Mauritanian Sudanese Iraqi Jordanian Palestinian Yemeni',
    ar: 'مغربي جزائري ليبي موريتاني سوداني عراقي أردني فلسطيني يمني',
  },
  // Morocco, Algeria, Tunisia: which one isn't said.
  ar: { fr: 'maghrébin', en: 'Maghrebi', ar: 'مغاربي' },
};

/** The languages that a list may be read or heard in, whoever made its titles. */
const LANGUAGES: Readonly<Partial<Record<OriginGroup, People>>> = {
  ar: { fr: 'arabe', en: 'Arabic Arab', ar: 'عربي', asIs: 'عرب' },
  fr: { fr: 'français francophone', en: 'French', ar: 'فرنسي' },
  en: { fr: 'anglais anglophone', en: 'English', ar: 'إنجليزي إنكليزي' },
};

/** Beside the language rules' own markers. `other`: none, though one is in it, or a word above. */
export const LIST_MARKERS = {
  sub: [
    ...['Subtitle', 'Subtitles', 'Subtitled', 'Subtitling', 'Subbed', 'Sub', 'Subs', 'Multisubs'],
    ...['Sous-titre', 'Sous-titres', 'Sous-titrée', 'Sous-titrées', 'Sous-titrage', 'STFR'],
    ...['Soustitre', 'Soustitres', 'Soustitrée', 'Soustitrées', 'Soustitrage'],
    ...['VOSTAR', 'VOSTA', 'VOSTEN', 'مترجم', 'مترجمين', 'ترجمة', 'ترجمات'],
  ],
  'dub-ar': [
    ...['Dub', 'Dubs', 'Dubbed', 'Dubbing'],
    ...['Doublé', 'Doublés', 'Doublée', 'Doublées', 'Doublage', 'Doublages'],
    ...['مدبلج', 'مدبلجين', 'دبلجة', 'دوبلاج', 'دوبلة'],
  ],
  other: [
    ...['Not subtitled', 'No subtitles', 'Without subtitles', 'Non sous-titré', 'Non sous-titrés'],
    ...['Non sous-titrée', 'Non sous-titrées', 'Sans sous-titres', 'غير مترجم', 'بدون ترجمة'],
    ...['Not dubbed', 'Non doublé', 'Non doublés', 'Non doublée', 'Non doublées', 'غير مدبلج'],
    ...['بدون دبلجة'],
    // Cartoons, of anywhere: without its accent this is `Anime`.
    ...['Dessin animé', 'Dessins animés', 'Film animé', 'Films animés'],
  ],
} as const;

type WordsOf = Readonly<Partial<Record<OriginGroup, readonly string[]>>>;

/**
 * "Dubbed" in the other languages. Each is written for those who hear that language, so it says where the
 * titles weren't made, as `FR | Doublé` does: `TR | Dublaj` isn't Turkish. Only words that mean nothing
 * else. Three are in two languages: `Dublaj` is Romanian too (`RO | Dublaj` stays "other"); `Dubbing`,
 * which Polish has, is above with the English ones (`AR | Italian Dubbing` is Italian); and the Persian
 * `دوبله` is the Arabic `دوبلة` once its last letter is plain, so it is Persian with the word after it
 * alone.
 */
const DUBBED_INTO: WordsOf = {
  turkish: ['Dublaj', 'Dublajlı', 'Dublajli'],
  spanish: ['Doblado', 'Doblada', 'Doblados', 'Dobladas', 'Doblaje'],
  other: [
    ...['Synchronisiert', 'Synchronisierte', 'Synchronfassung', 'Nagesynchroniseerd'],
    ...['Doppiato', 'Doppiata', 'Doppiati', 'Doppiate', 'Doppiaggio'],
    ...['Dublado', 'Dublada', 'Dublados', 'Dubladas', 'Dublagem', 'Dobragem'],
    ...['Dublat', 'Dublată', 'Dublate', 'Dubluar', 'Dubluara', 'Dubbingowane', 'Dubbingowany'],
    ...['Dabing', 'Dabované', 'Dabovaný', 'Szinkronos', 'Szinkronizált'],
    ...['Sinhronizovano', 'Sinhronizovani', 'Sinkronizirano', 'Sinkronizirani', 'Sinhronizirano'],
    ...['Dubbad', 'Dubbade', 'Dubbat', 'Dubbet', 'Дубляж', 'Дублированный', 'Дублированные'],
    ...['Μεταγλωττισμένα', 'Μεταγλωττισμενα', 'Μεταγλωττισμένες', 'Μεταγλωττισμενες'],
    ...['دوبله فارسی', 'دوبله شده', 'מדובב', 'מדובבים'],
  ],
};

/**
 * "Subtitled" in the other languages, which is what one reads there, as `FR | VOSTFR` is. The Turkish
 * words with a plain `i` too, as capitals without their dots give it (`ALTYAZI`).
 */
const SUBTITLED_IN: WordsOf = {
  turkish: [
    ...['Altyazı', 'Altyazi', 'Altyazılı', 'Altyazili'],
    ...['Alt yazı', 'Alt yazi', 'Alt yazılı', 'Alt yazili'],
  ],
  spanish: [
    ...['Subtitulado', 'Subtitulada', 'Subtitulados', 'Subtituladas', 'Subtítulo', 'Subtítulos'],
    'VOSE',
  ],
  other: [
    ...['Untertitel', 'Untertiteln', 'Untertitelt', 'Untertitelte', 'OmU'],
    ...['Ondertiteld', 'Ondertitelde', 'Ondertiteling', 'Ondertitels'],
    ...['Sottotitolato', 'Sottotitolata', 'Sottotitolati', 'Sottotitolate', 'Sottotitoli'],
    ...['Legendado', 'Legendada', 'Legendados', 'Legendadas', 'Legendas'],
    ...['Subtitrat', 'Subtitrată', 'Subtitrate', 'Subtitrare', 'Subtitrari', 'Me titra'],
    ...['Napisy', 'Z napisami', 'Titulky', 'S titulkami', 'Titulkami', 'Feliratos', 'Felirattal'],
    ...['Titlovano', 'Titlovani', 'Titlovi', 'Titlovima', 'Sa prevodom', 'S prijevodom'],
    ...['Textad', 'Textade', 'Undertexter', 'Undertekst', 'Undertekster', 'Tekstitetty'],
    ...['Субтитры', 'Субтитрами', 'Субтитри', 'Υπότιτλοι', 'Υποτιτλοι', 'Υπότιτλους'],
    ...['Υποτιτλους', 'Υποτιτλισμένα', 'Υποτιτλισμενα', 'Υποτιτλισμένες', 'Υποτιτλισμενες'],
    // "Persian subtitles": not a list of Persian films.
    ...['زیرنویس', 'زیرنویس فارسی', 'כתוביות'],
  ],
};

/**
 * By the tag that each word says beside its language. `other` is many languages, so a word of one of them
 * says nothing of the rest: list-origin.ts takes the list's own country away, and no more.
 */
export const INTO_ANOTHER_LANGUAGE = { sub: SUBTITLED_IN, 'dub-ar': DUBBED_INTO } as const;

const formsOf = ({ fr = '', en = '', ar = '', asIs = '', phrases = [] }: People) =>
  [
    ...wordsIn(fr).flatMap(frenchForms),
    ...wordsIn(en).flatMap((word) => [word, `${word}s`]),
    ...wordsIn(ar).flatMap(arabicForms),
    ...wordsIn(asIs),
    ...phrases,
  ].flatMap(withAnd);

/** One of them, folded, and what it says. */
export interface OriginPhrase<T> {
  readonly words: readonly string[];
  readonly says: T;
}
const phrasesIn = <T extends string>(
  table: Readonly<Partial<Record<T, People>>>,
): readonly OriginPhrase<T>[] =>
  (Object.entries(table) as [T, People][]).flatMap(([says, people]) =>
    formsOf(people).map((text) => ({ words: foldWords(text), says })),
  );

export const peoplePhrases = (): readonly OriginPhrase<OriginGroup | ArabPlace>[] =>
  phrasesIn(PEOPLES);
export const languagePhrases = (): readonly OriginPhrase<OriginGroup>[] => phrasesIn(LANGUAGES);
