import { writable } from '@salon/core/app';
import type { ReadableStore } from '@salon/core/ports';
import { render, type ComponentChild } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './use-store.ts';

/** Runs `fn` and flushes Preact's renders and effects; synchronous for a synchronous `fn`. */
const sync = (fn: () => void): void => void act(fn);

let root: HTMLElement | undefined;
function mount(node: ComponentChild): HTMLElement {
  root = document.createElement('div');
  sync(() => render(node, root as HTMLElement));
  return root;
}
afterEach(() => {
  if (root !== undefined) sync(() => render(null, root as HTMLElement));
  root = undefined;
});

function Show({ store, renders }: { store: ReadableStore<string>; renders?: () => void }) {
  renders?.();
  return <p>{useStore(store)}</p>;
}

describe('useStore', () => {
  it('renders the current value and again on every change', () => {
    const store = writable('a');
    const el = mount(<Show store={store} />);
    expect(el.textContent).toBe('a');
    sync(() => store.set('b'));
    expect(el.textContent).toBe('b');
  });

  it('catches a change between the render and the subscription', () => {
    const inner = writable('before');
    // The value changes as the hook subscribes, after it has rendered "before".
    const racing: ReadableStore<string> = {
      get: () => inner.get(),
      subscribe(listener) {
        inner.set('after');
        return inner.subscribe(listener);
      },
    };
    const el = mount(<Show store={racing} />);
    expect(el.textContent).toBe('after');
  });

  it('does not render again for a notification that brings nothing new', () => {
    let notify: () => void = () => undefined;
    const quiet: ReadableStore<string> = {
      get: () => 'same',
      subscribe(listener) {
        notify = () => listener('same');
        return () => undefined;
      },
    };
    const renders = vi.fn();
    mount(<Show store={quiet} renders={renders} />);
    const before = renders.mock.calls.length;
    sync(() => notify());
    expect(renders).toHaveBeenCalledTimes(before);
  });

  it('follows a new store from the render that passes it, and drops the old one', () => {
    const first = writable('first');
    const second = writable('second');
    const el = mount(<Show store={first} />);
    sync(() => render(<Show store={second} />, el));
    expect(el.textContent).toBe('second');
    const renders = vi.fn();
    sync(() => render(<Show store={second} renders={renders} />, el));
    renders.mockClear();
    sync(() => first.set('ignored'));
    expect(renders).not.toHaveBeenCalled();
    sync(() => second.set('next'));
    expect(el.textContent).toBe('next');
  });

  it('unsubscribes when the view unmounts', () => {
    const store = writable('a');
    const stop = vi.fn();
    const watched: ReadableStore<string> = {
      get: () => store.get(),
      subscribe(listener) {
        const off = store.subscribe(listener);
        return () => {
          stop();
          off();
        };
      },
    };
    const el = mount(<Show store={watched} />);
    sync(() => render(null, el));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
