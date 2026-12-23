// The font's stylesheet and the tool that cuts its files say the same (UI-13a; docs/05 §2.4): each
// @font-face's unicode-range is the list its file was cut with, so the browser never asks for a file
// that lacks the letter, nor misses one that has it. The tool itself is run by hand, never here.
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const fonts = new URL('packages/ui/src/styles/fonts/', root);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');

const css = read('packages/ui/src/styles/fonts.css');
const tool = read('tools/fonts/build-font.py');

/** "U+0020-007E,\n U+00A0" and "0020-007E,00A0": the ranges alone. */
const ranges = (text: string): string[] =>
  text
    .replace(/U\+/g, '')
    .split(',')
    .map((range) => range.trim());

describe.each(['salon-latin', 'salon-arabic'])('%s.woff2', (name) => {
  it('is asked for by the letters it was cut with', () => {
    const face = css.split('@font-face').find((rule) => rule.includes(`/${name}.woff2`)) ?? '';
    const entry = tool.slice(tool.indexOf(`"${name}.woff2": {`));
    // Python joins the strings that stand side by side.
    const cut = /"unicodes": ((?:"[^"]*"\s*)+),/.exec(entry)?.[1]?.replace(/"\s*"|"/g, '') ?? '';
    const asked = /unicode-range:([^;]*);/.exec(face)?.[1] ?? '';
    expect(ranges(cut).length).toBeGreaterThan(5);
    expect(ranges(asked)).toEqual(ranges(cut));
  });

  it('is a woff2 file, within the size docs/05 §2.4 gives it', () => {
    const file = new URL(`${name}.woff2`, fonts);
    expect(readFileSync(file).subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(statSync(file).size).toBeLessThanOrEqual(name === 'salon-latin' ? 28_000 : 20_000);
  });
});

it('no other font file, and the licence beside them', () => {
  expect(readFileSync(new URL('OFL.txt', fonts), 'utf8')).toContain(
    'SIL OPEN FONT LICENSE Version 1.1',
  );
  expect(css.match(/url\(/g)).toHaveLength(2);
});
