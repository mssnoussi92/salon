// A press on Send to TV's main button while a new account's field is edited (CHORE-FORM-17; 05 §4.2,
// §4.3.2), in a real Chromium with the real stylesheets: the form is the account form's, and so was
// the fault. Leaving the server field, or the paste box, for the button brought a line above it, and
// the button had moved before the release: no click. The press is held longer than any movement, so
// nothing depends on the machine's speed. Placeholders only: provider.example, USER / PASS.
import type { NewAccountSent } from '@salon/core/app';
import { appError } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { addGlobalStyles, enter, LAYOUTS, pressHeld } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import {
  fakeSendDeps,
  startSend,
  stopSend,
  type FakeSendDeps,
  type SendHarness,
} from './send-test-support.tsx';

const SERVER = 'http://provider.example:8080';

beforeAll(addGlobalStyles);
afterEach(() => {
  stopSend();
  window.scrollTo(0, 0);
});

for (const { on, ui, size, by } of LAYOUTS) {
  describe(`Check and send, pressed while a field is edited: ${on}`, () => {
    /** The TV's code is in, no account is saved here: the new account's form. The send waits. */
    async function open(): Promise<{ readonly h: SendHarness; readonly deps: FakeSendDeps }> {
      await page.viewport(size[0], size[1]);
      const deps = fakeSendDeps([]);
      deps.form.cleanServer.mockImplementation((text) =>
        text.startsWith('http://')
          ? { ok: true, server: text, changes: [], https: false }
          : { ok: true, server: `http://${text}`, changes: ['scheme-added'], https: false },
      );
      deps.handoff.sendNew.mockReturnValue(new Promise<NewAccountSent>(() => undefined));
      const h = await startSend(deps, '/send?code=482913', { uiMode: ui });
      await atRest();
      h.type('Username', 'USER');
      h.type('Password', 'PASS');
      return { h, deps };
    }

    /** Text typed in the paste box, which is still edited. */
    async function typeInPasteBox(h: SendHarness, text: string): Promise<void> {
      const box = h.host.querySelector('textarea');
      if (box === null) throw new Error('no paste box');
      await enter(by, box);
      box.value = text;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await atRest();
    }

    it('the server cleaned: one send, of the cleaned address, and its line comes after', async () => {
      const { h, deps } = await open();
      await enter(by, h.field('Server address'));
      h.type('Server address', 'provider.example:8080');
      await pressHeld(by, h.button('Check and send'));
      expect(deps.handoff.sendNew).toHaveBeenCalledTimes(1);
      expect(deps.form.draft.mock.calls[0]?.[0].server).toBe(SERVER);
      expect(h.host.textContent).toContain('Added http://.');
    });

    if (ui !== 'tv') {
      it('text typed in the paste box that isn’t recognised: the same', async () => {
        const { h, deps } = await open();
        h.type('Server address', SERVER);
        await typeInPasteBox(h, 'hello');
        await pressHeld(by, h.button('Check and send'));
        expect(deps.handoff.sendNew).toHaveBeenCalledTimes(1);
        expect(h.host.textContent).toContain('This text wasn’t recognised');
      });

      it('text typed there that takes the last problem away: the same', async () => {
        const { h, deps } = await open();
        h.type('Server address', SERVER);
        deps.handoff.sendNew.mockResolvedValueOnce({
          send: {
            kind: 'failed',
            why: 'refused',
            error: appError('COMPANION_UNAVAILABLE', 'send-handoff', { httpStatus: 503 }),
          },
          saveError: null,
        });
        await pressHeld(by, h.button('Check and send'));
        expect(h.alerts()).toHaveLength(1);
        deps.form.parsePaste.mockReturnValue({ username: 'USER2' });
        await typeInPasteBox(h, 'USER2');
        await pressHeld(by, h.button('Check and send'));
        expect(deps.handoff.sendNew).toHaveBeenCalledTimes(2);
        expect(deps.form.draft.mock.calls[1]?.[0].username).toBe('USER2');
        expect(h.alerts()).toHaveLength(0);
      });
    }
  });
}
