// Content-language fixtures (QA-01b; PRD US-63 AC4, ADR-0019 §1, §2, §7; 04 §6.3): category names
// with the tags the classifier must give, and inputs with the tokens the Arabic-aware normaliser
// must give. Placeholder names only (ADR-0001): language, country, genre and marker words around
// "Example", never a real provider's category. The expected results follow ADR-0019's rule order
// literally; the PO tunes them as data (a change here is a reviewed data change, with CORE-18a).
import { readFileSync } from 'node:fs';
import { CATALOGUE_KINDS, LANG_TAGS, type CatalogueKind, type LangTag } from '@salon/core/domain';

/** How the cases are grouped: one set per signal, plus mixed, ambiguous and not-sure names. */
export const CONTENT_LANGUAGE_SETS = [
  'fr',
  'ar',
  'en',
  'sub',
  'dub-ar',
  'other',
  'mixed',
  'ambiguous',
  'not-sure',
] as const;
export type ContentLanguageSet = (typeof CONTENT_LANGUAGE_SETS)[number];

/** The review list's groups with all four switches on (US-63 AC5, ADR-0019 §2). */
export const REVIEW_GROUPS = ['yours', 'not-sure', 'other'] as const;
export type ReviewGroup = (typeof REVIEW_GROUPS)[number];

/** ADR-0019 §1 rule kinds, in the order they apply. */
export const CLASSIFIER_RULE_KINDS = ['marker', 'prefix', 'word', 'country', 'script'] as const;
export type ClassifierRuleKind = (typeof CLASSIFIER_RULE_KINDS)[number];

/** Where a case's name is copied from word for word, if anywhere. */
export const CASE_SOURCES = ['US-63 AC4', '04 §6.3'] as const;
export type CaseSource = (typeof CASE_SOURCES)[number];

export interface ContentLanguageCase {
  readonly name: string;
  readonly kind: CatalogueKind;
  readonly set: ContentLanguageSet;
  /** Exactly these tags, in `LANG_TAGS` order; none means "not sure". */
  readonly tags: readonly LangTag[];
  /** The rule kinds that fire, in `CLASSIFIER_RULE_KINDS` order. */
  readonly rules: readonly ClassifierRuleKind[];
  readonly group: ReviewGroup;
  readonly source?: CaseSource;
  readonly note?: string;
}

/** ADR-0019 §7, one entry per mapping. */
export const NORMALISER_MAPPINGS = [
  'bidi-controls',
  'tatweel',
  'diacritics',
  'alef-forms',
  'ta-marbuta',
  'alef-maqsura',
  'persian-forms',
  'arabic-indic-digits',
  'latin-accents',
  'latin-ligatures',
  'lower-case',
  'punctuation',
  'al-prefix',
] as const;
export type NormaliserMapping = (typeof NORMALISER_MAPPINGS)[number];

export interface NormaliserCase {
  readonly mapping: NormaliserMapping;
  readonly input: string;
  /** The tokens `normaliseText` yields, compared as a set (order and repeats don't matter). */
  readonly tokens: readonly string[];
}

const FOLDER = new URL('../content-languages/', import.meta.url);

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(new URL(file, FOLDER), 'utf8'));
}

function oneOf<T extends string>(values: readonly T[], value: unknown, where: string): T {
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) {
    throw new TypeError(`${where}: expected one of ${values.join(', ')}`);
  }
  return value as T;
}

function listOf<T extends string>(values: readonly T[], value: unknown, where: string): T[] {
  if (!Array.isArray(value)) throw new TypeError(`${where}: expected an array`);
  return value.map((item, i) => oneOf(values, item, `${where}[${i}]`));
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string' || value === '') throw new TypeError(`${where}: expected text`);
  return value;
}

function field(record: unknown, key: string, where: string): unknown {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) {
    throw new TypeError(`${where}: expected an object`);
  }
  return Reflect.get(record, key);
}

function parseCase(value: unknown, where: string): ContentLanguageCase {
  const get = (key: string): unknown => field(value, key, where);
  const source = get('source');
  const note = get('note');
  return {
    name: text(get('name'), `${where}.name`),
    kind: oneOf(CATALOGUE_KINDS, get('kind'), `${where}.kind`),
    set: oneOf(CONTENT_LANGUAGE_SETS, get('set'), `${where}.set`),
    tags: listOf(LANG_TAGS, get('tags'), `${where}.tags`),
    rules: listOf(CLASSIFIER_RULE_KINDS, get('rules'), `${where}.rules`),
    group: oneOf(REVIEW_GROUPS, get('group'), `${where}.group`),
    ...(source === undefined ? {} : { source: oneOf(CASE_SOURCES, source, `${where}.source`) }),
    ...(note === undefined ? {} : { note: text(note, `${where}.note`) }),
  };
}

function parseNormaliserCase(value: unknown, where: string): NormaliserCase {
  const get = (key: string): unknown => field(value, key, where);
  const tokens = get('tokens');
  if (!Array.isArray(tokens) || tokens.length === 0) {
    throw new TypeError(`${where}.tokens: expected a non-empty array`);
  }
  return {
    mapping: oneOf(NORMALISER_MAPPINGS, get('mapping'), `${where}.mapping`),
    input: text(get('input'), `${where}.input`),
    tokens: tokens.map((token, i) => text(token, `${where}.tokens[${i}]`)),
  };
}

function parseAll<T>(file: string, parse: (value: unknown, where: string) => T): readonly T[] {
  const data = readJson(file);
  if (!Array.isArray(data)) throw new TypeError(`content-languages/${file}: expected an array`);
  return data.map((value, i) => parse(value, `content-languages/${file}[${i}]`));
}

let cases: readonly ContentLanguageCase[] | undefined;
let normaliser: readonly NormaliserCase[] | undefined;

/** `content-languages/categories.json`, checked; throws on a malformed entry. */
export function contentLanguageCases(): readonly ContentLanguageCase[] {
  cases ??= parseAll('categories.json', parseCase);
  return cases;
}

/** `content-languages/normalise.json`, checked; throws on a malformed entry. */
export function normaliserCases(): readonly NormaliserCase[] {
  normaliser ??= parseAll('normalise.json', parseNormaliserCase);
  return normaliser;
}
