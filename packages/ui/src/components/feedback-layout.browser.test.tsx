// The Banner on the phone in a real Chromium with the real stylesheets (US-09 review): the expired
// banner's long sentence dropped whole under the (x) icon at 375 and 393 px, because the words'
// flex-basis was the whole sentence; the icon sat alone on the first line and the banner grew.
// On the phone the words wrap beside the icon, the actions take their own line under them, and ✕
// sits at its end (05 §4.5, Phone · Home). happy-dom lays nothing out, so feedback.test.tsx checks
// the contents and this file the boxes.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import styles from './feedback.module.css';
import { Banner } from './feedback.tsx';
import { byClass, kit, unmountKits } from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

const frames = async (): Promise<void> => {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(root: ParentNode, name: string): HTMLElement {
  const found = byClass(root, styles, name);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

/** The banner on a phone `width` wide, inside the page's side margins, with two actions and ✕. */
async function phoneBanner(
  width: number,
  locale: 'en' | 'fr',
  text: string,
  labels: [string, string],
) {
  await page.viewport(width, 852);
  document.documentElement.setAttribute('data-ui', 'touch');
  const k = kit(locale);
  k.show(
    <div style={{ paddingInlineStart: '16px', paddingInlineEnd: '16px' }}>
      <Banner
        id="expiry"
        kind="danger"
        text={text}
        actions={[
          { id: 'replace', label: labels[0], onPress: () => undefined },
          { id: 'switch', label: labels[1], onPress: () => undefined },
        ]}
        onDismiss={() => undefined}
      />
    </div>,
  );
  await frames();
  const banner = part(k.host, 'banner');
  const buttons = [...banner.querySelectorAll('button')];
  const [replace, change, close] = buttons;
  if (replace === undefined || change === undefined || close === undefined) {
    throw new Error('the banner has no two actions and ✕');
  }
  return {
    banner,
    icon: part(banner, 'bannerIcon'),
    words: part(banner, 'bannerText'),
    replace,
    change,
    close,
  };
}

const EXPIRED_FR = 'Ce compte a expiré le mar. 1 déc., 01:00.';
const EXPIRED_EN = 'This account expired on Tue 1 Dec, 01:00.';

describe('Banner on the phone: the words beside the icon, the actions under them', () => {
  for (const [width, locale, text, labels] of [
    [393, 'fr', EXPIRED_FR, ['Remplacer', 'Changer']],
    [375, 'fr', EXPIRED_FR, ['Remplacer', 'Changer']],
    [375, 'en', EXPIRED_EN, ['Replace', 'Switch']],
    [344, 'fr', EXPIRED_FR, ['Remplacer', 'Changer']],
  ] as const) {
    it(`${String(width)} px, ${locale}: the sentence wraps beside the icon, not under it`, async () => {
      const b = await phoneBanner(width, locale, text, [...labels]);
      const icon = box(b.icon);
      const words = box(b.words);
      // Beside the icon, on its first line, keeping its indent.
      expect(words.left).toBeGreaterThanOrEqual(icon.right);
      expect(words.top).toBeLessThan(icon.bottom);
      // The actions on their own line under the words, the first one lined up with the icon.
      expect(box(b.replace).top).toBeGreaterThanOrEqual(words.bottom - 0.5);
      expect(box(b.replace).left).toBeCloseTo(icon.left, 0);
      // ✕ at the end of the banner's row.
      const end = box(b.banner).right - parseFloat(getComputedStyle(b.banner).paddingInlineEnd);
      expect(box(b.close).right).toBeCloseTo(end - 1, 0);
    });
  }

  it('375 px, en: the two actions and ✕ share one line', async () => {
    const b = await phoneBanner(375, 'en', EXPIRED_EN, ['Replace', 'Switch']);
    expect(box(b.change).top).toBeCloseTo(box(b.replace).top, 0);
    expect(box(b.close).top).toBeCloseTo(box(b.replace).top, 0);
    expect(box(b.close).left).toBeGreaterThanOrEqual(box(b.change).right);
  });

  it('below 360 px the buttons give up a little room; from 360 px they keep it', async () => {
    const narrow = await phoneBanner(344, 'fr', EXPIRED_FR, ['Remplacer', 'Changer']);
    const tight = getComputedStyle(narrow.replace);
    expect(tight.paddingInlineStart).toBe('12px');
    expect(tight.marginInlineEnd).toBe('0px');
    unmountKits();
    const wide = await phoneBanner(360, 'fr', EXPIRED_FR, ['Remplacer', 'Changer']);
    const roomy = getComputedStyle(wide.replace);
    expect(roomy.paddingInlineStart).toBe('16px');
    expect(roomy.marginInlineEnd).toBe('8px');
  });
});
