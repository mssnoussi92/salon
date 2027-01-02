// The check card that asks (AND-03b; 05 §4.2): a saved account of the same server has lost its login, so
// the card has a line, the name's field and two long keys. In a real Chromium with the real stylesheets,
// on every screen of 05 §3: nothing cut, and the safe key has the focus, in sight.
// Placeholders only: provider.example, USER / PASS, a made-up nickname.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addAppLook } from '../../shell/app-look.test-support.ts';
import {
  expectFocusShown,
  expectKeysWhole,
  expectNothingSideways,
  SCREENS,
} from '../../shell/layout.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import {
  fakeSession,
  SERVER,
  settle,
  startForm,
  stopForms,
  sync,
  type,
} from './account-form-test-support.tsx';
import { onboardingFr as fr } from './messages.fr.ts';

beforeAll(addAppLook);
afterEach(() => {
  stopForms();
  document.documentElement.removeAttribute('data-ui');
  window.scrollTo(0, 0);
});

describe('a saved account of that server has lost its login', () => {
  for (const [mode, width, height] of SCREENS) {
    it(`${mode} ${String(width)}×${String(height)}, in French: both keys whole, the new account’s focused`, async () => {
      await page.viewport(width, height);
      document.documentElement.setAttribute('data-ui', mode);
      const session = fakeSession(null);
      session.check.mockResolvedValue(session.replacing({ lost: true }));
      const h = await startForm({ uiMode: mode, session, locale: 'fr-FR' });
      type(h, fr['onboarding.form.server'], SERVER);
      type(h, fr['onboarding.form.username'], 'USER');
      type(h, fr['onboarding.form.password'], 'PASS');
      sync(() => h.button(fr['onboarding.form.submit']).click());
      await settle();
      await atRest();
      expect(document.activeElement?.textContent).toBe(fr['onboarding.host.new']);
      expectFocusShown(mode);
      expectNothingSideways();
      expectKeysWhole();
    });
  }
});
