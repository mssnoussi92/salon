// The playback conditions in the player (US-51b; 07 §4.3 row 46; PRD US-51, §5.5; 03 §6.1; 05
// §4.11.6, §4.14.2), in the real shell and focus engine over the stand-in controller: a refused
// start's one automatic retry told while it waits ("This account may be in use on another device.
// Trying again…"), then "Account in use" with the screens the account reports once the retry was
// refused too; the format panel naming the film's container, with Copy stream link (desktop), Try
// here anyway (US-28 AC4) and Back; the expiry the account check read; a title removed, Back
// only; Play offline, then again by itself once the device is back. English and French; TV,
// desktop and touch. Placeholders only (AGENTS.md rule 2).
import { bannerOf, type BusyRefusal } from '@salon/core/app';
import { appError, type AccountStatus, type AppError } from '@salon/core/domain';
import { writable, type PlayContext, type UiMode } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  CHANNEL,
  FILM,
  HOME_TITLE,
  ROUTE,
  settle,
  haltOf,
  startPlayer,
  stopPlayers,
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

const ACTIVE: AccountStatus = { state: 'active', maxConnections: 1, checkedAt: 0 };
/** The fixture panel's expired account: Mon 30 Nov 2026. */
const EXPIRED: AccountStatus = {
  state: 'expired',
  expiresAt: 1_796_083_200_000,
  maxConnections: 1,
  checkedAt: 0,
};
const BUSY = appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 });

interface Harness {
  readonly p: Player;
  readonly refused: ReturnType<typeof writable<BusyRefusal | null>>;
  readonly online: ReturnType<typeof writable<boolean>>;
  /** Ends the `play()` under way, as the controller does once its attempt (and retry) ended. */
  finish(): void;
}

/**
 * The player with the root's stores (the classifier's refusals, `Lifecycle.online`, the active
 * account's status), its controller's `play()` pending until `finish()`, as the real one's is
 * through the busy retry (DESIGN.md §6.5): the screen isn't "settled" during the wait.
 */
async function open(
  item = FILM,
  options: {
    readonly uiMode?: UiMode;
    readonly locale?: 'fr-FR';
    readonly status?: AccountStatus;
    readonly online?: boolean;
  } = {},
): Promise<Harness & { readonly ctx: PlayContext }> {
  const refused = writable<BusyRefusal | null>(null);
  const online = writable(options.online ?? true);
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    busyRetry: refused,
    services: { online, accountStatus: writable(options.status ?? ACTIVE) },
  });
  let ends: (() => void)[] = [];
  p.playback.play.mockImplementation((ctx) => {
    p.playback.banner.set(ctx.item.kind === 'live' ? bannerOf(ctx) : null);
    p.playback.state.set({ s: 'starting', ctx, route: ROUTE, since: 0 });
    return new Promise<void>((resolve) => {
      ends.push(resolve);
    });
  });
  const ctx = await p.open(item);
  return {
    p,
    ctx,
    refused,
    online,
    finish() {
      for (const end of ends) end();
      ends = [];
    },
  };
}

/** The controller's refused start: it lets the stream go, then the classifier names the item. */
function refuse(h: Harness, ctx: PlayContext): void {
  h.p.act(() => h.p.playback.state.set({ s: 'releasing', reason: 'error' }));
  h.p.act(() => h.refused.set({ itemKey: ctx.itemKey }));
}

const statusLine = (p: Player): string =>
  p.host.querySelector(`.${styles.statusBar ?? 'none'}`)?.textContent ?? '';

/** What the table says and offers, off the TV (UI-18): the words in one, a key by its label. */
const halt = (p: Player): string => (haltOf(p)?.words ?? '').replace(/[\u2066-\u2069]/g, '');

/** The panel's title, sentence and buttons. */
function panel(p: Player): { title: string; sentence: string; buttons: string[] } {
  const host = p.host.querySelector('h2')?.closest('section, div') ?? null;
  return {
    title: p.host.querySelector('h2')?.textContent ?? '',
    sentence: p.host.querySelector('h2 + p')?.textContent ?? '',
    buttons:
      host === null ? [] : Array.from(host.querySelectorAll('button'), (b) => b.textContent ?? ''),
  };
}

const fail = (h: Harness, ctx: PlayContext, error: AppError, external: 'copy-link'[] = []) => {
  h.p.act(() => h.p.playback.state.set({ s: 'failed', ctx, error, external }));
  h.finish();
};

describe('a refused start’s one automatic retry (03 §6.1 ACCOUNT_BUSY; PRD §5.5)', () => {
  it('tells the wait and the try, then plays: no panel, no "Playback stopped"', async () => {
    const h = await open();
    const { p, ctx } = h;
    refuse(h, ctx);
    expect(statusLine(p)).toBe(playerEn['player.busy.retry']);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    // 3 s later the controller tries again: still said.
    p.act(() => p.playback.state.set({ s: 'starting', ctx, route: ROUTE, since: 3_000 }));
    expect(statusLine(p)).toBe(playerEn['player.busy.retry']);
    p.act(() => p.playback.playing());
    h.finish();
    await settle();
    expect(statusLine(p)).not.toContain(playerEn['player.busy.retry']);
    expect(p.host.querySelector('h2')).toBeNull();
  });

  it('refused again: "Account in use", the screens the account reports, Try again then Back', async () => {
    const h = await open(FILM, { uiMode: 'tv' });
    const { p, ctx } = h;
    refuse(h, ctx);
    p.act(() => p.playback.state.set({ s: 'starting', ctx, route: ROUTE, since: 3_000 }));
    refuse(h, ctx);
    expect(statusLine(p)).toBe(playerEn['player.busy.retry']);
    fail(h, ctx, BUSY);
    await settle();
    expect(statusLine(p)).toBe('');
    expect(panel(p)).toEqual({
      title: 'Account in use',
      sentence:
        'Your provider won’t accept another screen on this account right now. The account reports 1 screen at a time. Stop watching on another device, then try again.',
      buttons: ['Try again', 'Back', 'Details'],
    });
    expect(p.focused()).toBe('retry');
    // Try again: a new start of the same film, through the controller (and its lease).
    p.playback.play.mockClear();
    p.press('ok');
    expect(p.playback.play).toHaveBeenCalledTimes(1);
    expect(p.playback.play.mock.lastCall?.[0].itemKey).toBe(ctx.itemKey);
    // A new start: "Starting…", not the busy line, until the classifier tells a refusal again.
    expect(statusLine(p)).not.toContain(playerEn['player.busy.retry']);
  });

  it('on a channel too, its banner shown; in French', async () => {
    const h = await open(CHANNEL, { uiMode: 'tv', locale: 'fr-FR' });
    refuse(h, h.ctx);
    expect(statusLine(h.p)).toBe(playerFr['player.busy.retry']);
    fail(h, h.ctx, BUSY);
    await settle();
    expect(panel(h.p).title).toBe('Compte déjà utilisé');
    expect(panel(h.p).sentence).toContain('Le compte annonce 1 écran à la fois.');
  });

  it('says nothing for another item’s refusal, or one told before this screen opened', async () => {
    const h = await open();
    const { p, ctx } = h;
    // Told before: the stand-in's state isn't releasing, as after an earlier screen's refusal.
    p.act(() => h.refused.set({ itemKey: 'another' as typeof ctx.itemKey }));
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
    expect(statusLine(p)).not.toContain(playerEn['player.busy.retry']);
    p.act(() => h.refused.set({ itemKey: 'another' as typeof ctx.itemKey }));
    expect(statusLine(p)).not.toContain(playerEn['player.busy.retry']);
    // Another condition (a lost title): no wait, straight to its panel.
    fail(h, ctx, appError('TITLE_REMOVED', 'play', { httpStatus: 404 }));
    await settle();
    expect(statusLine(p)).toBe('');
  });
});

describe('the other playback conditions in the player’s panel (05 §4.14.2)', () => {
  it('a format the desktop can’t play: its container, Copy stream link, Try here anyway, Back', async () => {
    const h = await open({ ...FILM, container: 'mkv' });
    const { p, ctx } = h;
    fail(h, ctx, appError('FORMAT_UNSUPPORTED', 'play'), ['copy-link']);
    await settle();
    expect(halt(p)).toBe(
      'Can’t play this format here. This video is MKV, which this device can’t play.',
    );
    expect(haltOf(p)?.keys).toEqual([streamLinkEn['link.copy'], 'Try here anyway', 'Back']);
    expect(p.focused()).toBe('open-external');
    // Try here anyway plays it in the app again (US-28 AC4: the user can always try).
    p.playback.play.mockClear();
    p.act(() => p.button('Try here anyway').click());
    expect(p.playback.play).toHaveBeenCalledTimes(1);
    expect(p.playback.play.mock.lastCall?.[0].itemKey).toBe(ctx.itemKey);
  });

  it('the sound plays and the picture doesn’t: said so, never "This video is MP4", with the same ways out (CHORE-CARDS-18)', async () => {
    const h = await open({ ...FILM, container: 'mp4' });
    const error = appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' });
    fail(h, h.ctx, error, ['copy-link']);
    await settle();
    expect(halt(h.p)).toBe(
      'Sound, but no picture. This device plays the sound of this video, but can’t show its picture in Salon.',
    );
    expect(haltOf(h.p)?.keys).toEqual([streamLinkEn['link.copy'], 'Try here anyway', 'Back']);
  });

  it('on the TV, with no other app: "this TV", Try here anyway first; in French', async () => {
    const h = await open({ ...FILM, container: 'avi' }, { uiMode: 'tv', locale: 'fr-FR' });
    fail(h, h.ctx, appError('FORMAT_UNSUPPORTED', 'play'));
    await settle();
    expect(panel(h.p)).toEqual({
      title: 'Impossible de lire ce format ici',
      sentence: 'Cette vidéo est au format AVI, que ce téléviseur ne sait pas lire.',
      buttons: ['Essayer ici quand même', 'Retour', 'Détails'],
    });
    expect(h.p.focused()).toBe('retry');
  });

  it('account expired: the date the account check read, Try again and Back', async () => {
    const h = await open(FILM, { status: EXPIRED });
    fail(h, h.ctx, appError('ACCOUNT_EXPIRED', 'play'));
    await settle();
    expect(halt(h.p)).toMatch(
      /^Account expired\. This account expired on \w{3} \d{1,2} \w{3}, \d{2}:\d{2}\./,
    );
    expect(haltOf(h.p)?.keys).toEqual([labelFor('retry'), labelFor('back')]);
  });

  it('a channel removed: "No longer available", Back only and focused; OK leaves', async () => {
    const h = await open(CHANNEL, { uiMode: 'touch' });
    fail(h, h.ctx, appError('TITLE_REMOVED', 'play', { httpStatus: 404 }));
    await settle();
    expect(halt(h.p)).toBe('No longer available. The provider has removed this channel.');
    expect(haltOf(h.p)?.keys).toEqual(['Back']);
    expect(h.p.focused()).toBe('back');
    h.p.press('ok');
    await settle();
    expect(h.p.text()).toContain(HOME_TITLE);
  });

  it('device offline: Play shows it, then plays again by itself once the device is back', async () => {
    const h = await open(FILM, { online: false });
    fail(h, h.ctx, appError('DEVICE_OFFLINE', 'play'));
    await settle();
    expect(halt(h.p)).toBe(
      'This device is offline. Reconnect to the internet. You can still browse what was already loaded.',
    );
    expect(haltOf(h.p)?.keys).toEqual(['Try again', 'Back']);
    h.p.playback.play.mockClear();
    h.p.act(() => h.online.set(true));
    expect(h.p.playback.play).toHaveBeenCalledTimes(1);
    // It starts again: the panel goes, so a later return doesn't press it twice.
    expect(haltOf(h.p)).toBeNull();
    h.p.act(() => h.online.set(false));
    h.p.act(() => h.online.set(true));
    expect(h.p.playback.play).toHaveBeenCalledTimes(1);
  });
});
