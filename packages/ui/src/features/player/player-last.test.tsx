// Last channel (US-22; 05 §4.11.3, §4.11.4, §5.6, §6.2) in the real shell and focus engine: Left on
// a live picture with nothing open goes back to the channel watched before, and again to the one
// after, through the zap's path (the banner within the press, the stream 400 ms later); the "◄ Last
// channel" button in the live row does the same by the mouse, the LG pointer and the finger, there
// only once there is a channel to go back to, named with it; on the TV it is a mark, a key for a pointer
// alone (UI-18). A manual
// Clock and a stand-in controller that keeps the previous channel as the real one does;
// placeholders only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { playerEn } from './messages.en.ts';
import tableStyles from './table.module.css';
import {
  contextOf,
  liveChannels,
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

/** Channel 14 (the fourth of six) opened from its category and playing, then Up to Channel 15. */
async function watchedTwo(options: PlayerOptions = { uiMode: 'tv' }): Promise<Player> {
  const p = await startPlayer(options);
  await p.openContext(zapContextOf(LIST, 3));
  p.act(() => p.playback.playing());
  p.press('up');
  p.clock.advance(400);
  p.act(() => p.playback.playing());
  return p;
}

const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
const tunedTitles = (p: Player): string[] => p.playback.tuned.map((ctx) => ctx.item.title);

/** The Last channel button, or null: "◄ Last channel" on TV, the channel's plate and name elsewhere. */
const lastButton = (p: Player): HTMLButtonElement | null =>
  p.host.querySelector<HTMLButtonElement>('button[data-focus-id$="/last-channel"]');

describe('by keys (TV, desktop): Left on the live picture', () => {
  it('AC1: after 14 then 15, Left plays 14, named within the press; Left again plays 15', async () => {
    const p = await watchedTwo();
    p.clock.advance(BANNER_MS);
    expect(p.press('left')).toBe(true);
    expect(p.banner()).toContain('Channel 14');
    expect(heading(p)).toContain('Channel 14');
    // The banner never takes the focus, and the controls stay hidden (05 §4.11.3).
    expect(p.focused()).toBe('picture');
    expect(p.shown()).toBe(false);
    p.clock.advance(399);
    expect(tunedTitles(p)).toEqual(['Channel 15']);
    p.clock.advance(1);
    expect(tunedTitles(p)).toEqual(['Channel 15', 'Channel 14']);
    p.act(() => p.playback.playing());
    p.press('left');
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual(['Channel 15', 'Channel 14', 'Channel 15']);
    expect(p.playback.previousChannel).toHaveBeenCalledTimes(2);
  });

  it('held, it goes back once: the repeats and the release do nothing', async () => {
    const p = await watchedTwo({ uiMode: 'desktop' });
    p.press('left');
    p.press('left', 'repeat', 500);
    p.press('left', 'repeat', 600);
    p.press('left', 'up', 700);
    expect(p.playback.previousChannel).toHaveBeenCalledOnce();
    expect(p.banner()).toContain('Channel 14');
  });

  it('with no channel to go back to, Left only shows the controls; there is no button', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    await p.openContext(zapContextOf(LIST, 3));
    p.act(() => p.playback.playing());
    p.clock.advance(6_000);
    expect(p.shown()).toBe(false);
    expect(lastButton(p)).toBeNull();
    expect(p.press('left')).toBe(true);
    expect(p.playback.previousChannel).not.toHaveBeenCalled();
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('picture');
  });
});

describe('what it shows (OD-19; UI-18; 05 §2.10, §4.11.4)', () => {
  it('tv: its plate and its name by the chevron, and nothing the remote can go to', async () => {
    const p = await watchedTwo({ uiMode: 'tv' });
    expect(lastButton(p)).toBeNull();
    const mark = p.host.querySelector(`.${tableStyles.lastPlate ?? 'none'}`);
    expect(mark?.querySelector('use')?.getAttribute('href')).toContain('#chevron-start');
    expect(mark?.textContent).toContain('Channel 14');
    expect(mark?.getAttribute('aria-hidden')).toBe('true');
  });

  it.each(['touch', 'desktop'] as const)('%s: the channel’s plate and its name', async (uiMode) => {
    const p = await watchedTwo({ uiMode });
    const button = lastButton(p);
    expect(button?.textContent).toContain('Channel 14');
    expect(button?.getAttribute('aria-label')).toBe(playerEn['player.table.back.to']('Channel 14'));
  });
});

describe('by the mouse and the finger (05 §4.11.4, §5.6)', () => {
  it('desktop: it names the channel it goes to; a click goes back, the controls stay', async () => {
    const p = await watchedTwo({ uiMode: 'desktop' });
    p.act(() => p.picture().click());
    const button = lastButton(p);
    if (button === null) throw new Error('no Last channel button');
    expect(button.getAttribute('aria-label')).toBe(playerEn['player.table.back.to']('Channel 14'));
    p.act(() => button.click());
    expect(p.banner()).toContain('Channel 14');
    expect(p.shown()).toBe(true);
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual(['Channel 15', 'Channel 14']);
    p.act(() => p.playback.playing());
    expect(lastButton(p)?.getAttribute('aria-label')).toBe(
      playerEn['player.table.back.to']('Channel 15'),
    );
  });

  it('touch: a tap goes back and never hides the controls', async () => {
    const p = await watchedTwo({ uiMode: 'touch' });
    p.act(() => p.picture().click());
    p.act(() => lastButton(p)?.click());
    expect(p.shown()).toBe(true);
    expect(heading(p)).toContain('Channel 14');
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual(['Channel 15', 'Channel 14']);
  });

  it('TV: a pointer that moves makes it a key; the remote stays on the picture', async () => {
    const p = await watchedTwo({ uiMode: 'tv' });
    p.act(() => {
      p.picture().dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }),
      );
    });
    const button = lastButton(p);
    expect(button?.getAttribute('aria-label')).toBe(playerEn['player.table.back.to']('Channel 14'));
    p.act(() => button?.click());
    expect(p.banner()).toContain('Channel 14');
    p.press('left');
    expect(p.focused()).toBe('picture');
  });

  it('AC2: a channel from another list (or none) shows the button', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    const [lone, other] = LIST;
    if (lone === undefined || other === undefined) throw new Error('no channels');
    await p.open(lone);
    p.act(() => p.playback.playing());
    p.act(() => p.picture().click());
    // A channel opened alone has nowhere to go back to.
    expect(lastButton(p)).toBeNull();
    // Another channel played here (the list over the video plays one at once, US-21).
    p.act(() => void p.playback.play(contextOf(other)));
    p.act(() => p.playback.playing());
    expect(p.shown()).toBe(true);
    expect(lastButton(p)?.getAttribute('aria-label')).toBe(
      playerEn['player.table.back.to'](lone.title),
    );
    p.act(() => lastButton(p)?.click());
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual([lone.title]);
  });
});
