// The ways to the home server's page in the Android app (AND-03; 05 §4.1, §4.10, §4.12): its row under
// Accounts, Welcome while the server is silent, Search without one.
import { writable } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { receiveEn } from '../handoff/receive-messages.en.ts';
import { onboardingEn } from '../onboarding/messages.en.ts';
import { startWelcome, stopWelcomes } from '../onboarding/test-support.tsx';
import { found, startSearch, stopSearch, viewport } from '../search/test-support.tsx';
import { visibleSections } from '../settings/sections.ts';
import { stubPage } from '../settings/test-support.tsx';
import { settle } from '../../shell/test-support.tsx';
import { homeServerEn as en } from './messages.en.ts';

// The Android app's words and rows: read as the modules load, so before them (ui/src/assets.d.ts).
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));

afterEach(() => {
  stopWelcomes();
  stopSearch();
});

const ADDRESS = '/settings/server';

it('Settings: a row of Accounts, in the Android app alone', () => {
  const deps = { accounts: '/accounts', pages: { homeserver: stubPage('Home server') } };
  expect(visibleSections(deps)[0]).toEqual({ id: 'accounts', rows: ['accounts', 'homeserver'] });
  vi.stubEnv('SALON_ANDROID', '');
  expect(visibleSections(deps)[0]?.rows).toEqual(['accounts']);
  vi.stubEnv('SALON_ANDROID', '1');
});

it('Welcome on a TV: with a silent server, its words, and Receive beside Try again', async () => {
  const w = await startWelcome({
    uiMode: 'tv',
    receive: writable(true),
    server: { silent: writable(true), ask: () => Promise.resolve() },
  });
  expect(w.text()).toContain(onboardingEn['onboarding.welcome.silent']);
  const keys = [...w.host.querySelectorAll('button')].map((each) => each.textContent);
  expect(keys).toEqual(
    expect.arrayContaining([
      receiveEn['handoff.receive.open'],
      onboardingEn['onboarding.welcome.again'],
    ]),
  );
});

describe('Search without a server', () => {
  let i18n: I18n;
  beforeAll(async () => {
    i18n = await createI18n({ deviceLanguage: 'en-GB' });
  });
  const start = () => {
    viewport(960, 540);
    return startSearch({ i18n, mode: 'tv', server: ADDRESS });
  };

  it('says what one would add, one press from the field, before anything is typed', async () => {
    const s = await start();
    expect(s.words()).toContain(en['server.search']);
    s.press('down');
    expect(document.activeElement?.textContent).toBe(en['server.type']);
    s.press('ok');
    await settle();
    expect(s.path()).toBe(ADDRESS);
  });

  it('and when nothing is found, never while an account still answers', async () => {
    const s = await start();
    s.write('zz');
    s.search.answer(found('zz', {}, { busy: true }));
    expect(s.words()).not.toContain(en['server.search']);
    s.search.answer(found('zz'));
    expect(s.words()).toContain('No matches for “zz”');
    expect(s.words()).toContain(en['server.search']);
  });
});
