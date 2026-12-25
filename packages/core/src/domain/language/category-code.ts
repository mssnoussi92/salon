// The code in a category's name, however the provider writes it (CORE-18c; ADR-0019 §1 rule 2,
// version 2): first (`FR • …`, `VOD | FR - …`, `[FR] …`, `|EN-AR| …`, `FR EXAMPLE HD`) or last
// (`EXAMPLE FR`, `Example | FR HD`). The form of version 1, `FR | …` in any case, is name-reader.ts's,
// for items' names too; this one is for categories only.
//
// In capitals always, and out of a table: a wrong guess hides a category that the household wants.
// Engine floor (03 §1.3): no Unicode property escapes, no lookbehind.
import type { CatalogueKind } from '../catalogue.ts';
import { foldWords } from '../text/normalise.ts';
import type { CategoryNameRules } from './types.ts';

/** `VOD | EU | FR | …`: so many words before the code, and no more. */
const MAX_LEADS = 2;
/** `FR | AR | …`: so many fields of codes, and no more. */
const MAX_CODE_FIELDS = 2;
/** `EXAMPLE FR FHD HEVC`: so many words after the code, and no more. */
const MAX_QUALITIES = 2;

/** The rules once folded. A code or a lead of several words (`EX-YU`, `24/7`) is one text. */
export interface CategoryCodes<Code> {
  readonly codes: ReadonlyMap<string, Code>;
  /** The names that stand for a code in its place: the countries'. */
  readonly names: ReadonlyMap<string, Code>;
  /** The kind of list that says as much as the lead does; true: any. */
  readonly leads: ReadonlyMap<string, CatalogueKind | boolean>;
  /** The leads that say another language when no code follows. */
  readonly elsewhere: ReadonlyMap<string, Code>;
  readonly qualities: ReadonlySet<string>;
  /** The codes that count beside a space, and last. */
  readonly anywhere: ReadonlyMap<string, Code>;
  /** Those of them that are codes wherever they stand in capitals. */
  readonly clear: ReadonlyMap<string, Code>;
  /** The first word of each of them: most names start with none. */
  readonly starts: ReadonlySet<string>;
  readonly besideSpace: ReadonlySet<string>;
  readonly beforeLowerCase: ReadonlySet<string>;
  readonly afterLowerCase: ReadonlySet<string>;
  /** What stands before a name's first word. */
  readonly ornaments: RegExp;
  /** One character of them, and what may open a code (`(FR)`). */
  readonly ornament: RegExp;
  readonly opener: RegExp;
  readonly divider: RegExp;
  /** Between the two codes of a pair: `EN-AR`, `FR/EN`. */
  readonly joint: RegExp;
  /** A text that ends with such a joint. */
  readonly joined: RegExp;
  /** All that may part two words. */
  readonly between: RegExp;
}

/** The codes of a name, and where they are among its folded words. */
export interface CategoryCodesFound<Code> {
  readonly codes: readonly Code[];
  /** Their places, and those of the regions beside them. */
  readonly at: readonly number[];
  /** The places of the words before that say the list's kind. */
  readonly kindAt: readonly number[];
}

export const keyOf = (text: string): string => foldWords(text).join(' ');
const keysOf = (texts: readonly string[]): Set<string> => new Set(texts.map(keyOf));

/** `codes`, `names`, `elsewhere`: every one of the rules, by its folded text. */
export function compileCategoryCodes<Code>(
  rules: CategoryNameRules,
  codes: ReadonlyMap<string, Code>,
  names: ReadonlyMap<string, Code>,
  elsewhere: ReadonlyMap<string, Code>,
): CategoryCodes<Code> {
  const { separators, dashes } = rules;
  const onlyFirst = keysOf(rules.onlyFirst);
  const besideSpace = keysOf(rules.besideSpace);
  const beforeLowerCase = keysOf(rules.beforeLowerCase);
  const afterLowerCase = keysOf(rules.afterLowerCase);
  const isClear = (key: string): boolean =>
    besideSpace.has(key) || beforeLowerCase.has(key) || afterLowerCase.has(key);
  const { kinds, regions, others } = rules.leads;
  const leads = new Map<string, CatalogueKind | boolean>();
  for (const lead of keysOf([...others, ...rules.leads.elsewhere, ...rules.qualities])) {
    leads.set(lead, false);
  }
  for (const lead of keysOf(regions)) leads.set(lead, true);
  for (const kind of ['live', 'movie', 'series'] as const) {
    for (const lead of keysOf(kinds[kind])) leads.set(lead, kind);
  }
  const all = [...codes.keys(), ...names.keys(), ...leads.keys()];
  // The dashes last, everywhere: their hyphen is one only at the end of the brackets.
  return {
    codes,
    names,
    leads,
    elsewhere,
    qualities: keysOf(rules.qualities),
    anywhere: new Map([...codes].filter(([key]) => !onlyFirst.has(key))),
    clear: new Map([...codes].filter(([key]) => isClear(key))),
    starts: new Set(all.map((key) => key.split(' ')[0] as string)),
    besideSpace,
    beforeLowerCase,
    afterLowerCase,
    ornaments: new RegExp(`^[\\s${separators}${dashes}]+`),
    ornament: new RegExp(`[\\s${separators}${dashes}]`),
    opener: new RegExp(`(?:[(\\[{\u3010${separators}]|\\s[${dashes}])\\s*$`),
    divider: new RegExp(
      `[${separators}]|\\s[${dashes}]|[${dashes}](?=[\\s${separators}${dashes}]|$)`,
    ),
    joint: new RegExp(`\\s*[/&+,]\\s*|[${dashes}]`),
    joined: new RegExp(`[/&+,]\\s*$|\\S[${dashes}]$`),
    between: new RegExp(`[\\s()[\\]{}\u3010/&+,.${separators}${dashes}]+`),
  };
}

const isInCapitals = (text: string): boolean => text === text.toUpperCase();
/** `count` places from `at` on. */
const run = (at: number, count: number): number[] =>
  Array.from({ length: count }, (_, k) => at + k);

/** The codes of one field, from its first word's place `at`: `FR`, `EN-AR`, `BE-FR`, `Turkey`. */
function codesOfField<Code>(
  field: string,
  at: number,
  kind: CatalogueKind,
  { codes, names, leads, joint }: CategoryCodes<Code>,
): CategoryCodesFound<Code> | undefined {
  const folded = keyOf(field);
  const placesOf = (key: string, from: number): number[] => run(from, key.split(' ').length);
  // Live has rule 4 for them, which leaves them alone beside a language (`Germany | Arabic …`).
  const named = kind === 'live' ? undefined : names.get(folded);
  if (!isInCapitals(field) && named === undefined) return undefined;
  const alone = codes.get(folded) ?? named;
  if (alone !== undefined) return { codes: [alone], at: placesOf(folded, at), kindAt: [] };

  const parts = field.split(joint).map(keyOf);
  if (parts.length < 2 || parts.length > 3) return undefined;
  const found: Code[] = [];
  const claimed: number[] = [];
  const kindAt: number[] = [];
  let place = at;
  for (const part of parts) {
    const places = placesOf(part, place);
    const code = codes.get(part);
    const lead = leads.get(part);
    // In doubt about one, in doubt about both; and `TV-MA` is an American rating.
    if (code === undefined && (lead === undefined || (typeof lead === 'string' && lead !== kind))) {
      return undefined;
    }
    if (code !== undefined) found.push(code);
    if (code !== undefined || lead === true) claimed.push(...places);
    else if (lead !== false) kindAt.push(...places);
    place += places.length;
  }
  return found.length === 0 ? undefined : { codes: found, at: claimed, kindAt };
}

/** `FR EXAMPLE HD`, `FR.1`: the code that a field starts with, when only a space or a dot follows. */
function codeBeforeSpace<Code>(
  field: string,
  first: string,
  isAfterLead: boolean,
  { anywhere, besideSpace, beforeLowerCase }: CategoryCodes<Code>,
): Code | undefined {
  const always = besideSpace.has(first);
  if (!always && (isAfterLead || !beforeLowerCase.has(first))) return undefined;
  const at = field.indexOf(first.toUpperCase());
  if (at < 0 || keyOf(field.slice(0, at)) !== '') return undefined;
  const next = /^[\s.]+(\S+)/.exec(field.slice(at + first.length))?.[1];
  const [word] = foldWords(next ?? '');
  // `FR & EN …`, `FR EN …`: two languages, and one of them alone would hide the other.
  if (next === undefined || word === undefined) return undefined;
  if (isInCapitals(next) && (!always || anywhere.has(word))) return undefined;
  return anywhere.get(first);
}

/** The words that say the list's kind, when a space parts them from the code: `VOD TR EXAMPLE`. */
function kindBeforeSpace<Code>(
  field: string,
  words: readonly string[],
  { leads }: CategoryCodes<Code>,
): { readonly text: string; readonly count: number; readonly kind: CatalogueKind } | undefined {
  for (const [count, start] of [
    [2, /^\S+\s+\S+\s+/],
    [1, /^\S+\s+/],
  ] as const) {
    const text = start.exec(field)?.[0];
    const kind = leads.get(words.slice(0, count).join(' '));
    if (text !== undefined && typeof kind === 'string' && foldWords(text).length === count) {
      return { text, count, kind };
    }
  }
  return undefined;
}

/** The codes at the start of a category's name; `words` are the name's folded words. */
export function firstCodesOf<Code>(
  name: string,
  kind: CatalogueKind,
  words: readonly string[],
  rules: CategoryCodes<Code>,
): CategoryCodesFound<Code> | undefined {
  const codes: Code[] = [];
  const claimed: number[] = [];
  const kindAt: number[] = [];
  let at = 0;
  let rest = name;
  let leads = 0;
  let codeFields = 0;
  /** After `VOD` and only a space, a code is one that a space may part from the rest. */
  let isAfterSpace = false;
  while (leads <= MAX_LEADS && codeFields < MAX_CODE_FIELDS) {
    const first = words[at];
    if (first === undefined || !rules.starts.has(first)) break;
    rest = rest.replace(rules.ornaments, '');
    const end = rest.search(rules.divider);
    const field = end < 0 ? rest : rest.slice(0, end);
    const folded = keyOf(field);
    const count = folded.split(' ').length;

    // At the end of a name nothing follows the code: `VOD | FR`, and `FR` alone, but not `CN`.
    const isCodesPlace =
      rules.besideSpace.has(folded) || (!isAfterSpace && (end >= 0 || leads + codeFields > 0));
    const found = isCodesPlace ? codesOfField(field, at, kind, rules) : undefined;
    if (found !== undefined) {
      codes.push(...found.codes);
      claimed.push(...found.at);
      kindAt.push(...found.kindAt);
      codeFields += 1;
    } else {
      // After a code, only another one alone in its field counts: `FR | AR | …`.
      if (codeFields > 0) break;
      const spaced = codeBeforeSpace(field, first, isAfterSpace, rules);
      if (spaced !== undefined) return { codes: [spaced], at: [...claimed, at], kindAt };
      const lead = end < 0 ? undefined : rules.leads.get(folded);
      leads += 1;
      if (lead === undefined) {
        const said = isAfterSpace
          ? undefined
          : kindBeforeSpace(field, words.slice(at, at + 2), rules);
        if (said === undefined) return undefined;
        if (said.kind === kind) kindAt.push(...run(at, said.count));
        at += said.count;
        rest = rest.slice(said.text.length);
        isAfterSpace = true;
        continue;
      }
      if (lead === true) claimed.push(...run(at, count));
      if (lead === kind) kindAt.push(...run(at, count));
    }
    if (end < 0) break;
    at += count;
    rest = rest.slice(end);
    isAfterSpace = false;
  }
  return codes.length === 0 ? undefined : { codes, at: claimed, kindAt };
}

/** `AS | …`, `VIP | AS | …`: the region that a name starts with, for when nothing else says more. */
export function firstRegionOf<Code>(
  name: string,
  words: readonly string[],
  rules: CategoryCodes<Code>,
): CategoryCodesFound<Code> | undefined {
  let at = 0;
  let rest = name;
  for (let leads = 0; leads <= MAX_LEADS && rules.starts.has(words[at] ?? ''); leads += 1) {
    rest = rest.replace(rules.ornaments, '');
    const end = rest.search(rules.divider);
    if (end < 0 && leads === 0) return undefined;
    const folded = keyOf(end < 0 ? rest : rest.slice(0, end));
    const region = rules.elsewhere.get(folded);
    if (region !== undefined) return { codes: [region], at: [at], kindAt: [] };
    if (end < 0 || !rules.leads.has(folded)) return undefined;
    at += folded.split(' ').length;
    rest = rest.slice(end);
  }
  return undefined;
}

/** Which of the name's folded words are written in capitals. */
const capitalsOf = <Code>(name: string, { between }: CategoryCodes<Code>): boolean[] =>
  name.split(between).flatMap((piece) => foldWords(piece).map(() => isInCapitals(piece)));

/** The last word of a text, when it is one of capitals and digits. */
const LAST_WORD = /(?:^|[^A-Za-z0-9])([A-Z0-9]{2,6})$/;

/** The code at the end of a category's name, its qualities apart: `⭐ EXAMPLE FR`, `Example (IT) HD`. */
export function lastCodeOf<Code>(
  name: string,
  words: readonly string[],
  rules: CategoryCodes<Code>,
): CategoryCodesFound<Code> | undefined {
  const { anywhere, qualities, besideSpace, afterLowerCase } = rules;
  let end = name.length;
  for (let at = words.length - 1, k = 0; at > 0 && k <= MAX_QUALITIES; at -= 1, k += 1) {
    // The tables first: most names end with a word of neither.
    const key = words[at] as string;
    const code = anywhere.get(key);
    const isQuality = qualities.has(key);
    if (code === undefined && !isQuality) return undefined;
    while (end > 0 && rules.ornament.test(name.charAt(end - 1))) end -= 1;
    const word = LAST_WORD.exec(name.slice(Math.max(0, end - 8), end))?.[1];
    if (word === undefined || word.toLowerCase() !== key) return undefined;
    end -= word.length;
    if (isQuality) continue;

    // `EXAMPLE FR • NL`, `EXAMPLE FR HD NL`: the codes before it count too.
    const capitals = capitalsOf(name, rules);
    const codes = [code as Code];
    const places = [at];
    for (let back = at - 1, skipped = 0; back >= 0 && skipped <= MAX_QUALITIES; back -= 1) {
      const other = capitals[back] ? anywhere.get(words[back] as string) : undefined;
      if (other !== undefined) {
        codes.push(other);
        places.push(back);
        skipped = 0;
      } else if (qualities.has(words[back] as string)) skipped += 1;
      else break;
    }

    // What is just before: enough of it, however long the name.
    const before = name.slice(Math.max(0, end - 24), end);
    /** `Example IT`, `EXAMPLE FR IT`; not `WATCH IT`. */
    const isNoWord = !capitals[at - 1] || besideSpace.has(words[at - 1] as string);
    const isCode = rules.joined.test(before)
      ? codes.length > 1
      : rules.opener.test(before) ||
        (/\s$/.test(before) && (besideSpace.has(key) || (afterLowerCase.has(key) && isNoWord)));
    return isCode ? { codes: codes.reverse(), at: places.reverse(), kindAt: [] } : undefined;
  }
  return undefined;
}

/** The codes that `isWanted`, anywhere in the name: the last ones, and those that nothing else is written as. */
export function codesAmong<Code>(
  name: string,
  words: readonly string[],
  rules: CategoryCodes<Code>,
  isWanted: (code: Code, at: number) => boolean,
): CategoryCodesFound<Code> | undefined {
  const found = new Map<number, Code>();
  const capitals = capitalsOf(name, rules);
  words.forEach((word, at) => {
    const code = capitals[at] ? rules.clear.get(word) : undefined;
    if (code !== undefined) found.set(at, code);
  });
  const last = lastCodeOf(name, words, rules);
  last?.codes.forEach((code, k) => found.set(last.at[k] as number, code));
  const wanted = [...found].filter(([at, code]) => isWanted(code, at));
  if (wanted.length === 0) return undefined;
  return { codes: wanted.map(([, code]) => code), at: wanted.map(([at]) => at), kindAt: [] };
}
