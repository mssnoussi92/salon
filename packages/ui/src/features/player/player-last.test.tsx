// Last channel (US-22; 05 §4.11.3, §4.11.4, §5.6, §6.2) in the real shell and focus engine: Left on
// a live picture with nothing open goes back to the channel watched before, and again to the one
// after, through the zap's path (the banner within the press, the stream 400 ms later); the "◄ Last
// channel" button in the live row does the same by the mouse, the LG pointer and the finger, there
// only once there is a channel to go back to, named with it; the TV's key hint names ◄. A manual
// Clock and a stand-in controller that keeps the previous channel as the real one does;
// placeholders only.
import type { PlaybackTracks } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import hintStyles from './key-hint.module.css';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  contextOf,
  liveChannels,
  NO_TRACKS,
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

/** Two sounds: the live row has its Audio menu, which Right on the picture reaches (UX-9). */
const TWO_SOUNDS: PlaybackTracks = {
  ...NO_TRACKS,
  audio: [
    { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
    { id: 'audio-1', kind: 'audio', lang: 'en', label: 'English', isDefault: false },
  ],
  audioId: 'audio-0',
};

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

/** The Last channel button, or null. */
const lastButton = (p: Player, words: { 'player.channel.last': string } = playerEn) =>
  [...p.host.querySelectorAll('button')].find(
    (button) => button.textContent === words['player.channel.last'],
  ) ?? null;

/** The key hint under the banner, or null. */
const hint = (p: Player): string | null =>
  p.host
    .querySelector(`.${styles.bannerBar ?? 'none'}`)
    ?.querySelector(`.${hintStyles.hint ?? 'none'}`)?.textContent ?? null;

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

  it('TV: the key hint names ◄ once there is a channel to go back to', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.openContext(zapContextOf(LIST, 3));
    p.act(() => p.playback.playing());
    expect(hint(p)).not.toContain(playerEn['player.banner.hint.last']);
    p.press('up');
    p.clock.advance(400);
    p.act(() => p.playback.playing());
    expect(hint(p)).toContain('◄');
    expect(hint(p)).toContain(playerEn['player.banner.hint.last']);
  });
});

describe('its icon (OD-19; 05 §2.10)', () => {
  it.each([
    ['touch', '#last-channel'],
    ['desktop', '#chevron-start'],
    ['tv', '#chevron-start'],
  ] as const)('%s: %s, and its word', async (uiMode, icon) => {
    const p = await watchedTwo({ uiMode });
    if (!p.shown()) p.act(() => p.picture().click());
    const button = lastButton(p);
    expect(button?.querySelector('use')?.getAttribute('href')).toContain(icon);
    expect(button?.getAttribute('aria-label')).toBe(
      playerEn['player.channel.last.to']('Channel 14'),
    );
  });
});

describe('by the mouse and the finger (05 §4.11.4, §5.6)', () => {
  it('desktop: "◄ Last channel" names the channel it goes to; a click goes back, the controls stay', async () => {
    const p = await watchedTwo({ uiMode: 'desktop' });
    p.act(() => p.picture().click());
    const button = lastButton(p);
    if (button === null) throw new Error('no Last channel button');
    expect(button.getAttribute('aria-label')).toBe(
      playerEn['player.channel.last.to']('Channel 14'),
    );
    p.act(() => button.click());
    expect(p.banner()).toContain('Channel 14');
    expect(p.shown()).toBe(true);
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual(['Channel 15', 'Channel 14']);
    p.act(() => p.playback.playing());
    expect(lastButton(p)?.getAttribute('aria-label')).toBe(
      playerEn['player.channel.last.to']('Channel 15'),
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

  it('TV: Right reaches the menus, Left from there the nearest button, Last channel; OK goes back', async () => {
    const p = await watchedTwo();
    p.act(() => p.playback.tracks.set(TWO_SOUNDS));
    p.press('right');
    expect(p.focused()).toBe('audio');
    p.press('left');
    expect(p.focused()).toBe('last-channel');
    p.press('ok');
    expect(p.playback.previousChannel).toHaveBeenCalledOnce();
    expect(p.banner()).toContain('Channel 14');
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual(['Channel 15', 'Channel 14']);
  });

  it('TV: the button is there for the LG pointer; keys stay on the picture', async () => {
    const p = await watchedTwo({ uiMode: 'tv' });
    expect(lastButton(p)).not.toBeNull();
    p.press('left');
    expect(p.focused()).toBe('picture');
  });

  it('AC2: a channel from another list (or none) shows the row with the button, the banner above it', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    const [lone, other] = LIST;
    if (lone === undefined || other === undefined) throw new Error('no channels');
    await p.open(lone);
    p.act(() => p.playback.playing());
    p.act(() => p.picture().click());
    // A channel opened alone has no live row at all.
    expect(p.host.querySelector(`.${styles.liveRow ?? 'none'}`)).toBeNull();
    // Another channel played here (the list over the video plays one at once, US-21).
    p.act(() => void p.playback.play(contextOf(other)));
    p.act(() => p.playback.playing());
    expect(p.shown()).toBe(true);
    expect(p.host.querySelector(`.${styles.liveRow ?? 'none'}`)).not.toBeNull();
    expect(lastButton(p)?.getAttribute('aria-label')).toBe(
      playerEn['player.channel.last.to'](lone.title),
    );
    expect(p.host.querySelector(`.${styles.bannerBar ?? 'none'}[data-raised]`)).not.toBeNull();
    p.act(() => lastButton(p)?.click());
    p.clock.advance(400);
    expect(tunedTitles(p)).toEqual([lone.title]);
  });

  it('in French: "Dernière chaîne", and the hint', async () => {
    const p = await watchedTwo({ uiMode: 'tv', locale: 'fr-FR' });
    const button = lastButton(p, playerFr);
    expect(button?.getAttribute('aria-label')).toBe(
      playerFr['player.channel.last.to']('Channel 14'),
    );
    expect(hint(p)).toContain(playerFr['player.banner.hint.last']);
  });
});
