// Previous and next film in the player (US-70; 05 §4.11.8, §4.11.2) in the real shell and focus
// engine, with a stand-in controller and a manual Clock: the buttons, CH± and the sideways swipe
// open the film beside this one in the grid it came from; the title at once, only the last press's
// film played, 400 ms later, where it was left; the ends, which say so and don't wrap; the focus
// kept on the button; no list, nothing new; a failed film passed with one press; the end's card,
// which never starts by itself; Back to the page of the film on screen. Placeholders only.
import type { LibraryService } from '@salon/core/app';
import { appError, type ItemKey, type ItemSummary } from '@salon/core/domain';
import type { PlaybackTracks, PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineScreen } from '../../shell/screen.ts';
import type { FeatureModule } from '../../shell/types.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { cached, categories, fakeCatalogue } from '../browse/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { episodeItem } from '../series-detail/episodes.ts';
import { EDGE_MS } from './films.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import { CONTROLS_HIDE_MS } from './seek.ts';
import {
  contextOf,
  filmContextOf,
  filmList,
  haltOf,
  moreRows,
  HOME_TITLE,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const SETTLE_MS = 400;
const FILMS = filmList(4);

const nameOf = (key: 'player.film.previous.to' | 'player.film.next.to', index: number): string =>
  playerEn[key](FILMS[index]?.title ?? '');
const NEXT = (index: number): string => nameOf('player.film.next.to', index);
const PREVIOUS = (index: number): string => nameOf('player.film.previous.to', index);

const has = (p: Player, name: string): boolean =>
  [...p.host.querySelectorAll('button')].some(
    (button) => button.textContent === name || button.getAttribute('aria-label') === name,
  );
const heading = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
const card = (p: Player): string | null =>
  p.host.querySelector(`.${styles.card ?? 'none'}`)?.textContent ?? null;

/** A library that knows where films were left, and how long they are. */
function libraryOf(
  resume: Readonly<Record<string, number>>,
  durations: Readonly<Record<string, number>> = {},
): LibraryService {
  const idOf = (key: ItemKey): string => key.slice(key.lastIndexOf('|') + 1);
  return {
    resumeAt: (key: ItemKey) => resume[idOf(key)],
    progressOf: (key: ItemKey) => {
      const durationSec = durations[idOf(key)];
      return durationSec === undefined ? undefined : { durationSec };
    },
  } as unknown as LibraryService;
}

/** The film on screen plays, at 10:00 of 1:40:00. */
function plays(p: Player): void {
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
}

/** Film `index` of the grid, playing. */
async function watching(index: number, options: PlayerOptions = {}): Promise<Player> {
  const p = await startPlayer({ uiMode: 'tv', ...options });
  await p.openContext(filmContextOf(FILMS, index));
  plays(p);
  await settle();
  return p;
}

/** The IDs the controller was asked to play, in order. */
const played = (p: Player): string[] => p.playback.play.mock.calls.map(([ctx]) => ctx.item.id);

/** The film on screen ends: the controller releases it with `ended`, then is idle. */
function ends(p: Player): void {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
  p.act(() => p.playback.state.set({ s: 'idle' }));
}

function fails(p: Player, ctx: PlayContext): void {
  p.act(() =>
    p.playback.state.set({
      s: 'failed',
      ctx,
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    }),
  );
}

const TRACKS: PlaybackTracks = {
  audio: [
    { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
    { id: 'audio-1', kind: 'audio', lang: 'ar', label: 'العربية', isDefault: false },
  ],
  text: [{ id: 'text-0', kind: 'text', lang: 'ar' }],
  audioId: 'audio-0',
  textId: null,
  audioBy: 'auto',
  textBy: 'auto',
};

describe('the buttons (AC1, AC5)', () => {
  it('Next: the title at once, the film 400 ms later, the one before never stopped by hand', async () => {
    const library = libraryOf({ '703': 750 }, { '703': 6420 });
    const p = await watching(1, { services: { library } });
    p.act(() => p.button(NEXT(2)).click());
    expect(heading(p)).toContain('Film 3');
    // The film that plays goes on until then; the bar shows where the next one starts.
    expect(played(p)).toEqual(['702']);
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('750');
    p.clock.advance(SETTLE_MS - 1);
    expect(played(p)).toEqual(['702']);
    p.clock.advance(1);
    expect(p.playback.play).toHaveBeenLastCalledWith({
      ...filmContextOf(FILMS, 2),
      startAtSec: 750,
    });
    // The controller's lease lets the one before go: nothing else was asked of it.
    expect(p.playback.stop).not.toHaveBeenCalled();
    plays(p);
    expect(has(p, NEXT(3))).toBe(true);
  });

  it('Previous film: a key on the laptop and the phone, a row of ⋯ More on the TV', async () => {
    for (const uiMode of ['desktop', 'touch'] as const) {
      const p = await watching(1, { uiMode });
      expect(has(p, PREVIOUS(0))).toBe(true);
      stopPlayers();
    }
    // Seven presses without the channel keys (05 §5.9): Down, Right to More, OK, its row, OK.
    const p = await watching(1);
    expect(has(p, PREVIOUS(0))).toBe(false);
    p.act(() => p.playback.tracks.set(TRACKS));
    p.press('down');
    for (let i = 0; i < 6 && p.focused() !== 'more'; i++) p.press('right');
    expect(p.focused()).toBe('more');
    p.press('ok');
    await settle();
    expect(moreRows()).toContain(playerEn['player.table.film.previous']);
    for (let i = 0; i < 6 && p.focused() !== 'player-options.previous-film'; i++) p.press('down');
    p.press('ok');
    await settle();
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '701']);
  });

  it('by keys on the TV: after the menus and before ⋯; OK, OK moves two films on, the focus on the key', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    p.playback.externalOptions.mockReturnValue(['copy-link']);
    await p.openContext(filmContextOf(FILMS, 1));
    plays(p);
    p.act(() => p.playback.tracks.set(TRACKS));
    p.press('down');
    const walked = [p.focused()];
    for (let i = 0; i < 4; i++) {
      p.press('right');
      walked.push(p.focused());
    }
    expect(walked).toEqual(['audio', 'subtitles', 'next-film', 'more', 'more']);
    p.press('left');
    p.press('ok');
    expect(p.focused()).toBe('next-film');
    p.press('ok');
    // The last film: Next has gone, the focus is on a key still there.
    expect(heading(p)).toContain('Film 4');
    expect(has(p, NEXT(3))).toBe(false);
    const after = p.focused();
    expect(['subtitles', 'more']).toContain(after);
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '704']);
    plays(p);
    expect(p.focused()).toBe(after);
  });

  it('the laptop: at the last film the focus goes from Next to Previous', async () => {
    const p = await watching(2, { uiMode: 'desktop' });
    p.press('down');
    for (let i = 0; i < 9 && p.focused() !== 'next-film'; i++) p.press('right');
    p.press('ok');
    expect(p.focused()).toBe('previous-film');
    p.clock.advance(SETTLE_MS);
    plays(p);
    expect(p.focused()).toBe('previous-film');
  });

  it('a burst opens the last film only; coming back to the one that plays asks for nothing', async () => {
    const p = await watching(0);
    p.press('channelUp');
    p.press('channelUp');
    p.press('channelDown');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['701', '702']);
    plays(p);
    p.press('channelUp');
    expect(heading(p)).toContain('Film 3');
    p.press('channelDown');
    expect(heading(p)).toContain('Film 2');
    p.clock.advance(10_000);
    expect(played(p)).toEqual(['701', '702']);
    // As it was: at 10:00 of 1:40:00, playing.
    expect(p.slider()?.getAttribute('aria-valuenow')).toBe('600');
    expect(p.text()).not.toContain(playerEn['player.starting']);
  });

  it('nothing plays once the viewer left within the 400 ms', async () => {
    const p = await watching(1);
    p.act(() => p.button(NEXT(2)).click());
    p.act(() => void p.shell.context.navigation.back());
    await settle();
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702']);
    expect(p.playback.stop).toHaveBeenCalledWith('back');
  });

  it('on the phone: keys with their words on the table’s last line, before Full screen (UI-18)', async () => {
    const p = await watching(1, { uiMode: 'touch' });
    const [previous, next] = [p.button(PREVIOUS(0)), p.button(NEXT(2))];
    expect(previous.textContent).toBe(playerEn['player.table.film.previous']);
    expect(next.textContent).toBe(playerEn['player.table.film.next']);
    expect(previous.parentElement).toBe(next.parentElement);
    expect(previous.nextElementSibling).toBe(next);
  });

  it('in French', async () => {
    const p = await watching(1, { locale: 'fr-FR' });
    // The owner keeps it a key of its own on the TV.
    expect(p.button(playerFr['player.film.next.to']('Film 3')).textContent).toBe('Film suivant');
  });
});

describe('CH+ and CH− (AC1)', () => {
  it('with the controls hidden: the next film, the controls shown with the focus on the seek bar', async () => {
    const p = await watching(1);
    p.clock.advance(5_000);
    expect(p.shown()).toBe(false);
    expect(p.focused()).toBe('picture');
    p.press('channelUp');
    p.press('channelUp', 'up');
    expect(heading(p)).toContain('Film 3');
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('seek');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703']);
    plays(p);
    expect(p.focused()).toBe('seek');
    p.press('channelDown');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703', '702']);
  });

  it('at the ends: nothing stops, the screen says so for 2 s, and there is no wrap (AC7)', async () => {
    const p = await watching(0);
    expect(p.text()).not.toContain('Previous film');
    p.press('channelDown');
    expect(p.text()).toContain(playerEn['player.film.first']);
    p.clock.advance(EDGE_MS);
    expect(p.text()).not.toContain(playerEn['player.film.first']);
    expect(played(p)).toEqual(['701']);
    stopPlayers();
    const last = await watching(3);
    last.press('channelUp');
    expect(last.text()).toContain(playerEn['player.film.last']);
    last.clock.advance(SETTLE_MS);
    expect(played(last)).toEqual(['704']);
  });

  it('an episode has none: CH+ is any other key', async () => {
    const series: ItemSummary = {
      kind: 'series',
      id: '700',
      name: 'Example Series',
      title: 'Example Series',
      categoryIds: ['300'],
    };
    const episode = { id: '711', seriesId: '700', season: 1, number: 1, container: 'mp4' };
    const p = await startPlayer({ uiMode: 'tv' });
    await p.openContext({ ...contextOf(episodeItem(series, episode)), seriesId: '700' });
    plays(p);
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.text()).not.toContain(playerEn['player.film.last']);
  });
});

describe('the sideways swipe (AC3)', () => {
  /** A finger across the picture by `dx`, in four moves; happy-dom lays nothing out. */
  function swipe(p: Player, dx: number): void {
    const box = { left: 0, top: 0, width: 412, height: 915, right: 412, bottom: 915 };
    p.picture().getBoundingClientRect = () => ({ ...box, x: 0, y: 0, toJSON: () => box });
    const send = (type: string, x: number): void =>
      p.act(() => {
        p.picture().dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 1,
            pointerType: 'touch',
            clientX: x,
            clientY: 400,
          }),
        );
      });
    send('pointerdown', 206);
    for (const part of [0.25, 0.5, 0.75, 1]) {
      p.clock.advance(16);
      send('pointermove', 206 + dx * part);
    }
    send('pointerup', 206 + dx);
  }

  it('to the left the next film, to the right the previous one, as on live TV', async () => {
    const p = await watching(1, { uiMode: 'touch' });
    swipe(p, -150);
    expect(heading(p)).toContain('Film 2');
    p.clock.advance(CONTROLS_HIDE_MS);
    swipe(p, -150);
    expect(heading(p)).toContain('Film 3');
    p.clock.advance(SETTLE_MS);
    plays(p);
    // Its keys came with it: until they go, a swipe changes nothing (the owner, 2027-01-02).
    swipe(p, 150);
    expect(heading(p)).toContain('Film 3');
    p.clock.advance(CONTROLS_HIDE_MS);
    swipe(p, 150);
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703', '702']);
  });

  it('with no list it does nothing', async () => {
    const p = await startPlayer({ uiMode: 'touch' });
    await p.openContext(filmContextOf(FILMS.slice(0, 1), 0));
    plays(p);
    p.clock.advance(CONTROLS_HIDE_MS);
    swipe(p, -150);
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['701']);
    expect(p.text()).not.toContain(playerEn['player.film.last']);
  });
});

describe('a film from outside its grid (AC2, AC8)', () => {
  const film = FILMS[1] as ItemSummary;

  it('its own category once it plays, not before', async () => {
    const catalogue = fakeCatalogue();
    catalogue.categories.mockResolvedValue(cached(categories(1)));
    catalogue.items.mockResolvedValue(cached([...FILMS]));
    const p = await startPlayer({ uiMode: 'tv', services: { catalogue } });
    await p.open(film);
    expect(catalogue.items).not.toHaveBeenCalled();
    plays(p);
    await settle();
    expect(has(p, NEXT(2))).toBe(true);
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703']);
  });

  it('no list: no button, and CH+ only shows the controls', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(film);
    plays(p);
    p.clock.advance(5_000);
    expect(p.shown()).toBe(false);
    p.press('channelUp');
    expect(p.shown()).toBe(true);
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702']);
    expect(p.host.querySelector('[data-focus-id$="-film"]')).toBeNull();
    ends(p);
    // The end is as before this story: Back first, no next film.
    expect(card(p)).toBeNull();
    expect(p.focused()).toBe('back');
  });
});

describe('a failed film (AC9)', () => {
  it('keeps Next film among its keys; one press passes it', async () => {
    const p = await watching(1);
    fails(p, filmContextOf(FILMS, 1));
    expect(p.focused()).toBe('retry');
    // Neither Up nor Down goes anywhere: a film has no channels, and there is one line of keys.
    p.press('down');
    p.press('up');
    expect(p.focused()).toBe('retry');
    p.press('right');
    expect(p.focused()).toBe('next-film');
    p.press('ok');
    expect(heading(p)).toContain('Film 3');
    expect(p.text()).not.toContain(labelFor('retry'));
    // The row changed under it: the focus is still on Next.
    expect(p.focused()).toBe('next-film');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703']);
    fails(p, filmContextOf(FILMS, 2));
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703', '704']);
  });

  it('a failure, then back on it before the 400 ms: its panel again, not asked for again', async () => {
    const p = await watching(1);
    fails(p, filmContextOf(FILMS, 1));
    p.press('channelUp');
    p.press('channelDown');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702']);
    expect(p.text()).toContain(labelFor('retry'));
    expect(p.focused()).toBe('retry');
  });
});

describe('the end of a film: the next one, never by itself (AC6)', () => {
  it('names it, with its year, its length and where it was left; the first button plays it', async () => {
    const library = libraryOf({ '703': 750 }, { '703': 6420 });
    const p = await watching(1, { services: { library } });
    ends(p);
    // The wall says it, on the TV too (UI-18; 05 §4.11.2), and its own keys are the table's only ones.
    expect(card(p)).toBeNull();
    const { words = '', keys } = haltOf(p) ?? {};
    expect(words).toContain(playerEn['player.ended.film']);
    expect(words).toContain(playerEn['player.film.next.to']('Film 3'));
    expect(words).toMatch(/2003 · 1\s?h 47\s?min · Resume from 12:30/);
    expect(keys).toEqual([
      playerEn['player.card.film'],
      playerEn['player.again'],
      playerEn['player.back'],
    ]);
    expect(p.text()).toContain(playerEn['player.ended.released']);
    expect(p.shown()).toBe(true);
    expect(has(p, playerEn['player.more'])).toBe(false);
    expect(p.focused()).toBe('card-play');
    p.clock.advance(3_600_000);
    expect(played(p)).toEqual(['702']);
    p.press('ok');
    p.clock.advance(SETTLE_MS);
    expect(p.playback.play).toHaveBeenLastCalledWith({
      ...filmContextOf(FILMS, 2),
      startAtSec: 750,
    });
    expect(haltOf(p)).toBeNull();
    expect(p.focused()).toBe('seek');
  });

  it('Play again plays it from its start; Back leaves; CH+ goes on', async () => {
    const p = await watching(1);
    ends(p);
    p.press('right');
    expect(p.focused()).toBe('card-again');
    p.press('ok');
    expect(p.playback.play).toHaveBeenLastCalledWith({
      ...filmContextOf(FILMS, 1),
      startAtSec: 0,
    });
    plays(p);
    ends(p);
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '702', '703']);
    plays(p);
    await settle();
    ends(p);
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('card-back');
  });

  it('Up and Down leave the focus where it is: one line of keys', async () => {
    const p = await watching(1);
    ends(p);
    p.press('up');
    expect(p.focused()).toBe('card-play');
    p.press('down');
    expect(p.focused()).toBe('card-play');
  });

  it('the last film: today’s panel, Back first', async () => {
    const p = await watching(3);
    ends(p);
    expect(card(p)).toBeNull();
    expect(p.text()).toContain(playerEn['player.ended.film']);
    expect(p.focused()).toBe('back');
  });

  it('stopped from elsewhere: "Playback stopped", no card, and CH+ still goes on', async () => {
    const p = await watching(1);
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'hidden' }));
    p.act(() => p.playback.state.set({ s: 'idle' }));
    expect(card(p)).toBeNull();
    expect(p.text()).toContain(playerEn['player.stopped']);
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    expect(played(p)).toEqual(['702', '703']);
  });

  it('in French', async () => {
    const p = await watching(1, { locale: 'fr-FR' });
    ends(p);
    expect(haltOf(p)?.words).toContain(playerFr['player.ended.film']);
    expect(haltOf(p)?.words).toContain(playerFr['player.film.next.to']('Film 3'));
    expect(has(p, playerFr['player.card.film'])).toBe(true);
    expect(has(p, playerFr['player.again'])).toBe(true);
    expect(has(p, playerFr['player.back'])).toBe(true);
  });
});

describe('Back (AC10), from a film opened elsewhere than on its page', () => {
  it('the film it was opened on: back where it was, as before', async () => {
    const p = await watching(1);
    p.press('back');
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('another film: the player makes way for that film’s page', async () => {
    const page = defineScreen({
      createModel: (_ctx, params) => ({ id: params['id'], dispose: () => undefined }),
      View: ({ model }) => <h1>{`Page ${String(model.id)}`}</h1>,
    });
    const pages: FeatureModule = {
      id: 'pages',
      routes: [{ pattern: '/movie/:id', load: () => Promise.resolve(page) }],
    };
    const p = await watching(1, { pages: [pages] });
    p.press('channelUp');
    p.clock.advance(SETTLE_MS);
    plays(p);
    p.press('back');
    expect(p.shown()).toBe(false);
    p.press('back');
    await settle();
    expect(heading(p)).toBe('Page 703');
    expect(p.writes[p.writes.length - 1]).toBe('#/movie/703');
    expect(p.playback.stop).toHaveBeenCalledWith('back');
    // In the player's place: one more Back is Home.
    p.press('back');
    await settle();
    expect(heading(p)).toBe(HOME_TITLE);
  });
});
