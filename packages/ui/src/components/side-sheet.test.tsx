// SideSheet in the real shell and focus engine (UI-13b b4; 05 §2.16, §5.2 row 2, §7.3): its groups, its
// ticks, the row it starts on, and how it closes. Where it stands: shell/desktop's layout tests.
import { writable } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../i18n/create-i18n.ts';
import type { I18n } from '../i18n/types.ts';
import { settle } from '../shell/test-support.tsx';
import { useStore } from '../shell/use-store.ts';
import {
  route,
  startTouch,
  sync,
  type TouchOptions,
  type TouchShell,
} from '../shell/touch/test-support.tsx';
import { Button } from './button.tsx';
import overlays from './overlays.module.css';
import { SideSheet, type SideSheetGroup, type SideSheetRow } from './side-sheet.tsx';
import styles from './side-sheet.module.css';

let en: I18n;
beforeAll(async () => {
  en = await createI18n({ deviceLanguage: 'en-GB' });
});

let s: TouchShell;
afterEach(() => {
  s.stop();
  vi.restoreAllMocks();
});

const FROM: SideSheetGroup = {
  id: 'from',
  heading: 'From',
  rows: [
    { id: 'home', label: 'Example home', chosen: false, onPress: vi.fn() },
    { id: 'spare', label: 'Example spare', chosen: true, onPress: vi.fn() },
  ],
};
const HIDE: SideSheetRow = { id: 'hide', label: 'Hide', value: '3 hidden', onPress: vi.fn() };
const actions = (count: number): SideSheetGroup => ({
  id: 'actions',
  rows: Array.from({ length: count }, (_, i) => ({ ...HIDE, id: `a${String(i)}` })),
});

/** A page with one key, which opens a sheet of these groups. */
async function open(
  groups: readonly SideSheetGroup[],
  options: Partial<TouchOptions> & { readonly start?: string } = {},
) {
  const shown = writable(groups);
  const { start, ...rest } = options;
  const Live = (props: { readonly close: () => void }) => (
    <SideSheet
      id="sheet"
      titleId="sheet-title"
      title="Example"
      groups={useStore(shown)}
      onClose={props.close}
      {...(start === undefined ? {} : { start })}
    />
  );
  const page = (
    <Button
      id="opener"
      label="Open"
      onPress={() =>
        s.shell.context.overlays.openDialog({
          labelledBy: 'sheet-title',
          render: (close) => <Live close={close} />,
        })
      }
    />
  );
  s = startTouch({
    i18n: en,
    mode: 'desktop',
    routes: [route('/home', writable({}), {}, page)],
    ...rest,
  });
  await settle();
  s.tap(s.button('Open'));
  return shown;
}

const sheet = (): HTMLElement => {
  const found = s.element.querySelector<HTMLElement>(
    '[data-focus-id$="/sheet"], [data-focus-id="sheet"]',
  );
  if (found === null) throw new Error('no sheet');
  return found;
};
const buttons = (): HTMLButtonElement[] => [...sheet().querySelectorAll('button')];
const has = (name: string): boolean => sheet().classList.contains(styles[name] ?? '');

describe('SideSheet', () => {
  it('its groups under their headings; one of several has the tick, what acts has its value', async () => {
    await open([FROM, { id: 'more', rows: [HIDE] }]);
    const [from, more] = [...sheet().querySelectorAll('[role$="group"]')];
    expect(from?.getAttribute('role')).toBe('radiogroup');
    const heading = from?.querySelector('h3');
    expect(heading?.textContent).toBe('From');
    expect(from?.getAttribute('aria-labelledby')).toBe(heading?.id);
    const choices = [...(from?.querySelectorAll('[role="radio"]') ?? [])];
    expect(choices.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(choices.map((row) => row.querySelector('[href$="#check"]') !== null)).toEqual([
      false,
      true,
    ]);
    expect(more?.getAttribute('role')).toBe('group');
    expect(more?.querySelector('button')?.hasAttribute('aria-checked')).toBe(false);
    expect(more?.textContent).toBe('Hide3 hidden');
    expect(s.dialogs()[0]?.getAttribute('aria-labelledby')).toBe('sheet-title');
  });

  it('starts on the choice in use, or on the row it is told; the arrows never leave it', async () => {
    await open([{ id: 'more', rows: [HIDE] }, FROM]);
    expect(s.focused()).toMatch(/sheet\.spare$/);
    s.press('down');
    expect(s.focused()).toMatch(/sheet\.spare$/);
    s.press('up');
    s.press('up');
    s.press('up');
    expect(s.focused()).toMatch(/sheet\.hide$/);
    s.stop();
    await open([FROM], { start: 'home' });
    expect(s.focused()).toMatch(/sheet\.home$/);
    s.press('ok');
    expect(FROM.rows?.[0]?.onPress).toHaveBeenCalledTimes(1);
  });

  it('Back, and a click beside it, close it; the focus is back on its key', async () => {
    await open([FROM]);
    s.press('back');
    expect(s.dialogs()).toEqual([]);
    expect(s.focused()).toBe('s/opener');
    s.tap(s.button('Open'));
    const veil = s.dialogs()[0]?.parentElement;
    s.tap(veil);
    expect(s.dialogs()).toEqual([]);
    expect(s.focused()).toBe('s/opener');
  });

  it('six lines at most, headings counted: a popover without ✕; more, or words of its own: from the side, with one', async () => {
    await open([FROM, actions(3)]);
    expect([has('popover'), has('side')]).toEqual([true, false]);
    expect(s.button('Close')).toBeUndefined();
    s.stop();
    await open([FROM, actions(4)]);
    expect([has('popover'), has('side')]).toEqual([false, true]);
    s.tap(s.button('Close'));
    expect(s.dialogs()).toEqual([]);
    expect(s.focused()).toBe('s/opener');
    s.stop();
    await open([{ id: 'tonight', heading: 'Tonight', body: <p>21:00 Example</p> }, FROM]);
    expect(has('side')).toBe(true);
  });

  it('a group that comes or goes while it is open: the arrows follow what is drawn, the sheet stays', async () => {
    const shown = await open([FROM, { id: 'more', rows: [HIDE] }]);
    sync(() => shown.set([actions(6), FROM, { id: 'more', rows: [HIDE] }]));
    expect(has('popover')).toBe(true);
    expect(s.focused()).toMatch(/sheet\.spare$/);
    s.press('up');
    s.press('up');
    expect(s.focused()).toMatch(/sheet\.a5$/);
    // The row with the focus goes: the focus stays in the sheet.
    sync(() => shown.set([FROM]));
    expect(s.focused()).toMatch(/sheet\.(home|spare)$/);
  });

  it('a group at the foot (TV): Right goes to its first row from any, Left back to the row one left; Down walks there', async () => {
    const foot: SideSheetGroup = {
      id: 'foot',
      heading: 'Drama',
      foot: true,
      rows: [HIDE, { ...HIDE, id: 'sort' }],
    };
    await open([FROM, actions(20), foot], { mode: 'tv' });
    for (let i = 0; i < 4; i += 1) s.press('down');
    expect(s.focused()).toMatch(/sheet\.a3$/);
    s.press('right');
    expect(s.focused()).toMatch(/sheet\.hide$/);
    s.press('down');
    expect(s.focused()).toMatch(/sheet\.sort$/);
    s.press('left');
    expect(s.focused()).toMatch(/sheet\.a3$/);
    s.press('right');
    expect(s.focused()).toMatch(/sheet\.hide$/);
    s.press('up');
    expect(s.focused()).toMatch(/sheet\.a3$|sheet\.a19$/);
    // It goes with the focus in it: the focus stays in the sheet.
    s.press('right');
    s.stop();
    const shown = await open([FROM, foot], { mode: 'tv' });
    s.press('right');
    sync(() => shown.set([FROM]));
    expect(s.focused()).toMatch(/sheet\.(home|spare)$/);
  });

  it('an arrow held faster than a long list is drawn waits in it, and never jumps to the foot', async () => {
    const foot: SideSheetGroup = { id: 'foot', foot: true, rows: [HIDE] };
    await open([actions(20), foot], { mode: 'tv', start: 'a9' });
    // Drawn so far: a6 to a15.
    expect(buttons().map((row) => row.dataset['focusId']?.replace(/.*\./, ''))).toEqual([
      ...Array.from({ length: 10 }, (_, i) => `a${String(i + 6)}`),
      'hide',
    ]);
    for (let i = 0; i < 12; i += 1) s.press('down');
    expect(s.focused()).toMatch(/sheet\.a15$/);
    for (let i = 0; i < 12; i += 1) s.press('up');
    expect(s.focused()).toMatch(/sheet\.a6$/);
    s.press('right');
    expect(s.focused()).toMatch(/sheet\.hide$/);
    s.press('left');
    await vi.waitFor(() => expect(buttons()).toHaveLength(21));
    for (let i = 0; i < 14; i += 1) s.press('down');
    expect(s.focused()).toMatch(/sheet\.hide$/);
  });

  it('a row’s second line, its badge and what is only read', async () => {
    const row: SideSheetRow = {
      id: 'one',
      label: 'Example',
      onPress: vi.fn(),
      line: 'In use',
      badge: { kind: 'warning', icon: 'warning', text: '5 h' },
      spoken: 'Active',
      chosen: true,
    };
    await open([{ id: 'more', rows: [row] }], { mode: 'tv' });
    expect(buttons()[0]?.textContent).toBe('ExampleIn use5 hActive');
  });

  it('a row that can’t be chosen says why and does nothing', async () => {
    const onPress = vi.fn();
    const rows = [{ ...HIDE, value: 'not playable here', disabled: true, onPress }];
    await open([{ id: 'more', rows }]);
    expect(buttons()[0]?.getAttribute('aria-disabled')).toBe('true');
    s.tap(buttons()[0]);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('on touch it is the kit’s Sheet, with its ✕', async () => {
    await open([FROM], { mode: 'touch' });
    expect(sheet().className).toBe(overlays.sheet);
    expect(s.button('Close')).toBeDefined();
    expect(s.focused()).toMatch(/sheet\.spare$/);
  });
});
