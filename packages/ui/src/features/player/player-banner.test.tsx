// The live info banner (US-23a; 05 §4.11.3, §4.11.6, §6.2) in the real shell and focus engine:
// number, logo, name and the time of day as a channel opens, before its first frame, then 4 s once
// it plays; Play/Pause shows it on live; it never holds the focus; the key hint in TV mode on the
// device's first 10 zaps, never on the desktop or touch; now and next under the name when the
// controller's banner carries them (US-23b), nothing without. A manual Clock and a stand-in
// controller; placeholders only.
import type { Programme } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { liveEn } from '../live/messages.en.ts';
import { liveFr } from '../live/messages.fr.ts';
import { KEY_HINT_ZAPS } from './hint-count.ts';
import hintStyles from './key-hint.module.css';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import playerCss from './player.module.css?raw';
import styles from './player.module.css';
import {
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

/** "21:40": the device's time, as the banner writes it in both languages (05 §7.6). */
function hhmm(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Channel 14 (the fourth of six) opened from its category, as Live TV opens it; not playing yet. */
async function opening(options: PlayerOptions = { uiMode: 'tv' }): Promise<Player> {
  const p = await startPlayer(options);
  await p.openContext(zapContextOf(LIST, 3));
  return p;
}

const part = (p: Player, name: string | undefined): Element | null =>
  p.host.querySelector(`.${name ?? 'none'}`);

/** The key hint under the banner, or null. */
const hint = (p: Player): string | null =>
  part(p, styles.bannerBar)?.querySelector(`.${hintStyles.hint ?? 'none'}`)?.textContent ?? null;

describe('the banner as a channel starts (US-23 AC1)', () => {
  it('number, logo, name and the time of day, before the first frame; read politely', async () => {
    const p = await opening();
    const banner = p.banner() ?? '';
    expect(banner).toContain('14');
    expect(banner).toContain('Channel 14');
    expect(part(p, styles.bannerLogo)?.childElementCount).toBe(1);
    const clock = part(p, styles.bannerClock);
    expect(clock?.textContent).toBe(hhmm(p.clock.now()));
    // The clock and the key hint are for the eye; the number and the name are announced.
    expect(clock?.getAttribute('aria-hidden')).toBe('true');
    expect(part(p, styles.bannerBar)?.getAttribute('role')).toBe('status');
    // "Starting…" in the banner after 500 ms (the stylesheet's delay), never in the chip too.
    expect(banner).toContain(playerEn['player.starting']);
    expect(p.text().split(playerEn['player.starting'])).toHaveLength(2);
  });

  it('never takes the focus, and goes 4 s after the channel plays', async () => {
    const p = await opening();
    expect(p.focused()).toBe('picture');
    p.clock.advance(6_000);
    expect(p.banner()).toContain('Channel 14');
    p.act(() => p.playback.playing());
    expect(p.banner()).not.toContain(playerEn['player.starting']);
    p.clock.advance(BANNER_MS - 1);
    expect(p.banner()).not.toBeNull();
    p.clock.advance(1);
    expect(p.banner()).toBeNull();
    expect(p.focused()).toBe('picture');
  });

  it('the clock moves on at the minute while the banner shows', async () => {
    const p = await opening();
    const now = p.clock.now();
    const nextMinute = 60_000 - (now % 60_000);
    p.clock.advance(nextMinute);
    expect(part(p, styles.bannerClock)?.textContent).toBe(hhmm(now + nextMinute));
  });

  it.each<UiMode>(['tv', 'desktop', 'touch'])(
    '%s: Play/Pause on live shows it, and pauses nothing',
    async (uiMode) => {
      const p = await opening({ uiMode });
      p.act(() => p.playback.playing());
      p.clock.advance(5_000);
      expect(p.banner()).toBeNull();
      expect(p.press('playPause')).toBe(true);
      expect(p.banner()).toContain('Channel 14');
      expect(p.playback.togglePause).not.toHaveBeenCalled();
      expect(p.focused()).toBe('picture');
    },
  );
});

describe('the key hint (05 §4.11.3: a device’s first 10 zaps)', () => {
  it('TV: "▲ ▼ change channel" under the banner, through the 10th zap, then gone', async () => {
    const p = await opening();
    p.act(() => p.playback.playing());
    expect(hint(p)).toContain('▲ ▼');
    expect(hint(p)).toContain(playerEn['player.banner.hint.zap']);
    // No catalogue in this shell, so no list over the video: no "OK channel list".
    expect(hint(p)).not.toContain(playerEn['player.banner.hint.list']);
    for (let zap = 1; zap <= KEY_HINT_ZAPS; zap += 1) {
      p.press(zap % 2 === 0 ? 'up' : 'down');
      expect(hint(p)).not.toBeNull();
    }
    p.press('up');
    expect(p.banner()).not.toBeNull();
    expect(hint(p)).toBeNull();
  });

  it.each<UiMode>(['desktop', 'touch'])('%s: never', async (uiMode) => {
    const p = await opening({ uiMode });
    p.act(() => p.playback.playing());
    expect(p.banner()).not.toBeNull();
    expect(hint(p)).toBeNull();
    p.press('channelUp');
    expect(hint(p)).toBeNull();
  });

  it('in French', async () => {
    const p = await opening({ uiMode: 'tv', locale: 'fr-FR' });
    expect(hint(p)).toContain(playerFr['player.banner.hint.zap']);
    expect(p.banner()).toContain(playerFr['player.starting']);
  });
});

describe('now and next (US-23b; 05 §4.11.3)', () => {
  const MINUTE = 60_000;

  /** The banner of channel 14 with these programmes, as the controller sets it once they come. */
  function withProgrammes(p: Player, programmes: readonly Programme[]): void {
    p.act(() => {
      const shown = p.playback.banner.get();
      if (shown === null) throw new Error('no banner');
      p.playback.banner.set({ ...shown, nowNext: programmes });
    });
  }

  /** On now: 20 min in, 40 to go; then the next one. Times from the manual clock's now. */
  function schedule(p: Player): Programme[] {
    const now = p.clock.now();
    return [
      {
        channelId: 'epg-14',
        title: 'Evening Highlights',
        start: now - 20 * MINUTE,
        end: now + 40 * MINUTE,
      },
      {
        channelId: 'epg-14',
        title: 'Late Edition',
        start: now + 40 * MINUTE,
        end: now + 100 * MINUTE,
      },
    ];
  }

  const lines = (p: Player): Element | null => part(p, styles.programmes);

  it.each<UiMode>(['tv', 'desktop', 'touch'])(
    '%s: Now with its times, the bar and the time left; Next with its start',
    async (uiMode) => {
      const p = await opening({ uiMode });
      expect(lines(p)).toBeNull();
      const [on, next] = schedule(p) as [Programme, Programme];
      withProgrammes(p, [on, next]);
      const text = lines(p)?.textContent ?? '';
      expect(text).toContain(
        `${liveEn['live.now']}${hhmm(on.start)}–${hhmm(on.end)}Evening Highlights`,
      );
      expect(text).toContain(liveEn['live.left']('40\u00a0min'));
      expect(text).toContain(`${liveEn['live.next']}${hhmm(next.start)}Late Edition`);
      // Under the name; on touch a row of the card's own under the logo (05 §4.11.4).
      const parent = lines(p)?.parentElement?.className;
      expect(parent).toBe(uiMode === 'touch' ? styles.banner : styles.bannerWords);
      // The bar is drawn at a third; it and the time left are for the eye.
      const bar = part(p, styles.programmeProgress);
      expect(bar?.getAttribute('aria-hidden')).toBe('true');
      expect(bar?.querySelector('[style]')?.getAttribute('style')).toContain('scaleX(0.333');
      // The titles are provider text, each in its own direction (05 §7.6).
      expect(part(p, styles.programmeTitle)?.getAttribute('dir')).toBe('auto');
    },
  );

  it('moves on with the banner’s clock: the time left, then the next programme on now', async () => {
    const p = await opening();
    const [on, next] = schedule(p) as [Programme, Programme];
    withProgrammes(p, [on, next]);
    const toMinute = MINUTE - (p.clock.now() % MINUTE);
    p.clock.advance(toMinute);
    expect(lines(p)?.textContent).toContain(liveEn['live.left']('39\u00a0min'));
    p.clock.advance(39 * MINUTE + 1);
    expect(lines(p)?.textContent).toContain(`${liveEn['live.now']}${hhmm(next.start)}–`);
    expect(lines(p)?.textContent).not.toContain(liveEn['live.next']);
  });

  it('nothing at all without programmes, or when all of them ended (US-23 AC3)', async () => {
    const p = await opening();
    withProgrammes(p, []);
    expect(lines(p)).toBeNull();
    const now = p.clock.now();
    withProgrammes(p, [
      { channelId: 'epg-14', title: 'Over', start: now - 90 * MINUTE, end: now - 30 * MINUTE },
    ]);
    expect(lines(p)).toBeNull();
    expect(p.banner()).toContain('Channel 14');
  });

  it('only the next one when nothing is on now', async () => {
    const p = await opening();
    const now = p.clock.now();
    withProgrammes(p, [
      {
        channelId: 'epg-14',
        title: 'Late Edition',
        start: now + 10 * MINUTE,
        end: now + 70 * MINUTE,
      },
    ]);
    const text = lines(p)?.textContent ?? '';
    expect(text).toBe(`${liveEn['live.next']}${hhmm(now + 10 * MINUTE)}Late Edition`);
  });

  it('in French', async () => {
    const p = await opening({ uiMode: 'tv', locale: 'fr-FR' });
    const [on, next] = schedule(p) as [Programme, Programme];
    withProgrammes(p, [on, next]);
    const text = lines(p)?.textContent ?? '';
    expect(text).toContain(liveFr['live.now']);
    expect(text).toContain(liveFr['live.left']('40\u00a0min'));
    expect(text).toContain(liveFr['live.next']);
  });

  it('under 600 px wide each title takes a row of its own under its tag and time (05 §4.11.4)', () => {
    // happy-dom draws no layout. "En ce moment" and the times beside a title left it a few
    // characters at 344 px wide (the Fold 4's cover screen); across the card it keeps its room.
    const phone = /@media \(width <= 599px\) \{([\s\S]*)\}\s*$/.exec(playerCss)?.[1] ?? '';
    expect(phone).toMatch(/\.programmes \{\s*grid-template-columns: auto minmax\(0, 1fr\);/);
    expect(phone).toMatch(
      /\.programmeTitle,\s*:root\[data-ui='touch'\] \.programmeProgress \{\s*grid-column: 1 \/ -1;/,
    );
    // Only as wide as its text, from the interface's side: an Arabic title lines up (05 §7.6).
    expect(playerCss).toMatch(
      /\.programmeTitle \{[^}]*justify-self: start;[^}]*max-inline-size: 100%;/,
    );
  });
});
