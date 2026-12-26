// Welcome, the account form and the check card (US-01, US-05; UI-19) in a real Chromium with the real
// stylesheets, on every screen of 05 §3, in both languages and 35 % longer. Placeholders only: provider.example,
// USER / PASS.
import { writable } from '@salon/core/ports';
import { page as browser } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import {
  expectFocusShown,
  expectKeysWhole,
  expectNothingSideways,
  SCREENS,
  walk,
  type Words,
} from '../../shell/layout.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { fillAndSubmit, FR_LABELS, startForm, stopForms } from './account-form-test-support.tsx';
import { startWelcome, stopWelcomes } from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(() => {
  stopWelcomes();
  stopForms();
  document.documentElement.removeAttribute('data-ui');
  window.scrollTo(0, 0);
});

/** Touch: the first page has nothing to go back to. */
function expectNoBack(): void {
  expect(document.querySelector('header button')).toBeNull();
}

/** TV and laptop: the wall's words stand whole over the table's edge, never under it. */
function expectWallClear(mode: 'tv' | 'desktop'): void {
  expectFocusShown(mode);
  expect(document.querySelector('[data-top]')?.getAttribute('data-top')).toBe('768');
  const edge = document.querySelector('main')?.getBoundingClientRect().top ?? 0;
  for (const words of document.querySelectorAll('[data-top] p')) {
    expect(words.getBoundingClientRect().bottom, words.textContent ?? '').toBeLessThan(edge);
    expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth + 1);
  }
}

const WORDS: readonly Words[] = ['fr-FR', 'en-GB', 'pseudo'];

for (const [mode, width, height] of SCREENS) {
  for (const locale of WORDS) {
    describe(`${mode} ${locale} ${String(width)}×${String(height)}`, () => {
      for (const silent of [false, true]) {
        it(`the welcome${silent ? ', the home server not answering' : ''}`, async () => {
          await browser.viewport(width, height);
          document.documentElement.setAttribute('data-ui', mode);
          await startWelcome({
            uiMode: mode,
            locale,
            receive: writable(!silent),
            server: { silent: writable(silent), ask: () => Promise.resolve() },
          });
          await atRest();
          expectNothingSideways();
          if (locale !== 'pseudo') expectKeysWhole();
          if (mode === 'touch') expectNoBack();
          else expectWallClear(mode);
        });
      }

      it('the form: each step on screen', async () => {
        await browser.viewport(width, height);
        document.documentElement.setAttribute('data-ui', mode);
        const s = await startForm({ uiMode: mode, locale, receive: writable(true) });
        await atRest();
        expectNothingSideways();
        if (locale !== 'pseudo') expectKeysWhole();
        if (mode === 'touch') return;
        expect((await walk(s, 'down', mode)).length).toBeGreaterThan(3);
      });

      // The labels are read in words: the longer catalogue keeps none of them.
      if (locale !== 'pseudo') {
        it('the check card', async () => {
          await browser.viewport(width, height);
          document.documentElement.setAttribute('data-ui', mode);
          const s = await startForm({ uiMode: mode, locale });
          await fillAndSubmit(s, locale === 'fr-FR' ? FR_LABELS : undefined);
          await atRest();
          expectNothingSideways();
          expectKeysWhole();
          if (mode !== 'touch') expectFocusShown(mode);
          expect(document.body.textContent).not.toMatch(/PASS|provider\.example/);
        });
      }
    });
  }
}
