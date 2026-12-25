// The TV's stage behind a list (UI-21; 05 §3.2, §3.6): the wall's light for the page, and the wall's words,
// written with the key, or when a held one is let go.
import type { LanguageChip } from '@salon/core/domain';
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { manualClock } from '../../features/player/test-support.tsx';
import { TvStage, WallBoard, type WallWords } from './stage.tsx';

const page = document.documentElement;
const sync = (fn: () => void): void => void act(fn);
afterEach(() => page.removeAttribute(KEY_REPEAT_ATTRIBUTE));

describe('the stage', () => {
  it('lights the page while it is there', () => {
    const host = document.createElement('div');
    sync(() => render(<TvStage light="films" tableTop={270} />, host));
    expect(page.dataset['light']).toBe('films');
    expect(
      [...host.querySelectorAll('[data-stage]')].map((n) => n.getAttribute('data-stage')),
    ).toEqual(['behind', 'wall', 'light', 'table']);
    expect(host.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    sync(() => render(null, host));
    expect(page.dataset['light']).toBeUndefined();
  });
});

describe('the wall’s words', () => {
  const said = (board: WallBoard): string[] =>
    [...board.node.querySelectorAll('p')].map((p) => p.textContent ?? '');

  it('writes the title and the facts at once, and the chips only when they change', () => {
    const chips = vi.fn<(chips: readonly LanguageChip[], into: HTMLElement) => void>();
    const board = new WallBoard(manualClock(), 760, true, chips);
    let words: WallWords = { title: 'Blue Hour', facts: '2024', chips: ['FR'] };
    const say = () => words;
    board.say(say);
    expect(said(board)).toEqual(['Blue Hour', '2024']);
    expect(chips).toHaveBeenCalledTimes(1);
    words = { title: 'Long Way', facts: '2021', chips: ['FR'] };
    board.say(say);
    expect(said(board)).toEqual(['Long Way', '2021']);
    expect(chips).toHaveBeenCalledTimes(1);
    expect(board.node.getAttribute('aria-hidden')).toBe('true');
    expect(board.node.querySelector('bdi')?.dir).toBe('auto');
  });

  it('waits while an arrow is held, then says the last', () => {
    const clock = manualClock();
    const board = new WallBoard(clock, 760, false);
    board.say(() => ({ title: 'First', facts: '' }));
    page.setAttribute(KEY_REPEAT_ATTRIBUTE, '');
    board.say(() => ({ title: 'Second', facts: '' }));
    board.say(() => ({ title: 'Third', facts: '' }));
    clock.advance(500);
    expect(said(board)[0]).toBe('First');
    page.removeAttribute(KEY_REPEAT_ATTRIBUTE);
    clock.advance(100);
    expect(said(board)[0]).toBe('Third');
  });

  it('says nothing more once left', () => {
    const clock = manualClock();
    const board = new WallBoard(clock, 760, false);
    board.say(() => ({ title: 'First', facts: '' }));
    page.setAttribute(KEY_REPEAT_ATTRIBUTE, '');
    board.say(() => ({ title: 'Second', facts: '' }));
    board.leave();
    page.removeAttribute(KEY_REPEAT_ATTRIBUTE);
    clock.advance(500);
    expect(said(board)[0]).toBe('First');
  });
});
