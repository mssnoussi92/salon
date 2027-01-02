// Dialog, Sheet and SeekBar (UI-02b; 05 §4.11.1, §4.16, §5.2 row 2, §7.3, §8.1, §8.2), with the
// real focus engine: a trap enters on its safe default, keeps the focus, and gives it back. The
// seek bar's buffered range and pointer are US-42's.
import type { VNode } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './button.tsx';
import { Dialog, Sheet } from './overlays.tsx';
import styles from './overlays.module.css';
import { SeekBar, type SeekBarProps } from './seek-bar.tsx';
import seekStyles from './seek-bar.module.css';
import spinnerStyles from './spinner.module.css';
import { byClass, cls, kit, type Kit, sync, unmountKits } from './test-support.tsx';

let k: Kit;
afterEach(unmountKits);

describe('Dialog', () => {
  const dialog = (onLeave = vi.fn(), onStay = vi.fn()) => (
    <Dialog
      id="leave"
      titleId="leave-title"
      title="Leave the player?"
      actions={[
        { id: 'go', label: 'Leave', variant: 'destructive', onPress: onLeave },
        { id: 'stay', label: 'Stay', onPress: onStay },
      ]}
      safe="stay"
    >
      <p>The stream stops.</p>
    </Dialog>
  );

  it('enters on the safe default, never on the destructive action, and keeps the focus inside', () => {
    k = kit();
    const onLeave = vi.fn();
    const onStay = vi.fn();
    k.show(<Button id="opener" label="Open" />);
    k.focus('opener');
    k.show(
      <>
        <Button id="opener" label="Open" />
        {dialog(onLeave, onStay)}
      </>,
    );
    expect(k.focused()).toBe('stay');
    expect(k.item('stay').hasAttribute('data-autofocus')).toBe(true);
    expect(k.item('go').hasAttribute('data-autofocus')).toBe(false);
    // The order of 05 §4.16 stays; the arrows never leave the trap.
    expect(
      Array.from(k.item('leave.actions').querySelectorAll('button')).map((b) => b.textContent),
    ).toEqual(['Leave', 'Stay']);
    k.press('up');
    k.press('down');
    expect(k.focused()).toBe('stay');
    k.press('left');
    expect(k.focused()).toBe('go');
    k.press('ok');
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onStay).not.toHaveBeenCalled();
  });

  it('closing it gives the focus back to the opener', () => {
    k = kit();
    k.show(<Button id="opener" label="Open" />);
    k.focus('opener');
    k.show(
      <>
        <Button id="opener" label="Open" />
        {dialog()}
      </>,
    );
    expect(k.focused()).toBe('stay');
    k.show(<Button id="opener" label="Open" />);
    expect(k.focused()).toBe('opener');
  });

  it('its title has the ID the shell gives to aria-labelledby; the words follow', () => {
    k = kit();
    k.show(dialog());
    const panel = k.item('leave');
    expect(panel.classList.contains(cls(styles, 'dialog'))).toBe(true);
    expect(panel.querySelector('h2')?.id).toBe('leave-title');
    expect(byClass(panel, styles, 'body')?.textContent).toBe('The stream stops.');
  });

  it('without a safe action named, the first action is the default', () => {
    k = kit();
    k.show(
      <Dialog
        id="d"
        titleId="d-title"
        title="Saved"
        actions={[{ id: 'ok', label: 'OK', onPress: () => undefined }]}
      />,
    );
    expect(k.focused()).toBe('ok');
    expect(byClass(k.item('d'), styles, 'body')).toBeNull();
  });
});

describe('Sheet', () => {
  it('a title with ✕ at its end (entered first), no handle; ✕ closes', () => {
    k = kit();
    const onClose = vi.fn();
    k.show(
      <Sheet id="sort" titleId="sort-title" title="Sort" onClose={onClose}>
        <Button id="az" label="A–Z" />
      </Sheet>,
    );
    const sheet = k.item('sort');
    expect(sheet.querySelector('h2')?.id).toBe('sort-title');
    // Nothing else in the sheet's head (05 §2.16: "no handle is drawn").
    const head = byClass(sheet, styles, 'grab');
    expect([...(head?.children ?? [])].map((el) => el.localName)).toEqual(['h2', 'button']);
    expect(k.focused()).toBe('sort.close');
    expect(k.item('sort.close').getAttribute('aria-label')).toBe('Close');
    k.press('ok');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('enters on the chosen option when told', () => {
    k = kit('fr');
    k.show(
      <Sheet id="sort" titleId="sort-title" title="Tri" onClose={() => undefined} defaultChild="az">
        <Button id="az" label="A–Z" />
      </Sheet>,
    );
    expect(k.focused()).toBe('az');
    expect(k.item('sort.close').getAttribute('aria-label')).toBe('Fermer');
  });

  it('a key after its title, before the ✕, and one under what scrolls (the filters, 05 §4.7.1)', () => {
    k = kit();
    k.show(
      <Sheet
        id="sort"
        titleId="sort-title"
        title="Filters"
        onClose={() => undefined}
        aside={<Button id="clear" label="Clear" />}
        foot={<Button id="see" label="See the films" />}
      >
        <Button id="az" label="A–Z" />
      </Sheet>,
    );
    const sheet = k.item('sort');
    const keys = [...sheet.querySelectorAll('button')];
    expect(keys).toEqual(['clear', 'sort.close', 'az', 'see'].map((id) => k.item(id)));
    expect(byClass(sheet, styles, 'sheetBody')?.querySelectorAll('button')).toHaveLength(1);
    expect(k.focused()).toBe('sort.close');
  });

  it('more under the foot is marked until one has scrolled to the end; without a foot nothing is', () => {
    k = kit();
    const view = (foot?: VNode) => (
      <Sheet
        id="sort"
        titleId="sort-title"
        title="Filters"
        onClose={() => undefined}
        {...(foot && { foot })}
      >
        <Button id="az" label="A–Z" />
      </Sheet>
    );
    const body = (): HTMLElement => byClass(k.item('sort'), styles, 'sheetBody') as HTMLElement;
    const goTo = (top: number): void => {
      body().scrollTop = top;
      sync(() => body().dispatchEvent(new Event('scroll')));
    };
    k.show(view(<Button id="see" label="See the films" />));
    expect(body().hasAttribute('data-more')).toBe(false);
    Object.defineProperty(body(), 'clientHeight', { value: 200 });
    Object.defineProperty(body(), 'scrollHeight', { value: 500 });
    sync(() => window.dispatchEvent(new Event('resize')));
    expect(body().hasAttribute('data-more')).toBe(true);
    goTo(120);
    expect(body().hasAttribute('data-more')).toBe(true);
    goTo(300);
    expect(body().hasAttribute('data-more')).toBe(false);
    k.show(view());
    goTo(0);
    expect(body().hasAttribute('data-more')).toBe(false);
  });

  describe('dragged down by its title (UI-06a; 05 §2.16)', () => {
    /** A 400 px sheet: a quarter is 100 px, under the 120 px cap. */
    const open = () => {
      k = kit();
      const onClose = vi.fn();
      k.show(
        <Sheet id="sort" titleId="sort-title" title="Sort" onClose={onClose}>
          <Button id="az" label="A–Z" />
        </Sheet>,
      );
      const sheet = k.item('sort');
      Object.defineProperty(sheet, 'offsetHeight', { value: 400 });
      const title = byClass(sheet, styles, 'grab') as HTMLElement;
      return { sheet, title, onClose };
    };
    const pointer = (target: Element, type: string, y: number, at: number) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientY: y,
      });
      Object.defineProperty(event, 'timeStamp', { value: at });
      sync(() => target.dispatchEvent(event));
    };

    it('follows the finger; past a quarter of its height it closes', () => {
      const { sheet, title, onClose } = open();
      pointer(title, 'pointerdown', 500, 0);
      pointer(title, 'pointermove', 560, 200);
      expect(sheet.style.transform).toBe('translateY(60px)');
      pointer(title, 'pointermove', 620, 400);
      pointer(title, 'pointerup', 620, 600);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('a short, slow drag settles back; a quick flick closes', () => {
      const { sheet, title, onClose } = open();
      pointer(title, 'pointerdown', 500, 0);
      pointer(title, 'pointermove', 540, 400);
      pointer(title, 'pointerup', 540, 800);
      expect(onClose).not.toHaveBeenCalled();
      expect(sheet.style.transform).toBe('');
      pointer(title, 'pointerdown', 500, 1000);
      pointer(title, 'pointermove', 540, 1040);
      pointer(title, 'pointerup', 540, 1050);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('a press on ✕ stays the ✕’s, and a cancelled drag never closes', () => {
      const { sheet, title, onClose } = open();
      const close = k.item('sort.close');
      pointer(close, 'pointerdown', 500, 0);
      pointer(close, 'pointermove', 700, 100);
      expect(sheet.style.transform).toBe('');
      pointer(close, 'pointerup', 700, 200);
      expect(onClose).not.toHaveBeenCalled();
      pointer(title, 'pointerdown', 500, 1000);
      pointer(title, 'pointermove', 700, 1100);
      pointer(title, 'pointercancel', 700, 1200);
      expect(onClose).not.toHaveBeenCalled();
      expect(sheet.style.transform).toBe('');
    });
  });
});

describe('SeekBar', () => {
  const bar = (props: Partial<SeekBarProps> = {}) => (
    <SeekBar
      id="seek"
      label="Position"
      position={2530}
      duration={6720}
      valueText="42 minutes 10 seconds of 1 hour 52 minutes"
      timeLabel="42:10"
      {...props}
    />
  );

  it('a slider with its value in words; the track runs left to right; the fill and the thumb', () => {
    k = kit();
    k.show(bar());
    const slider = k.item('seek');
    expect(slider.getAttribute('role')).toBe('slider');
    expect(slider.getAttribute('aria-label')).toBe('Position');
    expect(slider.getAttribute('aria-valuemin')).toBe('0');
    expect(slider.getAttribute('aria-valuemax')).toBe('6720');
    expect(slider.getAttribute('aria-valuenow')).toBe('2530');
    expect(slider.getAttribute('aria-valuetext')).toBe(
      '42 minutes 10 seconds of 1 hour 52 minutes',
    );
    expect(byClass(slider, seekStyles, 'track')?.getAttribute('dir')).toBe('ltr');
    const part = 2530 / 6720;
    expect(byClass(slider, seekStyles, 'fill')?.style.transform).toBe(`scaleX(${part})`);
    expect(byClass(slider, seekStyles, 'thumbLane')?.style.transform).toBe(
      `translateX(${part * 100}%)`,
    );
    expect(byClass(slider, seekStyles, 'time')?.textContent).toBe('42:10');
  });

  it("focused: the engine's ring; the player handles Left and Right through onAction", () => {
    k = kit();
    const onAction = vi.fn(() => true);
    k.show(bar({ focus: { onAction } }));
    k.focus('seek');
    expect(k.item('seek').classList.contains('is-focused')).toBe(true);
    expect(k.press('right')).toBe(true);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('buffering: busy, with the marker', () => {
    k = kit();
    k.show(bar({ buffering: true }));
    expect(k.item('seek').getAttribute('aria-busy')).toBe('true');
    expect(byClass(k.item('seek'), spinnerStyles, 'spinner')).not.toBeNull();
  });

  it('an unknown length draws an empty bar', () => {
    k = kit();
    k.show(bar({ duration: 0 }));
    expect(byClass(k.item('seek'), seekStyles, 'fill')?.style.transform).toBe('scaleX(0)');
    expect(k.item('seek').getAttribute('aria-valuenow')).toBe('0');
  });

  it('the buffered range under the played part (US-42); none drawn when nothing is buffered', () => {
    k = kit();
    k.show(bar({ buffered: 3360 }));
    expect(byClass(k.item('seek'), seekStyles, 'buffered')?.style.transform).toBe('scaleX(0.5)');
    k.show(bar({ buffered: 0 }));
    expect(byClass(k.item('seek'), seekStyles, 'buffered')).toBeNull();
  });

  describe('the pointer on the track (US-42 AC3)', () => {
    const press = (target: Element, type: string, init: PointerEventInit) =>
      sync(() =>
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init })),
      );
    const scrubbable = (onScrub: NonNullable<SeekBarProps['onScrub']>) => {
      k = kit();
      k.show(bar({ onScrub }));
      const slider = k.item('seek');
      const track = byClass(slider, seekStyles, 'track');
      if (track === null) throw new Error('no track');
      track.getBoundingClientRect = () => ({ left: 100, width: 600 }) as DOMRect;
      const capture = vi.fn<(pointerId: number) => void>();
      slider.setPointerCapture = capture;
      const flat = () => {
        track.getBoundingClientRect = () => ({ left: 0, width: 0 }) as DOMRect;
      };
      return { slider, capture, flat };
    };

    it('reports the time under it while it moves and when it lifts, captured to the bar', () => {
      const onScrub = vi.fn();
      const { slider, capture } = scrubbable(onScrub);
      expect(slider.classList.contains(cls(seekStyles, 'scrub'))).toBe(true);
      press(slider, 'pointerdown', { pointerId: 2, clientX: 400 });
      expect(capture).toHaveBeenCalledWith(2);
      press(slider, 'pointermove', { pointerId: 2, clientX: 1000 });
      // Another finger, or a move with nothing pressed, is not this drag.
      press(slider, 'pointermove', { pointerId: 3, clientX: 200 });
      press(slider, 'pointerup', { pointerId: 3, clientX: 200 });
      press(slider, 'pointerup', { pointerId: 2, clientX: 0 });
      press(slider, 'pointermove', { pointerId: 2, clientX: 300 });
      expect(onScrub.mock.calls).toEqual([
        [3360, 'move'],
        [6720, 'move'],
        [0, 'end'],
      ]);
    });

    it('a drag the system takes away is no lift; a secondary button does nothing', () => {
      const onScrub = vi.fn();
      const { slider } = scrubbable(onScrub);
      press(slider, 'pointerdown', { pointerId: 2, clientX: 100, button: 2 });
      expect(onScrub).not.toHaveBeenCalled();
      press(slider, 'pointerdown', { pointerId: 2, clientX: 160 });
      press(slider, 'pointercancel', { pointerId: 2, clientX: 160 });
      expect(onScrub.mock.calls).toEqual([
        [672, 'move'],
        [0, 'cancel'],
      ]);
    });

    it('a second finger on it, or its capture lost, is no lift either', () => {
      const onScrub = vi.fn<NonNullable<SeekBarProps['onScrub']>>();
      const { slider } = scrubbable(onScrub);
      press(slider, 'pointerdown', { pointerId: 2, clientX: 160 });
      press(slider, 'pointerdown', { pointerId: 3, clientX: 400 });
      press(slider, 'pointermove', { pointerId: 3, clientX: 500 });
      press(slider, 'pointerup', { pointerId: 2, clientX: 160 });
      expect(onScrub.mock.calls.map(([, phase]) => phase)).toEqual(['move', 'cancel']);
      onScrub.mockClear();
      press(slider, 'pointerdown', { pointerId: 4, clientX: 160 });
      press(slider, 'lostpointercapture', { pointerId: 4, clientX: 160 });
      press(slider, 'pointerup', { pointerId: 4, clientX: 160 });
      expect(onScrub.mock.calls.map(([, phase]) => phase)).toEqual(['move', 'cancel']);
    });

    it('a bar that goes with a finger on it lets go of the time', () => {
      const onScrub = vi.fn<NonNullable<SeekBarProps['onScrub']>>();
      const { slider } = scrubbable(onScrub);
      press(slider, 'pointerdown', { pointerId: 2, clientX: 400 });
      k.show(null);
      expect(onScrub.mock.lastCall?.[1]).toBe('cancel');
      // The finger is still the old bar's.
      onScrub.mockClear();
      press(slider, 'pointermove', { pointerId: 2, clientX: 500 });
      press(slider, 'pointerup', { pointerId: 2, clientX: 500 });
      expect(onScrub).not.toHaveBeenCalled();
    });

    it('a track without a width, or a film without a length, never gives a time', () => {
      const onScrub = vi.fn<NonNullable<SeekBarProps['onScrub']>>();
      const phases = () => onScrub.mock.calls.map(([, phase]) => phase);
      const { slider, flat } = scrubbable(onScrub);
      press(slider, 'pointerdown', { pointerId: 2, clientX: 400 });
      flat();
      press(slider, 'pointermove', { pointerId: 2, clientX: 500 });
      press(slider, 'pointerup', { pointerId: 2, clientX: 500 });
      expect(phases()).toEqual(['move', 'cancel']);
      onScrub.mockClear();
      press(slider, 'pointerdown', { pointerId: 3, clientX: 400 });
      press(slider, 'pointerup', { pointerId: 3, clientX: 400 });
      expect(onScrub).not.toHaveBeenCalled();
      const other = scrubbable(onScrub);
      press(other.slider, 'pointerdown', { pointerId: 4, clientX: 400 });
      k.show(bar({ onScrub, duration: 0 }));
      press(other.slider, 'pointerup', { pointerId: 4, clientX: 400 });
      expect(phases()).toEqual(['move', 'cancel']);
    });

    it('without onScrub, or with no length, the bar takes no pointer', () => {
      k = kit();
      k.show(bar());
      expect(k.item('seek').classList.contains(cls(seekStyles, 'scrub'))).toBe(false);
      const onScrub = vi.fn();
      k.show(bar({ onScrub, duration: 0 }));
      press(k.item('seek'), 'pointerdown', { pointerId: 1, clientX: 10 });
      expect(onScrub).not.toHaveBeenCalled();
    });
  });
});
