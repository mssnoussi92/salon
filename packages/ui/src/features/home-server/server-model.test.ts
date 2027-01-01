// The home server's page, its model (AND-03; 05 §4.12.5): what the one key does, and when Salon starts
// again. Invented addresses only.
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import { createServerModel, RESTART_AFTER_MS } from './server-model.ts';
import type { HomeServerAddress, ServerOutcome } from './types.ts';

function setup(kept: string | null = null) {
  let origin = kept;
  let answer: (outcome: ServerOutcome) => void = () => undefined;
  const use = vi.fn<HomeServerAddress['use']>(
    (typed, signal) =>
      new Promise((resolve) => {
        void signal;
        answer = (outcome) => {
          if (outcome === 'kept') origin = typed;
          resolve(outcome);
        };
      }),
  );
  const server = {
    origin: () => origin,
    use,
    forget: vi.fn(() => {
      origin = null;
      return true;
    }),
    restart: vi.fn(),
  };
  const clock = manualClock();
  const back = vi.fn();
  const ctx = { clock, navigation: { back } } as unknown as AppContext;
  const model = createServerModel(ctx, server);
  const say = async (outcome: ServerOutcome): Promise<void> => {
    answer(outcome);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { model, server, clock, back, say };
}

describe('createServerModel', () => {
  it('asks nothing while the field is empty', () => {
    const { model, server } = setup();
    expect(model.isRemoving()).toBe(false);
    model.type('  ');
    model.submit();
    expect(server.use).not.toHaveBeenCalled();
    expect(model.state.get().step).toBe('typing');
  });

  it('asks the server once, and starts Salon again a moment after it answered', async () => {
    const { model, server, clock, say } = setup();
    model.type('salon.example');
    model.submit();
    model.submit();
    model.type('something else');
    expect(server.use).toHaveBeenCalledTimes(1);
    expect(model.state.get()).toEqual({ text: 'salon.example', step: 'asking', wrong: null });
    await say('kept');
    expect(model.state.get().step).toBe('kept');
    clock.advance(RESTART_AFTER_MS - 1);
    expect(server.restart).not.toHaveBeenCalled();
    clock.advance(1);
    expect(server.restart).toHaveBeenCalledTimes(1);
  });

  it('starts again even if the person goes back meanwhile: the address is kept', async () => {
    const { model, server, clock, say } = setup();
    model.type('salon.example');
    model.submit();
    await say('kept');
    model.dispose?.();
    clock.advance(RESTART_AFTER_MS);
    expect(server.restart).toHaveBeenCalledTimes(1);
  });

  it('says why an address is not kept, until the next letter', async () => {
    const { model, server, say } = setup();
    model.type('salon.example');
    model.submit();
    await say('unreachable');
    expect(model.state.get()).toEqual({
      text: 'salon.example',
      step: 'typing',
      wrong: 'unreachable',
    });
    model.type('salon.example:8080');
    expect(model.state.get().wrong).toBeNull();
    expect(server.restart).not.toHaveBeenCalled();
  });

  it('gives the question up with the page', async () => {
    const { model, server, say } = setup();
    model.type('salon.example');
    model.submit();
    model.dispose?.();
    expect(server.use.mock.calls[0]?.[1].aborted).toBe(true);
    await say('unreachable');
    expect(model.state.get().wrong).toBeNull();
  });

  it('shows the address in use, and takes it away once the field is emptied', () => {
    const { model, server, clock } = setup('http://salon.example');
    expect(model.state.get().text).toBe('http://salon.example');
    expect(model.isRemoving()).toBe(false);
    model.type('');
    expect(model.isRemoving()).toBe(true);
    model.submit();
    expect(server.use).not.toHaveBeenCalled();
    expect(model.state.get().step).toBe('removed');
    clock.advance(RESTART_AFTER_MS);
    expect(server.restart).toHaveBeenCalledTimes(1);
  });

  it('says so when this device did not take the address away', () => {
    const { model, server } = setup('http://salon.example');
    server.forget.mockReturnValueOnce(false);
    model.type('');
    model.submit();
    expect(model.state.get()).toEqual({ text: '', step: 'typing', wrong: 'not-kept' });
  });

  it('Back is the navigation’s', () => {
    const { model, back } = setup();
    model.back();
    expect(back).toHaveBeenCalledTimes(1);
  });
});
