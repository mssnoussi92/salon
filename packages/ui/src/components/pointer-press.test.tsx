// What waits for the end of a press, and what doesn't (CHORE-FORM-17; 05 §4.2), on the kit's
// TextField. The press as a browser sends it, with a real layout: form-press.browser.test.tsx.
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it } from 'vitest';
import { TextField } from './field.tsx';
import { pointerPress } from './pointer-press.ts';
import { kit, sync, unmountKits, type Kit } from './test-support.tsx';

afterEach(unmountKits);

/** A field whose clean-up has a word to say as it is left. */
function Field() {
  const [left, setLeft] = useState(false);
  return (
    <TextField
      id="f"
      label="Server"
      value=""
      onInput={() => undefined}
      onLeave={() => setLeft(true)}
      {...(left ? { hint: 'Added http://.' } : {})}
    />
  );
}

const send = (event: Event): void => sync(() => void document.body.dispatchEvent(event));
const mouse = (kind: 'mousedown' | 'mouseup', button = 0): void =>
  send(new MouseEvent(kind, { button, bubbles: true }));
const frame = async (): Promise<void> => {
  await new Promise((resolve) => requestAnimationFrame(resolve));
  sync(() => undefined);
};

interface Edited {
  readonly k: Kit;
  readonly leave: () => void;
  readonly line: () => string | undefined;
}

/** The field, being edited. */
function edited(): Edited {
  const k = kit();
  k.show(<Field />);
  k.focus('f');
  k.press('ok');
  const input = k.host.querySelector('input');
  expect(document.activeElement).toBe(input);
  return {
    k,
    leave: () => sync(() => input?.blur()),
    line: () => k.host.querySelector('p')?.textContent ?? undefined,
  };
}

describe('the line under a field that is left', () => {
  it('by the keys (Enter, the phone’s Go, the remote’s OK): at once', () => {
    const { k, line } = edited();
    k.press('ok');
    expect(line()).toBe('Added http://.');
  });

  it('for a press: after its release, in the next frame', async () => {
    const { leave, line } = edited();
    mouse('mousedown');
    leave();
    await frame();
    expect(line()).toBeUndefined();
    mouse('mouseup');
    expect(line()).toBeUndefined();
    await frame();
    expect(line()).toBe('Added http://.');
  });

  it('a second press right after the first keeps it waiting', async () => {
    const { leave, line } = edited();
    mouse('mousedown');
    leave();
    mouse('mouseup');
    mouse('mousedown');
    await frame();
    expect(line()).toBeUndefined();
    mouse('mouseup');
    await frame();
    expect(line()).toBe('Added http://.');
  });

  it('another button has no click to lose: at once', () => {
    const { leave, line } = edited();
    mouse('mousedown', 2);
    leave();
    expect(line()).toBe('Added http://.');
  });

  for (const [what, end] of [
    [
      'the menu of a Mac’s Ctrl+click',
      () => send(new MouseEvent('contextmenu', { bubbles: true })),
    ],
    ['a key', () => send(new KeyboardEvent('keydown', { bubbles: true }))],
    ['dragged text', () => send(new Event('pointercancel', { bubbles: true }))],
    ['another window', () => sync(() => void window.dispatchEvent(new Event('blur')))],
  ] as const) {
    it(`a release that never comes: ${what} ends the press`, async () => {
      const { leave, line } = edited();
      mouse('mousedown');
      leave();
      end();
      await frame();
      expect(line()).toBe('Added http://.');
    });
  }

  it('a finger’s long press, its menu event first: the tap after it waits for its own release', async () => {
    const { leave, line } = edited();
    send(new MouseEvent('contextmenu', { bubbles: true }));
    expect(pointerPress.get()).toBe(false);
    mouse('mousedown');
    leave();
    await frame();
    expect(line()).toBeUndefined();
    mouse('mouseup');
    await frame();
    expect(line()).toBe('Added http://.');
  });

  it('the screen left during a press: nothing listens any more, and the next one starts afresh', () => {
    const { k } = edited();
    mouse('mousedown');
    expect(pointerPress.get()).toBe(true);
    k.unmount();
    expect(pointerPress.get()).toBe(false);
    mouse('mousedown');
    expect(pointerPress.get()).toBe(false);
  });
});
