// The favourite channels' zap list (US-20, US-39), from their saved records: Live TV's Favourites,
// Home's row and the player's guide share it. Placeholders only.
import { describe, expect, it } from 'vitest';
import { favourite, LIBRARY_KEY } from '../home/test-support.tsx';
import { zapEntriesOf } from './lists.ts';

describe('zapEntriesOf', () => {
  it('each channel with its own hint; a damaged record is left out', () => {
    const fr = favourite('live', '7', { langTags: ['fr'] });
    const plain = favourite('live', '8');
    const broken = { ...favourite('live', '9'), itemKey: `${LIBRARY_KEY}|live` as never };
    const entries = zapEntriesOf([fr, broken, plain]);
    expect(entries.map((entry) => entry.itemKey)).toEqual([fr.itemKey, plain.itemKey]);
    expect(entries[0]?.langHint).toEqual(['fr']);
    expect(entries[1]).not.toHaveProperty('langHint');
    expect(entries[1]?.item.id).toBe('8');
  });
});
