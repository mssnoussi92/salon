import { describe, expect, it } from 'vitest';
import { isStagingOrigin } from './staging.ts';

describe('isStagingOrigin', () => {
  it.each([
    ['8080', true],
    ['', false],
    ['80', false],
    ['8081', false],
  ])('port %j → %s', (port, staging) => {
    expect(isStagingOrigin({ port })).toBe(staging);
  });
});
