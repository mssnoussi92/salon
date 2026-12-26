// The names of Salon's own categories (US-72; ADR-0024 §1, §2) in the interface's language, from the codes
// that the model keeps: "Arabic · Sport", "Films 2026", and under an entry a country. For every look.
import type { CountryId, SalonCategory, ThemeId } from '@salon/core/domain';
import type { MessageKey, Translator } from '../../i18n/types.ts';

type ThemeKey = MessageKey & `live.salon.theme.${string}`;

/** The themes that films and series have alone, or by another word than channels. */
const OF_TITLES: Readonly<Partial<Record<ThemeId, MessageKey & `browse.s${string}`>>> = {
  new: 'browse.salon.theme.new',
  general: 'browse.salon.theme.general',
  ramadan: 'browse.salon.theme.ramadan',
  action: 'browse.salon.theme.action',
  comedy: 'browse.salon.theme.comedy',
  drama: 'browse.salon.theme.drama',
  crime: 'browse.salon.theme.crime',
  horror: 'browse.salon.theme.horror',
  'science-fiction': 'browse.salon.theme.science-fiction',
  platform: 'browse.salon.theme.platform',
  saga: 'browse.salon.theme.saga',
  uhd: 'browse.salon.theme.uhd',
  shows: 'browse.salon.theme.shows',
  dubbed: 'browse.salon.theme.dubbed',
  top: 'browse.smart.movies.top',
};

/** Each kind's themes alone come here with it (`THEMES_OF`). */
function aboutName(t: Translator['t'], { kind, about }: SalonCategory): string {
  if (typeof about === 'number') return t('browse.salon.year', String(about));
  const ofTitles = kind === 'live' ? undefined : OF_TITLES[about];
  return t(ofTitles ?? (`live.salon.theme.${about}` as ThemeKey));
}

/**
 * An entry's name, or a country's under it. `inRail`: among the others, where a country is its own name
 * alone. Elsewhere, as over the channels, it is said whole.
 */
export const salonName =
  (category: SalonCategory, country?: CountryId) =>
  (t: Translator['t'], inRail: boolean): string => {
    if (country !== undefined && inRail) return t(`live.salon.country.${country}`);
    const { group } = category;
    const theme = aboutName(t, category);
    const language = inRail && group === 'unsaid' ? 'unsaid.short' : group;
    const whole = language === 'all' ? theme : `${t(`live.salon.group.${language}`)} · ${theme}`;
    return country === undefined ? whole : `${whole} · ${t(`live.salon.country.${country}`)}`;
  };
