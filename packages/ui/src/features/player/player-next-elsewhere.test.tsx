// The next episode that only another account has (CORE-20, OD-25 item 5; PRD US-71 AC10; 05
// §4.11.2): the end screen offers it with that account's name, and nothing but a press starts it.
// The real shell, focus engine and player, a manual Clock; the answer of core is the test's.
// Invented titles and accounts only.
import { writable } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Dialog } from '../../components/overlays.tsx';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { OTHER } from '../movie-detail/test-support.tsx';
import haltStyles from './halt.module.css';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import { ends, foundThere, keyThere, lastEpisode, plays } from './next-elsewhere.test-support.tsx';
import { HOME_TITLE, settle, stopPlayers, type Player } from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const OFFER = playerEn['player.next.elsewhere']('S2 E5', 'Attic');
/** The panel's keys, in their order. */
const keys = (p: Player): string[] =>
  [...p.host.querySelectorAll(`.${haltStyles.row ?? 'none'} button`)]
    .map((button) => button.textContent ?? '')
    .filter((text) =>
      [playerEn['player.next'], playerEn['player.again'], playerEn['player.back']].includes(text),
    );

describe('the last episode of the account that plays, and another has the next', () => {
  it('E4 it is offered, with that account’s name, and takes the focus', async () => {
    const { p, asked, watch } = await lastEpisode();
    const ctx = await watch(4);
    expect(asked).toEqual([]);
    await ends(p);
    expect(p.text()).toContain(playerEn['player.ended.episode']);
    expect(p.focused()).toBe('back');
    expect(asked).toHaveLength(1);
    expect(asked[0]?.episode).toMatchObject({ itemKey: ctx.itemKey, seriesId: '70' });
    await asked[0]?.answer(foundThere());
    expect(p.text()).toContain(OFFER);
    expect(p.text()).toContain(playerEn['player.ended.sentence']);
    expect(keys(p)).toEqual(['Next episode', 'Play again', 'Back']);
    expect(p.focused()).toBe('next');
    p.press('right');
    expect(p.focused()).toBe('again');
    p.press('right');
    expect(p.focused()).toBe('back');
  });

  it('E4 OK plays it there, from where it was left there, and the series goes on there', async () => {
    const { p, asked, watch } = await lastEpisode({ left: 750 });
    await watch(4);
    await ends(p);
    await asked[0]?.answer(foundThere());
    p.press('ok');
    expect(p.playback.last()).toMatchObject({
      accountId: OTHER.id,
      itemKey: keyThere(5),
      seriesId: '80',
      langHint: ['ar'],
      startAtSec: 750,
    });
    expect(p.playback.last().origin).toBeUndefined();
    plays(p);
    await settle();
    expect(p.text()).toContain('Season 2, episode 5');
    // Its own next one is an ordinary one now.
    p.act(() => p.button(playerEn['player.next']).click());
    await settle();
    expect(p.playback.last()).toMatchObject({ accountId: OTHER.id, itemKey: keyThere(6) });
    expect(asked).toHaveLength(1);
  });

  it('E5 it never starts by itself: no card, no countdown, however long one waits', async () => {
    const { p, asked, watch } = await lastEpisode({ autoplay: writable(true) });
    await watch(4);
    p.act(() => p.playback.position.set({ current: 2695, duration: 2700 }));
    p.act(() => p.clock.advance(20_000));
    // Nothing is asked for before the end, either.
    expect(asked).toEqual([]);
    await ends(p);
    await asked[0]?.answer(foundThere());
    const played = p.playback.play.mock.calls.length;
    p.act(() => p.clock.advance(10 * 60_000));
    await settle();
    expect(p.playback.play.mock.calls).toHaveLength(played);
    expect(p.text()).toContain(OFFER);
  });

  it('E5 the next one of the account that plays starts as in US-35, and nobody else is asked', async () => {
    const { p, asked, watch } = await lastEpisode({ autoplay: writable(true) });
    await watch(3);
    await ends(p);
    expect(asked).toEqual([]);
    p.act(() => p.clock.advance(10_000));
    await settle();
    expect(p.playback.last()).toMatchObject({ item: { id: '704' }, seriesId: '70' });
  });

  it('an answer that comes later stands last, and leaves the focus on Back', async () => {
    const { p, asked, watch } = await lastEpisode();
    await watch(4);
    await ends(p);
    p.act(() => p.clock.advance(1_001));
    await asked[0]?.answer(foundThere());
    expect(p.text()).toContain(OFFER);
    expect(keys(p)).toEqual(['Back', 'Play again', 'Next episode']);
    expect(p.focused()).toBe('back');
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('next');
    p.press('ok');
    expect(p.playback.last()).toMatchObject({ itemKey: keyThere(5) });
  });

  it('the account that plays has a next one after all: its own takes the offer’s place, and the focus', async () => {
    const { p, asked, watch, oneMoreHere } = await lastEpisode({ autoplay: writable(false) });
    await watch(4);
    await ends(p);
    await asked[0]?.answer(foundThere());
    expect(p.focused()).toBe('next');
    p.press('right');
    await oneMoreHere();
    expect(p.text()).not.toContain(OFFER);
    expect(p.text()).toContain(playerEn['player.next.title']('S2 E5', ''));
    expect(keys(p)).toEqual(['Next episode', 'Play again', 'Back']);
    expect(p.focused()).toBe('next');
    p.press('right');
    expect(p.focused()).toBe('again');
    p.press('left');
    p.press('ok');
    await settle();
    expect(p.playback.last()).toMatchObject({ item: { id: '705' }, seriesId: '70' });
  });

  it('the offer goes while a dialog is open: the dialog keeps the focus, and the new panel has it once that closes (CHORE-CARDS-18)', async () => {
    const { p, asked, watch, oneMoreHere } = await lastEpisode({ autoplay: writable(false) });
    await watch(4);
    await ends(p);
    await asked[0]?.answer(foundThere());
    p.press('right');
    expect(p.focused()).toBe('again');
    p.act(() => {
      p.shell.context.overlays.openDialog({
        labelledBy: 'ask-title',
        render: (close) => (
          <Dialog
            id="ask"
            titleId="ask-title"
            title="Ask"
            actions={[{ id: 'ask.ok', label: 'OK', onPress: close }]}
          />
        ),
      });
    });
    await settle();
    expect(p.focused()).toBe('ask.ok');
    await oneMoreHere();
    expect(p.text()).not.toContain(OFFER);
    expect(p.focused()).toBe('ask.ok');
    expect(document.activeElement?.textContent).toBe('OK');
    p.press('back');
    await settle();
    // The key it was opened from, on the panel that took the offer's place; the arrows go on from it.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(p.focused()).toBe('again');
    expect(document.activeElement?.textContent).toBe('Play again');
    p.press('left');
    expect(p.focused()).toBe('next');
  });

  it('so it does with Autoplay on: its card has the focus then', async () => {
    const { p, asked, watch, oneMoreHere } = await lastEpisode({ autoplay: writable(true) });
    await watch(4);
    await ends(p);
    await asked[0]?.answer(foundThere());
    await oneMoreHere();
    expect(p.text()).not.toContain(OFFER);
    expect(p.focused()).toMatch(/^card-/);
  });

  it('Back leaves the player, and Play again plays this one: the question goes with the end', async () => {
    const { p, asked, watch } = await lastEpisode();
    const ctx = await watch(4);
    await ends(p);
    expect(p.focused()).toBe('back');
    p.press('right');
    p.press('ok');
    expect(p.playback.last()).toMatchObject({ itemKey: ctx.itemKey, startAtSec: 0 });
    expect(asked[0]?.signal.aborted).toBe(true);
    // What it answers now is of no use.
    await asked[0]?.answer(foundThere());
    plays(p);
    await ends(p);
    expect(asked).toHaveLength(2);
    expect(p.text()).not.toContain(OFFER);
    await asked[1]?.answer(foundThere());
    expect(p.focused()).toBe('next');
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('no other account has it: the end of a last episode, as today', async () => {
    const { p, asked, watch } = await lastEpisode();
    await watch(4);
    await ends(p);
    await asked[0]?.answer(null);
    expect(p.text()).toContain(playerEn['player.ended.episode']);
    expect(p.text()).toContain(playerEn['player.ended.released']);
    expect(keys(p)).toEqual(['Back', 'Play again']);
    expect(p.focused()).toBe('back');
  });

  it('nobody is asked with one saved account, nor when something else stopped it', async () => {
    const alone = await lastEpisode({ alone: true });
    await alone.watch(4);
    await ends(alone.p);
    expect(alone.asked).toEqual([]);
    expect(keys(alone.p)).toEqual(['Back', 'Play again']);
    const hidden = await lastEpisode();
    await hidden.watch(4);
    hidden.p.act(() => hidden.p.playback.state.set({ s: 'releasing', reason: 'hidden' }));
    hidden.p.act(() => hidden.p.playback.state.set({ s: 'idle' }));
    await settle();
    expect(hidden.p.text()).toContain(playerEn['player.stopped']);
    expect(hidden.asked).toEqual([]);
  });

  it.each([
    [undefined, playerEn['player.next.elsewhere']('S2 E5', 'Attic')],
    ['fr-FR', playerFr['player.next.elsewhere']('S2 É5', 'Attic')],
  ] as const)('on touch it has the short name too (05 §7.6): %s', async (locale, words) => {
    const { p, asked, watch } = await lastEpisode({
      uiMode: 'touch',
      ...(locale === undefined ? {} : { locale }),
    });
    await watch(4);
    await ends(p);
    await asked[0]?.answer(foundThere());
    expect(p.text()).toContain(words);
  });

  it('in French', async () => {
    const { p, asked, watch } = await lastEpisode({ locale: 'fr-FR', nickname: 'Grenier' });
    await watch(4);
    await ends(p);
    await asked[0]?.answer(foundThere());
    expect(p.text()).toContain(playerFr['player.next.elsewhere']('S2 É5', 'Grenier'));
    expect(p.host.querySelector(':focus')?.textContent).toBe(playerFr['player.next']);
  });
});
