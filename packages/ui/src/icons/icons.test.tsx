// The icon sprite, the Icon component and the mark (UI-02a, redrawn in UI-12; UX §2.10, §7.3, §7.7).
import { render } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';
import iconCss from './icon.module.css?raw';
import { Icon, Mark, type IconProps } from './icon.tsx';
import styles from './icon.module.css';
import { ALWAYS_LIT_ICONS, ICON_NAMES, MIRRORED_ICONS, type IconName } from './names.ts';
import sprite from './sprite.svg?raw';
import spriteUrl from './sprite.svg';

type Attributes = ReadonlyMap<string, string>;

interface SpriteSymbol {
  readonly attributes: Attributes;
  readonly body: string;
  readonly shapes: readonly { readonly tag: string; readonly attributes: Attributes }[];
}

const attributes = (text: string): Attributes =>
  new Map([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1] ?? '', m[2] ?? '']));

const SYMBOLS: readonly SpriteSymbol[] = [
  ...sprite.matchAll(/<symbol ([^>]*)>([\s\S]*?)<\/symbol>/g),
].map((m) => ({
  attributes: attributes(m[1] ?? ''),
  body: (m[2] ?? '').trim(),
  shapes: [...(m[2] ?? '').matchAll(/<(\w+)([^>]*?)\/>/g)].map((s) => ({
    tag: s[1] ?? '',
    attributes: attributes(s[2] ?? ''),
  })),
}));

const symbol = (id: string): SpriteSymbol => {
  const found = SYMBOLS.find((s) => s.attributes.get('id') === id);
  if (found === undefined) throw new Error(`no symbol ${id}`);
  return found;
};

const ARITY: Readonly<Record<string, number>> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
};

/** An arc's fourth and fifth numbers are flags of one figure: "0 0112.6 0" is 0, 0, 1, 12.6, 0. */
const isFlag = (command: string, at: number): boolean =>
  /a/i.test(command) && (at === 3 || at === 4);

/** The commands and the numbers of a path, compact arc flags included. */
function pathTokens(d: string): string[] {
  const out: string[] = [];
  let [command, count] = ['', 0];
  for (let rest = d.trim(); rest !== '';) {
    const next =
      (isFlag(command, count % 7) ? /^[01]/ : /^(?:[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+))/).exec(
        rest,
      )?.[0] ?? /^[a-zA-Z]/.exec(rest)?.[0];
    if (next === undefined) throw new Error(`unreadable path at "${rest.slice(0, 12)}" in ${d}`);
    if (/[a-zA-Z]/.test(next)) [command, count] = [next, 0];
    else count += 1;
    out.push(next);
    rest = rest.slice(next.length).replace(/^[\s,]+/, '');
  }
  return out;
}

/** The absolute end point of every segment of a path. */
function endPoints(d: string): (readonly [number, number])[] {
  const tokens = pathTokens(d);
  const points: (readonly [number, number])[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let command = '';
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i] ?? '';
    if (/[a-zA-Z]/.test(token)) {
      command = token;
      i++;
      if (command === 'z' || command === 'Z') [x, y] = [startX, startY];
      continue;
    }
    const lower = command.toLowerCase();
    const arity = ARITY[lower];
    if (arity === undefined) throw new Error(`unknown command ${command} in ${d}`);
    const args = tokens.slice(i, i + arity).map(Number);
    if (args.length !== arity || args.some((n) => !Number.isFinite(n))) throw new Error(d);
    i += arity;
    const relative = command === lower;
    const [ex, ey] = args.slice(-2) as [number, number];
    if (lower === 'h') x = (relative ? x : 0) + ex;
    else if (lower === 'v') y = (relative ? y : 0) + ex;
    else [x, y] = [(relative ? x : 0) + ex, (relative ? y : 0) + ey];
    if (lower === 'm') {
      [startX, startY] = [x, y];
      command = relative ? 'l' : 'L';
    }
    points.push([x, y]);
  }
  return points;
}

describe('the sprite', () => {
  it('is a plain SVG document with one symbol per IconName, in the same order, then the mark', () => {
    expect(sprite.startsWith('<svg xmlns="http://www.w3.org/2000/svg">')).toBe(true);
    expect(SYMBOLS.map((s) => s.attributes.get('id'))).toEqual([...ICON_NAMES, 'mark']);
    // v2's 50 but `wifi-off` and `diagnostics`, which no screen shows (UI-20; their drawings are in
    // docs/design/icons), then `sources` (UI-17), `search` (US-37), `sort` and `phone` (UI-13b), `filter`
    // (UI-22): a new drawing comes in with its first screen (UI-13a a3).
    expect(ICON_NAMES).toHaveLength(53);
  });

  it('draws each on a 24 × 24 grid, as fills or as lines; what an icon wears comes from its <svg>', () => {
    for (const s of SYMBOLS) {
      const { id, viewBox, ...paint } = Object.fromEntries(s.attributes);
      expect(viewBox, id).toBe(id === 'mark' ? '27 27 54 54' : '0 0 24 24');
      const lines = { fill: 'none', stroke: 'currentColor' };
      expect([{}, lines], id).toContainEqual(paint);
    }
  });

  it('draws with paths only, in the text’s colour or the lamp’s two, never with a colour of its own', () => {
    const values: Readonly<Record<string, RegExp>> = {
      d: /^[Mm]/,
      fill: /^(none|var\(--lit2?\))$/,
      stroke: /^(currentColor|var\(--lit,currentColor\))$/,
      'fill-opacity': /^(\.3|var\(--glow,(0|\.\d+)\))$/,
      'stroke-opacity': /^\.3$/,
      'stroke-width': /^2\.3$/,
    };
    for (const s of SYMBOLS) {
      const id = s.attributes.get('id');
      // Two or three shapes, a body in two parts and a line for the feet at most.
      expect(s.shapes.length, id).toBeGreaterThan(0);
      expect(s.shapes.length, id).toBeLessThanOrEqual(5);
      expect(s.body.replace(/<\w+[^>]*?\/>/g, '').trim(), id).toBe('');
      for (const shape of s.shapes) {
        expect(shape.tag, id).toBe('path');
        for (const [name, value] of shape.attributes) {
          expect(value, `${id} ${name}`).toMatch(values[name] ?? /^no such attribute$/);
        }
      }
    }
  });

  it('has no gradient: Chromium 79 paints none from another file (UX §2.10)', () => {
    expect(sprite).not.toMatch(/<(linear|radial)Gradient|<defs|<filter|<mask/);
  });

  it('leaves the working signs without a light: chevrons, back, close, check, more', () => {
    for (const id of [
      'chevron-up',
      'chevron-down',
      'chevron-start',
      'chevron-end',
      'back',
      'close',
      'check',
      'more',
    ]) {
      expect(symbol(id).body, id).not.toContain('--lit');
    }
    for (const id of ['home', 'live-tv', 'film', 'series', 'star-filled', 'tick-box-on', 'mark']) {
      expect(symbol(id).body, id).toContain('--lit');
    }
  });

  it('holds no style, script, link or event handler: the CSP allows none (docs/03 §7.3)', () => {
    const markup = sprite.replace(/<!--[\s\S]*?-->/g, '');
    expect(markup).not.toMatch(/style|script|href|url\(|<image|<use|foreignObject|\son\w+=/i);
    // The only URL is the SVG namespace, which SEC-08 allows.
    expect([...sprite.matchAll(/https?:\/\/[^"\s]+/g)].map((m) => m[0])).toEqual([
      'http://www.w3.org/2000/svg',
    ]);
  });

  it('stays inside the grid, so no line is cut at the edge', () => {
    // A line needs 1 px for its half width; a filled tip needs none.
    const inside = (v: number, room: number) => v >= room && v <= 24 - room;
    for (const s of SYMBOLS) {
      const id = s.attributes.get('id');
      if (id === 'mark') continue;
      for (const { attributes: a } of s.shapes) {
        const room = s.attributes.has('stroke') || a.has('stroke') ? 1 : 0.5;
        for (const [x, y] of endPoints(a.get('d') ?? '')) {
          expect(inside(x, room) && inside(y, room), `${id}: ${x},${y}`).toBe(true);
        }
      }
    }
  });

  it('reads compact arc flags: "a6.3 6.3 0 0112.6 0" ends 12.6 to the right', () => {
    expect(endPoints('m5.7 8.7a6.3 6.3 0 0112.6 0h-1z')).toEqual([
      [5.7, 8.7],
      [5.7 + 12.6, 8.7],
      [5.7 + 12.6 - 1, 8.7],
    ]);
  });

  it('gives each status its own shape, so none is told by colour alone (A11Y-05, US-60 AC3)', () => {
    const statuses = ['check', 'clock', 'warning', 'alert', 'question', 'info', 'play'];
    expect(new Set(statuses.map((id) => symbol(id).body)).size).toBe(statuses.length);
    expect(symbol('star').body).not.toBe(symbol('star-filled').body);
    expect(symbol('tick-box-on').body).not.toBe(symbol('tick-box-off').body);
  });
});

describe('Icon', () => {
  let host: HTMLElement;
  afterEach(() => {
    render(null, host);
    host.remove();
  });

  function draw(props: IconProps): SVGSVGElement {
    host = document.createElement('div');
    document.body.append(host);
    render(<Icon {...props} />, host);
    const svg = host.querySelector('svg');
    if (svg === null) throw new Error('no svg');
    return svg;
  }
  const classes = (svg: SVGSVGElement) => (svg.getAttribute('class') ?? '').split(' ');

  it('uses its symbol from the sprite file', () => {
    const svg = draw({ name: 'play' });
    expect(svg.querySelector('use')?.getAttribute('href')).toBe(`${spriteUrl}#play`);
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    // Two elements per icon on the page, whatever the drawing (TV: ≤ 1,500 elements).
    expect(svg.querySelectorAll('*')).toHaveLength(1);
  });

  it('is hidden from screen readers when a visible label names its control (UX §2.10)', () => {
    const svg = draw({ name: 'settings' });
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('role')).toBe(false);
    expect(svg.hasAttribute('aria-label')).toBe(false);
  });

  it('is an image named by its label when it stands alone (UX §7.3)', () => {
    const label = 'Close player';
    const svg = draw({ name: 'close', label });
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(label);
    expect(svg.hasAttribute('aria-hidden')).toBe(false);
  });

  it('sizes: control by default, feature for the player and Home tiles, inline with the text', () => {
    expect(classes(draw({ name: 'home' }))).toEqual([styles.icon, styles.control]);
    render(null, host);
    host.remove();
    expect(classes(draw({ name: 'play', size: 'feature' }))).toContain(styles.feature);
    render(null, host);
    host.remove();
    expect(classes(draw({ name: 'check', size: 'inline' }))).toContain(styles.inline);
  });

  it('mirrors in right-to-left only the back arrow and the start and end chevrons (UX §7.7)', () => {
    for (const name of ICON_NAMES) {
      const svg = draw({ name });
      expect(classes(svg).includes(styles.mirrored ?? ''), name).toBe(MIRRORED_ICONS.has(name));
      render(null, host);
      host.remove();
    }
    expect([...MIRRORED_ICONS]).toEqual(['back', 'chevron-start', 'chevron-end']);
    // Re-create a host for afterEach.
    draw({ name: 'home' });
  });

  it('is lit when it says "on"; a kept favourite and a ticked box always are (UX §2.10)', () => {
    const lit = (props: { readonly name: IconName; readonly lit?: boolean }) => {
      const found = classes(draw(props)).includes(styles.lit ?? '');
      render(null, host);
      host.remove();
      return found;
    };
    for (const name of ICON_NAMES) {
      expect(lit({ name }), name).toBe(ALWAYS_LIT_ICONS.has(name));
      expect(lit({ name, lit: true }), name).toBe(true);
    }
    expect([...ALWAYS_LIT_ICONS]).toEqual(['star-filled', 'tick-box-on']);
    draw({ name: 'home' });
  });

  it('takes the lamp’s two colours from the tokens, so that a focused control’s ink reaches them', () => {
    const block = (selector: string) =>
      new RegExp(`${selector.replace('.', '\\.')} \\{([^}]*)\\}`).exec(iconCss)?.[1] ?? '';
    expect(block('.lit')).toContain('--lit: var(--color-accent);');
    expect(block('.lit')).toContain('--lit2: var(--color-accent-2);');
    expect(block('.lit')).toContain('--glow: 1;');
    expect(block('.icon')).toContain('--lit: currentcolor;');
    expect(block('.icon')).not.toContain('--glow');
  });

  it('the mark: its own symbol, hidden from screen readers, its dot always the lamp’s', () => {
    draw({ name: 'home' });
    render(<Mark />, host);
    const svg = host.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    // The symbol's viewBox starts at 27, 27: the same one here would draw the mark outside its box.
    expect(symbol('mark').attributes.get('viewBox')).toBe('27 27 54 54');
    expect(svg?.hasAttribute('viewBox')).toBe(false);
    expect(svg?.querySelector('use')?.getAttribute('href')).toBe(`${spriteUrl}#mark`);
  });
});
