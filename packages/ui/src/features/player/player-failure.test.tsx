// When the playback fails, the controls stay (US-51c; OD-14 item 3), in the real shell and focus
// engine over the stand-in controller and a manual Clock: the failure's words show as a panel in
// the controls, between the top bar and the bottom row, never in place of the player; a failed
// live channel keeps its row (▲ ▼, Last channel), zaps on from it by keys, the mouse and the
// finger, and starts the next channel normally (a refusal of that one still gets its busy retry
// and its own panel); Try again plays the same channel again; a failed film keeps ‹ Close, Try
// again and Back. By keys the focus lands on the panel's first action, Down reaches the row and
// Up the top bar, Back from the row comes back to the panel and Back from the panel leaves.
// "Reconnecting… (n of 3)" keeps its place in the state chip. ⋯ More (US-45d) stays under the
// panel (CHORE-PLAYER-13): its other app or link is the failed item's, the panel staying, and its
// dialog gives the focus back to it; where another app can help, the panel offers it first too,
// and its dialog gives the focus back to the panel's. The channel list from a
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

/** The panel's root: the element with its title. */
function panelOf(p: Player): HTMLElement | null {
  return p.host.querySelector('h2')?.parentElement ?? null;
}

/** The panel's buttons, in order (Details last). */
const panelButtons = (p: Player): string[] =>
  Array.from(panelOf(p)?.querySelectorAll('button') ?? [], (b) => b.textContent ?? '');

const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
const byClass = (p: Player, name: string): HTMLElement | null =>
  p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
/** The programme's line of the TV's live table. */
const tableLine = (p: Player): string =>
  p.host.querySelector(`.${tableStyles.what ?? 'none'}`)?.textContent ?? '';
const statusChip = (p: Player): string => byClass(p, 'statusBar')?.textContent ?? '';

/** `a` comes before `b` in the page. */
const before = (a: Node, b: Node): boolean =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('a failed live channel: its words above the bottom row, the row still there', () => {
  it('TV: the panel in the controls, under the top bar and over ▲ ▼; the focus on Try again', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    const words = wordsFor(FAILED, { live: true, afterPlay: true });
    expect(p.text()).toContain(words.title);
    expect(panelButtons(p)).toEqual([
      labelFor('retry'),
      labelFor('next-channel'),
      labelFor('back'),
      'Details',
    ]);
    // In the controls, shown with them (never in place of the player), between its two bars.
    const panel = panelOf(p);
    const controls = byClass(p, 'controls');
    const top = byClass(p, 'top');
    const row = byClass(p, 'liveRow');
    if (panel === null || controls === null || top === null || row === null) {
      throw new Error('no panel, controls, top bar or row');
    }
    expect(p.shown()).toBe(true);
    expect(controls.contains(panel)).toBe(true);
    expect(before(top, panel) && before(panel, row)).toBe(true);
    expect(panel.closest(`.${styles.failure ?? 'none'}`)).not.toBeNull();
    expect(p.button(playerEn['player.channel.up'])).toBeDefined();
    expect(p.button(playerEn['player.channel.down'])).toBeDefined();
    expect(p.button(playerEn['player.close'])).toBeDefined();
    // The top bar names the channel; the banner gives way to the panel.
    expect(heading(p)).toContain('Channel 14');
    expect(p.banner()).toBeNull();
    expect(p.focused()).toBe('retry');
    // No place in the page for the old one: the panel in place of the picture is gone.
    expect(byClass(p, 'panel')).toBeNull();
  });

  it('by keys: Down reaches the row and Up the top bar; Back from the row to the panel, then leaves', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    expect(p.focused()).toBe('retry');
    expect(p.press('right')).toBe(true);
    expect(p.focused()).toBe('next-channel');
    p.press('down');
    expect(ROW).toContain(p.focused());
    // A key in the row shows the controls (the model's store): the focus stays in the row. Down
    // there goes nowhere (the picture under the panel would zap on Up).
    p.press('left');
    p.press('right');
    p.press('down');
    expect(ROW).toContain(p.focused());
    expect(p.playback.zap).not.toHaveBeenCalled();
    // Up comes back on the panel's first action (it is always entered there, 05 §4.14.1).
    p.press('up');
    expect(p.focused()).toBe('retry');
    p.press('up');
    expect(p.focused()).toBe('close');
    p.press('up');
    expect(p.focused()).toBe('close');
    p.press('down');
    expect(p.focused()).toBe('retry');
    p.press('down');
    p.press('back');
    expect(p.focused()).toBe('retry');
    expect(p.text()).not.toContain(HOME_TITLE);
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    expect(p.playback.stop).toHaveBeenCalledWith('back');
  });

  it('by keys: OK on ▲ in the row tunes the next channel 400 ms later, which starts normally', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    p.press('down');
    p.press('left');
    expect(p.focused()).toBe('channel-up');
    p.press('ok');
    // The table names it at once; the panel goes, "Starting…" in the table (05 §4.11.3).
    expect(p.banner()).toContain('Channel 15');
    expect(tableLine(p)).toBe(playerEn['player.starting']);
    expect(panelOf(p)).toBeNull();
    expect(p.playback.tuned).toEqual([]);
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 15']);
    p.act(() => p.playback.playing());
    expect(heading(p)).toContain('Channel 15');
    expect(panelOf(p)).toBeNull();
    expect(p.focused()).toBe('picture');
  });

  it('TV: CH+ and CH− zap from the panel; Up and Down never do', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    p.press('down');
    p.press('up');
    expect(p.playback.zap).not.toHaveBeenCalled();
    expect(p.press('channelDown')).toBe(true);
    expect(p.banner()).toContain('Channel 13');
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 13']);
  });

  it('the laptop: the wall says it, naming the channel; Up and Down zap from every key, as CH+ and CH− (UI-18)', async () => {
    for (const key of ['up', 'down', 'channelUp', 'channelDown'] as const) {
      const { p, ctx } = await channel('desktop');
      fail(p, ctx);
      expect(haltOf(p)?.words).toContain(playerEn['player.fail.stopped']('Channel 14'));
      // Next channel is a half of the channel key, in its place still.
      expect(haltOf(p)?.keys).toEqual([labelFor('retry'), labelFor('back')]);
      expect(p.button(playerEn['player.channel.up'])).toBeDefined();
      expect(p.focused()).toBe('retry');
      p.press('right');
      p.press(key);
      p.clock.advance(400);
      const wanted = key === 'up' || key === 'channelUp' ? 'Channel 15' : 'Channel 13';
      expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual([wanted]);
      stopPlayers();
    }
  });

  it('Try again plays the same channel again, through the controller', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    p.playback.play.mockClear();
    p.press('ok');
    expect(p.playback.play).toHaveBeenCalledTimes(1);
    expect(p.playback.play.mock.lastCall?.[0].itemKey).toBe(ctx.itemKey);
    expect(panelOf(p)).toBeNull();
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
    expect(panelOf(p)).toBeNull();
    p.act(() => p.playback.state.set({ s: 'starting', ctx: next, route: ROUTE, since: 3_000 }));
    fail(p, next, BUSY);
    expect(statusChip(p)).toBe('');
    expect(p.text()).toContain(wordsFor(BUSY, { live: true }).title);
    expect(heading(p)).toContain('Channel 15');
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
      // Down zaps on the laptop (UI-18): Right stays among the keys.
      p.press(uiMode === 'tv' ? 'down' : 'right');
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
    expect(panelOf(p)).toBeNull();
    fail(p, ctx);
    expect(statusChip(p)).toBe('');
    expect(panelOf(p)).not.toBeNull();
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

  it('TV: a failed channel keeps ⋯ at the end of its row; Down from the panel still reaches ▲ ▼, Right then ⋯', async () => {
    const { p, ctx } = await channel('tv', { external: ['android-intent'] });
    expect(more(p)?.closest(`.${styles.liveRow ?? 'none'}`)).not.toBeNull();
    fail(p, ctx);
    expect(more(p)?.closest(`.${styles.liveRow ?? 'none'}`)).not.toBeNull();
    expect(p.focused()).toBe('retry');
    p.press('down');
    expect(ROW).toContain(p.focused());
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('more');
    // Down stays in the row; Back goes to the panel.
    p.press('down');
    expect(p.focused()).toBe('more');
    p.press('back');
    expect(p.focused()).toBe('retry');
  });

  it('TV: Open in another app from ⋯ hands over the channel that failed; its panel stays, the focus back on ⋯', async () => {
    const { p, ctx } = await channel('tv', { external: ['android-intent'] });
    p.playback.openExternally.mockImplementation((_kind, failed) =>
      handOver(p.playback, failed).then((): ExternalOutcome => ({ result: 'opened' })),
    );
    fail(p, ctx);
    const words = wordsFor(FAILED, { live: true, afterPlay: true });
    p.press('down');
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('more');
    await ok(p);
    expect(moreRows()).toEqual([APP]);
    await ok(p);
    // The warning the first time, then the other app.
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    await ok(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', ctx);
    // The controller keeps the failure (BUG-PLY-12): nothing stopped, never "Playback stopped".
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(words.title);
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

  it('nothing offered (the TVs without another app, one saved account): no ⋯ under the panel either', async () => {
    const { p, ctx } = await channel('tv');
    expect(more(p)).toBeNull();
    fail(p, ctx);
    expect(more(p)).toBeNull();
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
    expect(panelButtons(p)[0]).toBe(APP);
    expect(more(p)).not.toBeNull();
    expect(p.focused()).toBe('open-external');
    await ok(p);
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    await ok(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', ctx);
    p.act(() => give({ result: 'opened' }));
    await settle();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(wordsFor(UNSUPPORTED).title);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('open-external');
  });
});
