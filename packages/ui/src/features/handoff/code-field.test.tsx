// The code's field of Send to TV (US-05b; 05 §4.3.2) with the remote of a TV: its arrows while the code
// is typed. Its screen is in send.test.tsx. Placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { Button } from '../../components/button.tsx';
import { kit, unmountKits } from '../../components/test-support.tsx';
import { CodeField } from './code-field.tsx';

afterEach(unmountKits);

const page = (
  <>
    <Button id="above" label="Above" onPress={() => undefined} />
    <CodeField id="code" label="Code" hint="Six digits" value="12" onInput={() => undefined} />
    <Button id="below" label="Below" onPress={() => undefined} />
  </>
);

describe('CodeField, its arrows while it is typed in', () => {
  it.each([
    ['down', 'below'],
    ['up', 'above'],
  ] as const)('on a TV, %s ends the editing and goes to the key %s (AND-04)', (arrow, there) => {
    const k = kit('en', 'tv');
    k.show(page);
    k.focus('code');
    k.press('ok');
    k.press('ok', 'up');
    expect(document.activeElement?.tagName).toBe('INPUT');
    // The caret's own, and the arrow that was held since before the field was opened, let go.
    expect(k.press('left')).toBe(false);
    k.press(arrow, 'up');
    expect(document.activeElement?.tagName).toBe('INPUT');
    expect(k.press(arrow)).toBe(true);
    expect(k.focused()).toBe(there);
    expect(document.activeElement).toBe(k.item(there));
  });

  it('on the laptop, they stay the field’s', () => {
    const k = kit();
    k.show(page);
    k.focus('code');
    k.press('ok');
    k.press('ok', 'up');
    expect(k.press('down')).toBe(false);
    expect(k.focused()).toBe('code');
    expect(document.activeElement?.tagName).toBe('INPUT');
  });
});
