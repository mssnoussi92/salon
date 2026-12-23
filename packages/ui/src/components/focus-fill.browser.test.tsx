// The TV's linen focus in a real Chromium with the real stylesheets (CHORE-PLAYER-15; UI-13a a4; 05
// §2.2, §2.8, A11Y-05). Every word of the kit's controls reads on it, 4.5:1 at the least; and every
// mark inside turns to ink: a switch, a tick box, a tick, a star, a status, an icon lit or not, a
// thread. The marks are measured in the picture itself, since the sprite's paint can't be asked for:
// 3:1 at the least, and nothing in the control but linen, ink and their mixes, so no pale mark.
// Placeholders only.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import { FOCUS_RING_CLASSES } from '../styles/index.ts';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import { Button, ToggleButton } from './button.tsx';
import { OptionsMenu, SegmentedTabs, Select, Switch, Tab } from './choice.tsx';
import {
  AccountRow,
  CategoryRow,
  ChannelRow,
  CheckRow,
  EpisodeRow,
  OrderRow,
  SettingsRow,
} from './rows.tsx';
import rowStyles from './rows.module.css';
import { kit, unmountKits, type Kit } from './test-support.tsx';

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

type Rgb = readonly [number, number, number];

/** The channels of a computed colour, and its alpha. */
function parts(color: string): { readonly rgb: Rgb; readonly alpha: number } {
  const [r = 0, g = 0, b = 0, alpha = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return { rgb: [r, g, b], alpha };
}

/** `color` as it looks over `under`. */
function over(color: string, under: Rgb): Rgb {
  const { rgb, alpha } = parts(color);
  const mix = (i: 0 | 1 | 2): number => rgb[i] * alpha + under[i] * (1 - alpha);
  return [mix(0), mix(1), mix(2)];
}

/** WCAG 2.x contrast ratio. */
function contrast(a: Rgb, b: Rgb): number {
  const luminance = (rgb: Rgb): number => {
    const [r = 0, g = 0, bl = 0] = rgb
      .map((value) => value / 255)
      .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** What is painted behind an element's words: its own ground and its ancestors', layer on layer. */
function ground(drawn: Element): Rgb {
  const layers: string[] = [];
  for (let at: Element | null = drawn; at !== null; at = at.parentElement) {
    const { backgroundColor, backgroundImage } = getComputedStyle(at);
    // A matter (a key's, the table's) would hide the colour under it.
    expect(backgroundImage, at.className).toBe('none');
    layers.unshift(backgroundColor);
    if (parts(backgroundColor).alpha === 1) break;
  }
  return layers.reduce<Rgb>((under, layer) => over(layer, under), [0, 0, 0]);
}

/** The words drawn in `control`, with the contrast each has on what is painted behind it. */
function contrasts(control: Element): (readonly [string, number])[] {
  const found: (readonly [string, number])[] = [];
  const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const words = node.textContent?.trim() ?? '';
    const drawn = node.parentElement;
    if (words === '' || drawn === null || drawn.getBoundingClientRect().width <= 1) continue;
    // A plate and a still are pictures with grounds of their own.
    if (drawn.closest(`.${rowStyles.logo ?? ''}, .${rowStyles.still ?? ''}`) !== null) continue;
    const behind = ground(drawn);
    found.push([words, contrast(over(getComputedStyle(drawn).color, behind), behind)]);
  }
  return found;
}

const none = (): void => undefined;
const control = { ref: none };

/** One of each control of the kit that fills with linen. */
function everyControl(): Kit {
  const k = kit('en');
  k.show(
    <>
      <Switch id="on" label="Français" on onToggle={none} />
      <Switch id="off" label="English" on={false} onToggle={none} />
      <CheckRow
        control={control}
        name="FR | Example"
        ticked
        chips={['FR']}
        changed
        onToggle={none}
      />
      <CheckRow control={control} name="DE | Example" ticked={false} onToggle={none} />
      <SettingsRow id="row" label="Content" value="Automatic" detail="12 of 20" onSelect={none} />
      <SegmentedTabs
        id="tabs"
        label="Sections"
        segments={[
          { id: 'live', label: 'Live TV', count: { shown: 3, total: 9 } },
          { id: 'films', label: 'Movies', count: 12 },
        ]}
        selected="live"
        onSelect={none}
      />
      <Tab id="tab" label="Settings" icon="settings" selected onSelect={none} />
      <Button id="button" label="Refresh" icon="refresh" onPress={none} />
      <ToggleButton
        id="favourite"
        label="Favourite"
        icon="star"
        iconOn="star-filled"
        on
        onToggle={none}
      />
      <Select id="sort" label="Sort" value="Provider order" onOpen={none} />
      <OptionsMenu
        id="menu"
        title="Audio"
        options={[
          { key: 'a', label: 'Français', note: '(automatic)' },
          { key: 'b', label: 'English' },
        ]}
        chosen="a"
        onChoose={none}
      />
      <ChannelRow
        control={control}
        star={control}
        number="101"
        name="Example Channel"
        programme="Example Programme"
        sources={{ count: '2 sources', also: ', also on Backup' }}
        favourite={false}
      />
      <ChannelRow control={control} star={control} number="102" name="Example Two" favourite />
      <EpisodeRow
        control={control}
        title="1. Example"
        duration="48 min"
        plot="An example plot."
        progress={0.5}
        progressText="24:00 of 48:00"
      />
      <CategoryRow control={control} name="Favourites" icon="star-filled" selected />
      <AccountRow
        control={control}
        nickname="Backup"
        host="http://pro•••:8080"
        status={{ kind: 'success', icon: 'check', text: 'Active' }}
        expiry="No expiry"
        note="Couldn’t check just now"
        inUse
      />
      <OrderRow id="order" position={1} label="Français" first last={false} onMove={none} />
    </>,
  );
  return k;
}

it('every word on the fill has 4.5:1', async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const { host } = everyControl();
  const fill = [...host.querySelectorAll(`.${FOCUS_RING_CLASSES.fill}`)];
  expect(fill.length).toBeGreaterThanOrEqual(18);
  for (const each of fill) each.classList.add('is-focused');
  const all = fill
    // "Already first": disabled words are dimmed everywhere (05 §2.8).
    .filter((each) => each.getAttribute('aria-disabled') !== 'true')
    .flatMap(contrasts);
  expect(all.map(([words]) => words)).toEqual(
    expect.arrayContaining([
      'On',
      'Off',
      'Changed by you',
      'Automatic',
      '3/9',
      '101',
      '2 sources',
      'FR',
      'Active',
    ]),
  );
  expect(all.filter(([, ratio]) => ratio < 4.5)).toEqual([]);
});

/** An element's picture: the colour at each of its CSS pixels, `at(x, y)` from its top left. */
async function pictureOf(element: Element) {
  const base64 = await page.screenshot({ element, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no canvas');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  return {
    width: image.width,
    height: image.height,
    at(x: number, y: number): Rgb {
      const i = 4 * (Math.floor(y) * image.width + Math.floor(x));
      return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
    },
  };
}

/** How far a colour is from every mix of `a` and `b`. */
function fromMix(color: Rgb, a: Rgb, b: Rgb): number {
  const dot = (u: Rgb, v: Rgb): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const minus = (u: Rgb, v: Rgb): Rgb => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const line = minus(b, a);
  const t = Math.min(1, Math.max(0, dot(minus(color, a), line) / dot(line, line)));
  const off = minus(color, [a[0] + t * line[0], a[1] + t * line[1], a[2] + t * line[2]]);
  return Math.sqrt(dot(off, off));
}

const LINEN: Rgb = [0xff, 0xf3, 0xec];
const INK: Rgb = [0x2b, 0x05, 0x22];
const SOFT_INK: Rgb = [0x5c, 0x18, 0x40];

/** The marks a control can hold: an icon, a switch's track, a thread, the lamp's dot, a chip. */
const MARKS = ['svg', ...['thread', 'lamp'].map((name) => `.${rowStyles[name] ?? 'none'}`)].join();

it('every mark on the fill is ink, 3:1 at the least; nothing in the control is pale', async () => {
  // Every control in one picture: a picture of each takes seconds on a busy machine.
  await page.viewport(1920, 3000);
  document.documentElement.setAttribute('data-ui', 'tv');
  const { host } = everyControl();
  // A layer of its own: its letters are smoothed in greys, not in the colours of a screen's pixels.
  host.style.willChange = 'transform';
  const fill = [...host.querySelectorAll(`.${FOCUS_RING_CLASSES.fill}`)].filter(
    (each) => each.getAttribute('aria-disabled') !== 'true',
  );
  for (const each of fill) each.classList.add('is-focused');
  const picture = await pictureOf(host);
  const origin = host.getBoundingClientRect();
  expect(picture.height).toBe(Math.ceil(origin.height));
  const inside = (part: Element) => {
    const { left, top, right, bottom } = part.getBoundingClientRect();
    return {
      left: left - origin.left,
      top: top - origin.top,
      right: right - origin.left,
      bottom: bottom - origin.top,
    };
  };
  let marks = 0;
  for (const each of fill) {
    const name = each.getAttribute('aria-label') ?? each.textContent;
    const box = inside(each);
    // Nothing but linen and ink, a picture (a plate, a still) aside. Inside the round ends, and clear
    // of the 11 px that a neighbour's ring takes, only.
    const pictures = [
      ...each.querySelectorAll(`.${rowStyles.logo ?? ''}, .${rowStyles.still ?? ''}`),
    ].map(inside);
    const foreign = new Set<string>();
    const edge = Math.max(12, (box.bottom - box.top) * 0.2);
    for (let y = box.top + edge; y < box.bottom - edge; y += 1) {
      for (let x = box.left + 16; x < box.right - 16; x += 1) {
        if (
          pictures.some(
            (p) => x >= p.left - 1 && x <= p.right + 1 && y >= p.top - 1 && y <= p.bottom + 1,
          )
        ) {
          continue;
        }
        const color = picture.at(x, y);
        const off = Math.min(
          fromMix(color, LINEN, INK),
          fromMix(color, LINEN, SOFT_INK),
          fromMix(color, INK, SOFT_INK),
        );
        if (off > 12) foreign.add(color.join(' '));
      }
    }
    expect([...foreign], name).toEqual([]);
    // Each mark's darkest part, against the linen or the shade it stands on.
    for (const mark of each.querySelectorAll(`${MARKS}, [role='switch'] > :last-child`)) {
      const { left, top, right, bottom } = inside(mark);
      if (right - left < 2) continue;
      const under = picture.at(left - 1, (top + bottom) / 2);
      let best = 1;
      for (let y = Math.ceil(top); y < bottom; y += 1) {
        for (let x = Math.ceil(left); x < right; x += 1) {
          best = Math.max(best, contrast(picture.at(x, y), under));
        }
      }
      expect(best, `${name}: ${mark.outerHTML.slice(0, 80)}`).toBeGreaterThanOrEqual(3);
      marks += 1;
    }
  }
  expect(marks).toBeGreaterThanOrEqual(16);
});
