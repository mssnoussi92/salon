// Home's Up next row (US-34 AC2; 05 §4.5, §5.4, §5.8) in the real shell, header, focus engine, kit
// and virtualiser: the row between Continue watching and the favourite channels, one card per
// series with its poster, its title and "S02E05"; no episode twice on Home; the focus map; OK, a
// click and a tap play the episode at once; no ⋯ on its cards; French. happy-dom with UI-04's
// viewport stubs; placeholders only.
import { itemKeyOf } from '@salon/core/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { homeEn } from './messages.en.ts';
import {
  ACCOUNT,
  LIBRARY_KEY,
  episode,
  favourite,
  inProgress,
  played,
  seriesDetail,
  startHome,
  stopHome,
  sync,
  type HomeOptions,
} from './test-support.tsx';

afterEach(stopHome);

const WATCHED = 2990;
const FILM = inProgress('movie', '1', { positionSec: 600, durationSec: 3000, updatedAt: 20 });
/** Series 40: S01E03 watched last, so S02E01 is up next (AC3: across the season). */
const S40 = played(episode('40', 1, 3), WATCHED, 10);
/** Series 41: S01E02 in progress, a Continue watching card: no Up next card for it. */
const S41 = played(episode('41', 1, 2), 900, 15);
/** Series 42: S01E01 watched, so S01E02. */
const S42 = played(episode('42', 1, 1), WATCHED, 5);
const ALL: HomeOptions = {
  continueWatching: [FILM, S41],
  records: [S40, S42, played(episode('41', 1, 1), WATCHED, 1)],
  seriesDetails: [seriesDetail('40'), seriesDetail('41'), seriesDetail('42')],
  live: [favourite('live', '7')],
};

/** A card's words, its no-break spaces as spaces. */
const words = (card: Element): string => (card.textContent ?? '').replace(/\s/g, ' ');

describe('the Up next row (05 §4.5)', () => {
  it('sits between Continue watching and the favourite channels, one card per series', async () => {
    const s = await startHome(ALL);
    expect(s.titles()).toEqual(['Continue watching', 'Up next', 'Favourite channels', 'Browse']);
    expect(s.cards('upnext')).toEqual(['Series 40', 'Series 42']);
    expect(words(s.card('Series 40'))).toContain('S02E01');
    expect(words(s.card('Series 42'))).toContain('S01E02');
    // The series in progress is Continue watching's card, not Up next's too.
    expect(s.cards('continue')).toEqual(['Film 1', 'Series 41 · S01E02']);
    // The series' poster.
    const art = s.card('Series 40').querySelector('img');
    expect(art?.getAttribute('src') ?? art?.dataset['src'] ?? '').toContain('series-40');
  });

  it('is hidden when no series has a next episode to show (05 §4.15.2)', async () => {
    const s = await startHome({ ...ALL, records: [], continueWatching: [FILM] });
    expect(s.titles()).toEqual(['Continue watching', 'Favourite channels', 'Browse']);
  });

  it('alone, it is the first row, its first card focused (the rows wait for it)', async () => {
    const s = await startHome({ records: [S40], seriesDetails: [seriesDetail('40')] });
    expect(s.titles()).toEqual(['Up next', 'Browse']);
    expect(s.focused()).toBe('s/row.upnext');
    expect(document.activeElement).toBe(s.card('Series 40'));
  });

  it('in French: « À suivre »', async () => {
    const s = await startHome({ ...ALL, locale: 'fr-FR' });
    expect(s.titles()[1]).toBe('À suivre');
    expect(words(s.card('Series 40'))).toContain('S02E01');
  });
});

describe('the focus map and OK (US-34 AC2: one OK plays it)', () => {
  it('Down from Continue watching enters Up next; OK plays the episode from its start', async () => {
    const s = await startHome(ALL);
    expect(s.focused()).toBe('s/row.continue');
    s.press('down');
    expect(s.focused()).toBe('s/row.upnext');
    expect(document.activeElement).toBe(s.card('Series 40'));
    s.press('right');
    expect(document.activeElement).toBe(s.card('Series 42'));
    s.press('left');
    s.press('ok');
    expect(s.player.play).toHaveBeenCalledTimes(1);
    const ctx = s.player.play.mock.calls[0]?.[1];
    expect(ctx).toMatchObject({
      accountId: ACCOUNT.id,
      itemKey: itemKeyOf(LIBRARY_KEY, 'episode', '40-2x1'),
      seriesId: '40',
      item: { kind: 'episode', id: '40-2x1', title: 'Series 40 · S02E01' },
    });
    expect(ctx?.startAtSec).toBeUndefined();
    s.press('down');
    expect(s.focused()).toBe('s/row.channels');
    s.press('up');
    expect(document.activeElement).toBe(s.card('Series 40'));
  });

  it('desktop: a click plays it', async () => {
    const s = await startHome({ ...ALL, mode: 'desktop' });
    sync(() => s.card('Series 42').click());
    expect(s.player.play.mock.calls[0]?.[1].itemKey).toBe(
      itemKeyOf(LIBRARY_KEY, 'episode', '42-1x2'),
    );
  });

  it('touch: a tap plays it; its cards carry no ⋯ (only Continue watching’s do)', async () => {
    const s = await startHome({ ...ALL, mode: 'touch', viewport: { inline: 412, block: 300 } });
    expect(s.titles()[1]).toBe('Up next');
    const names = [...s.host.querySelectorAll('main button[aria-haspopup="menu"]')].map((button) =>
      button.getAttribute('aria-label'),
    );
    expect(names).toEqual([
      homeEn['home.card.actions']('Film 1'),
      homeEn['home.card.actions']('Series 41 · S01E02'),
    ]);
    sync(() => s.card('Series 40').click());
    expect(s.player.play.mock.calls[0]?.[1].itemKey).toBe(
      itemKeyOf(LIBRARY_KEY, 'episode', '40-2x1'),
    );
  });
});
