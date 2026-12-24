// The hooks a screen speaks to its stage with (UI-13b design; docs/briefs/UI-13b.md §3).
import { writable, type Clock } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContextProvider } from '../context.ts';
import type { AppContext } from '../types.ts';
import { createStage } from './stage-store.ts';
import type { StageControl, StageSpec } from './types.ts';
import {
  useCategoryChoices,
  useNoticeLine,
  useStage,
  useTableSlot,
  useTitleLine,
  useWall,
} from './use-stage.ts';

const clock: Clock = { now: () => 0, monotonic: () => 0, after: () => () => undefined };

/** The hooks read `stage` alone; a real context has the rest. */
const contextWith = (stage: StageControl | undefined): AppContext =>
  ({ clock, ...(stage === undefined ? {} : { stage }) }) as unknown as AppContext;

let root: HTMLElement;
let stage: StageControl;
beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
  stage = createStage({
    route: writable<StageSpec | null>({ tableTop: 678 }),
    section: writable<string | null>('home'),
  });
});
afterEach(() => {
  void act(() => render(null, root));
  root.remove();
});

const show = (children: ComponentChildren, context = contextWith(stage)): void => {
  void act(() => render(<AppContextProvider value={context}>{children}</AppContextProvider>, root));
};

const wallTitle = (): string | undefined => stage.parts.wall.get()?.title;

function Screen(props: { readonly evening: boolean }) {
  useWall({ title: 'Continue', size: 1 });
  return props.evening ? <Evening /> : null;
}

function Evening() {
  useStage({ tableTop: 376 });
  useWall({ title: 'Tonight', size: 2 });
  return null;
}

describe('the stage hooks', () => {
  it('says the screen’s words, and takes them away with the screen', () => {
    show(<Screen evening={false} />);
    expect(wallTitle()).toBe('Continue');
    show(null);
    expect(stage.parts.wall.get()).toBeNull();
  });

  it('hears a part of the screen over the screen, and the screen again when the part goes', () => {
    show(<Screen evening={false} />);
    show(<Screen evening />);
    expect([wallTitle(), stage.now.get().tableTop]).toEqual(['Tonight', 376]);
    show(<Screen evening={false} />);
    expect([wallTitle(), stage.now.get().tableTop]).toEqual(['Continue', 678]);
  });

  it('hears the part too when both appear at once (Back restores Home on its evening)', () => {
    // Layout effects run child first: a place taken there would put the screen over its part.
    show(<Screen evening />);
    expect([wallTitle(), stage.now.get().tableTop]).toEqual(['Tonight', 376]);
  });

  it('hears the new screen when one takes the place of the other in one render', () => {
    const Page = (props: { readonly title: string }): null => {
      useWall({ title: props.title, size: 1 });
      return null;
    };
    show(<Page key="1" title="A film" />);
    show(<Page key="2" title="Its series" />);
    expect(wallTitle()).toBe('Its series');
  });

  it('says a new word in the commit of the render that has it, without rendering the screen for it', () => {
    let next: (title: string) => void = () => undefined;
    const rendered = vi.fn();
    const Page = (): null => {
      const [title, setTitle] = useState('One');
      next = setTitle;
      rendered();
      useWall({ title, size: 2 });
      return null;
    };
    show(<Page />);
    rendered.mockClear();
    void act(() => next('Two'));
    expect(wallTitle()).toBe('Two');
    expect(rendered).toHaveBeenCalledTimes(1);
  });

  it('gives each part its own store, and null empties it', () => {
    const press = vi.fn();
    const Page = (props: { readonly on: boolean }): null => {
      const { on } = props;
      useCategoryChoices(on ? { heading: 'Drama', rows: [] } : null);
      useNoticeLine(on ? { icon: 'clock', text: 'Ends in 5 h', onOpen: press } : null);
      useTitleLine(on ? { title: 'Movies' } : null);
      useTableSlot(on ? { main: { id: 'play', label: 'Resume', onPress: press } } : null);
      return null;
    };
    const said = (): unknown[] => [
      stage.parts.choices.get()?.heading,
      stage.parts.notice.get()?.text,
      stage.parts.titleLine.get()?.title,
      stage.parts.slot.get()?.main?.label,
    ];
    show(<Page on />);
    expect(said()).toEqual(['Drama', 'Ends in 5 h', 'Movies', 'Resume']);
    show(<Page on={false} />);
    expect(said()).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('does nothing where the shell has no stage (a feature’s test)', () => {
    expect(() => show(<Screen evening />, contextWith(undefined))).not.toThrow();
    expect(wallTitle()).toBeUndefined();
  });
});
