// Accounts → Live TV from every account (US-66 AC2, AC3, US-67; 05 §4.12.4; ADR-0020 §4.1) by
// keys, mouse and touch in the three UI modes, in English and French. happy-dom, the real shell,
// focus engine, kit and UI mode; CORE-19d's setting faked. Made-up nicknames only.
import { afterEach, describe, expect, it } from 'vitest';
import { account, fakeAccounts } from '../accounts/test-support.tsx';
import { fakeLiveTogether, settle, startSettings, stopSettings, sync } from './test-support.tsx';

afterEach(stopSettings);

const liveSwitch = (): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button[role="switch"]')].find(
    (each) =>
      each.textContent?.startsWith('Live TV') === true || each.textContent?.startsWith('TV'),
  );
  if (found === undefined) throw new Error('no Live TV switch');
  return found;
};

const paneTitle = (): string | undefined =>
  document.querySelector('section h2')?.textContent ?? undefined;

describe('Live TV from every account on TV (the Accounts pane)', () => {
  it('under Manage accounts, on, with its help line; OK turns it off and says so', async () => {
    const live = fakeLiveTogether();
    const s = await startSettings({ uiMode: 'tv', liveTogether: live });
    expect(paneTitle()).toBe('Accounts');
    s.press('right');
    expect(s.focused()).toBe('row.accounts');
    s.press('down');
    expect(s.focused()).toBe('row.live-together');
    expect(liveSwitch().getAttribute('aria-checked')).toBe('true');
    expect(liveSwitch().textContent).toBe('Live TV from every accountOn');
    expect(s.host.textContent).toContain(
      'Under All accounts, Live TV puts every account’s channels together.',
    );
    s.press('ok');
    await settle();
    expect(live.calls).toHaveBeenCalledExactlyOnceWith(false);
    expect(liveSwitch().getAttribute('aria-checked')).toBe('false');
    expect(s.toasts()).toEqual(['Live TV from every account, off']);
    // The focus stays; OK again turns it on, and the new toast replaces the old.
    expect(s.focused()).toBe('row.live-together');
    s.press('ok');
    await settle();
    expect(live.calls).toHaveBeenLastCalledWith(true);
    expect(s.toasts()).toEqual(['Live TV from every account, on']);
  });

  it('with one account chosen, its help line says it acts under All accounts', async () => {
    const live = fakeLiveTogether();
    live.view.view.set('one');
    const s = await startSettings({ uiMode: 'tv', liveTogether: live });
    expect(s.host.textContent).toContain('Acts when All accounts is shown.');
    expect(s.host.textContent).not.toContain('Live TV puts every account’s channels together');
    sync(() => live.view.view.set('all'));
    expect(s.host.textContent).toContain('Live TV puts every account’s channels together');
  });

  it('a failed write puts the switch back and says so', async () => {
    const live = fakeLiveTogether();
    live.failing = true;
    const s = await startSettings({ uiMode: 'tv', liveTogether: live });
    s.press('right');
    s.press('down');
    s.press('ok');
    await settle();
    expect(live.calls).toHaveBeenCalledWith(false);
    expect(liveSwitch().getAttribute('aria-checked')).toBe('true');
    expect(s.toasts()).toEqual([
      'That didn’t change: this device couldn’t keep the choice. Try again.',
    ]);
  });

  it('in French, in 05 §4.12.4’s words', async () => {
    const live = fakeLiveTogether();
    const s = await startSettings({ uiMode: 'tv', locale: 'fr-FR', liveTogether: live });
    expect(liveSwitch().textContent).toBe('TV en direct de tous les comptesActivé');
    expect(s.host.textContent).toContain(
      'Avec Tous les comptes, la TV en direct réunit les chaînes de chaque compte.',
    );
    s.press('right');
    s.press('down');
    s.press('ok');
    await settle();
    expect(s.toasts()).toEqual(['TV en direct de tous les comptes\u202F: désactivé']);
    sync(() => live.view.view.set('one'));
    expect(s.host.textContent).toContain('S’applique quand Tous les comptes est affiché.');
  });
});

describe('Live TV from every account with one saved account (US-66 AC3)', () => {
  it('is not shown: Accounts has Manage accounts alone', async () => {
    const one = fakeLiveTogether(fakeAccounts([account(1, { isActive: true })]));
    const s = await startSettings({ uiMode: 'tv', liveTogether: one });
    s.press('right');
    expect(s.focused()).toBe('row.accounts');
    s.press('down');
    expect(s.focused()).toBe('row.accounts');
    expect(document.querySelector('button[role="switch"]')).toBeNull();
  });
});

describe('Live TV from every account by mouse and touch', () => {
  it('desktop: a click turns it off', async () => {
    const live = fakeLiveTogether();
    const s = await startSettings({ uiMode: 'desktop', liveTogether: live });
    sync(() => liveSwitch().click());
    expect(live.on.get()).toBe(false);
    await settle();
    expect(s.toasts()).toEqual(['Live TV from every account, off']);
  });

  it('touch: under Accounts in the grouped list, after Manage accounts; a tap turns it off', async () => {
    const live = fakeLiveTogether();
    const s = await startSettings({ uiMode: 'touch', liveTogether: live });
    const accounts = [...document.querySelectorAll('section')].find(
      (section) => section.querySelector('h2')?.textContent === 'Accounts',
    );
    const words = accounts?.textContent ?? '';
    expect(words.indexOf('Manage accounts')).toBeGreaterThanOrEqual(0);
    expect(words.indexOf('Manage accounts')).toBeLessThan(
      words.indexOf('Live TV from every account'),
    );
    sync(() => liveSwitch().click());
    expect(live.on.get()).toBe(false);
    await settle();
    expect(s.toasts()).toEqual(['Live TV from every account, off']);
  });
});
