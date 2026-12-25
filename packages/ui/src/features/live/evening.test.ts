// A channel's evening in its sheet (UI-17; 05 §2.17, §4.6; US-23 AC2). Pure. Made-up programmes.
import type { Programme } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { eveningOf, isTonight } from './evening.ts';

const MINUTE = 60_000;
const NOW = new Date(2026, 0, 5, 21, 14).getTime();
const programme = (title: string, from: number, to: number): Programme => ({
  channelId: 'guide',
  title,
  start: NOW + from * MINUTE,
  end: NOW + to * MINUTE,
});
const titles = (programmes: readonly Programme[] | undefined): string[] =>
  eveningOf(programmes, NOW).map((line) => line.programme.title);

describe('the lines', () => {
  it('from the one on now, by its hour, with how much of it has passed', () => {
    const lines = eveningOf(
      [
        programme('Later', 45, 90),
        programme('Before', -60, -15),
        programme('On now', -15, 45),
        programme('Just over', -30, 0),
      ],
      NOW,
    );
    expect(lines.map((line) => line.programme.title)).toEqual(['On now', 'Later']);
    expect(lines[0]?.past).toBe(0.25);
    expect(lines[1]?.past).toBeUndefined();
  });

  it('eight at most', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      programme(`Show ${String(i)}`, i * 30, i * 30 + 30),
    );
    expect(titles(many)).toHaveLength(8);
    expect(titles(many)[7]).toBe('Show 7');
  });

  it('nothing on now: the next ones, none tinted', () => {
    const lines = eveningOf([programme('Next', 10, 40)], NOW);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.past).toBeUndefined();
  });

  it('none without a guide, or once the last one known is over', () => {
    expect(titles(undefined)).toEqual([]);
    expect(titles([])).toEqual([]);
    expect(titles([programme('Over', -60, -1)])).toEqual([]);
    // A provider's programme without a length says nothing.
    expect(titles([programme('No length', 5, 5)])).toEqual([]);
  });
});

it('its heading is Tonight from 18:00', () => {
  expect(isTonight(new Date(2026, 0, 5, 17, 59).getTime())).toBe(false);
  expect(isTonight(new Date(2026, 0, 5, 18, 0).getTime())).toBe(true);
});
