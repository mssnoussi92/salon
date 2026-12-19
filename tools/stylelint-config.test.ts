// The root stylelint.config.js against small CSS samples: the Chromium 79 floor for CSS
// (docs/04 §1.6 "CSS 1" and "CSS 2", §3.2). Each sample is linted as a component stylesheet.
import { fileURLToPath } from 'node:url';
import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const COMPONENT = `${ROOT}packages/ui/src/components/row.module.css`;

async function lint(code: string, codeFilename = COMPONENT) {
  const { results } = await stylelint.lint({
    code,
    codeFilename,
    cwd: ROOT,
    configFile: `${ROOT}stylelint.config.js`,
  });
  const warnings = results.flatMap((result) => result.warnings);
  return {
    errors: warnings.filter((w) => w.severity === 'error').map((w) => w.rule),
    warnings: warnings.filter((w) => w.severity === 'warning').map((w) => w.rule),
  };
}

describe('stylelint.config.js', () => {
  it('accepts logical longhands, grid gap and tokens', async () => {
    const result = await lint(
      [
        '.row {',
        '  display: grid;',
        '  gap: var(--space-2);',
        '  padding-inline-start: var(--space-4);',
        '  margin-block-end: var(--space-2);',
        '  inline-size: 100%;',
        '  text-align: start;',
        '  color: var(--text-primary);',
        '}',
        '',
      ].join('\n'),
    );
    expect(result).toEqual({ errors: [], warnings: [] });
  });

  it('accepts both logical longhands of a side, without asking for the banned shorthand', async () => {
    const result = await lint(
      [
        '.row {',
        '  margin-block-start: 0;',
        '  margin-block-end: 0;',
        '  padding-inline-start: var(--space-4);',
        '  padding-inline-end: var(--space-4);',
        '}',
        '',
      ].join('\n'),
    );
    expect(result).toEqual({ errors: [], warnings: [] });
  });

  it('fails on flexbox gap, and only warns for other compatibility findings', async () => {
    const flex = await lint('.row {\n  display: flex;\n  gap: 8px;\n}\n');
    expect(flex.errors).toEqual(['plugin/no-unsupported-browser-features']);

    const nesting = await lint(
      '.row {\n  display: block;\n\n  & .cell {\n    opacity: 0.5;\n  }\n}\n',
    );
    expect(nesting.errors).toEqual([]);
    expect(nesting.warnings).toContain('plugin/no-unsupported-browser-features');
  });

  it.each([
    [
      'a physical property',
      '.row {\n  margin-left: 4px;\n}\n',
      'logical-css/require-logical-properties',
    ],
    [
      'a physical keyword',
      '.row {\n  text-align: left;\n}\n',
      'logical-css/require-logical-keywords',
    ],
    ['a logical shorthand', '.row {\n  padding-inline: 4px;\n}\n', 'property-disallowed-list'],
    ['inset-inline-start', '.row {\n  inset-inline-start: 0;\n}\n', 'property-disallowed-list'],
    ['aspect-ratio', '.row {\n  aspect-ratio: 16 / 9;\n}\n', 'property-disallowed-list'],
    [
      'float: inline-start',
      '.row {\n  float: inline-start;\n}\n',
      'declaration-property-value-disallowed-list',
    ],
    [
      ':focus-visible',
      '.row:focus-visible {\n  opacity: 1;\n}\n',
      'selector-pseudo-class-disallowed-list',
    ],
    [':is()', ':is(.row, .cell) {\n  opacity: 1;\n}\n', 'selector-pseudo-class-disallowed-list'],
    ['@layer', '@layer base {\n  .row {\n    opacity: 1;\n  }\n}\n', 'at-rule-disallowed-list'],
    [
      'a filter on TV styles',
      '[data-ui="tv"] .row {\n  filter: blur(2px);\n}\n',
      'rule-selector-property-disallowed-list',
    ],
    ['!important', '.row {\n  opacity: 1 !important;\n}\n', 'declaration-no-important'],
    ['a raw colour', '.row {\n  color: #fff;\n}\n', 'color-no-hex'],
    ['a kebab-case class', '.play-button {\n  opacity: 1;\n}\n', 'selector-class-pattern'],
  ])('rejects %s', async (_, code, rule) => {
    expect((await lint(code)).errors).toContain(rule);
  });

  it('allows raw colours in tokens.css only', async () => {
    const tokens = `${ROOT}packages/ui/src/styles/tokens.css`;
    expect((await lint(':root {\n  --text-primary: #fff;\n}\n', tokens)).errors).toEqual([]);
  });

  it('allows top and bottom, whose meaning does not change with the direction', async () => {
    const result = await lint('.row {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n}\n');
    expect(result.errors).toEqual([]);
  });
});
