// The code a category's name starts with, however the provider writes it (CORE-18c; ADR-0019 §1 rule
// 2, version 2): `FR • …`, `VOD | FR - …`, `EU | FR | …`, `[FR] …`, `FR EXAMPLE HD`. The form of
// version 1, `FR | …`, is classify.ts's, for items' names too; this one is for categories only.
//
// In capitals always, and out of a table: a wrong guess hides a category that the household wants.
// Engine floor (03 §1.3): no Unicode property escapes, no lookbehind.
import type { CatalogueKind } from '../catalogue.ts';
import { foldWords } from '../text/normalise.ts';
import type { CategoryNameRules } from './types.ts';

/** `VOD | EU | FR | …`: so many words before the code, and no more. */
const MAX_LEADS = 2;

/** The rules once folded. A code or a lead of several words (`EX-YU`, `24/7`) is one text. */
export interface CategoryCodes<Code> {
  readonly codes: ReadonlyMap<string, Code>;
  /** The kind of list that says as much as the lead does; true: any. */
  readonly leads: ReadonlyMap<string, CatalogueKind | boolean>;
  /** The first word of each code and each lead: most names start with none of them. */
  readonly starts: ReadonlySet<string>;
  readonly beforeSpace: ReadonlySet<string>;
  readonly beforeLowerCase: ReadonlySet<string>;
  /** What stands before a name's first word. */
  readonly ornaments: RegExp;
  readonly divider: RegExp;
}

/** Where the code of a name is, among the name's folded words. */
export interface CategoryCode<Code> {
  readonly code: Code;
  readonly folded: string;
  /** The places of its words. */
  readonly at: readonly number[];
  /** The places of the words before it that say nothing the code and the list's kind don't. */
  readonly idle: readonly number[];
}

const keyOf = (text: string): string => foldWords(text).join(' ');
const keysOf = (texts: readonly string[]): Set<string> => new Set(texts.map(keyOf));

/** `codes`: every code of the rules, by its folded text. */
export function compileCategoryCodes<Code>(
  rules: CategoryNameRules,
  codes: ReadonlyMap<string, Code>,
): CategoryCodes<Code> {
  const { separators, dashes } = rules;
  const { kinds, regions, others } = rules.leads;
  const leads = new Map<string, CatalogueKind | boolean>();
  for (const lead of keysOf(others)) leads.set(lead, false);
  for (const lead of keysOf(regions)) leads.set(lead, true);
  for (const kind of ['live', 'movie', 'series'] as const) {
    for (const lead of keysOf(kinds[kind])) leads.set(lead, kind);
  }
  return {
    codes,
    leads,
    starts: new Set([...codes.keys(), ...leads.keys()].map((key) => key.split(' ')[0] as string)),
    beforeSpace: keysOf(rules.beforeSpace),
    beforeLowerCase: keysOf(rules.beforeLowerCase),
    // The dashes last, in both: their hyphen is one only at the end of the brackets.
    ornaments: new RegExp(`^[\\s${separators}${dashes}]+`),
    divider: new RegExp(
      `[${separators}]|\\s[${dashes}]|[${dashes}](?=[\\s${separators}${dashes}]|$)`,
    ),
  };
}

const isInCapitals = (text: string): boolean => text === text.toUpperCase();

/** `FR EXAMPLE HD`: the code that a field starts with, when only a space follows it. */
function codeBeforeSpace<Code>(
  field: string,
  first: string,
  { codes, beforeSpace, beforeLowerCase }: CategoryCodes<Code>,
): Code | undefined {
  const always = beforeSpace.has(first);
  if (!always && !beforeLowerCase.has(first)) return undefined;
  const at = field.indexOf(first.toUpperCase());
  if (at < 0 || keyOf(field.slice(0, at)) !== '') return undefined;
  const next = /^\s+(\S+)/.exec(field.slice(at + first.length))?.[1];
  const [word] = foldWords(next ?? '');
  // `FR & EN …`, `FR EN …`: two languages, and one of them alone would hide the other.
  if (next === undefined || word === undefined) return undefined;
  if (isInCapitals(next) && (!always || codes.has(word))) return undefined;
  return codes.get(first);
}

/** The code at the start of a category's name; `words` are the name's folded words. */
export function categoryCodeOf<Code>(
  name: string,
  kind: CatalogueKind,
  words: readonly string[],
  rules: CategoryCodes<Code>,
): CategoryCode<Code> | undefined {
  const idle: number[] = [];
  let at = 0;
  let rest = name;
  for (let skipped = 0; skipped <= MAX_LEADS; skipped += 1) {
    const first = words[at];
    if (first === undefined || !rules.starts.has(first)) return undefined;
    rest = rest.replace(rules.ornaments, '');
    const end = rest.search(rules.divider);
    const field = end < 0 ? rest : rest.slice(0, end);
    const folded = keyOf(field);
    const places = folded.split(' ').map((_, k) => at + k);

    // At the end of a name nothing follows the code: `VOD | FR`, and `FR` alone, but not `CN`.
    const isDivided = end >= 0 || skipped > 0 || rules.beforeSpace.has(folded);
    const code = isDivided && isInCapitals(field) ? rules.codes.get(folded) : undefined;
    if (code !== undefined) return { code, folded, at: places, idle };
    const spaced = codeBeforeSpace(field, first, rules);
    if (spaced !== undefined) return { code: spaced, folded: first, at: [at], idle };

    const lead = rules.leads.get(folded);
    if (lead === undefined || end < 0) return undefined;
    if (lead === true || lead === kind) idle.push(...places);
    at += places.length;
    rest = rest.slice(end);
  }
  return undefined;
}
