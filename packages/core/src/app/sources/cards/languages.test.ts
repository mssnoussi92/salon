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

it('reads the marks that the clean title lost, as one account’s grid does (US-29 AC2)', () => {
  for (const name of [
    'Larkhollow [FR] (2021)',
    'Larkhollow (French) (2021)',
    'Larkhollow - FR (2021)',
    'Larkhollow (2021) | FR',
    'Larkhollow VF (2021)',
  ]) {
    expect(cardLanguages(cardOf(copy(1, name)))).toEqual(['fr']);
  }
  expect(cardLanguages(cardOf(copy(1, 'Larkhollow [FR] (2021)', { tags: ['ar'] })))).toEqual([
    'fr',
    'ar',
  ]);
});

it('says nothing when no copy does', () => {
  expect(cardLanguages(cardOf(copy(1, 'Larkhollow 2021')))).toEqual([]);
});
