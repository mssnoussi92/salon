// The account check card (US-04; 05 §4.2 S03, §4.14.1, §5.4) in the real shell and focus engine,
// with a stand-in session: what the provider said (AC1), the nickname, Save account and the next
// screen (AC7), Back and Edit details to the form with its values, Try again on the card, Save
// anyway (AC4), the expired date (AC3), the m3u8 warning (AC6), a failed save, TV, desktop and
// touch, English and French. The failures' words and actions per code: account-form.test.tsx.
// Placeholders only: provider.example, USER / PASS.
import { appError, type AccountStatus } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { en as catalogue } from '../../i18n/en.ts';
import { createTranslator } from '../../i18n/translator.ts';
import type { AccountSwitcher, SwitcherOpening } from '../../shell/types.ts';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { allowsHls } from './check-card.tsx';
import { maskUser } from './mask.ts';
import {
  deferred,
  fakeSession,
  field,
  fillAndSubmit,
  HOME_HEADING,
  MASKED_HOST,
  NICKNAME,
  SAVE_ACCOUNT,
  SERVER,
  settle,
  startForm,
  STATUS,
  stopForms,
  sync,
  type,
  type FakeSession,
  type FormHarness,
} from './account-form-test-support.tsx';
import { WELCOME_PATH } from './index.ts';
import { onboardingEn as en } from './messages.en.ts';
import { onboardingFr as fr } from './messages.fr.ts';
import type { CheckResult, SaveResult } from './types.ts';

afterEach(stopForms);

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Dates, times and durations as the English interface writes them, in this device's time zone. */
const { format } = createTranslator('en', catalogue);

/** The card's facts as label → value, in order. */
function facts(h: FormHarness): readonly (readonly [string, string])[] {
  return Array.from(h.host.querySelectorAll('dl > div'), (line) => [
    line.querySelector('dt')?.textContent ?? '',
    line.querySelector('dd')?.textContent ?? '',
  ]);
}

/** The card's chips above the facts. */
const chips = (h: FormHarness): readonly string[] =>
  Array.from(h.host.querySelector('dl')?.previousElementSibling?.children ?? [], (chip) =>
    (chip.textContent ?? '').trim(),
  );

/** The form filled and checked, the card showing what `answer` says. */
async function card(
  options: {
    readonly answer?: (session: FakeSession) => CheckResult;
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly root?: string;
    readonly locale?: 'en-GB' | 'fr-FR';
  } = {},
): Promise<FormHarness> {
  const session = fakeSession(null);
  if (options.answer !== undefined) session.check.mockResolvedValue(options.answer(session));
  const h = await startForm({
    session,
    uiMode: options.uiMode ?? 'tv',
    ...(options.root === undefined ? {} : { root: options.root }),
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  });
  if (options.locale === 'fr-FR') {
    await fillAndSubmit(h, {
      server: 'Adresse du serveur',
      username: 'Identifiant',
      password: 'Mot de passe',
      submit: fr['onboarding.form.submit'],
    });
  } else {
    await fillAndSubmit(h);
  }
  return h;
}

const status = (more: Partial<AccountStatus>): AccountStatus => ({ ...STATUS, ...more });

describe('what the provider said (US-04 AC1; 05 §4.2 S03)', () => {
  it('TV: ‹ Back, "Account check", the status, trial, expiry with its countdown, screens, formats, server and user; the nickname; Save account focused', async () => {
    const h = await card();
    const at = STATUS.expiresAt ?? 0;
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(chips(h)).toEqual(['Active', en['onboarding.card.trial']]);
    expect(facts(h)).toEqual([
      // The countdown within 7 days is the header's chip after the date (05 §2.3).
      ['Expires', `${format.date(at)}, ${format.time(at)}${format.duration(at)}`],
      ['Screens', '1 at a time, as the account reports'],
      ['Formats', 'm3u8, ts'],
      ['Server', MASKED_HOST],
      ['User', 'US•••'],
    ]);
    expect(field(h, en['onboarding.card.nickname']).value).toBe(NICKNAME);
    expect(h.focused()).toBe('save');
    expect(h.button(SAVE_ACCOUNT)).toBeDefined();
    expect(h.button('Edit details')).toBeDefined();
    // 05 P8: never the whole user name, never the password, never the whole host.
    expect(h.text()).not.toMatch(/USER|PASS|provider\.example/);
    // The form's fields are gone; nothing is saved yet.
    expect(h.host.querySelector('input[type="password"]')).toBeNull();
    expect(h.session.save).not.toHaveBeenCalled();
  });

  it('the focus map (05 §5.4): Up from the actions to the nickname, then ‹ Back; Right to Edit details', async () => {
    const h = await card();
    h.press('right');
    expect(h.focused()).toBe('edit');
    h.press('left');
    h.press('up');
    expect(h.focused()).toBe('nickname');
    h.press('up');
    expect(h.focused()).toBe('check-back');
    h.press('down');
    h.press('down');
    expect(h.focused()).toBe('save');
  });

  it('no expiry; a date more than a week away with the time left in words; no row when the provider didn’t say', async () => {
    const never = await card({ answer: (s) => s.checked(status({ expiresAt: null })) });
    expect(facts(never)[0]).toEqual(['Expires', 'No expiry']);
    stopForms();
    const at = 31 * DAY + 2 * 60 * MINUTE;
    const later = await card({ answer: (s) => s.checked(status({ expiresAt: at })) });
    expect(facts(later)[0]).toEqual([
      'Expires',
      `${format.date(at)}, ${format.time(at)} · in ${format.duration(at)}`,
    ]);
    expect(format.duration(at)).toBe('31\u00a0d 2\u00a0h');
    stopForms();
    const unknown = await card({
      answer: (s) =>
        s.checked({ state: 'active', checkedAt: 0, allowedFormats: [], isTrial: false }),
    });
    expect(facts(unknown).map(([name]) => name)).toEqual(['Server', 'User']);
    expect(chips(unknown)).toEqual(['Active']);
  });

  it('a status Salon doesn’t know shows the provider’s own word (05 §2.3)', async () => {
    const h = await card({
      answer: (s) => s.checked(status({ state: 'unknown', rawState: 'Pending' })),
    });
    expect(chips(h)[0]).toBe('Pending');
  });

  it('speaks French', async () => {
    const h = await card({ locale: 'fr-FR' });
    expect(h.heading()).toBe(fr['onboarding.card.title']);
    expect(chips(h)).toEqual(['Actif', fr['onboarding.card.trial']]);
    expect(facts(h).map(([name]) => name)).toEqual([
      fr['onboarding.card.expires'],
      fr['onboarding.card.screens'],
      fr['onboarding.card.formats'],
      fr['onboarding.card.server'],
      fr['onboarding.card.user'],
    ]);
    expect(facts(h)[1]?.[1]).toBe('1 à la fois, selon le compte');
    expect(h.button(fr['onboarding.card.save'])).toBeDefined();
    expect(h.button('Modifier les informations')).toBeDefined();
  });
});

describe('Save account and the next screen (US-04 AC1, AC7)', () => {
  it('saves under the nickname as typed, then Home', async () => {
    const h = await card();
    type(h, en['onboarding.card.nickname'], '  Living room  ');
    sync(() => h.button(SAVE_ACCOUNT).click());
    await settle();
    expect(h.session.save).toHaveBeenCalledWith('Living room', false);
    expect(h.heading()).toBe(HOME_HEADING);
  });

  it('an empty nickname: Save account is disabled and says why; nothing is saved', async () => {
    const h = await card();
    type(h, en['onboarding.card.nickname'], '   ');
    expect(h.button(SAVE_ACCOUNT).getAttribute('aria-disabled')).toBe('true');
    expect(h.text()).toContain(en['onboarding.card.nickname.missing']);
    sync(() => h.button(SAVE_ACCOUNT).click());
    await settle();
    expect(h.session.save).not.toHaveBeenCalled();
  });

  it('desktop: Enter in the nickname saves, as a web form does', async () => {
    const h = await card({ uiMode: 'desktop' });
    sync(() => field(h, en['onboarding.card.nickname']).focus());
    h.ok();
    await settle();
    expect(h.session.save).toHaveBeenCalledWith(NICKNAME, false);
    expect(h.heading()).toBe(HOME_HEADING);
  });

  it('TV: OK edits the nickname; Enter/Done goes to Save account without saving', async () => {
    const h = await card();
    h.press('up');
    h.ok();
    expect(document.activeElement).toBe(field(h, en['onboarding.card.nickname']));
    h.ok();
    expect(h.focused()).toBe('save');
    expect(h.session.save).not.toHaveBeenCalled();
  });

  it('while it saves: "Saving the account…", one press, and Back waits', async () => {
    const answer = deferred<SaveResult>();
    const session = fakeSession(null);
    session.save.mockReturnValue(answer.promise);
    const h = await startForm({ session, uiMode: 'tv' });
    await fillAndSubmit(h);
    h.ok();
    expect(h.text()).toContain(en['onboarding.card.saving']);
    expect(h.button(SAVE_ACCOUNT).getAttribute('aria-busy')).toBe('true');
    h.ok();
    h.press('back');
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(session.save).toHaveBeenCalledOnce();
    session.active.set(null);
    answer.resolve({ kind: 'saved' });
    await settle();
    expect(h.heading()).toBe(HOME_HEADING);
  });

  it('a failed save shows its message under the buttons; Try again saves again', async () => {
    const session = fakeSession(null);
    session.save.mockResolvedValueOnce({
      kind: 'failed',
      error: appError('STORAGE_FULL', 'save-account'),
    });
    const h = await startForm({ session, uiMode: 'tv' });
    await fillAndSubmit(h);
    h.ok();
    await settle();
    const words = wordsFor(appError('STORAGE_FULL', 'save-account'), { tv: true });
    expect(h.text()).toContain(words.title);
    expect(h.focused()).toBe('save-retry');
    // The card stays: its details and the nickname are still there.
    expect(field(h, en['onboarding.card.nickname']).value).toBe(NICKNAME);
    h.ok();
    await settle();
    expect(session.save).toHaveBeenCalledTimes(2);
    expect(h.heading()).toBe(HOME_HEADING);
  });
});

describe('Back to the form (05 §5.4 "Back to the form, values kept")', () => {
  it('the Back key and ‹ Back bring the form back as typed, on Check account; Edit details on the server', async () => {
    const h = await card();
    h.press('back');
    expect(h.heading()).toBe(en['onboarding.form.title']);
    expect(h.focused()).toBe('submit');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('PASS');
    h.ok();
    await settle();
    expect(h.heading()).toBe(en['onboarding.card.title']);
    sync(() => h.button(en['onboarding.form.back']).click());
    expect(h.focused()).toBe('submit');
    h.ok();
    await settle();
    sync(() => h.button('Edit details').click());
    expect(h.focused()).toBe('server');
    expect(h.session.check).toHaveBeenCalledTimes(3);
    expect(h.session.save).not.toHaveBeenCalled();
  });

  it('the Back key closes the nickname’s keyboard first, then goes back to the form', async () => {
    const h = await card();
    h.press('up');
    h.ok();
    expect(document.activeElement).toBe(field(h, en['onboarding.card.nickname']));
    h.press('back');
    expect(h.heading()).toBe(en['onboarding.card.title']);
    h.press('back');
    expect(h.heading()).toBe(en['onboarding.form.title']);
  });

  it('touch: the card takes the welcome’s whole column; Back gives the name, About and the disclaimer back', async () => {
    const h = await card({ uiMode: 'touch', root: WELCOME_PATH });
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(h.text()).not.toContain(en['onboarding.welcome.rights']);
    expect(() => h.button(en['onboarding.welcome.about'])).toThrow();
    sync(() => h.button(en['onboarding.form.back']).click());
    expect(h.heading()).toBe(en['onboarding.form.title.welcome']);
    expect(h.text()).toContain(en['onboarding.welcome.rights']);
    expect(h.button(en['onboarding.welcome.about'])).toBeDefined();
    expect(field(h, 'Password').value).toBe('PASS');
  });
});

describe('the check’s message on the card (US-04 AC2–AC5; 05 §4.14.1)', () => {
  it('AC4: provider not reachable offers Try again (focused), Save anyway and Edit details; Save anyway saves it unchecked', async () => {
    const error = appError('PROVIDER_UNREACHABLE', 'check-account');
    const h = await card({ answer: (s) => s.failed(error, { unchecked: true }) });
    const panel = h.host.querySelector('[role="alert"]');
    const shown = Array.from(panel?.querySelectorAll('button') ?? [], (b) => b.textContent);
    expect(shown).toEqual([
      labelFor('retry'),
      labelFor('save-anyway'),
      labelFor('edit-details'),
      'Details',
    ]);
    expect(h.focused()).toBe('retry');
    h.press('right');
    expect(h.focused()).toBe('save-anyway');
    h.ok();
    await settle();
    // Unchecked, under the pre-filled nickname: checked again at its first use (AC4).
    expect(h.session.save).toHaveBeenCalledWith(NICKNAME, true);
    expect(h.heading()).toBe(HOME_HEADING);
  });

  it('AC3: an expired account says when it expired, and isn’t saved', async () => {
    const expiresAt = -2 * DAY;
    const error = appError('ACCOUNT_EXPIRED', 'check-account');
    const h = await card({
      answer: (s) => s.failed(error, { status: status({ state: 'expired', expiresAt }) }),
    });
    const words = wordsFor(error, { tv: true, expiresAt });
    expect(words.sentence).toBe(`This account expired on ${format.dateTime(expiresAt)}.`);
    expect(h.text()).toContain(words.sentence);
    expect(() => h.button(labelFor('save-anyway'))).toThrow();
    expect(h.session.save).not.toHaveBeenCalled();
  });

  it('US-07: a refused or expired check offers Switch account when a saved account is Active; it opens the switcher over the card', async () => {
    const canSwitch = writable(true);
    const openings: SwitcherOpening[] = [];
    const switcher: AccountSwitcher = {
      canSwitch,
      open: (_ctx, opening) => void openings.push(opening),
    };
    const refused = appError('AUTH_REFUSED', 'check-account');
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.failed(refused));
    const h = await startForm({ session, uiMode: 'tv', switcher });
    await fillAndSubmit(h);
    const panel = (): string[] =>
      Array.from(
        h.host.querySelectorAll('[role="alert"] button'),
        (button) => button.textContent ?? '',
      );
    expect(panel()).toContain(labelFor('switch-account'));
    sync(() => h.button(labelFor('switch-account')).click());
    expect(openings).toEqual([{ from: 'screen' }]);
    // No saved account Active any more (refused, expired, deleted): no Switch account.
    sync(() => canSwitch.set(false));
    expect(panel()).not.toContain(labelFor('switch-account'));
  });

  it('US-07: a shell without an account switcher offers no Switch account', async () => {
    const expired = appError('ACCOUNT_EXPIRED', 'check-account');
    const h = await card({ answer: (s) => s.failed(expired) });
    expect(() => h.button(labelFor('switch-account'))).toThrow();
  });

  it('Try again runs on the card: "Checking the account…", the focus on ‹ Back; Back stops it and returns to the form', async () => {
    const error = appError('PROVIDER_DOWN', 'check-account', { httpStatus: 521 });
    const session = fakeSession(null);
    session.check.mockResolvedValueOnce(session.failed(error));
    const again = deferred<CheckResult>();
    session.check.mockReturnValueOnce(again.promise);
    const h = await startForm({ session, uiMode: 'tv' });
    await fillAndSubmit(h);
    h.ok();
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(h.text()).toContain(en['onboarding.form.checking']);
    expect(h.focused()).toBe('check-back');
    const signal = session.check.mock.calls[1]?.[1];
    h.press('back');
    expect(signal?.aborted).toBe(true);
    expect(h.heading()).toBe(en['onboarding.form.title']);
    // A late answer changes nothing.
    again.resolve(session.checked());
    await settle();
    expect(h.heading()).toBe(en['onboarding.form.title']);
  });
});

describe('AC6: no m3u8 in the allowed formats', () => {
  it('warns that Live TV may not play, and the main button reads Save anyway', async () => {
    const h = await card({ answer: (s) => s.checked(status({ allowedFormats: ['ts'] })) });
    expect(h.text()).toContain(en['onboarding.card.hls']);
    expect(h.focused()).toBe('save');
    sync(() => h.button(labelFor('save-anyway')).click());
    await settle();
    expect(h.session.save).toHaveBeenCalledWith(NICKNAME, false);
  });

  it('no warning when m3u8 is there, or when the provider lists no formats', () => {
    expect(allowsHls(status({ allowedFormats: ['m3u8', 'ts'] }))).toBe(true);
    expect(allowsHls(status({ allowedFormats: [] }))).toBe(true);
    expect(allowsHls({ state: 'active', checkedAt: 0 })).toBe(true);
    expect(allowsHls(status({ allowedFormats: ['ts', 'rtmp'] }))).toBe(false);
  });
});

describe('the user name partly hidden (05 P8)', () => {
  it('keeps two characters, one of a short name, none of a single character', () => {
    expect(maskUser('USER')).toBe('US•••');
    expect(maskUser(' USER ')).toBe('US•••');
    expect(maskUser('abc')).toBe('a•••');
    expect(maskUser('x')).toBe('•••');
    expect(maskUser('')).toBe('•••');
    expect(maskUser('😀😀😀😀')).toBe('😀😀•••');
  });
});
