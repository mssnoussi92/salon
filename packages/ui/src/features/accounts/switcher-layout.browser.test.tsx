// The accounts' sheet in a real Chromium with the real stylesheets (UI-13b b7; 05 §2.16, §4.4, §5.3): the
// household's 22 accounts, long names, in French. It opens on the account in use with two rows over it, a
// held arrow keeps the focus in sight, the category's group is always whole and one press away; on touch
// there is one thing that scrolls. What the rows say and do: switcher.test.tsx, chooser.test.tsx.
// Placeholders only.
//
// Pictures for the eye, never committed (OD-12): `VITE_STAGE_SHOTS=1 pnpm exec vitest run --project
// ui-layout switcher-layout` writes them into the git-ignored out/ui-13b/.
import type { UiMode } from '@salon/core/ports';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { CategoryChoices } from '../../shell/stage/types.ts';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import {
  account,
  DAY,
  fakeAccounts,
  fakeView,
  NOW,
  settle,
  startSwitcher,
  stopAccounts,
  sync,
  type SwitcherHarness,
} from './test-support.tsx';
import type { ManagedAccount } from './types.ts';

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.VITE_STAGE_SHOTS !== undefined;

beforeAll(async () => {
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  const still = document.createElement('style');
  still.textContent =
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(still);
  await latinFontLoaded();
});
afterEach(stopAccounts);

const NAMES = [
  'Salon',
  'Maison de campagne',
  'Essai lundi',
  'Abonnement principal du salon, essai de décembre',
];
/** `count` accounts, the one at `inUse` in use: the third ends, the fourth has ended. */
const accounts = (count: number, inUse: number): ManagedAccount[] =>
  Array.from({ length: count }, (_, i) =>
    account(i + 1, {
      nickname: NAMES[i] ?? `Compte ${String(i + 1)}`,
      isActive: i === inUse,
      ...(i === 2 ? { countdown: { band: 'warning', minutesLeft: 312 } } : {}),
      ...(i === 3
        ? {
            status: { state: 'expired', checkedAt: NOW, expiresAt: NOW - 3 * DAY },
            countdown: { band: 'expired', minutesLeft: 0 },
          }
        : {}),
    }),
  );

const nothing = (): void => undefined;
const CHOICES: CategoryChoices = {
  heading: 'Nouveautés',
  rows: [
    { id: 'from', label: 'Vient de', value: 'Maison de campagne', options: [], onChoose: nothing },
    { id: 'sort', label: 'Ordre', value: 'récents d’abord', options: [], onChoose: nothing },
    { id: 'hide', label: 'Masquer', onChoose: nothing },
  ],
};

async function open(
  uiMode: UiMode,
  [width, height]: readonly [number, number],
  list: readonly ManagedAccount[],
  choices: CategoryChoices | null = CHOICES,
): Promise<SwitcherHarness> {
  await page.viewport(width, height);
  const fake = fakeAccounts(list);
  const s = await startSwitcher(
    fake,
    { uiMode, locale: 'fr-FR' },
    { ...(list.length < 2 ? {} : { view: fakeView(fake) }), choices: () => choices },
  );
  sync(() => void s.shell.context.navigation.navigate('/movies'));
  await settle();
  sync(() => s.chip().focus());
  sync(() => s.chip().click());
  await vi.waitFor(() => {
    if (s.dialog()?.querySelector('h2') == null) throw new Error('not open');
  });
  await settle();
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  return s;
}

const picture = async (name: string): Promise<void> => {
  if (!shots) return;
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
  await page.screenshot({ path: `../../../../../out/ui-13b/sheet-${name}.png` });
};

const focused = (): DOMRect => (document.activeElement as HTMLElement).getBoundingClientRect();
/** What scrolls in the sheet, from the one with the rows up. */
const scrollers = (s: SwitcherHarness): HTMLElement[] =>
  [...(s.dialog()?.querySelectorAll<HTMLElement>('*') ?? [])].filter(
    (each) =>
      /auto|scroll/.test(getComputedStyle(each).overflowY) && each.scrollHeight > each.clientHeight,
  );
const scroller = (s: SwitcherHarness): HTMLElement => {
  const [first] = scrollers(s);
  if (first === undefined) throw new Error('nothing scrolls');
  return first;
};
/** The words of no row are cut but a nickname's or a value's, which end in an ellipsis. */
const headingOf = (s: SwitcherHarness, text: string): DOMRect | undefined =>
  [...(s.dialog()?.querySelectorAll('h3') ?? [])]
    .find((each) => each.textContent === text)
    ?.getBoundingClientRect();

describe('the household’s 22 accounts (05 §4.4, §5.3)', () => {
  it.each([
    ['tv', [1920, 1080]],
    ['desktop', [1366, 768]],
  ] as const)(
    '%s: it opens on the account in use, held arrows keep the focus in sight, and the category’s group is whole',
    async (mode, size) => {
      const s = await open(mode, size, accounts(22, 16));
      await picture(`${mode}-22`);
      const list = scroller(s);
      expect(scrollers(s)).toHaveLength(1);
      const inside = (): void => {
        const at = focused();
        const room = list.getBoundingClientRect();
        expect(at.top).toBeGreaterThanOrEqual(room.top);
        expect(at.bottom).toBeLessThanOrEqual(room.bottom);
      };
      expect(document.activeElement?.textContent).toContain('Compte 17');
      inside();
      // Two rows over it.
      const over = s.rows()[15]?.getBoundingClientRect().height ?? 0;
      expect(focused().top - list.getBoundingClientRect().top).toBeGreaterThan(2 * over);
      const foot = (): (number | undefined)[] => [
        headingOf(s, 'Nouveautés')?.top,
        s.button('Masquer', s.dialog() ?? document).getBoundingClientRect().bottom,
      ];
      const still = foot();
      // The rows out of sight come after its first picture.
      await vi.waitFor(() => expect(s.rows()).toHaveLength(23), { timeout: 5000 });
      expect(still[0]).toBeGreaterThan(list.getBoundingClientRect().bottom - 1);
      expect(still[1]).toBeLessThanOrEqual(innerHeight);
      for (const way of ['up', 'down'] as const) {
        for (let i = 0; i < 22; i += 1) {
          s.press(way, i === 0 ? 'down' : 'repeat');
          if (list.contains(document.activeElement)) inside();
        }
      }
      expect(foot()).toEqual(still);
      s.press('right');
      expect(document.activeElement?.textContent).toMatch(/^Vient de/);
      await picture(`${mode}-22-foot`);
    },
  );

  it.each([
    ['phone', [412, 915]],
    ['cover', [344, 882]],
    ['fold', [884, 1104]],
    ['sideways', [882, 344]],
  ] as const)(
    'touch, %s: one thing scrolls, and it opens on the account in use',
    async (name, size) => {
      const s = await open('touch', size, accounts(22, 16));
      await picture(`${name}-22`);
      expect(scrollers(s)).toHaveLength(1);
      const row = s.rows().find((each) => each.textContent?.includes('Compte 17'));
      const at = row?.getBoundingClientRect();
      const room = scroller(s).getBoundingClientRect();
      expect(at?.top).toBeGreaterThanOrEqual(room.top);
      expect(at?.bottom).toBeLessThanOrEqual(room.bottom);
    },
  );
});

describe('a few accounts', () => {
  for (const [name, mode, size] of [
    ['tv', 'tv', [1920, 1080]],
    ['desktop', 'desktop', [1366, 768]],
    ['phone', 'touch', [412, 915]],
    ['cover', 'touch', [344, 882]],
    ['fold', 'touch', [884, 1104]],
    ['sideways', 'touch', [882, 344]],
  ] as const) {
    it.each([1, 4])(`${name}: %i, nothing past the sheet’s edges`, async (count) => {
      const s = await open(mode, size, accounts(count, 0), count === 1 ? null : CHOICES);
      await picture(`${name}-${String(count)}`);
      const sheet = s.dialog()?.firstElementChild?.getBoundingClientRect();
      for (const button of s.dialog()?.querySelectorAll('button') ?? []) {
        const { left, right } = button.getBoundingClientRect();
        expect(left).toBeGreaterThanOrEqual(sheet?.left ?? 0);
        expect(right).toBeLessThanOrEqual(sheet?.right ?? 0);
        // A width of 1 is a word for a screen reader only.
        const words = [...button.querySelectorAll('span')]
          .map((span) => span.getBoundingClientRect())
          .filter(({ width }) => width > 1);
        expect(Math.max(left, ...words.map((word) => word.right))).toBeLessThanOrEqual(right);
      }
    });
  }

  it('the TV’s sheet: 760 wide, its rows 92 high, 112 with a second line, in the safe area', async () => {
    const s = await open('tv', [1920, 1080], accounts(4, 0));
    const [all, , home] = s.rows().map((row) => row.getBoundingClientRect());
    expect(Math.round(s.dialog()?.firstElementChild?.getBoundingClientRect().left ?? 0)).toBe(1160);
    expect([all?.height, home?.height].map((height) => Math.round(height ?? 0))).toEqual([112, 92]);
    const last = s.button('Masquer', s.dialog() ?? document).getBoundingClientRect();
    expect(last.bottom).toBeLessThanOrEqual(1080 - 54);
  });
});
