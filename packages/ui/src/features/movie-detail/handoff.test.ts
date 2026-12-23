// What a detail page shows of the list's item and the details' summary (US-27, US-33, US-29b): the
// list's fields, the details' for the gaps, and one title, name and year that belong together.
// Made-up names only.
import { itemTitleOf } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { completed } from './handoff.ts';
import { chosenFilm } from './test-support.tsx';

const noYear = { year: undefined as never };
const list = chosenFilm('1', {
  name: 'Umbrella Court 2021',
  title: 'Umbrella Court 2021',
  ...noYear,
});

describe('completed', () => {
  it('either alone while the other isn’t known', () => {
    expect(completed(null, undefined)).toBeNull();
    expect(completed(list, undefined)).toBe(list);
    expect(completed(null, list)).toBe(list);
  });

  it('the list’s fields, the details’ for what it lacks', () => {
    const given = chosenFilm('1', { rating: 7.2, image: undefined as never });
    const details = chosenFilm('1', { rating: 6, image: 'http://images.example/big.jpg' });
    expect(completed(given, details)).toEqual({ ...given, image: 'http://images.example/big.jpg' });
  });

  it('a year only the details know: their title with it, so it shows once (OD-19)', () => {
    const details = chosenFilm('1', { name: 'Umbrella Court 2021', title: 'Umbrella Court' });
    expect(completed(list, details)).toMatchObject({
      name: 'Umbrella Court 2021',
      title: 'Umbrella Court',
      year: 2021,
    });
  });

  it('the same year: the title and the raw name of the details, together', () => {
    const given = chosenFilm('1', { name: 'Umbrella Court', title: 'Umbrella Court' });
    const details = chosenFilm('1', { name: 'FR - Umbrella Court [4K]', title: 'Umbrella Court' });
    expect(completed(given, details)?.name).toBe('FR - Umbrella Court [4K]');
  });

  // A provider may name a film shorter in its details than in its list.
  it.each([
    ['Umbrella Court [مترجم] MULTI', 'Umbrella Court'],
    ['Umbrella Court [مترجم]', 'Umbrella Court MULTI'],
    ['TR - Umbrella Court', 'Umbrella Court'],
    ['Umbrella Court 4K', 'Umbrella Court (2021)'],
  ])('details that lack a mark or a tag of the list’s name: %s stays, not %s', (name, less) => {
    const given = chosenFilm('1', { name, title: 'Umbrella Court' });
    const details = chosenFilm('1', { name: less, title: 'Umbrella Court' });
    expect(completed(given, details)).toMatchObject({ name, title: 'Umbrella Court', year: 2021 });
  });

  it.each(['Umbrella Court 2021 [مترجم]', 'Umbrella Court MULTI 2021'])(
    'the same with a year only the details know: %s, and the year once (OD-19)',
    (name) => {
      const given = chosenFilm('1', { name, title: itemTitleOf(name).title, ...noYear });
      const details = chosenFilm('1', { name: 'Umbrella Court', title: 'Umbrella Court' });
      expect(completed(given, details)).toMatchObject({
        name,
        title: 'Umbrella Court',
        year: 2021,
      });
    },
  );

  it.each([
    ['FR - Umbrella Court [Multi]', 'FR - Umbrella Court (2021) MULTI [مترجم] 4K'],
    ['Umbrella Court (2021)', 'Umbrella Court'],
  ])('details that lack none: %s gives way to %s', (listed, name) => {
    const given = chosenFilm('1', { name: listed, title: 'Umbrella Court' });
    const details = chosenFilm('1', { name, title: 'Umbrella Court' });
    expect(completed(given, details)?.name).toBe(name);
  });

  it('another year, or none in the details: the list keeps its own three', () => {
    const given = chosenFilm('1', { name: 'Umbrella Court 2021', title: 'Umbrella Court' });
    // Beside 2020 the details' cleaner left "2021" in the title.
    const other = chosenFilm('1', {
      name: 'Umbrella Court 2021',
      title: 'Umbrella Court 2021',
      year: 2020,
    });
    expect(completed(given, other)).toMatchObject({ title: 'Umbrella Court', year: 2021 });
    expect(completed(given, { ...other, ...noYear })).toMatchObject({
      title: 'Umbrella Court',
      year: 2021,
    });
  });

  it('details with no name: the list’s title and name', () => {
    const details = chosenFilm('1', { name: '', title: '' });
    expect(completed(list, details)).toMatchObject({
      name: 'Umbrella Court 2021',
      title: 'Umbrella Court 2021',
    });
  });
});
