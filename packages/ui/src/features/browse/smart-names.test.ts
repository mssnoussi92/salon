// The presets' names (US-64 AC2), as the design has them (core/app/smart/DESIGN.md §7; 05 §4.7).
import { PRESET_IDS, type PresetId } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en.ts';
import { fr } from '../../i18n/fr.ts';
import { PRESET_NAMES, PRESET_ROW_NAMES } from './smart-names.ts';

/** On the rail in English and in French, then on Home. */
const NAMES: Readonly<Record<PresetId, readonly [string, string, string, string]>> = {
  'movies-top': ['Top rated', 'Les mieux notés', 'Top-rated films', 'Films les mieux notés'],
  'movies-recent-fr': [
    'Recent films in French',
    'Films récents en français',
    'Recent films in French',
    'Films récents en français',
  ],
  'movies-recent-ar': [
    'Recent films in Arabic',
    'Films récents en arabe',
    'Recent films in Arabic',
    'Films récents en arabe',
  ],
  'movies-recent-en': [
    'Recent films in English',
    'Films récents en anglais',
    'Recent films in English',
    'Films récents en anglais',
  ],
  'movies-dub-ar': [
    'Dubbed into Arabic',
    'Doublés en arabe',
    'Films dubbed into Arabic',
    'Films doublés en arabe',
  ],
  'series-top': ['Top rated', 'Les mieux notées', 'Top-rated series', 'Séries les mieux notées'],
  'series-dub-ar': [
    'Dubbed into Arabic',
    'Doublées en arabe',
    'Series dubbed into Arabic',
    'Séries doublées en arabe',
  ],
};

describe('the presets’ names', () => {
  it.each(PRESET_IDS)('%s, on its rail and on Home, in both languages', (id) => {
    const rail = PRESET_NAMES[id];
    const row = PRESET_ROW_NAMES[id];
    expect([en[rail], fr[rail], en[row], fr[row]]).toEqual(NAMES[id]);
  });
});
