// Replace in place (US-08; 05 §4.2 replace mode, §4.16, §5.4) in the real shell and focus engine,
// with a stand-in session: the page at `/accounts/:id/replace` (title, the server filled in, the
// focus on Username), an account no longer saved, the card's Replace “‹nickname›” on the same
// server (AC1, AC2) and the different-server warning with its dialog (AC3), no Save anyway after a
// check without an answer (AC4), a failed replace, the next screen, the add form's details already
// saved, TV, desktop, touch and French. The root's own replace is session.test.ts's.
// Placeholders only: provider.example, USER / PASS, made-up nicknames.
import { appError, libraryKeyOf, sourceKeyOf } from '@salon/core/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { wordsFor } from '../errors/test-support.ts';
import {
  ACCOUNTS_HEADING,
  deferred,
  fakeSession,
  field,
  HOME_HEADING,
  NICKNAME,
  REPLACE_PATH,
  SAVED,
  SERVER,
  settle,
  startForm,
  stopForms,
  sync,
  type,
  type FakeSession,
  type FormHarness,
} from './account-form-test-support.tsx';
import { onboardingEn as en } from './messages.en.ts';
import { onboardingFr as fr } from './messages.fr.ts';
import type { ReplaceTarget, SaveResult, SignedInAccount } from './types.ts';

afterEach(stopForms);

/** Text without the bidi isolates a nickname comes in (UI-03 `isolate`), spaces made plain. */
function plain(text: string | null | undefined): string {
  return (text ?? '').replace(/[⁦-⁩]/g, '').replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The account in use, when it is the one replaced. */
const IN_USE: SignedInAccount = {
  id: SAVED.id,
  libraryKey: libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  ),
};

/** Another server, partly hidden, as the root's `hostChange` words it. */
const OTHER_HOST = 'http://oth•••:2095';

/** The button whose words, without isolates, are `text`. */
function button(h: FormHarness, text: string, within: ParentNode = document): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].find(
    (each) => plain(each.textContent) === text,
  );
  if (found === undefined) throw new Error(`no "${text}" button`);
  return found;
}

/** The field labelled `label`, or null. */
const maybeField = (h: FormHarness, label: string): HTMLElement | null =>
  [...h.host.querySelectorAll('label')].some((each) => each.textContent === label)
    ? field(h, label)
    : null;

/** The top dialog. */
function dialog(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"]');
  return all.item(all.length - 1) ?? null;
}

/** The toasts' words. */
const toasts = (): string[] =>
  [...document.querySelectorAll('[role="status"][aria-live="polite"] p')].map((p) =>
    plain(p.textContent),
  );

/**
 * The replace form for `SAVED`, opened on top of the stand-in Accounts manager (US-06), the way its
 * row's Replace details… opens it.
 */
async function replacePage(
  options: {
    readonly session?: FakeSession;
    readonly uiMode?: 'tv' | 'desktop' | 'touch';
    readonly locale?: 'en-GB' | 'fr-FR';
    readonly target?: ReplaceTarget | null;
  } = {},
): Promise<FormHarness> {
  const session = options.session ?? fakeSession(null);
  session.target.mockResolvedValue(options.target === undefined ? SAVED : options.target);
  const h = await startForm({
    session,
    uiMode: options.uiMode ?? 'tv',
    root: '/accounts',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  });
  await h.open(REPLACE_PATH);
  return h;
}

/** The new details typed (the server is filled in) and Check account pressed. */
async function check(h: FormHarness): Promise<void> {
  type(h, 'Username', 'USER2');
  type(h, 'Password', 'PASS2');
  sync(() => h.button('Check account').click());
  await settle();
}

describe('the replace form (US-08; 05 §4.2 replace mode, §5.4)', () => {
  it('TV: "Replace details for “Trial Monday”", the server filled in, the focus on Username', async () => {
    const h = await replacePage();
    expect(h.session.target).toHaveBeenCalledWith(SAVED.id);
    expect(plain(h.heading())).toBe('Replace details for “Trial Monday”');
    // The nickname in an isolate (05 §7.6), so an Arabic one keeps the quotes in place.
    expect(h.heading()).toContain('⁨Trial Monday⁩');
    expect(h.text()).toContain(en['onboarding.replace.lead.tv']);
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('');
    expect(h.focused()).toBe('username');
    // The route holds the account's random ID only (03 §3.6).
    expect(h.writes[h.writes.length - 1]).toBe(`#${REPLACE_PATH}`);
  });

  it('desktop and the phone: the paste box too, the focus on Username', async () => {
    for (const uiMode of ['desktop', 'touch'] as const) {
      const h = await replacePage({ uiMode });
      expect(plain(h.heading())).toBe('Replace details for “Trial Monday”');
      expect(h.text()).toContain(en['onboarding.replace.lead']);
      expect(h.text()).toContain(en['onboarding.form.paste']);
      expect(field(h, 'Server address').value).toBe(SERVER);
      expect(h.focused()).toBe('username');
      stopForms();
    }
  });

  it('while the account is read: a short line; then the form', async () => {
    const session = fakeSession(null);
    const read = deferred<ReplaceTarget | null>();
    const h = await startForm({ session, uiMode: 'tv', root: '/accounts' });
    session.target.mockReturnValue(read.promise);
    await h.open(REPLACE_PATH);
    expect(plain(h.heading())).toBe(en['onboarding.replace.title.plain']);
    expect(h.text()).toContain(en['onboarding.replace.loading']);
    read.resolve(SAVED);
    await settle();
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(h.focused()).toBe('username');
  });

  it('an account no longer saved: why, what to do, and ‹ Back to the list', async () => {
    const h = await replacePage({ target: null });
    expect(plain(h.heading())).toBe(en['onboarding.replace.title.plain']);
    expect(h.text()).toContain(en['onboarding.replace.missing']);
    expect(h.text()).toContain(en['onboarding.replace.missing.secondary']);
    expect(h.host.querySelector('input')).toBeNull();
    expect(h.focused()).toBe('leave');
    h.ok();
    await settle();
    expect(h.heading()).toBe(ACCOUNTS_HEADING);
  });

  it('a route ID that isn’t an account’s: the same message, nothing read', async () => {
    const session = fakeSession(null);
    const h = await startForm({ session, uiMode: 'tv', root: '/accounts' });
    await h.open('/accounts/not-an-id/replace');
    expect(h.text()).toContain(en['onboarding.replace.missing']);
    expect(session.target).not.toHaveBeenCalled();
  });

  it('what was typed stays when the form is left and opened again, except the password', async () => {
    const h = await replacePage();
    type(h, 'Username', 'USER2');
    type(h, 'Password', 'PASS2');
    h.press('back');
    await settle();
    expect(h.heading()).toBe(ACCOUNTS_HEADING);
    await h.open(REPLACE_PATH);
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER2');
    expect(field(h, 'Password').value).toBe('');
  });
});

describe('the card in a replace (US-08 AC1–AC4; 05 §4.2, §4.16)', () => {
  it('the check is made for the account; same server: Replace “Trial Monday” focused, no nickname, what stays', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing());
    const h = await replacePage({ session });
    await check(h);
    expect(session.check).toHaveBeenCalledWith(
      { server: SERVER, username: 'USER2', password: 'PASS2' },
      expect.any(AbortSignal),
      SAVED.id,
    );
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(h.focused()).toBe('save');
    expect(plain(document.activeElement?.textContent)).toBe('Replace “Trial Monday”');
    // The saved account keeps its nickname (AC1): no field for one.
    expect(maybeField(h, en['onboarding.card.nickname'])).toBeNull();
    expect(plain(h.text())).toContain(
      'Same server: the favourites, progress and content languages of “Trial Monday” stay.',
    );
    expect(h.text()).not.toMatch(/USER|PASS/);
  });

  it('Replace: the details go in, a toast says so, and another account’s replace goes back to the list', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing());
    const h = await replacePage({ session });
    await check(h);
    h.ok();
    await settle();
    expect(session.replaced).toHaveBeenCalledWith(SAVED.id);
    expect(session.save).not.toHaveBeenCalled();
    expect(h.heading()).toBe(ACCOUNTS_HEADING);
    expect(toasts()).toEqual(['Details replaced for “Trial Monday”.']);
  });

  it('the account in use: after Replace, Home on a new stack, as after a save', async () => {
    const session = fakeSession(IN_USE);
    session.check.mockResolvedValue(session.replacing());
    const h = await replacePage({ session });
    await check(h);
    h.ok();
    await settle();
    expect(session.replaced).toHaveBeenCalledWith(SAVED.id);
    expect(h.heading()).toBe(HOME_HEADING);
    expect(h.shell.context.navigation.depth.get()).toBe(1);
  });

  it('another server: the warning on the card; Replace asks first, Save as a new account focused; Back keeps the card', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing({ from: OTHER_HOST }));
    const h = await replacePage({ session });
    await check(h);
    expect(plain(h.text())).toContain(
      `Different server: favourites and progress from ${OTHER_HOST} won’t match.`,
    );
    h.ok();
    const asked = dialog();
    expect(asked?.querySelector('h2')?.textContent).toBe(en['onboarding.host.title']);
    expect(plain(asked?.textContent)).toContain(
      `Favourites and progress from ${OTHER_HOST} won’t match.`,
    );
    expect(h.focused()).toBe('host-warning.new');
    expect(document.activeElement?.textContent).toBe('Save as a new account');
    h.press('right');
    expect(document.activeElement?.textContent).toBe('Replace anyway');
    h.press('back');
    expect(dialog()).toBeNull();
    expect(h.focused()).toBe('save');
    expect(session.replaced).not.toHaveBeenCalled();
    expect(session.save).not.toHaveBeenCalled();
  });

  it('Save as a new account (the default): saved under the pre-filled name, then Home; the old one untouched', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing({ from: OTHER_HOST }));
    const h = await replacePage({ session });
    await check(h);
    h.ok();
    h.ok();
    await settle();
    expect(session.save).toHaveBeenCalledWith(NICKNAME, false);
    expect(session.replaced).not.toHaveBeenCalled();
    expect(h.heading()).toBe(HOME_HEADING);
  });

  it('Replace anyway replaces', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing({ from: OTHER_HOST }));
    const h = await replacePage({ session, uiMode: 'desktop' });
    await check(h);
    sync(() => button(h, 'Replace “Trial Monday”').click());
    const asked = dialog();
    sync(() => button(h, 'Replace anyway', asked ?? document).click());
    await settle();
    expect(session.replaced).toHaveBeenCalledWith(SAVED.id);
    expect(session.save).not.toHaveBeenCalled();
    expect(h.heading()).toBe(ACCOUNTS_HEADING);
  });

  it('a check that got no answer: Try again and Edit details, no Save anyway; nothing changes (AC4)', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(
      session.failed(appError('PROVIDER_UNREACHABLE', 'check-account'), { unchecked: true }),
    );
    const h = await replacePage({ session });
    await check(h);
    const labels = [...h.host.querySelectorAll('button')].map((each) => plain(each.textContent));
    expect(labels).toContain('Try again');
    expect(labels).toContain('Edit details');
    expect(labels).not.toContain('Save anyway');
    expect(session.save).not.toHaveBeenCalled();
    expect(session.replaced).not.toHaveBeenCalled();
  });

  it('while it replaces: "Replacing the details…", one press, Back waits', async () => {
    const session = fakeSession(null);
    const answer = deferred<SaveResult>();
    session.replaced.mockReturnValue(answer.promise);
    session.check.mockResolvedValue(session.replacing());
    const h = await replacePage({ session });
    await check(h);
    h.ok();
    expect(h.text()).toContain(en['onboarding.card.replacing']);
    h.ok();
    h.press('back');
    expect(h.heading()).toBe(en['onboarding.card.title']);
    expect(session.replaced).toHaveBeenCalledOnce();
    answer.resolve({ kind: 'saved' });
    await settle();
    expect(h.heading()).toBe(ACCOUNTS_HEADING);
  });

  it('a failed replace: its message under the buttons; Try again replaces again', async () => {
    const session = fakeSession(null);
    const failure = appError('STORAGE_FULL', 'replace-account');
    session.replaced.mockResolvedValueOnce({ kind: 'failed', error: failure });
    session.check.mockResolvedValue(session.replacing());
    const h = await replacePage({ session });
    await check(h);
    h.ok();
    await settle();
    expect(h.text()).toContain(wordsFor(failure, { tv: true }).title);
    expect(h.focused()).toBe('save-retry');
    h.ok();
    await settle();
    expect(session.replaced).toHaveBeenCalledTimes(2);
    expect(session.save).not.toHaveBeenCalled();
    expect(h.heading()).toBe(ACCOUNTS_HEADING);
  });

  it('speaks French', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing({ from: OTHER_HOST }));
    const h = await replacePage({ session, locale: 'fr-FR' });
    expect(plain(h.heading())).toBe('Remplacer les identifiants de « Trial Monday »');
    type(h, 'Identifiant', 'USER2');
    type(h, 'Mot de passe', 'PASS2');
    sync(() => h.button(fr['onboarding.form.submit']).click());
    await settle();
    expect(plain(document.activeElement?.textContent)).toBe('Remplacer « Trial Monday »');
    expect(plain(h.text())).toContain(
      `Autre serveur : les favoris et la progression de ${OTHER_HOST} ne correspondront plus.`,
    );
    h.ok();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(fr['onboarding.host.title']);
    expect(document.activeElement?.textContent).toBe(fr['onboarding.host.new']);
  });
});

describe('details already saved, in the add form (US-08 through US-06’s review)', () => {
  it('the same server and user: the card says so and offers Replace “Trial Monday” instead of a second copy', async () => {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing());
    // As the root's: from the add form, the replaced account becomes the one in use.
    session.replaced.mockImplementation((id) => {
      session.active.set({ ...IN_USE, id });
      return Promise.resolve<SaveResult>({ kind: 'saved' });
    });
    const h = await startForm({ session, uiMode: 'tv' });
    type(h, 'Server address', SERVER);
    type(h, 'Username', 'USER');
    type(h, 'Password', 'PASS');
    sync(() => h.button('Check account').click());
    await settle();
    // The add form's check: no account named.
    expect(session.check.mock.calls[0]).toHaveLength(2);
    expect(plain(h.text())).toContain(
      'This account is already saved as “Trial Monday”. Replace updates its details instead of adding it twice.',
    );
    expect(maybeField(h, en['onboarding.card.nickname'])).toBeNull();
    expect(h.focused()).toBe('save');
    expect(plain(document.activeElement?.textContent)).toBe('Replace “Trial Monday”');
    expect([...h.host.querySelectorAll('button')].map((b) => plain(b.textContent))).not.toContain(
      'Save account',
    );
    h.ok();
    await settle();
    expect(session.replaced).toHaveBeenCalledWith(SAVED.id);
    expect(session.save).not.toHaveBeenCalled();
    expect(h.heading()).toBe(HOME_HEADING);
  });
});

describe('a saved account of the same server whose login is lost, in the add form (AND-03b)', () => {
  /** The details of somebody, maybe that account's. */
  async function asked(
    uiMode: 'tv' | 'desktop' | 'touch',
    locale: 'en-GB' | 'fr-FR' = 'en-GB',
  ): Promise<FormHarness> {
    const session = fakeSession(null);
    session.check.mockResolvedValue(session.replacing({ lost: true }));
    const words = locale === 'en-GB' ? en : fr;
    const h = await startForm({ session, uiMode, locale });
    type(h, words['onboarding.form.server'], SERVER);
    type(h, words['onboarding.form.username'], 'USER2');
    type(h, words['onboarding.form.password'], 'PASS2');
    sync(() => h.button(words['onboarding.form.submit']).click());
    await settle();
    return h;
  }

  it('says that nobody can tell, with two keys: Save as a new account focused, then its Replace', async () => {
    const h = await asked('tv');
    expect(plain(h.text())).toContain(
      '“Trial Monday” uses this server too, but its login was lost. Salon can’t tell whether it is this account.',
    );
    expect(plain(h.text())).not.toContain('already saved');
    expect(field(h, en['onboarding.card.nickname']).value).toBe(NICKNAME);
    expect(h.focused()).toBe('save');
    expect(plain(document.activeElement?.textContent)).toBe('Save as a new account');
    h.press('right');
    expect(h.focused()).toBe('replace');
    expect(plain(document.activeElement?.textContent)).toBe('Replace “Trial Monday”');
    expect(h.session.save).not.toHaveBeenCalled();
    expect(h.session.replaced).not.toHaveBeenCalled();
  });

  it('OK at once saves it beside the other', async () => {
    const h = await asked('tv');
    h.ok();
    await settle();
    expect(h.session.save).toHaveBeenCalledWith(NICKNAME, false);
    expect(h.session.replaced).not.toHaveBeenCalled();
    expect(h.heading()).toBe(HOME_HEADING);
  });

  it('its Replace writes them into that account; a failure offers the same again', async () => {
    const h = await asked('desktop');
    h.session.replaced.mockResolvedValueOnce({
      kind: 'failed',
      error: appError('STORAGE_FULL', 'replace-account'),
    });
    sync(() => button(h, 'Replace “Trial Monday”').click());
    expect(h.text()).toContain(en['onboarding.card.replacing']);
    await settle();
    expect(h.focused()).toBe('save-retry');
    h.ok();
    await settle();
    expect(h.session.replaced.mock.calls).toEqual([[SAVED.id], [SAVED.id]]);
    expect(h.session.save).not.toHaveBeenCalled();
  });

  it('on the phone, in French: both keys, the new account’s in the slot', async () => {
    const h = await asked('touch', 'fr-FR');
    expect(plain(h.text())).toContain(
      '« Trial Monday » utilise aussi ce serveur, mais ses identifiants ont été perdus. Salon ne peut pas savoir si c’est ce compte.',
    );
    button(h, 'Remplacer « Trial Monday »');
    sync(() => button(h, fr['onboarding.host.new']).click());
    await settle();
    expect(h.session.save).toHaveBeenCalledWith(NICKNAME, false);
    expect(h.session.replaced).not.toHaveBeenCalled();
  });
});
