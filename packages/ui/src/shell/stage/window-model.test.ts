// The window's pictures against a manual clock (UI-13b design; 05 §2.14; DESIGN.md §4): asked for once
// the focus rests, the last one kept until the next is decoded but never for more than 1 s after the
// words have stopped naming it, a film's poster until its backdrop, two at most, one request at a time.
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { manualClock } from './manual-clock.test-support.ts';
import type { WallSays, WindowPicture } from './types.ts';
import {
  createWindowModel,
  pictureKey,
  pictureUrl,
  WINDOW_FADE_MS,
  WINDOW_PATIENCE_MS,
  WINDOW_REST_MS,
} from './window-model.ts';

const film = (name: string): WindowPicture => ({
  kind: 'backdrop',
  url: `http://provider.example/${name}.jpg`,
  seed: name,
});
const says = (window?: WindowPicture): WallSays => ({
  title: 'A title',
  size: 1,
  ...(window === undefined ? {} : { window }),
});
const A = film('a');
const B = film('b');
const C = film('c');
/** Another picture of the film `a`: what the list knows of it, before its details. */
const POSTER_A: WindowPicture = {
  kind: 'poster',
  url: 'http://provider.example/a-poster.jpg',
  seed: 'a',
};

/** A held key's repeat on Android (DESIGN.md §8), and the steps the longer tests look at the window in. */
const STEP_MS = 50;

function setup(first: WindowPicture | null = null) {
  const clock = manualClock();
  const wall = writable<WallSays | null>(first === null ? null : says(first));
  let held = false;
  const model = createWindowModel({ wall, clock, repeating: () => held });
  return {
    clock,
    wall,
    model,
    say: (window?: WindowPicture) => wall.set(says(window)),
    hold: (on: boolean) => {
      held = on;
    },
    now: () => model.pictures.get(),
  };
}

/** `a` stands and nothing moves any more. */
function standing(picture = A) {
  const test = setup(picture);
  test.model.arrived(pictureKey(picture));
  test.clock.advance(WINDOW_FADE_MS);
  return test;
}

describe('a screen opens', () => {
  it('asks at once: nobody is walking along a row', () => {
    const { now } = setup(A);
    expect(now()).toEqual({ under: null, on: null, coming: A });
  });

  it('a picture without a request stands at once', () => {
    const mark: WindowPicture = { kind: 'mark', lit: true };
    expect(setup(mark).now()).toEqual({ under: null, on: mark, coming: null });
  });

  it('the next screen with the same picture keeps it: no request, no fade', () => {
    const { wall, say, now, clock } = standing();
    wall.set(null);
    say(film('a'));
    clock.advance(10_000);
    expect(now()).toEqual({ under: null, on: A, coming: null });
  });

  it('the next screen with another picture asks at once, the old one staying meanwhile', () => {
    const { wall, say, now } = standing();
    wall.set(null);
    expect(now().on).toEqual(A);
    say(B);
    expect(now()).toEqual({ under: null, on: A, coming: B });
  });

  it('while a key repeats it waits like the others, also after a wall without a window', () => {
    const { say, now, clock, hold } = standing();
    hold(true);
    say();
    say(B);
    expect(now().coming).toBeNull();
    clock.advance(WINDOW_REST_MS * 3);
    expect(now()).toEqual({ under: null, on: A, coming: null });
    hold(false);
    clock.advance(WINDOW_REST_MS);
    expect(now().coming).toEqual(B);
  });

  it('the next screen without a window empties it after a rest', () => {
    const { wall, say, now, clock } = standing();
    wall.set(null);
    say();
    clock.advance(WINDOW_REST_MS);
    expect(now()).toEqual({ under: null, on: null, coming: null });
  });

  it('a picture said just after the window was emptied has a whole second of its own', () => {
    const { say, now, clock } = standing();
    say();
    clock.advance(WINDOW_PATIENCE_MS - 100);
    expect(now().on).toBeNull();
    say(B);
    clock.advance(WINDOW_PATIENCE_MS - 1);
    expect(now()).toEqual({ under: null, on: null, coming: B });
    clock.advance(1);
    expect(now().on).toEqual({ kind: 'ornament', seed: 'b' });
  });
});

describe('the focus moves along a row', () => {
  it('asks for the picture 300 ms after the focus rests, and keeps the last one until it is decoded', () => {
    const { say, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_REST_MS - 1);
    expect(now()).toEqual({ under: null, on: A, coming: null });
    clock.advance(1);
    expect(now()).toEqual({ under: null, on: A, coming: B });
    clock.advance(500);
    model.arrived(pictureKey(B));
    expect(now()).toEqual({ under: A, on: B, coming: null });
    clock.advance(WINDOW_FADE_MS);
    expect(now()).toEqual({ under: null, on: B, coming: null });
  });

  it('a walk asks for nothing but the last', () => {
    const { say, now, clock } = standing();
    for (const picture of [B, C, B, C]) {
      say(picture);
      clock.advance(WINDOW_REST_MS - 50);
      expect(now().coming).toBeNull();
    }
    clock.advance(50);
    expect(now().coming).toEqual(C);
  });

  it('back on the picture that stands: nothing is asked for', () => {
    const { say, now, clock } = standing();
    say(B);
    clock.advance(100);
    say(A);
    clock.advance(10_000);
    expect(now()).toEqual({ under: null, on: A, coming: null });
  });

  it('moving on cancels the request under way: one at a time', () => {
    const { say, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_REST_MS);
    say(C);
    expect(now()).toEqual({ under: null, on: A, coming: null });
    model.arrived(pictureKey(B));
    expect(now().on).toEqual(A);
    clock.advance(WINDOW_REST_MS);
    expect(now().coming).toEqual(C);
  });

  it('nothing is asked for while a key repeats, however slowly the TV repeats it', () => {
    const { say, now, clock, hold } = standing();
    hold(true);
    say(B);
    clock.advance(WINDOW_REST_MS * 5);
    expect(now().coming).toBeNull();
    hold(false);
    clock.advance(WINDOW_REST_MS);
    expect(now().coming).toEqual(B);
  });

  it('the wall said again with the same picture asks for nothing new', () => {
    const { say, now, clock } = standing();
    say(B);
    clock.advance(200);
    say(film('b'));
    clock.advance(100);
    expect(now().coming).toEqual(B);
    say(film('b'));
    clock.advance(500);
    expect(now()).toEqual({ under: null, on: A, coming: B });
  });
});

describe("a picture that doesn't come", () => {
  it('1 s after the words left it the old one goes for the ornament, and the picture may still come', () => {
    const { say, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_PATIENCE_MS - 1);
    expect(now()).toEqual({ under: null, on: A, coming: B });
    clock.advance(1);
    const ornament: WindowPicture = { kind: 'ornament', seed: 'b' };
    expect(now()).toEqual({ under: null, on: ornament, coming: B });
    model.arrived(pictureKey(B));
    expect(now()).toEqual({ under: ornament, on: B, coming: null });
  });

  it('an error: the ornament at once, and it is not asked for again', () => {
    const { say, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_REST_MS);
    model.failed(pictureKey(B));
    expect(now().on).toEqual({ kind: 'ornament', seed: 'b' });
    say(film('b'));
    clock.advance(10_000);
    expect(now()).toEqual({ under: null, on: { kind: 'ornament', seed: 'b' }, coming: null });
  });

  it('an error after the ornament has taken its place changes nothing on screen', () => {
    const { say, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_PATIENCE_MS);
    model.failed(pictureKey(B));
    expect(now()).toEqual({ under: null, on: { kind: 'ornament', seed: 'b' }, coming: null });
  });

  it('an empty URL is no picture: its stand-in at once, and once', () => {
    const { wall, say, now, clock } = setup({ kind: 'backdrop', url: '', seed: 'a' });
    const ornament: WindowPicture = { kind: 'ornament', seed: 'a' };
    expect(now()).toEqual({ under: null, on: ornament, coming: null });
    wall.set(null);
    say({ kind: 'poster', url: '', seed: 'a' });
    expect(now()).toEqual({ under: null, on: ornament, coming: null });
    clock.advance(10_000);
    expect(now().on).toEqual(ornament);
  });

  it("a channel's logo: its initials, on the same plate", () => {
    const plate: WindowPicture = {
      kind: 'plate',
      name: 'Channel A',
      url: 'http://provider.example/a.png',
    };
    const { now, model } = setup(plate);
    model.failed(pictureKey(plate));
    expect(now().on).toEqual({ kind: 'plate', name: 'Channel A' });
  });
});

describe("a film's page: its poster from the list, then its backdrop (05 §4.8)", () => {
  it('a slow backdrop: the poster stands until it is decoded, however long that takes', () => {
    const { say, now, clock, model } = standing(POSTER_A);
    say(A);
    clock.advance(WINDOW_REST_MS);
    expect(now()).toEqual({ under: null, on: POSTER_A, coming: A });
    // The words still name the film: no second is counted.
    expect(clock.pending()).toBe(0);
    clock.advance(WINDOW_PATIENCE_MS * 10);
    expect(now()).toEqual({ under: null, on: POSTER_A, coming: A });
    model.arrived(pictureKey(A));
    expect(now()).toEqual({ under: POSTER_A, on: A, coming: null });
  });

  it('a backdrop that fails: the poster stays for good, and it is not asked for again', () => {
    const { say, now, clock, model } = standing(POSTER_A);
    say(A);
    clock.advance(WINDOW_REST_MS);
    model.failed(pictureKey(A));
    const stays = { under: null, on: POSTER_A, coming: null };
    expect(now()).toEqual(stays);
    say(film('a'));
    clock.advance(WINDOW_PATIENCE_MS * 10);
    expect(now()).toEqual(stays);
    expect(clock.pending()).toBe(0);
  });

  it('the poster leaves like any other once the words name another film', () => {
    const { say, now, clock, model } = standing(POSTER_A);
    say(A);
    clock.advance(WINDOW_REST_MS);
    model.failed(pictureKey(A));
    say(B);
    clock.advance(WINDOW_PATIENCE_MS - 1);
    expect(now().on).toEqual(POSTER_A);
    clock.advance(1);
    expect(now().on).toEqual({ kind: 'ornament', seed: 'b' });
  });
});

describe('a long hold (05 §2.14: 1 s from the moment the words stop naming the picture)', () => {
  const ornamentOf = (seed: string): WindowPicture => ({ kind: 'ornament', seed });

  it('the old picture leaves for the ornament of what the words name, and nothing is asked for', () => {
    const { say, now, clock, hold } = standing();
    hold(true);
    // Another film at each repeat: the second counts from the first of them.
    for (let i = 1; i <= WINDOW_PATIENCE_MS / STEP_MS; i++) {
      expect(now()).toEqual({ under: null, on: A, coming: null });
      say(film(`f${i}`));
      clock.advance(STEP_MS);
    }
    expect(now()).toEqual({ under: A, on: ornamentOf('f20'), coming: null });
    clock.advance(WINDOW_FADE_MS);
    expect(now()).toEqual({ under: null, on: ornamentOf('f20'), coming: null });
  });

  it('goes on: one ornament a second, then the picture once the key is let go', () => {
    const { say, now, clock, hold, model } = standing();
    const stood = new Set<WindowPicture | null>();
    hold(true);
    for (let i = 1; i <= 60; i++) {
      say(film(`f${i}`));
      clock.advance(STEP_MS);
      expect(now().coming).toBeNull();
      stood.add(now().on);
    }
    // A, then two or three in three seconds of repeats.
    expect(stood.size).toBeLessThanOrEqual(4);
    hold(false);
    clock.advance(WINDOW_REST_MS);
    expect(now().coming).toEqual(film('f60'));
    model.arrived(pictureKey(film('f60')));
    expect(now().on).toEqual(film('f60'));
  });

  it('back on the picture before the second is over: it stays, and the next second is whole', () => {
    const { say, now, clock, hold } = standing();
    hold(true);
    say(B);
    clock.advance(WINDOW_PATIENCE_MS - 100);
    say(A);
    say(C);
    clock.advance(WINDOW_PATIENCE_MS - 100);
    expect(now().on).toEqual(A);
    clock.advance(100);
    expect(now().on).toEqual(ornamentOf('c'));
  });

  it('what needs no request stands in for itself, once', () => {
    const { say, now, clock, hold } = standing();
    const icon: WindowPicture = { kind: 'icon', icon: 'clock' };
    hold(true);
    say(icon);
    clock.advance(WINDOW_PATIENCE_MS + WINDOW_FADE_MS);
    expect(now()).toEqual({ under: null, on: icon, coming: null });
    hold(false);
    // Nor does it fade in over itself when the rest is over.
    for (let at = 0; at < WINDOW_REST_MS; at += STEP_MS) {
      clock.advance(STEP_MS);
      expect(now()).toEqual({ under: null, on: icon, coming: null });
    }
    expect(clock.pending()).toBe(0);
  });

  it('a wall without a window empties it after the second, though the key still repeats', () => {
    const { say, now, clock, hold } = standing();
    hold(true);
    say();
    clock.advance(WINDOW_PATIENCE_MS);
    expect(now()).toEqual({ under: null, on: null, coming: null });
  });
});

describe('whatever one does', () => {
  /** The same walks at each run. */
  function dice(seed: number): (sides: number) => number {
    let state = seed;
    return (sides) => {
      state = (state * 48_271) % 2_147_483_647;
      return state % sides;
    };
  }
  const PICTURES: readonly WindowPicture[] = [
    A,
    POSTER_A,
    B,
    C,
    { kind: 'ornament', seed: 'a' },
    { kind: 'plate', name: 'Channel A', url: 'http://provider.example/a.png' },
    { kind: 'plate', name: 'Channel A' },
    { kind: 'poster', url: '', seed: 'b' },
    { kind: 'mark', lit: true },
  ];

  /** The rules that one walk of 160 steps broke. */
  function walk(seed: number): string[] {
    const roll = dice(seed);
    const { clock, wall, model, say, hold, now } = setup();
    const broken: string[] = [];
    const rule = (name: string, holds: boolean): void => {
      if (!holds) broken.push(`walk ${seed}: ${name}`);
    };
    let held = false;
    let said: WindowPicture | undefined;
    let unnamedFor = 0;
    let resting = 0;
    const press = (): void => {
      if (resting > 0) {
        resting -= 1;
        return;
      }
      const move = roll(10);
      if (move < 4) say((said = PICTURES[roll(PICTURES.length)]));
      else if (move === 4) say((said = undefined));
      else if (move === 5) {
        said = undefined;
        wall.set(null);
      } else if (move === 6) hold((held = !held));
      // Long enough to be asked for, and for the second to run out now and then.
      else if (move === 9) resting = 2 + roll(WINDOW_PATIENCE_MS / STEP_MS);
      else {
        const { coming } = now();
        if (coming !== null) model[move === 7 ? 'arrived' : 'failed'](pictureKey(coming));
      }
    };
    /** What stands is what the words name, or its stand-in. */
    const isNamed = (): boolean => {
      const { on } = now();
      if (on === null || said === undefined) return on === null && said === undefined;
      const name = (of: WindowPicture): string =>
        'seed' in of ? of.seed : 'name' in of ? of.name : of.kind;
      return name(on) === name(said);
    };
    /** A picture gave way to the ornament of its own title, which the words didn't ask for. */
    const isGivenUp = (before: WindowPicture | null): boolean => {
      const { on } = now();
      if (before === null || !('seed' in before) || pictureUrl(before) === undefined) return false;
      if (said === undefined || !pictureUrl(said)) return false;
      return on?.kind === 'ornament' && on.seed === before.seed;
    };
    for (let i = 0; i < 160; i++) {
      const before = now().coming;
      const stood = now().on;
      press();
      const { under, on, coming } = now();
      rule('a picture stays while the words name its title', !isGivenUp(stood));
      const keys = [under, on, coming].flatMap((each) => (each === null ? [] : [pictureKey(each)]));
      rule(
        'two pictures at most, each once',
        keys.length <= 2 && new Set(keys).size === keys.length,
      );
      if (isNamed()) unnamedFor = 0;
      clock.advance(STEP_MS);
      rule('a picture stays while the words name its title', !isGivenUp(on));
      const later = now().coming;
      rule('none asked for while a key repeats', !held || later === null || later === before);
      unnamedFor = isNamed() ? 0 : unnamedFor + STEP_MS;
      rule('none stands unnamed for more than 1 s', unnamedFor <= WINDOW_PATIENCE_MS);
    }
    // Let go, rested, and every picture arrives: what the words name stands, and nothing waits.
    hold(false);
    clock.advance(WINDOW_REST_MS);
    const { coming } = now();
    if (coming !== null) model.arrived(pictureKey(coming));
    clock.advance(WINDOW_PATIENCE_MS);
    rule('at rest, what the words name stands', isNamed());
    rule('at rest, nothing waits', now().under === null && now().coming === null);
    rule('at rest, no timer is left', clock.pending() === 0);
    return broken;
  }

  it('200 walks break none of the rules', () => {
    expect(Array.from({ length: 200 }, (_, i) => walk(i + 1)).flat()).toEqual([]);
  });
});

describe('never more than two pictures', () => {
  it('a new screen during a fade: the one that leaves goes at once', () => {
    const { say, wall, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_REST_MS);
    model.arrived(pictureKey(B));
    expect(now().under).toEqual(A);
    wall.set(null);
    say(C);
    expect(now()).toEqual({ under: null, on: B, coming: C });
  });

  it('a new screen during a fade, with the picture that leaves: it stands again, not asked for', () => {
    const { say, wall, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_REST_MS);
    model.arrived(pictureKey(B));
    clock.advance(WINDOW_FADE_MS - 50);
    wall.set(null);
    say(film('a'));
    expect(now()).toEqual({ under: B, on: A, coming: null });
    clock.advance(WINDOW_FADE_MS);
    expect(now()).toEqual({ under: null, on: A, coming: null });
    // Nothing waits for a word that would never come, so no ornament takes its place.
    expect(clock.pending()).toBe(0);
  });

  it('what is around a picture changes in place: the mark goes out', () => {
    const { say, now } = setup({ kind: 'mark', lit: true });
    say({ kind: 'mark', lit: false });
    expect(now()).toEqual({ under: null, on: { kind: 'mark', lit: false }, coming: null });
  });

  it('dispose stops every timer', () => {
    const { say, clock, model } = standing();
    say(B);
    model.dispose();
    expect(clock.pending()).toBe(0);
  });
});
