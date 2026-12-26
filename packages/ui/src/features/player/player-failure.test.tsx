// When the playback fails, the player's table stays (US-51c, UI-18; 05 §4.14), in the real shell and focus
// engine over the stand-in controller and a manual Clock: the wall says what failed, by its name, and the
// keys stand on one line, Try again first, then the player's own; a failed live channel zaps on from every
// key with Up, Down and CH±, by the mouse and the finger, and starts the next channel normally (a refusal
// of that one still gets its busy retry and its own words); Try again plays the same channel again; a
// failed film goes on from its place. Back leaves from any key.
// "Reconnecting… (n of 3)" keeps its place in the table. ⋯ More (US-45d) stays (CHORE-PLAYER-13): its
// other app or link is the failed item's, the failure staying, and its dialog gives the focus back to it;
// where another app can help, it is offered first too. The channel list from a
// failed channel: player-guide.test.tsx; the swipe: player-gestures.test.tsx; Next episode from a
// failed episode: player-next.test.tsx; the boxes in a real browser:
// player-failure-layout.browser.test.tsx. Placeholders only (AGENTS.md rule 2).
import type { BusyRefusal } from '@salon/core/app';
import { appError, type AppError } from '@salon/core/domain';
import {
  writable,
  type ExternalKind,
  type ExternalOutcome,
  type PlayContext,
  type UiMode,
} from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor, wordsFor } from '../errors/test-support.ts';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { tracksEn } from '../tracks/messages.en.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import tableStyles from './table.module.css';
import {
  FILM,
  handOver,
  HOME_TITLE,
  liveChannels,
  ROUTE,
  settle,
  haltOf,
  moreRows,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const LIST = liveChannels(6);
const FAILED = appError('STREAM_FAILED', 'play');
const BUSY = appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 });
/** The two buttons of the live row a channel from a list of six has, before a second channel. */
const ROW = ['channel-up', 'channel-down'];

/** Channel 14 (the fourth of six), opened from its category as Live TV opens it, playing. */
async function channel(
  uiMode: UiMode = 'tv',
  options: {
    readonly locale?: 'fr-FR';
    readonly busy?: ReturnType<typeof refusals>;
    /** What the device offers besides playing here (⋯ More, US-45d); none by default. */
    readonly external?: readonly ExternalKind[];
  } = {},
): Promise<{ p: Player; ctx: PlayContext }> {
  const p = await startPlayer({
    uiMode,
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...(options.busy === undefined ? {} : { busyRetry: options.busy }),
  });
  if (options.external !== undefined) p.playback.externalOptions.mockReturnValue(options.external);
  const ctx = await p.openContext(zapContextOf(LIST, 3));
  p.act(() => p.playback.playing());
  return { p, ctx };
}

const refusals = () => writable<BusyRefusal | null>(null);

/** The controller gives up on `ctx`: the release, then `failed`. */
function fail(p: Player, ctx: PlayContext, error: AppError = FAILED): void {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() => p.playback.state.set({ s: 'failed', ctx, error, external: [] }));
}

/** Right to the key `to`, along the only line of keys. */
function walk(p: Player, to: string): void {
  for (let i = 0; i < 9 && p.focused() !== to; i++) p.press('right');
  expect(p.focused()).toBe(to);
}

const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
const byClass = (p: Player, name: string): HTMLElement | null =>
  p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
/** The programme's line of the TV's live table. */
const tableLine = (p: Player): string =>
  p.host.querySelector(`.${tableStyles.what ?? 'none'}`)?.textContent ?? '';
const statusChip = (p: Player): string => byClass(p, 'statusBar')?.textContent ?? '';

describe('a failed live channel: its words above the bottom row, the row still there', () => {
  it('TV: the wall says it, naming the channel; Try again before the player’s own keys, the focus on it (UI-18)', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Channel 14'));
    // Next channel is CH+ and Up, and the remote has its own Back: no key for either.
    expect(haltOf(p)?.keys).toEqual([labelFor('retry')]);
    expect(p.shown()).toBe(true);
    expect(p.button(playerEn['player.channel.up'])).toBeDefined();
    expect(p.button(playerEn['player.channel.down'])).toBeDefined();
    expect(() => p.button(playerEn['player.close'])).toThrow();
    expect(p.banner()).toBeNull();
    expect(p.focused()).toBe('retry');
  });

  it('TV: Right walks from Try again to the player’s keys and Left comes back; Back leaves from any of them', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    p.press('right');
    expect(ROW).toContain(p.focused());
    p.press('left');
    expect(p.focused()).toBe('retry');
    p.press('left');
    expect(p.focused()).toBe('retry');
    p.press('right');
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    expect(p.playback.stop).toHaveBeenCalledWith('back');
  });

  it('by keys: OK on ▲ in the row tunes the next channel 400 ms later, which starts normally', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    walk(p, 'channel-up');
    p.press('ok');
    // The table names it at once; the wall goes, "Starting…" in the table (05 §4.11.3).
    expect(p.banner()).toContain('Channel 15');
    expect(tableLine(p)).toBe(playerEn['player.starting']);
    expect(haltOf(p)).toBeNull();
    expect(p.playback.tuned).toEqual([]);
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 15']);
    p.act(() => p.playback.playing());
    expect(heading(p)).toContain('Channel 15');
    expect(haltOf(p)).toBeNull();
    expect(p.focused()).toBe('picture');
  });

  it.each(['tv', 'desktop'] as const)(
    '%s: Up and Down zap from every key, as CH+ and CH− (UI-18)',
    async (uiMode) => {
      for (const from of ['retry', 'channel-down']) {
        for (const key of ['up', 'down', 'channelUp', 'channelDown'] as const) {
          const { p, ctx } = await channel(uiMode);
          fail(p, ctx);
          expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Channel 14'));
          // Next channel is a half of the channel key, in its place still.
          expect(haltOf(p)?.keys).toEqual(
            uiMode === 'tv' ? [labelFor('retry')] : [labelFor('retry'), labelFor('back')],
          );
          expect(p.button(playerEn['player.channel.up'])).toBeDefined();
          expect(p.focused()).toBe('retry');
          walk(p, from);
          p.press(key);
          p.clock.advance(400);
          const wanted = key === 'up' || key === 'channelUp' ? 'Channel 15' : 'Channel 13';
          expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual([wanted]);
          stopPlayers();
        }
      }
    },
  );

  it('Try again plays the same channel again, through the controller', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    p.playback.play.mockClear();
    p.press('ok');
    expect(p.playback.play).toHaveBeenCalledTimes(1);
    expect(p.playback.play.mock.lastCall?.[0].itemKey).toBe(ctx.itemKey);
    expect(haltOf(p)).toBeNull();
    expect(p.focused()).toBe('picture');
  });

  it('the next channel refused: its busy retry is told, then its own panel, the row still there', async () => {
    const busy = refusals();
    const { p, ctx } = await channel('tv', { busy });
    fail(p, ctx);
    p.act(() => p.button(playerEn['player.channel.up']).click());
    p.clock.advance(400);
    const [next] = p.playback.tuned;
    if (next === undefined) throw new Error('nothing tuned');
    // The controller lets the stream go, names the refused start and tries once more 3 s later.
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
    p.act(() => busy.set({ itemKey: next.itemKey }));
    expect(statusChip(p)).toBe(playerEn['player.busy.retry']);
    expect(haltOf(p)).toBeNull();
    p.act(() => p.playback.state.set({ s: 'starting', ctx: next, route: ROUTE, since: 3_000 }));
    fail(p, next, BUSY);
    expect(statusChip(p)).toBe('');
    expect(haltOf(p)?.words).toContain(wordsFor(BUSY, { live: true }).title);
    expect(p.button(playerEn['player.channel.up'])).toBeDefined();
    expect(p.focused()).toBe('retry');
  });

  it('touch: every button takes a tap; ▲ zaps on, Try again plays again; in French', async () => {
    const { p, ctx } = await channel('touch', { locale: 'fr-FR' });
    fail(p, ctx);
    // Back is the round key at the top, and the next channel a half of the channel key (UI-18).
    expect(haltOf(p)?.keys).toEqual([labelFor('retry', 'fr')]);
    expect(p.button(playerFr['player.close'])).toBeDefined();
    p.act(() => p.button(playerFr['player.channel.up']).click());
    expect(p.banner()).toContain('Channel 15');
    p.clock.advance(400);
    const [next] = p.playback.tuned;
    if (next === undefined) throw new Error('nothing tuned');
    fail(p, next);
    p.playback.play.mockClear();
    p.act(() => p.button(labelFor('retry', 'fr')).click());
    expect(p.playback.play.mock.lastCall?.[0].itemKey).toBe(next.itemKey);
  });

  it('the picture under it has no name to give: out of the accessibility tree, a tap or a key changes nothing (CHORE-PLAYER-12)', async () => {
    for (const uiMode of ['tv', 'desktop', 'touch'] as const) {
      const { p, ctx } = await channel(uiMode);
      const picture = p.picture();
      expect(picture.getAttribute('aria-hidden')).toBeNull();
      expect(picture.getAttribute('aria-label')).not.toBeNull();
      fail(p, ctx);
      const panel = p.text();
      expect(picture.getAttribute('aria-hidden')).toBe('true');
      expect(picture.hasAttribute('aria-label')).toBe(false);
      // A tap or a click beside the panel, then a key in the row: the name never comes back to
      // "Show the controls" / "Hide the controls", and nothing on screen changed.
      p.act(() => picture.click());
      expect(picture.getAttribute('aria-hidden')).toBe('true');
      expect(picture.hasAttribute('aria-label')).toBe(false);
      // Up and Down zap (UI-18): Right stays among the keys.
      p.press('right');
      p.act(() => picture.click());
      expect(picture.hasAttribute('aria-label')).toBe(false);
      expect(p.shown()).toBe(true);
      expect(p.text()).toBe(panel);
      // Try again: a name again as the next start shows its state.
      p.act(() => p.button(labelFor('retry')).click());
      expect(picture.getAttribute('aria-hidden')).toBeNull();
      expect(picture.getAttribute('aria-label')).not.toBeNull();
      stopPlayers();
    }
  });

  it('reconnecting says so in the table, no chip and no panel', async () => {
    const { p, ctx } = await channel('tv');
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 2 }));
    expect(tableLine(p)).toBe('Reconnecting… (2 of 3)');
    expect(statusChip(p)).toBe('');
    expect(haltOf(p)).toBeNull();
    fail(p, ctx);
    expect(statusChip(p)).toBe('');
    expect(haltOf(p)).not.toBeNull();
  });
});

describe('a failed film: Try again, Back and the controls that still make sense', () => {
  async function failedFilm(uiMode: UiMode) {
    const p = await startPlayer({ uiMode });
    const ctx = await p.open(FILM);
    p.act(() => {
      p.playback.position.set({ current: 1500, duration: 6000 });
      p.playback.playing();
    });
    fail(p, ctx);
    return p;
  }

  it('desktop: ‹ Close over the panel; no seek bar or transport once the stream is gone', async () => {
    const p = await failedFilm('desktop');
    // It names the film, and says that its place is kept (UI-18).
    expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Film 92002'));
    expect(haltOf(p)?.words).toContain(wordsFor(FAILED, { afterPlay: true }).sentence);
    expect(haltOf(p)?.words).toMatch(/Your place is kept, at 25\smin/);
    expect(haltOf(p)?.keys).toEqual([labelFor('retry'), labelFor('back')]);
    expect(p.shown()).toBe(true);
    expect(p.slider()).toBeNull();
    expect(() => p.button(playerEn['player.pause'])).toThrow();
    expect(p.focused()).toBe('retry');
    // Back is among the keys, not over them; nothing is over or under their line.
    p.press('up');
    p.press('down');
    expect(p.focused()).toBe('retry');
    p.press('right');
    p.press('down');
    expect(p.focused()).toBe('back');
    p.press('left');
    expect(p.focused()).toBe('retry');
    // Try again goes on from the place it stopped (BUG-SEEK-1).
    p.press('ok');
    expect(p.playback.play.mock.lastCall?.[0].startAtSec).toBe(1500);
  });

  it('TV: Back from the panel leaves; touch: ‹ Close leaves with a tap', async () => {
    const tv = await failedFilm('tv');
    tv.press('back');
    await settle();
    expect(tv.text()).toContain(HOME_TITLE);
    stopPlayers();
    const touch = await failedFilm('touch');
    expect(touch.focused()).toBe('retry');
    touch.act(() => touch.button(playerEn['player.close']).click());
    await settle();
    expect(touch.text()).toContain(HOME_TITLE);
  });

  it('touch: the top bar keeps ‹ Close and drops its Subtitles icon once the stream is gone', async () => {
    const p = await startPlayer({ uiMode: 'touch', subtitleFiles: true });
    const ctx = await p.open(FILM);
    p.act(() => p.playback.playing());
    const subtitles = tracksEn['tracks.subtitles.now']('Off');
    expect(p.button(subtitles)).toBeDefined();
    fail(p, ctx);
    expect(() => p.button(subtitles)).toThrow();
    expect(p.button(playerEn['player.close'])).toBeDefined();
    expect(p.focused()).toBe('retry');
  });
});

describe('⋯ More under a failure (CHORE-PLAYER-13): it stays, for the item that failed', () => {
  const MORE = playerEn['player.more'];
  const APP = streamLinkEn['link.app'];
  const COPY = streamLinkEn['link.copy'];
  const UNSUPPORTED = appError('FORMAT_UNSUPPORTED', 'play');
  const more = (p: Player): HTMLButtonElement | null =>
    p.host.querySelector<HTMLButtonElement>(`button[aria-label="${MORE}"]`);
  const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
  const anywhere = (text: string): HTMLButtonElement => {
    const found = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    );
    if (found === undefined) throw new Error(`no "${text}" button`);
    return found;
  };

  /** OK on the focused control, as the remote presses it. */
  async function ok(p: Player): Promise<void> {
    p.press('ok');
    p.press('ok', 'up');
    await settle();
  }

  it('TV: a failed channel keeps ⋯ at the end of its keys; Right reaches it, and goes no further', async () => {
    const { p, ctx } = await channel('tv', { external: ['android-intent'] });
    fail(p, ctx);
    expect(more(p)?.closest(`.${styles.liveRow ?? 'none'}`)).not.toBeNull();
    expect(more(p)?.textContent).toBe(playerEn['player.table.more']);
    walk(p, 'more');
    p.press('right');
    expect(p.focused()).toBe('more');
  });

  it('TV: Open in another app from ⋯ hands over the channel that failed; its panel stays, the focus back on ⋯', async () => {
    const { p, ctx } = await channel('tv', { external: ['android-intent'] });
    p.playback.openExternally.mockImplementation((_kind, failed) =>
      handOver(p.playback, failed).then((): ExternalOutcome => ({ result: 'opened' })),
    );
    fail(p, ctx);
    walk(p, 'more');
    await ok(p);
    expect(moreRows()).toContain(APP);
    p.act(() => anywhere(APP).click());
    await settle();
    // The warning the first time, then the other app.
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    await ok(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', ctx);
    // The controller keeps the failure (BUG-PLY-12): nothing stopped, never "Playback stopped".
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Channel 14'));
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('more');
    // The row still zaps on from it.
    p.press('channelUp');
    expect(p.banner()).toContain('Channel 15');
  });

  it('desktop: a failed film’s row ends with ⋯; Copy stream link gives the failed film’s link, the panel stays', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    p.playback.externalOptions.mockReturnValue(['copy-link']);
    const source = {
      url: 'http://provider.example:8080/movie/USER/PASS/92002.mkv',
      mode: 'vod',
      container: 'mkv',
    } as const;
    p.playback.openExternally.mockImplementation((_kind, failed) =>
      handOver(p.playback, failed).then((): ExternalOutcome => ({ result: 'show-link', source })),
    );
    const ctx = await p.open(FILM);
    p.act(() => p.playback.playing());
    fail(p, ctx);
    expect(p.focused()).toBe('retry');
    // One line of keys: ⋯ after Try again and Back.
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('more');
    p.act(() => more(p)?.click());
    await settle();
    expect(moreRows()).toEqual([COPY]);
    p.act(() => anywhere(COPY).click());
    await settle();
    p.act(() => anywhere(streamLinkEn['link.warning.continue']).click());
    await settle();
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('copy-link', ctx);
    expect(document.querySelector('textarea')?.value).toBe(source.url);
    expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Film 92002'));
    p.act(() => anywhere(streamLinkEn['link.close']).click());
    await settle();
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Film 92002'));
    // Try again still goes on from the film's place.
    p.act(() => p.button(labelFor('retry')).click());
    expect(p.playback.play.mock.lastCall?.[0].itemKey).toBe(ctx.itemKey);
  });

  it('touch: the top bar keeps ⋯ beside ‹ Close, the Audio and Subtitles icons gone; in French', async () => {
    const { p, ctx } = await channel('touch', { locale: 'fr-FR', external: ['android-intent'] });
    const label = `button[aria-label="${playerFr['player.more']}"]`;
    expect(p.host.querySelector(label)?.closest(`.${styles.top ?? 'none'}`)).not.toBeNull();
    fail(p, ctx);
    expect(p.host.querySelector(label)?.closest(`.${styles.top ?? 'none'}`)).not.toBeNull();
    expect(p.button(playerFr['player.close'])).toBeDefined();
    expect(byClass(p, 'liveRow')?.querySelector(label)).toBeNull();
  });

  it('nothing offered (the TVs without another app, one saved account): More under a failure alone, for its details', async () => {
    const { p, ctx } = await channel('tv');
    expect(more(p)).toBeNull();
    fail(p, ctx);
    walk(p, 'more');
    await ok(p);
    expect(dialog()?.textContent).toContain('STREAM_FAILED');
  });

  it('TV: a format this device can’t play: Open in another app first in the panel, in ⋯ too; the focus comes back to the panel’s once its dialog has gone', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    p.playback.externalOptions.mockReturnValue(['android-intent']);
    const ctx = await p.open({ ...FILM, container: 'avi' });
    let give: (outcome: ExternalOutcome) => void = () => undefined;
    p.playback.openExternally.mockImplementation((_kind, failed) =>
      handOver(p.playback, failed).then(
        () =>
          new Promise<ExternalOutcome>((resolve) => {
            give = resolve;
          }),
      ),
    );
    p.act(() =>
      p.playback.state.set({ s: 'failed', ctx, error: UNSUPPORTED, external: ['android-intent'] }),
    );
    expect(haltOf(p)?.keys[0]).toBe(APP);
    expect(more(p)).not.toBeNull();
    expect(p.focused()).toBe('open-external');
    await ok(p);
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    await ok(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', ctx);
    p.act(() => give({ result: 'opened' }));
    await settle();
    expect(dialog()).toBeNull();
    expect(haltOf(p)?.words).toContain(wordsFor(UNSUPPORTED).title);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('open-external');
  });
});
