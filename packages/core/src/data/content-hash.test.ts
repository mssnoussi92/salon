import { describe, expect, it } from 'vitest';
import { contentHash } from './content-hash.ts';

describe('contentHash', () => {
  it('is 16 hex digits and the same for the same text', () => {
    const text = JSON.stringify([{ id: '1', name: 'Example Film' }]);
    expect(contentHash(text)).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHash(text)).toBe(contentHash(`${text}`));
  });

  it('changes with one character, the order, the length or the script', () => {
    const base = '[{"id":"1","name":"Example Film"},{"id":"2","name":"مثال"}]';
    const variants = [
      base.replace('Film', 'Filn'),
      '[{"id":"2","name":"مثال"},{"id":"1","name":"Example Film"}]',
      `${base} `,
      base.replace('مثال', 'مثاك'),
      '',
    ];
    const hashes = new Set([base, ...variants].map(contentHash));
    expect(hashes.size).toBe(variants.length + 1);
  });

  it('spreads 10,000 near-identical texts over 10,000 different hashes', () => {
    const hashes = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) hashes.add(contentHash(`Example Category ${i}`));
    expect(hashes.size).toBe(10_000);
  });
});
