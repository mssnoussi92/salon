// The design system's stylesheets (UI-02a). Stylelint checks the floor rules (logical longhands, no
// flexbox gap, no :focus-visible, no hex outside tokens.css; 04 §1.6); these tests check the values
// against UX §2, the contrast targets of PRD §5.7, and that the stylesheets agree with each other.
import { FOCUS_CLASS } from '@salon/focus';
import { describe, expect, it } from 'vitest';
import artworkCss from '../components/artwork.module.css?raw';
import spinnerCss from '../components/spinner.module.css?raw';
import iconCss from '../icons/icon.module.css?raw';
import shellCss from '../shell/shell.module.css?raw';
import baseCss from './base.css?raw';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from './classes.ts';
import focusRingCss from './focus-ring.css?raw';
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
const SHEETS = { tokensCss, baseCss, focusRingCss, statesCss, iconCss, shellCss };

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
  // [token, TV px, phone px, desktop px]: UX §2.4 type, §2.5 spacing, §2.6 radii, §2.8 ring,
  // §2.10 icons, §3.1 margins, §3.3 sizes. In rem of the root size: TV px ÷ 16 (UX §2.1).
  const SIZES: readonly (readonly [string, number, number, number])[] = [
    ['type-display-size', 56, 28, 40],
    ['type-display-line', 64, 34, 48],
    ['type-title-1-size', 40, 22, 28],
    ['type-title-1-line', 48, 28, 36],
    ['type-title-2-size', 32, 18, 20],
    ['type-title-2-line', 40, 24, 28],
    ['type-body-lg-size', 28, 17, 18],
    ['type-body-lg-line', 36, 24, 28],
    ['type-body-size', 24, 16, 16],
    ['type-body-line', 32, 24, 24],
    ['type-secondary-size', 20, 14, 14],
    ['type-secondary-line', 28, 20, 20],
    ['type-label-size', 20, 13, 13],
    ['type-label-line', 24, 16, 16],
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
    ['radius-sm', 6, 4, 4],
    ['radius-md', 12, 8, 8],
    ['radius-lg', 16, 12, 12],
    ['focus-ring-width', 4, 4, 4],
    ['focus-ring-gap', 2, 2, 2],
    ['focus-ring-offset', 6, 6, 6],
    ['icon-size-control', 32, 24, 20],
    ['icon-size-feature', 40, 24, 24],
    ['page-margin-inline', 96, 16, 48],
    ['page-margin-block', 54, 0, 0],
    ['control-height', 64, 48, 40],
    ['target-min-size', 64, 44, 32],
    ['chip-height', 32, 20, 20],
    ['progress-height', 6, 4, 4],
  ];

  it.each(SIZES)('--%s: TV %i, phone %i, desktop %i px', (name, tv, phone, desktop) => {
    expect(tokens('tv').get(`--${name}`)).toBe(rem(tv));
    expect(tokens('touch').get(`--${name}`)).toBe(rem(phone));
    expect(tokens('desktop').get(`--${name}`)).toBe(rem(desktop));
  });

  it('keeps the TV minimums of PRD §5.7: body 24, secondary 20, titles 32, nothing under 20', () => {
    const tv = tokens('tv');
    expect(tv.get('--type-body-size')).toBe(rem(24));
    expect(tv.get('--type-secondary-size')).toBe(rem(20));
    expect(tv.get('--type-title-2-size')).toBe(rem(32));
    const sizes = [...tv].filter(([name]) => /^--type-.*-size$/.test(name));
    for (const [, value] of sizes) expect(parseFloat(value) * 16).toBeGreaterThanOrEqual(20);
  });

  it('weights: display 700; titles, labels and numerals 600; body 400, buttons 600 (UX §2.4)', () => {
    const all = tokens('tv');
    const weight = (style: string) => resolve(all, `--type-${style}-weight`);
    expect(weight('display')).toBe('700');
    expect(['title-1', 'title-2', 'label', 'numeral-xl', 'button'].map(weight)).toEqual(
      Array(5).fill('600'),
    );
    expect(['body-lg', 'body', 'secondary'].map(weight)).toEqual(['400', '400', '400']);
  });

  it('the radius of pills and sheets, and the system font stack (UX §2.4, §2.6)', () => {
    expect(tokens('tv').get('--radius-pill')).toBe('999px');
    expect(tokens('touch').get('--radius-sheet')).toBe(rem(16));
    expect(tokens('desktop').get('--font-family-base')).toBe(
      "system-ui, -apple-system, 'Segoe UI', 'Roboto', 'Noto Sans', 'Helvetica Neue', 'Arial', sans-serif",
    );
  });

  // UX §2.2, the dark theme: the same in every mode.
  const COLOURS: Record<string, string> = {
    'bg-canvas': '#0b0e14',
    'bg-surface-1': '#141923',
    'bg-surface-2': '#1c2230',
    'bg-surface-3': '#283043',
    'line-subtle': '#2e3646',
    'line-strong': '#6b768e',
    'text-primary': '#f3f5f9',
    'text-secondary': '#b7bfcd',
    'text-tertiary': '#8e98aa',
    'text-disabled': '#5f6878',
    'text-inverse': '#0b0e14',
    accent: '#5b9dff',
    focus: '#ffffff',
    success: '#3dd68c',
    warning: '#ffb547',
    danger: '#ff7070',
    info: '#6eb6ff',
    'tile-1': '#2f4a7a',
    'tile-2': '#5a3a7a',
    'tile-3': '#2f6b5e',
    'tile-4': '#7a5530',
    'tile-5': '#7a3446',
    'tile-6': '#2f6273',
    'tile-7': '#5a6b2f',
    'tile-8': '#6b3a6b',
  };

  it('the colours, and no mode overrides any of them', () => {
    for (const mode of ['desktop', 'touch', 'tv'] as const) {
      const values = tokens(mode);
      for (const [name, hex] of Object.entries(COLOURS)) {
        expect(long(values.get(`--color-${name}`) ?? ''), name).toBe(hex);
      }
      expect(values.get('--color-scrim')).toBe('rgb(0 0 0 / 72%)');
    }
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

  it('elevation: a static shadow on touch and desktop, none on TV (UX §2.7)', () => {
    expect(tokens('desktop').get('--shadow-raised')).toBe('0 0.5rem 1.5rem rgb(0 0 0 / 50%)');
    expect(tokens('touch').get('--shadow-raised')).toBe('0 0.5rem 1.5rem rgb(0 0 0 / 50%)');
    expect(tokens('tv').get('--shadow-raised')).toBe('none');
  });

  it('low effects (PERF-11, US-15 AC3): no shadow, every motion 150 ms or less, between the mode blocks and the 0 ms ones', () => {
    const low = rule(TOKENS, LOW_EFFECTS);
    expect(Object.fromEntries(low)).toEqual({
      '--shadow-raised': 'none',
      '--motion-base': '150ms',
      '--motion-slow': '150ms',
    });
    // With low effects on, whatever the mode underneath: no duration over 150 ms.
    for (const mode of ['desktop', 'touch', 'tv'] as const) {
      const values = tokens(mode);
      for (const [name, value] of low) values.set(name, value);
      for (const motion of ['instant', 'fast', 'base', 'slow', 'fade']) {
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
    // queue never covers its initials with its surface-1 box (US-30).
    const image = rule(parse(artworkCss), `${LOW_EFFECTS} .image`);
    expect(Object.fromEntries(image)).toEqual({ transition: 'none' });
    expect(rule(parse(spinnerCss), `${LOW_EFFECTS} .skeleton`).get('animation')).toBe('none');
    // The low-effect rules hang on data-effects, not on the TV layout.
    for (const css of [artworkCss, spinnerCss]) {
      expect(
        parse(css)
          .flatMap((r) => r.selectors)
          .filter((s) => s.includes("data-ui='tv'")),
      ).toEqual([]);
    }
  });

  it('a tablet keeps 24 px margins; a phone in landscape keeps 16 (UX §3.1)', () => {
    const tablet = TOKENS.find((r) => r.media === '(width >= 600px) and (height >= 500px)');
    expect(tablet?.selectors).toEqual([":root[data-ui='touch']"]);
    expect(tablet?.declarations.get('--page-margin-inline')).toBe(rem(24));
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

describe('contrast, measured from the tokens (PRD §5.7, A11Y-01; UX §2.2, §7.1)', () => {
  const colour = (name: string) => tokens('tv').get(`--color-${name}`) ?? '';
  const SURFACES = ['bg-canvas', 'bg-surface-1', 'bg-surface-2', 'bg-surface-3'];

  it.each([
    'text-primary',
    'text-secondary',
    'text-tertiary',
    'accent',
    'success',
    'warning',
    'danger',
  ])('%s reaches 4.5:1 as text on every surface', (foreground) => {
    for (const surface of SURFACES) {
      expect(contrast(colour(foreground), colour(surface)), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the focus ring reaches 3:1 on every surface, and its canvas gap 3:1 against a white poster', () => {
    for (const surface of SURFACES)
      expect(contrast(colour('focus'), colour(surface))).toBeGreaterThan(3);
    expect(contrast(colour('bg-canvas'), '#f5f5f5')).toBeGreaterThan(3);
  });

  it('control edges reach 3:1 everywhere but surface-3, where fields never sit', () => {
    for (const surface of SURFACES.slice(0, 3)) {
      expect(contrast(colour('line-strong'), colour(surface)), surface).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(colour('line-strong'), colour('bg-surface-3'))).toBeLessThan(3);
  });

  it('inverse text on the focused fill, the accent and the status chips reaches 4.5:1', () => {
    for (const fill of ['focus', 'accent', 'warning', 'danger', 'success']) {
      expect(contrast(colour('text-inverse'), colour(fill)), fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('every initials tile gives primary text at least 5.3:1 (UX §2.2)', () => {
    for (let i = 1; i <= 8; i++) {
      expect(contrast(colour('text-primary'), colour(`tile-${i}`))).toBeGreaterThanOrEqual(5.3);
    }
  });

  it('matches the ratios UX §2.2 publishes, to one decimal', () => {
    const published: readonly (readonly [string, string, number])[] = [
      ['text-primary', 'bg-canvas', 17.7],
      ['text-secondary', 'bg-surface-2', 8.6],
      ['text-tertiary', 'bg-surface-3', 4.5],
      ['accent', 'bg-surface-3', 4.8],
      ['danger', 'bg-surface-3', 4.9],
      ['line-strong', 'bg-surface-2', 3.5],
      ['focus', 'bg-canvas', 19.3],
      ['text-inverse', 'accent', 7.1],
      ['text-inverse', 'warning', 11.0],
    ];
    for (const [fg, bg, ratio] of published) {
      expect(contrast(colour(fg), colour(bg)), `${fg} on ${bg}`).toBeCloseTo(ratio, 1);
    }
  });
});

describe('the stylesheets', () => {
  it('index.css imports the tokens first, then the base, the focus ring and the states', () => {
    expect([...indexCss.matchAll(/@import url\('\.\/([\w-]+\.css)'\)/g)].map((m) => m[1])).toEqual([
      'tokens.css',
      'base.css',
      'focus-ring.css',
      // After the ring: a pressed poster's scale wins over the focused one at equal specificity.
      'states.css',
    ]);
  });

  it('use only custom properties that tokens.css defines (a var() with a fallback is a component hook)', () => {
    const defined = new Set(TOKENS.flatMap((r) => [...r.declarations.keys()]));
    for (const [file, css] of Object.entries(SHEETS)) {
      for (const [, name] of css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
        expect(defined.has(name ?? ''), `${file}: ${name}`).toBe(true);
      }
    }
  });

  it('animate transform and opacity only (UX §2.9)', () => {
    for (const [file, css] of Object.entries(SHEETS)) {
      for (const r of parse(css)) {
        const transition = r.declarations.get('transition');
        if (transition === undefined) continue;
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

  it('the page is dark with primary text, in the system font and the body style', () => {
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

describe('the focus ring (UX §2.8, UX-3)', () => {
  const ring = rule(RING, '.focusRing::after');

  it('is a pseudo-element 6 TV px outside the element, 4 TV px of white over a 2 TV px canvas gap', () => {
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect(ring.get(side), side).toBe('calc(-1 * var(--focus-ring-offset))');
    }
    expect(ring.get('border')).toBe('var(--focus-ring-width) solid var(--color-focus)');
    expect(ring.get('box-shadow')).toBe('inset 0 0 0 var(--focus-ring-gap) var(--color-bg-canvas)');
    expect(ring.get('pointer-events')).toBe('none');
    expect(rule(RING, '.focusRing').get('position')).toBe('relative');
  });

  it('hugs the element: its radius is the element’s plus the offset', () => {
    expect(ring.get('border-radius')).toBe(
      'calc(var(--focus-ring-radius, var(--radius-md)) + var(--focus-ring-offset))',
    );
  });

  it('shows on the element the focus engine marks (FOCUS_CLASS), and replaces the browser outline', () => {
    expect(ring.get('opacity')).toBe('0');
    expect(rule(RING, `.focusRing.${FOCUS_CLASS}::after`).get('opacity')).toBe('1');
    expect(rule(RING, '.focusRing:focus').get('outline')).toBe('none');
  });

  it('on TV, text controls fill white with inverse text and posters scale 1.08 above their neighbours', () => {
    const fill = rule(RING, `:root[data-ui='tv'] .focusFill.${FOCUS_CLASS}`);
    expect(fill.get('background-color')).toBe('var(--color-focus)');
    expect(fill.get('color')).toBe('var(--color-text-inverse)');
    const scale = rule(RING, `:root[data-ui='tv'] .focusScale.${FOCUS_CLASS}`);
    expect(scale.get('transform')).toBe('scale(var(--focus-scale))');
    expect(scale.get('z-index')).toBe('var(--z-raised)');
    expect(tokens('tv').get('--focus-scale')).toBe('1.08');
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

  it('hover: a surface-3 fill on controls and scale 1.04 on tiles, on the desktop only', () => {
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

  it('a press is :active or [data-pressed]: a fill off TV, the pressed scale on TV and touch', () => {
    const fill = selectorsWith('background-color', 'var(--color-bg-surface-3)').filter(
      (s) => !s.includes(':hover'),
    );
    expect(fill).toEqual([
      ":root:not([data-ui='tv']) .stateControl:not([aria-disabled='true']):active",
      ":root:not([data-ui='tv']) .stateControl:not([aria-disabled='true'])[data-pressed]",
    ]);
    const scale = selectorsWith('transform', 'scale(var(--pressed-scale))');
    expect(scale.filter((s) => s.startsWith(":root[data-ui='tv']"))).toHaveLength(4);
    expect(scale.filter((s) => s.startsWith(":root[data-ui='touch']"))).toHaveLength(2);
    // The desktop presses with the fill only (UX §2.8).
    expect(scale.some((s) => s.startsWith(':root:not'))).toBe(false);
    expect(tokens('tv').get('--pressed-scale')).toBe('0.96');
    expect(tokens('touch').get('--pressed-scale')).toBe('0.98');
  });

  it('a disabled control shows no hover and no press', () => {
    const interactive = STATES.flatMap((r) => r.selectors).filter(
      (s) => s.includes('.stateControl') && /:hover|:active|\[data-pressed\]/.test(s),
    );
    expect(interactive.length).toBeGreaterThan(0);
    for (const s of interactive) expect(s).toContain(":not([aria-disabled='true'])");
  });
});
