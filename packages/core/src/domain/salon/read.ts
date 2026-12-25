// What a category's name says (US-72 PR 1; ADR-0024 §3): its languages, its themes, its years, its
// Arab countries. Pure, and for the data worker beside the language tags (US-72 PR 2a); never in the
// first download.
//
//   readCategory('FR | Action 4K', 'movie')       // groups ['fr'], themes ['action', 'uhd']
//   readCategory('Tunisia تونس', 'live')          // groups ['ar'], themes ['general'], countries ['tn']
//   readCategory('EXAMPLE+', 'movie')             // groups ['unsaid'], themes ['other']
//
// The languages are the category's own tags (`classifyCategory`), and the themes are read in the words
// it leaves. Engine floor (03 §1.3): no Unicode property escapes, no lookbehind.
import { ADULT_KEYWORD_RULES, isAdultCategory } from '../adult/index.ts';
import type { CatalogueKind, LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { GENRE_RULES } from '../smart/genre-rules.ts';
import { foldWords, withoutArticle } from '../text/normalise.ts';
import { THEMES_OF } from './order.ts';
import { THEME_RULES } from './themes.ts';
import {
  COUNTRY_IDS,
  SALON_GROUPS,
  type CategoryReading,
  type CountryId,
  type SalonGroup,
  type ThemeId,
} from './types.ts';

/** A phrase of the rules, and what it says; undefined: nothing here. */
interface Phrase<T> {
  readonly words: readonly string[];
  /** As written in the rules: a count may say it. */
  readonly text: string;
  readonly says: T;
}

/** Phrases by their first word, longest first. */
type PhraseTable<T> = ReadonlyMap<string, readonly Phrase<T>[]>;

/** Of two phrases that fold alike, the first counts. */
function tableOf<T>(phrases: readonly (readonly [texts: readonly string[], says: T])[]) {
  const byKey = new Map<string, Phrase<T>>();
  for (const [texts, says] of phrases) {
    for (const text of texts) {
      const words = foldWords(text);
      const key = words.join(' ');
      if (key !== '' && !byKey.has(key)) byKey.set(key, { words, text, says });
    }
  }
  const table = new Map<string, Phrase<T>[]>();
  for (const phrase of byKey.values()) {
    const first = phrase.words[0] as string;
    const list = table.get(first);
    if (list === undefined) table.set(first, [phrase]);
    else list.push(phrase);
  }
  for (const list of table.values()) list.sort((a, b) => b.words.length - a.words.length);
  return table;
}

/** Made when a kind's first name is read, not when the module loads. */
const themeTables = new Map<CatalogueKind, PhraseTable<ThemeId | undefined>>();

function themeTable(kind: CatalogueKind): PhraseTable<ThemeId | undefined> {
  let table = themeTables.get(kind);
  if (table === undefined) {
    const themes = Object.entries(THEME_RULES.themes[kind]).map(([id, rule]) => {
      const genres = (rule.genres ?? []).flatMap((genre) => GENRE_RULES.words[genre]);
      return [[...rule.en, ...rule.fr, ...rule.ar, ...genres], id as ThemeId] as const;
    });
    const { qualityWords, versionWords } = MATCH_RULES;
    const countries = Object.values(THEME_RULES.countries).flatMap(({ words }) => words);
    const silent = [...THEME_RULES.neutral[kind], ...qualityWords, ...versionWords, ...countries];
    // The themes first: "4K" is one for films, and a quality elsewhere.
    table = tableOf<ThemeId | undefined>([...themes, [silent, undefined]]);
    themeTables.set(kind, table);
  }
  return table;
}

let countryTables:
  | { readonly codes: ReadonlyMap<string, CountryId>; readonly words: PhraseTable<CountryId> }
  | undefined;

function countryTable() {
  countryTables ??= {
    codes: new Map(
      COUNTRY_IDS.flatMap((id) =>
        THEME_RULES.countries[id].codes.map((code) => [code.toLowerCase(), id] as const),
      ),
    ),
    words: tableOf(COUNTRY_IDS.map((id) => [THEME_RULES.countries[id].words, id] as const)),
  };
  return countryTables;
}

/** Folded: ة, و ("and") and لل ("for the"), which Arabic writes joined to the word after it. */
const FEMININE = '\u0647';
const AND = '\u0648';
const FOR_THE = '\u0644\u0644';

/**
 * A word of a name, and what of it may match: as classify.ts reads one (without the article, without
 * the feminine ending), and also without what Arabic joins to it (`ورياضة`, `للأطفال`). A form is
 * only ever compared with the rules' words, so one that isn't a word does no harm.
 */
function formsOf(word: string): readonly string[] {
  const forms = [word];
  if (word.startsWith(AND)) forms.push(word.slice(AND.length));
  if (word.startsWith(FOR_THE)) forms.push(word.slice(FOR_THE.length));
  for (const form of [...forms]) {
    const bare = withoutArticle(form);
    if (bare !== undefined) forms.push(bare);
  }
  for (const form of [...forms]) if (form.endsWith(FEMININE)) forms.push(form.slice(0, -1));
  return forms;
}

/** The phrases found in one part of a name, left to right, the longest first; and the words left. */
function scan<T>(words: readonly string[], table: PhraseTable<T>) {
  const forms = words.map(formsOf);
  const found: Phrase<T>[] = [];
  const left: string[] = [];
  for (let at = 0; at < words.length; at += 1) {
    let best: Phrase<T> | undefined;
    for (const form of forms[at] as readonly string[]) {
      const fits = table
        .get(form)
        ?.find((phrase) =>
          phrase.words.every((word, k) => k === 0 || forms[at + k]?.includes(word)),
        );
      if (fits !== undefined && fits.words.length > (best?.words.length ?? 0)) best = fits;
    }
    if (best === undefined) {
      left.push(words[at] as string);
    } else {
      found.push(best);
      at += best.words.length - 1;
    }
  }
  return { found, left };
}

/** The words of each part of a bilingual name: a phrase never spans two (`Sports | رياضة`). */
function partsOf(name: string): string[][] {
  let parts = [name];
  for (const separator of CONTENT_LANGUAGE_RULES.partSeparators) {
    parts = parts.flatMap((part) => part.split(separator));
  }
  return parts.map(foldWords);
}

/**
 * The words that the language rules left (`unclaimed`), part by part again. They are matched from the
 * end: what the rules take stands first more often, so of a word that is there twice the last is left
 * (`FILMS | FR | FILMS …`).
 */
function leftOf(parts: readonly (readonly string[])[], unclaimed: readonly string[]): string[][] {
  const words = parts.flatMap((part, index) => part.map((word) => ({ word, index })));
  const left: string[][] = parts.map(() => []);
  let end = words.length;
  let index = parts.length - 1;
  for (const word of [...unclaimed].reverse()) {
    for (let at = end - 1; at >= 0; at -= 1) {
      const one = words[at] as (typeof words)[number];
      if (one.word !== word) continue;
      index = one.index;
      end = at;
      break;
    }
    left[index]?.unshift(word);
  }
  return left;
}

const GROUP_OF_TAG: { readonly [T in LangTag]: SalonGroup } = {
  ar: 'ar',
  'dub-ar': 'ar',
  fr: 'fr',
  en: 'en',
  sub: 'sub',
  other: 'other',
};

/** Whose list it is, by language tags: `other` only when they say nothing else. Never empty. */
export function groupsOf(tags: readonly LangTag[]): readonly SalonGroup[] {
  const said = new Set(tags.map((tag) => GROUP_OF_TAG[tag]));
  if (said.size === 0) return ['unsaid'];
  if (said.size > 1) said.delete('other');
  return SALON_GROUPS.filter((group) => said.has(group));
}

const NUMBER = /^[0-9]+$/;

/** The years that a name writes, in order. A span gives its two ends. */
function yearsOf(words: readonly string[]): readonly number[] {
  const { yearMin, yearMax } = MATCH_RULES;
  const years = words
    .filter((word) => NUMBER.test(word))
    .map(Number)
    .filter((year) => year >= yearMin && year <= yearMax);
  return [...new Set(years)].sort((a, b) => a - b);
}

/** A number says nothing, and nor does a letter alone: `d’action`, `Kid’s`, `H.265`. */
const isWord = (word: string): boolean => word.length > 1 && !NUMBER.test(word);

/** A reading, and whether a word or a mark of the name gave its theme. */
export interface NameReading {
  /** The category's own tags, as `classifyCategory` gives them. */
  readonly langTags: readonly LangTag[];
  readonly reading: CategoryReading;
  /** False: `general` and `other` are only what is left. */
  readonly saysTheme: boolean;
}

/** `readCategory`, for the count, which tells a theme that was read from one that was left over. */
export function readName(name: string, kind: CatalogueKind): NameReading {
  const { tags, matched, unclaimed } = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
  const groups = groupsOf(tags);
  if (isAdultCategory(name, ADULT_KEYWORD_RULES.keywords)) {
    const nothing = { years: [], countries: [], matched: [], unread: [] };
    return { langTags: tags, reading: { groups, themes: ['adult'], ...nothing }, saysTheme: true };
  }

  const parts = partsOf(name);
  const phrases = new Set(matched.map(({ phrase }) => phrase));
  const themes = new Set<ThemeId>(tags.includes('dub-ar') ? ['dubbed'] : []);
  const unread = new Set<string>();
  for (const words of leftOf(parts, unclaimed)) {
    const { found, left } = scan(words, themeTable(kind));
    for (const { says, text } of found) {
      phrases.add(text);
      if (says !== undefined) themes.add(says);
    }
    // A country is no language of a film, so the rules left it (ADR-0019 §1 rule 4). They know it all
    // the same: read as a channels' list, it is no unknown word.
    if (!left.some(isWord)) continue;
    const known = classifyCategory(left.join(' '), 'live', CONTENT_LANGUAGE_RULES);
    for (const { phrase } of known.matched) phrases.add(phrase);
    for (const word of known.unclaimed.filter(isWord)) unread.add(word);
  }

  const countries = new Set<CountryId>();
  // In a list of another language a country is what it is about, not whose it is. A list that says no
  // language keeps it: a signal may still place it (ADR-0024 §4).
  if (groups.includes('ar') || groups.includes('unsaid')) {
    const { codes, words } = countryTable();
    for (const { rule, phrase } of matched) {
      const country = rule === 'prefix' ? codes.get(phrase.toLowerCase()) : undefined;
      if (country !== undefined) countries.add(country);
    }
    for (const { says, text } of parts.flatMap((part) => scan(part, words).found)) {
      countries.add(says);
      phrases.add(text);
    }
  }

  // The language rules' fifth rule has no phrase (CORE-18c).
  phrases.delete('');
  const years = yearsOf(parts.flat());
  const said = THEMES_OF[kind].filter((id) => themes.has(id));
  const isUnknown = unread.size > 0 || phrases.size + tags.length + years.length === 0;
  return {
    langTags: tags,
    reading: {
      groups,
      themes: said.length > 0 ? said : [isUnknown ? 'other' : 'general'],
      years,
      countries: COUNTRY_IDS.filter((id) => countries.has(id)),
      matched: [...phrases],
      unread: [...unread],
    },
    saysTheme: said.length > 0,
  };
}

/** What a category's name says (ADR-0024 §3). Never empty: an unknown one is `unsaid` and `other`. */
export const readCategory = (name: string, kind: CatalogueKind): CategoryReading =>
  readName(name, kind).reading;
