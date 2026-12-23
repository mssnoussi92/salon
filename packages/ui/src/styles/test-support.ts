// Test support for the layouts measured in a real Chromium (UI-13a): the app's own font files. Without
// them a test measures in the machine's system font, and each machine has another. Imported by tests
// only.
import fontsCss from './fonts.css?raw';

/** fonts.css with the files' addresses on the test server, to go into the test's global stylesheet. */
export const appFontCss = (): string =>
  fontsCss
    .replace(
      './fonts/salon-latin.woff2',
      new URL('./fonts/salon-latin.woff2', import.meta.url).href,
    )
    .replace(
      './fonts/salon-arabic.woff2',
      new URL('./fonts/salon-arabic.woff2', import.meta.url).href,
    );

/** The face a script's file gives; undefined before the stylesheet is there. */
export const appFontFace = (script: 'latin' | 'arabic'): FontFace | undefined =>
  [...document.fonts].find(
    (each) =>
      each.family === 'Salon' && each.unicodeRange.includes('U+20-7E') === (script === 'latin'),
  );

/** Waits for the Latin file, once `appFontCss()` is in the page: the first measure is in the font. */
export async function latinFontLoaded(): Promise<void> {
  const latin = appFontFace('latin');
  if (latin === undefined) throw new Error('appFontCss() is not in the page');
  await latin.load();
}
