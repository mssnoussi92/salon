// The names of Salon's own categories (US-72; ADR-0024 §1, §2) in the interface's language, from the codes
// that the model keeps: "Arabic · Sport", "Films 2026", and under an entry a country, or a genre under a
// year. For every look.
import type { Narrowing } from '@salon/core/app';
import type { SalonCategory, ThemeId } from '@salon/core/domain';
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
  'science-fiction': 'browse.salon.theme.scifi',
  platform: 'browse.salon.theme.platform',
  saga: 'browse.salon.theme.saga',
  uhd: 'browse.salon.theme.uhd',
  shows: 'browse.salon.theme.shows',
  dubbed: 'browse.salon.theme.dubbed',
  top: 'browse.smart.movies.top',
};

/** The rows under an entry that have a name of ours. */
export type NamedRow = Extract<Narrowing, { readonly by: 'country' | 'theme' }>;

/** Each kind's themes alone come here with it (`THEMES_OF`). */
export function themeName(t: Translator['t'], kind: SalonCategory['kind'], about: ThemeId): string {
  const ofTitles = kind === 'live' ? undefined : OF_TITLES[about];
  return t(ofTitles ?? (`live.salon.theme.${about}` as ThemeKey));
}

/** An entry's name in a list that says its language over the first of them. */
export const shortName =
  (category: SalonCategory) =>
  (t: Translator['t']): string =>
    category.kind !== 'live' && category.about === 'general'
      ? t('browse.salon.theme.general.short')
      : aboutName(t, category);

const aboutName = (t: Translator['t'], { kind, about }: SalonCategory): string =>
  typeof about === 'number' ? t('browse.salon.year', String(about)) : themeName(t, kind, about);

/**
 * An entry's name, or a row's under it. `inRail`: among the others, where a country or a genre is its own
 * name alone. Elsewhere, as over the channels, it is said whole.
 */
export const salonName =
  (category: SalonCategory, row?: NamedRow) =>
  (t: Translator['t'], inRail: boolean): string => {
    const under =
      row?.by === 'country'
        ? t(`live.salon.country.${row.id}`)
        : row && themeName(t, category.kind, row.id);
    if (under !== undefined && inRail) return under;
    const { group } = category;
    const isAllKinds = inRail && category.kind !== 'live' && category.about === 'general';
    const theme = isAllKinds ? t('browse.salon.theme.general.short') : aboutName(t, category);
    const language = inRail && group === 'unsaid' ? 'unsaid.short' : group;
    const whole = language === 'all' ? theme : `${t(`live.salon.group.${language}`)} · ${theme}`;
    return under === undefined ? whole : `${whole} · ${under}`;
  };
