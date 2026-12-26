// The Accounts manager and an account's Status (US-06, US-50; UI-19) in a real Chromium with the real
// stylesheets, on every screen of 05 §3, in both languages and 35 % longer: nothing goes sideways, the keys'
// words are whole, and every step of the remote stays on screen. Placeholders only.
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
import {
  account,
  DAY,
  fakeAccounts,
  idOf,
  NOW,
  startAccounts,
  startStatus,
  stopAccounts,
  sync,
} from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(() => {
  stopAccounts();
  window.scrollTo(0, 0);
});

/** Six accounts: one in use, one out, one with a long name. */
const saved = () =>
  fakeAccounts([
    account(1, { nickname: 'Living room account with a long name', isActive: true }),
    account(2, {
      nickname: 'Old',
      status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - 3 * DAY },
      countdown: { band: 'expired', minutesLeft: 0 },
    }),
    ...[3, 4, 5, 6].map((n) => account(n)),
  ]);

const WORDS: readonly Words[] = ['fr-FR', 'en-GB', 'pseudo'];

for (const [mode, width, height] of SCREENS) {
  for (const locale of WORDS) {
    describe(`${mode} ${locale} ${String(width)}×${String(height)}`, () => {
      it('Accounts: every row and every key whole, each step on screen', async () => {
        await browser.viewport(width, height);
        const s = await startAccounts(saved(), { uiMode: mode, locale });
        await atRest();
        expectNothingSideways();
        if (locale !== 'pseudo') expectKeysWhole();
        if (mode === 'touch') return;
        expect(s.focused()).toBe('list');
        expectFocusShown(mode);
        const stops = await walk(s, 'down', mode);
        expect(stops[stops.length - 1]).toBe('remove-all');
        await walk(s, 'up', mode);
        expect(s.focused()).toBe('add');
      });

      it('Status: every line and Check now', async () => {
        await browser.viewport(width, height);
        const s = await startStatus(saved(), idOf(1), { uiMode: mode, locale });
        await atRest();
        expectNothingSideways();
        if (locale !== 'pseudo') expectKeysWhole();
        if (mode === 'touch') return;
        expect(s.focused()).toBe('check-now');
        expectFocusShown(mode);
        // The title is on the table, whole.
        const title = document.querySelector('main h1')?.getBoundingClientRect().top ?? 0;
        const table = document.querySelector('main')?.getBoundingClientRect().top ?? 0;
        expect(title).toBeGreaterThanOrEqual(table);
      });
    });
  }
}

it('Rename at 344 px: the field is as wide as its sheet, never wider (#96)', async () => {
  await browser.viewport(344, 882);
  const s = await startAccounts(saved(), { uiMode: 'touch', locale: 'fr-FR' });
  await atRest();
  sync(() => s.rows()[0]?.click());
  sync(() => s.button('Renommer', s.dialog() ?? document).click());
  await atRest();
  const dialog = s.dialog();
  const field = dialog?.querySelector('input')?.parentElement;
  if (dialog === null || field === null || field === undefined) throw new Error('no field');
  const box = field.getBoundingClientRect();
  const save = s.button('Enregistrer', dialog).getBoundingClientRect();
  expect(box.width).toBeGreaterThan(200);
  expect(box.left).toBeGreaterThanOrEqual(16);
  expect(Math.abs(window.innerWidth - box.right - box.left)).toBeLessThanOrEqual(1);
  expect(box.right).toBeGreaterThanOrEqual(save.right - 0.5);
  expectNothingSideways();
});
