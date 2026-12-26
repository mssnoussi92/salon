// Where the laptop's SideSheet stands and that nothing in it is cut (UI-13b b4; 05 §2.13, §2.16, §7.6), in a
// real Chromium with the real stylesheets: from the side, beside its key, from the right to the left, and
// a list longer than the sheet, by keys. What it does is side-sheet.test.tsx's. Placeholders only.
import { writable } from '@salon/core/ports';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { createI18n } from '../i18n/create-i18n.ts';
import type { I18n } from '../i18n/types.ts';
import { settle } from '../shell/test-support.tsx';
import {
  route,
  startTouch,
  type TouchOptions,
  type TouchShell,
} from '../shell/touch/test-support.tsx';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../styles/test-support.ts';
import tokensCss from '../styles/tokens.css?raw';
import { Button } from './button.tsx';
import { Plate } from './plate.tsx';
import { SideSheet, type SideSheetGroup } from './side-sheet.tsx';

const env = (import.meta as { readonly env?: Readonly<Record<string, string | undefined>> }).env;
const shots = env?.VITE_STAGE_SHOTS !== undefined;

let fr: I18n;
beforeAll(async () => {
  fr = await createI18n({ deviceLanguage: 'fr-FR' });
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  const still = document.createElement('style');
  still.textContent =
    '*, *::before, *::after { transition: none !important; animation: none !important; }';
  document.head.append(still);
  await latinFontLoaded();
});

let s: TouchShell | undefined;
afterEach(() => {
  s?.stop();
  s = undefined;
  document.dir = 'ltr';
});

const nothing = (): void => undefined;
const LONG = 'Abonnement principal du salon, essai de décembre et de janvier';

/** A channel's sheet in Live TV (05 §4.6): more lines than a popover holds. */
const CHANNEL: readonly SideSheetGroup[] = [
  {
    id: 'favourite',
    rows: [{ id: 'star', label: 'Ajouter aux favoris', icon: 'star', onPress: nothing }],
  },
  {
    id: 'sources',
    heading: 'Sources',
    rows: [
      { id: 's1', label: 'Maison', icon: 'play', note: '(lue en premier)', onPress: nothing },
      { id: 's2', label: LONG, icon: 'play', onPress: nothing },
      {
        id: 's3',
        label: 'Secours',
        icon: 'play',
        value: 'pas lisible ici',
        disabled: true,
        onPress: nothing,
      },
    ],
  },
  {
    id: 'sound',
    heading: 'Son',
    rows: [
      { id: 'fr', label: 'Français', chosen: true, onPress: nothing },
      { id: 'ar', label: 'العربية', lang: 'ar', chosen: false, onPress: nothing },
    ],
  },
];
const SORT: readonly SideSheetGroup[] = [
  {
    id: 'sort',
    rows: ['Ordre du fournisseur', 'Ajoutés récemment', 'A à Z', 'Note'].map((label, i) => ({
      id: `o${String(i)}`,
      label,
      chosen: i === 1,
      onPress: nothing,
    })),
  },
];

const PLATE = (
  <div style={{ inlineSize: '72px', blockSize: '48px', flex: 'none' }}>
    <Plate name="Terre et Mer" />
  </div>
);

/** The key stands in the page where `at` says; the sheet opens from it. */
async function open(
  groups: readonly SideSheetGroup[],
  at: { readonly top: string; readonly start: string },
  more: Partial<TouchOptions> = {},
): Promise<TouchShell> {
  s?.stop();
  const channel = groups === CHANNEL;
  const opener = (
    <div style={{ position: 'absolute', top: at.top, insetInlineStart: at.start }}>
      <Button
        id="opener"
        label="Trier"
        onPress={() =>
          t.shell.context.overlays.openDialog({
            labelledBy: 'sheet-title',
            render: (close) => (
              <SideSheet
                id="sheet"
                titleId="sheet-title"
                title={channel ? 'Terre et Mer' : 'Trier'}
                {...(channel ? { art: PLATE } : {})}
                groups={groups}
                onClose={close}
              />
            ),
          })
        }
      />
    </div>
  );
  const t = startTouch({
    i18n: fr,
    mode: 'desktop',
    routes: [route('/home', writable({}), { topLevel: true, section: 'live' }, opener)],
    ...more,
  });
  s = t;
  await settle();
  t.tap(t.button('Trier'));
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  return t;
}

const panel = (): HTMLElement => {
  const trap = s?.dialogs()[0]?.querySelector<HTMLElement>('[data-focus-id$="sheet"]');
  if (trap === null || trap === undefined) throw new Error('no sheet');
  return trap;
};
const box = (element: Element | null | undefined): DOMRect => {
  if (element === null || element === undefined) throw new Error('not there');
  return element.getBoundingClientRect();
};
async function shot(name: string): Promise<void> {
  if (shots) await page.screenshot({ path: `../../../../out/ui-13b/${name}.png` });
}

describe('from the side (05 §2.16)', () => {
  it.each([
    [1366, 768, 'ltr'],
    [1920, 1080, 'ltr'],
    [1366, 768, 'rtl'],
  ] as const)(
    '%i x %i, %s: 420 px at the inline end, as high as the window, every row whole',
    async (width, height, dir) => {
      await page.viewport(width, height);
      document.dir = dir;
      await open(CHANNEL, { top: '200px', start: '300px' }, { dir });
      const sheet = box(panel());
      expect([sheet.width, sheet.top, sheet.height]).toEqual([420, 0, height]);
      expect(dir === 'rtl' ? sheet.left : sheet.right).toBe(dir === 'rtl' ? 0 : width);
      const rows = [...panel().querySelectorAll('[role$="group"] button')];
      for (const row of rows) {
        const at = box(row);
        const out = [...row.children].filter(
          (el) =>
            box(el).left < at.left ||
            box(el).right > at.right ||
            el.scrollWidth > el.clientWidth + 1,
        );
        expect(out).toEqual([]);
        expect(box(row).height).toBeGreaterThanOrEqual(40);
      }
      // The tick and the value at the row's end; a long name wraps before them.
      const chosen = panel().querySelector('[aria-checked="true"]');
      const [row, tick] = [
        box(chosen),
        box(chosen?.querySelector('[href$="#check"]')?.closest('svg')),
      ];
      const gap = dir === 'rtl' ? tick.left - row.left : row.right - tick.right;
      expect(gap).toBeLessThanOrEqual(24);
      await shot(`side-${String(width)}-${dir}`);
    },
  );

  it('a list longer than the sheet scrolls to the row that takes the focus, whole, and the page behind doesn’t', async () => {
    await page.viewport(1280, 720);
    const rows = Array.from({ length: 30 }, (_, i) => ({
      id: `r${String(i)}`,
      label: `Example ${String(i + 1)}`,
      onPress: nothing,
    }));
    const t = await open([{ id: 'all', heading: 'Example', rows }], {
      top: '200px',
      start: '300px',
    });
    // Its last rows come after its first picture.
    await vi.waitFor(() => expect(panel().querySelectorAll('h3 ~ button')).toHaveLength(30), {
      timeout: 5000,
    });
    for (let i = 0; i < 29; i += 1) t.press('down');
    expect(t.focused()).toMatch(/sheet\.r29$/);
    const last = box(document.activeElement);
    expect(last.bottom).toBeLessThanOrEqual(720);
    expect(window.pageYOffset).toBe(0);
    for (let i = 0; i < 29; i += 1) t.press('up');
    const [first, head] = [box(document.activeElement), box(panel().querySelector('h2'))];
    expect(first.top).toBeGreaterThanOrEqual(head.bottom);
    // Its heading comes back with it.
    expect(box(panel().querySelector('h3')).top).toBeGreaterThanOrEqual(head.bottom);
  });
});

describe('twenty-two accounts on the TV (05 §5.3 rule 4)', () => {
  const ACCOUNTS: readonly SideSheetGroup[] = [
    {
      id: 'accounts',
      heading: 'Comptes',
      rows: Array.from({ length: 22 }, (_, i) => ({
        id: `r${String(i)}`,
        label: `Example ${String(i + 1)}`,
        icon: 'account' as const,
        chosen: i === 12,
        onPress: nothing,
      })),
    },
  ];
  const rows = (): HTMLElement[] => [...panel().querySelectorAll<HTMLElement>('h3 ~ button')];

  it('its first picture has the rows in sight, the chosen one in its place; the others move nothing', async () => {
    await page.viewport(1920, 1080);
    const opening = open(ACCOUNTS, { top: '200px', start: '300px' }, { mode: 'tv' });
    await vi.waitFor(() => expect(s?.dialogs()).toHaveLength(1), { interval: 1 });
    expect(rows()).toHaveLength(10);
    const focused = document.activeElement;
    expect(focused?.textContent).toBe('Example 13');
    const at = box(focused);
    // The sheet is full to its foot.
    expect(box(rows()[9]).bottom).toBeGreaterThan(1080 - 100);
    const places: number[] = [];
    await vi.waitFor(
      () => {
        places.push(box(focused).top);
        expect(rows()).toHaveLength(22);
      },
      { interval: 4, timeout: 5000 },
    );
    await opening;
    expect(new Set(places.map(Math.round))).toEqual(new Set([Math.round(at.top)]));
    expect(document.activeElement).toBe(focused);
    expect(rows().map((row) => row.textContent)).toEqual(
      ACCOUNTS[0]?.rows?.map(({ label }) => label),
    );
    for (let i = 0; i < 12; i += 1) s?.press('up');
    expect(document.activeElement?.textContent).toBe('Example 1');
    expect(box(panel().querySelector('h3')).top).toBeGreaterThanOrEqual(0);
  });
});

describe('a popover (05 §2.16)', () => {
  it('under its key and from the key’s start; over it at the window’s foot; never past an edge', async () => {
    await page.viewport(1366, 768);
    const t = await open(SORT, { top: '40px', start: '300px' });
    let [at, key] = [box(panel()), box(t.button('Trier'))];
    expect([at.left, at.top]).toEqual([key.left, key.bottom + 8]);
    expect(at.width).toBeLessThanOrEqual(420);
    await shot('popover');
    const low = await open(SORT, { top: '600px', start: '1200px' });
    [at, key] = [box(panel()), box(low.button('Trier'))];
    expect(at.bottom).toBeCloseTo(key.top - 8, 0);
    expect(at.right).toBe(1350);
    // The window gets smaller while it is open: it stays inside.
    await page.viewport(1000, 700);
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(box(panel()).right).toBeLessThanOrEqual(984);
  });

  it('from the right to the left it ends where its key starts', async () => {
    await page.viewport(1366, 768);
    document.dir = 'rtl';
    const t = await open(SORT, { top: '40px', start: '300px' }, { dir: 'rtl' });
    expect(box(panel()).right).toBeCloseTo(box(t.button('Trier')).right, 0);
  });
});
