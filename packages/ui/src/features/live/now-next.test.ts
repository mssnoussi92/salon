// Now/next for the channels on screen and for the banner (US-23b; PRD US-23 AC3, AC4): asked once
// the rows stay 300 ms, one channel a call; a row that leaves aborts its own request; each answer,
// an empty one or a failure too, kept 5 min; the lines it had stay through a failure; nothing after
// dispose; the banner's lookup waits for the press to stay. A manual Clock; placeholders only.
import type { ItemSummary, Programme } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { manualClock } from '../player/test-support.tsx';
import { channelProgrammes } from './banner-programme.ts';
import { createRowProgrammes, EPG_DELAY_MS, EPG_KEEP_MS, type RowProgrammes } from './now-next.ts';
import { channels, deferred, fakeCatalogue, programme, type Deferred } from './test-support.tsx';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const MINUTE = 60_000;
const news = (id: string): Programme[] => [programme(`epg-${id}`, `News ${id}`, 0, 30 * MINUTE)];
const answer = (id: string, list: readonly Programme[]) =>
  new Map<string, readonly Programme[]>([[id, list]]);
const asked = (calls: readonly (readonly [readonly ItemSummary[], unknown?])[]): string[] =>
  calls.map(([list]) => list.map((channel) => channel.id).join(','));

const made: RowProgrammes[] = [];
afterEach(() => {
  for (const rows of made.splice(0)) rows.dispose();
});

function setup() {
  const catalogue = fakeCatalogue();
  const clock = manualClock();
  const rows = createRowProgrammes({ catalogue, clock });
  made.push(rows);
  return { catalogue, clock, rows };
}

describe('the rows on screen (createRowProgrammes)', () => {
  it('asks once the rows stay 300 ms, one channel a call, in their order', async () => {
    const { catalogue, clock, rows } = setup();
    catalogue.nowNext.mockImplementation(([channel]) =>
      Promise.resolve(answer(channel?.id ?? '', news(channel?.id ?? ''))),
    );
    const list = channels(4);
    rows.show(list.slice(0, 2));
    clock.advance(EPG_DELAY_MS - 1);
    rows.show(list.slice(1, 4));
    clock.advance(EPG_DELAY_MS - 1);
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    clock.advance(1);
    expect(asked(catalogue.nowNext.mock.calls)).toEqual(['2', '3', '4']);
    await flush();
    expect([...rows.programmes.get().keys()]).toEqual(['2', '3', '4']);
    expect(rows.programmes.get().get('3')?.[0]?.title).toBe('News 3');
  });

  it('a row that leaves aborts its request; one that stays keeps it; none leaves all', () => {
    const { catalogue, clock, rows } = setup();
    catalogue.nowNext.mockReturnValue(new Promise(() => undefined));
    const list = channels(4);
    rows.show(list.slice(0, 3));
    clock.advance(EPG_DELAY_MS);
    const signals = catalogue.nowNext.mock.calls.map(([, o]) => o?.signal);
    rows.show(list.slice(2, 4));
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true, false]);
    clock.advance(EPG_DELAY_MS);
    // Channel 3's request still runs: only channel 4 is asked.
    expect(asked(catalogue.nowNext.mock.calls.slice(3))).toEqual(['4']);
    rows.show([]);
    expect(catalogue.nowNext.mock.calls.every(([, o]) => o?.signal?.aborted === true)).toBe(true);
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).toHaveBeenCalledTimes(4);
  });

  it('an empty answer, none or a failure: no line, not asked again within 5 min', async () => {
    const { catalogue, clock, rows } = setup();
    catalogue.nowNext
      .mockResolvedValueOnce(answer('1', []))
      .mockResolvedValueOnce(new Map())
      .mockRejectedValueOnce(new Error('no guide'));
    const list = channels(3);
    rows.show(list);
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(rows.programmes.get().size).toBe(0);
    rows.show([]);
    rows.show(list);
    clock.advance(EPG_DELAY_MS);
    rows.refresh();
    expect(catalogue.nowNext).toHaveBeenCalledTimes(3);
    clock.advance(EPG_KEEP_MS);
    rows.refresh();
    expect(asked(catalogue.nowNext.mock.calls.slice(3))).toEqual(['1', '2', '3']);
  });

  it('5 min on, a row is asked again: the old lines stay through a failure, go with an empty answer', async () => {
    const { catalogue, clock, rows } = setup();
    catalogue.nowNext.mockImplementation(([channel]) =>
      Promise.resolve(answer(channel?.id ?? '', news(channel?.id ?? ''))),
    );
    rows.show(channels(2));
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(rows.programmes.get().size).toBe(2);
    const before = rows.programmes.get();
    catalogue.nowNext
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(answer('2', []));
    clock.advance(EPG_KEEP_MS);
    rows.refresh();
    await flush();
    expect(rows.programmes.get().get('1')).toBe(before.get('1'));
    expect(rows.programmes.get().has('2')).toBe(false);
  });

  it('a refresh while a change settles waits for it', () => {
    const { catalogue, clock, rows } = setup();
    rows.show(channels(1));
    rows.refresh();
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    clock.advance(EPG_DELAY_MS);
    expect(catalogue.nowNext).toHaveBeenCalledTimes(1);
  });

  it('keeps 500 channels; the oldest answer goes first, with its lines', async () => {
    const { catalogue, clock, rows } = setup();
    catalogue.nowNext.mockImplementation(([channel]) =>
      Promise.resolve(answer(channel?.id ?? '', news(channel?.id ?? ''))),
    );
    const list = channels(501);
    rows.show(list.slice(0, 250));
    clock.advance(EPG_DELAY_MS);
    await flush();
    rows.show(list.slice(250));
    clock.advance(EPG_DELAY_MS);
    await flush();
    const kept = rows.programmes.get();
    expect(kept.size).toBe(500);
    expect(kept.has('1')).toBe(false);
    expect(kept.has('501')).toBe(true);
  });

  it('dispose aborts what runs; an answer after it is dropped; nothing more is asked', async () => {
    const { catalogue, clock, rows } = setup();
    const late: Deferred<ReadonlyMap<string, readonly Programme[]>> = deferred();
    catalogue.nowNext.mockReturnValueOnce(late.promise);
    rows.show(channels(1));
    clock.advance(EPG_DELAY_MS);
    rows.show(channels(2));
    rows.dispose();
    expect(catalogue.nowNext.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    late.resolve(answer('1', news('1')));
    await flush();
    clock.advance(EPG_DELAY_MS);
    rows.show(channels(3));
    rows.refresh();
    clock.advance(EPG_DELAY_MS);
    expect(rows.programmes.get().size).toBe(0);
    expect(catalogue.nowNext).toHaveBeenCalledTimes(1);
  });
});

describe('the banner’s lookup (channelProgrammes)', () => {
  const channel = channels(1)[0] as ItemSummary;

  it('asks for the channel once the press has stayed 300 ms; its programmes, or none', async () => {
    const catalogue = fakeCatalogue();
    const clock = manualClock();
    const lookup = channelProgrammes({ catalogue, clock });
    catalogue.nowNext.mockResolvedValueOnce(answer('1', news('1')));
    const found = vi.fn<(programmes: readonly Programme[]) => void>();
    const signal = new AbortController().signal;
    void lookup(channel, signal).then(found);
    clock.advance(EPG_DELAY_MS - 1);
    await flush();
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    clock.advance(1);
    await flush();
    expect(catalogue.nowNext).toHaveBeenCalledWith([channel], { signal });
    expect(found).toHaveBeenCalledWith(news('1'));
    // No answer for the channel (none, the repository's pause): no programme.
    catalogue.nowNext.mockResolvedValueOnce(new Map());
    void lookup(channel, signal).then(found);
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(found).toHaveBeenLastCalledWith([]);
  });

  it('a press that moved on before 300 ms asks nothing', async () => {
    const catalogue = fakeCatalogue();
    const clock = manualClock();
    const lookup = channelProgrammes({ catalogue, clock });
    const press = new AbortController();
    const found = vi.fn();
    void lookup(channel, press.signal).then(found);
    clock.advance(EPG_DELAY_MS - 1);
    press.abort();
    clock.advance(EPG_DELAY_MS);
    // Aborted before it began: nothing at all.
    void lookup(channel, press.signal).then(found);
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(catalogue.nowNext).not.toHaveBeenCalled();
    expect(found).not.toHaveBeenCalled();
    expect(clock.pending()).toBe(0);
  });
});
