// Seeking by keys (US-42 AC2; 05 §6.3): 10 s a press, 30 s after 1 s held and 60 s after 3 s.
import { describe, expect, it } from 'vitest';
import { clampTo, stepFor } from './seek.ts';

describe('stepFor', () => {
  it('10 s on the press, then 30 s after 1 s held and 60 s after 3 s', () => {
    expect(stepFor({ phase: 'down', heldMs: 0 })).toBe(10);
    expect(stepFor({ phase: 'repeat', heldMs: 500 })).toBe(10);
    expect(stepFor({ phase: 'repeat', heldMs: 1000 })).toBe(30);
    expect(stepFor({ phase: 'repeat', heldMs: 2999 })).toBe(30);
    expect(stepFor({ phase: 'repeat', heldMs: 3000 })).toBe(60);
    expect(stepFor({ phase: 'repeat', heldMs: 60_000 })).toBe(60);
  });
});

describe('clampTo', () => {
  it('between 0 and the duration; only above 0 while the duration is unknown', () => {
    expect(clampTo(-5, 100)).toBe(0);
    expect(clampTo(50, 100)).toBe(50);
    expect(clampTo(150, 100)).toBe(100);
    expect(clampTo(150, undefined)).toBe(150);
    expect(clampTo(150, 0)).toBe(150);
  });
});
