// The rail of Salon's own categories says every word of ours whole (US-72; 05 §4.6), on the TV and on the
// laptop, in both languages: each theme, each country set in under its entry, and the way to the provider's
// list and back. In a real Chromium with the app's own font: what fits is so many letters of it.
import { COUNTRY_IDS, salonCategoryOf, THEMES_OF, type SalonCategoryId } from '@salon/core/domain';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import { group, MONDAY, row, source } from './grouped.test-support.ts';
import { channelsOf, entry, fakeSalon, railOf, salonAccounts } from './salon.test-support.ts';
import { settle, startLive, stopLive } from './test-support.tsx';

beforeAll(async () => {
  addGlobalStyles();
  const font = document.createElement('style');
  font.textContent = appFontCss();
  document.head.append(font);
  await latinFontLoaded();
});
afterEach(stopLive);

const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '');

const WORDS = {
  'fr-FR': {
    way: 'Du fournisseur',
    whole: 'Catégories du fournisseur',
    back: 'Catégories de Salon',
  },
  'en-GB': { way: 'From the provider', whole: 'Provider’s categories', back: 'Salon’s categories' },
} as const;

it.each(
  (
    [
      ['tv', 960, 540],
      ['tv', 1920, 1080],
      ['desktop', 1366, 768],
    ] as const
  ).flatMap(([uiMode, width, height]) =>
    (['fr-FR', 'en-GB'] as const).map((locale) => ({ uiMode, width, height, locale })),
  ),
)('$uiMode, $width, $locale: no word of it is cut', async ({ uiMode, width, height, locale }) => {
  await page.viewport(width, height);
  const entries = THEMES_OF.live.flatMap((theme, n) => {
    const id = `live/ar/${theme}` as SalonCategoryId;
    if (salonCategoryOf(id) === undefined) return [];
    return [entry(id, n + 1, [MONDAY], theme === 'general' ? COUNTRY_IDS : [])];
  });
  const salon = fakeSalon(railOf(entries));
  for (const { category } of entries) {
    salon.setChannels(category.id, channelsOf([row(source(1, MONDAY))]));
  }
  const accounts = salonAccounts(salon);
  accounts.lists.rail.mockResolvedValue({ groups: [group('News', 1, [MONDAY])], notes: [] });
  accounts.lists.channels.mockResolvedValue({ rows: [row(source(1, MONDAY))], notes: [] });
  const l = await startLive({ uiMode, locale, viewport: { width, height }, accounts });
  const rows = (): HTMLElement[] => [
    ...l.host.querySelectorAll<HTMLElement>('main nav [data-focus-index]'),
  ];
  const seen = new Set<string | undefined>();
  const cut = new Set<string>();
  const look = (): void => {
    for (const each of rows()) {
      seen.add(each.dataset['focusIndex']);
      for (const words of each.querySelectorAll<HTMLElement>('span, bdi')) {
        if (
          words.scrollWidth > words.clientWidth &&
          getComputedStyle(words).overflowX === 'hidden'
        ) {
          cut.add(plain(words.textContent));
        }
      }
    }
  };
  // Nothing opens on the way: the test's clock stands still, and the countries stay.
  l.press('left');
  const all = entries.length + COUNTRY_IDS.length + 1;
  for (let i = 0; i < all; i += 1) {
    await settle();
    look();
    l.press('down');
  }
  await settle();
  look();
  expect(seen.size).toBe(all);
  expect([...cut]).toEqual([]);
  const at = (index: number): HTMLElement | undefined =>
    rows().find((each) => each.dataset['focusIndex'] === String(index));
  const last = at(all - 1);
  const { way, whole, back } = WORDS[locale];
  expect(plain(last?.textContent)).toBe(way);
  expect(plain(last?.getAttribute('aria-label'))).toBe(whole);

  l.press('ok');
  await settle();
  expect(plain(at(0)?.textContent)).toBe(back);
  look();
  expect([...cut]).toEqual([]);
});
