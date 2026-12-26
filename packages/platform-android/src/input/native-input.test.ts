import { expect, it, vi } from 'vitest';
import { createFakeSalonNative } from '@salon/test-fixtures/salon-native';
import { writable, type InputEvent, type InputSource } from '@salon/core/ports';
import { flush, greeted } from '../page.test-support.ts';
import { withNativeInput } from './index.ts';

async function setup() {
  const { app, bridge, clock } = await greeted(createFakeSalonNative());
  let page: (event: InputEvent) => boolean | void = () => undefined;
  const dispose = vi.fn();
  const source = {
    mode: writable<InputEvent['source']>('keys'),
    subscribe(listener: typeof page) {
      page = listener;
      return () => undefined;
    },
    dispose,
  } as unknown as InputSource & { dispose(): void };
  const keyLog = vi.fn();
  const input = withNativeInput(source, { bridge, clock, keyLog });
  const events: InputEvent[] = [];
  const leave = input.subscribe((event) => {
    events.push(event);
    return true;
  });
  return { app, clock, input, events, leave, keyLog, dispose, page: () => page };
}

it('gives Back as one down, and says to the app only that we leave', async () => {
  const { app, input, events, keyLog } = await setup();
  app.back();
  await flush();
  expect(events).toMatchObject([{ action: 'back', phase: 'down', heldMs: 0, source: 'keys' }]);
  expect(keyLog).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'back', key: '', consumed: true }),
  );
  expect(app.left).toBe(false);
  expect(input.exit()).toBe(true);
  expect(app.left).toBe(true);
});

it('leaves the app at a Back that nobody takes: no screen is there yet', async () => {
  const { app, leave } = await setup();
  leave();
  app.press('channelUp');
  await flush();
  expect(app.left).toBe(false);
  app.back();
  await flush();
  expect(app.left).toBe(true);
});

it('counts how long a key was held, and ends it when the app goes away', async () => {
  const { app, clock, events } = await setup();
  app.say({ type: 'key', action: 'channelUp', phase: 'down' });
  await flush();
  await clock.advance(300);
  app.say({ type: 'key', action: 'channelUp', phase: 'repeat' });
  await flush();
  await clock.advance(200);
  app.home();
  await flush();
  expect(events.map(({ phase, heldMs }) => [phase, heldMs])).toEqual([
    ['down', 0],
    ['repeat', 300],
    ['up', 500],
  ]);
  app.dispose();
});

it('is one source with the page: the last subscriber hears what the first leaves', async () => {
  const { app, input, events, leave, page, dispose } = await setup();
  const second = vi.fn();
  input.subscribe(second);
  const event = { action: 'ok', phase: 'down', heldMs: 0, at: 1, source: 'keys' } as InputEvent;
  expect(page()(event)).toBe(true);
  expect(events).toEqual([event]);
  expect(second).not.toHaveBeenCalled();
  leave();
  expect(page()(event)).toBe(false);
  expect(second).toHaveBeenCalledTimes(1);
  input.dispose();
  app.press('channelUp');
  await flush();
  expect(second).toHaveBeenCalledTimes(1);
  expect(dispose).toHaveBeenCalledTimes(1);
});
