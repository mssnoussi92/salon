// Receive from another device in the Android app's phone and tablet (AND-03e; 05 §4.1, §4.3.1), in a real
// Chromium with the real stylesheets: a phone upright and on its side, the Fold's cover screen and the Fold
// open, in both languages and 35 % longer. Placeholders only: made-up nicknames, a `pro•••` host.
import { writable } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page as browser } from 'vitest/browser';
import { addAppLook } from '../../shell/app-look.test-support.ts';
import {
  expectKeysWhole,
  expectNothingSideways,
  SCREENS,
  type Words,
} from '../../shell/layout.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { account, fakeAccounts, startAccounts, stopAccounts } from '../accounts/test-support.tsx';
import { startForm, stopForms } from '../onboarding/account-form-test-support.tsx';
import { startWelcome, stopWelcomes } from '../onboarding/test-support.tsx';
import { row, startReceive, stopReceive, sync } from './receive.test-support.tsx';

// Read as the catalogues load, so before them.
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));
beforeAll(addAppLook);
afterEach(() => {
  stopReceive();
  stopWelcomes();
  stopForms();
  stopAccounts();
  window.scrollTo(0, 0);
});

/** As long as the name that an account gets by itself: its server, partly hidden, and the day. */
const ORDINARY = 'pro••• 2027-01-02';

const WORDS: readonly Words[] = ['fr-FR', 'en-GB', 'pseudo'];

/** The whole box shows: inside the window, and not under the slot that floats over the page's foot. */
function expectSeen(element: Element | null | undefined, what: string): void {
  const box = element?.getBoundingClientRect() ?? new DOMRect(0, -1);
  expect(box.top, what).toBeGreaterThanOrEqual(-0.5);
  expect(box.bottom, what).toBeLessThanOrEqual(window.innerHeight + 0.5);
  const over = document.elementFromPoint((box.left + box.right) / 2, box.bottom - 2);
  expect(element?.contains(over), `${what}, under something`).toBe(true);
}

const paragraph = (text: RegExp): Element | undefined =>
  [...document.querySelectorAll('p')].find((p) => text.test(p.textContent ?? ''));

for (const [, width, height] of SCREENS.filter(([mode]) => mode === 'touch')) {
  const sideways = height < 500;
  const phone = width < 600 || sideways;
  for (const locale of WORDS) {
    const open = async (): Promise<void> => {
      await browser.viewport(width, height);
      document.documentElement.setAttribute('data-ui', 'touch');
    };
    const expectFits = (): void => {
      expectNothingSideways();
      if (locale !== 'pseudo') expectKeysWhole();
    };

    describe(`${locale} ${String(width)}×${String(height)}`, () => {
      it('the code, what to do with it and its time left at once', async () => {
        await open();
        await startReceive({ uiMode: 'touch', locale });
        await atRest();
        expectFits();
        expectSeen(document.querySelector('main h2'), 'what to do');
        expectSeen(paragraph(/^482\s913$/), 'the code');
        const rest = [
          paragraph(/(^|\D)9\s/),
          document.querySelector('[data-focus-id$="/type"]'),
        ] as const;
        // On its side a phone scrolls to them.
        if (sideways) rest[1]?.scrollIntoView({ block: 'end' });
        expectSeen(rest[0], 'the time left');
        expectSeen(rest[1], 'the way out');
      });

      it('a code that came by itself says why, under it', async () => {
        await open();
        const r = await startReceive({ uiMode: 'touch', locale });
        sync(() => r.receiver.state.set({ phase: 'waiting', code: '135790', renewed: true }));
        await atRest();
        expectFits();
        expectSeen(paragraph(/^135\s790$/), 'the code');
        expectSeen(document.querySelector('main h2 ~ p + p'), 'why');
      });

      it.runIf(phone)('no QR code: a phone can’t scan its own screen', async () => {
        await open();
        const r = await startReceive({ uiMode: 'touch', locale });
        await atRest();
        expect(r.host.querySelector('[role="img"]')).toBeNull();
      });

      it.runIf(!phone)('the QR code for another phone, whole and large enough', async () => {
        await open();
        await startReceive({ uiMode: 'touch', locale });
        const qr = (): Element | null => document.querySelector('svg[data-modules]');
        await vi.waitFor(() => {
          expect(qr()).not.toBeNull();
        });
        await atRest();
        expect(qr()?.getBoundingClientRect().width).toBeGreaterThanOrEqual(140);
        expectSeen(qr()?.parentElement, 'the QR code');
      });

      it('the accounts received: Keep under the thumb, those without an answer beside it, the last one reached by scrolling', async () => {
        await open();
        const r = await startReceive({ uiMode: 'touch', locale });
        sync(() =>
          r.receiver.receive([
            row(1, { nickname: ORDINARY }),
            row(2, { nickname: 'Living room backup with a long name' }),
            row(3, { result: 'no-answer' }),
            row(4, { result: 'refused', ticked: false, canKeep: false }),
            ...Array.from({ length: 16 }, (_, i) => row(5 + i)),
          ]),
        );
        await atRest();
        expectFits();
        // A name of an ordinary length is whole, beside the slot of a phone on its side too.
        const name = document.querySelector('main [role="checkbox"] [dir="auto"]');
        expect(name?.textContent).toBe(ORDINARY);
        expect(name?.scrollWidth).toBeLessThanOrEqual((name?.clientWidth ?? 0) + 1);
        const keep = document.querySelector('[data-focus-id$="/slot"]');
        const again = document.querySelector('[data-focus-id$="/checkagain"]');
        // What Keep leaves out, and the key that asks again, stay beside it wherever the page is.
        const expectBeside = (): void => {
          expectSeen(keep, 'Keep');
          expectSeen(again, 'Check again');
          expectSeen(again?.parentElement?.querySelector('p'), 'who got no answer');
        };
        expectBeside();
        const boxes = r.boxes();
        boxes[10]?.scrollIntoView({ block: 'center' });
        await atRest();
        expectSeen(boxes[10], 'a row in the middle');
        expectBeside();
        window.scrollTo(0, document.documentElement.scrollHeight);
        await atRest();
        expectSeen(boxes[boxes.length - 1], 'the last row');
        expectBeside();
      });

      it('Welcome: Receive from another device, and Add an account in the slot', async () => {
        await open();
        await startWelcome({ uiMode: 'touch', locale, receive: writable(true) });
        await atRest();
        expectFits();
        const receive = document.querySelector('[data-focus-id$="/receive"]');
        // On its side, or with the longer words on the Fold's cover screen, it is reached by scrolling.
        if (sideways || locale === 'pseudo') receive?.scrollIntoView({ block: 'center' });
        expectSeen(receive, 'Receive');
        expectSeen(document.querySelector('[data-focus-id$="/slot"]'), 'Add an account');
      });

      it('the add form and Accounts: its key whole', async () => {
        await open();
        await startForm({ uiMode: 'touch', locale, receive: writable(true) });
        await atRest();
        expectFits();
        expectSeen(document.querySelector('[data-focus-id$="/receive"]'), 'Receive');
        stopForms();
        await startAccounts(fakeAccounts([account(1, { isActive: true }), account(2)]), {
          uiMode: 'touch',
          locale,
          receive: writable(true),
          send: { shown: writable(true), path: () => '/send' },
        });
        await open();
        await atRest();
        expectFits();
        expectSeen(document.querySelector('[data-focus-id$="/receive"]'), 'Receive');
      });
    });
  }
}
