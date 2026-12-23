// What a card's chips say (CORE-20; DESIGN.md §5).
import { expect, it } from 'vitest';
import { cardOf, copy } from './cards.test-support.ts';
import { cardLanguages } from './languages.ts';

it('says every language there is behind the card, once, in the chips’ order', () => {
  const card = cardOf(
    copy(1, 'EN: Larkhollow 2021'),
    copy(2, 'Larkhollow 2021', { tags: ['fr'] }),
    copy(2, 'FR: Larkhollow 2021 4K'),
    copy(3, 'Larkhollow VOSTFR 2021'),
  );
  expect(cardLanguages(card)).toEqual(['fr', 'en', 'sub']);
});

it('says nothing when no copy does', () => {
  expect(cardLanguages(cardOf(copy(1, 'Larkhollow 2021')))).toEqual([]);
});
