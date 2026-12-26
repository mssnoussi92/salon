// Send to TV (US-05b; UI-19) in a real Chromium with the real stylesheets, on every screen of 05 §3 it has (the
// TV receives), in both languages and 35 % longer: the code's six places on one line, the accounts to tick,
// and the new account's form. Placeholders only.
import { page as browser } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import {
  expectKeysWhole,
  expectNothingSideways,
  SCREENS,
  type Words,
} from '../../shell/layout.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { fakeSendDeps, startSend, stopSend, view } from './send-test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(() => {
  stopSend();
  window.scrollTo(0, 0);
});

const WORDS: readonly Words[] = ['fr-FR', 'en-GB', 'pseudo'];

for (const [mode, width, height] of SCREENS) {
  if (mode === 'tv') continue;
  for (const locale of WORDS) {
    describe(`${mode} ${locale} ${String(width)}×${String(height)}`, () => {
      it('the code and the accounts', async () => {
        await browser.viewport(width, height);
        const s = await startSend(
          fakeSendDeps([view(1, { nickname: 'Living room account with a long name' }), view(2)]),
          '/send?code=482913',
          { uiMode: mode, locale },
        );
        await atRest();
        expect(s.boxes()).toBe('482913');
        const places = [
          ...(s.codeInput().parentElement?.querySelectorAll('span[aria-hidden="true"]') ?? []),
        ].map((place) => place.getBoundingClientRect());
        expect(new Set(places.map(({ top }) => Math.round(top))).size).toBe(1);
        expectNothingSideways();
        if (locale !== 'pseudo') expectKeysWhole();
      });

      it('a new account', async () => {
        await browser.viewport(width, height);
        await startSend(fakeSendDeps([]), '/send?code=482913', { uiMode: mode, locale });
        await atRest();
        expectNothingSideways();
        if (locale !== 'pseudo') expectKeysWhole();
      });
    });
  }
}
