// The focus engine's Preact binding (US-11a; packages/focus/DESIGN.md §9), with the real engine.
import { writable } from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { render, type ComponentChild } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FocusProvider,
  FocusScope,
  FocusZone,
  useFocusEngine,
  useFocusIndexed,
  useFocusItem,
  useIsFocused,
  useRelayout,
  type FocusIndexedHandle,
  type FocusItemProps,
} from './focus.tsx';
import { useStore } from '../use-store.ts';

const sync = (fn: () => void): void => void act(fn);

let root: HTMLElement | undefined;
function mount(node: ComponentChild): HTMLElement {
  root ??= document.createElement('div');
  document.body.append(root);
  const into = root;
  sync(() => render(node, into));
  return into;
}
afterEach(() => {
  if (root !== undefined) sync(() => render(null, root as HTMLElement));
  root?.remove();
  root = undefined;
});

const engineFor = (): FocusEngine =>
  createFocusEngine({ dir: writable('ltr'), defer: () => undefined });
const press = (engine: FocusEngine, action: 'up' | 'down' | 'left' | 'right' | 'ok' | 'red') =>
  sync(() => void engine.handle({ action, phase: 'down', heldMs: 0, at: 0, source: 'keys' }));
const byName = (name: string): HTMLElement =>
  document.querySelector(`[data-name="${name}"]`) as HTMLElement;

function Item(props: { id: string; spec?: FocusItemProps; link?: boolean }) {
  const ref = useFocusItem(props.id, props.spec);
  return props.link === true ? (
    <a ref={ref} href="#x" data-name={props.id} />
  ) : (
    <button ref={ref} data-name={props.id} />
  );
}

describe('FocusProvider, FocusScope, FocusZone and useFocusItem', () => {
  it('register scoped IDs child-first, and the engine moves the ring and the DOM focus', () => {
    const engine = engineFor();
    const el = mount(
      <FocusProvider engine={engine}>
        <FocusScope scope="s1">
          <FocusZone id="content" layout="row" defaultChild="b" as="section" class="area">
            <Item id="a" />
            <Item id="b" />
          </FocusZone>
        </FocusScope>
      </FocusProvider>,
    );
    sync(() => engine.focus('s1'));
    expect(engine.focused.get()).toEqual({ id: 's1/b' });
    expect(document.activeElement).toBe(byName('b'));
    press(engine, 'left');
    expect(byName('a').classList.contains('is-focused')).toBe(true);
    expect(engine.snapshot('s1').memory).toContainEqual({ id: 's1/content', child: 's1/a' });
    const zone = el.querySelector('section.area');
    expect(zone?.getAttribute('data-focus-id')).toBe('s1/content');
    expect(byName('a').getAttribute('data-focus-id')).toBe('s1/a');
    // followDom finds the node through the attributes the hooks set.
    sync(() => engine.followDom(byName('b')));
    expect(engine.focused.get()).toEqual({ id: 's1/b' });
  });

  it('a re-render never re-registers, and the engine always calls the latest handlers', () => {
    const engine = engineFor();
    const register = vi.spyOn(engine, 'register');
    const view = (onAction: () => boolean) => (
      <FocusProvider engine={engine}>
        <FocusZone id="z" layout="column">
          <Item id="a" spec={{ onAction }} />
        </FocusZone>
      </FocusProvider>
    );
    const first = vi.fn(() => true);
    const second = vi.fn(() => true);
    mount(view(first));
    mount(view(second));
    expect(register).toHaveBeenCalledTimes(2);
    sync(() => engine.focus('a'));
    press(engine, 'red');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('scopes links and defaultChild, and puts a scope inside the nearest zone', () => {
    const engine = engineFor();
    mount(
      <FocusProvider engine={engine}>
        <FocusZone id="stack" layout="column">
          <FocusScope scope="s2">
            <FocusZone id="form" layout="column" defaultChild="user">
              <Item id="server" spec={{ next: { down: 'check' } }} />
              <Item id="user" />
              <Item id="check" />
            </FocusZone>
          </FocusScope>
        </FocusZone>
      </FocusProvider>,
    );
    sync(() => engine.focus('stack'));
    expect(engine.focused.get()).toEqual({ id: 's2/user' });
    sync(() => engine.focus('s2/server'));
    press(engine, 'down');
    expect(engine.focused.get()).toEqual({ id: 's2/check' });
  });

  it('unmounting unregisters: the focus is rescued, and a closing trap gives the focus back', () => {
    const engine = engineFor();
    const view = (items: readonly string[], dialog: boolean) => (
      <FocusProvider engine={engine}>
        <FocusZone id="page" layout="row">
          {items.map((id) => (
            <Item key={id} id={id} />
          ))}
        </FocusZone>
        {dialog && (
          <FocusZone id="leave" type="trap" layout="row" defaultChild="stay">
            <Item id="go" />
            <Item id="stay" />
          </FocusZone>
        )}
      </FocusProvider>
    );
    mount(view(['a', 'b'], false));
    sync(() => engine.focus('b'));
    mount(view(['a'], false));
    expect(engine.focused.get()).toEqual({ id: 'a' });
    mount(view(['a'], true));
    expect(engine.focused.get()).toEqual({ id: 'stay' }); // a zone doesn't scope; FocusScope does
    expect(document.activeElement).toBe(byName('stay'));
    mount(view(['a'], false));
    expect(engine.focused.get()).toEqual({ id: 'a' });
    expect(document.activeElement).toBe(byName('a'));
  });

  it('closing a dialog whose menu, a trap inside it, is still open gives the focus back (parent unmounts first)', () => {
    const engine = engineFor();
    const view = (dialog: boolean, menu: boolean) => (
      <FocusProvider engine={engine}>
        <FocusZone id="page" layout="row">
          <Item id="a" />
          <Item id="b" />
        </FocusZone>
        {dialog && (
          <FocusZone id="dlg" type="trap" layout="column">
            <Item id="ok" />
            {menu && (
              <FocusZone id="menu" type="trap" layout="column">
                <Item id="m1" />
              </FocusZone>
            )}
          </FocusZone>
        )}
      </FocusProvider>
    );
    mount(view(false, false));
    sync(() => engine.focus('b'));
    mount(view(true, false));
    expect(engine.focused.get()).toEqual({ id: 'ok' });
    mount(view(true, true));
    expect(engine.focused.get()).toEqual({ id: 'm1' });
    mount(view(false, false));
    expect(engine.focused.get()).toEqual({ id: 'b' });
    expect(Array.from(document.getElementsByClassName('is-focused'))).toEqual([byName('b')]);
    expect(document.activeElement).toBe(byName('b'));
  });

  it('a new ID on the same element is written to data-focus-id, so followDom finds the new node', () => {
    const engine = engineFor();
    const view = (id: string) => (
      <FocusProvider engine={engine}>
        <FocusZone id="row" layout="row">
          <Item id="first" />
          <Item id={id} />
        </FocusZone>
      </FocusProvider>
    );
    mount(view('old'));
    const element = document.querySelector('[data-focus-id="old"]');
    mount(view('new'));
    expect(element?.isConnected).toBe(true); // the same element, now named "new"
    expect(element?.getAttribute('data-focus-id')).toBe('new');
    sync(() => engine.followDom(element as HTMLElement));
    expect(engine.focused.get()).toEqual({ id: 'new' });
  });

  it('a new element for a focused item takes over the ring', () => {
    const engine = engineFor();
    const view = (link: boolean) => (
      <FocusProvider engine={engine}>
        <Item id="a" link={link} />
      </FocusProvider>
    );
    mount(view(false));
    sync(() => engine.focus('a'));
    mount(view(true));
    const anchor = byName('a');
    expect(anchor.tagName).toBe('A');
    expect(anchor.classList.contains('is-focused')).toBe(true);
  });

  it('a focused item keeps its ring when a re-render writes its class again', () => {
    const engine = engineFor();
    const selected = writable(false);
    function Tab() {
      const ref = useFocusItem('tab');
      return <button ref={ref} data-name="tab" class={useStore(selected) ? 'tab on' : 'tab'} />;
    }
    mount(
      <FocusProvider engine={engine}>
        <Tab />
        <Item id="other" />
      </FocusProvider>,
    );
    sync(() => engine.focus('tab'));
    sync(() => selected.set(true));
    expect(byName('tab').className).toBe('tab on is-focused');
    // An item without the DOM focus renders without taking it.
    sync(() => engine.focus('other'));
    sync(() => selected.set(false));
    expect(byName('tab').className).toBe('tab');
    expect(document.activeElement).toBe(byName('other'));
  });

  it('throws outside FocusProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => mount(<Item id="a" />)).toThrow(/outside FocusProvider/);
  });
});

/** A small virtual list: a window of tiles, as UI-04 renders them. */
function List(props: {
  count: number;
  from: number;
  to: number;
  columns?: number;
  handles?: FocusIndexedHandle[];
}) {
  const tiles = useRef(new Map<number, HTMLElement>());
  const spec =
    props.columns === undefined
      ? ({ id: 'list', type: 'column', count: props.count } as const)
      : ({ id: 'list', type: 'grid', count: props.count, columns: props.columns } as const);
  const handle = useFocusIndexed(spec, (index) => tiles.current.get(index) ?? null);
  props.handles?.push(handle);
  useLayoutEffect(() => handle.rendered());
  const items = [];
  for (let i = props.from; i < Math.min(props.to, props.count); i += 1) {
    items.push(
      <button
        key={i}
        tabIndex={-1}
        data-focus-index={i}
        ref={(el) => {
          if (el === null) tiles.current.delete(i);
          else tiles.current.set(i, el);
        }}
      />,
    );
  }
  return <div ref={handle.ref}>{items}</div>;
}

describe('useFocusIndexed', () => {
  it('follows count and columns, answers from the tile pool, and keeps one handle', () => {
    const engine = engineFor();
    const handles: FocusIndexedHandle[] = [];
    const view = (count: number, from: number, to: number, columns?: number) => (
      <FocusProvider engine={engine}>
        <FocusScope scope="s1">
          {columns === undefined ? (
            <List count={count} from={from} to={to} handles={handles} />
          ) : (
            <List count={count} from={from} to={to} columns={columns} handles={handles} />
          )}
        </FocusScope>
      </FocusProvider>
    );
    const el = mount(view(0, 0, 0));
    sync(() => engine.focus('s1/list', { index: 1 }));
    expect(engine.focused.get()).toBeNull(); // loading: the focus waits
    mount(view(50, 0, 10));
    expect(engine.focused.get()).toEqual({ id: 's1/list', index: 1 });
    const tile = el.querySelector('[data-focus-index="1"]');
    expect(tile?.classList.contains('is-focused')).toBe(true);
    expect(el.querySelector('[data-focus-id="s1/list"]')).not.toBeNull();
    press(engine, 'down');
    mount(view(50, 0, 10));
    expect(el.querySelector('[data-focus-index="2"]')?.classList.contains('is-focused')).toBe(true);
    expect(new Set(handles).size).toBe(1);
    const [handle] = handles;
    sync(() => handle?.update({ count: 1 }));
    expect(engine.focused.get()).toEqual({ id: 's1/list', index: 0 });
    // The type changes: a grid now (re-registered), and its columns follow the prop.
    mount(view(50, 0, 20, 5));
    sync(() => engine.focus('s1/list', { index: 3 }));
    press(engine, 'down');
    expect(engine.focused.get()).toEqual({ id: 's1/list', index: 8 });
    mount(view(50, 0, 20, 10));
    press(engine, 'down');
    expect(engine.focused.get()).toEqual({ id: 's1/list', index: 18 });
  });

  it('a new scope on the same container is written to data-focus-id, so followDom finds its tiles', () => {
    const engine = engineFor();
    const view = (scope: string) => (
      <FocusProvider engine={engine}>
        <FocusScope scope={scope}>
          <List count={5} from={0} to={5} />
        </FocusScope>
      </FocusProvider>
    );
    const el = mount(view('s1'));
    const container = el.querySelector('[data-focus-id="s1/list"]');
    mount(view('s2'));
    expect(container?.isConnected).toBe(true);
    expect(container?.getAttribute('data-focus-id')).toBe('s2/list');
    sync(() => engine.followDom(el.querySelector('[data-focus-index="3"]') as HTMLElement));
    expect(engine.focused.get()).toEqual({ id: 's2/list', index: 3 });
  });
});

describe('useIsFocused, useFocusEngine and useRelayout', () => {
  it('useIsFocused renders only the subscriber whose answer changed', () => {
    const engine = engineFor();
    const renders = vi.fn();
    function Tab() {
      renders();
      const ref = useFocusItem('tab');
      return <button ref={ref} data-name="tab" data-focused={String(useIsFocused('tab'))} />;
    }
    mount(
      <FocusProvider engine={engine}>
        <FocusScope scope="s1">
          <FocusZone id="row" layout="row">
            <Tab />
            <Item id="other" />
            <Item id="third" />
          </FocusZone>
        </FocusScope>
      </FocusProvider>,
    );
    const before = renders.mock.calls.length;
    sync(() => engine.focus('s1/other'));
    press(engine, 'right');
    expect(renders.mock.calls.length).toBe(before);
    press(engine, 'left');
    press(engine, 'left');
    expect(byName('tab').getAttribute('data-focused')).toBe('true');
    expect(renders.mock.calls.length).toBe(before + 1);
  });

  it('useFocusEngine scopes local IDs; useRelayout measures again when its deps change, not on mount', () => {
    const engine = engineFor();
    const relayout = vi.spyOn(engine, 'relayout');
    let scoped: ((id: string) => string) | undefined;
    function Form(props: { error: boolean }) {
      scoped = useFocusEngine().scoped;
      useRelayout('form', [props.error]);
      return null;
    }
    const view = (error: boolean) => (
      <FocusProvider engine={engine}>
        <FocusScope scope="s2">
          <Form error={error} />
        </FocusScope>
      </FocusProvider>
    );
    mount(view(false));
    expect(relayout).not.toHaveBeenCalled();
    mount(view(false));
    expect(relayout).not.toHaveBeenCalled();
    mount(view(true));
    expect(relayout).toHaveBeenCalledWith('s2/form');
    expect(scoped?.('grid')).toBe('s2/grid');
  });
});
