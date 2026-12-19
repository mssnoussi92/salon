// Plurals for catalogue messages (UI-03; PRD US-61 AC3, 02 §5.8; 04 §3.1): each language's CLDR
// rules through `Intl.PluralRules` (Chromium 63, iOS 13), so French uses the singular for 0 and 1
// ("0 film, 1 film, 2 films"). An engine without the language's data gets the same rules by hand.
import { intlSupports } from './intl.ts';
import { INTL_TAGS, type Locale } from './locale.ts';
import { formatNumber } from './numbers.ts';

/**
 * A message's forms by CLDR plural category; `other` is required and covers any form left out
 * (French `many`, "1 000 000 de films", is in newer CLDR data only). A `#` in a form is replaced
 * by the number written in the language ("1 240 films"), so a form can't contain a literal `#`.
 */
export interface PluralForms {
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

type Rule = (n: number) => Intl.LDMLPluralRule;

/** CLDR's cardinal rules for our two languages: English `one` is exactly 1, French `one` is 0 ≤ n < 2. */
const FALLBACK_RULES: Readonly<Record<Locale, Rule>> = {
  en: (n) => (Math.abs(n) === 1 ? 'one' : 'other'),
  fr: (n) => (Math.abs(n) < 2 ? 'one' : 'other'),
};

const rules = new Map<Locale, Rule>();

function ruleFor(locale: Locale): Rule {
  let rule = rules.get(locale);
  if (rule === undefined) {
    const tag = INTL_TAGS[locale];
    if (intlSupports('PluralRules', tag)) {
      const intl = new Intl.PluralRules(tag);
      rule = (n) => intl.select(n);
    } else {
      rule = FALLBACK_RULES[locale];
    }
    rules.set(locale, rule);
  }
  return rule;
}

/**
 * The form of `forms` for `n` in `locale`. Catalogue messages call it with their own language:
 * `'time.hours': (n: number) => plural('fr', n, { one: '# heure', other: '# heures' })`.
 */
export function plural(locale: Locale, n: number, forms: PluralForms): string {
  const text = forms[ruleFor(locale)(n)] ?? forms.other;
  return text.indexOf('#') === -1 ? text : text.split('#').join(formatNumber(locale, n));
}
