// Zap-list arithmetic and the banner (US-20 AC1, AC3; US-23 AC1; DESIGN.md §8).
import { describe, expect, it } from 'vitest';
import { channelTitleOf } from '../../domain/index.ts';
import type { ZapEntry } from '../../ports/index.ts';
import {
  ACCOUNT,
  channel,
  channelList,
  keyOf,
  liveContext,
  vodContext,
  film,
} from './testing/fixtures.ts';
import { bannerOf, contextAt, wrapIndex, zapTarget } from './zap.ts';

describe('wrapIndex', () => {
  it('steps forward and back inside the list', () => {
    expect(wrapIndex(1, 1, 5)).toBe(2);
    expect(wrapIndex(1, -1, 5)).toBe(0);
  });

  it('wraps around at both ends (US-20 AC1)', () => {
    expect(wrapIndex(4, 1, 5)).toBe(0);
    expect(wrapIndex(0, -1, 5)).toBe(4);
  });

  it('stays on the only channel of a one-channel list', () => {
    expect(wrapIndex(0, 1, 1)).toBe(0);
    expect(wrapIndex(0, -1, 1)).toBe(0);
  });

  it('wraps a stale index that is outside the list', () => {
    expect(wrapIndex(7, 1, 5)).toBe(3);
    expect(wrapIndex(-1, -1, 5)).toBe(3);
  });

  it('returns null for an empty list', () => {
    expect(wrapIndex(0, 1, 0)).toBeNull();
  });
});

describe('contextAt and zapTarget', () => {
  const entries = channelList(3);
  const base = liveContext(entries, 1, 'live:7');

  it('builds the next context from the entry, with no lookup', () => {
    const next = zapTarget(base, 1);
    const item = channel(3);
    expect(next).toEqual({
      accountId: ACCOUNT,
      item,
      itemKey: keyOf(item),
      zapList: { listId: 'live:7', entries, index: 2 },
    });
  });

  it('keeps the screen’s entries array by reference, so the next zap walks the same list', () => {
    expect(zapTarget(base, -1)?.zapList?.entries).toBe(entries);
  });

  it('wraps from the last channel to the first', () => {
    expect(zapTarget(liveContext(entries, 2), 1)?.item.id).toBe(channel(1).id);
  });

  it('takes the category hint from the entry, not from the base (Favourites mix categories)', () => {
    const tagged = channelList(2, ['ar']);
    const from = { ...liveContext(tagged, 0), langHint: ['fr'] as const };
    expect(zapTarget(from, 1)?.langHint).toEqual(['ar']);
    expect(zapTarget(liveContext(entries, 0), 1)).not.toHaveProperty('langHint');
  });

  it('carries no resume point or series from the base', () => {
    const from = { ...base, startAtSec: 30, seriesId: '9' };
    const next = zapTarget(from, 1);
    expect(next).not.toHaveProperty('startAtSec');
    expect(next).not.toHaveProperty('seriesId');
  });

  it('returns null without a zap list, for an empty list, and for an index outside it', () => {
    expect(zapTarget(vodContext(film()), 1)).toBeNull();
    expect(zapTarget({ ...base, zapList: { listId: 'x', entries: [], index: 0 } }, 1)).toBeNull();
    expect(contextAt(base, 3)).toBeNull();
    expect(contextAt(vodContext(film()), 0)).toBeNull();
  });
});

describe('zapTarget past the headings that a provider sells as channels (CHORE-NAMES-20)', () => {
  /** A zap list of these raw names; the IDs are 101, 102, ... as `channel` gives them. */
  const listOf = (...names: readonly string[]): readonly ZapEntry[] =>
    names.map((name, i) => {
      const item = { ...channel(i + 1), name, title: channelTitleOf(name) };
      return { itemKey: keyOf(item), item };
    });
  const news = listOf(
    '##### NEWS #####',
    'Larkhollow News',
    '=== SPORT ===',
    '★☆★ HD ★☆★',
    'Quill',
  );
  const goes = (entries: readonly ZapEntry[], from: number, step: 1 | -1) =>
    zapTarget(liveContext(entries, from), step)?.zapList?.index;

  it('CH+ and CH− pass over them, several in a row too, and wrap past one at either end', () => {
    expect([goes(news, 1, 1), goes(news, 4, -1)]).toEqual([4, 1]);
    expect([goes(news, 4, 1), goes(news, 1, -1)]).toEqual([1, 4]);
  });

  it('leave a heading that plays (OK still tries it) for the channel next to it', () => {
    expect([goes(news, 0, 1), goes(news, 2, 1), goes(news, 2, -1)]).toEqual([1, 4, 1]);
  });

  it('stay on the only channel among headings, and walk a list of nothing else', () => {
    expect(goes(listOf('=== SPORT ===', 'Quill', '=== NEWS ==='), 1, 1)).toBe(1);
    const headings = listOf('=== SPORT ===', '=== NEWS ===', '=== KIDS ===');
    expect([goes(headings, 0, 1), goes(headings, 0, -1)]).toEqual([1, 2]);
  });

  it('know them by the raw name: a channel with marks around its name is a channel', () => {
    const entries = listOf('Quill', '🔴 Larkhollow Sport', '# SPORT #', '-- +1 --');
    expect([goes(entries, 0, 1), goes(entries, 1, 1), goes(entries, 2, 1)]).toEqual([1, 2, 0]);
  });

  it('gives the target of the list as it stands: the same entries, its own place', () => {
    const next = zapTarget(liveContext(news, 1, 'live:7'), 1);
    expect(next?.zapList).toEqual({ listId: 'live:7', entries: news, index: 4 });
    expect(next?.zapList?.entries).toBe(news);
  });

  it('a film whose name looks like one is not passed over', () => {
    const one = { ...film(), name: '=== Quillsnout ===' };
    const entries = [...listOf('Quill'), { itemKey: keyOf(one), item: one }];
    expect(goes(entries, 0, 1)).toBe(1);
  });
});

describe('bannerOf', () => {
  it('shows number, title and logo from the item (US-23 AC1)', () => {
    const item = { ...channel(4), image: 'http://images.example/4.png' };
    expect(bannerOf({ item, itemKey: keyOf(item) })).toEqual({
      itemKey: keyOf(item),
      num: 4,
      title: 'Channel 4',
      image: 'http://images.example/4.png',
    });
  });

  it('leaves out what the item does not have, rather than writing undefined', () => {
    const item = film();
    const banner = bannerOf({ item, itemKey: keyOf(item) });
    expect(banner).toEqual({ itemKey: keyOf(item), title: 'Film' });
    expect('num' in banner || 'image' in banner || 'nowNext' in banner).toBe(false);
  });
});
