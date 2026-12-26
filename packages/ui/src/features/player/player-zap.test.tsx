// Zapping in the player (US-20; 05 §4.11.3, §4.11.4) in the real shell and focus engine, by keys,
// the mouse and the finger: the banner and the top bar within the press, one channel tuned per
// burst 400 ms after its last press, CH± anywhere, ▲ ▼ in the live row, a failed channel zapping
// on (US-24 AC2: its panel's Next channel too; the rest in player-failure.test.tsx, US-51c), and
// Back after a zap. A manual Clock and a
// stand-in controller that zaps as the real one does; placeholders only.
import { appError } from '@salon/core/domain';
import type { PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import {
  HOME_TITLE,
  liveChannels,
  settle,
  haltOf,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';
import { BANNER_MS } from './zapping.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const LIST = liveChannels(6);

/** Channel 14 (the fourth of six) playing, opened from its category as Live TV opens it. */
async function zapping(uiMode: PlayerOptions['uiMode'] = 'tv', index = 3): Promise<Player> {
  const p = await startPlayer({ uiMode });
  await p.openContext(zapContextOf(LIST, index));
  p.act(() => p.playback.playing());
  return p;
}

const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';

/** The panel's buttons, in order (Details last). */
const panelButtons = (p: Player): string[] => {
  const host = p.host.querySelector('h2')?.closest('section, div') ?? null;
  return host === null
    ? []
    : Array.from(host.querySelectorAll('button'), (b) => b.textContent ?? '');
};

/**
 * The controller reconnecting the channel on screen three times, then failing (US-24 AC1, AC2;
 * playback DESIGN.md §7.1): "Reconnecting… (n of 3)", the release, then STREAM_FAILED.
 */
function reconnectsThenFails(p: Player, ctx: PlayContext): void {
  for (const attempt of [1, 2, 3] as const) {
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt }));
  }
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() =>
    p.playback.state.set({
      s: 'failed',
      ctx,
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    }),
  );
}

describe('by keys (TV, desktop)', () => {
  it('Up: the banner and the top bar name the next channel within the press; it tunes 400 ms later', async () => {
    const p = await zapping();
    // The banner of the channel opened (US-23a) names it until the press.
    expect(p.banner()).toContain('Channel 14');
    expect(p.press('up')).toBe(true);
    expect(p.banner()).toContain('15');
    expect(p.banner()).toContain('Channel 15');
    expect(heading(p)).toContain('Channel 15');
    // The banner never takes the focus: a second Up zaps again (05 §4.11.3).
    expect(p.focused()).toBe('picture');
    p.clock.advance(399);
    expect(p.playback.tuned).toEqual([]);
    p.clock.advance(1);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15']);
  });

  it('a burst of five, wrapping at the end, tunes the last channel only', async () => {
    const p = await zapping();
    for (let press = 0; press < 5; press += 1) {
      p.press('up');
      p.clock.advance(150);
    }
    // 14 → 15 → 16 → 11 → 12 → 13.
    expect(p.banner()).toContain('Channel 13');
    expect(p.playback.tuned).toEqual([]);
    p.clock.advance(250);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 13']);
    // "Starting…" is in the table, not in the chip at the top too (05 §4.11.3).
    expect(p.text().split(playerEn['player.starting'])).toHaveLength(2);
    p.act(() => p.playback.playing());
    expect(p.text()).not.toContain(playerEn['player.starting']);
    p.clock.advance(BANNER_MS);
    expect(p.banner()).toBeNull();
    expect(heading(p)).toContain('Channel 13');
  });

  it('Down goes back, held too; CH+ and CH− do the same, even with the focus in the controls', async () => {
    const p = await zapping('desktop', 0);
    p.press('down');
    p.press('down', 'repeat', 500);
    // 11 → 16 → 15: it wraps at the start.
    expect(p.banner()).toContain('Channel 15');
    p.press('channelUp');
    expect(p.banner()).toContain('Channel 16');
    // The mouse put the focus on ⌄: Up and Down move it, CH± still zap.
    p.act(() => key(p, 'channel-down').focus());
    p.press('channelDown');
    expect(p.banner()).toContain('Channel 15');
    expect(p.playback.zap.mock.calls.map(([step]) => step)).toEqual([-1, -1, 1, -1]);
  });

  it('a failed channel: the top bar names it over its panel, and CH+ zaps on to the next', async () => {
    const p = await zapping();
    p.press('up');
    p.clock.advance(400);
    const [failed] = p.playback.tuned;
    if (failed === undefined) throw new Error('nothing tuned');
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx: failed,
        error: appError('STREAM_FAILED', 'play'),
        external: [],
      }),
    );
    // A channel that didn't start (05 §4.14.2): "This channel isn’t playing".
    expect(p.text()).toContain(wordsFor(appError('STREAM_FAILED', 'play'), { live: true }).title);
    expect(p.focused()).toBe('retry');
    p.clock.advance(BANNER_MS * 2);
    // The banner gives way to the panel (US-51c); the controls' top bar names the channel.
    expect(p.banner()).toBeNull();
    expect(heading(p)).toContain('Channel 15');
    expect(p.press('channelUp')).toBe(true);
    expect(p.banner()).toContain('Channel 16');
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15', 'Channel 16']);
  });

  it('a channel that stopped after three tries: Try again · Next channel · Back; Next channel zaps on (US-24 AC2)', async () => {
    const p = await zapping();
    const ctx = zapContextOf(LIST, 3);
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 2 }));
    expect(p.text()).toContain('Reconnecting… (2 of 3)');
    reconnectsThenFails(p, ctx);
    const words = wordsFor(appError('STREAM_FAILED', 'play'), { live: true, afterPlay: true });
    // 05 §4.14.2 "Live channel failed after 3 tries".
    expect(words).toEqual({
      title: 'This channel isn’t playing',
      sentence: 'We tried 3 times. The channel may be down at the provider.',
    });
    expect(p.text()).toContain(words.sentence);
    expect(panelButtons(p)).toEqual([
      labelFor('retry'),
      labelFor('next-channel'),
      labelFor('back'),
      'Details',
    ]);
    expect(p.focused()).toBe('retry');
    p.press('right');
    expect(p.focused()).toBe('next-channel');
    p.press('ok');
    expect(p.banner()).toContain('Channel 15');
    expect(p.playback.tuned).toEqual([]);
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 15']);
  });

  it('Back after a zap stops the stream and leaves', async () => {
    const p = await zapping();
    p.press('up');
    p.clock.advance(400);
    p.act(() => p.playback.playing());
    p.press('back');
    await settle();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
    expect(p.text()).toContain(HOME_TITLE);
    expect(p.feature.lastChannel()?.item.title).toBe('Channel 15');
  });

  it('a channel with no list: no ▲ ▼, and Up only shows the overlay', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    const [lone] = LIST;
    if (lone === undefined) throw new Error('no channel');
    await p.open(lone);
    p.act(() => p.playback.playing());
    expect(() => p.button(playerEn['player.channel.up'])).toThrow();
    p.clock.advance(BANNER_MS);
    p.press('up');
    expect(p.playback.zap).not.toHaveBeenCalled();
    expect(p.banner()).toBeNull();
  });
});

/** A key of the live row or table, by its focus ID. */
function key(p: Player, id: string): HTMLElement {
  const found = p.host.querySelector<HTMLElement>(`[data-focus-id$="/${id}"]`);
  if (found === null) throw new Error(`no ${id}`);
  return found;
}

describe('by the mouse and the finger (05 §4.11.4, §5.6)', () => {
  it('desktop: ▲ and ▼ in the live row zap, and the controls stay for the next click', async () => {
    const p = await zapping('desktop');
    p.act(() => key(p, 'channel-up').click());
    p.act(() => key(p, 'channel-up').click());
    expect(p.banner()).toContain('Channel 16');
    expect(p.shown()).toBe(true);
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 16']);
    p.act(() => key(p, 'channel-down').click());
    expect(p.banner()).toContain('Channel 15');
  });

  it('touch: a tap on ▲ zaps and never hides the controls; ▼ goes back', async () => {
    const p = await zapping('touch');
    p.act(() => p.button(playerEn['player.channel.up']).click());
    expect(p.shown()).toBe(true);
    expect(heading(p)).toContain('Channel 15');
    p.act(() => p.button(playerEn['player.channel.down']).click());
    p.act(() => p.button(playerEn['player.channel.down']).click());
    expect(p.banner()).toContain('Channel 13');
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 13']);
  });

  it('TV: a pointer that moves makes the two channels beside it keys; the remote stays on the picture', async () => {
    const p = await zapping('tv');
    expect(p.host.querySelector('[data-focus-id$="/channel-up"]')).toBeNull();
    p.act(() => {
      p.picture().dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }),
      );
    });
    expect(key(p, 'channel-up')).toBeDefined();
    p.press('up');
    p.press('down');
    expect(p.focused()).toBe('picture');
  });

  it('touch, in French: a tap on “Chaîne suivante” on a failed channel tunes the next one; a lone channel has none', async () => {
    const p = await startPlayer({ uiMode: 'touch', locale: 'fr-FR' });
    const ctx = await p.openContext(zapContextOf(LIST, 5));
    p.act(() => p.playback.playing());
    reconnectsThenFails(p, ctx);
    // The channel key keeps its place under the failure (UI-18).
    expect(haltOf(p)?.keys).toEqual([labelFor('retry', 'fr')]);
    p.act(() => p.button(playerFr['player.channel.up']).click());
    expect(p.banner()).toContain('Channel 11');
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 11']);

    const lone = await startPlayer({ uiMode: 'desktop' });
    const [only] = LIST;
    if (only === undefined) throw new Error('no channel');
    const alone = await lone.open(only);
    lone.act(() => lone.playback.playing());
    reconnectsThenFails(lone, alone);
    expect(haltOf(lone)?.keys).toEqual([labelFor('retry'), labelFor('back')]);
  });

  it('in French', async () => {
    const p = await startPlayer({ uiMode: 'touch', locale: 'fr-FR' });
    await p.openContext(zapContextOf(LIST, 1));
    p.act(() => p.playback.playing());
    expect(p.button(playerFr['player.channel.up'])).toBeDefined();
    expect(p.button(playerFr['player.channel.down'])).toBeDefined();
  });
});
