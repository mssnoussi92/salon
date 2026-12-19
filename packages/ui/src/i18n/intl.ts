// Which `Intl` services this engine has, per language (UI-03; PRD US-61 AC3, I18N-04).
// Checked on the Chromium 79 snapshot (2026-12-08): DateTimeFormat, NumberFormat, PluralRules and
// RelativeTimeFormat exist with `en-GB` and `fr` data; DisplayNames, Segmenter and DurationFormat
// don't, so nothing here uses them (durations come from the catalogue, 05 §7.6). Whether the LG
// browser and the CHiQ WebView carry French data is UNVERIFIED (05 §7.6, G0b): where an engine
// lacks a language, `supportedLocalesOf` leaves it out and the catalogue's fallback is used.

/** The `Intl` services the formatters use; every one is in Chromium 79 and iOS 16. */
type IntlService = 'DateTimeFormat' | 'NumberFormat' | 'PluralRules' | 'RelativeTimeFormat';

/** What is read of `Intl`: each service's constructor, if the engine has it. */
type IntlServices = Partial<
  Record<IntlService, { supportedLocalesOf(locales: readonly string[]): string[] }>
>;

/**
 * True when the engine has `Intl[service]` with its own data for `tag`. A missing language would
 * otherwise fall back silently to the engine's default language, mixing English into French text.
 */
export function intlSupports(
  service: IntlService,
  tag: string,
  intl: IntlServices = typeof Intl === 'object' ? Intl : {},
): boolean {
  const available = intl[service];
  return available !== undefined && available.supportedLocalesOf([tag]).length > 0;
}
