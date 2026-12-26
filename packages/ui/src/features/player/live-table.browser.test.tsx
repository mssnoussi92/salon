// The live player in a real Chromium with the real stylesheets
// (UI-18; 05 §4.11.3, §4.11.4): the table keeps its box, its words' places and the picture's through
// 20 zaps on slow data; the upright Fold's list and table dim, and the touch that lights them does
// nothing else; on the laptop Right opens the options sheet on the favourite; the channel list comes from its edge
// and never moves the picture; a finger zaps with the rocker. The TV's own: tv-live.browser.test.tsx.
// Placeholders only.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { tracksEn } from '../tracks/messages.en.ts';
import { DIM_AFTER_MS } from './table-layout.ts';
import { answer, openLive, playingLive, TRACKS } from './live-table.test-support.tsx';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import table from './table.module.css';
import { liveChannels, stopPlayers, trackOptions, type Player } from './test-support.tsx';

beforeAll(async () => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it, with the app's font.
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  await latinFontLoaded();
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
});

const SCREENS = [
  ['touch', 344, 882],
  ['touch', 412, 915],
  ['touch', 882, 344],
  ['touch', 884, 1104],
  ['touch', 1104, 884],
  ['desktop', 1366, 768],
  ['desktop', 860, 640],
  ['tv', 1920, 1080],
  ['tv', 1280, 720],
  ['tv', 960, 540],
] as const;

const find = (p: Player, selector: string): HTMLElement => {
  const found = p.host.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const part = (p: Player, name: string): HTMLElement => find(p, `.${styles[name] ?? 'none'}`);
/** A control by its focus ID, a sheet's too. */
const byId = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-focus-id$="${id}"]`);
const press = (p: Player, id: string): void => {
  const target = byId(id);
  if (target === null) throw new Error(`no ${id}`);
  p.act(() => target.click());
};
const box = (element: Element): readonly number[] => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return [left, top, right, bottom].map(Math.round);
};

const LINES = ['times', 'ends', 'clock', 'threadBox', 'next'] as const;

/** Every second channel has a name too long for any line. */
const NAMES = liveChannels(20).map((channel, i) =>
  i % 2 === 0 ? channel : { ...channel, title: `${channel.title} Example Long Name UHD 4K Backup` },
);

describe('one height, always (UI-18): 20 zaps on slow data', () => {
  for (const [mode, width, height] of SCREENS) {
    it(`${mode} ${String(width)}×${String(height)}: the table and the picture keep their boxes`, async () => {
      const p = await playingLive({
        mode,
        size: [width, height],
        locale: 'fr-FR',
        accounts: ['Example A', 'Backup'],
        channels: NAMES,
      });
      if (!p.shown()) p.act(() => p.picture().click());
      await atRest();
      const places = () => ({
        table: box(part(p, 'slot')),
        title: box(part(p, 'title')).filter((_, i) => i % 2 === 1),
        keys: box(part(p, 'liveRow')),
        picture: box(find(p, 'video')),
        // The end's lines, by their heights: when it ends, the clock on that line, the thread, what is next.
        lines: LINES.map((name) => {
          const line = p.host.querySelector(`.${table[name] ?? 'none'}`);
          return line && box(line).filter((_, i) => i % 2 === 1);
        }),
      });
      const first = places();
      const seen = new Set<string>();
      for (let zap = 0; zap < 20; zap += 1) {
        p.press('channelUp');
        // Nothing is known of the channel but its name; then it starts, plays, and its programme comes.
        seen.add(JSON.stringify(places()));
        p.clock.advance(400);
        seen.add(JSON.stringify(places()));
        p.act(() => p.playback.playing());
        seen.add(JSON.stringify(places()));
        answer(p, zap % 3 === 0 ? 'A programme whose name is far too long for one line' : 'News');
        seen.add(JSON.stringify(places()));
      }
      expect([...seen]).toEqual([JSON.stringify(first)]);
    });
  }
});

describe('the upright Fold: always there, dimmed after 8 s (J17)', () => {
  const FOLD = { mode: 'touch', size: [884, 1104] } as const;
  /** A finger's touch on `target`, as the browser sends it. */
  function touch(p: Player, target: Element): void {
    const init = { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true };
    p.act(() => target.dispatchEvent(new PointerEvent('pointerdown', init)));
    p.act(() => target.dispatchEvent(new PointerEvent('pointerup', init)));
    p.act(() => target.dispatchEvent(new PointerEvent('click', init)));
  }
  const opacity = (p: Player): string => getComputedStyle(part(p, 'slot')).opacity;
  const rowOf = (p: Player, name: string): HTMLElement => {
    const row = [...p.host.querySelectorAll<HTMLElement>('[data-focus-index]')].find((each) =>
      each.textContent?.includes(name),
    );
    if (row === undefined) throw new Error(`no ${name}`);
    return row;
  };

  it('the first touch on a dimmed list lights it and changes no channel; the next one does', async () => {
    const p = await playingLive(FOLD);
    expect(opacity(p)).toBe('1');
    p.clock.advance(DIM_AFTER_MS);
    await atRest();
    expect(Number(opacity(p))).toBeCloseTo(0.75, 2);
    touch(p, rowOf(p, 'Channel 16'));
    await atRest();
    expect(opacity(p)).toBe('1');
    p.clock.advance(400);
    expect(p.playback.tuned).toEqual([]);
    expect(part(p, 'title').textContent).toContain('Channel 14');
    touch(p, rowOf(p, 'Channel 16'));
    p.clock.advance(400);
    expect(p.playback.last().item.title).toBe('Channel 16');
    // The list and the table stay where they were.
    expect(byId('/guide-list')).not.toBeNull();
  });

  it('stays lit while the channel starts', async () => {
    const p = await openLive(FOLD);
    p.clock.advance(DIM_AFTER_MS * 2);
    await atRest();
    expect(opacity(p)).toBe('1');
  });
});

describe('the options sheet (J6)', () => {
  const LAPTOP = { mode: 'desktop', size: [1366, 768], externals: ['copy-link'] } as const;

  it('laptop: Right then OK sets the favourite; Right again says how to remove it', async () => {
    const p = await playingLive(LAPTOP);
    p.press('right');
    await atRest();
    expect(byId('player-options.favourite')?.textContent).toBe(playerEn['player.options.add']);
    expect(document.activeElement).toBe(byId('player-options.favourite'));
    p.press('ok');
    await atRest();
    expect(byId('player-options.favourite')).toBeNull();
    p.press('right');
    await atRest();
    expect(byId('player-options.favourite')?.textContent).toBe(playerEn['player.options.remove']);
  });

  it('laptop: Sources with several accounts only; the evening; closes after 10 s without a press', async () => {
    const one = await playingLive(LAPTOP);
    one.press('right');
    await atRest();
    expect(byId('player-options.sources')).toBeNull();
    expect(byId('player-options.link')).not.toBeNull();
    stopPlayers();
    const p = await playingLive({ ...LAPTOP, accounts: ['Example A', 'Backup', 'Third'] });
    p.press('right');
    await atRest();
    expect(byId('player-options.sources')?.textContent).toContain('Example A');
    const sheet = document.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain(playerEn['player.options.tonight']);
    expect(sheet?.textContent).toContain('Example News at Night');
    p.clock.advance(10_000);
    await atRest();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.playback.stop).not.toHaveBeenCalled();
  });

  /** Track `name` of the sheet that is open. */
  const choice = (kind: 'audio' | 'text', name: string): HTMLElement => {
    const found = trackOptions(kind)?.find((each) => each.textContent?.startsWith(name) === true);
    if (found === undefined) throw new Error(`no ${name}`);
    return found;
  };

  it('laptop: Audio and Subtitles say what is on; each opens the sheet of both, and a choice plays', async () => {
    const p = await playingLive(LAPTOP);
    p.act(() => p.playback.tracks.set(TRACKS));
    p.press('right');
    await atRest();
    const audio = byId('player-options.audio')?.textContent;
    expect(audio).toContain(tracksEn['tracks.audio']);
    expect(audio).toContain('Français');
    const subtitles = byId('player-options.subtitles')?.textContent;
    expect(subtitles).toContain(tracksEn['tracks.subtitles']);
    expect(subtitles).toContain(tracksEn['tracks.off']);

    press(p, 'player-options.audio');
    await atRest();
    expect(byId('player-options.audio')).toBeNull();
    p.act(() => choice('audio', 'العربية').click());
    await atRest();
    expect(p.playback.selectAudio).toHaveBeenCalledExactlyOnceWith('audio-1');
    expect(p.playback.selectText).not.toHaveBeenCalled();
    p.press('back');
    await atRest();
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    p.press('right');
    await atRest();
    press(p, 'player-options.subtitles');
    await atRest();
    p.act(() => choice('text', 'العربية').click());
    expect(p.playback.selectText).toHaveBeenCalledExactlyOnceWith('text-0');
    expect(p.playback.selectAudio).toHaveBeenCalledTimes(1);
  });

  it('laptop: one sound and no subtitles, neither row', async () => {
    const p = await playingLive(LAPTOP);
    p.act(() => p.playback.tracks.set({ ...TRACKS, audio: TRACKS.audio.slice(0, 1), text: [] }));
    p.press('right');
    await atRest();
    expect(byId('player-options.favourite')).not.toBeNull();
    expect(byId('player-options.audio')).toBeNull();
    expect(byId('player-options.subtitles')).toBeNull();
  });

  it('touch: neither row, they are keys of their own', async () => {
    const p = await playingLive({ mode: 'touch', size: [412, 915] });
    p.act(() => p.playback.tracks.set(TRACKS));
    if (!p.shown()) p.act(() => p.picture().click());
    p.act(() => p.button(playerEn['player.more']).click());
    await atRest();
    expect(byId('player-options.favourite')).not.toBeNull();
    expect(byId('player-options.audio')).toBeNull();
    expect(byId('player-options.subtitles')).toBeNull();
  });
});

describe('the channel list, from its edge', () => {
  for (const [mode, width, height, edge] of [
    ['desktop', 1366, 768, 'start'],
    ['touch', 882, 344, 'end'],
    ['touch', 412, 915, 'foot'],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: from the ${edge}, the picture in its place`, async () => {
      const p = await playingLive({ mode, size: [width, height] });
      if (!p.shown()) p.act(() => p.picture().click());
      await atRest();
      const picture = box(find(p, 'video'));
      press(p, '/guide-open');
      await atRest();
      const list = byId('/guide-list');
      const sheet = list?.closest('[data-place]');
      if (list === null || sheet == null) throw new Error('no list');
      expect(sheet.getAttribute('data-place')).toBe(edge);
      const [left = 0, top = 0, right = 0] = box(list);
      const from = { start: left, end: width - right, foot: Math.max(left, width - right) }[edge];
      expect(from).toBeLessThan(40);
      // On the upright phone it stands under the picture.
      expect(top).toBeGreaterThanOrEqual(edge === 'foot' ? (picture[3] ?? height) : 0);
      expect(box(find(p, 'video'))).toEqual(picture);
    });
  }
});

describe('the rocker', () => {
  it('touch, in French: up and down zap, named for a screen reader', async () => {
    const p = await playingLive({ mode: 'touch', size: [412, 915], locale: 'fr-FR' });
    p.act(() => p.picture().click());
    p.act(() => p.button(playerFr['player.channel.up']).click());
    p.clock.advance(400);
    p.act(() => p.button(playerFr['player.channel.down']).click());
    p.act(() => p.button(playerFr['player.channel.down']).click());
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15', 'Channel 13']);
  });
});
