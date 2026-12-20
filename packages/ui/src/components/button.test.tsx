// Button, ToggleButton and the pressed look for the keys (UI-02b; 05 §2.8, §8.1 rows Button and
// ToggleButton), with the real focus engine: OK clicks the focused control.
import type { InputEvent } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../styles/index.ts';
import styles from './button.module.css';
import { Button, ToggleButton } from './button.tsx';
import { createPressFeedback, PRESSED_ATTRIBUTE } from './press-feedback.ts';
import spinnerStyles from './spinner.module.css';
import { byClass, cls, kit, sync, type Kit, unmountKits } from './test-support.tsx';

let k: Kit;
afterEach(unmountKits);

const iconOf = (element: Element): string | null | undefined =>
  element.querySelector('use')?.getAttribute('href')?.split('#')[1];

describe('Button', () => {
  it('default: a secondary button with its label, the ring, the white fill and the press look', () => {
    k = kit();
    k.show(<Button id="ok" label="Continue" />);
    const button = k.item('ok');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.textContent).toBe('Continue');
    for (const name of [
      cls(styles, 'button'),
      cls(styles, 'secondary'),
      FOCUS_RING_CLASSES.ring,
      FOCUS_RING_CLASSES.fill,
      INTERACTION_CLASSES.control,
    ]) {
      expect(button.classList.contains(name)).toBe(true);
    }
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.hasAttribute('aria-busy')).toBe(false);
  });

  it.each(['primary', 'ghost', 'destructive'] as const)('the %s variant', (variant) => {
    k = kit();
    k.show(<Button id="b" label="Go" variant={variant} />);
    expect(k.item('b').classList.contains(cls(styles, variant))).toBe(true);
  });

  it('focused: the engine rings it and gives it the DOM focus; OK presses it once', () => {
    k = kit();
    const onPress = vi.fn();
    k.show(<Button id="b" label="Go" onPress={onPress} />);
    k.focus('b');
    expect(k.item('b').classList.contains('is-focused')).toBe(true);
    expect(document.activeElement).toBe(k.item('b'));
    expect(k.press('ok')).toBe(true);
    expect(k.press('ok', 'up')).toBe(true);
    expect(onPress).toHaveBeenCalledTimes(1);
    // The pointer and touch press it through the same click.
    sync(() => k.item('b').click());
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('disabled: stays focusable on TV, OK and clicks do nothing, and the reason is shown', () => {
    k = kit();
    const onPress = vi.fn();
    k.show(
      <>
        <Button id="a" label="Back" />
        <Button id="b" label="Check" disabled reason="Add a username first" onPress={onPress} />
      </>,
    );
    k.focus('a');
    k.press('down');
    expect(k.focused()).toBe('b');
    const button = k.item('b');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    k.press('ok');
    sync(() => button.click());
    expect(onPress).not.toHaveBeenCalled();
    const hint = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('Add a username first');
    expect(hint?.id).toBe('k/b-reason');
  });

  it('disabled without a reason has no hint and no description', () => {
    k = kit();
    k.show(<Button id="b" label="Check" disabled />);
    expect(k.item('b').hasAttribute('aria-describedby')).toBe(false);
    expect(k.host.querySelector('p')).toBeNull();
  });

  it('loading: the label stays, aria-busy, a spinner delayed by 500 ms, presses do nothing', () => {
    k = kit();
    const onPress = vi.fn();
    k.show(<Button id="b" label="Check" loading onPress={onPress} />);
    const button = k.item('b');
    expect(button.textContent).toBe('Check');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.classList.contains(cls(styles, 'loading'))).toBe(true);
    const spinner = byClass(button, spinnerStyles, 'spinner');
    expect(spinner?.classList.contains(cls(spinnerStyles, 'delayed'))).toBe(true);
    expect(spinner?.classList.contains(cls(styles, 'edgeSpinner'))).toBe(true);
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    k.focus('b');
    k.press('ok');
    expect(onPress).not.toHaveBeenCalled();
  });

  it('loading with an icon: the spinner sits over the icon, which hides after 500 ms', () => {
    k = kit();
    k.show(<Button id="b" label="Retry" icon="refresh" loading />);
    const slot = byClass(k.item('b'), styles, 'iconSlot');
    expect(iconOf(slot as Element)).toBe('refresh');
    expect(byClass(slot as Element, styles, 'iconSpinner')).not.toBeNull();
  });

  it('icon only: the label is the accessible name and no word shows', () => {
    k = kit();
    k.show(<Button id="b" label="Close" icon="close" iconOnly />);
    const button = k.item('b');
    expect(button.getAttribute('aria-label')).toBe('Close');
    expect(button.textContent).toBe('');
    expect(button.classList.contains(cls(styles, 'iconOnly'))).toBe(true);
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('icon only on touch: the word stays in the DOM, hidden by the touch stylesheet', () => {
    k = kit();
    k.show(<Button id="b" label="Move up" icon="move-up" iconOnly="touch" />);
    const button = k.item('b');
    expect(button.hasAttribute('aria-label')).toBe(false);
    expect(byClass(button, styles, 'touchHidden')?.textContent).toBe('Move up');
  });

  it('‹ Back, a ghost with the back arrow, lines its arrow up with the page on touch (UI-06b)', () => {
    k = kit();
    k.show(
      <>
        <Button id="back" label="Back" icon="back" variant="ghost" />
        <Button id="close" label="Back" icon="back" variant="ghost" iconOnly />
        <Button id="other" label="Back" icon="back" />
      </>,
    );
    const back = cls(styles, 'back');
    expect(k.item('back').classList.contains(back)).toBe(true);
    // A square icon button keeps its own box; a secondary button its padding.
    expect(k.item('close').classList.contains(back)).toBe(false);
    expect(k.item('other').classList.contains(back)).toBe(false);
  });

  it('the safe default carries data-autofocus for the shell', () => {
    k = kit();
    k.show(<Button id="b" label="Stay" autofocus />);
    expect(k.item('b').hasAttribute('data-autofocus')).toBe(true);
  });

  it('a menu trigger says it opens a menu and whether it is open', () => {
    k = kit();
    k.show(<Button id="b" label="More" haspopup="menu" expanded={false} />);
    expect(k.item('b').getAttribute('aria-haspopup')).toBe('menu');
    expect(k.item('b').getAttribute('aria-expanded')).toBe('false');
  });

  it("runs the screen's onAction for other keys and its onBack", () => {
    k = kit();
    const onAction = vi.fn(() => true);
    const onBack = vi.fn(() => true);
    k.show(<Button id="b" label="Go" focus={{ onAction, onBack }} />);
    k.focus('b');
    k.press('red');
    expect(onAction).toHaveBeenCalledTimes(1);
    k.press('back');
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('ToggleButton', () => {
  it('favourite: the label stays, aria-pressed and the icon follow the state', () => {
    k = kit();
    let on = false;
    const onToggle = vi.fn((next: boolean) => {
      on = next;
    });
    const view = () => (
      <ToggleButton
        id="fav"
        label="Favourite"
        icon="star"
        iconOn="star-filled"
        iconOnly
        on={on}
        onToggle={onToggle}
      />
    );
    k.show(view());
    expect(k.item('fav').getAttribute('aria-pressed')).toBe('false');
    expect(iconOf(k.item('fav'))).toBe('star');
    k.focus('fav');
    k.press('ok');
    expect(onToggle).toHaveBeenCalledWith(true);
    k.show(view());
    expect(k.item('fav').getAttribute('aria-pressed')).toBe('true');
    expect(k.item('fav').getAttribute('aria-label')).toBe('Favourite');
    expect(iconOf(k.item('fav'))).toBe('star-filled');
  });

  it('show password: the label changes, so there is no aria-pressed', () => {
    k = kit();
    const view = (on: boolean) => (
      <ToggleButton
        id="show"
        label="Show"
        labelOn="Hide"
        icon="eye"
        iconOn="eye-off"
        on={on}
        onToggle={() => undefined}
      />
    );
    k.show(view(false));
    expect(k.item('show').textContent).toBe('Show');
    expect(k.item('show').hasAttribute('aria-pressed')).toBe(false);
    k.show(view(true));
    expect(k.item('show').textContent).toBe('Hide');
    expect(iconOf(k.item('show'))).toBe('eye-off');
  });

  it('disabled: focusable, and OK does not toggle', () => {
    k = kit();
    const onToggle = vi.fn();
    k.show(<ToggleButton id="t" label="Show" on={false} onToggle={onToggle} disabled />);
    k.focus('t');
    expect(k.focused()).toBe('t');
    k.press('ok');
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe('createPressFeedback (the pressed look for OK)', () => {
  const event = (action: InputEvent['action'], phase: InputEvent['phase']): InputEvent => ({
    action,
    phase,
    heldMs: 0,
    at: 0,
    source: 'keys',
  });

  it('marks the focused control from OK down to OK up, through a held OK', () => {
    k = kit();
    k.show(<Button id="b" label="Go" />);
    k.focus('b');
    const press = createPressFeedback(document);
    const button = k.item('b');
    press(event('ok', 'down'));
    expect(button.hasAttribute(PRESSED_ATTRIBUTE)).toBe(true);
    press(event('ok', 'repeat'));
    expect(button.hasAttribute(PRESSED_ATTRIBUTE)).toBe(true);
    press(event('ok', 'up'));
    expect(button.hasAttribute(PRESSED_ATTRIBUTE)).toBe(false);
  });

  it('another key ends the press; nothing is marked when no control has the focus', () => {
    k = kit();
    k.show(<Button id="b" label="Go" />);
    k.focus('b');
    const press = createPressFeedback(document);
    press(event('ok', 'down'));
    press(event('down', 'down'));
    expect(k.item('b').hasAttribute(PRESSED_ATTRIBUTE)).toBe(false);
    k.item('b').blur();
    press(event('ok', 'down'));
    expect(document.body.hasAttribute(PRESSED_ATTRIBUTE)).toBe(false);
  });
});
