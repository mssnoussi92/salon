// What a category's name says (US-72 PR 1; ADR-0024 §3): its languages, its themes, its years, its
// Arab countries. Pure, and for the data worker beside the language tags (US-72 PR 2a); never in the
// first download.
//
//   readCategory('FR | Action 4K', 'movie')       // groups ['fr'], themes ['action', 'uhd']
//   readCategory('Tunisia تونس', 'live')          // groups ['ar'], themes ['general'], countries ['tn']
//   readCategory('FR | Netflix', 'series')        // groups ['fr'], themes ['platform'], platforms ['netflix']
//   readCategory('EXAMPLE+', 'movie')             // groups ['unsaid'], themes ['other']
//
// The languages are the category's own tags (`classifyCategory`), and the themes are read in the words
// it leaves. Engine floor (03 §1.3): no Unicode property escapes, no lookbehind.
import { ADULT_KEYWORD_RULES, isAdultCategory } from '../adult/index.ts';
import type { CatalogueKind, LangTag } from '../catalogue.ts';
import { classifyCategory } from '../language/classify.ts';
import { readItemSignals } from '../language/name-reader.ts';
import { withPlainLetters } from '../language/plain-letters.ts';
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import { MATCH_RULES } from '../matching/rules.ts';
import { GENRE_RULES } from '../smart/genre-rules.ts';
import { foldWords, withoutArticle } from '../text/normalise.ts';
import { THEMES_OF } from './order.ts';
import { THEME_RULES } from './themes.ts';
import {
  COUNTRY_IDS,
  PLATFORM_IDS,
  SALON_GROUPS,
  type CategoryReading,
  type CountryId,
  type PlatformId,
  type SalonGroup,
  type ThemeId,
  type ThemeRules,
} from './types.ts';

/** A phrase of the rules, and what it says. */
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

/** What a phrase of the theme rules says. Without a theme: nothing here. */
interface ThemeWord {
  readonly theme?: ThemeId;
  readonly platform?: PlatformId;
  /** `ThemeRules.yielding`. */
  readonly yields?: boolean;
  /**
   * - `link`: no company for the next one (`ThemeRules.links`);
   * - `beside`: counts next to a word that says nothing (`neutralBeside`);
   * - `known`: counts in a part without an unknown word (`ordinary`).
   */
  readonly as?: 'link' | 'beside' | 'known';
}

/** Made when a kind's first name is read, not when the module loads. */
const themeTables = new WeakMap<ThemeRules, Map<CatalogueKind, PhraseTable<ThemeWord>>>();

function themeTable(kind: CatalogueKind, rules: ThemeRules): PhraseTable<ThemeWord> {
  const tables = themeTables.get(rules) ?? new Map<CatalogueKind, PhraseTable<ThemeWord>>();
  themeTables.set(rules, tables);
  let table = tables.get(kind);
  if (table === undefined) {
    table = makeThemeTable(kind, rules);
    tables.set(kind, table);
  }
  return table;
}

function makeThemeTable(kind: CatalogueKind, rules: ThemeRules): PhraseTable<ThemeWord> {
  const said: (readonly [texts: readonly string[], says: ThemeWord])[] = [];
  for (const [id, rule] of Object.entries(rules.themes[kind])) {
    const theme = id as ThemeId;
    if (theme === 'platform') {
      if (!rules.readsPlatforms) continue;
      for (const platform of PLATFORM_IDS) {
        said.push([rules.platforms[platform], { theme, platform }]);
      }
    }
    const genres = (rule.genres ?? []).flatMap((genre) => GENRE_RULES.words[genre]);
    said.push([[...rule.en, ...rule.fr, ...rule.ar, ...genres], { theme }]);
  }
  const themes = said.flatMap(([texts, says]) =>
    texts.map((text): readonly [readonly string[], ThemeWord] => {
      const yields = says.theme === 'platform' || rules.yielding.words.includes(text);
      return [[text], { ...says, yields, ...(rules.ordinary.includes(text) && { as: 'known' }) }];
    }),
  );
  const { qualityWords, versionWords } = MATCH_RULES;
  const countries = Object.values(rules.countries).flatMap(({ words }) => words);
  // The themes first: "4K" is one for films, and a quality elsewhere.
  return tableOf<ThemeWord>([
    ...themes,
    [rules.links, { as: 'link' }],
    [[...rules.neutral[kind], ...rules.not, ...qualityWords, ...versionWords, ...countries], {}],
    [rules.neutralBeside, { as: 'beside' }],
  ]);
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

/** A phrase found in a name with the words it took, or a word that none took. */
interface Step<T> {
  readonly words: readonly string[];
  readonly phrase?: Phrase<T>;
}

/** One part of a name, left to right, by its phrases, the longest first. */
function scan<T>(words: readonly string[], table: PhraseTable<T>): readonly Step<T>[] {
  const forms = words.map(formsOf);
  const steps: Step<T>[] = [];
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
    const count = best?.words.length ?? 1;
    const taken = words.slice(at, at + count);
    steps.push(best === undefined ? { words: taken } : { words: taken, phrase: best });
    at += count - 1;
  }
  return steps;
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

/** Raised letters and digits: with those, `⁴ᴷ` is one word. `withPlainLetters` has no digits. */
const RAISED =
  /[\u00B2\u00B3\u00B9\u02B0-\u02B8\u02E0-\u02E4\u1D2C-\u1D6A\u1D9B-\u1DBF\u2070-\u207F\u2C7D]+/g;

/**
 * The name with its styled letters and digits as plain ones, as the language rules read it; each
 * raised run is a word of its own (`Example⁴ᴷ` is "Example 4K"). Raised ones first: some of them are
 * small capitals once plain (`ⱽᶦˢᶦᵒⁿ`).
 */
const withPlainMarks = (name: string): string =>
  withPlainLetters(name.replace(RAISED, (run) => ` ${run.normalize('NFKC')} `));

/** Does each of the name's markers of subtitles, one at least, follow a `not` (`غير مترجم`)? */
function isNotSubtitled(plain: string, { not }: ThemeRules): boolean {
  const words = readItemSignals(plain, CONTENT_LANGUAGE_RULES);
  // The word before each marker; a marker of several words is one match.
  const before = words.flatMap(({ match }, at) => {
    const last = words[at - 1];
    return match?.tag === 'sub' && match !== last?.match ? [last?.word ?? ''] : [];
  });
  return (
    before.length > 0 && before.every((word) => formsOf(word).some((one) => not.includes(one)))
  );
}

const NOTHING_LEFT = { matched: [], unclaimed: [] };

/** What one part of a name says: the phrases that count, and the words that no rule knows. */
function readPart(words: readonly string[], table: PhraseTable<ThemeWord>) {
  const steps = scan(words, table).filter(
    ({ words: taken, phrase }) => phrase !== undefined || isWord(taken[0] as string),
  );
  const saysNothing = (at: number): boolean => {
    const says = steps[at]?.phrase?.says;
    return says !== undefined && says.theme === undefined && says.as !== 'link';
  };
  const found: Step<ThemeWord>[] = [];
  const left: string[] = [];
  steps.forEach((step, at) => {
    const isAlone =
      step.phrase?.says.as === 'beside' && !saysNothing(at - 1) && !saysNothing(at + 1);
    if (step.phrase === undefined || isAlone) left.push(...step.words);
    else found.push(step);
  });

  // A country is no language of a film, so the rules left it (ADR-0019 §1 rule 4). They know it all
  // the same: read as a channels' list, it is no unknown word.
  const { matched, unclaimed } =
    left.length === 0
      ? NOTHING_LEFT
      : classifyCategory(left.join(' '), 'live', CONTENT_LANGUAGE_RULES);
  const unread = unclaimed.filter(isWord);
  const isName = ({ phrase }: Step<ThemeWord>): boolean =>
    unread.length > 0 && phrase?.says.as === 'known';
  const counted = found.flatMap((step) => (isName(step) ? [] : (step.phrase ?? [])));
  return {
    says: counted.map(({ says }) => says),
    texts: [...counted.map(({ text }) => text), ...matched.map(({ phrase }) => phrase)],
    unread: [...unread, ...found.filter(isName).flatMap((step) => step.words)],
  };
}

/** A reading, and whether a word or a mark of the name gave its theme. */
export interface NameReading {
  /** The category's own tags, as `classifyCategory` gives them: `غير مترجم` keeps its `sub` here. */
  readonly langTags: readonly LangTag[];
  readonly reading: CategoryReading;
  /** False: `general` and `other` are only what is left. */
  readonly saysTheme: boolean;
}

/** `readCategory`, for the count, which tells a theme that was read from one that was left over. */
export function readName(name: string, kind: CatalogueKind, rules = THEME_RULES): NameReading {
  const own = classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);
  const { matched } = own;
  const plain = withPlainMarks(name);
  const isNegated = own.tags.includes('sub') && isNotSubtitled(plain, rules);
  const tags = isNegated ? own.tags.filter((tag) => tag !== 'sub') : own.tags;
  const groups = groupsOf(tags);
  if (isAdultCategory(name, ADULT_KEYWORD_RULES.keywords)) {
    const nothing = { years: [], countries: [], platforms: [], matched: [], unread: [] };
    return {
      langTags: own.tags,
      reading: { groups, themes: ['adult'], ...nothing },
      saysTheme: true,
    };
  }

  const { unclaimed } =
    plain === name ? own : classifyCategory(plain, kind, CONTENT_LANGUAGE_RULES);
  const parts = partsOf(plain);
  const phrases = new Set(matched.map(({ phrase }) => phrase));
  const unread = new Set<string>();
  const said: ThemeWord[] = tags.includes('dub-ar') ? [{ theme: 'dubbed' }] : [];
  for (const words of leftOf(parts, unclaimed)) {
    const part = readPart(words, themeTable(kind, rules));
    for (const text of part.texts) phrases.add(text);
    for (const word of part.unread) unread.add(word);
    said.push(...part.says);
  }
  const { besides } = rules.yielding;
  const isWon = said.some(
    ({ theme, yields }) => theme !== undefined && yields !== true && !besides.includes(theme),
  );
  const counted = isWon ? said.filter(({ yields }) => yields !== true) : said;

  const countries = new Set<CountryId>();
  // In a list of another language a country is what it is about, not whose it is. A list that says no
  // language keeps it: a signal may still place it (ADR-0024 §4).
  if (groups.includes('ar') || groups.includes('unsaid')) {
    const { codes, words } = countryTable();
    for (const { rule, phrase } of matched) {
      const country = rule === 'prefix' ? codes.get(phrase.toLowerCase()) : undefined;
      if (country !== undefined) countries.add(country);
    }
    for (const { phrase } of parts.flatMap((part) => scan(part, words))) {
      if (phrase === undefined) continue;
      countries.add(phrase.says);
      phrases.add(phrase.text);
    }
  }

  // The language rules' fifth rule has no phrase (CORE-18c).
  phrases.delete('');
  const years = yearsOf(parts.flat());
  const themes = THEMES_OF[kind].filter((id) => counted.some(({ theme }) => theme === id));
  const isUnknown = unread.size > 0 || phrases.size + tags.length + years.length === 0;
  return {
    langTags: own.tags,
    reading: {
      groups,
      themes: themes.length > 0 ? themes : [isUnknown ? 'other' : 'general'],
      years,
      countries: COUNTRY_IDS.filter((id) => countries.has(id)),
      platforms: PLATFORM_IDS.filter((id) => counted.some(({ platform }) => platform === id)),
      matched: [...phrases],
      unread: [...unread],
    },
    saysTheme: themes.length > 0,
  };
}

/** What a category's name says (ADR-0024 §3). Never empty: an unknown one is `unsaid` and `other`. */
export const readCategory = (
  name: string,
  kind: CatalogueKind,
  rules: ThemeRules = THEME_RULES,
): CategoryReading => readName(name, kind, rules).reading;
