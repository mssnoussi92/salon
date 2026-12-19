// Numbers in the interface language (UI-03; PRD US-61 AC3; 05 §7.6): English "1,240", French
// "1 240" with a narrow no-break space. `Intl.NumberFormat` where the engine has the language;
// otherwise the same grouping by hand, so a TV without French data still writes French numbers.
import { intlSupports } from './intl.ts';
import { INTL_TAGS, type Locale } from './locale.ts';

/** Locale data, not words: CLDR's separators for the two languages (narrow no-break space in French). */
const SEPARATORS: Readonly<Record<Locale, { readonly group: string; readonly decimal: string }>> = {
  en: { group: ',', decimal: '.' },
  fr: { group: '\u202f', decimal: ',' },
};

/** One formatter per language for the life of the page: building an `Intl` object is not free on a TV. */
const formatters = new Map<Locale, (n: number) => string>();

/** `n` with grouped thousands and at most three decimals, as `Intl.NumberFormat`'s default. */
export function formatNumber(locale: Locale, n: number): string {
  let format = formatters.get(locale);
  if (format === undefined) {
    const tag = INTL_TAGS[locale];
    if (intlSupports('NumberFormat', tag)) {
      const intl = new Intl.NumberFormat(tag);
      format = (value) => intl.format(value);
    } else {
      const separators = SEPARATORS[locale];
      format = (value) => groupDigits(value, separators.group, separators.decimal);
    }
    formatters.set(locale, format);
  }
  return format(n);
}

function groupDigits(n: number, group: string, decimal: string): string {
  if (!Number.isFinite(n)) return String(n);
  const [whole = '0', fraction = ''] = Math.abs(n).toFixed(3).split('.');
  const digits = fraction.replace(/0+$/, '');
  const sign = n < 0 && (whole !== '0' || digits !== '') ? '-' : '';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return sign + grouped + (digits === '' ? '' : decimal + digits);
}
