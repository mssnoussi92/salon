// The header's sections (UI-07; 05 UX-5; 03 §3.6): the five tabs in order, and the routes that
// keep a tab no feature has taken working ("coming soon", never a dead end).
import { describe, expect, it } from 'vitest';
import type { RouteDef, ScreenModule, TopSection } from '../types.ts';
import { hasSearch, sectionDef, sectionFallbacks, TOP_SECTIONS } from './sections.ts';

const load = (): Promise<ScreenModule> => Promise.reject(new Error('not loaded here'));

describe('the sections', () => {
  it('are v0.1’s five, in the tabs’ order, Settings apart at the end', () => {
    expect(TOP_SECTIONS.map((section) => section.path)).toEqual([
      '/home',
      '/live',
      '/movies',
      '/series',
      '/settings',
    ]);
    expect(TOP_SECTIONS.filter((section) => section.apart === true).map((s) => s.id)).toEqual([
      'settings',
    ]);
    expect(sectionDef('series')).toMatchObject({ label: 'header.tab.series', icon: 'series' });
  });

  it('an unknown section is a bug', () => {
    expect(() => sectionDef('radio' as TopSection)).toThrow(/radio/);
  });
});

describe('Search (US-37)', () => {
  it('is no fixed tab: it has one where a feature registered its path, and no "coming soon"', () => {
    expect(TOP_SECTIONS.map(({ id }) => id)).not.toContain('search');
    expect(sectionDef('search')).toMatchObject({ path: '/search', icon: 'search' });
    expect(hasSearch([{ pattern: '/home', load }])).toBe(false);
    expect(hasSearch([{ pattern: '#/search/', load }])).toBe(true);
    expect(sectionFallbacks([], () => load).map(({ pattern }) => pattern)).not.toContain('/search');
  });
});

describe('the fallback routes', () => {
  it('cover the sections no feature registered, top-level and in their section', () => {
    const routes: RouteDef[] = [
      { pattern: '/home', topLevel: true, section: 'home', load },
      { pattern: '#/live/', topLevel: true, section: 'live', load },
      { pattern: '/live/c/:catId', section: 'live', load },
    ];
    const asked: TopSection[] = [];
    const fallbacks = sectionFallbacks(routes, (section) => {
      asked.push(section);
      return load;
    });
    expect(
      fallbacks.map(({ pattern, topLevel, section }) => ({ pattern, topLevel, section })),
    ).toEqual([
      { pattern: '/movies', topLevel: true, section: 'movies' },
      { pattern: '/series', topLevel: true, section: 'series' },
      { pattern: '/settings', topLevel: true, section: 'settings' },
    ]);
    expect(asked).toEqual(['movies', 'series', 'settings']);
  });

  it('none when every section has its feature', () => {
    const routes = TOP_SECTIONS.map((section) => ({ pattern: section.path, load }));
    expect(sectionFallbacks(routes, () => load)).toEqual([]);
  });
});
