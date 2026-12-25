// The header's sections (UI-07; 05 UX-5, §5.1; 03 §3.6): the five tabs of v0.1 as data, in their
// order, and the routes that keep every tab working before its feature plugs in. A feature takes a
// tab by registering the section's path itself, top-level, with `section` (packages/ui/DESIGN.md
// §2); a tab no feature has taken opens the "coming soon" screen, never a dead end (05 P6).
import type { MessageKey } from '../../i18n/types.ts';
import type { IconName } from '../../icons/index.ts';
import type { RouteDef, TopSection } from '../types.ts';

export interface SectionDef {
  readonly id: TopSection;
  /** The section's own screen: `/live` (03 §3.6). */
  readonly path: string;
  /** The tab's words; buttons and tabs never truncate (05 §7.6). */
  readonly label: MessageKey;
  readonly icon: IconName;
  /** At the far inline end of the TV tab band, apart from the four content tabs (05 §4.5 wireframes). */
  readonly apart?: boolean;
}

/** A section whose tab is always there, with a "coming soon" screen until its feature plugs in. */
type FixedSection = SectionDef & { readonly id: Exclude<TopSection, 'search'> };

/** v0.1's tabs, in order (05 UX-5): the TV's, and the others' beside {@link SEARCH_SECTION}. */
export const TOP_SECTIONS: readonly FixedSection[] = [
  { id: 'home', path: '/home', label: 'header.tab.home', icon: 'home' },
  { id: 'live', path: '/live', label: 'header.tab.live', icon: 'live-tv' },
  { id: 'movies', path: '/movies', label: 'header.tab.movies', icon: 'film' },
  { id: 'series', path: '/series', label: 'header.tab.series', icon: 'series' },
  {
    id: 'settings',
    path: '/settings',
    label: 'header.tab.settings',
    icon: 'settings',
    apart: true,
  },
];

/**
 * Search (US-37): before Home on the laptop, the fifth tab on touch, and only where its route is
 * registered ({@link hasSearch}). The TV waits for a way to type with its remote (UV-4, UI-10).
 */
export const SEARCH_SECTION: SectionDef = {
  id: 'search',
  path: '/search',
  label: 'header.tab.search',
  icon: 'search',
};

/** The section's definition; every `TopSection` has one. */
export function sectionDef(id: TopSection): SectionDef {
  const found = [...TOP_SECTIONS, SEARCH_SECTION].find((section) => section.id === id);
  if (found === undefined) throw new Error(`No header section "${id}"`);
  return found;
}

/** `/live/` and `#/live` are `/live`: what a route's pattern is compared with. */
const bare = (pattern: string): string => {
  const path = pattern.startsWith('#') ? pattern.slice(1) : pattern;
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
};

/** A feature took Search: a page that keeps no account has none, and then no tab says so. */
export const hasSearch = (routes: readonly RouteDef[]): boolean =>
  routes.some((route) => bare(route.pattern) === SEARCH_SECTION.path);

/**
 * The routes a header adds: one per section whose path no feature registered, top-level and in
 * its section, opening `fallback(section)` (the "coming soon" screen, a lazy chunk).
 */
export function sectionFallbacks(
  routes: readonly RouteDef[],
  fallback: (section: FixedSection['id']) => RouteDef['load'],
): RouteDef[] {
  const taken = new Set(routes.map((route) => bare(route.pattern)));
  return TOP_SECTIONS.filter((section) => !taken.has(section.path)).map((section) => ({
    pattern: section.path,
    topLevel: true,
    section: section.id,
    load: fallback(section.id),
  }));
}
