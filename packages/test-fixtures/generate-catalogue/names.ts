// Invented names in Latin and Arabic script (QA-04, ADR-0001: content-free).
// - Item names come from a seeded vocabulary of made-up words built from syllables, never from
//   real titles, channels or providers.
// - Category names follow the naming patterns of OD-01 / ADR-0019 (prefixes, bilingual names,
//   live country names, subtitle and dubbing markers) around the placeholder word "Example".
// - The Arabic words also carry the forms the search normaliser maps (ADR-0019 §7): hamza and
//   alef variants, ta marbuta, alef maqsura, diacritics, tatweel, Persian ی/ک, Arabic-Indic digits.

import { STREAM, rngFor, type Rng } from './prng.ts';

export type CatalogueKind = 'live' | 'vod' | 'series';

/** Which OD-01 naming pattern a category name uses (for coverage checks, not classifier output). */
export type NamePattern =
  | 'prefix-household'
  | 'prefix-other'
  | 'bilingual-language'
  | 'language-word'
  | 'country'
  | 'marker-sub'
  | 'marker-dub'
  | 'untagged';

/** The writing system an item name leans to. */
export type Script = 'latin' | 'arabic' | 'mixed';

export interface CategoryTemplate {
  pattern: NamePattern;
  script: Script;
  /** Prefix that channel names in this category use, if any ("FR", "AR", …). */
  channelPrefix?: string;
  name(n: number): string;
}

const t = (
  pattern: NamePattern,
  script: Script,
  name: (n: number) => string,
  channelPrefix?: string,
): CategoryTemplate =>
  channelPrefix === undefined
    ? { pattern, script, name }
    : { pattern, script, name, channelPrefix };

// Countries for live categories (04 §6.3 uses "Example Country تونس"). Place names only.
const COUNTRIES: readonly (readonly [string, string, string])[] = [
  ['France', 'فرنسا', 'FR'],
  ['Belgium', 'بلجيكا', 'BE'],
  ['Canada', 'كندا', 'CA'],
  ['Tunisia', 'تونس', 'TN'],
  ['Morocco', 'المغرب', 'MA'],
  ['Algeria', 'الجزائر', 'DZ'],
  ['Egypt', 'مصر', 'EG'],
  ['Lebanon', 'لبنان', 'LB'],
  ['Qatar', 'قطر', 'QA'],
  ['United Kingdom', 'المملكة المتحدة', 'UK'],
  ['USA', 'أمريكا', 'US'],
  ['Germany', 'ألمانيا', 'DE'],
  ['Italy', 'إيطاليا', 'IT'],
  ['Spain', 'إسبانيا', 'ES'],
  ['Portugal', 'البرتغال', 'PT'],
  ['Netherlands', 'هولندا', 'NL'],
  ['Sweden', 'السويد', 'SE'],
  ['Poland', 'بولندا', 'PL'],
  ['Turkey', 'تركيا', 'TR'],
  ['Albania', 'ألبانيا', 'AL'],
  ['Brazil', 'البرازيل', 'BR'],
  ['India', 'الهند', 'IN'],
  ['Greece', 'اليونان', 'GR'],
];
const ARABIC_SPEAKING: ReadonlySet<string> = new Set(['TN', 'MA', 'DZ', 'EG', 'LB', 'QA']);

const OTHER_PREFIXES: readonly (readonly [string, string, string])[] = [
  ['DE', 'Filme', 'Serien'],
  ['IT', 'Film', 'Serie'],
  ['ES', 'Películas', 'Series'],
  ['PT', 'Filmes', 'Séries'],
  ['NL', 'Films', 'Series'],
  ['PL', 'Filmy', 'Seriale'],
  ['SE', 'Filmer', 'Serier'],
  ['TR', 'Filmler', 'Diziler'],
  ['GR', 'Tainies', 'Seires'],
  ['AL', 'Filma', 'Seriale'],
];

// The first templates of each kind are used in this order, so even the small sample covers
// every OD-01 pattern; the rest of the categories are drawn at random from the whole list.
const LIVE_TEMPLATES: readonly CategoryTemplate[] = [
  t('prefix-household', 'latin', (n) => `FR | Example News ${n}`, 'FR'),
  t('country', 'mixed', (n) => `Example Tunisia تونس ${n}`, 'TN'),
  t('prefix-household', 'arabic', (n) => `AR | قنوات مثال ${n}`, 'AR'),
  t('bilingual-language', 'mixed', (n) => `Example Arabic Channels ${n} | قنوات عربية`, 'AR'),
  t('country', 'latin', (n) => `Example Germany ${n}`, 'DE'),
  t('untagged', 'latin', (n) => `Example Sports ${n}`),
  t('prefix-household', 'latin', (n) => `EN | Example Entertainment ${n}`, 'EN'),
  t('marker-dub', 'mixed', (n) => `Example Cartoons ${n} [مدبلج]`),
  t('bilingual-language', 'mixed', (n) => `Example French Channels ${n} | قنوات فرنسية`, 'FR'),
  t('untagged', 'mixed', (n) => `Example Kids ${n} | أطفال مثال`),
  t('untagged', 'latin', (n) => `Example Music ${n}`),
  t('untagged', 'latin', (n) => `Example Events ${n}`),
  ...OTHER_PREFIXES.map(([p]) =>
    t('prefix-other', 'latin', (n) => `${p} | Example Channels ${n}`, p),
  ),
  // "Tunisia تونس" style for the Arabic-speaking countries, "Germany" style for the others.
  ...COUNTRIES.map(([en, ar, code]) =>
    ARABIC_SPEAKING.has(code)
      ? t('country', 'mixed', (n) => `Example ${en} ${ar} ${n}`, code)
      : t('country', 'latin', (n) => `Example ${en} ${n}`, code),
  ),
];

const VOD_TEMPLATES: readonly CategoryTemplate[] = [
  t('prefix-household', 'latin', (n) => `FR | Example Films ${n}`),
  t('marker-sub', 'mixed', (n) => `Example Films ${n} [مترجم]`),
  t('bilingual-language', 'mixed', (n) => `Example French Movies ${n} | أفلام فرنسية`),
  t('marker-sub', 'latin', (n) => `Example Cinema ${n} Subtitled`),
  t('marker-dub', 'mixed', (n) => `Example Cartoons ${n} [مدبلج]`),
  t('marker-sub', 'latin', (n) => `Example Movies ${n} English Sub`),
  t('marker-dub', 'latin', (n) => `Example Films ${n} MODBLJ`),
  t('prefix-household', 'latin', (n) => `EN | Example Movies ${n}`),
  t('marker-dub', 'latin', (n) => `Example Animation ${n} [AR-DUB]`),
  t('marker-sub', 'latin', (n) => `Example Films ${n} Multi-Sub`),
  t('prefix-other', 'latin', (n) => `DE | Example Filme ${n}`),
  t('untagged', 'latin', (n) => `Example Kids ${n}`),
  t('prefix-household', 'arabic', (n) => `AR | أفلام مثال ${n}`),
  t('bilingual-language', 'mixed', (n) => `Example Arabic Movies ${n} | أفلام عربية`),
  t('bilingual-language', 'mixed', (n) => `Example English Movies ${n} | أفلام إنجليزية`),
  t('bilingual-language', 'mixed', (n) => `Example German Movies ${n} | أفلام ألمانية`),
  t('bilingual-language', 'mixed', (n) => `Example Turkish Movies ${n} | أفلام تركية`),
  t('marker-sub', 'mixed', (n) => `Example Korean Movies ${n} | أفلام كورية [مترجم]`),
  t('marker-sub', 'latin', (n) => `Example Cinema ${n} VOSTFR`),
  t('marker-sub', 'mixed', (n) => `Example Indian Movies ${n} [مُترجَم]`),
  t('language-word', 'latin', (n) => `Example Films Français ${n}`),
  t('language-word', 'arabic', (n) => `أفلام عربية مثال ${n}`),
  t('untagged', 'latin', (n) => `Example Anime ${n}`),
  t('untagged', 'latin', (n) => `Example Documentary ${n}`),
  t('untagged', 'mixed', (n) => `Example Family ${n} | عائلي مثال`),
  t('untagged', 'latin', (n) => `Example Classics ${n}`),
  t('untagged', 'latin', (n) => `Example 4K ${n}`),
  ...OTHER_PREFIXES.map(([p, films]) =>
    t('prefix-other', 'latin', (n) => `${p} | Example ${films} ${n}`),
  ),
];

const SERIES_TEMPLATES: readonly CategoryTemplate[] = [
  t('prefix-household', 'latin', (n) => `FR | Example Séries ${n}`),
  t('marker-sub', 'mixed', (n) => `Example Turkish Series ${n} | مسلسلات تركية [مترجم]`),
  t('marker-sub', 'latin', (n) => `Example Korean Drama ${n} English Sub`),
  t('prefix-household', 'latin', (n) => `EN | Example Series ${n}`),
  t('marker-dub', 'latin', (n) => `Example Anime ${n} [AR-DUB]`),
  t('marker-sub', 'latin', (n) => `Example Series ${n} Multi-Sub`),
  t('marker-dub', 'latin', (n) => `Example Series ${n} MODBLJ`),
  t('untagged', 'latin', (n) => `Example Kids Series ${n}`),
  t('prefix-household', 'arabic', (n) => `AR | مسلسلات مثال ${n}`),
  t('marker-sub', 'latin', (n) => `Example Drama ${n} Subtitled`),
  t('marker-dub', 'mixed', (n) => `Example Cartoons ${n} [مدبلج]`),
  t('bilingual-language', 'mixed', (n) => `Example French Series ${n} | مسلسلات فرنسية`),
  t('bilingual-language', 'mixed', (n) => `Example Arabic Series ${n} | مسلسلات عربية`),
  t('bilingual-language', 'mixed', (n) => `Example Spanish Series ${n} | مسلسلات إسبانية`),
  t('marker-sub', 'mixed', (n) => `Example Indian Series ${n} [مترجم]`),
  t('language-word', 'arabic', (n) => `مسلسلات عربية مثال ${n}`),
  t('untagged', 'latin', (n) => `Example Documentary Series ${n}`),
  t('untagged', 'mixed', (n) => `Example Ramadan ${n} | رمضان مثال`),
  ...OTHER_PREFIXES.map(([p, , series]) =>
    t('prefix-other', 'latin', (n) => `${p} | Example ${series} ${n}`),
  ),
];

export const CATEGORY_TEMPLATES: Readonly<Record<CatalogueKind, readonly CategoryTemplate[]>> = {
  live: LIVE_TEMPLATES,
  vod: VOD_TEMPLATES,
  series: SERIES_TEMPLATES,
};

/** How many templates of each kind are used in list order before random picks start. */
const ORDERED_TEMPLATES = 12;

/** Template of the `position`-th regular category (panel order) of `kind`. */
export function categoryTemplate(
  seed: number,
  kind: CatalogueKind,
  position: number,
): CategoryTemplate {
  const templates = CATEGORY_TEMPLATES[kind];
  const ordered = templates[position];
  if (position < ORDERED_TEMPLATES && ordered !== undefined) return ordered;
  const kindTag = kind === 'live' ? 1 : kind === 'vod' ? 2 : 3;
  return rngFor(seed, STREAM.categoryName, kindTag * 100_000 + position).pick(templates);
}

// ---------------------------------------------------------------------------------------------
// Vocabulary of invented words

const LATIN_ONSETS = [
  'b',
  'c',
  'd',
  'f',
  'g',
  'j',
  'k',
  'l',
  'm',
  'n',
  'p',
  'r',
  's',
  't',
  'v',
  'z',
  'br',
  'ch',
  'cl',
  'dr',
  'fl',
  'gr',
  'pl',
  'pr',
  'qu',
  'st',
  'tr',
  'v',
];
const LATIN_NUCLEI = ['a', 'e', 'i', 'o', 'u', 'a', 'e', 'o', 'ou', 'ai', 'au', 'y'];
// French accents (and œ, ç) appear now and then, so the accent-stripping normaliser has work.
const LATIN_ACCENTED_NUCLEI = ['é', 'è', 'ê', 'ô', 'à', 'œu'];
const LATIN_CODAS = ['', '', '', '', 'n', 'r', 'l', 's', 'm', 'x', 't', 'rn', 'nd'];

const AR_CONSONANTS: readonly string[] = [...'بتثجحخدذرزسشصضطظعغفقكلمنهوي'];
const AR_LONG_VOWELS: readonly string[] = [...'اوي'];
const AR_HAMZA_STARTS = ['أ', 'إ', 'آ'];
const AR_DIACRITICS: readonly string[] = [0x064e, 0x064f, 0x0650, 0x0651, 0x0652, 0x064b].map((c) =>
  String.fromCharCode(c),
);
const TATWEEL = String.fromCharCode(0x0640);

function latinWord(rng: Rng): string {
  const syllables = rng.chance(0.25) ? 1 : rng.int(2, 3);
  let word = '';
  for (let s = 0; s < syllables; s += 1) {
    if (s > 0 || rng.chance(0.85)) word += rng.pick(LATIN_ONSETS);
    word += rng.chance(0.08) ? rng.pick(LATIN_ACCENTED_NUCLEI) : rng.pick(LATIN_NUCLEI);
    if (s === syllables - 1 || rng.chance(0.15)) word += rng.pick(LATIN_CODAS);
  }
  if (rng.chance(0.1)) word = word.replace(/c([aou])/, 'ç$1');
  return word;
}

function arabicWord(rng: Rng): string {
  const letters: string[] = [];
  letters.push(rng.chance(0.15) ? rng.pick(AR_HAMZA_STARTS) : rng.pick(AR_CONSONANTS));
  const middle = rng.int(1, 3);
  for (let i = 0; i < middle; i += 1) {
    if (rng.chance(0.35)) letters.push(rng.pick(AR_LONG_VOWELS));
    letters.push(rng.pick(AR_CONSONANTS));
  }
  const ending = rng.next();
  if (ending < 0.2) letters.push('ة');
  else if (ending < 0.27) letters.push('ى');
  else if (ending < 0.32) letters.push('ه');
  if (rng.chance(0.06)) letters.splice(1, 0, rng.pick(AR_DIACRITICS));
  if (rng.chance(0.02) && letters.length > 3) letters.splice(2, 0, TATWEEL);
  let word = letters.join('');
  if (rng.chance(0.01)) word = word.replace('ي', 'ی').replace('ك', 'ک');
  return word;
}

function uniqueWords(rng: Rng, count: number, make: (rng: Rng) => string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  let attempts = 0;
  while (words.length < count && attempts < count * 20) {
    attempts += 1;
    const word = make(rng);
    if (word.length < 3 || seen.has(word)) continue;
    seen.add(word);
    words.push(word);
  }
  return words;
}

export interface Vocabulary {
  latin: readonly string[];
  arabic: readonly string[];
}

export function createVocabulary(seed: number): Vocabulary {
  const rng = rngFor(seed, STREAM.vocabulary, 0);
  return {
    latin: uniqueWords(rng, 700, latinWord),
    arabic: uniqueWords(rng, 450, arabicWord),
  };
}

// ---------------------------------------------------------------------------------------------
// Item names and text

const capitalise = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const toArabicIndic = (n: number): string =>
  String(n).replace(/\d/g, (d) => ARABIC_INDIC.charAt(Number(d)));

function latinPhrase(rng: Rng, v: Vocabulary, min: number, max: number): string {
  const words: string[] = [];
  const count = rng.int(min, max);
  for (let i = 0; i < count; i += 1) words.push(capitalise(rng.pickSkewed(v.latin)));
  return words.join(' ');
}

function arabicPhrase(rng: Rng, v: Vocabulary, min: number, max: number): string {
  const words: string[] = [];
  const count = rng.int(min, max);
  for (let i = 0; i < count; i += 1) {
    const word = rng.pickSkewed(v.arabic);
    words.push(rng.chance(0.35) && !/^[أإآ]/.test(word) ? `ال${word}` : word);
  }
  return words.join(' ');
}

/** A film or series title: Latin, Arabic, bilingual "Latin | عربي", or both scripts in one line. */
export function itemTitle(rng: Rng, v: Vocabulary, script: Script, year: number): string {
  const r = rng.next();
  const arabicShare = script === 'arabic' ? 0.55 : script === 'mixed' ? 0.3 : 0.15;
  let title: string;
  if (r < arabicShare) {
    title = arabicPhrase(rng, v, 1, 3);
    if (rng.chance(0.06)) title += ` ${toArabicIndic(rng.int(2, 4))}`;
  } else if (r < arabicShare + 0.25) {
    title = `${latinPhrase(rng, v, 1, 2)} | ${arabicPhrase(rng, v, 1, 2)}`;
  } else if (r < arabicShare + 0.35) {
    title = `${latinPhrase(rng, v, 1, 2)} ${arabicPhrase(rng, v, 1, 2)}`;
  } else {
    title = latinPhrase(rng, v, 1, 3);
    if (rng.chance(0.06)) title += ` ${rng.int(2, 4)}`;
  }
  const decoration = rng.next();
  if (decoration < 0.12) title += ` (${year})`;
  else if (decoration < 0.15) title += ' [مترجم]';
  else if (decoration < 0.16) title += ' [مدبلج]';
  else if (decoration < 0.18) title = `${rng.pick(['FR', 'EN', 'AR', 'MULTI'])} - ${title}`;
  else if (decoration < 0.19) title += ' 4K';
  return title;
}

/** A channel name such as "FR: Brivo Tena HD" or "قناة المورا". */
export function channelName(rng: Rng, v: Vocabulary, template: CategoryTemplate): string {
  const quality = rng.next();
  const suffix =
    quality < 0.25
      ? ' HD'
      : quality < 0.35
        ? ' FHD'
        : quality < 0.4
          ? ' SD'
          : quality < 0.43
            ? ' 4K'
            : '';
  const arabic =
    template.script === 'arabic'
      ? rng.chance(0.7)
      : template.script === 'mixed'
        ? rng.chance(0.4)
        : rng.chance(0.08);
  const core = arabic ? `قناة ${arabicPhrase(rng, v, 1, 2)}` : latinPhrase(rng, v, 1, 2);
  const prefix = template.channelPrefix;
  if (prefix === undefined || rng.chance(0.15)) return `${core}${suffix}`;
  return rng.chance(0.8) ? `${prefix}: ${core}${suffix}` : `|${prefix}| ${core}${suffix}`;
}

/** "Firstname Lastname, …" from invented words. */
export function people(rng: Rng, v: Vocabulary, min: number, max: number): string {
  const names: string[] = [];
  const count = rng.int(min, max);
  for (let i = 0; i < count; i += 1) {
    names.push(
      rng.chance(0.25)
        ? `${rng.pickSkewed(v.arabic)} ${rng.pickSkewed(v.arabic)}`
        : `${capitalise(rng.pick(v.latin))} ${capitalise(rng.pick(v.latin))}`,
    );
  }
  return names.join(', ');
}

/** One or two sentences of invented words, in the title's script. */
export function plot(
  rng: Rng,
  v: Vocabulary,
  arabic: boolean,
  minWords: number,
  maxWords: number,
): string {
  const count = rng.int(minWords, maxWords);
  const words: string[] = [];
  for (let i = 0; i < count; i += 1)
    words.push(arabic ? rng.pickSkewed(v.arabic) : rng.pickSkewed(v.latin));
  const text = words.join(' ');
  return arabic ? `${text}.` : `${capitalise(text)}.`;
}

const GENRES: readonly string[] = [
  'Drama',
  'Comedy',
  'Action',
  'Thriller',
  'Documentary',
  'Animation',
  'Family',
  'Adventure',
  'Romance',
  'Crime',
  'History',
  'Science Fiction',
  'Mystery',
  'Music',
];

export function genres(rng: Rng): string {
  const first = rng.pick(GENRES);
  if (!rng.chance(0.5)) return first;
  const second = rng.pick(GENRES);
  return second === first ? first : `${first}, ${second}`;
}

export function country(rng: Rng): string {
  return rng.pick(COUNTRIES)[0];
}

export const containsArabic = (text: string): boolean => /[\u0600-\u06ff]/.test(text);
export const containsLatin = (text: string): boolean => /[A-Za-zÀ-ÿœ]/.test(text);
