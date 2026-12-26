// Content → Hidden from Salon's categories (US-72 AC12; ADR-0024 §7), in the three UI modes: how many, their
// names, one put back, and a device that keeps nothing. happy-dom, the real shell, focus engine and kit.
import type { SalonCategoryId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  settle,
  startSettings,
  stopSettings,
  sync,
  type SettingsOptions,
} from './test-support.tsx';
import type { SettingsSalon } from './types.ts';

afterEach(stopSettings);

function salonOf(...ids: SalonCategoryId[]) {
  const value = writable<{ readonly hidden: readonly SalonCategoryId[] }>({ hidden: ids });
  const show = vi.fn<SettingsSalon['show']>((id) => {
    value.set({ hidden: value.get().hidden.filter((each) => each !== id) });
    return Promise.resolve();
  });
  return { value, show };
}

const row = (): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>('[data-focus-id$="row.salon-hidden"]');
const items = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

async function start(salon: SettingsSalon | null, options: SettingsOptions = {}) {
  const s = await startSettings({ salon: () => Promise.resolve(salon), ...options });
  if (options.uiMode !== 'touch') sync(() => s.button('Content').click());
  await settle();
  return s;
}

const adult = { showAdult: writable(false), setShowAdult: () => Promise.resolve() };

describe('what Hide took off Salon’s list', () => {
  it.each(['tv', 'desktop', 'touch'] as const)(
    'the %s: how many, then each by its section and its name; one chosen is back, and is said',
    async (uiMode) => {
      const salon = salonOf('live/ar/sport', 'movie/fr/comedy');
      const s = await start(salon, { uiMode, adult });
      expect(row()?.textContent).toContain('Hidden from Salon’s categories');
      expect(row()?.textContent).toContain('2');
      sync(() => row()?.click());
      await settle();
      expect(items().map((each) => each.textContent)).toEqual([
        'Live TV · Arabic · Sport',
        'Movies · French · Comedy',
      ]);
      sync(() => items()[0]?.click());
      await settle();
      expect(salon.show).toHaveBeenCalledExactlyOnceWith('live/ar/sport');
      expect(s.toasts()).toEqual(['Live TV · Arabic · Sport is back in the list.']);
      expect(row()?.textContent).toContain('1');
    },
  );

  it('the last one back: the row stays for this visit, with nothing behind it', async () => {
    const salon = salonOf('live/ar/sport');
    await start(salon, { uiMode: 'tv', adult });
    sync(() => row()?.click());
    await settle();
    sync(() => items()[0]?.click());
    await settle();
    expect(row()?.getAttribute('aria-disabled')).toBe('true');
    sync(() => row()?.click());
    await settle();
    expect(items()).toEqual([]);
  });

  it('nothing hidden, one account, or an entry that Salon no longer has: no row', async () => {
    for (const salon of [salonOf(), null, salonOf('movie/fr/gone' as never)]) {
      await start(salon, { adult });
      expect(row()).toBeNull();
      stopSettings();
    }
  });

  it('a device that keeps nothing says so', async () => {
    const salon = { ...salonOf('live/ar/sport'), show: () => Promise.reject(new Error('full')) };
    const s = await start(salon, { adult });
    sync(() => row()?.click());
    await settle();
    sync(() => items()[0]?.click());
    await settle();
    expect(s.toasts()).toEqual([
      'That didn’t change: this device couldn’t keep the choice. Try again.',
    ]);
  });
});
