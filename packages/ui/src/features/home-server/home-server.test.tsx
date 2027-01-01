// The home server's page in Settings (AND-03; 05 §4.12.5), in the real shell: where its row is, the field
// with a remote and by touch, the words of each answer, and Salon starting again. Invented addresses only.
import { writable, type UiMode } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { warmUp } from '../../shell/test-support.tsx';
import { manualClock } from '../player/test-support.tsx';
import {
  settle,
  startSettings,
  stopSettings,
  sync,
  type SettingsHarness,
} from '../settings/test-support.tsx';
import { homeServerPage } from './index.ts';
import { homeServerEn as en } from './messages.en.ts';
import { homeServerFr as fr } from './messages.fr.ts';
import { RESTART_AFTER_MS } from './server-model.ts';
import type { HomeServerAddress, ServerOutcome } from './types.ts';

// The Android app's words and rows: read as the modules load, so before them (ui/src/assets.d.ts).
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));

warmUp(() => import('./server-screen.tsx'));
afterEach(stopSettings);

interface Setup {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  readonly kept?: string;
  readonly open?: string;
}

async function start({ uiMode = 'tv', locale, kept, open = '/settings/server' }: Setup = {}) {
  const origin = writable<string | null>(kept ?? null);
  const outcome: { next: ServerOutcome } = { next: 'kept' };
  const server = {
    origin: () => origin.get(),
    use: vi.fn<HomeServerAddress['use']>(() => Promise.resolve(outcome.next)),
    forget: vi.fn(() => {
      origin.set(null);
      return true;
    }),
    restart: vi.fn(),
  };
  const clock = manualClock();
  const s = await startSettings({
    uiMode,
    open,
    clock,
    ...(locale === undefined ? {} : { locale }),
    pages: { homeserver: homeServerPage(server) },
    serverAddress: server.origin,
  });
  return { s, server, clock, outcome };
}

const field = (s: SettingsHarness): HTMLInputElement => {
  const input = s.host.querySelector('input');
  if (input === null) throw new Error('no field');
  return input;
};

function write(s: SettingsHarness, text: string): void {
  sync(() => {
    const input = field(s);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const words = (s: SettingsHarness): string => s.host.textContent ?? '';

describe('the home server in Settings', () => {
  it('is a row of Accounts, which says the address or that there is none', async () => {
    const { s } = await start({ open: '/settings' });
    expect(words(s)).toContain(en['server.none']);
    s.press('right');
    s.press('down');
    expect(s.focused()).toBe('row.homeserver');
    expect(s.heading()).toBe(en['server.title']);
    expect(s.wall()).toBe(en['server.hint']);
    s.press('ok');
    await settle();
    expect(s.heading()).toBe(en['server.title']);
    expect(words(s)).toContain(en['server.lead']);
    stopSettings();

    const other = await start({ open: '/settings', kept: 'http://salon.example' });
    expect(words(other.s)).toContain('http://salon.example');
  });

  it('by touch, on the page of Accounts, with its line', async () => {
    const { s } = await start({ uiMode: 'touch', open: '/settings/accounts' });
    expect(words(s)).toContain(en['server.hint']);
    sync(() => s.button(en['server.title']).click());
    await settle();
    expect(s.heading()).toBe(en['server.title']);
    expect(field(s)).toBeTruthy();
  });
});

describe('the home server’s page with a remote', () => {
  it('starts on the field without its keyboard; Enter asks the server, and Salon starts again', async () => {
    const { s, server, clock } = await start();
    expect(s.focused()).toBe('address');
    expect(document.activeElement).not.toBe(field(s));
    s.press('ok');
    expect(document.activeElement).toBe(field(s));
    write(s, 'salon.example');
    s.press('ok');
    expect(s.focused()).toBe('use');
    expect(server.use.mock.calls.map(([typed]) => typed)).toEqual(['salon.example']);
    await settle();
    expect(words(s)).toContain(en['server.kept']);
    clock.advance(RESTART_AFTER_MS);
    expect(server.restart).toHaveBeenCalledOnce();
  });

  it.each([
    ['not-an-address', 'server.wrong.address', 'address'],
    ['not-salon', 'server.wrong.salon', 'address'],
    ['unreachable', 'server.wrong.unreachable', 'address'],
    ['offline', 'server.wrong.offline', 'use'],
    ['not-kept', 'server.wrong.kept', 'use'],
  ] as const)('%s: says why, in the field’s place or on the key', async (next, key, focus) => {
    const { s, server, outcome } = await start({ locale: 'fr-FR' });
    outcome.next = next;
    write(s, 'salon.example');
    s.press('down');
    s.press('ok');
    await settle();
    expect(words(s)).toContain(fr[key]);
    expect(s.focused()).toBe(focus);
    expect(field(s).value).toBe('salon.example');
    expect(server.restart).not.toHaveBeenCalled();
  });

  it('the key says why it does nothing yet, and with the field emptied takes the server away', async () => {
    const { s, server } = await start();
    s.press('down');
    s.press('ok');
    expect(words(s)).toContain(en['server.empty']);
    expect(server.use).not.toHaveBeenCalled();
    stopSettings();

    const other = await start({ kept: 'http://salon.example' });
    expect(field(other.s).value).toBe('http://salon.example');
    write(other.s, '');
    other.s.press('down');
    expect(words(other.s)).toContain(en['server.remove']);
    other.s.press('ok');
    await settle();
    expect(other.server.forget).toHaveBeenCalledOnce();
    expect(words(other.s)).toContain(en['server.removed']);
    // Until Salon starts again the key still says what it did, and asks for nothing.
    expect(words(other.s)).toContain(en['server.remove']);
    expect(words(other.s)).not.toContain(en['server.use']);
    expect(words(other.s)).not.toContain(en['server.empty']);
  });

  it('the keyboard’s Enter on the emptied field goes to the key, which alone takes the server away', async () => {
    const { s, server } = await start({ kept: 'http://salon.example' });
    s.press('ok');
    expect(document.activeElement).toBe(field(s));
    write(s, '');
    s.press('ok');
    expect(s.focused()).toBe('use');
    expect(words(s)).toContain(en['server.remove']);
    expect(server.forget).not.toHaveBeenCalled();
    s.press('ok');
    await settle();
    expect(server.forget).toHaveBeenCalledOnce();
    expect(server.use).not.toHaveBeenCalled();
  });
});
