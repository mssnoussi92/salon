// The app's look for the layout tests in a real Chromium: its styles and its own font. Apart from
// layout.test-support.ts, which the happy-dom tests import too. Imported by tests only.
import { addGlobalStyles } from '../components/press.test-support.ts';
import { appFontCss, latinFontLoaded } from '../styles/test-support.ts';

/** The app's styles and its own font: a word is as wide here as on the device, whatever this machine has. */
export async function addAppLook(): Promise<void> {
  addGlobalStyles();
  const fonts = document.createElement('style');
  fonts.textContent = appFontCss();
  document.head.prepend(fonts);
  await latinFontLoaded();
}
