// The icon sprite and the Icon component (UI-02a; UX §2.10, §7.3, §7.7).
import { render } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon, type IconProps } from './icon.tsx';
import styles from './icon.module.css';
import { ICON_NAMES, MIRRORED_ICONS } from './names.ts';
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

/** The absolute end point of every segment of a path. */
function endPoints(d: string): (readonly [number, number])[] {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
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
  it('is a plain SVG document with one symbol per IconName, in the same order', () => {
    expect(sprite.startsWith('<svg xmlns="http://www.w3.org/2000/svg">')).toBe(true);
    expect(SYMBOLS.map((s) => s.attributes.get('id'))).toEqual([...ICON_NAMES]);
  });

  it('draws every symbol on a 24 × 24 grid with a 2 px round stroke in currentColor (UX §2.10)', () => {
    for (const s of SYMBOLS) {
      expect(Object.fromEntries(s.attributes)).toEqual({
        id: s.attributes.get('id'),
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      });
    }
  });

  it('draws with paths, circles and rects only, and fills only with currentColor', () => {
    const allowed: Readonly<Record<string, readonly string[]>> = {
      path: ['d', 'fill'],
      circle: ['cx', 'cy', 'r', 'fill'],
      rect: ['x', 'y', 'width', 'height', 'rx', 'fill'],
    };
    for (const s of SYMBOLS) {
      const id = s.attributes.get('id');
      expect(s.shapes.length, id).toBeGreaterThan(0);
      // Nothing but the self-closing shapes inside a symbol.
      expect(s.body.replace(/<\w+[^>]*?\/>/g, '').trim(), id).toBe('');
      for (const shape of s.shapes) {
        expect(Object.keys(allowed), id).toContain(shape.tag);
        for (const name of shape.attributes.keys()) {
          expect(allowed[shape.tag], `${id} ${shape.tag}`).toContain(name);
        }
      }
    }
    const fills = SYMBOLS.flatMap((s) => s.shapes.map((shape) => shape.attributes.get('fill')));
    expect(new Set(fills.filter((fill) => fill !== undefined))).toEqual(new Set(['currentColor']));
  });

  it('holds no style, script, link or event handler: the CSP allows none (docs/03 §7.3)', () => {
    const markup = sprite.replace(/<!--[\s\S]*?-->/g, '');
    expect(markup).not.toMatch(/style|script|href|url\(|<image|<use|foreignObject|\son\w+=/i);
    // The only URL is the SVG namespace, which SEC-08 allows.
    expect([...sprite.matchAll(/https?:\/\/[^"\s]+/g)].map((m) => m[0])).toEqual([
      'http://www.w3.org/2000/svg',
    ]);
  });

  it('stays inside the grid, so the 2 px stroke is never cut at the edge', () => {
    const inside = (v: number) => v >= 1 && v <= 23;
    for (const s of SYMBOLS) {
      const id = s.attributes.get('id');
      for (const { tag, attributes: a } of s.shapes) {
        const n = (name: string) => Number(a.get(name));
        const points: (readonly [number, number])[] =
          tag === 'circle'
            ? [
                [n('cx') - n('r'), n('cy') - n('r')],
                [n('cx') + n('r'), n('cy') + n('r')],
              ]
            : tag === 'rect'
              ? [
                  [n('x'), n('y')],
                  [n('x') + n('width'), n('y') + n('height')],
                ]
              : endPoints(a.get('d') ?? '');
        for (const [x, y] of points) expect(inside(x) && inside(y), `${id}: ${x},${y}`).toBe(true);
      }
    }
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
});
