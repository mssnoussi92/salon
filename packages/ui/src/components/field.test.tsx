// TextField and PasswordField (UI-02b; 05 §4.2, §8.1 rows TextField and TextField editing), with
// the real focus engine: focused is not editing on TV, OK edits, Enter commits, Back stops.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOCUS_RING_CLASSES } from '../styles/index.ts';
import styles from './field.module.css';
import { PasswordField, SHOW_PASSWORD_MS, TextField, type TextFieldProps } from './field.tsx';
import { byClass, cls, kit, sync, type Kit, unmountKits } from './test-support.tsx';

let k: Kit;
afterEach(unmountKits);

const inputOf = (k: Kit): HTMLInputElement => k.host.querySelector('input') as HTMLInputElement;

function field(props: Partial<TextFieldProps> = {}) {
  return <TextField id="f" label="Server" value="" onInput={() => undefined} {...props} />;
}

describe('TextField', () => {
  it('default: a labelled input, its text direction from the content', () => {
    k = kit();
    k.show(field({ placeholder: 'http://provider.example:8080' }));
    const input = inputOf(k);
    const label = k.host.querySelector('label');
    expect(label?.textContent).toBe('Server');
    expect(label?.getAttribute('for')).toBe(input.id);
    expect(input.id).toBe('k/f-input');
    expect(input.getAttribute('dir')).toBe('auto');
    expect(input.getAttribute('type')).toBe('text');
    expect(input.placeholder).toBe('http://provider.example:8080');
    // A plain text field keeps the keyboard's corrections.
    expect(input.hasAttribute('autocapitalize')).toBe(false);
    expect(input.hasAttribute('spellcheck')).toBe(false);
  });

  it('url: the URL keyboard, nothing capitalised or corrected', () => {
    k = kit();
    k.show(field({ type: 'url', autoComplete: 'off' }));
    const input = inputOf(k);
    expect(input.getAttribute('type')).toBe('url');
    expect(input.getAttribute('inputmode')).toBe('url');
    expect(input.getAttribute('autocapitalize')).toBe('off');
    expect(input.getAttribute('autocorrect')).toBe('off');
    // `spellcheck={false}` is set as a property, which happy-dom lacks: not checked here.
    expect(input.getAttribute('autocomplete')).toBe('off');
  });

  it('focused on TV: the ring and the DOM focus are on the box, not the input (no keyboard)', () => {
    k = kit();
    k.show(field());
    k.focus('f');
    const box = k.item('f');
    expect(box.classList.contains(cls(styles, 'box'))).toBe(true);
    expect(box.classList.contains(FOCUS_RING_CLASSES.ring)).toBe(true);
    expect(box.classList.contains('is-focused')).toBe(true);
    expect(document.activeElement).toBe(box);
    expect(byClass(k.host, styles, 'okHint')?.textContent).toBe('Press OK to type');
    expect(byClass(k.host, styles, 'okHint')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('editing: OK puts the caret in the input, the ring stays, and the keyboard owns the keys', () => {
    k = kit();
    k.show(
      <>
        {field()}
        <TextField id="g" label="Username" value="" onInput={() => undefined} />
      </>,
    );
    k.focus('f');
    expect(k.press('ok')).toBe(true);
    expect(document.activeElement).toBe(inputOf(k));
    expect(k.item('f').classList.contains('is-focused')).toBe(true);
    // The arrows move the caret, not the focus: the engine lets the browser have them.
    expect(k.press('down')).toBe(false);
    expect(k.press('left')).toBe(false);
    expect(k.focused()).toBe('f');
    expect(document.activeElement).toBe(inputOf(k));
  });

  it.each(['down', 'up'] as const)(
    'on a TV, %s leaves the field for the next one: its keyboard is closed, and no other opens (AND-04)',
    (arrow) => {
      // Android's keyboard, closed by Back, says nothing to the page: the caret stays in the input. An
      // arrow left to the browser would then go to the next <input> and open its keyboard.
      k = kit('en', 'tv');
      const field = (id: string) => (
        <TextField id={id} label={id} value="" onInput={() => undefined} />
      );
      k.show(
        <>
          {field('a')}
          {field('b')}
          {field('c')}
        </>,
      );
      k.focus('b');
      k.press('ok');
      k.press('ok', 'up');
      expect(document.activeElement?.tagName).toBe('INPUT');
      expect(k.press('left')).toBe(false);
      expect(k.press('right')).toBe(false);
      expect(document.activeElement?.tagName).toBe('INPUT');
      const there = arrow === 'down' ? 'c' : 'a';
      expect(k.press(arrow)).toBe(true);
      expect(k.focused()).toBe(there);
      expect(document.activeElement).toBe(k.item(there));
    },
  );

  it('on a TV, an arrow held since before the field was opened is let go: it is still typed in (AND-04)', () => {
    k = kit('en', 'tv');
    k.show(field());
    k.focus('f');
    k.press('down');
    k.press('ok');
    k.press('ok', 'up');
    k.press('down', 'up');
    expect(document.activeElement).toBe(inputOf(k));
  });

  it('on a TV, Down with nothing under the field ends editing, and the arrow is not the browser’s', () => {
    k = kit('en', 'tv');
    k.show(field());
    k.focus('f');
    k.press('ok');
    k.press('ok', 'up');
    k.press('down');
    expect(k.focused()).toBe('f');
    expect(document.activeElement).toBe(k.item('f'));
  });

  it('Enter/Done ends editing and commits; the arrows then move between fields', () => {
    k = kit();
    const onCommit = vi.fn();
    k.show(
      <>
        {field({ onCommit })}
        <TextField id="g" label="Username" value="" onInput={() => undefined} />
      </>,
    );
    k.focus('f');
    k.press('ok');
    k.press('ok', 'up');
    expect(k.press('ok')).toBe(true);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(k.item('f'));
    k.press('down');
    expect(k.focused()).toBe('g');
  });

  it('Back ends editing first; not editing, Back goes on to the screen', () => {
    k = kit();
    const onBack = vi.fn(() => true);
    k.show(field({ focus: { onBack } }));
    k.focus('f');
    k.press('ok');
    expect(k.press('back')).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(k.item('f'));
    expect(k.press('back')).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('touch and desktop: a tap on the box edits; typing reports the value; leaving reports it', () => {
    k = kit();
    const onInput = vi.fn();
    const onLeave = vi.fn();
    k.show(field({ onInput, onLeave }));
    sync(() => k.item('f').click());
    const input = inputOf(k);
    expect(document.activeElement).toBe(input);
    input.value = 'provider.example';
    sync(() => input.dispatchEvent(new Event('input', { bubbles: true })));
    expect(onInput).toHaveBeenCalledWith('provider.example');
    sync(() => input.blur());
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('error: the message under the field, its danger shape, the input invalid and described', () => {
    k = kit();
    k.show(field({ error: 'Check the server address.', hint: 'ignored while an error shows' }));
    const input = inputOf(k);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const message = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(message?.textContent).toBe('Check the server address.');
    expect(message?.classList.contains(cls(styles, 'error'))).toBe(true);
    expect(message?.querySelector('svg')).not.toBeNull();
    expect(byClass(k.host, styles, 'field')?.classList.contains(cls(styles, 'invalid'))).toBe(true);
  });

  it('hint: a plain line under the field that describes it', () => {
    k = kit();
    k.show(field({ hint: 'We added http://.' }));
    const input = inputOf(k);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    const message = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(message?.classList.contains(cls(styles, 'hint'))).toBe(true);
    expect(message?.textContent).toBe('We added http://.');
  });

  it('disabled: still focusable, OK and taps do not edit', () => {
    k = kit();
    k.show(field({ disabled: true }));
    k.focus('f');
    expect(k.focused()).toBe('f');
    expect(k.item('f').getAttribute('aria-disabled')).toBe('true');
    k.press('ok');
    sync(() => k.item('f').click());
    expect(document.activeElement).toBe(k.item('f'));
    expect(inputOf(k).disabled).toBe(true);
  });
});

describe('PasswordField', () => {
  const view = (disabled = false) => (
    <PasswordField
      id="pw"
      label="Password"
      value="PASS"
      onInput={() => undefined}
      disabled={disabled}
    />
  );

  it('default: masked, offers saved passwords, nothing corrected', () => {
    k = kit();
    k.show(view());
    const input = inputOf(k);
    expect(input.getAttribute('type')).toBe('password');
    expect(input.getAttribute('autocomplete')).toBe('current-password');
    expect(input.getAttribute('autocapitalize')).toBe('off');
    expect(k.item('pw.show').textContent).toBe('Show');
  });

  it('Right goes to Show and Left comes back; Show unmasks, and it masks again after 30 s', () => {
    k = kit();
    k.show(view());
    k.focus('pw');
    k.press('right');
    expect(k.focused()).toBe('pw.show');
    k.press('ok');
    expect(inputOf(k).getAttribute('type')).toBe('text');
    expect(k.item('pw.show').textContent).toBe('Hide');
    k.clock.advance(SHOW_PASSWORD_MS - 1);
    expect(inputOf(k).getAttribute('type')).toBe('text');
    k.clock.advance(1);
    expect(inputOf(k).getAttribute('type')).toBe('password');
    expect(k.item('pw.show').textContent).toBe('Show');
    expect(k.clock.pending()).toBe(0);
    k.press('left');
    expect(k.focused()).toBe('pw');
  });

  it('Hide masks it at once and drops the timer; leaving the screen drops it too', () => {
    k = kit();
    k.show(view());
    sync(() => k.item('pw.show').click());
    expect(k.clock.pending()).toBe(1);
    sync(() => k.item('pw.show').click());
    expect(inputOf(k).getAttribute('type')).toBe('password');
    expect(k.clock.pending()).toBe(0);
    sync(() => k.item('pw.show').click());
    k.show(null);
    expect(k.clock.pending()).toBe(0);
  });

  it('in French', () => {
    k = kit('fr');
    k.show(view());
    expect(k.item('pw.show').textContent).toBe('Afficher');
    sync(() => k.item('pw.show').click());
    expect(k.item('pw.show').textContent).toBe('Masquer');
    expect(byClass(k.host, styles, 'okHint')?.textContent).toBe('Appuyez sur OK pour saisir');
  });

  it('disabled: Show is disabled with it', () => {
    k = kit();
    k.show(view(true));
    sync(() => k.item('pw.show').click());
    expect(inputOf(k).getAttribute('type')).toBe('password');
    expect(k.item('pw.show').getAttribute('aria-disabled')).toBe('true');
  });
});
