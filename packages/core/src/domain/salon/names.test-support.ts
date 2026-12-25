// Invented names in the shapes that providers use, with what the reader says of each (US-72; ADR-0024
// §3, §4). They are plain words put together: no real category (ADR-0001).
import type { CatalogueKind } from '../catalogue.ts';
import type { CountryId, PlatformId, SalonGroup, ThemeId } from './types.ts';

export interface NameCase {
  readonly kind: CatalogueKind;
  readonly name: string;
  readonly groups: readonly SalonGroup[];
  readonly themes: readonly ThemeId[];
  readonly years?: readonly number[];
  readonly countries?: readonly CountryId[];
  readonly platforms?: readonly PlatformId[];
}

const one = (
  kind: CatalogueKind,
  name: string,
  group: SalonGroup | readonly SalonGroup[],
  theme: ThemeId | readonly ThemeId[],
  more: Pick<NameCase, 'years' | 'countries' | 'platforms'> = {},
): NameCase => ({
  kind,
  name,
  groups: typeof group === 'string' ? [group] : group,
  themes: typeof theme === 'string' ? [theme] : theme,
  ...more,
});

/** Read with the language rules of today's `main` (v1). */
export const NAMES: readonly NameCase[] = [
  // A code, a separator, a theme.
  one('live', 'FR | SPORT', 'fr', 'sport'),
  one('live', 'AR: أخبار', 'ar', 'news'),
  one('live', 'EN - Kids', 'en', 'kids'),
  one('movie', 'FR | ACTION', 'fr', 'action'),
  one('movie', '|EN| HORROR', 'en', 'horror'),
  one('series', 'FR | COMÉDIES', 'fr', 'comedy'),
  // A language and nothing else.
  one('movie', 'FR | FILMS', 'fr', 'general'),
  one('movie', 'أفلام عربية', 'ar', 'general'),
  one('series', 'Arabic Series', 'ar', 'general'),
  one('live', 'France', 'fr', 'general'),
  one('live', 'UK | HD', 'en', 'general'),
  // Words of two languages, for one thing.
  one('movie', 'French Comedies | كوميديا فرنسية', 'fr', 'comedy'),
  one('live', 'Arabic Sports | رياضة عربية', 'ar', 'sport'),
  one('movie', 'Arabic Plays | مسرحيات عربية', 'ar', 'music'),
  // Countries.
  one('live', 'Tunisia تونس', 'ar', 'general', { countries: ['tn'] }),
  one('live', 'TN | Infos', 'ar', 'news', { countries: ['tn'] }),
  one('live', 'مصر - دراما', 'ar', 'cinema', { countries: ['eg'] }),
  one('series', 'مسلسلات خليجية', 'ar', 'general', { countries: ['gulf'] }),
  one('series', 'Egyptian Ramadan 2026', 'ar', 'ramadan', { years: [2026], countries: ['eg'] }),
  // Years.
  one('movie', 'FR | FILMS 2026', 'fr', 'general', { years: [2026] }),
  one('movie', 'EN | NEW RELEASES 2025-2026', 'en', 'new', { years: [2025, 2026] }),
  // Two themes, one theme said twice.
  one('live', 'FR | Infos & Sport', 'fr', ['news', 'sport']),
  one('movie', 'FR | Action 4K', 'fr', ['action', 'uhd']),
  one('movie', 'EN | Crime & Thrillers', 'en', 'crime'),
  one('movie', 'EN | Drama, Romance', 'en', 'drama'),
  // Subtitled, dubbed.
  one('movie', 'Foreign Action [مترجم]', 'sub', 'action'),
  one('series', 'Turkish Series [مترجم]', 'sub', 'general'),
  one('series', 'Cartoons [مدبلج]', 'ar', ['kids', 'dubbed']),
  one('movie', 'FR | VOSTFR', ['fr', 'sub'], 'general'),
  // No language: the largest shape left unread on real lists.
  one('movie', 'ACTION', 'unsaid', 'action'),
  one('movie', 'Family & Animation', 'unsaid', 'kids'),
  one('live', 'SPORTS HD', 'unsaid', 'sport'),
  one('series', 'Documentaries', 'unsaid', 'documentary'),
  // Adult: that and nothing else, not even its year.
  one('movie', 'FR | ADULT 2026', 'fr', 'adult'),
  // Unknown words: `other`, never lost.
  one('movie', 'EXAMPLE+', 'unsaid', 'other'),
  one('movie', 'FR | EXAMPLE PLUS', 'fr', 'other'),
  one('live', '★☆★ EXAMPLE ★☆★', 'unsaid', 'other'),
  // Decorated, in capitals, numbered.
  one('live', '★☆★ FRANCE ★☆★', 'fr', 'general'),
  one('live', 'FR | SPORT 2 FHD', 'fr', 'sport'),
  one('live', '#### PPV EVENTS ####', 'unsaid', 'events'),
  // The rest of the themes, once each.
  one('live', 'FR | Généralistes', 'fr', 'general'),
  one('live', 'EN | Documentary', 'en', 'documentary'),
  one('live', 'أغاني عربية', 'ar', 'music'),
  one('movie', 'EN | Collections', 'en', 'saga'),
  one('movie', 'FR | Concerts et spectacles', 'fr', 'music'),
  one('movie', 'EN | Football', 'en', 'sport'),
  one('movie', 'Arabic Religious', 'ar', 'religion'),
  one('movie', 'EN | Sci-Fi & Fantasy', 'en', 'science-fiction'),
  one('series', 'FR | Émissions', 'fr', 'shows'),
  one('series', 'EN | TV SHOWS', 'en', 'general'),
  // What the first count over real names asked for (AM-53). Words that say nothing:
  one('live', 'FR | VIP RAW', 'fr', 'general'),
  one('live', 'FR | HD ⁶⁰ᶠᵖˢ', 'fr', 'general'),
  one('live', 'UK | Cable Network', 'en', 'general'),
  one('live', 'FR | PLAY VIP', 'fr', 'general'),
  one('movie', 'FR | ᴰᵒˡᵇʸ ⱽᶦˢᶦᵒⁿ', 'fr', 'general'),
  one('series', 'SRS | Multilanguage', 'unsaid', 'general'),
  one('movie', 'Foreign Films [مترجم]', 'sub', 'general'),
  // Sport by its leagues and its broadcasters.
  one('live', 'EN | Premier League', 'en', 'sport'),
  one('live', 'NBA & NFL', 'unsaid', 'sport'),
  one('live', 'IT | Serie A', 'other', 'sport'),
  one('live', 'AR | beIN HD', 'ar', 'sport'),
  one('live', 'AR | beIN Movies', 'ar', 'cinema'),
  one('live', 'AR | الكرة سبورت', 'ar', 'sport'),
  one('movie', 'EN | UFC', 'en', 'sport'),
  // Platforms: which one, and what goes first.
  one('movie', 'FR | NETFLIX', 'fr', 'platform', { platforms: ['netflix'] }),
  one('series', 'AR | نتفليكس', 'ar', 'platform', { platforms: ['netflix'] }),
  one('series', 'EN | Disney+ & Hulu', 'en', 'platform', { platforms: ['disney', 'hulu'] }),
  one('series', 'EN | PRIME ORIGINALS', 'en', 'platform', { platforms: ['prime'] }),
  one('movie', 'AR | الأفلام الأصلية', 'ar', 'platform'),
  one('movie', 'FR | Netflix Action', 'fr', 'action'),
  one('movie', 'FR | Netflix ⁴ᴷ', 'fr', ['platform', 'uhd'], { platforms: ['netflix'] }),
  one('movie', 'EN | HBO MAX 2026', 'en', 'platform', { years: [2026], platforms: ['max'] }),
  one('live', 'FR | NETFLIX', 'fr', 'general'),
  // New arrivals, collections, 4K.
  one('movie', 'AR | أفلام يعرض الآن', 'ar', 'new'),
  one('series', 'AR | المضافة حديثا', 'ar', 'new'),
  one('movie', 'FR | Dernières sorties', 'fr', 'new'),
  one('movie', 'FR | Classiques de Noël', 'fr', 'saga'),
  one('movie', 'AR | أفلام قديمة', 'ar', 'saga'),
  one('movie', 'EN | Marvel & DC', 'en', 'saga'),
  one('movie', 'AR | أفلام فائقة الوضوح', 'ar', 'uhd'),
  one('movie', 'EN | MOVIES ³⁸⁴⁰ᴾ', 'en', 'uhd'),
  // Nobody's word: an actor, a group of channels under its broadcaster's name.
  one('movie', 'AR | أفلام زوربلاكس', 'ar', 'other'),
  one('live', 'AR | قنوات زوربلاكس', 'ar', 'other'),
  // Outside the household's languages: here only when it shows them.
  one('live', 'DE | Sport', 'other', 'sport'),
  one('movie', 'Hindi Movies', 'other', 'general'),
];

/**
 * The same, in the shapes that `CORE-18c` teaches the language rules. The reader's test takes them as
 * soon as those rules are there (version 2).
 */
export const NAMES_AFTER_CORE_18C: readonly NameCase[] = [
  one('live', 'FR • CINEMA', 'fr', 'cinema'),
  one('live', 'AR NEWS', 'ar', 'news'),
  one('movie', 'VOD | FR - ACTION', 'fr', 'action'),
  one('series', 'SRS | FR - DRAMA', 'fr', 'drama'),
  one('live', 'EU | FR | SPORT', 'fr', 'sport'),
  one('live', '[EN] Kids', 'en', 'kids'),
  one('live', 'EGY • أخبار', 'ar', 'news', { countries: ['eg'] }),
  // Arabic letters say Arabic; before, these two said no language.
  one('live', 'القرآن الكريم', 'ar', 'religion'),
  one('movie', 'أفلام ٢٠٢٤', 'ar', 'general', { years: [2024] }),
];
