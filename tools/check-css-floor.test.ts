import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCssFloor, findTooNew, main, stripCss } from './check-css-floor.ts';

/** What Lightning CSS wrote for rows.module.css before BUG-CSS-IS-1 (class names made up). */
const BUG =
  '.a_row{color:#fff}:is(:root[data-ui=tv] .a_episode.is-focused .a_secondary,' +
  ':root[data-ui=tv] .a_channel.is-focused .a_secondary){color:inherit}.a_end{display:flex}';
/** The same rule after the fix: a plain list, which Chromium 79 reads. */
const FIXED =
  '.a_row{color:#fff}:root[data-ui=tv] .a_episode.is-focused .a_secondary,' +
  ':root[data-ui=tv] .a_channel.is-focused .a_secondary{color:inherit}.a_end{display:flex}';

describe('findTooNew', () => {
  it('finds the :is(…) list Lightning CSS wrote, with its selector (the bug)', () => {
    expect(findTooNew(BUG)).toEqual([
      ':is() needs Chromium 88, in ":is(:root[data-ui=tv] .a_episode.is-focused .a_secondary,:root[data-ui=tv] .a_channel.is-focused .a_…"',
    ]);
  });

  it('accepts the plain list, and the selectors Chromium 79 reads', () => {
    expect(findTooNew(FIXED)).toEqual([]);
    expect(
      findTooNew(
        '.a:not(.b){color:red}.c:-webkit-any(.d,.e){color:red}.f::before{content:""}' +
          ':lang(ar) .g{direction:rtl}.h:focus-within{color:red}.i:nth-child(2n+1){color:red}',
      ),
    ).toEqual([]);
  });

  it.each([
    ['.a:where(.b){color:red}', ':where() needs Chromium 88, in ".a:where(.b)"'],
    ['.a:has(> .b){color:red}', ':has() needs Chromium 105, in ".a:has(> .b)"'],
    ['.a:dir(rtl){margin-left:0}', ':dir() needs Chromium 120, in ".a:dir(rtl)"'],
    ['.a:IS(.b){color:red}', ':is() needs Chromium 88, in ".a:IS(.b)"'],
  ])('reports %s', (css, finding) => {
    expect(findTooNew(css)).toEqual([finding]);
  });

  it('finds one inside a media query and names only its own selector', () => {
    expect(
      findTooNew('.x{color:red}@media (min-width:600px){.a,:is(.b,.c) .d{color:red}}'),
    ).toEqual([':is() needs Chromium 88, in ".a,:is(.b,.c) .d"']);
  });

  it('finds the media queries Lightning CSS writes for a strict `<`, and a range (UI-20)', () => {
    expect(
      findTooNew(
        '@media not (min-width:380px),(min-width:744px) and (not (min-width:820px)){.a{color:red}}' +
          '@media (width<=379px){.a{color:red}}',
      ),
    ).toEqual([
      '"@media not (min-width:380px),(min-width:744px) and (not (min-width:820px))" needs Chromium 104',
      '"@media (width<=379px)" needs Chromium 104',
    ]);
    expect(
      findTooNew(
        '@media not all and (min-width:600px) and (min-height:500px){.a{color:red}}' +
          '@media (max-width:379px){.a>.b:not(.c){color:red}}@supports not (gap:1px){.a{color:red}}',
      ),
    ).toEqual([]);
  });

  it('reports each one, in order', () => {
    expect(findTooNew('.a:is(.b){color:red}.c:where(.d){color:red}')).toEqual([
      ':is() needs Chromium 88, in ".a:is(.b)"',
      ':where() needs Chromium 88, in ".c:where(.d)"',
    ]);
  });

  it('ignores comments and quoted strings', () => {
    expect(
      findTooNew(
        '/*! a licence that mentions :is(.x) */.a::after{content:":where("}' +
          ".b[title=':has(']{color:red}/* :dir(rtl) */",
      ),
    ).toEqual([]);
  });
});

describe('stripCss', () => {
  it('blanks comments and strings to spaces of the same length, keeping new lines', () => {
    const css = '.a{content:"x"}/* c\n */.b{}';
    const stripped = stripCss(css);
    expect(stripped).toHaveLength(css.length);
    expect(stripped).toBe('.a{content:   }    \n   .b{}');
  });
});

describe('checkCssFloor', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'salon-css-floor-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function write(files: Record<string, string>): void {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
  }

  it('reads every .css file under the folder, sorted, and nothing else', () => {
    write({
      'assets/index-a.css': FIXED,
      'assets/screen-b.css': '.b{color:red}',
      'assets/index-a.css.gz': ':is(.not-read){color:red}',
      'assets/index-c.js': 'const s=":is(.x)";',
      'index.html': '<style>:is(.x){}</style>',
    });
    expect(checkCssFloor(dir)).toEqual({
      files: ['assets/index-a.css', 'assets/screen-b.css'],
      problems: [],
    });
  });

  it('names the file of each finding', () => {
    write({ 'assets/index-a.css': BUG, 'assets/screen-b.css': '.b:where(.c){color:red}' });
    expect(checkCssFloor(dir).problems).toEqual([
      expect.stringMatching(/^assets\/index-a\.css: :is\(\) needs Chromium 88, in ":is\(/),
      'assets/screen-b.css: :where() needs Chromium 88, in ".b:where(.c)"',
    ]);
  });

  it('fails a build without CSS, and a missing folder', () => {
    write({ 'index.html': '' });
    expect(checkCssFloor(dir).problems).toEqual(['no .css file in the build']);
    expect(checkCssFloor(join(dir, 'missing')).problems).toEqual([
      `${join(dir, 'missing')} is missing: build first`,
    ]);
  });

  it('main: 0 and one line when clean, 1 and the findings otherwise, 2 on a bad call', () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    write({ 'assets/index-a.css': FIXED });
    expect(main([dir])).toBe(0);
    expect(out).toHaveBeenCalledWith(
      'css floor: 1 file(s), no selector or media query newer than Chromium 79 (:is, :where, :has, :dir, @media not (…))\n',
    );

    write({ 'assets/index-a.css': BUG });
    expect(main([dir])).toBe(1);
    expect(err).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /^css floor: 1 selector\(s\) or media queries that Chromium 79 drops with their rules\n {2}assets\/index-a\.css: :is\(\)/,
      ),
    );

    expect(main([dir, 'extra'])).toBe(2);
    expect(err).toHaveBeenLastCalledWith('usage: node tools/check-css-floor.ts [dir]\n');
  });
});
