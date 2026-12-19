import { render, type ComponentChild } from 'preact';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bindDocumentLanguage } from './document-language.ts';
import { createI18n } from './create-i18n.ts';
import { en } from './en.ts';
import { fr } from './fr.ts';
import { ProviderText } from './provider-text.tsx';
import type { I18n } from './types.ts';

// Placeholder names that mix writing directions (US-61 AC4; no real provider's list, ADR-0001).
const MIXED = [
  'French Movies | أفلام فرنسية',
  'Tunisia تونس',
  '[مترجم] Series Title 2',
  'فيلم 2019',
];

let host: HTMLElement;
afterEach(() => {
  render(null, host);
  host.remove();
});

function mount(node: ComponentChild): HTMLElement {
  host = document.createElement('div');
  document.body.append(host);
  render(node, host);
  return host;
}

describe('ProviderText (US-61 AC4, I18N-05)', () => {
  it('renders each name in a <bdi dir="auto">, untouched', () => {
    const root = mount(
      <ul>
        {MIXED.map((name) => (
          <li key={name}>
            <ProviderText text={name} />
          </li>
        ))}
      </ul>,
    );
    const names = Array.from(root.querySelectorAll('bdi'));
    expect(names.map((n) => n.textContent)).toEqual(MIXED);
    expect(names.every((n) => n.getAttribute('dir') === 'auto')).toBe(true);
  });

  it('can be a heading or a block of its own, with a class and an id', () => {
    const root = mount(<ProviderText as="h1" text={MIXED[0] ?? ''} class="title" id="t1" />);
    const heading = root.querySelector('h1');
    expect(heading?.getAttribute('dir')).toBe('auto');
    expect(heading?.className).toBe('title');
    expect(heading?.id).toBe('t1');
  });
});

describe('bindDocumentLanguage', () => {
  let i18n: I18n;
  beforeAll(async () => {
    const handle = await createI18n({
      deviceLanguage: 'en',
      load: (locale) => Promise.resolve(locale === 'fr' ? fr : en),
    });
    // The library holds the choice (UI-09); here a store that keeps nothing.
    await handle.connect('auto', () => Promise.resolve());
    i18n = handle;
  });

  it('puts the language and direction on <html> and follows each change', async () => {
    const root = document.createElement('html');
    const stop = bindDocumentLanguage(i18n, root);
    expect(root.getAttribute('lang')).toBe('en');
    expect(root.getAttribute('dir')).toBe('ltr');
    await i18n.choose('fr');
    expect(root.getAttribute('lang')).toBe('fr');
    stop();
    await i18n.choose('en');
    expect(root.getAttribute('lang')).toBe('fr');
  });
});
