// tools/check-css-floor: the built CSS keeps to the engine floor, Chromium 79 (BUG-CSS-IS-1;
// AGENTS.md non-negotiable 8; ADR-0013; docs/03 §1.3, docs/04 §1.6). Chromium 79 drops a whole rule
// when it can't read one selector of its list, so a pseudo-class newer than the floor silently
// undoes the rule on the TVs while every newer browser shows it right. Stylelint refuses `:is()`
// and `:where()` in the sources (04 §1.6 CSS 1), but Lightning CSS can write them itself: with
// targets newer than the floor it turned selector lists holding `:global()` into `:is(…)`, and
// the focused TV rows kept grey words on the white focus fill. This gate reads what ships, every
// .css file under dist/web, comments and quoted strings left out:
//   :is()    Chromium 88       :where()  Chromium 88
//   :has()   Chromium 105      :dir()    Chromium 120 (Lightning CSS's way of lowering logical
//                                                       properties, 04 §1.6 CSS 3)
//   @media not (…), @media (width < …)   Chromium 104: an older one takes the whole query for false.
//            Lightning CSS writes the first for a strict `<` in the sources (`(width < 380px)` becomes
//            `not (min-width:380px)`), so they say `(width <= 379px)`. `not all and (…)` is read.
// es-check does the same for the JS (04 §1.6 layer 4).
//
//   node tools/check-css-floor.ts [dir]      dir defaults to dist/web
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_DIR } from './precompress.ts';

/** Selector functions that Chromium 79 can't read, with the Chromium version that added each. */
export const TOO_NEW: Readonly<Record<string, number>> = {
  is: 88,
  where: 88,
  has: 105,
  dir: 120,
};

export interface CssFloorReport {
  /** The .css files read, relative to the folder. */
  readonly files: readonly string[];
  readonly problems: readonly string[];
}

const PSEUDO = new RegExp(`:(${Object.keys(TOO_NEW).join('|')})\\(`, 'gi');
const MEDIA = /@media([^{;]*)/gi;
/** A `not` before a parenthesis (`not all and (…)` is old), or a comparison sign. */
const NEW_QUERY = /\bnot\s*\(|[<>]/i;
const COMMENT = /\/\*[\s\S]*?\*\//g;
const STRING = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/g;
/** How much of the rule's selector a finding shows. */
const EXCERPT = 100;

/**
 * The CSS with comments and quoted strings blanked to spaces of the same length, so a `content`
 * value or a licence comment can't match and positions stay where they were.
 */
export function stripCss(css: string): string {
  const blank = (text: string) => text.replace(/[^\n]/g, ' ');
  return css.replace(COMMENT, blank).replace(STRING, blank);
}

/** The selector a match sits in: from the end of the previous rule or block to the next `{`. */
function selectorAround(css: string, at: number): string {
  const start = Math.max(
    css.lastIndexOf('}', at),
    css.lastIndexOf('{', at),
    css.lastIndexOf(';', at),
  );
  const brace = css.indexOf('{', at);
  const selector = css
    .slice(start + 1, brace === -1 ? undefined : brace)
    .replace(/\s+/g, ' ')
    .trim();
  return selector.length > EXCERPT ? `${selector.slice(0, EXCERPT)}…` : selector;
}

/** The findings in one stylesheet's text: a pseudo-class with its selector, then the media queries. */
export function findTooNew(css: string): string[] {
  const text = stripCss(css);
  const selectors = [...text.matchAll(PSEUDO)].map((match) => {
    const name = (match[1] ?? '').toLowerCase();
    return `:${name}() needs Chromium ${TOO_NEW[name] ?? '?'}, in "${selectorAround(text, match.index)}"`;
  });
  const queries = [...text.matchAll(MEDIA)].flatMap(([, query = '']) =>
    NEW_QUERY.test(query) ? [`"@media ${query.trim()}" needs Chromium 104`] : [],
  );
  return [...selectors, ...queries];
}

export function checkCssFloor(dir: string): CssFloorReport {
  if (!existsSync(dir)) return { files: [], problems: [`${dir} is missing: build first`] };
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.css'))
    .sort();
  if (files.length === 0) return { files, problems: ['no .css file in the build'] };
  const problems = files.flatMap((file) =>
    findTooNew(readFileSync(join(dir, file), 'utf8')).map((finding) => `${file}: ${finding}`),
  );
  return { files, problems };
}

export function main(args: readonly string[]): number {
  if (args.length > 1) {
    process.stderr.write('usage: node tools/check-css-floor.ts [dir]\n');
    return 2;
  }
  const { files, problems } = checkCssFloor(args[0] ?? DEFAULT_DIR);
  if (problems.length === 0) {
    process.stdout.write(
      `css floor: ${files.length} file(s), no selector or media query newer than Chromium 79 (:is, :where, :has, :dir, @media not (…))\n`,
    );
    return 0;
  }
  process.stderr.write(
    `css floor: ${problems.length} selector(s) or media queries that Chromium 79 drops with their rules\n  ${problems.join('\n  ')}\n`,
  );
  return 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
