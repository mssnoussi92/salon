// The design system's stylesheets (UI-02a; the new look: UI-13a). Stylelint checks the floor rules (logical longhands, no
// flexbox gap, no :focus-visible, no hex outside tokens.css; 04 §1.6); these tests check the values
// against UX §2, the contrast targets of PRD §5.7, and that the stylesheets agree with each other.
import { FOCUS_CLASS, FOCUS_NUDGE_ATTRIBUTE } from '@salon/focus';
import { describe, expect, it } from 'vitest';
import pictureCss from '../components/picture.module.css?raw';
import spinnerCss from '../components/spinner.module.css?raw';
import iconCss from '../icons/icon.module.css?raw';
import shellCss from '../shell/shell.module.css?raw';
import baseCss from './base.css?raw';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from './classes.ts';
import focusRingCss from './focus-ring.css?raw';
import fontsCss from './fonts.css?raw';
import indexCss from './index.css?raw';
import statesCss from './states.css?raw';
import tokensCss from './tokens.css?raw';

interface Rule {
  readonly media: string | undefined;
  readonly selectors: readonly string[];
  readonly declarations: ReadonlyMap<string, string>;
}

/** Just enough of a CSS parser for these files: rules, @media blocks, declarations. */
function parse(css: string): Rule[] {
  const rules: Rule[] = [];
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''), undefined, rules);
  return rules;
}

function walk(text: string, media: string | undefined, out: Rule[]): void {
  let from = 0;
  for (let open = text.indexOf('{'); open !== -1; open = text.indexOf('{', from)) {
    let depth = 1;
    let close = open + 1;
    for (; depth > 0; close++) {
      if (text[close] === '{') depth++;
      if (text[close] === '}') depth--;
    }
    const raw = text.slice(from, open);
    const prelude = raw.slice(raw.lastIndexOf(';') + 1).trim();
    const body = text.slice(open + 1, close - 1);
    if (prelude.startsWith('@media')) {
      walk(body, prelude.slice('@media'.length).trim(), out);
    } else {
      const declarations = new Map<string, string>();
      for (const part of body.split(';')) {
        const colon = part.indexOf(':');
        if (colon === -1) continue;
        declarations.set(
          part.slice(0, colon).trim(),
          part
            .slice(colon + 1)
            .trim()
            .replace(/\s+/g, ' '),
        );
      }
      const selectors = prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
      out.push({ media, selectors, declarations });
    }
    from = close;
  }
}

const TOKENS = parse(tokensCss);
const BASE = parse(baseCss);
const RING = parse(focusRingCss);
const STATES = parse(statesCss);
const SHEETS = { tokensCss, fontsCss, baseCss, focusRingCss, statesCss, iconCss, shellCss };

type Mode = 'desktop' | 'touch' | 'tv';

const LOW_EFFECTS = ":root[data-effects='low']";

/**
 * The custom properties a mode sees: :root, then its own block, then the low-effect block in TV
 * mode, where the UI mode turns low effects on (PERF-11); then the blocks of `media`.
 */
function tokens(mode: Mode, media?: string): Map<string, string> {
  const values = new Map<string, string>();
  const apply = (selector: string, inMedia: string | undefined) => {
    for (const rule of TOKENS) {
      if (rule.media !== inMedia || !rule.selectors.includes(selector)) continue;
      for (const [name, value] of rule.declarations) values.set(name, value);
    }
  };
  apply(':root', undefined);
  if (mode !== 'desktop') apply(`:root[data-ui='${mode}']`, undefined);
  if (mode === 'tv') apply(LOW_EFFECTS, undefined);
  if (media !== undefined) {
    apply(':root', media);
    apply(':root[data-ui]', media);
    if (mode !== 'desktop') apply(`:root[data-ui='${mode}']`, media);
  }
  return values;
}

/** Substitutes var() references until none is left. */
function resolve(values: ReadonlyMap<string, string>, name: string): string {
  const value = values.get(name);
  if (value === undefined) throw new Error(`${name} is not defined`);
  return value.replace(/var\((--[\w-]+)\)/g, (_m, inner: string) => resolve(values, inner));
}

const rem = (px: number) => `${px / 16}rem`;

function rule(rules: readonly Rule[], selector: string): ReadonlyMap<string, string> {
  const found = rules.find((r) => r.selectors.includes(selector));
  if (found === undefined) throw new Error(`no rule for ${selector}`);
  return found.declarations;
}

describe('tokens.css holds UX §2 value for value', () => {
  // [token, TV px, phone px, desktop px]: UX §2.4 type, §2.5 spacing, §2.6 radii, §2.8 focus,
  // §2.10 icons, §2.15 thread, §3.1 margins, §3.3 sizes. In rem of the root size: TV px ÷ 16 (UX §2.1).
  const SIZES: readonly (readonly [string, number, number, number])[] = [
    ['type-wall-1-size', 112, 36, 64],
    ['type-wall-1-line', 124, 44, 76],
    ['type-wall-2-size', 84, 30, 44],
    ['type-wall-2-line', 96, 38, 54],
    ['type-display-size', 56, 28, 40],
    ['type-display-line', 64, 34, 48],
    ['type-title-1-size', 40, 22, 28],
    ['type-title-1-line', 48, 28, 36],
    ['type-title-2-size', 32, 18, 20],
    ['type-title-2-line', 44, 24, 28],
    ['type-body-lg-size', 28, 17, 18],
    ['type-body-lg-line', 38, 24, 28],
    ['type-body-size', 24, 16, 16],
    ['type-body-line', 32, 24, 24],
    ['type-secondary-size', 22, 14, 14],
    ['type-secondary-line', 30, 20, 20],
    ['type-label-size', 22, 13, 13],
    ['type-label-line', 28, 16, 16],
    ['type-numeral-xl-size', 64, 36, 40],
    ['type-numeral-xl-line', 72, 44, 48],
    ['space-1', 4, 4, 4],
    ['space-2', 8, 8, 8],
    ['space-3', 12, 12, 12],
    ['space-4', 16, 16, 16],
    ['space-5', 24, 20, 20],
    ['space-6', 32, 24, 24],
    ['space-7', 48, 32, 32],
    ['space-8', 64, 48, 48],
    ['space-9', 96, 64, 64],
    ['radius-sm', 8, 6, 6],
    ['radius-md', 24, 16, 16],
    ['radius-poster', 20, 16, 16],
    ['radius-picture', 24, 18, 18],
    ['radius-lg', 40, 28, 28],
    ['radius-table', 56, 32, 32],
    ['radius-sheet', 56, 28, 28],
    ['radius-window-foot', 0, 26, 26],
    ['focus-frame-width', 7, 3, 3],
    ['focus-frame-gap', 7, 3, 3],
    ['focus-ring-width', 4, 4, 4],
    ['focus-ring-gap', 7, 7, 7],
    ['focus-nudge', 6, 6, 6],
    ['icon-size-control', 32, 24, 20],
    ['icon-size-feature', 40, 24, 24],
    ['page-margin-inline', 96, 16, 48],
    ['page-margin-block', 54, 0, 0],
    ['control-height', 64, 48, 40],
    ['target-min-size', 64, 48, 32],
    ['chip-height', 34, 20, 20],
    ['thread-card', 6, 4, 4],
    ['thread-card-dot', 16, 12, 12],
    ['thread-small', 6, 3, 3],
    ['thread-small-dot', 16, 9, 9],
    ['thread-player', 10, 4, 4],
    ['thread-player-dot', 30, 12, 12],
  ];

  it.each(SIZES)('--%s: TV %i, phone %i, desktop %i px', (name, tv, phone, desktop) => {
    expect(tokens('tv').get(`--${name}`)).toBe(rem(tv));
    expect(tokens('touch').get(`--${name}`)).toBe(rem(phone));
    expect(tokens('desktop').get(`--${name}`)).toBe(rem(desktop));
  });

  it('keeps the TV minimums of UX §2.4: body 24, titles 32, nothing under 22', () => {
    const tv = tokens('tv');
    expect(tv.get('--type-body-size')).toBe(rem(24));
    expect(tv.get('--type-title-2-size')).toBe(rem(32));
    const sizes = [...tv].filter(([name]) => /^--type-.*-size$/.test(name));
    for (const [, value] of sizes) expect(parseFloat(value) * 16).toBeGreaterThanOrEqual(22);
  });

  it('weights: titles, labels, numerals and buttons 600; body 400 (UX §2.4)', () => {
    const all = tokens('tv');
    const weight = (style: string) => resolve(all, `--type-${style}-weight`);
    const semibold = ['wall-1', 'wall-2', 'display', 'title-1', 'title-2', 'label', 'numeral-xl'];
    expect([...semibold, 'button'].map(weight)).toEqual(Array(8).fill('600'));
    expect(['body-lg', 'body', 'secondary'].map(weight)).toEqual(['400', '400', '400']);
  });

  it('the radius of pills, and the font: Salon, then the system’s (UX §2.4, §2.6)', () => {
    expect(tokens('tv').get('--radius-pill')).toBe('999px');
    expect(tokens('desktop').get('--font-family-base')).toBe(
      "'Salon', system-ui, -apple-system, 'Segoe UI', 'Roboto', 'Noto Sans', 'Noto Sans Arabic', sans-serif",
    );
  });

  // UX §2.2, Velours: the same in every mode.
  const COLOURS: Record<string, string> = {
    'bg-canvas': '#07030d',
    'wall-top': '#230a30',
    'wall-mid': '#140720',
    'wall-low': '#090411',
    'bg-surface-1': '#2a0f3a',
    'bg-surface-2': '#21164f',
    'table-low': '#0e0928',
    'bg-surface-3': '#3a2a7a',
    'key-low': '#271b58',
    'table-edge': '#ff8fa6',
    'key-edge': '#a996ff',
    'line-subtle': '#4c3169',
    'line-strong': '#92709a',
    'text-primary': '#fff3ec',
    'text-secondary': '#e9c3d6',
    'text-tertiary': '#b08cb6',
    'text-on-table': '#c9bdf2',
    'text-disabled': '#7d6884',
    'text-inverse': '#2b0522',
    'text-inverse-soft': '#5c1840',
    accent: '#ffc57d',
    'accent-2': '#ff6a85',
    'accent-1-button': '#ffdb97',
    'accent-2-button': '#ffa06e',
    'accent-3-button': '#ff6f88',
    glow: '#ff4f86',
    focus: '#fff3ec',
    'thread-track': 'rgb(255 243 236 / 20%)',
    'plate-1': '#c3b2f2',
    'plate-2': '#8d78cc',
    'plate-3': '#6a54ae',
    veil: '#12051c',
    'veil-sheet': 'rgb(18 5 28 / 62%)',
    danger: '#ff8e86',
    success: '#76dca8',
    warning: '#ffde4d',
    info: '#86c8ff',
  };

  it('the colours, and no mode overrides any of them', () => {
    for (const mode of ['desktop', 'touch', 'tv'] as const) {
      const values = tokens(mode);
      for (const [name, value] of Object.entries(COLOURS)) {
        expect(long(values.get(`--color-${name}`) ?? ''), name).toBe(value);
      }
    }
  });

  it('the ornament’s four ways: ground, the arch’s rings, the bowl’s, the dot (UX §2.2)', () => {
    const PARTS = ['ground', 'arch-1', 'arch-2', 'arch-3', 'bowl-1', 'bowl-2', 'bowl-3', 'dot'];
    const values = tokens('tv');
    expect(
      [1, 2, 3, 4].map((way) =>
        PARTS.map((part) => values.get(`--color-orn-${way}-${part}`)).join(' '),
      ),
    ).toEqual([
      '#1d1450 #30217a #ff8a73 #241963 #3d2c92 #ffd6a0 #1d1450 #ffc57d',
      '#4a1050 #741c6e #ff6e86 #4a1050 #8a2a7c #ffd9c4 #5c1660 #ffc57d',
      '#8e1c4e #b32b5e #ffb27a #8e1c4e #c43b66 #3a2683 #8e1c4e #ffe3be',
      '#2b0f3a #4b1c61 #c9a2ff #2b0f3a #5a2674 #ff8a73 #2b0f3a #ffc57d',
    ]);
  });

  it('the lamp’s light: one recipe, one set of colours per section, none in the player (UX §2.2)', () => {
    const LIGHTS: Record<string, readonly string[]> = {
      ':root': ['#ff9a66', '#ff4f78', '#b31d7c', '#46125f'],
      ":root[data-light='live']": ['#ffb066', '#ff5b62', '#b81f62', '#4a1258'],
      ":root[data-light='films']": ['#ff7fa0', '#e9368f', '#8e1f93', '#38146a'],
      ":root[data-light='series']": ['#e58cff', '#a745f0', '#5b28b8', '#26176b'],
    };
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
    for (const [selector, hexes] of Object.entries(LIGHTS)) {
      const [heart, hot, mid, far] = hexes.map(rgb);
      const light = rule(TOKENS, selector);
      expect(light.get('--wall-light-heart'), selector).toBe(`rgb(${heart} / 96%)`);
      expect(light.get('--wall-light-hot'), selector).toBe(`rgb(${hot} / 96%)`);
      expect(light.get('--wall-light'), selector).toBe(
        [
          'var(--wall-light-heart) 0%',
          `rgb(${hot} / 95%) 15%`,
          `rgb(${hot} / 82%) 26%`,
          `rgb(${mid} / 76%) 41%`,
          `rgb(${mid} / 42%) 56%`,
          `rgb(${far} / 46%) 70%`,
          `rgb(${far} / 18%) 86%`,
          `rgb(${far} / 0%) 100%`,
        ].join(', '),
      );
    }
    expect(rule(TOKENS, ":root[data-light='off']").get('--wall-light')).toBe(
      'transparent, transparent',
    );
    const level = (selector: string) => rule(TOKENS, selector).get('--wall-light-level');
    expect([':root', ":root[data-lamp='low']", ":root[data-lamp='faint']"].map(level)).toEqual([
      '1',
      '0.6667',
      '0.3333',
    ]);
    // Below `full` the heart takes the hot stop's colour: thin orange over violet is olive.
    for (const lamp of ['low', 'faint']) {
      expect(rule(TOKENS, `:root[data-lamp='${lamp}']`).get('--wall-light-heart')).toBe(
        'var(--wall-light-hot)',
      );
    }
  });

  it('only the shell paints the lamp’s light, in a layer of its own over the wall (UX §2.12)', () => {
    const painting = Object.entries(SHEETS).filter(([, css]) => css.includes('var(--wall-light'));
    expect(painting.map(([file]) => file).filter((file) => file !== 'tokensCss')).toEqual([]);
    expect(rule(BASE, 'body::before').get('background-image')).toBe('var(--matter-wall)');
    expect(tokens('tv').get('--matter-wall')).toBe(
      'linear-gradient( to bottom, var(--color-wall-top), var(--color-wall-mid) 50%, var(--color-wall-low) )',
    );
  });

  it('motion: TV 0 / 100 / 150 ms, touch and desktop 0 / 120 / 200 / 300 ms, two curves (UX §2.9)', () => {
    const tv = tokens('tv');
    const desktop = tokens('desktop');
    expect(['instant', 'fast', 'base'].map((m) => tv.get(`--motion-${m}`))).toEqual([
      '0ms',
      '100ms',
      '150ms',
    ]);
    // TV caps every motion at 150 ms, so the slow one is capped too.
    expect(tv.get('--motion-slow')).toBe('150ms');
    expect(['instant', 'fast', 'base', 'slow'].map((m) => desktop.get(`--motion-${m}`))).toEqual([
      '0ms',
      '120ms',
      '200ms',
      '300ms',
    ]);
    expect(tokens('touch').get('--motion-base')).toBe('200ms');
    expect(desktop.get('--ease-out')).toBe('cubic-bezier(0.2, 0, 0, 1)');
    expect(desktop.get('--ease-in')).toBe('cubic-bezier(0.3, 0, 1, 1)');
  });

  it('reduced motion makes every duration 0 in every mode but keeps fades of 100 ms or less (UX §7.4)', () => {
    const media = '(prefers-reduced-motion: reduce)';
    for (const mode of ['desktop', 'touch', 'tv'] as const) {
      const values = tokens(mode, media);
      expect(['fast', 'base', 'slow'].map((m) => values.get(`--motion-${m}`))).toEqual([
        '0ms',
        '0ms',
        '0ms',
      ]);
      expect(values.get('--motion-fade')).toBe('100ms');
    }
    // The block must come after the mode blocks: same specificity, so the later one wins.
    const last = (selector: string) =>
      TOKENS.map((r) => r.selectors.includes(selector)).lastIndexOf(true);
    expect(TOKENS.findIndex((r) => r.media === media)).toBeGreaterThan(last(":root[data-ui='tv']"));
  });

  it('a held arrow makes the focus and the scrolling instant (UX §2.9), after the mode blocks', () => {
    const held = rule(TOKENS, ':root[data-key-repeat]');
    expect([...held.values()]).toEqual(['0ms', '0ms', '0ms']);
    expect(TOKENS[TOKENS.length - 1]?.selectors).toEqual([':root[data-key-repeat]']);
  });

  it('elevation: static shadows on touch and desktop, none on TV (UX §2.7)', () => {
    const shadows = (mode: Mode) =>
      ['raised', 'table'].map((name) => tokens(mode).get(`--shadow-${name}`));
    const still = ['0 1rem 2.5rem rgb(9 4 17 / 60%)', '0 -1rem 2.5rem rgb(9 4 17 / 60%)'];
    expect(shadows('desktop')).toEqual(still);
    expect(shadows('touch')).toEqual(still);
    expect(shadows('tv')).toEqual(['none', 'none']);
  });

  it('low effects (PERF-11, US-15 AC3): no shadow, every motion 150 ms or less, between the mode blocks and the 0 ms ones', () => {
    const low = rule(TOKENS, LOW_EFFECTS);
    expect(Object.fromEntries(low)).toEqual({
      '--shadow-raised': 'none',
      '--shadow-table': 'none',
      '--motion-base': '150ms',
      '--motion-slow': '150ms',
    });
    // With low effects on, whatever the mode underneath: no duration over 150 ms.
    for (const mode of ['desktop', 'touch', 'tv'] as const) {
      const values = tokens(mode);
      for (const [name, value] of low) values.set(name, value);
      for (const motion of ['instant', 'fast', 'base', 'slow', 'fade', 'nudge']) {
        expect(
          parseFloat(values.get(`--motion-${motion}`) ?? ''),
          `${mode} ${motion}`,
        ).toBeLessThanOrEqual(150);
      }
    }
    // Same specificity as the mode blocks: after them, so it wins; before reduced motion and the
    // held keys, which make the durations 0.
    const index = (test: (r: (typeof TOKENS)[number]) => boolean) => TOKENS.findIndex(test);
    const at = index((r) => r.selectors.includes(LOW_EFFECTS));
    expect(at).toBeGreaterThan(index((r) => r.selectors.includes(":root[data-ui='tv']")));
    expect(at).toBeLessThan(index((r) => r.media === '(prefers-reduced-motion: reduce)'));
    expect(at).toBeLessThan(index((r) => r.selectors.includes(':root[data-key-repeat]')));
  });

  it('low effects: images appear without a fade, placeholders don’t pulse (UX §2.11, UX-14)', () => {
    // No fade, and still shown only once loaded (`data-loaded`): a logo waiting in the image
    // queue never covers its place (US-30).
    const image = rule(parse(pictureCss), `${LOW_EFFECTS} .image`);
    expect(Object.fromEntries(image)).toEqual({ transition: 'none' });
    expect(rule(parse(spinnerCss), `${LOW_EFFECTS} .skeleton`).get('animation')).toBe('none');
    // The low-effect rules hang on data-effects, not on the TV layout.
    for (const css of [pictureCss, spinnerCss]) {
      expect(
        parse(css)
          .flatMap((r) => r.selectors)
          .filter((s) => s.includes("data-ui='tv'")),
      ).toEqual([]);
    }
  });

  it('touch: 16 px margins under 400 px wide, 20 from there, on the Fold too (UX §2.5)', () => {
    const margins = TOKENS.filter(
      (r) =>
        r.declarations.has('--page-margin-inline') &&
        r.selectors.includes(":root[data-ui='touch']"),
    );
    expect(margins.map((r) => [r.media, r.declarations.get('--page-margin-inline')])).toEqual([
      [undefined, rem(16)],
      ['(width >= 400px)', rem(20)],
    ]);
  });

  it('the TV block is all rem, so it scales with the root (UX-2)', () => {
    const tv = rule(TOKENS, ":root[data-ui='tv']");
    for (const [name, value] of tv) expect(value, name).not.toMatch(/\d(px|vw|vh|em)\b/);
  });

  it('a zero length keeps its unit: calc(0 + 2rem) is invalid and drops the declaration', () => {
    const zeros = TOKENS.flatMap((r) => [...r.declarations].filter(([, value]) => value === '0'));
    expect(zeros.map(([name]) => name)).toEqual(['--z-base']);
  });
});

/** #abc → #aabbcc, lower case. */
function long(hex: string): string {
  const h = hex.toLowerCase();
  return /^#[0-9a-f]{3}$/.test(h) ? `#${[...h.slice(1)].map((c) => c + c).join('')}` : h;
}

/** WCAG 2.x contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(long(hex).slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` at `alpha` over `under`, as #rrggbb. */
function over(top: string, alpha: number, under: string): string {
  const at = (hex: string, i: number) => parseInt(long(hex).slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The pair, words or mark, its grounds, the least it may be, what UX §2.2 publishes for each. */
type Pair = readonly [string, string, readonly string[], number, readonly number[]];

describe('contrast, measured from the tokens (PRD §5.7, A11Y-01; UX §2.2, §7.1)', () => {
  const colour = (name: string) => tokens('tv').get(`--color-${name}`) ?? '';
  // The grounds of UX §2.2's table, each at its lightest stop.
  const WALL = colour('wall-top');
  const PIECE = colour('bg-surface-1');
  const TABLE = colour('bg-surface-2');
  const KEY = colour('bg-surface-3');
  /** A section's light at one of its stops, over the wall. */
  const LIGHTS = ['', "[data-light='live']", "[data-light='films']", "[data-light='series']"];
  /** (Not its heart, stop 0, whose colour is a token of its own.) */
  const light = (stop: number) =>
    LIGHTS.map((variant) => {
      const stops = (rule(TOKENS, `:root${variant}`).get('--wall-light') ?? '').split(', ');
      const [, r, g, b, alpha] = /rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(stops[stop] ?? '') ?? [];
      const hex = `#${[r, g, b].map((c) => Number(c).toString(16).padStart(2, '0')).join('')}`;
      return over(hex, Number(alpha) / 100, WALL);
    });
  /** The halo where the words of a focused card stand: 42 % of the glow, half way out. */
  const HALO = over(colour('glow'), 0.42, TABLE);
  const TRACK = over(colour('text-primary'), 0.2, TABLE);

  // Two numbers UX §2.2 publishes rest on a colour that is not in its table (the halo, the hour's
  // tint): not compared.
  const PAIRS: readonly Pair[] = [
    [
      'text-primary on the wall, the table, a key',
      'text-primary',
      [WALL, TABLE, KEY],
      4.5,
      [16.7, 14.9, 10.8],
    ],
    ['text-primary on the light’s mid stop, every section', 'text-primary', light(3), 4.5, []],
    ['text-secondary on the wall', 'text-secondary', [WALL], 4.5, [11.4]],
    ['text-secondary on the light’s mid stop, faded to half', 'text-secondary', light(4), 4.5, []],
    ['text-tertiary on the wall', 'text-tertiary', [WALL], 4.5, [6.3]],
    [
      'text-on-table on the table, a key, the halo',
      'text-on-table',
      [TABLE, KEY, HALO],
      4.5,
      [9.3, 6.7],
    ],
    [
      'ink on linen, on the lamp, on the button’s stops',
      'text-inverse',
      ['focus', 'accent', 'accent-1-button', 'accent-2-button', 'accent-3-button'].map(colour),
      4.5,
      [16.8, 11.8, 13.8, 9.2, 6.9],
    ],
    [
      'soft ink on linen, on the button’s last stop',
      'text-inverse-soft',
      ['focus', 'accent-3-button'].map(colour),
      4.5,
      [11.6, 4.7],
    ],
    ['accent as a mark on the table, a key', 'accent', [TABLE, KEY], 3, [10.5, 7.6]],
    ['accent-2 as a mark on the table, a key', 'accent-2', [TABLE, KEY], 3, [5.9, 4.3]],
    ['the thread’s start against its track, on the table', 'accent-2', [TRACK], 3, [3.3]],
    ['danger as words on the table, a key', 'danger', [TABLE, KEY], 4.5, [7.3, 5.3]],
    ['success as words on the table, a key', 'success', [TABLE, KEY], 4.5, [9.7, 7.0]],
    ['warning as words on the table, a key', 'warning', [TABLE, KEY], 4.5, [12.2, 8.8]],
    ['info as words on the table, a key', 'info', [TABLE, KEY], 4.5, [9.1, 6.5]],
    [
      'ink on a chip filled with a status colour',
      'text-inverse',
      ['success', 'warning', 'danger', 'info'].map(colour),
      4.5,
      [],
    ],
    ['the frame against its dark gap', 'focus', [colour('bg-canvas')], 3, [18.8]],
    ['the gap against a white poster', 'bg-canvas', ['#ffffff'], 3, [20.4]],
    [
      'text-primary over a white picture under 62 % of veil',
      'text-primary',
      [over(colour('veil'), 0.62, '#ffffff')],
      4.5,
      [5.2],
    ],
    [
      'line-strong on the wall, a piece, the table',
      'line-strong',
      [WALL, PIECE, TABLE],
      3,
      [4.3, 4.1, 3.9],
    ],
  ];

  it.each(PAIRS)('%s', (_pair, foreground, grounds, least, published) => {
    const given = grounds.map((ground) => contrast(colour(foreground), ground));
    for (const ratio of given) expect(ratio).toBeGreaterThanOrEqual(least);
    // Within a tenth: the document rounds some of them down.
    published.forEach((ratio, i) => expect(Math.abs((given[i] ?? 0) - ratio)).toBeLessThan(0.1));
  });

  it('a white and a black logo both read on the plate’s middle (2.5)', () => {
    const middle = colour('plate-2');
    expect(contrast('#ffffff', middle)).toBeCloseTo(3.7, 1);
    expect(contrast('#000000', middle)).toBeCloseTo(5.7, 1);
  });

  it('the initials stand in the plate’s middle: ink reaches 4.5:1 there, 3:1 at its foot', () => {
    expect(contrast(colour('text-inverse'), colour('plate-2'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colour('text-inverse'), colour('plate-3'))).toBeGreaterThanOrEqual(3);
  });

  it('inside a focused control on TV, ink reaches 4.5:1 on linen and on its shades; soft ink too', () => {
    const linen = colour('focus');
    const shade = over(colour('text-inverse'), 0.12, linen);
    const track = over(colour('text-inverse'), 0.25, linen);
    for (const ink of ['text-inverse', 'text-inverse-soft']) {
      expect(contrast(colour(ink), linen), ink).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colour(ink), shade), ink).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colour(ink), track), ink).toBeGreaterThanOrEqual(3);
    }
    expect(tokens('tv').get('--color-focus-shade')).toBe('rgb(43 5 34 / 12%)');
    expect(tokens('tv').get('--color-focus-track')).toBe('rgb(43 5 34 / 25%)');
  });
});

describe('the stylesheets', () => {
  it('index.css imports the tokens first, then the fonts, the base, the focus and the states', () => {
    expect([...indexCss.matchAll(/@import url\('\.\/([\w-]+\.css)'\)/g)].map((m) => m[1])).toEqual([
      'tokens.css',
      'fonts.css',
      'base.css',
      'focus-ring.css',
      // After the ring: a pressed poster's scale wins over the focused one at equal specificity.
      'states.css',
    ]);
  });

  it('use only custom properties that tokens.css or they define (a var() with a fallback is a component hook)', () => {
    const defined = new Set(TOKENS.flatMap((r) => [...r.declarations.keys()]));
    for (const [file, css] of Object.entries(SHEETS)) {
      const own = new Set([...css.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]));
      for (const [, name] of css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
        expect(defined.has(name ?? '') || own.has(name), `${file}: ${name}`).toBe(true);
      }
    }
  });

  it('animate transform and opacity only (UX §2.9)', () => {
    for (const [file, css] of Object.entries(SHEETS)) {
      for (const r of parse(css)) {
        const transition = r.declarations.get('transition');
        if (transition === undefined || transition === 'none') continue;
        for (const part of transition.split(',')) {
          expect(['transform', 'opacity'], `${file}: ${part}`).toContain(part.trim().split(' ')[0]);
        }
      }
    }
  });

  it('TV mode scales the 1920 × 1080 design from the root font size (UX-2, UX §2.1)', () => {
    const tv = rule(BASE, ":root[data-ui='tv']");
    const formula = /^calc\(100vw \/ (\d+) \* var\(--tv-text-scale\)\)$/.exec(
      tv.get('font-size') ?? '',
    );
    const divisor = Number(formula?.[1]);
    const rootPx = (width: number) =>
      (width / divisor) * Number(tokens('tv').get('--tv-text-scale'));
    expect(rootPx(1920)).toBe(16);
    expect(rootPx(1280)).toBeCloseTo(10.67, 2);
    expect(rootPx(3840)).toBe(32);
    // The page never scrolls on TV: no scrollbar eats into 100vw.
    expect(tv.get('overflow')).toBe('hidden');
    // Touch and desktop keep the browser's root size (UX §2.1, §7.2).
    expect(
      BASE.some(
        (r) =>
          r.declarations.has('font-size') &&
          r.selectors.some((s) => s.includes('html') || s === ':root'),
      ),
    ).toBe(false);
  });

  it('the page is dark with linen words, in the app’s font and the body style', () => {
    expect(rule(BASE, 'html').get('background-color')).toBe('var(--color-bg-canvas)');
    expect(rule(BASE, 'html').get('color')).toBe('var(--color-text-primary)');
    expect(rule(BASE, 'html').get('font-family')).toBe('var(--font-family-base)');
    expect(rule(BASE, 'body').get('font-size')).toBe('var(--type-body-size)');
  });

  it('isolates provider text that carries dir="auto" (US-61 AC4)', () => {
    expect(rule(BASE, "[dir='auto']").get('unicode-bidi')).toBe('isolate');
  });

  it('has a rule for every class name that classes.ts publishes', () => {
    const selectors = [...BASE, ...RING, ...STATES].flatMap((r) => r.selectors).join(' ');
    for (const name of [
      ...Object.values(FOCUS_RING_CLASSES),
      ...Object.values(INTERACTION_CLASSES),
      ...Object.values(UTILITY_CLASSES),
    ]) {
      expect(selectors, name).toMatch(new RegExp(`\\.${name}\\b`));
    }
  });
});

describe('the focus (UX §2.8, UX-3)', () => {
  const frame = rule(RING, '.focusRing::after');
  const OFFSET = 'calc(-1 * (var(--ring-width) + var(--ring-gap)))';

  it('is a pseudo-element outside the element: a frame of linen over a dark gap', () => {
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect(frame.get(side), side).toBe(OFFSET);
    }
    expect(frame.get('border')).toBe('var(--ring-width) solid var(--ring-color)');
    expect(frame.get('box-shadow')).toBe('inset 0 0 0 var(--ring-gap) var(--focus-gap-color)');
    expect(frame.get('pointer-events')).toBe('none');
    const own = rule(RING, '.focusRing');
    expect(own.get('position')).toBe('relative');
    expect(own.get('--ring-width')).toBe('var(--focus-frame-width)');
    expect(own.get('--ring-gap')).toBe('var(--focus-frame-gap)');
    expect(own.get('--ring-color')).toBe('var(--color-focus)');
  });

  it('around a control of words on TV it is the lamp’s ring, 4 TV px wide and 7 away', () => {
    const own = rule(RING, ":root[data-ui='tv'] .focusFill");
    expect(own.get('--ring-width')).toBe('var(--focus-ring-width)');
    expect(own.get('--ring-gap')).toBe('var(--focus-ring-gap)');
    expect(own.get('--ring-color')).toBe('var(--focus-ring-color)');
    // Taken on the root: a focused control's own accent is ink.
    expect(rule(TOKENS, ':root').get('--focus-ring-color')).toBe('var(--color-accent)');
    expect(rule(TOKENS, ':root').get('--focus-gap-color')).toBe('var(--color-bg-canvas)');
  });

  it('hugs the element: its radius is the element’s plus the offset', () => {
    expect(frame.get('border-radius')).toBe(
      'calc( var(--focus-ring-radius, var(--radius-md)) + var(--ring-width) + var(--ring-gap) )',
    );
  });

  it('shows on the element the focus engine marks (FOCUS_CLASS), and replaces the browser outline', () => {
    expect(frame.get('opacity')).toBe('0');
    expect(rule(RING, `.focusRing.${FOCUS_CLASS}::after`).get('opacity')).toBe('1');
    expect(rule(RING, '.focusRing:focus').get('outline')).toBe('none');
  });

  it('on TV a control of words fills with linen, and every mark token inside turns to ink (UX §2.3)', () => {
    const fill = rule(RING, `:root[data-ui='tv'] .focusFill.${FOCUS_CLASS}`);
    expect(fill.get('background-color')).toBe('var(--color-focus)');
    expect(fill.get('background-image')).toBe('none');
    expect(fill.get('color')).toBe('var(--color-text-inverse)');
    const INKS = ['var(--color-text-inverse)', 'var(--color-text-inverse-soft)'];
    for (const mark of [
      'accent',
      'accent-2',
      'success',
      'warning',
      'danger',
      'info',
      'line-strong',
      'text-primary',
      'text-secondary',
      'text-tertiary',
      'text-on-table',
    ]) {
      expect(INKS, mark).toContain(fill.get(`--color-${mark}`));
    }
    expect(fill.get('--color-thread-track')).toBe('var(--color-focus-track)');
    for (const matter of ['matter-key', 'matter-table', 'key-edge']) {
      expect(fill.get(`--${matter}`), matter).toBe('none');
    }
  });

  it('on TV a picture scales 1.08 at once, before the lamp’s halo: 1.7 × its width, 2.2 × its height', () => {
    const picture = ":root[data-ui='tv'] .focusScale";
    expect(rule(RING, picture).get('transition')).toBe('none');
    expect(rule(RING, `${picture}.${FOCUS_CLASS}`).get('transform')).toBe(
      'scale(var(--focus-scale))',
    );
    expect(tokens('tv').get('--focus-scale')).toBe('1.08');
    const halo = rule(RING, `${picture}::before`);
    expect(['top', 'bottom', 'left', 'right'].map((side) => halo.get(side))).toEqual([
      '-60%',
      '-60%',
      '-35%',
      '-35%',
    ]);
    expect(halo.get('background-image')).toBe('var(--focus-halo)');
    expect(halo.get('opacity')).toBe('0');
    expect(rule(RING, `${picture}.${FOCUS_CLASS}::before`).get('opacity')).toBe('1');
    expect(tokens('tv').get('--focus-halo')).toBe(
      'radial-gradient( ellipse closest-side, rgb(255 79 134 / 70%) 0%, rgb(255 79 134 / 42%) 50%, rgb(255 79 134 / 12%) 75%, rgb(255 79 134 / 0%) 100% )',
    );
    // color-glow's own value: a gradient can't take a token at an alpha on Chromium 79.
    expect(tokens('tv').get('--color-glow')).toBe('#ff4f86');
  });

  it('an edge answers: the frame goes 6 px the arrow’s way and comes back in 150 ms (UX §2.9)', () => {
    const nudged = rule(RING, `.focusRing[${FOCUS_NUDGE_ATTRIBUTE}]::after`);
    expect(nudged.get('animation')).toBe('focus-nudge var(--motion-nudge) var(--ease-out)');
    expect(tokens('tv').get('--motion-nudge')).toBe('150ms');
    expect(tokens('tv', '(prefers-reduced-motion: reduce)').get('--motion-nudge')).toBe('0ms');
    const shift = (arrow: string) => [
      ...rule(RING, `.focusRing[${FOCUS_NUDGE_ATTRIBUTE}='${arrow}']`),
    ];
    expect(shift('left')).toEqual([['--nudge-x', 'calc(-1 * var(--focus-nudge))']]);
    expect(shift('right')).toEqual([['--nudge-x', 'var(--focus-nudge)']]);
    expect(shift('up')).toEqual([['--nudge-y', 'calc(-1 * var(--focus-nudge))']]);
    expect(shift('down')).toEqual([['--nudge-y', 'var(--focus-nudge)']]);
  });

  it('is never shown on touch (the layout or a finger, US-11b), nor for the mouse on the desktop; the LG pointer keeps it', () => {
    const hidden = RING.find((r) => r.declarations.get('display') === 'none');
    expect(hidden?.selectors).toEqual([
      ":root[data-ui='touch'] .focusRing::after",
      ":root[data-input='touch'] .focusRing::after",
      ":root[data-ui='desktop'][data-input='pointer'] .focusRing::after",
    ]);
  });
});

describe('hover and pressed (UX §2.8; UI-02b)', () => {
  const selectorsWith = (property: string, value: string) =>
    STATES.filter((r) => r.declarations.get(property) === value).flatMap((r) => r.selectors);

  it('hover: a key’s matter on controls and scale 1.04 on tiles, on the desktop only', () => {
    const hover = STATES.filter((r) => r.selectors.some((s) => s.includes(':hover')));
    expect(hover.map((r) => r.media)).toEqual(['(hover: hover)', '(hover: hover)']);
    for (const r of hover) {
      for (const s of r.selectors) {
        expect(s).toMatch(/^:root:not\(\[data-ui='tv'\]\):not\(\[data-ui='touch'\]\) /);
      }
    }
    expect(selectorsWith('transform', 'scale(var(--hover-scale))')).toEqual([
      ":root:not([data-ui='tv']):not([data-ui='touch']) .stateTile:hover",
    ]);
  });

  it('a press is :active or [data-pressed]: a fill off TV, the pressed scale everywhere', () => {
    const fill = selectorsWith('background-color', 'var(--color-bg-surface-3)').filter(
      (s) => !s.includes(':hover'),
    );
    expect(fill).toEqual([
      ":root:not([data-ui='tv']) .stateControl:not([aria-disabled='true']):active",
      ":root:not([data-ui='tv']) .stateControl:not([aria-disabled='true'])[data-pressed]",
    ]);
    const scale = selectorsWith('transform', 'scale(var(--pressed-scale))');
    expect(scale.filter((s) => s.startsWith(":root[data-ui='tv']"))).toHaveLength(4);
    expect(scale.filter((s) => s.startsWith(":root:not([data-ui='tv'])"))).toHaveLength(2);
    expect(tokens('tv').get('--pressed-scale')).toBe('0.96');
    expect(tokens('touch').get('--pressed-scale')).toBe('0.97');
    expect(tokens('desktop').get('--pressed-scale')).toBe('0.98');
  });

  it('a disabled control shows no hover and no press', () => {
    const interactive = STATES.flatMap((r) => r.selectors).filter(
      (s) => s.includes('.stateControl') && /:hover|:active|\[data-pressed\]/.test(s),
    );
    expect(interactive.length).toBeGreaterThan(0);
    for (const s of interactive) expect(s).toContain(":not([aria-disabled='true'])");
  });
});
