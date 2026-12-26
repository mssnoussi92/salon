// The names of Salon's own categories of Live TV (US-72; ADR-0024 §1, §2) in the interface's language,
// from the codes that the model keeps: "Arabic · Sport", and under it a country. For every look.
import type { CountryId, SalonCategory } from '@salon/core/domain';
import type { MessageKey, Translator } from '../../i18n/types.ts';

type ThemeKey = MessageKey & `live.salon.theme.${string}`;

/**
 * An entry's name, or a country's under it. `inRail`: among the others, where a country is its own name
 * alone. Elsewhere, as over the channels, it is said whole.
 */
export const salonName =
  ({ group, about }: SalonCategory, country?: CountryId) =>
  (t: Translator['t'], inRail: boolean): string => {
    if (country !== undefined && inRail) return t(`live.salon.country.${country}`);
    // Live TV's themes alone have words here: an ID of another kind never comes to this screen.
    const theme = t(`live.salon.theme.${String(about)}` as ThemeKey);
    const language = inRail && group === 'unsaid' ? 'unsaid.short' : group;
    const whole = language === 'all' ? theme : `${t(`live.salon.group.${language}`)} · ${theme}`;
    return country === undefined ? whole : `${whole} · ${t(`live.salon.country.${country}`)}`;
  };
