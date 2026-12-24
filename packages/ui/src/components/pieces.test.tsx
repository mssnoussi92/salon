// The new look's own pieces (UI-13a a6; 05 §2.11, §2.15, §2.16): Plate, Ornament, Thread, EndsAt.
import { writable, type Clock } from '@salon/core/ports';
import { render, type ComponentChildren } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en.ts';
import { fr } from '../i18n/fr.ts';
import type { Locale } from '../i18n/locale.ts';
import { createTranslator } from '../i18n/translator.ts';
import { AppContextProvider } from '../shell/context.ts';
import type { AppContext } from '../shell/types.ts';
import { EndsAt, minuteOf, type EndsAtProps } from './ends-at.tsx';
import { initialsOf } from './initials.ts';
import ornamentStyles from './ornament.module.css';
import { Ornament, ornamentOf, type OrnamentProps } from './ornament.tsx';
import plateStyles from './plate.module.css';
import { InitialsTile } from './plate.tsx';
import { byClass, cls, sync } from './test-support.tsx';
import threadStyles from './thread.module.css';
import { Thread, type ThreadProps } from './thread.tsx';

const host = document.createElement('div');
document.body.append(host);
const show = (node: ComponentChildren): void => sync(() => render(node, host));
afterEach(() => sync(() => render(null, host)));

describe('Plate: the initials (05 §2.11)', () => {
  it.each([
    ['Example Series', 'ES'],
    ['Zorvane', 'ZO'],
    ['été exemple', 'ÉE'],
    ['24 Example', '2E'],
    ['  -- Kelvo --  ', 'KE'],
    ['قناة مثال', 'قم'],
    ['', ''],
    ['!!!', ''],
  ])('%j gives %j', (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it('two letters, hidden from screen readers', () => {
    show(<InitialsTile name="Example Series" />);
    const tile = byClass(host, plateStyles, 'initials');
    expect(tile?.getAttribute('aria-hidden')).toBe('true');
    expect(tile?.querySelector('bdi')?.getAttribute('dir')).toBe('auto');
    expect(tile?.textContent).toBe('ES');
  });
});

describe('Ornament: its drawing (05 §2.2, §2.11)', () => {
  const TITLES = Array.from({ length: 2000 }, (_, i) => `Example Film ${i}`);
  const id = (title: string, next?: boolean) => {
    const { way, arrangement } = ornamentOf(title, next);
    return `${way}/${arrangement}`;
  };

  it('a title keeps its drawing everywhere: FNV-1a, two bits for the way, four for the arrangement', () => {
    expect(TITLES.map((title) => id(title))).toEqual(TITLES.map((title) => id(title)));
    // FNV-1a of "a" is 0xe40c292c: way 0, arrangement 11; of "" it is 0x811c9dc5.
    expect(ornamentOf('a')).toEqual({ way: 1, arrangement: 11 });
    expect(ornamentOf('')).toEqual({ way: 2, arrangement: 1 });
  });

  it('uses all 64 drawings, none much more than another', () => {
    const count = new Map<string, number>();
    for (const title of TITLES) count.set(id(title), (count.get(id(title)) ?? 0) + 1);
    expect(count.size).toBe(64);
    expect(Math.max(...count.values())).toBeLessThan((TITLES.length / 64) * 2.5);
  });

  it('two neighbours never draw the same: `next` is the arrangement after, in the same colours', () => {
    for (const title of TITLES) {
      const own = ornamentOf(title);
      const after = ornamentOf(title, true);
      expect(after.way).toBe(own.way);
      expect(after.arrangement).toBe((own.arrangement + 1) % 16);
    }
  });

  it('three rows, the outer two alike, in the order of 05 §2.11: uuu, uDu, udu, uUu, DuD…', () => {
    const LETTER: Record<string, string> = { arch: 'u', down: 'D', bowl: 'd', up: 'U' };
    /** The rows a title is drawn with, "uDu". */
    const rows = (title: string, next = false): string => {
      show(<Ornament title={title} next={next} />);
      const classes = byClass(host, ornamentStyles, 'ornament')?.classList;
      const find = (place: 'Inner' | 'Outer') =>
        Object.keys(LETTER).find((row) => classes?.contains(cls(ornamentStyles, row + place)));
      const [inner, outer] = [LETTER[find('Inner') ?? ''], LETTER[find('Outer') ?? '']];
      return `${outer}${inner}${outer}`;
    };
    const ORDER = 'uuu uDu udu uUu DuD DDD DdD DUD dud dDd ddd dUd UuU UDU UdU UUU'.split(' ');
    ORDER.forEach((drawing, arrangement) => {
      const title = TITLES.find((t) => ornamentOf(t).arrangement === arrangement) ?? '';
      expect(rows(title)).toBe(drawing);
      expect(rows(title, true)).toBe(ORDER[(arrangement + 1) % 16]);
    });
  });
});

describe('Ornament: its words', () => {
  const draw = (props: OrnamentProps) => {
    show(<Ornament {...props} />);
    return byClass(host, ornamentStyles, 'plate');
  };

  it('the title on a plate, then the year; hidden from screen readers, whose card says them', () => {
    const plate = draw({ title: 'فيلم مثال طويل', year: '2019' });
    expect(plate?.textContent).toBe('فيلم مثال طويل 2019');
    expect(plate?.querySelector('bdi')?.getAttribute('dir')).toBe('auto');
    expect(byClass(host, ornamentStyles, 'year')?.textContent).toBe(' 2019');
    for (const element of Array.from(host.children)) {
      expect(element.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('`none`: the drawing alone, one element', () => {
    expect(draw({ title: 'Zorvane', label: 'none' })).toBeNull();
    expect(host.querySelectorAll('*')).toHaveLength(1);
  });

  it('a card’s thread stands above the plate', () => {
    draw({ title: 'Zorvane', children: <Thread at={0.5} size="card" /> });
    const foot = byClass(host, ornamentStyles, 'foot');
    expect(foot?.firstElementChild?.classList.contains(cls(threadStyles, 'thread'))).toBe(true);
    expect(foot?.lastElementChild?.classList.contains(cls(ornamentStyles, 'plate'))).toBe(true);
  });
});

describe('Thread (05 §2.15)', () => {
  const draw = (props: ThreadProps) => {
    show(<Thread {...props} />);
    return byClass(host, threadStyles, 'thread');
  };

  it.each([
    [0.25, '0.25'],
    [0, '0'],
    [1.5, '1'],
    [-1, '0'],
    [Number.NaN, '0'],
  ])('at %s it ends at %s, left to right in both directions', (at, place) => {
    const thread = draw({ at, size: 'card' });
    expect(thread?.getAttribute('dir')).toBe('ltr');
    expect(thread?.getAttribute('aria-hidden')).toBe('true');
    expect(thread?.style.getPropertyValue('--at')).toBe(place);
  });

  it('three sizes, a card’s its own; `ink` on a light ground', () => {
    for (const size of ['card', 'small', 'player'] as const) {
      const thread = draw({ at: 0.5, size });
      for (const other of ['small', 'player'] as const) {
        expect(thread?.classList.contains(cls(threadStyles, other)), size).toBe(other === size);
      }
      expect(thread?.classList.contains(cls(threadStyles, 'ink'))).toBe(false);
    }
    const inked = draw({ at: 0.5, size: 'card', ink: true, class: 'extra' });
    expect(inked?.classList.contains(cls(threadStyles, 'ink'))).toBe(true);
    expect(inked?.classList.contains('extra')).toBe(true);
  });
});

describe('EndsAt (05 §2.15)', () => {
  const MINUTE = 60_000;
  /** 21:30 on a day of December, in the machine's own time zone, as the device shows its hour. */
  const EVENING = new Date(2026, 11, 23, 21, 30).getTime();

  function clockAt(start: number) {
    let now = start;
    let timers: { at: number; fn: () => void }[] = [];
    const clock: Clock = {
      now: () => now,
      monotonic: () => now,
      after(ms, fn) {
        const timer = { at: now + ms, fn };
        timers.push(timer);
        return () => {
          timers = timers.filter((t) => t !== timer);
        };
      },
    };
    return {
      clock,
      pending: () => timers.length,
      /** Moves the time on, minute by minute as a real clock would. */
      advance: (ms: number) => {
        for (const end = now + ms; now < end;) {
          now = Math.min(end, now + MINUTE);
          const due = timers.filter((t) => t.at <= now);
          timers = timers.filter((t) => t.at > now);
          sync(() => due.forEach((t) => t.fn()));
        }
      },
    };
  }

  function screen(at = EVENING, locale: Locale = 'en') {
    const time = clockAt(at);
    const translator = writable(createTranslator(locale, locale === 'fr' ? fr : en));
    const app = { clock: time.clock, i18n: { translator } } as unknown as AppContext;
    const draw = (props: EndsAtProps) =>
      show(
        <AppContextProvider value={app}>
          <EndsAt {...props} />
        </AppContextProvider>,
      );
    return { ...time, draw, text: () => host.textContent };
  }

  it('a live programme’s end, and a film’s from what is left; the same words', () => {
    const { draw, text } = screen();
    draw({ endsAt: EVENING + 36 * MINUTE });
    expect(text()).toMatch(/^Ends at (22:06|10:06.PM)$/i);
    const live = text();
    draw({ leftMs: 36 * MINUTE });
    expect(text()).toBe(live);
    const french = screen(EVENING, 'fr');
    french.draw({ leftMs: 36 * MINUTE });
    expect(french.text()).toBe('Fin à 22:06');
  });

  it('past midnight: the next day’s hour', () => {
    const { draw, text } = screen(EVENING, 'fr');
    draw({ leftMs: 170 * MINUTE });
    expect(text()).toBe('Fin à 00:20');
  });

  it.each([
    {},
    { leftMs: 0 },
    { leftMs: -5 },
    { leftMs: Number.NaN },
    { leftMs: Infinity },
    { endsAt: Number.NaN },
  ])('an unknown length (%j): nothing at all', (props) => {
    const { draw } = screen();
    draw(props);
    expect(host.innerHTML).toBe('');
  });

  it('while it plays the hour stays; paused, it moves on with the clock, at each minute', () => {
    const { draw, text, advance } = screen(EVENING, 'fr');
    draw({ leftMs: 36 * MINUTE });
    advance(5 * MINUTE);
    expect(text()).toBe('Fin à 22:06');
    draw({ leftMs: 31 * MINUTE, paused: true });
    expect(text()).toBe('Fin à 22:06');
    advance(4 * MINUTE);
    expect(text()).toBe('Fin à 22:10');
    draw({ leftMs: 31 * MINUTE });
    advance(2 * MINUTE);
    expect(text()).toBe('Fin à 22:10');
  });

  it('one timer for a screen of hours, on the full minute; none once they are gone', () => {
    const time = clockAt(EVENING + 42_000);
    const minute = minuteOf(time.clock);
    expect(minuteOf(time.clock)).toBe(minute);
    const seen = [vi.fn(), vi.fn()];
    const stops = seen.map((listener) => minute.subscribe(listener));
    expect(time.pending()).toBe(1);
    for (const listener of seen) listener.mockClear();
    time.advance(18_000);
    for (const listener of seen) expect(listener).toHaveBeenCalledTimes(1);
    stops[0]?.();
    stops[0]?.();
    expect(time.pending()).toBe(1);
    stops[1]?.();
    expect(time.pending()).toBe(0);
  });
});
