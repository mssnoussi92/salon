// The live player on the TV in a real Chromium with the real stylesheets (UI-18; 05 §4.11.3, §5.9): the table
// over the foot of the picture after a zap, which never takes the focus and says all it has whole; the paths of
// the remote (3, 7 and 9), key by key; the options with the accounts, asked only once the focus is on one, and
// the evening's lines whole; the channel list on its edge, a channel's sheet from it, Back one at a time; no
// shadow and no blur over the picture. That its box never changes: live-table.browser.test.tsx. Placeholders
// only.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import { appFontCss, latinFontLoaded } from '../../styles/test-support.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { answer, playingLive, TRACKS, type LiveScene } from './live-table.test-support.tsx';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import tableStyles from './table.module.css';
import playerStyles from './player.module.css';
import { liveChannels, stopPlayers, trackOptions, type Player } from './test-support.tsx';
import { BANNER_MS } from './zapping.ts';

beforeAll(async () => {
  const global = document.createElement('style');
  global.textContent = [tokensCss, appFontCss(), baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
  await latinFontLoaded();
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
  document.documentElement.removeAttribute('data-effects');
});

const SIZES = [
  [1920, 1080],
  [1280, 720],
  [960, 540],
] as const;
const TWO = ['Example A', 'Backup'] as const;

const tv = (scene: Partial<LiveScene> = {}): Promise<Player> => {
  // As the TV has it (05 §2.7): no shadow is cast.
  document.documentElement.setAttribute('data-effects', 'low');
  return playingLive({ mode: 'tv', size: [1920, 1080], ...scene });
};

const find = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const part = (name: string): HTMLElement => find(`.${tableStyles[name] ?? 'none'}`);
const slot = (): HTMLElement => find(`.${playerStyles['slot'] ?? 'none'}`);
const byId = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-focus-id$="${id}"]`);
const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const box = (element: Element): DOMRect => element.getBoundingClientRect();

async function keys(p: Player, ...pressed: readonly Parameters<Player['press']>[0][]) {
  for (const key of pressed) {
    p.press(key);
    await atRest();
  }
}

/** What lies on the picture is matter alone: nothing the TV's GPU would blend at each frame. */
function expectPlain(root: Element): void {
  for (const each of [root, ...root.querySelectorAll('*')]) {
    const style = getComputedStyle(each);
    // A ring drawn with no blur is an edge, not a shadow.
    const blurred = [...style.boxShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/g)].filter(
      (found) => Number(found[3]) > 0 && !style.boxShadow.includes('inset'),
    );
    expect(blurred.length === 0 ? '' : `${each.className}: ${style.boxShadow}`).toBe('');
    expect(style.filter).toBe('none');
    expect(style.getPropertyValue('backdrop-filter') || 'none').toBe('none');
  }
}

describe('the table over the picture', () => {
  for (const [width, height] of SIZES) {
    it(`${String(width)}×${String(height)}, in French: whole, at the foot, for the eye alone`, async () => {
      const long = liveChannels(20).map((channel) => ({
        ...channel,
        title: `${channel.title} Example Long Name UHD 4K`,
      }));
      const p = await tv({
        size: [width, height],
        locale: 'fr-FR',
        accounts: TWO,
        channels: long,
      });
      await keys(p, 'up');
      p.clock.advance(400);
      p.act(() => p.playback.playing());
      answer(p, 'A programme whose name is far too long for one line of the table');
      await atRest();
      const table = box(slot());
      expect(table.bottom).toBeLessThanOrEqual(height + 0.5);
      expect(table.top).toBeGreaterThan(height / 2);
      const inside = [...slot().querySelectorAll('*')].map(box).filter((each) => each.width > 1);
      for (const each of inside) {
        expect(each.left).toBeGreaterThanOrEqual(table.left - 0.5);
        expect(each.right).toBeLessThanOrEqual(table.right + 0.5);
      }
      // The account is whole, the channel's name is the one cut.
      const source = part('source');
      expect(source.textContent).toContain('Example A');
      expect(source.scrollWidth).toBeLessThanOrEqual(source.clientWidth);
      expect(slot().querySelector('button')).toBeNull();
      expect(p.focused()).toBe('picture');
      expectPlain(slot());
      p.clock.advance(BANNER_MS);
      await atRest();
      expect(slot().querySelector('[data-on]') ?? slot().closest('[data-on]')).toBeNull();
      expect(p.focused()).toBe('picture');
    });
  }

  it('a programme nobody knows: nothing is said of it, not even that it is live', async () => {
    const p = await tv();
    await keys(p, 'up');
    p.clock.advance(400);
    p.act(() => p.playback.playing());
    await atRest();
    expect(part('what').textContent).toBe('');
  });

  it('path 3: Up, Left back, OK and OK on the list, each from the picture', async () => {
    const p = await tv();
    p.press('up');
    p.clock.advance(400);
    p.act(() => p.playback.playing());
    p.press('left');
    p.clock.advance(400);
    p.act(() => p.playback.playing());
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15', 'Channel 14']);
    await keys(p, 'ok', 'down', 'ok');
    expect(p.playback.last().item.title).toBe('Channel 15');
    expect(p.focused()).toBe('picture');
  });
});

describe('the options (J6)', () => {
  it('path 9: Right, OK sets the favourite; path 7: Right, Down, OK, Down, OK the other sound', async () => {
    const p = await tv({ accounts: TWO });
    p.act(() => p.playback.tracks.set(TRACKS));
    await keys(p, 'right');
    expect(byId('player-options.favourite')?.textContent).toBe(playerEn['player.options.add']);
    await keys(p, 'ok', 'right');
    expect(byId('player-options.favourite')?.textContent).toBe(playerEn['player.options.remove']);
    await keys(p, 'back', 'right', 'down', 'ok', 'down', 'ok');
    expect(p.playback.selectAudio).toHaveBeenCalledExactlyOnceWith('audio-1');
    expect(trackOptions('text')).not.toBeNull();
  });

  it('no account is asked before the focus is on one', async () => {
    const asked = vi.fn();
    const p = await tv({ accounts: TWO, asked });
    await keys(p, 'right');
    expect(dialog()?.textContent).toContain('Backup');
    expect(asked).not.toHaveBeenCalled();
    await keys(p, 'down');
    expect(p.focused()).toContain('.source-');
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('CH+ zaps on under it; it closes 10 s after the last press', async () => {
    const p = await tv();
    await keys(p, 'right', 'channelUp');
    p.clock.advance(400);
    await atRest();
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15']);
    expect(dialog()?.textContent).toContain('Channel 15');
    p.clock.advance(10_000);
    await atRest();
    expect(dialog()).toBeNull();
    expect(p.focused()).toBe('picture');
  });

  for (const [width, height] of SIZES) {
    for (const accounts of [TWO, [...TWO, 'Third', 'Fourth']]) {
      it(`${String(width)}×${String(height)}, ${String(accounts.length)} accounts, in French: no row and no line of the evening is cut`, async () => {
        const p = await tv({
          size: [width, height],
          locale: 'fr-FR',
          accounts,
          externals: ['android-intent'],
        });
        p.act(() => p.playback.tracks.set(TRACKS));
        await keys(p, 'right');
        const sheet = dialog();
        if (sheet === null) throw new Error('no sheet');
        const at = box(sheet);
        expect(at.right).toBeLessThanOrEqual(width + 0.5);
        const lines = [...sheet.querySelectorAll('button, li')].map(box);
        expect(lines.length).toBeGreaterThanOrEqual(accounts.length + 3);
        for (const line of lines) {
          expect(line.top).toBeGreaterThanOrEqual(-0.5);
          expect(line.bottom).toBeLessThanOrEqual(height + 0.5);
        }
        expectPlain(sheet);
      });
    }
  }
});

describe('the channel list', () => {
  for (const [width, height] of SIZES) {
    it(`${String(width)}×${String(height)}: 860 wide from the start edge, the picture as it was`, async () => {
      const p = await tv({ size: [width, height] });
      const unit = width / 1920;
      const picture = box(find('video'));
      await keys(p, 'ok');
      const list = byId('/guide-list');
      const sheet = list?.closest('[data-place]');
      if (list === null || sheet == null) throw new Error('no list');
      expect(sheet.getAttribute('data-place')).toBe('start');
      const panel = byId('/guide-channels');
      if (panel === null) throw new Error('no panel');
      expect(box(panel).left).toBeLessThanOrEqual(1);
      expect(Math.abs(box(panel).width - 860 * unit)).toBeLessThanOrEqual(1.5);
      const rows = [...list.querySelectorAll('[data-focus-index]')].map(box);
      expect(rows.length).toBeGreaterThan(5);
      for (const row of rows) expect(Math.abs(row.height - 116 * unit)).toBeLessThanOrEqual(1.5);
      expect(box(find('video'))).toEqual(picture);
      expectPlain(sheet);
    });
  }

  it('Right opens that channel’s sheet, Left the categories; Back closes one at a time', async () => {
    const p = await tv({ locale: 'fr-FR' });
    await keys(p, 'ok', 'down', 'right');
    expect(dialog()?.textContent).toContain('Channel 15');
    expect(p.focused()).toBe('live-channel.favourite');
    await keys(p, 'back');
    expect(dialog()).toBeNull();
    expect(p.focused()).toBe('guide-list');
    await keys(p, 'left');
    expect(p.focused()).toBe('guide-rail');
    expect(byId('/guide-categories')?.textContent).toContain(playerFr['player.guide.categories']);
    await keys(p, 'back');
    expect(p.focused()).toBe('guide-list');
    await keys(p, 'back');
    expect(byId('/guide-list')).toBeNull();
    expect(p.focused()).toBe('picture');
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.playback.play).toHaveBeenCalledTimes(1);
  });
});
