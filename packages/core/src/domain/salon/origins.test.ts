// Where a title was made (US-74; ADR-0024 §1.1).
import { expect, it } from 'vitest';
import { arabFirst } from './origins.ts';

it('the Arab countries first, a Gulf one after the others, and the rest as it came', () => {
  expect(arabFirst(['US', 'AE', 'FR', 'TN', 'EG'])).toEqual(['TN', 'EG', 'AE', 'US', 'FR']);
  expect(arabFirst(['FR', 'US', 'FR'])).toEqual(['FR', 'US']);
  expect(arabFirst([])).toEqual([]);
});
