// A Select's long value and an OptionsMenu's long option in a real Chromium with the real
// stylesheets (PLY-07a review): a subtitle file from a subtitle site has a release name with no
// space, which ran the player's "Subtitles: …" trigger off the TV's screen, spilled out of it on
// three lines at a 1024 desktop width, and out of the open menu. `truncate` cuts the value to one
// line with an ellipsis; an option's name wraps anywhere inside the menu (05 §3 truncation).
// happy-dom lays nothing out, so choice.test.tsx checks the contents and this file the boxes.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import { Button } from './button.tsx';
import { OptionsMenu, Select } from './choice.tsx';
import styles from './choice.module.css';
import { byClass, kit, unmountKits } from './test-support.tsx';

const NAME = 'Example.Film.Two.2019.MULTi.1080p.WEB-DL.x264.AAC-GROUP.FRENCH.forced';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(root: ParentNode, name: string): HTMLElement {
  const found = byClass(root, styles, name);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

type Mode = 'tv' | 'desktop' | 'touch';

async function inMode(mode: Mode, width: number, height: number): Promise<void> {
  await page.viewport(width, height);
  document.documentElement.setAttribute('data-ui', mode);
}

/** One line of a box's own text: its height is at most its line height. */
const oneLine = (element: HTMLElement): boolean =>
  box(element).height <= parseFloat(getComputedStyle(element).lineHeight) + 1;

describe('Select with truncate: a long outside value on one line, cut, inside its row', () => {
  // The player's end side as the screens have it: TV 1920 (≈ 700 px), the desktop at 1024 (≈ 300
  // px), the trigger before Next episode.
  for (const [mode, viewport, slot] of [
    ['tv', [1920, 1080], 700],
    ['desktop', [1024, 700], 300],
  ] as const) {
    it(`${mode} at ${String(viewport[0])}: the trigger stays in its slot, one line high`, async () => {
      await inMode(mode, viewport[0], viewport[1]);
      const k = kit();
      k.show(
        <div
          data-slot=""
          style={{ display: 'flex', justifyContent: 'flex-end', inlineSize: `${String(slot)}px` }}
        >
          <Select id="subtitles" label="Subtitles" value={NAME} onOpen={() => undefined} truncate />
          <Button id="next" label="Next episode" onPress={() => undefined} />
        </div>,
      );
      await frames();
      const row = box(k.host.querySelector('[data-slot]') ?? k.host);
      const trigger = k.item('subtitles');
      const next = box(k.item('next'));
      const value = part(trigger, 'selectValue');
      const label = part(trigger, 'selectLabel');
      // Inside the slot, clear of the button after it.
      expect(box(trigger).left).toBeGreaterThanOrEqual(row.left - 0.5);
      expect(box(trigger).right).toBeLessThanOrEqual(next.left + 0.5);
      expect(next.right).toBeLessThanOrEqual(row.right + 0.5);
      // One line: the button no taller than the one beside it, its words on one line each.
      expect(box(trigger).height).toBeLessThanOrEqual(next.height + 0.5);
      expect(oneLine(value)).toBe(true);
      expect(oneLine(label)).toBe(true);
      // The value is cut with an ellipsis; the label stays whole.
      expect(getComputedStyle(value).textOverflow).toBe('ellipsis');
      expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 0.5);
      expect(box(value).right).toBeLessThanOrEqual(box(trigger).right);
      // The full name is still there for the accessible name.
      expect(trigger.textContent).toContain(NAME);
    });
  }

  it('with room to spare, the value stops at its reading width', async () => {
    await inMode('desktop', 1920, 1080);
    const k = kit();
    k.show(
      <div style={{ display: 'flex', inlineSize: '1800px' }}>
        <Select id="subtitles" label="Subtitles" value={NAME} onOpen={() => undefined} truncate />
      </div>,
    );
    await frames();
    const value = part(k.item('subtitles'), 'selectValue');
    expect(box(value).width).toBeLessThanOrEqual(14 * parseFloat(getComputedStyle(value).fontSize));
    expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
  });

  it('a short value is whole, with no ellipsis to see', async () => {
    await inMode('tv', 1920, 1080);
    const k = kit('fr');
    k.show(
      <div style={{ display: 'flex', inlineSize: '700px' }}>
        <Select
          id="subtitles"
          label="Sous-titres"
          value="Désactivés"
          onOpen={() => undefined}
          truncate
        />
      </div>,
    );
    await frames();
    const value = part(k.item('subtitles'), 'selectValue');
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
    expect(oneLine(part(k.item('subtitles'), 'selectLabel'))).toBe(true);
  });
});

describe('Select with wide: as its column (US-68, Content languages’ Choices for)', () => {
  const NAMES = 'Trial Monday · Backup · Living room · Spare · Old trial';
  // The choice pane's width in each mode, and the narrowest phone's column.
  for (const [mode, viewport, column, wide] of [
    ['tv', [1920, 1080], 600, 'line'],
    ['desktop', [1366, 768], 360, 'line'],
    ['touch', [344, 882], 312, 'stacked'],
  ] as const) {
    it(`${mode}: fills its column, the chevron at its end, a long value cut on one line`, async () => {
      await inMode(mode, viewport[0], viewport[1]);
      const k = kit('fr');
      const props = { label: 'Choix pour', onOpen: () => undefined, wide };
      k.show(
        <div data-slot="" style={{ inlineSize: `${String(column)}px` }}>
          <Select id="long" {...props} value={NAMES} />
          <Select id="short" {...props} value="Backup" />
        </div>,
      );
      await frames();
      const slot = box(k.host.querySelector('[data-slot]') ?? k.host);
      for (const id of ['long', 'short']) {
        const trigger = k.item(id);
        const at = box(trigger);
        const label = part(trigger, 'selectLabel');
        const value = part(trigger, 'selectValue');
        const chevron = box(trigger.querySelector('svg') ?? trigger);
        expect(at.width).toBeCloseTo(slot.width, 0);
        expect(at.right - chevron.right).toBeLessThan(at.width / 8);
        expect(box(value).right).toBeLessThanOrEqual(chevron.left + 0.5);
        expect([oneLine(label), oneLine(value)]).toEqual([true, true]);
        expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 0.5);
        expect(value.scrollWidth > value.clientWidth).toBe(id === 'long');
        // Over the value and starting with it, or before it on its line.
        const over =
          box(value).top >= box(label).bottom - 0.5 &&
          Math.abs(box(value).left - box(label).left) < 1;
        const before = box(value).left > box(label).right;
        expect({ over, before }).toEqual({ over: wide === 'stacked', before: wide === 'line' });
        // A finger's target on touch (05 §3); the pointer's and the keys' are taller than 32.
        expect(at.height).toBeGreaterThanOrEqual(mode === 'touch' ? 48 : 32);
      }
    });
  }
});

describe('OptionsMenu: a long option name wraps inside the menu', () => {
  // The player's popover panel (tracks.module.css: 22 to 32 rem, scrolling down), and the phone's
  // width for the sheet's list.
  for (const [mode, viewport, panel] of [
    ['tv', [1920, 1080], { minInlineSize: '28rem', maxInlineSize: '32rem' }],
    ['desktop', [1024, 700], { minInlineSize: '22rem', maxInlineSize: '32rem' }],
    ['touch', [412, 915], { inlineSize: '380px' }],
  ] as const) {
    it(`${mode} at ${String(viewport[0])}: nothing runs out of the menu`, async () => {
      await inMode(mode, viewport[0], viewport[1]);
      const k = kit();
      k.show(
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <div style={{ ...panel, overflowY: 'auto' }}>
            <OptionsMenu
              id="menu"
              title="Subtitles"
              options={[
                { key: 'off', label: 'Off' },
                { key: 'file', label: NAME },
              ]}
              chosen="file"
              onChoose={() => undefined}
            />
          </div>
        </div>,
      );
      await frames();
      const menu = k.item('menu');
      const option = k.item('menu.file');
      const label = part(option, 'optionLabel');
      expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth);
      expect(menu.parentElement?.scrollWidth).toBeLessThanOrEqual(
        menu.parentElement?.clientWidth ?? 0,
      );
      expect(box(label).right).toBeLessThanOrEqual(box(option).right + 0.5);
      expect(box(option).right).toBeLessThanOrEqual(box(menu).right + 0.5);
      // Wrapped, not cut: every letter is on screen.
      expect(oneLine(label)).toBe(false);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 0.5);
    });
  }
});
