// "Still watching?" on the player (US-47 AC2; 05 §4.11.2, §4.16), in the real shell, focus engine
// and kit over the stand-in controller: the controller asks after 4 h of live TV with no input
// (core/app/playback idle.ts and release.test.ts show when), and the player puts the question on
// screen with Continue focused and Stop, in English and French. Continue and Back answer it, Stop
// leaves the player, and the controller's own stop at the deadline closes it, "Playback stopped"
// below. A channel that fails under it closes it too, and the failure's panel in the controls
// takes the focus (US-51c). A manual Clock; placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import {
  CHANNEL,
  HOME_TITLE,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const FAILED = appError('STREAM_FAILED', 'play');
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const button = (text: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  );
  if (found === undefined) throw new Error(`no "${text}" button`);
  return found;
};

/** A channel playing, then the controller asks, its deadline 60 s away. */
async function asked(options: PlayerOptions = { uiMode: 'tv' }): Promise<Player> {
  const p = await startPlayer(options);
  await p.open(CHANNEL);
  p.act(() => p.playback.playing());
  expect(dialog()).toBeNull();
  p.act(() => p.playback.stillWatching.set({ deadline: p.clock.monotonic() + 60_000 }));
  await settle();
  return p;
}

describe('"Still watching?" (US-47 AC2; 05 §4.16)', () => {
  it('asks in 05’s words, Continue focused; Continue answers it and the channel plays on', async () => {
    const p = await asked();
    expect(dialog()?.getAttribute('aria-labelledby')).toBe('still-watching-title');
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Still watching?');
    expect(dialog()?.querySelector('p')?.textContent).toBe(
      'Playback stops in 60 s to free the account for other devices.',
    );
    expect(
      [...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent?.trim()),
    ).toEqual(['Continue', 'Stop']);
    expect(p.focused()).toBe('still-watching.continue');
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(p.playback.confirmStillWatching).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.text()).not.toContain(HOME_TITLE);
  });

  it('Back answers it too: someone pressed a key', async () => {
    const p = await asked();
    p.press('back');
    await settle();
    expect(dialog()).toBeNull();
    expect(p.playback.confirmStillWatching).toHaveBeenCalledTimes(1);
    expect(p.playback.stop).not.toHaveBeenCalled();
  });

  it('Stop leaves the player, which lets the stream go', async () => {
    const p = await asked({ uiMode: 'touch' });
    p.act(() => button('Stop').click());
    await settle();
    expect(dialog()).toBeNull();
    expect(p.playback.confirmStillWatching).not.toHaveBeenCalled();
    expect(p.playback.stop).toHaveBeenCalledWith('back');
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('no answer: the controller stops at the deadline, the question goes, "Playback stopped" stays', async () => {
    const p = await asked({ uiMode: 'desktop' });
    // What the controller does at the deadline: stop('idle-timeout'), the question closed with it.
    p.act(() => void p.playback.stop('idle-timeout'));
    await settle();
    expect(dialog()).toBeNull();
    expect(p.playback.confirmStillWatching).not.toHaveBeenCalled();
    expect(p.playback.stop.mock.calls).toEqual([['idle-timeout']]);
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('again');
  });

  it('a channel that fails under it: the failure closes it, and its panel takes the focus (US-51c)', async () => {
    const p = await asked();
    expect(p.focused()).toBe('still-watching.continue');
    // What the controller does: the release, then `failed`, whose `idle.setLive(false)` closes the
    // question; the shell gives the focus back to the picture after the player's layout effect.
    const ctx = p.playback.last();
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
    p.act(() => {
      p.playback.state.set({ s: 'failed', ctx, error: FAILED, external: [] });
      p.playback.stillWatching.set(null);
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(wordsFor(FAILED, { live: true, afterPlay: true }).title);
    // On the failure's panel in the controls, not on the picture under it (where Up and Down zap
    // and OK opens the channel list).
    expect(p.focused()).toBe('retry');
    expect(document.activeElement?.textContent).toBe(labelFor('retry'));
    expect(p.playback.confirmStillWatching).not.toHaveBeenCalled();
    p.press('up');
    expect(p.focused()).toBe('close');
    p.press('down');
    expect(p.focused()).toBe('retry');
    expect(p.playback.zap).not.toHaveBeenCalled();
    // OK on Try again plays the same channel again.
    p.press('ok');
    p.press('ok', 'up');
    await settle();
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(p.playback.last().itemKey).toBe(ctx.itemKey);
  });

  it('in French', async () => {
    const p = await asked({ uiMode: 'tv', locale: 'fr-FR' });
    expect(dialog()?.querySelector('h2')?.textContent).toBe(playerFr['player.still.title']);
    expect(dialog()?.querySelector('p')?.textContent).toBe(
      'La lecture s’arrête dans 60 s pour libérer le compte pour les autres appareils.',
    );
    expect(
      [...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent?.trim()),
    ).toEqual(['Continuer', 'Arrêter']);
    expect(p.text()).not.toContain('provider.example');
  });

  it('gone with the player: leaving closes it and answers nothing', async () => {
    const p = await asked();
    p.act(() => void p.shell.context.navigation.back());
    await settle();
    expect(dialog()).toBeNull();
    expect(p.playback.confirmStillWatching).not.toHaveBeenCalled();
    expect(p.playback.stop).toHaveBeenCalledWith('back');
  });
});
