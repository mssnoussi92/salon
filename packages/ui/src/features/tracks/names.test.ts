// How the menus name a track (US-44a; PRD US-44 AC1, AC2; 05 §4.18, §7.6): the three household
// languages in their own language, others from the built-in list, else the stream's label, else
// "Track N"; equal names told apart by their place. With the real catalogues, in both languages.
import type { PlaybackTrack } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { Translator } from '../../i18n/types.ts';
import { trackNames } from './names.ts';

async function words(language: 'en-GB' | 'fr-FR'): Promise<Translator> {
  return (await createI18n({ deviceLanguage: language })).translator.get();
}

const text = (id: string, fields: Partial<PlaybackTrack> = {}): PlaybackTrack => ({
  id,
  kind: 'text',
  ...fields,
});

describe('trackNames', () => {
  it('names French, Arabic and English in their own language, with their lang', async () => {
    const names = trackNames(
      [
        text('a', { lang: 'fre', trackLang: 'fr' }),
        text('b', { lang: 'ara', trackLang: 'ar' }),
        text('c', { lang: 'en', trackLang: 'en' }),
      ],
      await words('fr-FR'),
    );
    expect(names).toEqual([
      { text: 'Français', lang: 'fr' },
      { text: 'العربية', lang: 'ar' },
      { text: 'English', lang: 'en' },
    ]);
  });

  it('names other languages from the built-in list, by 639-1 or 639-2 code, in the interface language', async () => {
    const list = [
      text('a', { lang: 'ger' }),
      text('b', { lang: 'tr-TR' }),
      text('c', { lang: 'SPA' }),
    ];
    expect(trackNames(list, await words('en-GB')).map((n) => n.text)).toEqual([
      'German',
      'Turkish',
      'Spanish',
    ]);
    expect(trackNames(list, await words('fr-FR')).map((n) => n.text)).toEqual([
      'Allemand',
      'Turc',
      'Espagnol',
    ]);
    // Not one of the three: no `lang`, the interface reads it.
    expect(trackNames(list, await words('en-GB'))[0]?.lang).toBeUndefined();
  });

  it('falls back to the stream’s own label, then to "Track N"', async () => {
    const names = trackNames(
      [
        text('a', { lang: 'xx', label: '  Director’s commentary ' }),
        text('b', { label: '   ' }),
        text('c'),
      ],
      await words('en-GB'),
    );
    expect(names.map((n) => n.text)).toEqual(['Director’s commentary', 'Track 2', 'Track 3']);
  });

  it('tells two tracks with the same name apart by their place', async () => {
    const names = trackNames(
      [
        text('a', { lang: 'ar', trackLang: 'ar' }),
        text('b', { lang: 'fr', trackLang: 'fr' }),
        text('c', { lang: 'ara', trackLang: 'ar', label: 'SDH' }),
      ],
      await words('en-GB'),
    );
    expect(names.map((n) => n.text)).toEqual([
      'العربية · Track 1',
      'Français',
      'العربية · Track 3',
    ]);
    expect(names[2]?.lang).toBe('ar');
  });

  it('gives nothing for an empty list', async () => {
    expect(trackNames([], await words('en-GB'))).toEqual([]);
  });
});
