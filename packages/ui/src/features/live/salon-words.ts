// The names of Salon's own categories of Live TV (US-72; ADR-0024 §1, §2) in the interface's language,
// from the codes that the model keeps: "Arabic · Sport", and under it a country. For every look.
import type { CountryId, SalonCategory, SalonView } from '@salon/core/domain';
import type { MessageKey, Translator } from '../../i18n/types.ts';

/** One of Salon's own entries, or the row that leads to the other list. */
export type SalonName =
  { readonly category: SalonCategory; readonly country?: CountryId } | { readonly to: SalonView };

type ThemeKey = MessageKey & `live.salon.theme.${string}`;

/**
 * `inRail`: where the entry stands among the others, so a country under its entry is its own name alone.
 * Elsewhere, as over the channels, it is said whole.
 */
export function salonName(name: SalonName, t: Translator['t'], inRail: boolean): string {
  if ('to' in name) return t(`live.salon.to.${name.to}`);
  const { category, country } = name;
  if (country !== undefined && inRail) return t(`live.salon.country.${country}`);
  // Live TV's themes alone have words here: an ID of another kind never comes to this screen.
  const theme = t(`live.salon.theme.${String(category.about)}` as ThemeKey);
  const whole =
    category.group === 'all' ? theme : `${t(`live.salon.group.${category.group}`)} · ${theme}`;
  return country === undefined ? whole : `${whole} · ${t(`live.salon.country.${country}`)}`;
}
