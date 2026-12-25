// Back in a section on the TV (J4; 05 §5.2 row 7): where it climbs to the top line and where it goes on.
import { describe, expect, it } from 'vitest';
import { backClimbs } from './back-climbs.ts';

const grid = {
  mode: 'tv',
  section: 'movies',
  focused: 's3/grid',
  topLine: 'header',
} as const;

describe('Back below the top line', () => {
  it.each(['live', 'movies', 'series'])('climbs in %s', (section) => {
    expect(backClimbs({ ...grid, section })).toBe(true);
  });

  it("climbs from the wall's own keys too", () => {
    expect(backClimbs({ ...grid, focused: 's3/wall/sort' })).toBe(true);
  });

  it.each([
    ['the focus is on a section of the top line: Home', { focused: 'header/tab.movies' }],
    ['the focus is on the accounts: Home', { focused: 'header/account' }],
    ['Home goes to its first card (row 10)', { section: 'home' }],
    ['Settings goes from pane to sections (row 6)', { section: 'settings' }],
    ['a page one level down is left (row 8)', { section: null }],
    ['the laptop goes to its first item (row 7b)', { mode: 'desktop' as const }],
    ['touch has no top line', { mode: 'touch' as const }],
    ['nothing is focused yet: a section still loading', { focused: undefined }],
  ])('goes on: %s', (_, change) => {
    expect(backClimbs({ ...grid, ...change })).toBe(false);
  });
});
