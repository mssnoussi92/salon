// The short words of the TV's wall (UI-16): a length, the first genres, a line of what is known.
import { createI18n } from '../../i18n/create-i18n.ts';
import { expect, it } from 'vitest';
import { chosenFilm } from './test-support.tsx';
import { genresOf, lineOf, pictureOf, shortLength, yieldingLine } from './wall-words.tsx';

it('a length in a line where every letter counts', async () => {
  const i18n = await createI18n({ deviceLanguage: 'en-GB' });
  const { format } = i18n.translator.get();
  expect(shortLength(108 * 60_000, { format })).toBe('1 h 48');
  expect(shortLength(125 * 60_000, { format })).toBe('2 h 05');
  expect(shortLength(120 * 60_000, { format })).toBe(format.duration(120 * 60_000));
  expect(shortLength(52 * 60_000, { format })).toBe(format.duration(52 * 60_000));
});

it('the first genres, whatever the provider puts between them', () => {
  expect(genresOf('Drama, Comedy / Adventure', 2)).toBe('Drama, Comedy');
  expect(genresOf('Drama|Comedy', 1)).toBe('Drama');
});

it('only what is known', () => {
  expect(lineOf(undefined, '2021', undefined, 'rated 7')).toBe('2021, rated 7');
});

it('a line whose middle gives way: each part has its own comma; a plain line without a middle', () => {
  expect(yieldingLine(['2021', undefined], ['Drama', 'rated 7'], ['Main'])).toEqual({
    before: '2021',
    gives: [', Drama', ', rated 7'],
    after: ', Main',
  });
  expect(yieldingLine([undefined], ['Drama'], ['Main'])).toEqual({
    before: '',
    gives: ['Drama'],
    after: ', Main',
  });
  expect(yieldingLine(['2021'], ['Drama'], [undefined])).toMatchObject({ after: '' });
  expect(yieldingLine([undefined], ['Drama'], [undefined])).toBe('Drama');
  expect(yieldingLine(['2021'], [undefined], ['Main'])).toBe('2021, Main');
});

it('the window: the backdrop, else the poster, else the ornament', () => {
  const film = chosenFilm('1');
  expect(pictureOf(film, 'b').kind).toBe('backdrop');
  expect(pictureOf(film, undefined).kind).toBe('poster');
  expect(pictureOf({ ...film, image: undefined as never }, undefined).kind).toBe('ornament');
});
