// The evening's line (UI-14; 05 §2.17): what stands where, from the times alone. Invented programmes.
import type { Programme } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import {
  FOLD_LINE_MS,
  LONG_LINE_MS,
  greetingOf,
  isTonight,
  layoutEvening,
  onNow,
  type EveningPiece,
} from './evening.ts';

/** A time of one day, on the device's clock; past 24 it is the next day's. */
const at = (hour: number, minute = 0): number => new Date(2026, 11, 25, hour, minute).getTime();
const show = (title: string, start: number, end: number): Programme => ({
  channelId: 'channel-1',
  title,
  start,
  end,
});

/** One design px a minute, so a place reads as minutes after the line's start. */
const FOLD = { ms: FOLD_LINE_MS, size: 90 };
const LONG = { ms: LONG_LINE_MS, size: 105 };
const NOW = at(21, 14);

const row = (programmes: readonly Programme[] | undefined, now = NOW, span = FOLD) => {
  const found = layoutEvening([programmes], now, span).rows[0];
  const short = (piece: EveningPiece | null | undefined) =>
    piece === null || piece === undefined
      ? null
      : [piece.programme.title, piece.start, piece.size, piece.words, piece.runsOff];
  return { now: short(found?.now), next: short(found?.next) };
};

describe('the line (05 §2.17)', () => {
  it('starts at the last half hour, and the hour it is has its place', () => {
    const evening = layoutEvening([], NOW, FOLD);
    expect(evening.from).toBe(at(21));
    expect(evening.at).toBe(14);
    expect(evening.hours).toEqual([
      { time: at(21, 30), at: 30 },
      { time: at(22), at: 60 },
    ]);
    expect(layoutEvening([], at(21, 47), FOLD).from).toBe(at(21, 30));
  });

  it('spans 1 h 45 on the TV and the laptop: a third half hour', () => {
    expect(layoutEvening([], NOW, LONG).hours.map((hour) => hour.at)).toEqual([30, 60, 90]);
  });

  it('a half hour beside the hour it is gives it its place', () => {
    expect(layoutEvening([], at(21, 24), FOLD).hours.map((hour) => hour.at)).toEqual([60]);
    expect(layoutEvening([], at(21, 21), FOLD).hours.map((hour) => hour.at)).toEqual([30, 60]);
  });

  it('comes in the unit asked for: shares of a row, or design px', () => {
    const { at: share, hours } = layoutEvening([], at(21, 45), { ms: FOLD_LINE_MS, size: 100 });
    expect(share).toBeCloseTo(100 / 6);
    expect(hours[0]?.at).toBeCloseTo(100 / 3);
  });
});

describe('a channel’s programmes', () => {
  it('the one on now is a piece from its start to its end, the next one after it', () => {
    expect(row([show('News', at(21), at(21, 30)), show('Talk', at(21, 30), at(22, 20))])).toEqual({
      now: ['News', 0, 30, true, false],
      next: ['Talk', 30, 50, true, false],
    });
  });

  it('one that started before the line begins at its start, one that ends after it runs off', () => {
    expect(row([show('Film', at(20), at(23))])).toEqual({
      now: ['Film', 0, 90, true, true],
      next: null,
    });
    // It ends with the line: it runs off nothing.
    expect(row([show('Film', at(20), at(22, 30))]).now).toEqual(['Film', 0, 90, true, false]);
  });

  it('a hole stays a hole', () => {
    expect(row([show('News', at(21), at(21, 20)), show('Match', at(22), at(23, 45))])).toEqual({
      now: ['News', 0, 20, true, false],
      next: ['Match', 60, 30, true, true],
    });
    expect(row([show('Match', at(22), at(23))]).now).toBeNull();
  });

  it('of two that overlap the later start wins, from its own start', () => {
    const film = show('Film', at(20, 30), at(22));
    expect(row([film, show('Flash', at(21, 5), at(21, 40))]).now).toEqual([
      'Flash',
      5,
      35,
      true,
      false,
    ]);
    expect(row([film, show('Late', at(21, 45), at(22, 30))])).toEqual({
      now: ['Film', 0, 45, true, false],
      next: ['Late', 45, 45, true, false],
    });
  });

  it('a title has the width of twenty minutes, or none', () => {
    const [, , , words] = row([show('Short', at(21, 10), at(21, 29))]).now ?? [];
    expect(words).toBe(false);
    const late = row([show('Film', at(20), at(22, 15)), show('Late', at(22, 15), at(23, 30))]);
    expect(late.next).toEqual(['Late', 75, 15, false, true]);
  });

  it('whatever their order, and nothing that has ended', () => {
    const shows = [
      show('Third', at(22), at(23)),
      show('Second', at(21, 30), at(22)),
      show('Gone', at(20), at(21, 14)),
      show('Wrong', at(21, 20), at(21, 20)),
      show('First', at(21, 14), at(21, 30)),
    ];
    const { now, next } = row(shows);
    expect([now?.[0], next?.[0]]).toEqual(['First', 'Second']);
    expect(onNow(shows, at(21, 14))?.title).toBe('First');
  });

  it('nothing known, or nothing on the line: an empty row', () => {
    expect(row(undefined)).toEqual({ now: null, next: null });
    expect(row([])).toEqual({ now: null, next: null });
    expect(row([show('Tomorrow', at(33), at(34))])).toEqual({ now: null, next: null });
    expect(row([show('This morning', at(9), at(10))])).toEqual({ now: null, next: null });
  });

  it('goes over midnight, and over a change of the hour, as over any other minute', () => {
    const now = at(23, 50);
    expect(
      row([show('Late film', at(23), at(24, 20)), show('Night', at(24, 20), at(25, 30))], now),
    ).toEqual({ now: ['Late film', 0, 50, true, false], next: ['Night', 50, 40, true, true] });
    // The clocks change in this night where there is a summer time: an hour is an hour of the line.
    const change = new Date(2026, 9, 25, 1, 40).getTime();
    const hour = 3_600_000;
    const evening = layoutEvening([[show('Film', change, change + hour)]], change, FOLD);
    expect(evening.at).toBe(10);
    expect(evening.rows[0]?.now?.size).toBe(60);
    expect(evening.hours.map((each) => each.at)).toEqual([30, 60]);
  });
});

describe('the words of the hour (05 §3.6, §4.5)', () => {
  it('Tonight from 18:00 to midnight', () => {
    expect([17, 18, 23, 24].map((hour) => isTonight(at(hour)))).toEqual([false, true, true, false]);
  });

  it('greets by the device’s clock', () => {
    expect([4, 5, 11, 12, 17, 18, 24].map((hour) => greetingOf(at(hour)))).toEqual([
      'evening',
      'morning',
      'morning',
      'afternoon',
      'afternoon',
      'evening',
      'evening',
    ]);
  });
});
