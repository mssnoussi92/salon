// A subtitle file from the device in the player (PLY-07a; OD-09 §2; US-44 AC3 as amended; 05
// §4.11.1, §4.11.4, §4.14.1) in the real shell, focus engine and kit, over the stand-in
// controller: where the device has a file picker, a film's Subtitles menu is always there and ends
// with "Load a subtitle file…", which opens the hidden file input within the press; a picked file
// is read, named in the menu and on, with a toast; its timing moves in 0.5 s steps by the mouse,
// the keys and the finger; a file that can't be used says why, in English and French; a film the
// picker's hiding stopped plays on; a file whose reader comes late never lands on another film or
// episode (CHORE-SIZE-17). Where it has none (the TVs), and on live, nothing changes. The subtitle
// lines are written for the test.
import * as app from '@salon/core/app';
import type { CatalogueService, ReadSubtitleFile } from '@salon/core/app';
import type { PlaybackTrack, PlaybackTracks, PlayContext } from '@salon/core/ports';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FSI, PDI } from '../../i18n/bidi.ts';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from '../tracks/messages.en.ts';
import { tracksFr } from '../tracks/messages.fr.ts';
import type { PickedFile } from '../tracks/subtitle-files.ts';
import { episodeItem } from '../series-detail/episodes.ts';
import { playerEn } from './messages.en.ts';
import {
  CHANNEL,
  contextOf,
  FILM,
  filmContextOf,
  filmList,
  NO_TRACKS,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

// The reader's part (CHORE-SIZE-17) is there, unless a test holds it; the rest of what it may do,
// late or missing, is ../tracks/subtitle-files.test.ts's.
vi.mock('@salon/core/app', { spy: true });
let read: ReadSubtitleFile;
beforeAll(async () => {
  read = await app.loadSubtitleReader();
});

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const SRT = '1\r\n00:00:01,000 --> 00:00:02,500\r\nUne ligne écrite pour le test\r\n';
const ARABIC: PlaybackTrack = { id: 't0', kind: 'text', lang: 'ara', trackLang: 'ar' };
const WITH_TEXT: PlaybackTracks = { ...NO_TRACKS, text: [ARABIC] };

interface Options extends PlayerOptions {
  readonly item?: typeof FILM;
  readonly tracks?: PlaybackTracks;
}

async function playing(options: Options = {}): Promise<Player> {
  const { item = FILM, tracks = NO_TRACKS, ...rest } = options;
  const p = await startPlayer({ subtitleFiles: true, ...rest });
  await p.open(item);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
    p.playback.tracks.set(tracks);
  });
  return p;
}

/** A file as the picker gives it. */
function file(name: string, text: string | Uint8Array, size?: number): PickedFile {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  return {
    name,
    size: size ?? bytes.byteLength,
    arrayBuffer: () => Promise.resolve(bytes.slice().buffer),
  };
}

const select = (p: Player): HTMLButtonElement | null =>
  p.host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
const menu = (): HTMLElement | null => document.querySelector('[role="menu"]');
const options = (): string[] =>
  [...document.querySelectorAll('[role="menuitemradio"]')].map((o) => o.textContent ?? '');
const fileInput = (p: Player): HTMLInputElement | null =>
  p.host.querySelector<HTMLInputElement>('input[type="file"]');

/** A button anywhere in the document (the menu is in the shell's overlay layer). */
function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
  if (found === undefined) throw new Error(`no "${name}" button`);
  return found;
}
const hasButton = (name: string): boolean => {
  try {
    button(name);
    return true;
  } catch {
    return false;
  }
};

/** The picker gives `picked`: its change event, as the browser fires it. */
async function pick(p: Player, picked: PickedFile): Promise<void> {
  const input = fileInput(p);
  if (input === null) throw new Error('no file input');
  Object.defineProperty(input, 'files', { value: [picked], configurable: true });
  p.act(() => input.dispatchEvent(new Event('change')));
  await settle();
}

const toasts = (): string =>
  [...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent).join(' | ');

describe('where the device has a file picker: always a Subtitles menu on a film (OD-09)', () => {
  it('desktop: "Subtitles: Off" with no text track; the menu ends with Load a subtitle file…', async () => {
    const p = await playing();
    expect(select(p)?.textContent).toBe('Subtitles:Off');
    p.act(() => select(p)?.click());
    expect(options()).toEqual(['Off']);
    expect(menu()?.parentElement?.textContent).toContain(tracksEn['tracks.file.load']);
    // No timing before a file.
    expect(hasButton(tracksEn['tracks.timing.later'])).toBe(false);
  });

  it('Load opens the hidden file input within the press, and closes the menu', async () => {
    const p = await playing({ tracks: WITH_TEXT });
    const input = fileInput(p);
    expect(input?.accept).toBe('.srt,.vtt,text/vtt,application/x-subrip');
    expect(input?.tabIndex).toBe(-1);
    expect(input?.getAttribute('aria-hidden')).toBe('true');
    const click = vi.spyOn(input as HTMLInputElement, 'click');
    p.act(() => select(p)?.click());
    expect(options()).toEqual(['Off', 'العربية']);
    p.act(() => button(tracksEn['tracks.file.load']).click());
    expect(click).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
  });

  it('a picked file: read, handed to the controller, named and on in the menu, with a toast', async () => {
    const p = await playing({ tracks: WITH_TEXT });
    p.act(() => select(p)?.click());
    p.act(() => button(tracksEn['tracks.file.load']).click());
    await pick(p, file('Film.fr.srt', SRT));
    expect(p.playback.addSubtitles).toHaveBeenCalledOnce();
    const added = p.playback.addSubtitles.mock.lastCall?.[0];
    expect(added).toMatchObject({ source: 'file', label: 'Film.fr' });
    expect(added?.vtt(0)).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nUne ligne écrite pour le test\n',
    );
    // Named by the file, less its .srt: in the toast, the trigger and the menu.
    expect(toasts()).toContain(`Subtitles added: ${FSI}Film.fr${PDI}`);
    expect(select(p)?.textContent).toBe('Subtitles:Film.fr');
    p.act(() => select(p)?.click());
    expect(options()).toEqual(['Off', 'العربية', 'Film.fr']);
    expect(document.querySelector('[aria-checked="true"]')?.textContent).toBe('Film.fr');
    // Off turns it off, through the controller's frozen selectText.
    p.act(() => button('Off').click());
    expect(p.playback.selectText).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('the timing: −0.5 s, the offset, +0.5 s, by the mouse; shown only while the file is on', async () => {
    const p = await playing();
    p.act(() => select(p)?.click());
    p.act(() => button(tracksEn['tracks.file.load']).click());
    await pick(p, file('Film.fr.srt', SRT));
    p.act(() => select(p)?.click());
    const timing = (): string =>
      document.querySelector('[role="group"] [role="status"]')?.textContent ?? '';
    expect(document.querySelector('[role="group"]')?.textContent).toContain(
      tracksEn['tracks.timing'],
    );
    expect(timing()).toBe('0 s');
    p.act(() => button(tracksEn['tracks.timing.later']).click());
    expect(p.playback.shiftSubtitles).toHaveBeenLastCalledWith(0.5);
    expect(timing()).toBe('+0.5 s');
    p.act(() => button(tracksEn['tracks.timing.earlier']).click());
    p.act(() => button(tracksEn['tracks.timing.earlier']).click());
    expect(timing()).toBe('−0.5 s');
    expect(menu()).not.toBeNull();
    expect(document.body.textContent).toContain(tracksEn['tracks.timing.hint']);
    // Off: no timing.
    p.act(() =>
      p.playback.tracks.set({ ...p.playback.tracks.get(), textId: null, textBy: 'user' }),
    );
    expect(hasButton(tracksEn['tracks.timing.later'])).toBe(false);
  });

  it('TV layout on a device with a picker: Down past the options to Load, then the timing row', async () => {
    const p = await playing({ uiMode: 'tv' });
    p.act(() => void p.playback.addSubtitles({ source: 'file', label: 'Film.fr', vtt: () => '' }));
    p.press('down');
    p.press('right');
    p.press('right');
    expect(p.focused()).toBe('subtitles');
    p.press('ok');
    expect(p.focused()).toBe('subtitles-menu.track0');
    p.press('down');
    expect(p.focused()).toBe('subtitles-menu.load');
    p.press('down');
    expect(p.focused()).toBe('subtitles-menu.earlier');
    p.press('ok');
    expect(p.playback.shiftSubtitles).toHaveBeenLastCalledWith(-0.5);
    p.press('right');
    expect(p.focused()).toBe('subtitles-menu.later');
    p.press('ok');
    expect(p.playback.shiftSubtitles).toHaveBeenLastCalledWith(0.5);
    // Back closes the menu; the focus goes back to its trigger.
    p.press('back');
    expect(menu()).toBeNull();
    expect(p.focused()).toBe('subtitles');
  });

  it('touch: the top bar’s subtitles icon opens the sheet, with Load and the timing', async () => {
    const p = await playing({ uiMode: 'touch' });
    p.act(() => p.button(tracksEn['tracks.subtitles.now']('Off')).click());
    expect(menu()?.closest('[class*="sheet"]')).not.toBeNull();
    const input = fileInput(p) as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    p.act(() => button(tracksEn['tracks.file.load']).click());
    expect(click).toHaveBeenCalledOnce();
    await pick(p, file('Film.fr.srt', SRT));
    p.act(() => p.button(tracksEn['tracks.subtitles.now']('Film.fr')).click());
    p.act(() => button(tracksEn['tracks.timing.later']).click());
    expect(p.playback.shiftSubtitles).toHaveBeenLastCalledWith(0.5);
  });

  it('a file that can’t be used says why: too large, no subtitles, unreadable, not shown', async () => {
    const p = await playing();
    await pick(p, file('big.srt', SRT, 2 * 1024 * 1024 + 1));
    expect(toasts()).toContain(tracksEn['tracks.file.large']);
    await pick(p, file('notes.txt', 'Une liste de courses\n'));
    expect(toasts()).toContain(tracksEn['tracks.file.empty']);
    await pick(p, {
      name: 'gone.srt',
      size: 10,
      arrayBuffer: () => Promise.reject(new Error('NotReadableError')),
    });
    expect(toasts()).toContain(tracksEn['tracks.file.unreadable']);
    expect(p.playback.addSubtitles).not.toHaveBeenCalled();
    p.playback.addSubtitles.mockReturnValueOnce(false);
    await pick(p, file('Film.fr.srt', SRT));
    expect(toasts()).toContain(tracksEn['tracks.file.unsupported']);
  });

  it('French: the row and the toasts in French', async () => {
    const p = await playing({ locale: 'fr-FR' });
    p.act(() => select(p)?.click());
    expect(hasButton(tracksFr['tracks.file.load'])).toBe(true);
    p.act(() => button(tracksFr['tracks.file.load']).click());
    await pick(p, file('vide.srt', ''));
    expect(toasts()).toContain(tracksFr['tracks.file.empty']);
    await pick(p, file('Film.fr.srt', SRT));
    expect(toasts()).toContain(`Sous-titres ajoutés : ${FSI}Film.fr${PDI}`);
    p.act(() => select(p)?.click());
    p.act(() => button(tracksFr['tracks.timing.later']).click());
    expect(document.querySelector('[role="group"] [role="status"]')?.textContent).toBe('+0,5 s');
  });
});

describe('the picker hid the page (a phone’s may: US-47 AC1)', () => {
  /** Load pressed, then the page hidden: the controller stopped the film. */
  async function stoppedByPicker(): Promise<Player> {
    const p = await playing();
    p.act(() => select(p)?.click());
    p.act(() => button(tracksEn['tracks.file.load']).click());
    p.act(() => p.playback.state.set({ s: 'idle' }));
    expect(p.text()).toContain('Playback stopped');
    expect(p.playback.play).toHaveBeenCalledOnce();
    return p;
  }

  it('a file picked: shown, and the film plays on from where it was', async () => {
    const p = await stoppedByPicker();
    await pick(p, file('Film.fr.srt', SRT));
    expect(p.playback.addSubtitles).toHaveBeenCalledOnce();
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(p.playback.last()).toMatchObject({ item: { id: FILM.id }, startAtSec: 600 });
  });

  it('a file, or its reader, that takes its time never holds the film', async () => {
    const p = await stoppedByPicker();
    await pick(p, { ...file('Film.fr.srt', SRT), arrayBuffer: () => new Promise(() => undefined) });
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(p.playback.addSubtitles).not.toHaveBeenCalled();
  });

  it('the picker closed with no file: the film plays on too', async () => {
    const p = await stoppedByPicker();
    p.act(() => fileInput(p)?.dispatchEvent(new Event('cancel')));
    await settle();
    expect(p.playback.play).toHaveBeenCalledTimes(2);
  });

  it('a pick with no stop starts nothing; a stop after the picker closed is the user’s', async () => {
    const p = await playing();
    p.act(() => select(p)?.click());
    p.act(() => button(tracksEn['tracks.file.load']).click());
    await pick(p, file('Film.fr.srt', SRT));
    p.act(() => p.playback.state.set({ s: 'idle' }));
    p.act(() => fileInput(p)?.dispatchEvent(new Event('cancel')));
    await settle();
    expect(p.playback.play).toHaveBeenCalledOnce();
  });
});

describe('the reader comes after the screen moved on (CHORE-SIZE-17)', () => {
  const FILMS = filmList(3);
  const SETTLE_MS = 400;

  /** The reader's part held from now, until it is given or refused. */
  function holdReader() {
    let give: (read: ReadSubtitleFile) => void = () => undefined;
    let refuse: (error: Error) => void = () => undefined;
    vi.mocked(app.loadSubtitleReader).mockReturnValueOnce(
      new Promise((resolve, reject) => {
        give = resolve;
        refuse = reject;
      }),
    );
    return {
      async arrives(): Promise<void> {
        give(read);
        await settle();
      },
      async fails(): Promise<void> {
        refuse(new Error('offline'));
        await settle();
      },
    };
  }

  const plays = (p: Player): void => p.act(() => p.playback.playing());

  /** `ctx` plays, and `Film 2.srt` was picked while its reader is still on its way. */
  async function waiting(ctx: PlayContext, services?: PlayerOptions['services']) {
    const p = await startPlayer({
      subtitleFiles: true,
      ...(services === undefined ? {} : { services }),
    });
    await p.openContext(ctx);
    plays(p);
    await settle();
    const reader = holdReader();
    await pick(p, file('Film 2.srt', SRT));
    return { p, reader };
  }

  const step = (p: Player, to: 'previous' | 'next', index: number): void => {
    const name = playerEn[`player.film.${to}.to`](FILMS[index]?.title ?? '');
    p.act(() => p.button(name).click());
  };

  function nothingShown(p: Player): void {
    expect(p.playback.addSubtitles).not.toHaveBeenCalled();
    expect(toasts()).not.toContain('Film 2');
    expect(toasts()).not.toContain(tracksEn['tracks.file.unloaded']);
  }

  it('Next film: film 2’s file isn’t shown over film 3, and nothing is said', async () => {
    const { p, reader } = await waiting(filmContextOf(FILMS, 1));
    step(p, 'next', 2);
    p.clock.advance(SETTLE_MS);
    plays(p);
    expect(p.playback.last().item.id).toBe('703');
    await reader.arrives();
    nothingShown(p);
    // Film 3's own file, picked now, is.
    await pick(p, file('Film 3.srt', SRT));
    expect(p.playback.addSubtitles).toHaveBeenCalledOnce();
    expect(toasts()).toContain(`${FSI}Film 3${PDI}`);
  });

  it('Next film, and the reader doesn’t load: film 3 says nothing of it', async () => {
    const { p, reader } = await waiting(filmContextOf(FILMS, 1));
    step(p, 'next', 2);
    p.clock.advance(SETTLE_MS);
    plays(p);
    expect(p.playback.last().item.id).toBe('703');
    await reader.fails();
    nothingShown(p);
  });

  it('back on film 2 while film 3 still plays: not shown over film 3', async () => {
    const { p, reader } = await waiting(filmContextOf(FILMS, 1));
    step(p, 'next', 2);
    p.clock.advance(SETTLE_MS);
    plays(p);
    // The screen is on film 2 at once; the controller is on film 3 for 400 ms more.
    step(p, 'previous', 1);
    expect(p.playback.last().item.id).toBe('703');
    await reader.arrives();
    nothingShown(p);
  });

  it('Next and back before the 400 ms: film 2 never stopped, and gets its file', async () => {
    const { p, reader } = await waiting(filmContextOf(FILMS, 1));
    step(p, 'next', 2);
    step(p, 'previous', 1);
    await reader.arrives();
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.playback.addSubtitles).toHaveBeenCalledOnce();
    expect(toasts()).toContain(`${FSI}Film 2${PDI}`);
  });

  it('Next episode: the same, and while its details are read the last one still plays', async () => {
    const base = { seriesId: '501', season: 1, container: 'mkv' };
    const episode = (number: number) => ({ ...base, id: `71${String(number)}`, number });
    const series = { ...FILM, kind: 'series', id: '501', title: 'Example Series' } as const;
    const episodes = [episode(1), episode(2)];
    const detail = {
      data: { id: '501', seasons: [{ number: 1 }], episodes, fetchedAt: 1 },
      fetchedAt: 1,
      stale: false,
      origin: 'cache',
    } as const;
    const seriesDetail = vi.fn<CatalogueService['seriesDetail']>(() => Promise.resolve(detail));
    const catalogue = {
      seriesDetail,
      onRevalidated: () => () => undefined,
    } as unknown as CatalogueService;
    const first = { ...contextOf(episodeItem(series, episode(1))), seriesId: '501' };
    const { p, reader } = await waiting(first, { catalogue });
    let answer = (): void => undefined;
    seriesDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => {
          resolve(detail);
        };
      }),
    );
    p.act(() => p.button(playerEn['player.next']).click());
    await settle();
    // Episode 2 is on screen, episode 1 still plays: a file of either isn't shown over it.
    expect(p.playback.last().item.id).toBe('711');
    await pick(p, file('Film 2.srt', SRT));
    nothingShown(p);
    answer();
    await settle();
    plays(p);
    expect(p.playback.last().item.id).toBe('712');
    await reader.arrives();
    nothingShown(p);
  });
});

describe('where it has none (the TVs), and on live', () => {
  it('a TV profile: no Subtitles menu without a text track, no Load row with one, no input', async () => {
    const none = await playing({ subtitleFiles: false, uiMode: 'tv' });
    expect(select(none)).toBeNull();
    expect(fileInput(none)).toBeNull();
    none.stop();
    const some = await playing({ subtitleFiles: false, tracks: WITH_TEXT });
    openMenu(some);
    expect(options()).toEqual(['Off', 'العربية']);
    expect(hasButton(tracksEn['tracks.file.load'])).toBe(false);
  });

  it('live: no Load row and no input, even where the device has a picker', async () => {
    const p = await playing({ uiMode: 'tv', item: CHANNEL, tracks: WITH_TEXT });
    expect(fileInput(p)).toBeNull();
    openMenu(p);
    expect(options()).toEqual(['Off', 'العربية']);
    expect(hasButton(tracksEn['tracks.file.load'])).toBe(false);
  });
});

describe('the subtitles above the controls', () => {
  it('while the controls show, the screen is marked and says how far the cues rise', async () => {
    const p = await playing();
    const screen = p.host.querySelector<HTMLElement>('section');
    expect(p.shown()).toBe(true);
    expect(screen?.hasAttribute('data-controls')).toBe(true);
    expect(screen?.style.getPropertyValue('--cue-lift')).toMatch(/^\d+(\.\d+)?px$/);
    p.clock.advance(5_000);
    expect(p.shown()).toBe(false);
    expect(screen?.hasAttribute('data-controls')).toBe(false);
  });
});

/** Opens the Subtitles menu from its trigger. */
function openMenu(p: Player): void {
  p.act(() => select(p)?.click());
}
