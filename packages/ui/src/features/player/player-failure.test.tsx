// When the playback fails, the controls stay (US-51c; OD-14 item 3), in the real shell and focus
// engine over the stand-in controller and a manual Clock: the failure's words show as a panel in
// the controls, between the top bar and the bottom row, never in place of the player; a failed
// live channel keeps its row (▲ ▼, Last channel), zaps on from it by keys, the mouse and the
// finger, and starts the next channel normally (a refusal of that one still gets its busy retry
// and its own panel); Try again plays the same channel again; a failed film keeps ‹ Close, Try
// again and Back. By keys the focus lands on the panel's first action, Down reaches the row and
// Up the top bar, Back from the row comes back to the panel and Back from the panel leaves.
// "Reconnecting… (n of 3)" keeps its place in the state chip. ⋯ More stays (US-45d): it hands the
// failed item to another app, the panel staying, and a closed menu or dialog gives the focus back
// to its opener, ⋯ or the panel's own Open in another app, never to Try again. The channel list
// from a failed channel: player-guide.test.tsx; the swipe: player-gestures.test.tsx; Next episode
// from a failed episode: player-next.test.tsx; the boxes in a real browser:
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
import { streamLinkFr } from '../stream-link/messages.fr.ts';
import { tracksEn } from '../tracks/messages.en.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  FILM,
  HOME_TITLE,
  liveChannels,
  ROUTE,
  settle,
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
    // The banner names it at once; the panel goes, "Starting…" in the banner (05 §4.11.3).
    expect(p.banner()).toContain('Channel 15');
    expect(p.banner()).toContain(playerEn['player.starting']);
    expect(panelOf(p)).toBeNull();
    expect(p.playback.tuned).toEqual([]);
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 15']);
    p.act(() => p.playback.playing());
    expect(heading(p)).toContain('Channel 15');
    expect(panelOf(p)).toBeNull();
    expect(p.focused()).toBe('picture');
  });

  it('CH+ and CH− zap from the panel; Up and Down never do', async () => {
    const { p, ctx } = await channel('desktop');
    fail(p, ctx);
    p.press('down');
    p.press('up');
    expect(p.playback.zap).not.toHaveBeenCalled();
    expect(p.press('channelDown')).toBe(true);
    expect(p.banner()).toContain('Channel 13');
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 13']);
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
    expect(panelButtons(p).slice(0, 3)).toEqual(
      (['retry', 'next-channel', 'back'] as const).map((action) => labelFor(action, 'fr')),
    );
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

  it('reconnecting keeps its words in the state chip, the controls as they were, no panel', async () => {
    const { p, ctx } = await channel('tv');
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 2 }));
    expect(statusChip(p)).toBe('Reconnecting… (2 of 3)');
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
    expect(p.text()).toContain(wordsFor(FAILED, { afterPlay: true }).title);
    expect(panelButtons(p)).toEqual([labelFor('retry'), labelFor('back'), 'Details']);
    expect(p.shown()).toBe(true);
    expect(p.slider()).toBeNull();
    expect(() => p.button(playerEn['player.pause'])).toThrow();
    expect(p.focused()).toBe('retry');
    p.press('up');
    expect(p.focused()).toBe('close');
    p.press('down');
    expect(p.focused()).toBe('retry');
    // Nothing under the panel: Down stays where it is.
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

describe('⋯ More in a failure’s controls (US-45d): the failed item to another app, the panel staying', () => {
  const MORE = playerEn['player.more'];
  const APP = streamLinkEn['link.app'];
  const UNSUPPORTED = appError('FORMAT_UNSUPPORTED', 'play');
  const more = (p: Player): HTMLButtonElement | null =>
    p.host.querySelector<HTMLButtonElement>(`button[aria-label="${MORE}"]`);
  const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
  const menuItems = (): string[] =>
    Array.from(document.querySelectorAll('[role="menuitem"]'), (item) => item.textContent ?? '');

  /** The controller's answer for the other app, given when the test says so. */
  function answerLater(p: Player): (outcome: ExternalOutcome) => void {
    let give: (outcome: ExternalOutcome) => void = () => undefined;
    p.playback.openExternally.mockImplementation(() =>
      p.playback.stop('external').then(
        () =>
          new Promise<ExternalOutcome>((resolve) => {
            give = resolve;
          }),
      ),
    );
    return (outcome) => give(outcome);
  }

  /** OK on the focused control, as the remote presses it. */
  async function ok(p: Player): Promise<void> {
    p.press('ok');
    p.press('ok', 'up');
    await settle();
  }

  it('TV: ⋯ ends a failed channel’s row; Down from the panel reaches ▲ ▼ first; its menu and the other app give the focus back to ⋯, the panel stays', async () => {
    const { p, ctx } = await channel('tv', { external: ['android-intent'] });
    const give = answerLater(p);
    fail(p, ctx);
    const panel = panelOf(p);
    const trigger = more(p);
    if (panel === null || trigger === null) throw new Error('no panel or ⋯');
    expect(trigger.closest(`.${styles.liveRow ?? 'none'}`)).not.toBeNull();
    expect(before(panel, trigger)).toBe(true);
    expect(p.focused()).toBe('retry');
    // The zap buttons first, there to go on from a dead channel; ⋯ at the row's end.
    p.press('down');
    expect(ROW).toContain(p.focused());
    for (let i = 0; i < 4 && p.focused() !== 'more'; i++) p.press('right');
    expect(p.focused()).toBe('more');
    p.press('down');
    expect(p.focused()).toBe('more');
    // The menu, closed with Back: the focus comes back to ⋯, not to the panel's Try again.
    p.press('ok');
    await settle();
    expect(menuItems()).toEqual([APP]);
    expect(p.focused()).toBe('player-more.app');
    p.press('back');
    await settle();
    expect(menuItems()).toEqual([]);
    expect(p.focused()).toBe('more');
    // Its entry: the warning, then the failed channel to the other app; the failure stays.
    p.press('ok');
    await settle();
    await ok(p);
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    await ok(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', ctx);
    p.act(() => give({ result: 'opened' }));
    await settle();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(wordsFor(FAILED, { live: true, afterPlay: true }).title);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('more');
    // Back from the row still goes to the panel; CH+ zaps on, the panel going at once.
    p.press('back');
    expect(p.focused()).toBe('retry');
    p.press('channelUp');
    expect(p.banner()).toContain('Channel 15');
    expect(panelOf(p)).toBeNull();
  });

  it('desktop: a failed film’s ⋯ ends a row of its own under the panel; Down reaches it, Back goes back to the panel', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    p.playback.externalOptions.mockReturnValue(['copy-link']);
    const ctx = await p.open(FILM);
    p.act(() => p.playback.playing());
    fail(p, ctx);
    const panel = panelOf(p);
    const trigger = more(p);
    if (panel === null || trigger === null) throw new Error('no panel or ⋯');
    expect(trigger.closest(`.${styles.bottom ?? 'none'}`)).not.toBeNull();
    expect(before(panel, trigger)).toBe(true);
    expect(p.slider()).toBeNull();
    expect(p.focused()).toBe('retry');
    p.press('down');
    expect(p.focused()).toBe('more');
    p.press('down');
    expect(p.focused()).toBe('more');
    p.press('back');
    expect(p.focused()).toBe('retry');
    p.act(() => trigger.click());
    await settle();
    expect(menuItems()).toEqual([streamLinkEn['link.copy']]);
  });

  it('touch: ⋯ stays in a failed channel’s top bar, its Sheet with the other app; in French', async () => {
    const { p, ctx } = await channel('touch', { locale: 'fr-FR', external: ['android-intent'] });
    fail(p, ctx);
    const trigger = p.host.querySelector<HTMLButtonElement>(
      `button[aria-label="${playerFr['player.more']}"]`,
    );
    expect(trigger?.closest(`.${styles.top ?? 'none'}`)).not.toBeNull();
    p.act(() => trigger?.click());
    await settle();
    expect(menuItems()).toEqual([streamLinkFr['link.app']]);
  });

  it('nothing offered (the LG, the iPhone): no ⋯ under the panel', async () => {
    const { p, ctx } = await channel('tv');
    fail(p, ctx);
    expect(more(p)).toBeNull();
    p.press('down');
    expect(ROW).toContain(p.focused());
  });

  it('TV: the panel’s own Open in another app has the focus again once its dialog has gone', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    p.playback.externalOptions.mockReturnValue(['android-intent']);
    const ctx = await p.open({ ...FILM, container: 'avi' });
    const give = answerLater(p);
    p.act(() =>
      p.playback.state.set({ s: 'failed', ctx, error: UNSUPPORTED, external: ['android-intent'] }),
    );
    expect(panelButtons(p)[0]).toBe(APP);
    expect(p.focused()).toBe('open-external');
    await ok(p);
    expect(document.getElementById('link-warning-title')).not.toBeNull();
    await ok(p);
    expect(p.playback.openExternally).toHaveBeenCalledExactlyOnceWith('android-intent', ctx);
    p.act(() => give({ result: 'opened' }));
    await settle();
    expect(dialog()).toBeNull();
    expect(p.text()).toContain(wordsFor(UNSUPPORTED).title);
    expect(p.focused()).toBe('open-external');
  });
});
