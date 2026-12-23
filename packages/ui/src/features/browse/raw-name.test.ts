// What a raw name says beside its clean title (US-29b; PRD US-29 AC1 to AC3): the languages and the
// tags the title lost, read once per item; and the clean title of an item saved before titles were
// cleaned, never cleaned twice. Made-up names only.
import type { ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { cleanSaved, takenOff } from './raw-name.ts';
import { film, show } from './test-support.tsx';

const named = (name: string, title: string, year?: number): ItemSummary =>
  film('1', { name, title, ...(year === undefined ? {} : { year }) });

describe('takenOff', () => {
  it('the languages, for the chips, and the other tags as the provider wrote them', () => {
    const item = named('FR - Example Film [مترجم] 4K', 'Example Film');
    expect([...takenOff(item).langTags].sort()).toEqual(['fr', 'sub']);
    expect(takenOff(item).tags).toEqual(['4K']);
    // Once per item: the grid asks at each draw.
    expect(takenOff(item)).toBe(takenOff(item));
  });

  it('nothing when the title is the raw name, whatever the name looks like', () => {
    expect(takenOff(named('Example Film', 'Example Film'))).toEqual({ langTags: [], tags: [] });
    // Kept as it is by the cleaner's own caution, or saved before clean titles.
    expect(takenOff(named('FR - X', 'FR - X'))).toEqual({ langTags: [], tags: [] });
  });
});

describe('cleanSaved', () => {
  it('a film or a series saved with its raw title: the title and the year a list gives it today', () => {
    const old = named('FR - Example Film (2021) [MULTI]', 'FR - Example Film (2021) [MULTI]');
    expect(cleanSaved(old)).toEqual({ ...old, title: 'Example Film', year: 2021 });
    const series = show('3', { name: 'Example Show [مترجم]', title: 'Example Show [مترجم]' });
    expect(cleanSaved(series)).toEqual({ ...series, title: 'Example Show' });
  });

  it('a title saved with its raw name is clean: the same item, not cleaned again', () => {
    // "AR - Rahil": the cleaner keeps a word a title can start with; twice, it could lose it.
    const clean = named('FR - AR - Rahil', 'AR - Rahil');
    expect(cleanSaved(clean)).toBe(clean);
    const plain = named('Example Film', 'Example Film', 2021);
    expect(cleanSaved(plain)).toBe(plain);
  });

  it('channels and episodes keep what they were saved with', () => {
    const channel: ItemSummary = { ...named('FR - One 4K', 'FR - One 4K'), kind: 'live' };
    const episode: ItemSummary = {
      ...named('FR - Show S01E02', 'FR - Show S01E02'),
      kind: 'episode',
    };
    expect(cleanSaved(channel)).toBe(channel);
    expect(cleanSaved(episode)).toBe(episode);
  });
});
