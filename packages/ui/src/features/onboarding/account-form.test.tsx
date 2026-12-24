// The account form (US-02; 05 §4.2, S02) in the real shell and focus engine, with a stand-in
// session: the page and the welcome's form, the field rules (AC1–AC5), the TV text fields' two
// states and Enter moving on, the focus map (05 §5.4), what is kept for the session, the paste box,
// every outcome of the check in plain words on the check card, and Home after a login. English and
// French. The card's own tests (US-04: its facts, nickname, Save, Save anyway, the warning) are in
// check-card.test.tsx.
import type { ErrorAction } from '@salon/core/app';
import { appError, type ErrorCode } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { createAccountFormModel, missingFields } from './account-form-model.ts';
import {
  ABOUT_HEADING,
  blur,
  deferred,
  fakeSession,
  field,
  fillAndSubmit,
  HOME_HEADING,
  logIn,
  SAVE_ACCOUNT,
  SERVER,
  settle,
  startForm,
  stopForms,
  sync,
  type,
  type FormHarness,
} from './account-form-test-support.tsx';
import { WELCOME_PATH } from './index.ts';
import { onboardingEn as en } from './messages.en.ts';
import { onboardingFr as fr } from './messages.fr.ts';
import type { CheckResult, KeptFields } from './types.ts';

afterEach(stopForms);

/** The `<input>` of the field labelled `label` holds the DOM focus: it is being edited. */
const editing = (h: FormHarness, label: string): boolean =>
  document.activeElement === field(h, label);

describe('the form on its page (05 §4.2 TV wireframe)', () => {
  it('TV: ‹ Back, "Add an account", how the remote types, three fields and no paste box', async () => {
    const h = await startForm({ uiMode: 'tv' });
    expect(h.heading()).toBe(en['onboarding.form.title']);
    expect(h.text()).toContain(en['onboarding.form.lead.tv']);
    expect(h.button(en['onboarding.form.back'])).toBeDefined();
    expect(h.host.querySelector('textarea')).toBeNull();
    expect(h.writes).toEqual(['#/accounts/new']);
    // The field rules (05 §4.2): the URL keyboard, nothing corrected, saved passwords offered.
    const server = field(h, 'Server address');
    expect(server.type).toBe('url');
    expect(server.inputMode).toBe('url');
    expect(server.placeholder).toBe(SERVER);
    // `spellcheck={false}` is a property happy-dom lacks (the kit's own tests say so).
    for (const label of ['Username', 'Password']) {
      expect(field(h, label).getAttribute('autocapitalize')).toBe('off');
      expect(field(h, label).getAttribute('autocorrect')).toBe('off');
    }
    expect(field(h, 'Username').autocomplete).toBe('username');
    expect(field(h, 'Password').autocomplete).toBe('current-password');
    // US-02 AC5: masked, with Show.
    expect(field(h, 'Password').type).toBe('password');
    expect(h.button('Show')).toBeDefined();
  });

  it('the focus starts on the first empty field and every control is reachable (US-02 AC5, 05 §5.4)', async () => {
    const h = await startForm({ uiMode: 'tv' });
    const seen = [h.focused()];
    for (let i = 0; i < 4; i += 1) {
      h.press('down');
      seen.push(h.focused());
    }
    expect(seen).toEqual(['server', 'username', 'password', 'submit', 'submit']);
    // Disabled, still focusable on TV, and it names what is missing (US-02 AC4).
    expect(h.button('Check account').getAttribute('aria-disabled')).toBe('true');
    h.press('up');
    h.press('right');
    expect(h.focused()).toBe('password.show');
    h.press('left');
    h.press('up');
    h.press('up');
    expect(h.focused()).toBe('server');
    // Up from the first field: ‹ Back; Down comes back to the field.
    h.press('up');
    expect(h.focused()).toBe('back');
    h.press('up');
    expect(h.focused()).toBe('back');
    h.press('down');
    expect(h.focused()).toBe('server');
  });

  it('TV text fields: OK edits; Enter/Done opens the next field; after the password, Check account with the keyboard closed (05 §4.2)', async () => {
    const h = await startForm({ uiMode: 'tv' });
    // Focused, not editing: the box holds the DOM focus, so no keyboard opens.
    expect(editing(h, 'Server address')).toBe(false);
    h.ok();
    expect(editing(h, 'Server address')).toBe(true);
    type(h, 'Server address', SERVER);
    h.ok();
    expect(h.focused()).toBe('username');
    expect(editing(h, 'Username')).toBe(true);
    type(h, 'Username', 'USER');
    h.ok();
    expect(h.focused()).toBe('password');
    expect(editing(h, 'Password')).toBe(true);
    type(h, 'Password', 'PASS');
    h.ok();
    expect(h.focused()).toBe('submit');
    expect(document.activeElement?.tagName).toBe('BUTTON');
    // On TV the check waits for OK on Check account.
    expect(h.session.check).not.toHaveBeenCalled();
    h.ok();
    await settle();
    expect(h.session.check).toHaveBeenCalledOnce();
  });

  it('Back closes the keyboard first, then leaves; ‹ Back leaves too (05 §5.2 rows 1, 8)', async () => {
    const h = await startForm({ uiMode: 'tv', root: WELCOME_PATH });
    h.ok();
    await settle();
    expect(h.heading()).toBe(en['onboarding.form.title']);
    h.ok();
    expect(editing(h, 'Server address')).toBe(true);
    h.press('back');
    expect(editing(h, 'Server address')).toBe(false);
    expect(h.focused()).toBe('server');
    expect(h.heading()).toBe(en['onboarding.form.title']);
    h.press('back');
    await settle();
    expect(h.focused()).toBe('add');
    h.ok();
    await settle();
    sync(() => h.button(en['onboarding.form.back']).click());
    await settle();
    expect(h.focused()).toBe('add');
  });

  it('TV: the edited field moves to the top third of the screen, above the keyboard, and back after', async () => {
    const h = await startForm({ uiMode: 'tv' });
    const box = field(h, 'Username').parentElement;
    const lift = h.host.querySelector('main section > div > div');
    if (box === null || !(lift instanceof HTMLElement)) throw new Error('no form');
    box.getBoundingClientRect = () => ({ ...new DOMRect(0, 600, 800, 100), bottom: 700 });
    h.press('down');
    expect(lift.style.transform).toBe('');
    h.ok();
    const expected = Math.ceil(700 - window.innerHeight / 3);
    expect(expected).toBeGreaterThan(0);
    expect(lift.style.transform).toBe(`translateY(-${String(expected)}px)`);
    // Back closes the keyboard: the form comes down again.
    h.press('back');
    expect(lift.style.transform).toBe('');
  });

  it('the phone and desktop page: ‹ Back, the title, the paste box; no lift', async () => {
    const h = await startForm({ uiMode: 'touch' });
    expect(h.heading()).toBe(en['onboarding.form.title']);
    expect(h.text()).toContain(en['onboarding.form.lead']);
    expect(h.host.querySelector('textarea')).not.toBeNull();
    expect(h.text()).toContain(en['onboarding.form.or']);
  });

  it('a UI-mode switch keeps what was typed (US-15 AC4)', async () => {
    const h = await startForm({ uiMode: 'tv' });
    type(h, 'Server address', SERVER);
    type(h, 'Username', 'USER');
    h.choose('desktop');
    expect(h.host.querySelector('textarea')).not.toBeNull();
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
  });
});

describe('the field rules (US-02)', () => {
  it('AC4: Check account is disabled while a field is empty, and names every missing field', async () => {
    const h = await startForm();
    const check = h.button('Check account');
    expect(check.getAttribute('aria-disabled')).toBe('true');
    expect(h.text()).toContain(
      'Fill in the server address, username and password to check the account.',
    );
    type(h, 'Server address', SERVER);
    expect(h.text()).toContain('Fill in the username and password to check the account.');
    type(h, 'Username', 'USER');
    expect(h.text()).toContain('Fill in the password to check the account.');
    sync(() => check.click());
    expect(h.session.check).not.toHaveBeenCalled();
    type(h, 'Password', 'PASS');
    expect(check.hasAttribute('aria-disabled')).toBe(false);
    expect(h.text()).not.toContain('to check the account.');
    sync(() => check.click());
    expect(h.session.check).toHaveBeenCalledOnce();
  });

  it('AC1: the cleaned address replaces what was typed, and the hint says what changed (05 §4.2)', async () => {
    const session = fakeSession(null);
    session.cleanServer.mockReturnValue({
      ok: true,
      server: SERVER,
      changes: ['trimmed', 'scheme-added', 'trailing-slash-removed'],
      https: false,
    });
    const h = await startForm({ session });
    // A url field drops the spaces at its ends itself; the clean-up says so all the same.
    type(h, 'Server address', ' provider.example:8080/ ');
    blur(h, 'Server address');
    expect(session.cleanServer).toHaveBeenCalledWith('provider.example:8080/');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(h.text()).toContain('Removed the spaces, added http:// and removed the trailing /.');
    // Leaving it again changes nothing and keeps the hint; typing takes it away.
    session.cleanServer.mockReturnValue({ ok: true, server: SERVER, changes: [], https: false });
    blur(h, 'Server address');
    expect(h.text()).toContain('Removed the spaces, added http:// and removed the trailing /.');
    type(h, 'Server address', 'http://provider.example');
    expect(h.text()).not.toContain('Removed the spaces');
  });

  it('AC2: a get.php link leaves the server only and fills the username and password', async () => {
    const session = fakeSession(null);
    session.cleanServer.mockReturnValue({
      ok: true,
      server: SERVER,
      changes: ['credentials-removed', 'path-removed'],
      https: false,
      username: 'USER',
      password: 'PASS',
    });
    const h = await startForm({ session });
    type(h, 'Server address', `${SERVER}/get.php?username=USER&password=PASS&type=m3u_plus`);
    blur(h, 'Server address');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('PASS');
    expect(h.text()).toContain(
      'Removed what came after the address. The username and password were filled in from it.',
    );
    expect(h.button('Check account').hasAttribute('aria-disabled')).toBe(false);
  });

  it('AC2: a field already typed is never overwritten by the link', async () => {
    const session = fakeSession(null);
    session.cleanServer.mockReturnValue({
      ok: true,
      server: SERVER,
      changes: ['credentials-removed', 'path-removed'],
      https: false,
      username: 'USER',
      password: 'PASS',
    });
    const h = await startForm({ session, locale: 'fr-FR' });
    type(h, 'Identifiant', 'OTHER');
    type(h, 'Adresse du serveur', `${SERVER}/player_api.php?username=USER&password=PASS`);
    blur(h, 'Adresse du serveur');
    expect(field(h, 'Identifiant').value).toBe('OTHER');
    expect(field(h, 'Mot de passe').value).toBe('PASS');
    expect(h.text()).toContain(
      `Adresse corrigée : fin de l’adresse retirée. Le mot de passe a été rempli à partir de l’adresse.`,
    );
  });

  it('AC3: https:// is kept as typed, with a word on http', async () => {
    const h = await startForm();
    type(h, 'Server address', 'https://provider.example');
    blur(h, 'Server address');
    expect(field(h, 'Server address').value).toBe('https://provider.example');
    expect(h.text()).toContain(en['onboarding.form.server.https']);
  });

  it('a refused address shows under its field with the danger edge; Check account sends nothing (05 §4.14.1)', async () => {
    const session = fakeSession(null);
    session.cleanServer.mockReturnValue({ ok: false, error: 'invalid' });
    const h = await startForm({ session });
    type(h, 'Server address', 'ftp://provider.example');
    blur(h, 'Server address');
    expect(h.text()).toContain(en['onboarding.form.server.invalid']);
    expect(field(h, 'Server address').getAttribute('aria-invalid')).toBe('true');
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    sync(() => h.button('Check account').click());
    expect(session.check).not.toHaveBeenCalled();
    // Typing takes the message away.
    type(h, 'Server address', SERVER);
    expect(field(h, 'Server address').hasAttribute('aria-invalid')).toBe(false);
    session.cleanServer.mockReturnValue({ ok: false, error: 'too-long' });
    blur(h, 'Server address');
    expect(h.text()).toContain(en['onboarding.form.server.toolong']);
  });

  it('values the account split refuses are named under their fields, and the focus goes to the first', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue({
      kind: 'invalid',
      fields: [
        { field: 'username', code: 'invalid' },
        { field: 'password', code: 'too-long' },
      ],
    });
    const h = await startForm({ session, uiMode: 'tv' });
    type(h, 'Server address', SERVER);
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    for (let i = 0; i < 3; i += 1) h.press('down');
    expect(h.focused()).toBe('submit');
    h.ok();
    await settle();
    expect(field(h, 'Username').getAttribute('aria-invalid')).toBe('true');
    expect(h.text()).toContain(en['onboarding.form.invalid']);
    expect(h.text()).toContain(en['onboarding.form.toolong']);
    expect(h.focused()).toBe('username');
    expect(h.heading()).toBe(en['onboarding.form.title']);
  });

  it('desktop: Enter moves on with the caret, and Enter in the password checks once all three are filled', async () => {
    const h = await startForm();
    sync(() => field(h, 'Server address').focus());
    type(h, 'Server address', SERVER);
    h.ok();
    expect(editing(h, 'Username')).toBe(true);
    type(h, 'Username', 'USER');
    h.ok();
    expect(editing(h, 'Password')).toBe(true);
    // Not filled yet: Enter only goes to Check account.
    h.ok();
    expect(h.focused()).toBe('submit');
    expect(h.session.check).not.toHaveBeenCalled();
    sync(() => field(h, 'Password').focus());
    type(h, 'Password', 'PASS');
    h.ok();
    await settle();
    expect(h.session.check).toHaveBeenCalledOnce();
    expect(h.heading()).toBe(en['onboarding.card.title']);
  });
});

describe('the paste box (WSK-01, US-02; US-03’s own tests are in paste.test.tsx)', () => {
  it('a pasted message fills the fields and leaves the box empty', async () => {
    const session = fakeSession(null);
    session.parsePaste.mockReturnValue({ server: SERVER, username: 'USER', password: 'PASS' });
    const h = await startForm({ session });
    expect(h.focused()).toBe('paste');
    const box = h.host.querySelector('textarea');
    if (box === null) throw new Error('no paste box');
    sync(() => {
      box.value = 'Server: provider.example\nPort: 8080\nUser: USER\nPass: PASS';
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    });
    expect(session.parsePaste).toHaveBeenCalledOnce();
    expect(box.value).toBe('');
    expect(field(h, 'Username').value).toBe('USER');
    expect(h.text()).toContain(
      en['onboarding.form.paste.filled'](['server', 'username', 'password'], []),
    );
  });

  it('typed text is read when the box is left; text it doesn’t know stays, with a note', async () => {
    const session = fakeSession(null);
    const h = await startForm({ session });
    const box = h.host.querySelector('textarea');
    if (box === null) throw new Error('no paste box');
    sync(() => {
      box.value = 'hello';
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    });
    expect(session.parsePaste).not.toHaveBeenCalled();
    sync(() => box.dispatchEvent(new Event('blur')));
    expect(session.parsePaste).toHaveBeenCalledWith('hello');
    expect(box.value).toBe('hello');
    expect(h.text()).toContain(en['onboarding.form.paste.unknown']);
  });
});

describe('where the account is kept, and why the welcome’s form opened (WSK-02)', () => {
  it('says the account is saved in this browser', async () => {
    const h = await startForm();
    expect(h.text()).toContain(en['onboarding.form.saved']);
    expect(h.text()).not.toContain(en['onboarding.form.page']);
  });

  it('says the details stay on this page when the browser keeps nothing', async () => {
    const h = await startForm({ session: fakeSession(null, 'page'), locale: 'fr-FR' });
    expect(h.text()).toContain(fr['onboarding.form.page']);
  });

  it('the welcome’s form says why a saved account didn’t open, until a login clears it', async () => {
    const session = fakeSession(null);
    session.problem.set('storage-lost');
    const h = await startForm({ session, root: WELCOME_PATH });
    expect(h.text()).toContain(en['onboarding.welcome.lost']);
    sync(() => session.problem.set('not-opened'));
    expect(h.text()).toContain(en['onboarding.form.notopened']);
    sync(() => session.problem.set(null));
    expect(h.text()).not.toContain(en['onboarding.form.notopened']);
    // A notice, never a focus stop: the form keeps the focus (05 §4.14.1).
    expect(h.focused()).toBe('paste');
  });
});

describe('the check and its card (US-02, US-04; 05 §4.14 words)', () => {
  it('checks, shows the card, saves, then starts again at Home; back at the welcome, nothing typed is kept', async () => {
    const h = await startForm({ root: WELCOME_PATH });
    await fillAndSubmit(h);
    const [fields] = h.session.check.mock.calls[0] ?? [];
    expect(fields).toEqual({ server: SERVER, username: 'USER', password: 'PASS' });
    // Nothing is saved before Save account (US-04 AC1).
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(h.session.save).not.toHaveBeenCalled();
    sync(() => h.button(SAVE_ACCOUNT).click());
    await settle();
    expect(h.session.save).toHaveBeenCalledWith('pro••• 2026-12-10', false);
    expect(h.heading()).toBe(HOME_HEADING);
    expect(h.shell.context.navigation.depth.get()).toBe(1);
    // The credentials are never in the address bar.
    expect(h.writes.join(' ')).not.toMatch(/USER|PASS/);
    // Deleting the last account (the Accounts manager, US-06) starts again at the welcome.
    sync(() => {
      h.session.active.set(null);
      h.shell.context.navigation.reset(WELCOME_PATH);
    });
    await settle();
    expect(h.heading()).toBe(en['onboarding.form.title.welcome']);
    // Nothing typed before the login is kept after it.
    expect(field(h, 'Server address').value).toBe('');
    expect(field(h, 'Username').value).toBe('');
    expect(field(h, 'Password').value).toBe('');
  });

  it('shows "Checking the account…" while the check runs, and one check at a time', async () => {
    const answer = deferred<CheckResult>();
    const session = fakeSession(null);
    session.check.mockReturnValue(answer.promise);
    const h = await startForm({ session });
    await fillAndSubmit(h);
    expect(h.text()).toContain(en['onboarding.form.checking']);
    expect(h.button('Check account').getAttribute('aria-busy')).toBe('true');
    sync(() => h.button('Check account').click());
    expect(session.check).toHaveBeenCalledOnce();
    answer.resolve(session.checked());
    await settle();
    expect(h.heading()).toBe(en['onboarding.card.title']);
  });

  // The account check's actions on the card (US-51a; US-04 AC2–AC5; 05 §4.14.1): a refused,
  // expired or disabled account offers Edit details only; an address that isn't Xtream goes back
  // to its field; anything unanswered offers Try again first. Save anyway: check-card.test.tsx.
  const CODES: readonly (readonly [ErrorCode, readonly ErrorAction[], string])[] = [
    ['AUTH_REFUSED', ['edit-details'], 'username'],
    ['ACCOUNT_EXPIRED', ['edit-details'], 'server'],
    ['ACCOUNT_DISABLED', ['edit-details'], 'server'],
    ['PROVIDER_UNREACHABLE', ['retry', 'edit-details'], 'server'],
    ['PROVIDER_DOWN', ['retry', 'edit-details'], 'server'],
    ['DEVICE_OFFLINE', ['retry', 'edit-details'], 'server'],
    ['NOT_XTREAM', ['edit-address'], 'server'],
    ['STORAGE_FULL', ['retry', 'edit-details'], 'server'],
    ['UNKNOWN', ['retry', 'edit-details'], 'server'],
  ];
  for (const [code, actions, back] of CODES) {
    it(`words ${code} plainly on the card, with ${actions.join(' and ')}; editing goes to the ${back}`, async () => {
      const session = fakeSession(null);
      const error = appError(code, 'check-account', { httpStatus: 401 });
      session.check.mockResolvedValue(session.failed(error));
      const h = await startForm({ session });
      await fillAndSubmit(h);
      expect(h.heading()).toBe(en['onboarding.card.title']);
      const words = wordsFor(error);
      expect(h.text()).toContain(words.title);
      expect(h.text()).toContain(words.sentence);
      // The message instead of the account's details (05 §4.14.1).
      expect(h.text()).not.toContain(en['onboarding.card.nickname']);
      const panel = h.host.querySelector('[role="alert"]');
      const shown = Array.from(panel?.querySelectorAll('button') ?? [], (b) => b.textContent);
      expect(shown).toEqual([...actions.map((a) => labelFor(a)), 'Details']);
      expect(h.focused()).toBe(actions[0]);
      // Try again checks once more, where it's offered (never after a refused login).
      if (actions.includes('retry')) sync(() => h.button(labelFor('retry')).click());
      expect(session.check).toHaveBeenCalledTimes(actions.includes('retry') ? 2 : 1);
      await settle();
      const edit = actions[actions.length - 1] ?? 'edit-details';
      sync(() => h.button(labelFor(edit)).click());
      expect(h.host.querySelector('[role="alert"]')).toBeNull();
      expect(h.focused()).toBe(back);
      // The form is as it was typed (US-04 AC2).
      expect(field(h, 'Password').value).toBe('PASS');
      expect(session.save).not.toHaveBeenCalled();
    });
  }

  it('a second failure starts on its first action again, never on Details (05 §4.14.1)', async () => {
    const session = fakeSession(null);
    session.check
      .mockResolvedValueOnce(session.failed(appError('PROVIDER_UNREACHABLE', 'check-account')))
      .mockResolvedValueOnce(session.failed(appError('PROVIDER_DOWN', 'check-account')));
    const h = await startForm({ session });
    await fillAndSubmit(h);
    h.press('right');
    h.press('right');
    expect(h.focused()).toBe('check-error.details');
    sync(() => h.button(labelFor('retry')).click());
    await settle();
    expect(h.text()).toContain(wordsFor(appError('PROVIDER_DOWN', 'check-account')).title);
    expect(h.focused()).toBe('retry');
  });

  it('speaks French too', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.failed(appError('AUTH_REFUSED', 'check-account')));
    const h = await startForm({ session, locale: 'fr-FR', uiMode: 'tv' });
    expect(h.heading()).toBe(fr['onboarding.form.title']);
    expect(h.text()).toContain(fr['onboarding.form.lead.tv']);
    expect(h.text()).toContain(
      'Indiquez l’adresse du serveur, l’identifiant et le mot de passe pour vérifier le compte.',
    );
    await fillAndSubmit(h, {
      server: 'Adresse du serveur',
      username: 'Identifiant',
      password: 'Mot de passe',
      submit: fr['onboarding.form.submit'],
    });
    expect(h.heading()).toBe(fr['onboarding.card.title']);
    const words = wordsFor(appError('AUTH_REFUSED', 'check-account'), { tv: true }, 'fr');
    expect(h.text()).toContain(words.title);
    expect(h.text()).toContain(words.sentence);
    expect(h.button(labelFor('edit-details', 'fr'))).toBeDefined();
  });
});

describe('the form and the welcome (US-01; 05 §4.1, §5.4)', () => {
  it('the desktop welcome shows the form in place, and a login there opens Home', async () => {
    const h = await startForm({ root: WELCOME_PATH });
    expect(h.writes).toEqual(['#/welcome']);
    expect(h.heading()).toBe(en['onboarding.form.title.welcome']);
    expect(h.text()).toContain(en['onboarding.form.intro']);
    expect(h.text()).toContain(en['onboarding.welcome.rights']);
    expect(h.button(en['onboarding.welcome.about'])).toBeDefined();
    // The welcome is its page: no ‹ Back of the form's own.
    expect(() => h.button(en['onboarding.form.back'])).toThrow();
    expect(h.focused()).toBe('paste');
    await logIn(h);
    expect(h.heading()).toBe(HOME_HEADING);
    expect(h.shell.context.navigation.depth.get()).toBe(1);
  });

  it('About and Back: the server and username are still there, never the password (05 §5.4)', async () => {
    const h = await startForm({ root: WELCOME_PATH });
    type(h, 'Server address', SERVER);
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    sync(() => h.button(en['onboarding.welcome.about']).click());
    await settle();
    expect(h.heading()).toBe(ABOUT_HEADING);
    expect(h.text()).not.toMatch(/USER|PASS/);
    h.press('back');
    await settle();
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('');
  });

  it('TV: Add an account opens the page; what was typed comes back, but the password; the focus on it', async () => {
    const h = await startForm({ uiMode: 'tv', root: WELCOME_PATH });
    expect(h.host.querySelector('input')).toBeNull();
    h.ok();
    await settle();
    expect(h.heading()).toBe(en['onboarding.form.title']);
    expect(h.focused()).toBe('server');
    expect(h.writes[h.writes.length - 1]).toBe('#/accounts/new');
    type(h, 'Server address', SERVER);
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    h.press('back');
    await settle();
    expect(h.focused()).toBe('add');
    h.ok();
    await settle();
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('');
    // The first empty field (05 §5.4).
    expect(h.focused()).toBe('password');
  });

  it('touch: the welcome’s form with the paste box; no field takes the focus at start', async () => {
    const h = await startForm({ uiMode: 'touch', root: WELCOME_PATH });
    expect(h.host.querySelector('textarea')).not.toBeNull();
    expect(h.focused()).toBe('about');
    expect(document.activeElement?.tagName).not.toBe('INPUT');
    expect(document.activeElement?.tagName).not.toBe('TEXTAREA');
  });
});

describe('the form’s model', () => {
  const ctx = (reset: (path: string) => boolean) =>
    ({
      navigation: { reset },
      clock: { after: () => () => undefined },
    }) as unknown as AppContext;
  const nothingKept = () => writable<KeptFields>({ server: '', username: '' });

  it('names every missing field in form order', () => {
    expect(missingFields({ server: ' ', username: '', password: 'x' })).toEqual([
      'server',
      'username',
    ]);
    expect(missingFields({ server: 'a', username: '', password: '' })).toEqual([
      'username',
      'password',
    ]);
    expect(missingFields({ server: 'a', username: 'b', password: 'c' })).toEqual([]);
  });

  it('a submit with fields missing marks them and sends nothing', () => {
    const session = fakeSession(null);
    const model = createAccountFormModel(
      ctx(() => true),
      session,
      nothingKept(),
    );
    model.input('username', 'USER');
    model.submit();
    expect(model.state.get().errors).toEqual({ server: 'required', password: 'required' });
    expect(session.check).not.toHaveBeenCalled();
  });

  it('leaving the screen aborts the check and keeps the server and username, never the password', async () => {
    const answer = deferred<CheckResult>();
    const session = fakeSession(null);
    session.check.mockReturnValue(answer.promise);
    const kept = nothingKept();
    let resets = 0;
    const model = createAccountFormModel(
      ctx(() => {
        resets += 1;
        return true;
      }),
      session,
      kept,
    );
    model.input('server', SERVER);
    model.input('username', 'USER');
    model.input('password', 'PASS');
    model.submit();
    const signal = session.check.mock.calls[0]?.[1];
    model.dispose();
    expect(signal?.aborted).toBe(true);
    expect(model.state.get().fields).toEqual({ server: '', username: '', password: '' });
    expect(kept.get()).toEqual({ server: SERVER, username: 'USER' });
    answer.resolve(session.checked());
    await settle();
    expect(resets).toBe(0);
    expect(model.state.get().status).toEqual({ s: 'editing' });
    // The next form starts with them.
    const next = createAccountFormModel(
      ctx(() => true),
      session,
      kept,
    );
    expect(next.state.get().fields).toEqual({ server: SERVER, username: 'USER', password: '' });
  });

  it('a rejected check is a failed check, and the card returns to the form', async () => {
    const session = fakeSession(null);
    session.check.mockRejectedValue(new Error('boom'));
    const model = createAccountFormModel(
      ctx(() => true),
      session,
      nothingKept(),
    );
    model.input('server', SERVER);
    model.input('username', 'USER');
    model.input('password', 'PASS');
    model.submit();
    await settle();
    expect(model.state.get().status).toEqual({
      s: 'failed',
      error: { code: 'UNKNOWN', op: 'check-account' },
      save: { s: 'idle' },
    });
    expect(model.card.get()).toBe(true);
    model.edit();
    expect(model.state.get().status).toEqual({ s: 'editing', at: 'submit' });
    expect(model.card.get()).toBe(false);
  });

  it('Save account on a host with no content-language choice opens the language step (US-04 AC7, US-63 AC1)', async () => {
    for (const [selection, path] of [
      [null, '/languages'],
      [{ fr: true, ar: true, en: false, sub: false }, '/home'],
    ] as const) {
      const resets: string[] = [];
      let read = false;
      const languages = {
        selection: writable(selection),
        ready: () => {
          read = true;
          return Promise.resolve();
        },
      };
      const kept = writable<KeptFields>({ server: SERVER, username: 'USER' });
      const model = createAccountFormModel(
        {
          navigation: {
            reset: (to: string) => {
              resets.push(to);
              return true;
            },
          },
          services: { languages },
        } as unknown as AppContext,
        fakeSession(null),
        kept,
      );
      model.input('password', 'PASS');
      model.submit();
      await settle();
      // Nothing is saved, and no way chosen, before Save account (US-04 AC1).
      expect(read).toBe(false);
      model.save();
      await settle();
      // The host's choices are read before the way is chosen.
      expect(read).toBe(true);
      expect(resets).toEqual([path]);
      expect(model.state.get().fields).toEqual({ server: '', username: '', password: '' });
      // Saved: nothing is kept for the next form, even once the screen is left.
      model.dispose();
      expect(kept.get()).toEqual({ server: '', username: '' });
    }
  });

  it('an empty paste clears the note; a pasted address is cleaned', async () => {
    const session = fakeSession(null);
    session.parsePaste.mockReturnValue({ server: ` ${SERVER} ` });
    const model = createAccountFormModel(
      ctx(() => true),
      session,
      nothingKept(),
    );
    await settle();
    model.paste('anything');
    expect(model.state.get().fields.server).toBe(SERVER);
    expect(model.state.get().hint).toEqual({ changes: ['trimmed'], https: false, filled: [] });
    model.paste('  ');
    expect(model.state.get().pasteNote).toBeNull();
  });
});
