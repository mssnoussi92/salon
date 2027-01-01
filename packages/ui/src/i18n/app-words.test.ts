// The Android app's own words (AND-03): a person in the app has no browser and no page to load again. Each
// is beside the web's in its catalogue, and the build keeps one (../assets.d.ts).
import { expect, it, vi } from 'vitest';
import { en } from './en.ts';
import { fr } from './fr.ts';

// Read as the catalogues load, so before them.
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));

const WEB_ONLY = /\bbrowser|navigateur|\breload|recharge[rz]\b|rechargement|this page|cette page/i;

/** The web's words that nobody meets in the app. */
const NOT_MET = new Set([
  // A new version, or a part of one that is gone from the server: the app's page is in the APK, whole.
  'shell.update.reload',
  'shell.update.sentence',
  'onboarding.form.paste.unread',
  // The browser's own Back: the app's is a message.
  'diagnostics.key.popstate',
  // Here a browser is meant.
  'server.address.hint',
]);

it.each([
  ['English', en],
  ['French', fr],
])('%s names no browser and no page to reload', (_language, catalogue) => {
  const errors = (['check', 'panel', 'play'] as const).map((place) => ({
    place,
    tv: true,
    live: false,
  }));
  const said = Object.entries(catalogue as unknown as Record<string, unknown>).flatMap(
    ([key, value]) => {
      if (typeof value === 'string') return [[key, value]];
      if (!key.startsWith('errors.') || typeof value !== 'function') return [];
      const text = value as (facts: unknown) => string;
      return errors.map((facts) => [key, text(facts)]);
    },
  );
  const wrong = said.filter(([key = '', text = '']) => WEB_ONLY.test(text) && !NOT_MET.has(key));
  expect(wrong).toEqual([]);
});

it('French keeps its narrow no-break spaces (05 §7.6)', () => {
  const wrong = Object.entries(fr).filter(
    ([, text]) => typeof text === 'string' && /[^\u202f][?!:;]/.test(text),
  );
  expect(wrong).toEqual([]);
});
