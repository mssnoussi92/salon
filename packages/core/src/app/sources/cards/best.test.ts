// Which copy a card opens (CORE-20; DESIGN.md §6).
import { describe, expect, it } from 'vitest';
import { copiesInOrder } from './best.ts';
import { A, B, C, cardOf, copy } from './cards.test-support.ts';
import type { AccountItem } from '../types.ts';
import type { CopyChoice } from './types.ts';

const usual: CopyChoice = { accounts: [A, B, C], languages: ['fr', 'ar', 'en'] };

const names = (copies: readonly AccountItem[], choice: Partial<CopyChoice> = {}): string[] => {
  const [first, ...others] = copies;
  if (first === undefined) return [];
  return copiesInOrder(cardOf(first, ...others), { ...usual, ...choice }).map(
    ({ item }) => item.name,
  );
};

const french = copy(2, 'FR: Larkhollow 2021');
const english = copy(1, 'EN: Larkhollow 2021');
const plain = copy(1, 'Larkhollow 2021');

describe('copiesInOrder', () => {
  it('opens the copy in the household’s first language, before the account in use’s', () => {
    expect(names([english, french])).toEqual(['FR: Larkhollow 2021', 'EN: Larkhollow 2021']);
    expect(names([english, french], { languages: ['en', 'fr'] })[0]).toBe('EN: Larkhollow 2021');
  });

  it('goes by the account in use after the first language, whatever the others are', () => {
    // French, Arabic, English: the English copy of another account doesn't go before the one here.
    const elsewhere = copy(2, 'EN: Larkhollow 2021');
    expect(names([elsewhere, plain])).toEqual(['Larkhollow 2021', 'EN: Larkhollow 2021']);
    expect(names([elsewhere, copy(1, 'DE: Larkhollow 2021')])[0]).toBe('DE: Larkhollow 2021');
    // Of one account's, the household's other languages come first.
    expect(names([plain, english])[0]).toBe('EN: Larkhollow 2021');
    expect(names([plain, copy(2, 'AR: Larkhollow 2021')], { languages: ['ar', 'fr'] })[0]).toBe(
      'AR: Larkhollow 2021',
    );
  });

  it('goes by the next languages when the account in use has no copy, before the accounts’ order', () => {
    const [second, third] = [copy(2, 'DE: Larkhollow 2021'), copy(3, 'EN: Larkhollow 2021')];
    expect(names([second, third])).toEqual(['EN: Larkhollow 2021', 'DE: Larkhollow 2021']);
    expect(names([second, third, copy(3, 'AR: Larkhollow 2021')])[0]).toBe('AR: Larkhollow 2021');
    // Not known, it may be the right one; a language that is none of theirs isn't.
    expect(names([second, copy(3, 'Larkhollow 2021')])[0]).toBe('Larkhollow 2021');
  });

  it('finds the language in brackets and at the end too', () => {
    for (const name of [
      'Larkhollow [FR] (2021)',
      'Larkhollow - FR (2021)',
      'Larkhollow VF (2021)',
    ]) {
      expect(names([plain, copy(2, name)])[0]).toBe(name);
    }
  });

  it('takes a copy that says nothing before a subtitled one, and both before another language', () => {
    const subtitled = copy(1, 'Larkhollow VOSTFR 2021', { tags: ['fr'] });
    const german = copy(1, 'DE: Larkhollow 2021');
    expect(names([german, subtitled, plain])).toEqual([
      'Larkhollow 2021',
      'Larkhollow VOSTFR 2021',
      'DE: Larkhollow 2021',
    ]);
  });

  it('counts a copy dubbed into Arabic as Arabic', () => {
    const dubbed = copy(2, 'Larkhollow [مدبلج] 2021');
    expect(names([english, dubbed], { languages: ['ar', 'en'] })[0]).toBe(dubbed.item.name);
  });

  it('opens the account in use’s among equals, then goes by the accounts’ order', () => {
    const [one, two, three] = [1, 2, 3].map((n) => copy(n, `FR: Larkhollow 2021 (${String(n)})`));
    const card = cardOf(three as AccountItem, two as AccountItem, one as AccountItem);
    expect(copiesInOrder(card, usual).map(({ accountId }) => accountId)).toEqual([A, B, C]);
  });

  it('opens 4K by itself only when there is nothing else', () => {
    const [heavy, usualOne] = [copy(1, 'Larkhollow 2021 4K HDR'), copy(1, 'Larkhollow 2021 HD')];
    expect(names([heavy, usualOne])[0]).toBe('Larkhollow 2021 HD');
    for (const name of ['Larkhollow Ultra HD (2021)', 'Larkhollow (2021) HDR10']) {
      expect(names([copy(1, name), usualOne])[0]).toBe('Larkhollow 2021 HD');
    }
    // The account comes first: the household pays for one line, and "from another account" is news.
    expect(names([heavy, copy(2, 'Larkhollow 2021 HD')])[0]).toBe('Larkhollow 2021 4K HDR');
  });

  it('goes on with the copy that was begun, whatever its language', () => {
    expect(names([french, english], { begun: english })[0]).toBe('EN: Larkhollow 2021');
  });

  it('opens another copy while an account is busy, the one begun included', () => {
    const out = (id: string): boolean => id === A;
    expect(names([english, french], { begun: english, out })[0]).toBe('FR: Larkhollow 2021');
  });

  it('puts last what this device can’t play', () => {
    const mkv = copy(1, 'FR: Larkhollow 2021', { container: 'mkv' });
    const mp4 = copy(2, 'EN: Larkhollow 2021', { container: 'mp4' });
    const cannotPlay = ({ container }: { readonly container?: string }) => container === 'mkv';
    expect(names([mkv, mp4], { cannotPlay })[0]).toBe('EN: Larkhollow 2021');
  });

  it('still opens one when every account is out, and gives each copy once', () => {
    expect(names([english, french, plain], { out: () => true })).toHaveLength(3);
  });

  it('keeps the provider’s order for the rest', () => {
    expect(names([copy(1, 'Larkhollow 2021 HD'), copy(1, 'Larkhollow 2021 FHD')])).toEqual([
      'Larkhollow 2021 HD',
      'Larkhollow 2021 FHD',
    ]);
  });
});
