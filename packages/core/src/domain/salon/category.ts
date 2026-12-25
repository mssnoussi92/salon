// One of Salon's own categories, by its ID (US-72; ADR-0024 §1): a kind, a group, and a theme or a year.
// Apart from types.ts because the setting `smart.categories` keeps such IDs, and types.ts needs the
// genres of the file that has that setting.
import { CATALOGUE_KINDS, type CatalogueKind } from '../catalogue.ts';
import { SALON_GROUPS, THEME_IDS, type FilmYear, type SalonGroup, type ThemeId } from './about.ts';

/**
 * `live/ar/sport`, `movie/all/2026`, `movie/fr/2025`, `live/all/adult`: kept in settings and in the
 * focus memory, so never renamed. An Arab country has none: it is a row under the open entry (OD-30).
 */
export type SalonCategoryId = `${CatalogueKind}/${SalonGroup}/${ThemeId | FilmYear}`;

export interface SalonCategory {
  readonly id: SalonCategoryId;
  readonly kind: CatalogueKind;
  readonly group: SalonGroup;
  readonly about: ThemeId | FilmYear;
}

/** Which list the sections open with: Salon's, or the providers' as before US-72. */
export const SALON_VIEWS = ['salon', 'provider'] as const;
export type SalonView = (typeof SALON_VIEWS)[number];

export const salonCategory = (
  kind: CatalogueKind,
  group: SalonGroup,
  about: ThemeId | FilmYear,
): SalonCategory => ({ id: `${kind}/${group}/${about}`, kind, group, about });

const YEAR = /^[12][0-9]{3}$/;

/** The category that an ID from a store or a route names; undefined: it names none that we have. */
export function salonCategoryOf(id: string): SalonCategory | undefined {
  const [kindOf, groupOf, aboutOf = '', ...rest] = id.split('/');
  const kind = CATALOGUE_KINDS.find((one) => one === kindOf);
  const group = SALON_GROUPS.find((one) => one === groupOf);
  const about =
    kind === 'movie' && YEAR.test(aboutOf)
      ? Number(aboutOf)
      : THEME_IDS.find((one) => one === aboutOf);
  if (kind === undefined || group === undefined || about === undefined || rest.length > 0) {
    return undefined;
  }
  return salonCategory(kind, group, about);
}
