// The notice and the logo that TMDB's terms ask for (CMP-06; US-73 AC6): build.ts looks for both in
// the web build.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { hasTmdbNotice, IS_NOTICE_BUILT } from './tmdb-notice.ts';

/** Written out again: a word changed in one place only must fail here. */
const WORDS =
  'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

/** The app's own file: the gate must know the one that is built. */
const LOGO = readFileSync(
  new URL('../../../packages/ui/src/features/settings/tmdb-logo.svg', import.meta.url),
);

let web: string;
beforeEach(() => {
  web = mkdtempSync(join(tmpdir(), 'salon-tmdb-notice-'));
  mkdirSync(join(web, 'r/1/assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), `<!-- ${WORDS} -->`);
  writeFileSync(join(web, 'r/1/assets/main.js'), 'const about = "Salon";');
});
afterEach(() => {
  rmSync(web, { recursive: true, force: true });
});

it('is there when a script of the web build has it, word for word, beside the logo', () => {
  writeFileSync(join(web, 'r/1/assets/tmdb-logo-Ab12.svg'), LOGO);
  expect(hasTmdbNotice(web)).toBe(false);
  const script = join(web, 'r/1/assets/settings.js');
  writeFileSync(script, `const n="${WORDS.replace('certified', 'approved')}";`);
  expect(hasTmdbNotice(web)).toBe(false);
  writeFileSync(script, `const n="${WORDS}";`);
  expect(hasTmdbNotice(web)).toBe(true);
});

it('is not enough without the logo: a script, another name or a changed file is not it', () => {
  writeFileSync(join(web, 'r/1/assets/tmdb-card.js'), `const n="${WORDS}";`);
  writeFileSync(join(web, 'r/1/assets/icon-tmdb.svg'), LOGO);
  expect(hasTmdbNotice(web)).toBe(false);
  const logo = join(web, 'r/1/assets/tmdb-logo-Ab12.svg');
  writeFileSync(logo, `${LOGO.toString('utf8')}\n`);
  expect(hasTmdbNotice(web)).toBe(false);
  writeFileSync(logo, LOGO);
  expect(hasTmdbNotice(web)).toBe(true);
});

it('is not there from source: no companion of this laptop asks TMDB', () => {
  expect(IS_NOTICE_BUILT).toBe(false);
});
