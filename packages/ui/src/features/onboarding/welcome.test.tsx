// Welcome (S01; US-01, 05 §4.1) in the real shell and focus engine, with a stand-in account form:
// the content-free words, the two actions, the focus map (05 §5.4), keys, mouse and touch, the
// phone and desktop's one screen with the form, the start-up problem, and French.
import { afterEach, describe, expect, it } from 'vitest';
import { shellEn } from '../../shell/messages.en.ts';
import { shellFr } from '../../shell/messages.fr.ts';
import { onboardingEn } from './messages.en.ts';
import { onboardingFr } from './messages.fr.ts';
import {
  ABOUT_HEADING,
  FORM_FIELD,
  FORM_HEADING,
  FORM_PAGE,
  settle,
  startWelcome,
  stopWelcomes,
  sync,
} from './test-support.tsx';

afterEach(stopWelcomes);

const en = onboardingEn;

describe('the TV welcome (05 §4.1 TV wireframe)', () => {
  it('says what Salon is, offers Add an account and About only, and ends with the disclaimer (US-01 AC1, AC2)', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    expect(w.heading()).toBe(shellEn['shell.app.name']);
    expect(w.text()).toContain(en['onboarding.welcome.lead']);
    expect(w.text()).toContain(en['onboarding.welcome.note']);
    expect(w.text()).toContain(en['onboarding.welcome.rights']);
    // Two actions, and nothing of its own: no image, no link, no address (US-01 AC1).
    const buttons = [...w.host.querySelectorAll('main button')].map((b) => b.textContent);
    expect(buttons).toEqual([en['onboarding.welcome.about'], en['onboarding.welcome.add']]);
    expect(w.host.querySelector('main img, main a[href], main input')).toBeNull();
    expect(w.text()).not.toMatch(/https?:|\.example/);
    // The form waits for Add an account: TV types on its own screen (05 §4.2).
    expect(w.text()).not.toContain(FORM_HEADING);
    expect(w.writes).toEqual(['#/welcome']);
  });

  it('focuses Add an account; Up reaches About and Down comes back (05 §5.4)', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    expect(w.focused()).toBe('add');
    expect(document.activeElement?.textContent).toBe(en['onboarding.welcome.add']);
    w.press('up');
    expect(w.focused()).toBe('about');
    // No wrapping and nothing past the edges (05 §5.3 rule 3).
    w.press('up');
    w.press('right');
    expect(w.focused()).toBe('about');
    w.press('down');
    expect(w.focused()).toBe('add');
    w.press('down');
    w.press('left');
    expect(w.focused()).toBe('add');
  });

  it('OK on Add an account opens the form; Back comes back to the welcome, on Add an account', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    w.press('ok');
    w.press('ok', 'up');
    await settle();
    expect(w.heading()).toBe(FORM_PAGE);
    expect(w.writes[w.writes.length - 1]).toBe('#/accounts/new');
    w.press('back');
    await settle();
    expect(w.heading()).toBe(shellEn['shell.app.name']);
    expect(w.focused()).toBe('add');
  });

  it('OK on About opens About (US-01 AC2); Back comes back on About', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    w.press('up');
    w.press('ok');
    w.press('ok', 'up');
    await settle();
    expect(w.heading()).toBe(ABOUT_HEADING);
    expect(w.writes[w.writes.length - 1]).toBe('#/about');
    w.press('back');
    await settle();
    expect(w.focused()).toBe('about');
  });

  it('Back at the welcome asks "Leave Salon?" with Stay focused (05 §5.2 row 10)', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    w.press('back');
    expect(w.host.querySelector('[role="dialog"]')?.textContent).toContain(
      shellEn['shell.leave.title'],
    );
    expect(document.activeElement?.textContent).toBe(shellEn['shell.leave.stay']);
  });

  it('works with a pointer: a click on either action (05 §5.6)', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    sync(() => w.button(en['onboarding.welcome.add']).click());
    await settle();
    expect(w.heading()).toBe(FORM_PAGE);
    sync(() => void w.shell.context.navigation.back());
    await settle();
    sync(() => w.button(en['onboarding.welcome.about']).click());
    await settle();
    expect(w.heading()).toBe(ABOUT_HEADING);
  });

  it('says why it opened when Salon had an account (WSK-02), as a notice that never takes the focus', async () => {
    const w = await startWelcome({ uiMode: 'tv', problem: 'storage-lost' });
    expect(w.text()).toContain(en['onboarding.welcome.lost']);
    expect(w.focused()).toBe('add');
    sync(() => w.problem.set('not-opened'));
    expect(w.text()).toContain(en['onboarding.welcome.notopened']);
    expect(w.text()).not.toContain(en['onboarding.welcome.lost']);
    sync(() => w.problem.set(null));
    expect(w.text()).not.toContain(en['onboarding.welcome.notopened']);
  });

  it('is in French with the French interface', async () => {
    const w = await startWelcome({ uiMode: 'tv', locale: 'fr-FR' });
    expect(w.heading()).toBe(shellFr['shell.app.name']);
    expect(w.text()).toContain(onboardingFr['onboarding.welcome.lead']);
    expect(w.text()).toContain(onboardingFr['onboarding.welcome.note']);
    expect(w.text()).toContain(onboardingFr['onboarding.welcome.rights']);
    w.button(onboardingFr['onboarding.welcome.add']);
    w.button(onboardingFr['onboarding.welcome.about']);
  });
});

describe('the phone and desktop welcome: one screen with the form (05 §4.1)', () => {
  it('shows the name and About, the form in place, and the disclaimer; no Add an account', async () => {
    const w = await startWelcome();
    expect(w.text()).toContain(shellEn['shell.app.name']);
    expect(w.heading()).toBe(FORM_HEADING);
    w.button(en['onboarding.welcome.about']);
    w.button(FORM_FIELD);
    expect(w.text()).toContain(en['onboarding.welcome.rights']);
    expect(w.text()).not.toContain(en['onboarding.welcome.add']);
    expect(w.host.querySelector('main img')).toBeNull();
    expect(w.forms).toHaveLength(1);
  });

  it('the desktop keyboard starts in the form; Up from its first control reaches About', async () => {
    const w = await startWelcome();
    expect(w.focused()).toBe('field');
    w.press('up');
    expect(w.focused()).toBe('about');
    w.press('down');
    expect(w.focused()).toBe('field');
  });

  it('on the phone no field takes the focus at start, so the keyboard stays closed', async () => {
    const w = await startWelcome({ uiMode: 'touch' });
    expect(w.focused()).toBe('about');
    expect(w.heading()).toBe(FORM_HEADING);
  });

  it('leaves the start-up problem to the form, which says it beside its fields', async () => {
    const w = await startWelcome({ problem: 'storage-lost' });
    expect(w.text()).not.toContain(en['onboarding.welcome.lost']);
  });

  it('About opens on a tap and Back brings the form back from its snapshot', async () => {
    const w = await startWelcome({ uiMode: 'touch' });
    const [first] = w.forms;
    sync(() => w.button(en['onboarding.welcome.about']).click());
    await settle();
    expect(w.heading()).toBe(ABOUT_HEADING);
    // Covered: the form's model was asked for its snapshot, then closed with the welcome's.
    expect(first?.snapshot).toHaveBeenCalledOnce();
    expect(first?.dispose).toHaveBeenCalledOnce();
    sync(() => void w.shell.context.navigation.back());
    await settle();
    expect(w.heading()).toBe(FORM_HEADING);
    const [, second] = w.forms;
    expect(second?.restore).toHaveBeenCalledWith({ typed: 1 });
  });

  it('keeps the form’s model across a UI-mode switch (US-15 AC4)', async () => {
    const w = await startWelcome();
    w.choose('tv');
    expect(w.heading()).toBe(shellEn['shell.app.name']);
    w.choose('desktop');
    expect(w.heading()).toBe(FORM_HEADING);
    expect(w.forms).toHaveLength(1);
    expect(w.forms[0]?.dispose).not.toHaveBeenCalled();
  });
});
