// What a press does while a resumed channel's list is looked for (US-16 AC6; ./list-behind.ts).
import { describe, expect, it, vi } from 'vitest';
import { deferred, settle } from '../live/test-support.tsx';
import type { ZapList } from './find-list.ts';
import { createListBehind, LIST_SLOW_MS } from './list-behind.ts';
import { manualClock } from './test-support.tsx';

const LIST: ZapList = { listId: 'category:1', entries: [], index: 0 };

function setup() {
  const clock = manualClock();
  const answers = [deferred<ZapList | null>(), deferred<ZapList | null>()];
  let asked = 0;
  const find = vi.fn<(signal: AbortSignal) => Promise<ZapList | null>>(() => {
    asked += 1;
    return answers[asked - 1]?.promise ?? Promise.resolve(null);
  });
  const say = vi.fn<(what: 'slow' | 'failed') => void>();
  return { clock, answers, find, say, behind: createListBehind({ clock, find, say }) };
}

describe('a list that is looked for', () => {
  it('once, however often it is started, and not again by itself when none came', async () => {
    const { behind, find, answers, say } = setup();
    behind.start();
    behind.start();
    answers[0]?.resolve(null);
    await settle();
    behind.start();
    expect(find).toHaveBeenCalledTimes(1);
    // Nobody waited: nothing to say.
    expect(say).not.toHaveBeenCalled();
  });

  it('a press begins it; the last press is done, once; the next ones at once', async () => {
    const { behind, answers, find } = setup();
    const [first, second, third] = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    behind.whenThere(first);
    behind.whenThere(second);
    expect(find).toHaveBeenCalledTimes(1);
    answers[0]?.resolve(LIST);
    await settle();
    expect(behind.list.get()).toBe(LIST);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    behind.whenThere(third);
    expect(third).toHaveBeenCalledTimes(1);
  });

  it('says that it is slow once a press has waited, and nothing when the list came before', async () => {
    const slow = setup();
    slow.behind.start();
    slow.clock.advance(LIST_SLOW_MS);
    expect(slow.say).not.toHaveBeenCalled();
    slow.behind.whenThere(vi.fn());
    slow.clock.advance(LIST_SLOW_MS);
    expect(slow.say.mock.calls).toEqual([['slow']]);
    const quick = setup();
    quick.behind.whenThere(vi.fn());
    quick.answers[0]?.resolve(LIST);
    await settle();
    quick.clock.advance(LIST_SLOW_MS);
    expect(quick.say).not.toHaveBeenCalled();
  });

  it('none came: it says so, or does what was asked instead; the next press asks again', async () => {
    const { behind, answers, find, say } = setup();
    const act = vi.fn<() => void>();
    behind.whenThere(act);
    answers[0]?.reject(new Error('down'));
    await settle();
    expect(say.mock.calls).toEqual([['failed']]);
    const orElse = vi.fn<() => void>();
    behind.whenThere(act, orElse);
    answers[1]?.resolve(null);
    await settle();
    expect(find).toHaveBeenCalledTimes(2);
    expect(orElse).toHaveBeenCalledTimes(1);
    expect(act).not.toHaveBeenCalled();
    expect(say).toHaveBeenCalledTimes(1);
  });

  it('something else was chosen, or the player is left: what waited isn’t done', async () => {
    const chosen = setup();
    const act = vi.fn<() => void>();
    chosen.behind.whenThere(act);
    chosen.behind.forget();
    chosen.answers[0]?.resolve(LIST);
    await settle();
    expect(chosen.behind.list.get()).toBe(LIST);
    const left = setup();
    left.behind.whenThere(act);
    left.behind.dispose();
    expect(left.find.mock.calls[0]?.[0].aborted).toBe(true);
    left.answers[0]?.resolve(LIST);
    await settle();
    left.clock.advance(LIST_SLOW_MS);
    expect(act).not.toHaveBeenCalled();
    expect(left.behind.list.get()).toBeNull();
    expect(left.say).not.toHaveBeenCalled();
  });
});
