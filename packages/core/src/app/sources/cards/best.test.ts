// Which copy a card opens, and which one follows a copy that doesn't start (CORE-20; DESIGN.md §6, §7).
import { describe, expect, it } from 'vitest';
import { copiesInOrder, nextCopies, unstatedCopies } from './best.ts';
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

  it('tries the copy named 4K, UHD or 2160p first, then goes by the provider’s order (OD-26)', () => {
    const [hd, fhd] = [copy(1, 'Larkhollow 2021 HD'), copy(1, 'Larkhollow 2021 FHD')];
    for (const name of [
      'Larkhollow 2021 4K',
      'Larkhollow [4K] (2021)',
      'Larkhollow UHD 2021',
      'Larkhollow Ultra HD (2021)',
      'Larkhollow Ultra-HD 2021',
      'Larkhollow (2021) UltraHD',
      'Larkhollow 2021 2160p HEVC HDR',
    ]) {
      expect(names([hd, fhd, copy(1, name)])).toEqual([name, hd.item.name, fhd.item.name]);
    }
    const two = [copy(1, 'Larkhollow 2021 UHD'), copy(1, 'Larkhollow 2021 4K')];
    expect(names([hd, ...two])).toEqual([
      'Larkhollow 2021 UHD',
      'Larkhollow 2021 4K',
      'Larkhollow 2021 HD',
    ]);
  });

  it.each(['HEVC', 'H.265', 'H265', 'x265', 'HDR', 'HDR10', '8K'])(
    'counts %s neither for a copy nor against it',
    (word) => {
      const [said, hd] = [`Larkhollow 2021 ${word}`, 'Larkhollow 2021 HD'];
      expect(names([copy(1, said), copy(1, hd)])).toEqual([said, hd]);
      expect(names([copy(1, hd), copy(1, said)])).toEqual([hd, said]);
    },
  );

  it('looks at 4K last: after what plays, the copy begun, the first language and the account', () => {
    const [four, hd] = [copy(1, 'Larkhollow 2021 4K'), copy(1, 'Larkhollow 2021 HD')];
    const mkv = copy(1, 'Larkhollow 2021 4K', { container: 'mkv' });
    const cannotPlay = ({ container }: { readonly container?: string }) => container === 'mkv';
    expect(names([mkv, hd], { cannotPlay })[0]).toBe('Larkhollow 2021 HD');
    expect(names([four, copy(2, 'Larkhollow 2021 HD')], { out: (id) => id === A })[0]).toBe(
      'Larkhollow 2021 HD',
    );
    expect(names([four, hd], { begun: hd })[0]).toBe('Larkhollow 2021 HD');
    expect(names([copy(1, 'EN: Larkhollow 2021 4K'), copy(1, 'FR: Larkhollow 2021')])[0]).toBe(
      'FR: Larkhollow 2021',
    );
    expect(names([copy(2, 'Larkhollow 2021 4K'), hd])[0]).toBe('Larkhollow 2021 HD');
    // The next languages too: German isn't one of theirs, whatever its quality.
    expect(names([copy(1, 'DE: Larkhollow 2021 4K'), english])[0]).toBe('EN: Larkhollow 2021');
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

describe('nextCopies', () => {
  const four = copy(1, 'Larkhollow 2021 4K');
  const hd = copy(1, 'Larkhollow 2021 HD');
  const sd = copy(1, 'Larkhollow 2021 SD');
  const after = (
    failed: AccountItem,
    others: readonly AccountItem[],
    choice: Partial<CopyChoice> = {},
  ): string[] =>
    nextCopies(cardOf(failed, ...others), failed, { ...usual, ...choice }).map(
      ({ item }) => item.name,
    );

  it('are the same account’s, in the order of §6, the one that failed left out', () => {
    expect(after(four, [hd, copy(2, 'Larkhollow 2021 FHD'), sd])).toEqual([
      'Larkhollow 2021 HD',
      'Larkhollow 2021 SD',
    ]);
    expect(after(hd, [sd, four])).toEqual(['Larkhollow 2021 4K', 'Larkhollow 2021 SD']);
    expect(after(four, [hd, sd], { begun: sd })[0]).toBe('Larkhollow 2021 SD');
    expect(after(four, [copy(2, 'Larkhollow 2021 HD')])).toEqual([]);
  });

  it('are the account’s own, whichever account the copy that failed is from', () => {
    const [theirs, theirHd] = [copy(2, 'Larkhollow 2021 4K'), copy(2, 'Larkhollow 2021 FHD')];
    expect(after(theirs, [hd, theirHd])).toEqual(['Larkhollow 2021 FHD']);
  });

  it('never change the language, nor turn a dubbed film into a subtitled one', () => {
    const failed = copy(1, 'FR: Larkhollow 2021 4K');
    const others = [
      copy(1, 'EN: Larkhollow 2021'),
      copy(1, 'Larkhollow VOSTFR 2021', { tags: ['fr'] }),
      copy(1, 'Larkhollow 2021'),
      copy(1, 'Larkhollow [FR] (2021)'),
    ];
    expect(after(failed, others)).toEqual(['Larkhollow [FR] (2021)']);
  });

  it('leave out what this device is known not to play', () => {
    const mkv = copy(1, 'Larkhollow 2021 FHD', { container: 'mkv' });
    const cannotPlay = ({ container }: { readonly container?: string }) => container === 'mkv';
    expect(after(four, [mkv, hd], { cannotPlay })).toEqual(['Larkhollow 2021 HD']);
  });

  it('unstatedCopies: those where one of the two doesn’t say its language, for a person to choose', () => {
    const french = copy(1, 'FR: Larkhollow 2021 4K');
    const [none, english, avi] = [
      copy(1, 'Larkhollow 2021'),
      copy(1, 'EN: Larkhollow 2021'),
      copy(1, 'Larkhollow 2021 SD', { container: 'avi' }),
    ];
    const theirs = copy(2, 'Larkhollow 2021');
    const card = cardOf(french, none, english, avi, theirs);
    const cannotPlay = ({ container }: { readonly container?: string }) => container === 'avi';
    const choice = { ...usual, cannotPlay };
    expect(unstatedCopies(card, french, choice)).toEqual([none]);
    expect(unstatedCopies(card, none, choice)).toEqual(expect.arrayContaining([french, english]));
    expect(unstatedCopies(card, none, choice)).toHaveLength(2);
  });
});
