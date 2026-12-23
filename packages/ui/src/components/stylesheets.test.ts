// The kit's stylesheets and sources against the floor rules Stylelint and ESLint don't see
// (UI-02b; UX §2.9; 03 §7.3; 04 §1.6): tokens that exist, only transform and opacity animated, no
// flexbox gap or filters, every class a component asks for present in its module, and no inline
// style attribute, eval or HTML injection in the sources.
import { describe, expect, it } from 'vitest';
import focusRingCss from '../styles/focus-ring.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import artworkCss from './artwork.module.css?raw';
import artworkSrc from './artwork.tsx?raw';
import badgesCss from './badges.module.css?raw';
import badgesSrc from './badges.tsx?raw';
import buttonCss from './button.module.css?raw';
import buttonSrc from './button.tsx?raw';
import cardsCss from './cards.module.css?raw';
import cardsSrc from './cards.tsx?raw';
import choiceCss from './choice.module.css?raw';
import choiceSrc from './choice.tsx?raw';
import controlSrc from './control.ts?raw';
import endsAtSrc from './ends-at.tsx?raw';
import feedbackCss from './feedback.module.css?raw';
import feedbackSrc from './feedback.tsx?raw';
import fieldCss from './field.module.css?raw';
import fieldSrc from './field.tsx?raw';
import ornamentCss from './ornament.module.css?raw';
import ornamentSrc from './ornament.tsx?raw';
import overlaysCss from './overlays.module.css?raw';
import overlaysSrc from './overlays.tsx?raw';
import pictureCss from './picture.module.css?raw';
import pictureSrc from './picture.tsx?raw';
import plateCss from './plate.module.css?raw';
import plateSrc from './plate.tsx?raw';
import pressSrc from './press-feedback.ts?raw';
import rowsCss from './rows.module.css?raw';
import rowsSrc from './rows.tsx?raw';
import seekBarCss from './seek-bar.module.css?raw';
import seekBarSrc from './seek-bar.tsx?raw';
import spinnerCss from './spinner.module.css?raw';
import spinnerSrc from './spinner.tsx?raw';
import threadCss from './thread.module.css?raw';
import threadSrc from './thread.tsx?raw';

const SHEETS: Readonly<Record<string, string>> = {
  'artwork.module.css': artworkCss,
  'badges.module.css': badgesCss,
  'button.module.css': buttonCss,
  'cards.module.css': cardsCss,
  'choice.module.css': choiceCss,
  'feedback.module.css': feedbackCss,
  'field.module.css': fieldCss,
  'ornament.module.css': ornamentCss,
  'overlays.module.css': overlaysCss,
  'picture.module.css': pictureCss,
  'plate.module.css': plateCss,
  'rows.module.css': rowsCss,
  'seek-bar.module.css': seekBarCss,
  'spinner.module.css': spinnerCss,
  'thread.module.css': threadCss,
};

const SOURCES: Readonly<Record<string, string>> = {
  'artwork.tsx': artworkSrc,
  'badges.tsx': badgesSrc,
  'button.tsx': buttonSrc,
  'cards.tsx': cardsSrc,
  'choice.tsx': choiceSrc,
  'control.ts': controlSrc,
  'ends-at.tsx': endsAtSrc,
  'feedback.tsx': feedbackSrc,
  'field.tsx': fieldSrc,
  'ornament.tsx': ornamentSrc,
  'overlays.tsx': overlaysSrc,
  'picture.tsx': pictureSrc,
  'plate.tsx': plateSrc,
  'press-feedback.ts': pressSrc,
  'rows.tsx': rowsSrc,
  'seek-bar.tsx': seekBarSrc,
  'spinner.tsx': spinnerSrc,
  'thread.tsx': threadSrc,
};

const uncomment = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const definedIn = (css: string): Set<string> =>
  new Set(Array.from(uncomment(css).matchAll(/(--[\w-]+)\s*:/g), (m) => m[1] ?? ''));
const classesOf = (css: string): Set<string> =>
  new Set(Array.from(uncomment(css).matchAll(/\.([a-zA-Z][\w]*)/g), (m) => m[1] ?? ''));

/** The bodies of the `@keyframes` blocks of a sheet. */
function keyframes(css: string): string[] {
  const out: string[] = [];
  const text = uncomment(css);
  for (const match of text.matchAll(/@keyframes\s+[\w-]+\s*\{/g)) {
    let depth = 1;
    let at = (match.index ?? 0) + match[0].length;
    const from = at;
    for (; depth > 0; at++) {
      if (text[at] === '{') depth++;
      if (text[at] === '}') depth--;
    }
    out.push(text.slice(from, at - 1));
  }
  return out;
}

describe('the kit stylesheets', () => {
  // focus-ring.css gives every focusable element its frame's three values.
  const tokens = new Set([...definedIn(tokensCss), ...definedIn(focusRingCss)]);

  it('use only the tokens tokens.css defines (or their own; one with a fallback is a hook)', () => {
    for (const [file, css] of Object.entries(SHEETS)) {
      const own = definedIn(css);
      for (const [, name] of uncomment(css).matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
        expect(tokens.has(name ?? '') || own.has(name ?? ''), `${file}: ${name}`).toBe(true);
      }
    }
  });

  it('animate transform and opacity only (UX §2.9)', () => {
    for (const [file, css] of Object.entries(SHEETS)) {
      for (const [, value] of uncomment(css).matchAll(/transition\s*:\s*([^;]+);/g)) {
        for (const part of (value ?? '').split(',')) {
          expect(['transform', 'opacity', 'none'], `${file}: ${part}`).toContain(
            part.trim().split(/\s+/)[0],
          );
        }
      }
      for (const body of keyframes(css)) {
        for (const [, property] of body.matchAll(/([\w-]+)\s*:/g)) {
          expect(['transform', 'opacity'], `${file}: @keyframes ${property}`).toContain(property);
        }
      }
    }
  });

  it('have no flexbox gap, no filters and no !important (04 §1.6, UX §2.9)', () => {
    for (const [file, css] of Object.entries(SHEETS)) {
      const text = uncomment(css);
      expect(text, file).not.toMatch(/(^|[\s;{])(row-|column-)?gap\s*:/);
      expect(text, file).not.toMatch(/(^|[\s;{])(backdrop-)?filter\s*:/);
      expect(text, file).not.toContain('!important');
    }
  });

  it('put a reason on every physical left or right', () => {
    for (const [file, css] of Object.entries(SHEETS)) {
      const lines = css.split('\n');
      lines.forEach((line, i) => {
        if (!/^\s*(left|right)\s*:/.test(line)) return;
        expect(lines[i - 1] ?? '', `${file}:${i + 1}`).toMatch(
          /stylelint-disable-next-line logical-css\/require-logical-properties -- \S/,
        );
      });
    }
  });
});

describe('the kit sources', () => {
  it('ask only for classes their modules define', () => {
    for (const [file, src] of Object.entries(SOURCES)) {
      for (const [, name, module] of src.matchAll(
        /import (\w+) from '\.\/([\w-]+\.module\.css)'/g,
      )) {
        const defined = classesOf(SHEETS[module ?? ''] ?? '');
        for (const [, used] of src.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, 'g'))) {
          expect(defined.has(used ?? ''), `${file}: ${name}.${used}`).toBe(true);
        }
      }
    }
  });

  it('find the classes they look up by name', () => {
    const has = (css: string, names: readonly string[]) => {
      const defined = classesOf(css);
      for (const name of names) expect(defined.has(name), name).toBe(true);
    };
    has(buttonCss, ['primary', 'ghost', 'destructive']);
    has(spinnerCss, ['control', 'inline', 'block', 'text']);
    has(artworkCss, ['poster', 'wide']);
    has(threadCss, ['small', 'player']);
    has(ornamentCss, [
      ...['arch', 'down', 'bowl', 'up'].flatMap((row) => [`${row}Inner`, `${row}Outer`]),
      ...[1, 2, 3, 4].map((way) => `way${way}`),
    ]);
    has(badgesCss, ['neutral', 'success', 'warning', 'danger']);
    has(feedbackCss, ['info', 'warning', 'danger']);
    has(rowsCss, ['logoSkeleton', 'stillSkeleton', 'tickSkeleton']);
  });

  it('write no style attribute, no eval and no HTML (03 §7.3)', () => {
    for (const [file, src] of Object.entries(SOURCES)) {
      expect(src, file).not.toMatch(/style="/);
      expect(src, file).not.toMatch(/setAttribute\(\s*'style'/);
      expect(src, file).not.toMatch(/\beval\(|new Function\(/);
      expect(src, file).not.toMatch(/innerHTML|dangerouslySetInnerHTML/);
    }
  });
});
