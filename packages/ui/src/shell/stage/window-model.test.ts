// The window's pictures against a manual clock (UI-13b design; 05 §2.14; DESIGN.md §4): asked for once
// the focus rests, the last one kept until the next is decoded, two at most, one request at a time.
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { manualClock } from './manual-clock.test-support.ts';
import type { WallSays, WindowPicture } from './types.ts';
import {
  createWindowModel,
  pictureKey,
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
    clock.advance(WINDOW_REST_MS * 5);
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
  it('after 1 s the old one leaves for the ornament, and the picture may still come', () => {
    const { say, now, clock, model } = standing();
    say(B);
    clock.advance(WINDOW_REST_MS + WINDOW_PATIENCE_MS);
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
    clock.advance(WINDOW_REST_MS + WINDOW_PATIENCE_MS);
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
