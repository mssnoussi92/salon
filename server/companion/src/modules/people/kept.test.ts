// What is kept of the film database's answers about people (UI-23, A3): for how long, and how much.
import { expect, it } from 'vitest';
import { testClock } from '../tmdb/tmdb.test-support.ts';
import { createKept } from './kept.ts';

it('an answer is there for its time, and not a moment more', () => {
  const clock = testClock();
  const kept = createKept<string>(1_000, clock);
  kept.put('a', 'A', 10, 60_000);
  clock.pass(59_999);
  expect(kept.get('a')).toBe('A');
  clock.pass(1);
  expect(kept.get('a')).toBeUndefined();
  expect([kept.count(), kept.bytes()]).toEqual([0, 0]);
});

it('what is too old leaves the memory when another comes, also if nobody asks for it again', () => {
  const clock = testClock();
  const kept = createKept<string>(1_000, clock);
  for (let minute = 0; minute < 30; minute += 1) {
    kept.put(`of minute ${String(minute)}`, 'A', 10, 60_000);
    clock.pass(30_000);
  }
  // Those of the last minute, and not thirty.
  expect([kept.count(), kept.bytes()]).toEqual([2, 20]);
  clock.pass(60_000);
  kept.put('too large', 'B', 1_001, 60_000);
  expect([kept.count(), kept.bytes()]).toEqual([0, 0]);
});

it('the one unused for longest makes room, and one that is too large alone isn’t kept', () => {
  const kept = createKept<string>(100, testClock());
  for (const name of ['a', 'b', 'c']) kept.put(name, name, 30, 1_000);
  expect(kept.get('a')).toBe('a');
  kept.put('d', 'd', 30, 1_000);
  expect(['a', 'b', 'c', 'd'].map((name) => kept.get(name))).toEqual(['a', undefined, 'c', 'd']);
  kept.put('e', 'e', 101, 1_000);
  expect([kept.get('e'), kept.count(), kept.bytes()]).toEqual([undefined, 3, 90]);
});

it('a second answer takes the place of the first, and nothing is left when it is emptied', () => {
  const kept = createKept<string>(100, testClock());
  kept.put('a', 'old', 60, 1_000);
  kept.put('a', 'new', 50, 1_000);
  expect([kept.get('a'), kept.bytes()]).toEqual(['new', 50]);
  kept.clear();
  expect([kept.get('a'), kept.count(), kept.bytes()]).toEqual([undefined, 0, 0]);
});
