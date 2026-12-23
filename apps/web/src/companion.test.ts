import { parseIndexId, type IndexId } from '@salon/core/domain';
import { expect, it } from 'vitest';
import { indexPlaceOf } from './companion.ts';

it('says where an account’s index is, once its record has one (CMP-05)', () => {
  const indexId = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
  expect(indexPlaceOf({ indexRef: { indexId, builtAt: 1 } })).toEqual({
    baseUrl: '/api/v1',
    indexId,
  });
  expect(indexPlaceOf({})).toBeUndefined();
  expect(indexPlaceOf(undefined)).toBeUndefined();
});
