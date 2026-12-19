import { afterEach, describe, expect, it } from 'vitest';
import { domFocusKeeper } from './focus-keeper.ts';

afterEach(() => {
  document.body.replaceChildren();
});

type Child = [tag: string, text: string, attributes?: Record<string, string>];

/** A focusable container in the document with the given children. */
function build(...children: Child[]): HTMLElement {
  const container = document.createElement('div');
  container.tabIndex = -1;
  for (const [tag, text, attributes = {}] of children) {
    const child = document.createElement(tag);
    child.textContent = text;
    for (const [name, value] of Object.entries(attributes)) child.setAttribute(name, value);
    container.append(child);
  }
  document.body.append(container);
  return container;
}

describe('domFocusKeeper', () => {
  const keeper = domFocusKeeper(document);

  it('saves the focused element, nothing when the body has it', () => {
    const container = build(['button', 'A']);
    expect(keeper.save()).toBeUndefined();
    const button = container.querySelector('button');
    button?.focus();
    expect(keeper.save()).toBe(button);
  });

  it('gives the focus back to an element still in the document, and refuses otherwise', () => {
    const container = build(['button', 'A'], ['button', 'B']);
    const [a, b] = Array.from(container.querySelectorAll('button'));
    a?.focus();
    const saved = keeper.save();
    b?.focus();
    expect(keeper.restore(saved)).toBe(true);
    expect(document.activeElement).toBe(a);
    a?.remove();
    expect(keeper.restore(saved)).toBe(false);
    expect(keeper.restore(undefined)).toBe(false);
    expect(keeper.restore('not an element')).toBe(false);
  });

  it('memoryOnly leaves the focus where it is (UI-07: a tab selected on focus keeps it)', () => {
    const container = build(['button', 'A'], ['button', 'B']);
    const [a, b] = Array.from(container.querySelectorAll('button'));
    a?.focus();
    const saved = keeper.save();
    b?.focus();
    expect(keeper.restore(saved, { memoryOnly: true })).toBe(false);
    expect(document.activeElement).toBe(b);
  });

  it('enters a container: [data-autofocus] first, else the first focusable, else itself', () => {
    const marked = build(
      ['button', 'Off', { disabled: '' }],
      ['button', 'First'],
      ['button', 'Safe', { 'data-autofocus': '' }],
    );
    keeper.enter(marked);
    expect(document.activeElement?.textContent).toBe('Safe');

    const plain = build(
      ['p', 'Text'],
      ['button', 'Off', { disabled: '' }],
      ['a', 'Link', { href: '#/x' }],
    );
    keeper.enter(plain);
    expect(document.activeElement?.textContent).toBe('Link');

    const empty = build(['p', 'Nothing to focus']);
    keeper.enter(empty);
    expect(document.activeElement).toBe(empty);
  });

  it('skips an icon: its <use href> is not a link (found with UI-02a)', () => {
    const container = build(['p', 'Text'], ['button', 'Retry']);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', 'sprite.svg#alert');
    svg.append(use);
    container.prepend(svg);
    keeper.enter(container);
    expect(document.activeElement?.textContent).toBe('Retry');
  });
});
