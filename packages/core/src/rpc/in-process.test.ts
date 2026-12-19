import { describe, expect, it, vi } from 'vitest';
import { fail } from '../domain/index.ts';
import { createInProcessChannel } from './in-process.ts';
import type { RpcMessageEvent } from './protocol.ts';

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function received(): { readonly data: unknown[]; readonly listener: (e: RpcMessageEvent) => void } {
  const data: unknown[] = [];
  return { data, listener: (event) => data.push(event.data) };
}

class Thing {
  readonly n = 1;
}

describe('createInProcessChannel', () => {
  it('delivers later, in order, to the other port only', async () => {
    const { port1, port2 } = createInProcessChannel();
    const at1 = received();
    const at2 = received();
    port1.addEventListener('message', at1.listener);
    port2.addEventListener('message', at2.listener);
    port1.postMessage('a');
    port1.postMessage('b');
    port2.postMessage('c');
    expect(at2.data).toEqual([]);
    await flush();
    expect(at2.data).toEqual(['a', 'b']);
    expect(at1.data).toEqual(['c']);
  });

  it('copies every message, nested arrays, objects, maps and sets included', async () => {
    const { port1, port2 } = createInProcessChannel();
    const at2 = received();
    port2.addEventListener('message', at2.listener);
    const inner = { list: [1, { deep: true }] };
    const message = {
      inner,
      map: new Map([['k', inner]]),
      set: new Set([inner]),
      bare: Object.assign(Object.create(null) as object, { x: 1 }),
      nothing: undefined,
    };
    port1.postMessage(message);
    inner.list.push(2);
    await flush();
    const copy = at2.data[0] as typeof message;
    expect(copy.inner).toEqual({ list: [1, { deep: true }] });
    expect(copy.inner).not.toBe(inner);
    expect(copy.map.get('k')).toEqual({ list: [1, { deep: true }] });
    expect([...copy.set][0]).not.toBe(inner);
    expect(copy.bare).toEqual({ x: 1 });
    expect('nothing' in copy).toBe(true);
  });

  it.each([
    ['a function', () => undefined],
    ['a symbol', Symbol('s')],
    ['an Error', new Error('boom')],
    ['an AppFailure', fail('UNKNOWN', 'play')],
    ['an AbortSignal', new AbortController().signal],
    ['a class instance', new Thing()],
    ['a nested function', { list: [{ f: () => undefined }] }],
  ])('refuses %s at postMessage, as a worker port would', (_name, value) => {
    const { port1, port2 } = createInProcessChannel();
    const listener = vi.fn();
    port2.addEventListener('message', listener);
    expect(() => port1.postMessage(value)).toThrow(TypeError);
  });

  it('delivers nothing to a listener removed before delivery', async () => {
    const { port1, port2 } = createInProcessChannel();
    const kept = received();
    const removed = received();
    port2.addEventListener('message', kept.listener);
    port2.addEventListener('message', removed.listener);
    port1.postMessage(1);
    port2.removeEventListener('message', removed.listener);
    await flush();
    expect(kept.data).toEqual([1]);
    expect(removed.data).toEqual([]);
  });
});
