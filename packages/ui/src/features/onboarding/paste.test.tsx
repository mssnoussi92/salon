// Smart paste (US-03; 05 §4.2) in the real shell and focus engine, with a stand-in session (CORE-04a's
// parser has its own tests, core/sources/xtream/paste.test.ts, and the root's session passes it
// through, apps/web/src/session.test.ts): the paste box fills, lights and names the fields and
// moves the focus (AC1, AC2); unrecognised text changes nothing and lists the formats (AC4); a
// link pasted into the server field fills the other two, on TV too; several characters at once
// (a phone keyboard's clipboard) fill only when recognised; the light goes after a moment.
// Placeholders only: provider.example, USER and PASS.
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import {
  createAccountFormModel,
  PASTE_HIGHLIGHT_MS,
  type AccountFormModel,
} from './account-form-model.ts';
import {
  blur,
  deferred,
  fakeSession,
  field,
  SERVER,
  settle,
  startForm,
  stopForms,
  sync,
  type,
  type Deferred,
  type FakeSession,
  type FormHarness,
} from './account-form-test-support.tsx';
import styles from './account-form.module.css';
import { ABOUT_PATH } from '../settings/paths.ts';
import { onboardingEn as en } from './messages.en.ts';
import { onboardingFr as fr } from './messages.fr.ts';
import { PASTE_CHUNK, pasteHow } from './paste-box.tsx';
import type { KeptFields, PasteReader } from './types.ts';

afterEach(stopForms);

/** US-03 AC1 (a), on the placeholder server. */
const LINK = `${SERVER}/get.php?username=USER&password=PASS&type=m3u_plus&output=ts`;
/** US-03 AC2: a provider's message with labelled lines and no password. */
const MESSAGE_WITHOUT_PASSWORD = 'Host: provider.example\nPort: 8080\nUser: USER';

const ALL = { server: SERVER, username: 'USER', password: 'PASS' } as const;

/** A session whose parser finds `found` in any text. */
function finding(found: ReturnType<PasteReader>): FakeSession {
  const session = fakeSession(null);
  session.parsePaste.mockReturnValue(found);
  return session;
}

function pasteBox(h: FormHarness): HTMLTextAreaElement {
  const box = h.host.querySelector('textarea');
  if (box === null) throw new Error('no paste box');
  return box;
}

/** `text` arrives in `element` by one input event of `inputType`, as the browser sends it. */
function arrive(
  element: HTMLTextAreaElement | HTMLInputElement,
  text: string,
  inputType = 'insertFromPaste',
): void {
  sync(() => {
    element.value = text;
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
  });
}

/** The field labelled `label` is lit (05 §4.2 "briefly highlights them"). */
const lit = (h: FormHarness, label: string): boolean =>
  field(h, label).closest(`.${styles['lit'] ?? 'none'}`) !== null;

/** The notes the screen reads out (`role="status"`; the shell's own is empty here). */
const statuses = (h: FormHarness): string[] =>
  [...h.host.querySelectorAll('[role="status"]')]
    .map((node) => node.textContent ?? '')
    .filter((text) => text !== '');

describe('the paste box fills the form (US-03 AC1, AC2)', () => {
  it('a provider link fills, lights and names the three fields; Check account takes the focus, nothing is checked', async () => {
    const session = finding(ALL);
    const h = await startForm({ session });
    const box = pasteBox(h);
    arrive(box, LINK);
    expect(session.parsePaste).toHaveBeenCalledWith(LINK);
    // The credentials aren't kept twice.
    expect(box.value).toBe('');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('PASS');
    // Masked until Show: shown for confirmation as a password is (US-02 AC5).
    expect(field(h, 'Password').type).toBe('password');
    expect(statuses(h)).toContain(
      en['onboarding.form.paste.filled'](['server', 'username', 'password'], []),
    );
    expect(['Server address', 'Username', 'Password'].every((label) => lit(h, label))).toBe(true);
    expect(h.focused()).toBe('submit');
    expect(h.button('Check account').disabled).toBe(false);
    expect(session.check).not.toHaveBeenCalled();
  });

  it.each(['desktop', 'touch'] as const)(
    '%s: the account details on one line fill the three fields for confirmation (US-03b)',
    async (uiMode) => {
      // What the root's parser gives for this text (core/sources/xtream/paste.test.ts, US-03b):
      // a feature may not import a source (dependency rule ui-uses-services-only).
      const oneLine = `👩${String.fromCharCode(0x200d)} User: USER 🔑 Pass: PASS 📡 Host: ${SERVER}`;
      const session = fakeSession(null);
      session.parsePaste.mockImplementation((text) => (text === oneLine ? ALL : null));
      const h = await startForm({ session, uiMode });
      const box = pasteBox(h);
      arrive(box, oneLine);
      expect(session.parsePaste).toHaveBeenCalledWith(oneLine);
      expect(box.value).toBe('');
      expect(field(h, 'Server address').value).toBe(SERVER);
      expect(field(h, 'Username').value).toBe('USER');
      expect(field(h, 'Password').value).toBe('PASS');
      expect(statuses(h)).toContain(
        en['onboarding.form.paste.filled'](['server', 'username', 'password'], []),
      );
      expect(h.focused()).toBe('submit');
      expect(session.check).not.toHaveBeenCalled();
    },
  );

  it('touch: a message without its password; the password takes the focus, with its keyboard (AC2)', async () => {
    const session = finding({ server: SERVER, username: 'USER' });
    const h = await startForm({ session, uiMode: 'touch' });
    arrive(pasteBox(h), MESSAGE_WITHOUT_PASSWORD);
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('');
    expect(statuses(h)).toContain(
      en['onboarding.form.paste.filled'](['server', 'username'], ['password']),
    );
    expect(lit(h, 'Username')).toBe(true);
    expect(lit(h, 'Password')).toBe(false);
    expect(h.focused()).toBe('password');
    expect(document.activeElement).toBe(field(h, 'Password'));
  });

  it('a field the paste doesn’t hold keeps what was typed in it', async () => {
    const session = finding({ server: SERVER, password: 'PASS' });
    const h = await startForm({ session });
    type(h, 'Username', 'USER');
    arrive(pasteBox(h), 'Server: provider.example:8080\nPassword: PASS');
    expect(field(h, 'Username').value).toBe('USER');
    expect(lit(h, 'Username')).toBe(false);
    expect(statuses(h)).toContain(en['onboarding.form.paste.filled'](['server', 'password'], []));
    expect(h.focused()).toBe('submit');
  });

  it('a pasted value clears its field’s message; a field still empty keeps its own', async () => {
    const ctx = {
      navigation: { reset: () => true },
      clock: { after: () => () => undefined },
    } as unknown as AppContext;
    const model = createAccountFormModel(
      ctx,
      finding({ server: SERVER, username: 'USER' }),
      writable<KeptFields>({ server: '', username: '' }),
    );
    await settle();
    // Enter from the keyboard with nothing typed: the three are named (US-02 AC4).
    model.submit();
    expect(Object.keys(model.state.get().errors)).toEqual(['server', 'username', 'password']);
    model.paste(MESSAGE_WITHOUT_PASSWORD);
    expect(model.state.get().errors).toEqual({ password: 'required' });
  });
});

describe('text that isn’t recognised (US-03 AC4)', () => {
  it('changes nothing typed, stays in the box, and lists the formats the box reads', async () => {
    const session = fakeSession(null);
    const h = await startForm({ session });
    type(h, 'Server address', SERVER);
    type(h, 'Username', 'USER');
    const box = pasteBox(h);
    arrive(box, 'see you at eight');
    expect(session.parsePaste).toHaveBeenCalledWith('see you at eight');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(box.value).toBe('see you at eight');
    const [note] = statuses(h);
    expect(note).toContain(en['onboarding.form.paste.unknown']);
    expect(note).toContain(en['onboarding.form.paste.format.link']);
    expect(note).toContain(en['onboarding.form.paste.format.stream']);
    expect(note).toContain(en['onboarding.form.paste.format.message']);
    expect(h.host.querySelectorAll('li')).toHaveLength(3);
    // The focus stays with the text, to fix it.
    expect(h.focused()).toBe('paste');
    expect(lit(h, 'Server address')).toBe(false);
  });

  it('French: the same list in French', async () => {
    const h = await startForm({ locale: 'fr-FR' });
    arrive(pasteBox(h), 'à ce soir');
    const [note] = statuses(h);
    expect(note).toContain(fr['onboarding.form.paste.unknown']);
    expect(note).toContain(fr['onboarding.form.paste.format.message']);
  });
});

describe('several characters at once (a phone keyboard’s clipboard; UNVERIFIED inputType)', () => {
  it('recognised: the form fills as from a paste', async () => {
    const session = finding(ALL);
    const h = await startForm({ session, uiMode: 'touch' });
    arrive(pasteBox(h), LINK, 'insertText');
    expect(field(h, 'Password').value).toBe('PASS');
    expect(h.focused()).toBe('submit');
  });

  it('not recognised: kept as typed and said nothing about, then read when the box is left', async () => {
    const session = fakeSession(null);
    const h = await startForm({ session, uiMode: 'touch' });
    const box = pasteBox(h);
    arrive(box, 'Hello, here are your details', 'insertCompositionText');
    expect(session.parsePaste).toHaveBeenCalledOnce();
    expect(statuses(h)).toEqual([]);
    expect(box.value).toBe('Hello, here are your details');
    sync(() => box.dispatchEvent(new Event('blur')));
    expect(statuses(h)[0]).toContain(en['onboarding.form.paste.unknown']);
  });

  it('typing a character at a time never reads the text', async () => {
    const session = finding(ALL);
    const h = await startForm({ session });
    const box = pasteBox(h);
    for (const text of ['h', 'ht', 'htt', 'http']) arrive(box, text, 'insertText');
    expect(session.parsePaste).not.toHaveBeenCalled();
    expect(field(h, 'Username').value).toBe('');
  });

  it('tells a paste, a drop and characters at once from typing', () => {
    const input = (inputType: string) => new InputEvent('input', { inputType });
    expect(pasteHow(input('insertFromPaste'), '', 'x')).toBe('paste');
    expect(pasteHow(input('insertFromDrop'), '', 'x')).toBe('paste');
    expect(pasteHow(input('insertText'), 'ab', `ab${'c'.repeat(PASTE_CHUNK)}`)).toBe('insert');
    expect(pasteHow(input('insertText'), 'ab', `ab${'c'.repeat(PASTE_CHUNK - 1)}`)).toBeNull();
    expect(pasteHow(input('deleteContentBackward'), 'a long text', '')).toBeNull();
    expect(pasteHow(new Event('input'), '', 'x')).toBeNull();
  });
});

describe('a link pasted into the server field (05 §4.2)', () => {
  it('TV: fills the username and password, says so under the field; Check account takes the focus', async () => {
    const session = finding(ALL);
    const h = await startForm({ session, uiMode: 'tv' });
    expect(h.host.querySelector('textarea')).toBeNull();
    arrive(field(h, 'Server address'), LINK);
    expect(session.parsePaste).toHaveBeenCalledWith(LINK);
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Username').value).toBe('USER');
    expect(field(h, 'Password').value).toBe('PASS');
    expect(statuses(h)).toContain(
      en['onboarding.form.paste.filled'](['server', 'username', 'password'], []),
    );
    expect(lit(h, 'Password')).toBe(true);
    expect(h.focused()).toBe('submit');
    expect(session.check).not.toHaveBeenCalled();
  });

  it('a plain address pasted there is left for the clean-up when the field is left', async () => {
    const session = finding({ server: SERVER });
    const h = await startForm({ session });
    arrive(field(h, 'Server address'), 'provider.example:8080');
    expect(session.parsePaste).toHaveBeenCalledOnce();
    expect(field(h, 'Server address').value).toBe('provider.example:8080');
    expect(statuses(h)).toEqual([]);
    expect(lit(h, 'Server address')).toBe(false);
  });

  it('credentials without a server: the field empties and takes the focus', async () => {
    const session = finding({ username: 'USER', password: 'PASS' });
    const h = await startForm({ session });
    arrive(field(h, 'Server address'), 'username=USER&password=PASS');
    expect(field(h, 'Server address').value).toBe('');
    expect(field(h, 'Username').value).toBe('USER');
    expect(statuses(h)).toContain(
      en['onboarding.form.paste.filled'](['username', 'password'], ['server']),
    );
    expect(h.focused()).toBe('server');
    expect(document.activeElement).toBe(field(h, 'Server address'));
  });

  it('typing in it is never read as a paste, and clears the note of its paste', async () => {
    const session = finding(ALL);
    const h = await startForm({ session });
    const server = field(h, 'Server address');
    arrive(server, 'h', 'insertText');
    expect(session.parsePaste).not.toHaveBeenCalled();
    arrive(server, LINK);
    expect(statuses(h)).toHaveLength(1);
    arrive(field(h, 'Server address'), `${SERVER}/`, 'insertText');
    expect(statuses(h)).toEqual([]);
    expect(lit(h, 'Server address')).toBe(false);
  });

  it('leaving the field after its paste keeps what the paste filled', async () => {
    const session = finding(ALL);
    const h = await startForm({ session });
    arrive(field(h, 'Server address'), LINK);
    blur(h, 'Server address');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Password').value).toBe('PASS');
  });
});

describe('the light (05 §4.2 "briefly highlights them")', () => {
  /** A context whose Clock runs timers when the test says. */
  function clocked() {
    const timers: { ms: number; fn: () => void; live: boolean }[] = [];
    const ctx = {
      navigation: { reset: () => true },
      clock: {
        after: (ms: number, fn: () => void) => {
          const timer = { ms, fn, live: true };
          timers.push(timer);
          return () => {
            timer.live = false;
          };
        },
      },
    } as unknown as AppContext;
    const fire = (): void => {
      for (const timer of timers.filter((t) => t.live)) {
        timer.live = false;
        timer.fn();
      }
    };
    return { ctx, timers, fire };
  }
  /** The form's model, its reader there. */
  async function modelOver(ctx: AppContext, session: FakeSession): Promise<AccountFormModel> {
    const kept = writable<KeptFields>({ server: '', username: '' });
    const model = createAccountFormModel(ctx, session, kept);
    await settle();
    return model;
  }

  it('stays PASTE_HIGHLIGHT_MS on the Clock; a field typed in goes dark at once', async () => {
    const { ctx, timers, fire } = clocked();
    const model = await modelOver(ctx, finding(ALL));
    model.paste(LINK);
    expect(model.state.get().highlight).toEqual(['server', 'username', 'password']);
    expect(timers.map((timer) => timer.ms)).toEqual([PASTE_HIGHLIGHT_MS]);
    model.input('username', 'USER2');
    expect(model.state.get().highlight).toEqual(['server', 'password']);
    fire();
    expect(model.state.get().highlight).toEqual([]);
    // The words stay: only the light goes.
    expect(model.state.get().pasteNote?.s).toBe('filled');
  });

  it('an unrecognised paste puts out an earlier paste’s light with its words', async () => {
    const { ctx, timers } = clocked();
    const session = finding(ALL);
    const model = await modelOver(ctx, session);
    model.paste(LINK);
    session.parsePaste.mockReturnValue(null);
    model.paste('see you at eight');
    expect(model.state.get().highlight).toEqual([]);
    expect(model.state.get().pasteNote).toEqual({ s: 'unknown' });
    expect(timers.every((timer) => !timer.live)).toBe(true);
    // What the paste filled stays (AC4: nothing is overwritten).
    expect(model.state.get().fields.password).toBe('PASS');
  });

  it('a second paste starts the light again; leaving the screen stops it', async () => {
    const { ctx, timers } = clocked();
    const model = await modelOver(ctx, finding(ALL));
    model.paste(LINK);
    model.paste(LINK);
    expect(timers.map((timer) => timer.live)).toEqual([false, true]);
    model.dispose();
    expect(timers.every((timer) => !timer.live)).toBe(true);
  });
});

describe('the parser is a lazy chunk (CHORE-SIZE-17)', () => {
  const READING = en['onboarding.form.paste.reading'];
  const UNREAD = en['onboarding.form.paste.unread'];

  /** A session whose parser finds `found`, once `reader` lets it load. */
  function lazily(found: ReturnType<PasteReader>): {
    session: FakeSession;
    reader: Deferred<PasteReader>;
    /** The chunk is there. */
    load: () => Promise<void>;
  } {
    const session = finding(found);
    const reader = deferred<PasteReader>();
    session.pasteReader.mockReturnValueOnce(reader.promise);
    const load = async (): Promise<void> => {
      reader.resolve(session.parsePaste);
      await settle();
    };
    return { session, reader, load };
  }

  const again = (h: FormHarness): HTMLButtonElement => h.button('Try again');

  it('the form shows without it, and asks for it once, as it opens', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    expect(h.focused()).toBe('paste');
    expect(statuses(h)).toEqual([]);
    expect(session.pasteReader).toHaveBeenCalledOnce();
    await load();
    arrive(pasteBox(h), LINK);
    // There: read in the event that brought the text, and not asked for again.
    expect(field(h, 'Password').value).toBe('PASS');
    expect(session.pasteReader).toHaveBeenCalledOnce();
  });

  it('a paste right after the form opened waits for it, then fills the form', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    const box = pasteBox(h);
    arrive(box, LINK);
    expect(box.value).toBe(LINK);
    expect(statuses(h)).toEqual([READING]);
    expect(field(h, 'Username').value).toBe('');
    // Leaving the box meanwhile reads nothing twice.
    sync(() => box.dispatchEvent(new Event('blur')));
    await load();
    expect(session.parsePaste.mock.calls).toEqual([[LINK]]);
    expect(box.value).toBe('');
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Password').value).toBe('PASS');
    expect(statuses(h)).toEqual([
      en['onboarding.form.paste.filled'](['server', 'username', 'password'], []),
    ]);
    expect(lit(h, 'Username')).toBe(true);
    expect(h.focused()).toBe('submit');
    expect(session.check).not.toHaveBeenCalled();
  });

  it('a keyboard’s clipboard waits too, whose lines are an event each with the same text', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    const box = pasteBox(h);
    for (let line = 0; line < 3; line += 1) arrive(box, `${LINK}\nhello\n`, 'insertText');
    // Whether it holds a login isn't known yet, so nothing is said: it may be typing.
    expect(statuses(h)).toEqual([]);
    await load();
    expect(session.parsePaste).toHaveBeenCalledOnce();
    expect(field(h, 'Username').value).toBe('USER');
    expect(box.value).toBe('');
  });

  it('text it doesn’t recognise then lists the formats, as at once', async () => {
    const { session, load } = lazily(null);
    const h = await startForm({ session });
    arrive(pasteBox(h), 'see you at eight');
    await load();
    expect(statuses(h)[0]).toContain(en['onboarding.form.paste.unknown']);
    expect(h.focused()).toBe('paste');
  });

  it('a field typed in meanwhile keeps what was typed, and the focus stays there', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    arrive(pasteBox(h), LINK);
    sync(() => field(h, 'Username').focus());
    type(h, 'Username', 'OTHER');
    await load();
    expect(field(h, 'Username').value).toBe('OTHER');
    expect(field(h, 'Password').value).toBe('PASS');
    expect(statuses(h)).toEqual([en['onboarding.form.paste.filled'](['server', 'password'], [])]);
    expect(h.focused()).toBe('username');
  });

  it('all three typed meanwhile: they stay, the box empties and nothing is said', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    arrive(pasteBox(h), LINK);
    type(h, 'Server address', 'http://other.example');
    type(h, 'Username', 'OTHER');
    type(h, 'Password', 'OTHERPASS');
    await load();
    expect(field(h, 'Server address').value).toBe('http://other.example');
    expect(field(h, 'Password').value).toBe('OTHERPASS');
    expect(pasteBox(h).value).toBe('');
    expect(statuses(h)).toEqual([]);
  });

  it('a check started meanwhile keeps the fields it was sent with', async () => {
    const { session, load } = lazily({ server: SERVER, username: 'USER', password: 'PASS' });
    const answer = deferred<Awaited<ReturnType<FakeSession['check']>>>();
    session.check.mockReturnValue(answer.promise);
    const h = await startForm({ session });
    type(h, 'Server address', 'http://other.example');
    type(h, 'Username', 'OTHER');
    type(h, 'Password', 'OTHERPASS');
    arrive(pasteBox(h), LINK);
    sync(() => h.button('Check account').click());
    await load();
    expect(session.parsePaste).not.toHaveBeenCalled();
    expect(field(h, 'Username').value).toBe('OTHER');
    expect(statuses(h)).toEqual([en['onboarding.form.checking']]);
  });

  it('characters at once are said nothing about until the box is left', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session, uiMode: 'touch' });
    const box = pasteBox(h);
    arrive(box, LINK, 'insertText');
    expect(statuses(h)).toEqual([]);
    sync(() => box.dispatchEvent(new Event('blur')));
    expect(statuses(h)).toEqual([READING]);
    await load();
    expect(field(h, 'Password').value).toBe('PASS');
  });

  it('text edited meanwhile isn’t read as it was pasted', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    const box = pasteBox(h);
    arrive(box, LINK);
    arrive(box, `${LINK}x`, 'insertText');
    expect(statuses(h)).toEqual([]);
    await load();
    expect(session.parsePaste).not.toHaveBeenCalled();
    sync(() => box.dispatchEvent(new Event('blur')));
    expect(session.parsePaste.mock.calls).toEqual([[`${LINK}x`]]);
  });

  it('not loaded: said in words, the text kept; Try again asks for it again and reads it', async () => {
    const session = finding(ALL);
    session.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
    session.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
    const h = await startForm({ session });
    // Nothing is said before a paste needs it.
    expect(statuses(h)).toEqual([]);
    const box = pasteBox(h);
    arrive(box, LINK);
    expect(statuses(h)).toEqual([READING]);
    await settle();
    expect(statuses(h)).toEqual([UNREAD]);
    expect(box.value).toBe(LINK);

    // Try again by the keys: one Down from the box. It stays, busy, while the chunk is asked for.
    const reader = deferred<PasteReader>();
    session.pasteReader.mockReturnValueOnce(reader.promise);
    box.setSelectionRange(LINK.length, LINK.length);
    sync(() => void h.press('down'));
    expect(h.focused()).toBe('paste-again');
    h.ok();
    expect(again(h).getAttribute('aria-busy')).toBe('true');
    expect(statuses(h)).toEqual([READING]);
    h.ok();
    expect(session.pasteReader).toHaveBeenCalledTimes(3);
    reader.reject(new TypeError('no chunk'));
    await settle();
    expect(statuses(h)).toEqual([UNREAD]);
    expect(h.focused()).toBe('paste-again');

    h.ok();
    await settle();
    expect(session.pasteReader).toHaveBeenCalledTimes(4);
    expect(field(h, 'Password').value).toBe('PASS');
    expect(box.value).toBe('');
    expect(h.focused()).toBe('submit');
  });

  it('Try again on a text it doesn’t recognise: the focus goes back to the box', async () => {
    const session = finding(null);
    session.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
    session.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
    const h = await startForm({ session });
    arrive(pasteBox(h), 'see you at eight');
    await settle();
    sync(() => again(h).focus());
    expect(h.focused()).toBe('paste-again');
    sync(() => again(h).click());
    await settle();
    expect(statuses(h)[0]).toContain(en['onboarding.form.paste.unknown']);
    expect(h.focused()).toBe('paste');
  });

  it('the next paste asks for it again by itself', async () => {
    const session = finding(ALL);
    session.pasteReader.mockRejectedValueOnce(new TypeError('no chunk'));
    const h = await startForm({ session });
    arrive(pasteBox(h), LINK);
    await settle();
    expect(session.pasteReader).toHaveBeenCalledTimes(2);
    expect(field(h, 'Password').value).toBe('PASS');
  });

  it('TV, the server field: a link waits; the field cleaned meanwhile keeps what it filled', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session, uiMode: 'tv' });
    arrive(field(h, 'Server address'), LINK);
    expect(field(h, 'Server address').value).toBe(LINK);
    await load();
    expect(field(h, 'Server address').value).toBe(SERVER);
    expect(field(h, 'Password').value).toBe('PASS');
    expect(h.focused()).toBe('submit');

    const late = lazily({ username: 'USER', password: 'PASS' });
    late.session.cleanServer.mockReturnValue({
      ok: true,
      server: SERVER,
      changes: ['credentials-removed'],
      https: false,
      username: 'USER',
      password: 'PASS',
    });
    const second = await startForm({ session: late.session, uiMode: 'tv' });
    arrive(field(second, 'Server address'), LINK);
    blur(second, 'Server address');
    const said = second.text();
    await late.load();
    expect(field(second, 'Server address').value).toBe(SERVER);
    expect(field(second, 'Username').value).toBe('USER');
    expect(second.text()).toBe(said);
  });

  it('the server field: a link needs nothing more than the clean-up; a message says it wasn’t read', async () => {
    const session = finding(ALL);
    session.pasteReader.mockRejectedValue(new TypeError('no chunk'));
    const h = await startForm({ session, uiMode: 'tv' });
    arrive(field(h, 'Server address'), LINK);
    await settle();
    expect(statuses(h)).toEqual([]);

    const message = 'User: USER Pass: PASS Host: provider.example:8080';
    session.cleanServer.mockReturnValue({ ok: false, error: 'invalid' });
    arrive(field(h, 'Server address'), message);
    await settle();
    expect(statuses(h)).toEqual([UNREAD]);
    session.pasteReader.mockResolvedValue(session.parsePaste);
    session.cleanServer.mockReturnValue({
      ok: true,
      server: SERVER,
      changes: [],
      https: false,
    });
    sync(() => again(h).focus());
    sync(() => again(h).click());
    await settle();
    expect(session.parsePaste.mock.calls).toEqual([[message]]);
    expect(field(h, 'Password').value).toBe('PASS');
    expect(h.focused()).toBe('submit');
  });

  it('leaving the form forgets a text that waits', async () => {
    const { session, load } = lazily(ALL);
    const h = await startForm({ session });
    arrive(pasteBox(h), LINK);
    await h.open(ABOUT_PATH);
    await load();
    expect(session.parsePaste).not.toHaveBeenCalled();
  });
});

describe('the words', () => {
  it('English names what was filled and what is still to fill in', () => {
    expect(en['onboarding.form.paste.filled'](['server', 'username', 'password'], [])).toBe(
      'Filled in from your paste: server address, username and password.',
    );
    expect(en['onboarding.form.paste.filled'](['server'], ['username', 'password'])).toBe(
      'Filled in from your paste: server address. Fill in the username and password.',
    );
  });

  it('French agrees with what was filled', () => {
    expect(fr['onboarding.form.paste.filled'](['server', 'username', 'password'], [])).toBe(
      'L’adresse du serveur, l’identifiant et le mot de passe ont été remplis à partir de votre texte collé.',
    );
    expect(fr['onboarding.form.paste.filled'](['server'], ['username', 'password'])).toBe(
      'L’adresse du serveur a été remplie à partir de votre texte collé. Indiquez l’identifiant et le mot de passe.',
    );
    expect(fr['onboarding.form.paste.filled'](['password'], [])).toBe(
      'Le mot de passe a été rempli à partir de votre texte collé.',
    );
  });
});
