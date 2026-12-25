// What Home asks for the evening (UI-14; US-23; 05 §2.17): the channels that rested in sight, one a
// call; what it notes of those that say nothing, a failure included; and nothing once Home has closed,
// its programmes kept for the next visit. Placeholders only.
import { itemKeyOf, type Programme } from '@salon/core/domain';
import { describe, expect, it, vi } from 'vitest';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import { manualClock } from '../player/test-support.tsx';
import { createEveningProgrammes } from './evening-programmes.ts';
import { eveningChannel } from './rows.ts';
import { favourite, LIBRARY_KEY } from './test-support.tsx';
import type { EveningChannel } from './types.ts';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const channel = (id: string): EveningChannel => {
  const asked = eveningChannel(favourite('live', id));
  if (asked === null) throw new Error('no channel');
  return asked;
};
const keyOf = (id: string) => itemKeyOf(LIBRARY_KEY, 'live', id);
const NEWS: Programme = {
  channelId: 'guide',
  title: 'The news',
  start: 0,
  end: 3_600_000,
};

function setUp(answers: Readonly<Record<string, readonly Programme[] | Error>>) {
  const clock = manualClock();
  const evening = createEveningProgrammes(clock);
  const ask = vi.fn(({ item }: EveningChannel) => {
    const answer = answers[item.id] ?? [];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
  const rest = async (): Promise<void> => {
    clock.advance(EPG_DELAY_MS);
    await tick();
    await tick();
  };
  return { clock, evening, ask, rest };
}

describe('the evening’s programmes', () => {
  it('asks each channel that rested once, and notes the ones that say nothing', async () => {
    const s = setUp({ '1': [NEWS], '2': [], '3': new Error('refused') });
    s.evening.from(s.ask);
    s.evening.show([channel('1'), channel('2'), channel('3')]);
    expect(s.ask).not.toHaveBeenCalled();
    await s.rest();
    await tick();
    expect(s.ask.mock.calls.map(([{ item }]) => item.id)).toEqual(['1', '2', '3']);
    expect(s.evening.programmes.get().get(keyOf('1'))).toEqual([NEWS]);
    expect([...s.evening.silent.get()]).toEqual([keyOf('2'), keyOf('3')]);
  });

  it('nothing once Home has closed; what it knew stays for the next visit', async () => {
    const s = setUp({ '1': [NEWS] });
    const close = s.evening.from(s.ask);
    s.evening.show([channel('1')]);
    await s.rest();
    close();
    s.evening.show([channel('2')]);
    await s.rest();
    expect(s.ask).toHaveBeenCalledOnce();
    expect(s.evening.programmes.get().get(keyOf('1'))).toEqual([NEWS]);
  });

  it('the next Home may open before the last one closes: it keeps asking', async () => {
    const s = setUp({ '1': [NEWS] });
    const close = s.evening.from(vi.fn(() => Promise.resolve([])));
    s.evening.from(s.ask);
    close();
    s.evening.show([channel('1')]);
    await s.rest();
    expect(s.ask).toHaveBeenCalledOnce();
  });
});
