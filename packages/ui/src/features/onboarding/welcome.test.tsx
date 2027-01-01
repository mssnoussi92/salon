// Welcome (S01; US-01, 05 §4.1) in the real shell and focus engine: the same screen on the TV, the
// laptop, the phone and the Fold, its words by what the home server offers, the keys and their focus map
// (05 §5.4), Try again, the start-up problem, and French.
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { homeEn } from '../home/messages.en.ts';
import { receiveEn } from '../handoff/receive-messages.en.ts';
import { shellEn } from '../../shell/messages.en.ts';
import { onboardingEn } from './messages.en.ts';
import { onboardingFr } from './messages.fr.ts';
import {
  ABOUT_HEADING,
  FORM_PAGE,
  settle,
  startWelcome,
  stopWelcomes,
  sync,
  type Welcome,
} from './test-support.tsx';

afterEach(stopWelcomes);

const en = onboardingEn;
const RECEIVE = receiveEn['handoff.receive.open'];
const NOON = new Date(2026, 11, 8, 13, 0).getTime();

const keys = (w: Welcome): (string | null)[] =>
  [...w.host.querySelectorAll('main button')].map((b) => b.textContent);

const ok = async (w: Welcome): Promise<void> => {
  w.press('ok');
  w.press('ok', 'up');
  await settle();
};

/** A home server that keeps quiet until the test says otherwise. */
function silentServer() {
  const silent = writable(true);
  const available = writable(false);
  let answer: () => void = () => undefined;
  const ask = vi.fn<() => Promise<void>>(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  return {
    options: { receive: available, server: { silent, ask } },
    ask,
    /** The ask ends: the server offers the handoff, or not, or still says nothing. */
    async answers(how: 'handoff' | 'nothing' | 'silence'): Promise<void> {
      sync(() => {
        available.set(how === 'handoff');
        silent.set(how === 'silence');
        answer();
      });
      await settle();
    },
  };
}

describe('Welcome on the TV and the laptop (05 §4.1)', () => {
  it.each(['tv', 'desktop'] as const)(
    '%s: greets, says that Salon has nothing of its own, and offers Add an account and About only (US-01 AC1, AC2)',
    async (uiMode) => {
      const w = await startWelcome({ uiMode, now: NOON });
      expect(w.heading()).toBe(homeEn['home.greeting.afternoon']);
      expect(w.text()).toContain(en['onboarding.welcome.start']);
      expect(w.text()).toContain(en['onboarding.welcome.note']);
      expect(w.text()).toContain(en['onboarding.welcome.rights']);
      expect(keys(w)).toEqual([en['onboarding.welcome.add'], en['onboarding.welcome.about']]);
      expect(w.host.querySelector('main img, main a[href], main input')).toBeNull();
      expect(w.text()).not.toMatch(/https?:|\.example/);
      expect(w.writes).toEqual(['#/welcome']);
      expect(w.focused()).toBe('add');
    },
  );

  it('Left and Right walk the keys, About is the last, and nothing wraps (05 §5.4)', async () => {
    const w = await startWelcome({ uiMode: 'tv', receive: writable(true) });
    const seen = [w.focused()];
    for (const key of ['right', 'right', 'right', 'left', 'down', 'left', 'left'] as const) {
      w.press(key);
      seen.push(w.focused());
    }
    expect(seen).toEqual(['receive', 'add', 'about', 'about', 'add', 'add', 'receive', 'receive']);
  });

  it('OK on Add an account opens the form, on About, About; Back comes back on the same key', async () => {
    const w = await startWelcome({ uiMode: 'tv' });
    await ok(w);
    expect(w.heading()).toBe(FORM_PAGE);
    expect(w.writes[w.writes.length - 1]).toBe('#/accounts/new');
    w.press('back');
    await settle();
    expect(w.focused()).toBe('add');
    w.press('right');
    await ok(w);
    expect(w.heading()).toBe(ABOUT_HEADING);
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

  it('says why it opened when Salon had an account (WSK-02), in place of what to do', async () => {
    const w = await startWelcome({ uiMode: 'tv', problem: 'storage-lost' });
    expect(w.text()).toContain(en['onboarding.welcome.lost']);
    expect(w.text()).not.toContain(en['onboarding.welcome.start']);
    expect(w.focused()).toBe('add');
    sync(() => w.problem.set('not-opened'));
    expect(w.text()).toContain(en['onboarding.welcome.notopened']);
    sync(() => w.problem.set(null));
    expect(w.text()).toContain(en['onboarding.welcome.start']);
  });

  it('is in French with the French interface', async () => {
    const w = await startWelcome({ uiMode: 'tv', locale: 'fr-FR', receive: writable(true) });
    expect(w.text()).toContain(onboardingFr['onboarding.welcome.phone']);
    expect(w.text()).toContain(onboardingFr['onboarding.welcome.note']);
    expect(w.text()).toContain(onboardingFr['onboarding.welcome.rights']);
    w.button(onboardingFr['onboarding.welcome.type']);
    w.button(onboardingFr['onboarding.welcome.about']);
  });
});

describe('with the home server (US-05a; 05 §4.1)', () => {
  it('the TV: Receive from my phone first, then Type it here; the laptop never receives', async () => {
    const tv = await startWelcome({ uiMode: 'tv', receive: writable(true) });
    expect(keys(tv)).toEqual([
      RECEIVE,
      en['onboarding.welcome.type'],
      en['onboarding.welcome.about'],
    ]);
    expect(tv.text()).toContain(en['onboarding.welcome.phone']);
    expect(tv.focused()).toBe('receive');
    stopWelcomes();
    const laptop = await startWelcome({ uiMode: 'desktop', receive: writable(true) });
    expect(keys(laptop)).toEqual([en['onboarding.welcome.add'], en['onboarding.welcome.about']]);
    expect(laptop.text()).toContain(en['onboarding.welcome.start']);
  });

  it('its answer comes late: Receive takes the focus, unless a key was pressed', async () => {
    const receive = writable(false);
    const w = await startWelcome({ uiMode: 'tv', receive });
    sync(() => receive.set(true));
    expect(w.focused()).toBe('receive');
    stopWelcomes();
    const late = writable(false);
    const pressed = await startWelcome({ uiMode: 'tv', receive: late });
    pressed.press('right');
    sync(() => late.set(true));
    expect(pressed.focused()).toBe('about');
  });

  it('expected and silent: says so, and Try again asks it once', async () => {
    const server = silentServer();
    const w = await startWelcome({ uiMode: 'tv', ...server.options });
    expect(w.text()).toContain(en['onboarding.welcome.silent']);
    expect(keys(w)).toEqual([
      en['onboarding.welcome.add'],
      en['onboarding.welcome.again'],
      en['onboarding.welcome.about'],
    ]);
    expect(w.focused()).toBe('add');
    w.press('right');
    await ok(w);
    await ok(w);
    expect(server.ask).toHaveBeenCalledOnce();
    // Still nothing: the key stays, and can be pressed again.
    await server.answers('silence');
    expect(w.focused()).toBe('again');
    await ok(w);
    expect(server.ask).toHaveBeenCalledTimes(2);
    // It answers: the focus is on what it brings, never lost.
    await server.answers('handoff');
    expect(keys(w)).not.toContain(en['onboarding.welcome.again']);
    expect(w.focused()).toBe('receive');
  });

  it('the Android app: a silent server leaves Receive, which leads to its address (AND-03)', async () => {
    const server = silentServer();
    const receive = writable(true);
    const w = await startWelcome({ uiMode: 'tv', ...server.options, receive });
    expect(w.text()).toContain(en['onboarding.welcome.silent']);
    expect(keys(w)).toEqual([
      RECEIVE,
      en['onboarding.welcome.type'],
      en['onboarding.welcome.again'],
      en['onboarding.welcome.about'],
    ]);
    stopWelcomes();
    vi.stubEnv('SALON_ANDROID', '');
    const onWeb = await startWelcome({ uiMode: 'tv', ...server.options, receive });
    expect(onWeb.text()).toContain(en['onboarding.welcome.phone']);
    vi.unstubAllEnvs();
  });

  it('answers Try again without the handoff: the focus is on Add an account', async () => {
    const server = silentServer();
    const w = await startWelcome({ uiMode: 'tv', ...server.options });
    w.press('right');
    await ok(w);
    await server.answers('nothing');
    expect(w.focused()).toBe('add');
    expect(w.text()).toContain(en['onboarding.welcome.start']);
  });
});

describe('Welcome on the phone (05 §4.1)', () => {
  it('the same words, Add an account in the slot and About under it; no field, so no keyboard', async () => {
    const w = await startWelcome({ uiMode: 'touch', now: NOON });
    expect(w.heading()).toBe(homeEn['home.greeting.afternoon']);
    expect(w.text()).toContain(en['onboarding.welcome.start']);
    expect(w.text()).toContain(en['onboarding.welcome.rights']);
    expect(w.host.querySelector('input, textarea')).toBeNull();
    sync(() => w.button(en['onboarding.welcome.add']).click());
    await settle();
    expect(w.heading()).toBe(FORM_PAGE);
    sync(() => void w.shell.context.navigation.back());
    await settle();
    sync(() => w.button(en['onboarding.welcome.about']).click());
    await settle();
    expect(w.heading()).toBe(ABOUT_HEADING);
  });

  it('Try again is beside it while the home server is silent, and never Receive', async () => {
    const server = silentServer();
    const w = await startWelcome({ uiMode: 'touch', ...server.options });
    sync(() => w.button(en['onboarding.welcome.again']).click());
    expect(server.ask).toHaveBeenCalledOnce();
    await server.answers('handoff');
    expect(w.text()).not.toContain(RECEIVE);
    expect(w.text()).not.toContain(en['onboarding.welcome.again']);
  });

  it('a switch of the interface mode keeps the screen (US-15 AC4)', async () => {
    const w = await startWelcome({ uiMode: 'touch' });
    w.choose('tv');
    await settle();
    expect(w.focused()).toBe('about');
  });
});
