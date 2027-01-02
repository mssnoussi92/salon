// The DOM side of the perf log (CORE-14): the image pipeline's hook and Home's first frame, in
// happy-dom with stand-ins for the pipeline, the focus keeper and the frame.
import type { PerfSpan } from '@salon/core/app';
import { createImagePipeline, type FocusKeeper, type ImagePipeline } from '@salon/ui';
import { describe, expect, it, vi } from 'vitest';
import { homeReadyKeeper, watchImages } from './diagnostics.ts';

function pipeline() {
  const cancels: string[] = [];
  const release = vi.fn();
  const inner: ImagePipeline = {
    urlFor: (src, use) => `${src}#${use}`,
    failed: (url) => url === 'gone.png',
    load: (_img, url) => () => {
      cancels.push(url);
    },
    hold: () => release,
  };
  return { inner, cancels, release };
}

describe('watchImages', () => {
  it('tells each image shown, once; a cancelled load tells nothing; the rest is the pipeline’s', () => {
    const { inner, cancels, release } = pipeline();
    const shown = vi.fn();
    const images = watchImages(inner, shown);
    expect(images.hold()).toBe(release);
    expect(images.urlFor('poster.jpg', 'poster')).toBe('poster.jpg#poster');
    expect(images.failed('gone.png')).toBe(true);

    const first = document.createElement('img');
    images.load(first, 'a.png');
    first.dispatchEvent(new Event('load'));
    first.dispatchEvent(new Event('load'));
    expect(shown).toHaveBeenCalledTimes(1);

    const second = document.createElement('img');
    const cancel = images.load(second, 'b.png');
    cancel();
    second.dispatchEvent(new Event('load'));
    expect(shown).toHaveBeenCalledTimes(1);
    expect(cancels).toEqual(['b.png']);

    // An error is no image shown.
    const third = document.createElement('img');
    images.load(third, 'c.png');
    third.dispatchEvent(new Event('error'));
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe('watchImages and a failed load', () => {
  it('the slot is told, through the wrapper: it draws its ornament or its initials (US-30 AC2)', () => {
    const inner = createImagePipeline();
    const failed = vi.fn();
    const img = document.createElement('img');
    watchImages(inner, vi.fn()).load(img, 'http://provider.example:8080/gone.png', failed);
    img.dispatchEvent(new Event('error'));
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe('homeReadyKeeper', () => {
  function keeper(): FocusKeeper & { readonly calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      save: (scope) => {
        calls.push(`save ${String(scope)}`);
        return 'saved';
      },
      restore: (saved) => {
        calls.push(`restore ${String(saved)}`);
        return true;
      },
      enter: (container) => {
        calls.push(`enter ${container.id}`);
      },
      forget: (scope) => {
        calls.push(`forget ${scope}`);
      },
    };
  }

  function setup(atHome: boolean, inner = keeper(), shown?: () => void) {
    const spans: PerfSpan[] = [];
    const frames: (() => void)[] = [];
    let now = 0;
    const wrapped = homeReadyKeeper(inner, {
      atHome,
      clock: { monotonic: () => now },
      frame: (fn) => frames.push(fn),
      diagnostics: { recordSpan: (span) => spans.push(span) },
      ...(shown === undefined ? {} : { shown }),
    });
    const container = document.createElement('div');
    container.id = 'home';
    return {
      inner,
      wrapped,
      spans,
      container,
      /** The next frame comes at `at`. */
      paint(at: number) {
        now = at;
        for (const fn of frames.splice(0)) fn();
      },
    };
  }

  it('the first screen focused, when it is Home, ends home-ready at the next frame, once', () => {
    const t = setup(true);
    t.wrapped.enter(t.container);
    expect(t.spans).toEqual([]);
    t.paint(1_850);
    t.wrapped.enter(t.container);
    t.paint(2_500);
    expect(t.spans).toEqual([{ type: 'home-ready', start: 0, end: 1_850 }]);
    expect(t.inner.calls).toEqual(['enter home', 'enter home']);
  });

  it('records nothing when the app starts at the login; passes everything on', () => {
    const t = setup(false);
    t.wrapped.enter(t.container);
    t.paint(900);
    expect(t.spans).toEqual([]);
    expect(t.wrapped.save('home')).toBe('saved');
    expect(t.wrapped.restore('saved')).toBe(true);
    t.wrapped.forget?.('home');
    expect(t.inner.calls).toEqual(['enter home', 'save home', 'restore saved', 'forget home']);
  });

  it.each([true, false])(
    'says at the next frame that the first screen is there, once; at Home: %s (CHORE-BUDGET-3)',
    (atHome) => {
      const shown = vi.fn();
      const t = setup(atHome, keeper(), shown);
      t.wrapped.enter(t.container);
      expect(shown).not.toHaveBeenCalled();
      t.paint(900);
      t.wrapped.enter(t.container);
      t.paint(1_500);
      expect(shown).toHaveBeenCalledTimes(1);
      expect(t.spans).toHaveLength(atHome ? 1 : 0);
    },
  );

  it('has no forget when the keeper has none', () => {
    const calls: string[] = [];
    const t = setup(true, {
      calls,
      save: () => undefined,
      restore: () => false,
      enter: () => undefined,
    });
    expect('forget' in t.wrapped).toBe(false);
  });
});
