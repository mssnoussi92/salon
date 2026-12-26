import { expect, it, vi } from 'vitest';
import { createFakeSalonNative } from '@salon/test-fixtures/salon-native';
import { flush, greeted } from '../page.test-support.ts';
import { createNativeLifecycle } from './index.ts';

async function setup(options?: Parameters<typeof createFakeSalonNative>[0]) {
  const { app, bridge, log } = await greeted(createFakeSalonNative(options));
  const window = new EventTarget();
  const lifecycle = createNativeLifecycle({ bridge, window, navigator: { onLine: true }, log });
  const events: string[] = [];
  lifecycle.on('hidden', () => events.push('hidden'));
  lifecycle.on('visible', () => events.push('visible'));
  return { app, bridge, window, lifecycle, events, log };
}

it('says hidden and visible once each, as the app does', async () => {
  const { app, events } = await setup();
  app.home();
  app.say({ type: 'lifecycle', state: 'hidden', playsOn: false });
  await flush();
  app.comeBack();
  await flush();
  expect(events).toEqual(['hidden', 'visible']);
});

it('stays visible while the film goes on: a small window, or sound only', async () => {
  const { app, events } = await setup({ ui: 'touch' });
  app.say({ type: 'lifecycle', state: 'small', playsOn: true });
  app.say({ type: 'lifecycle', state: 'hidden', playsOn: true });
  await flush();
  expect(events).toEqual([]);
  app.say({ type: 'lifecycle', state: 'hidden', playsOn: false });
  await flush();
  expect(events).toEqual(['hidden']);
});

it('is hidden when the page goes, and follows the connection', async () => {
  const { window, lifecycle, events } = await setup();
  window.dispatchEvent(new Event('offline'));
  expect(lifecycle.online.get()).toBe(false);
  window.dispatchEvent(new Event('online'));
  expect(lifecycle.online.get()).toBe(true);
  window.dispatchEvent(new Event('pagehide'));
  expect(events).toEqual(['hidden']);
});

it('goes on after a listener that throws, and says nothing once disposed', async () => {
  const { app, lifecycle, log } = await setup();
  const after = vi.fn();
  lifecycle.on('hidden', () => {
    throw new Error('no');
  });
  const leave = lifecycle.on('hidden', after);
  app.home();
  await flush();
  expect(after).toHaveBeenCalledTimes(1);
  expect(log.text()).toContain('a listener failed');
  app.comeBack();
  await flush();
  leave();
  lifecycle.dispose();
  app.home();
  await flush();
  expect(after).toHaveBeenCalledTimes(1);
  app.dispose();
});
