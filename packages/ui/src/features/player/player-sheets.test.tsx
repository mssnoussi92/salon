// The sheets over the player are a part of its own (CHORE-SIZE-18; ./sheets.ts), in the real shell:
// asked for once the picture has played for 2 s and at once under a panel; a press before it is
// there says "Loading…", runs once when it comes, the last one pressed; Back takes it back, the
// channel list, another channel, a panel or another dialog drops it; one that doesn't come is a
// toast, the film plays on, and the next press asks again. The part's one load for the page is
// tested apart.
import { appError } from '@salon/core/domain';
import type { PlaybackTracks } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { fakeCatalogue } from '../live/test-support.tsx';
import { streamLinkEn } from '../stream-link/messages.en.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import { CONTROLS_HIDE_MS } from './seek.ts';
import { sheetsPart, SHEETS_AFTER_MS } from './sheets.ts';
import {
  CHANNEL,
  contextOf,
  FILM,
  liveChannels,
  NO_TRACKS,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

const TRACKS: PlaybackTracks = {
  ...NO_TRACKS,
  text: [{ id: 't0', kind: 'text', lang: 'fre', trackLang: 'fr' }],
  textBy: 'user',
};

type SheetsPart = NonNullable<ReturnType<typeof sheetsPart.now>>;

/** The part's import as the test holds it: every ask waits until it is given or refused. */
let part: {
  asked: number;
  give(): Promise<void>;
  refuse(): Promise<void>;
};
let dom: Dom;
beforeEach(() => {
  dom = installDom();
  const real = sheetsPart.now();
  if (real === undefined) throw new Error('warmed up by test-support');
  let there = false;
  let asks: { resolve: (it: SheetsPart) => void; reject: (error: Error) => void }[] = [];
  const answered = async (answer: () => void): Promise<void> => {
    answer();
    asks = [];
    await settled();
  };
  part = {
    asked: 0,
    give: () =>
      answered(() => {
        there = true;
        for (const ask of asks) ask.resolve(real);
      }),
    refuse: () =>
      answered(() => {
        for (const ask of asks) ask.reject(new Error('not loaded'));
      }),
  };
  vi.spyOn(sheetsPart, 'now').mockImplementation(() => (there ? real : undefined));
  vi.spyOn(sheetsPart, 'load').mockImplementation(() => {
    part.asked += 1;
    return new Promise((resolve, reject) => asks.push({ resolve, reject }));
  });
});
afterEach(() => {
  stopPlayers();
  dom.restore();
  vi.restoreAllMocks();
});

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A film with subtitles and Copy stream link, that has just started to play, by keys. */
async function film(options: PlayerOptions = {}): Promise<Player> {
  const p = await startPlayer({ uiMode: 'tv', ...options });
  p.playback.externalOptions.mockReturnValue(['copy-link']);
  await p.open(FILM);
  p.act(() => {
    p.playback.playing();
    p.playback.tracks.set(TRACKS);
  });
  return p;
}

const dialogs = (): Element[] => [...document.querySelectorAll('[role="dialog"]')];
const toasts = (): string =>
  [...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent).join(' | ');
/** To the trigger `id` of the film's transport: Down from the seek bar, then Right. */
function goTo(p: Player, id: string): void {
  if (p.focused() === 'seek') p.press('down');
  for (let i = 0; i < 8 && p.focused() !== id; i += 1) p.press('right');
  expect(p.focused()).toBe(id);
}

describe('the part comes after the picture', () => {
  it('asked for once the film has played for 2 s, not while it starts or buffers', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(FILM);
    p.clock.advance(10_000);
    expect(part.asked).toBe(0);
    p.act(() => p.playback.playing());
    p.clock.advance(SHEETS_AFTER_MS - 1);
    expect(part.asked).toBe(0);
    // The stream opens again at a place: the 2 s start over with the picture.
    p.act(() => void p.playback.play(contextOf(FILM)));
    p.clock.advance(10_000);
    expect(part.asked).toBe(0);
    p.act(() => p.playback.playing());
    p.clock.advance(SHEETS_AFTER_MS);
    expect(part.asked).toBe(1);
    await part.give();
    p.act(() => void p.playback.play(contextOf(FILM)));
    p.act(() => p.playback.playing());
    p.clock.advance(SHEETS_AFTER_MS);
    expect(part.asked).toBe(1);
  });

  it('at once under a failure’s panel, whose Copy stream link needs it', async () => {
    const p = await startPlayer({ uiMode: 'desktop' });
    const ctx = await p.open(FILM);
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx,
        error: appError('FORMAT_UNSUPPORTED', 'play'),
        external: ['copy-link'],
      }),
    );
    p.clock.advance(0);
    expect(part.asked).toBe(1);
    await part.give();
    p.act(() => p.button(streamLinkEn['link.copy']).click());
    expect(dialogs()).toHaveLength(1);
  });

  it('a film left before it came asks nothing and leaves no timer', async () => {
    const p = await film();
    p.press('back');
    p.press('back');
    await settled();
    p.clock.advance(SHEETS_AFTER_MS);
    expect(part.asked).toBe(0);
  });
});

describe('a press before the part is there', () => {
  it('says "Loading…", then opens its menu once, however often it was pressed; Back gives the focus back', async () => {
    const p = await film();
    goTo(p, 'subtitles');
    p.press('ok');
    expect(p.text()).toContain(playerEn['player.sheets.loading']);
    expect(dialogs()).toHaveLength(0);
    p.press('ok');
    await part.give();
    expect(dialogs()).toHaveLength(1);
    expect(p.text()).not.toContain(playerEn['player.sheets.loading']);
    expect(p.focused()).toContain('subtitles-menu');
    p.press('back');
    expect(dialogs()).toHaveLength(0);
    expect(p.focused()).toBe('subtitles');
    // From now on a press opens at once.
    p.press('ok');
    expect(dialogs()).toHaveLength(1);
  });

  it('the last one pressed opens', async () => {
    const p = await film();
    goTo(p, 'subtitles');
    p.press('ok');
    goTo(p, 'more');
    p.press('ok');
    await part.give();
    expect(dialogs()).toHaveLength(1);
    expect(dialogs()[0]?.textContent).toContain(streamLinkEn['link.copy']);
    expect(p.button(playerEn['player.more']).getAttribute('aria-expanded')).toBe('true');
  });

  it('Back takes it back, and nothing else', async () => {
    const p = await film();
    goTo(p, 'subtitles');
    p.press('ok');
    p.press('back');
    expect(p.text()).not.toContain(playerEn['player.sheets.loading']);
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('subtitles');
    await part.give();
    expect(dialogs()).toHaveLength(0);
    // The next Back is the controls', as ever.
    p.press('back');
    expect(p.shown()).toBe(false);
  });

  it('in a channel’s row too: Back takes the press back, the next one goes to the picture', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(CHANNEL);
    p.act(() => {
      p.playback.playing();
      p.playback.tracks.set(TRACKS);
    });
    p.press('right');
    expect(p.focused()).toBe('subtitles');
    p.press('ok');
    p.press('back');
    expect(p.focused()).toBe('subtitles');
    p.press('back');
    expect(p.focused()).toBe('picture');
    await part.give();
    expect(dialogs()).toHaveLength(0);
  });

  it('from the picture too, once the controls have gone: the film plays on', async () => {
    const p = await film();
    goTo(p, 'subtitles');
    p.press('ok');
    p.act(() => p.clock.advance(CONTROLS_HIDE_MS));
    expect(p.shown()).toBe(false);
    expect(p.focused()).toBe('picture');
    p.press('back');
    expect(p.text()).not.toContain(playerEn['player.sheets.loading']);
    expect(p.playback.stop).not.toHaveBeenCalled();
    await part.give();
    expect(dialogs()).toHaveLength(0);
    // The next Back leaves, as ever.
    p.press('back');
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('back');
  });

  it('under a failure too: Back takes the press back, the next one goes to the panel', async () => {
    const p = await film();
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx: p.playback.last(),
        error: appError('STREAM_FAILED', 'play'),
        external: [],
      }),
    );
    p.press('down');
    expect(p.focused()).toBe('more');
    p.press('ok');
    expect(p.text()).toContain(playerEn['player.sheets.loading']);
    p.press('back');
    expect(p.text()).not.toContain(playerEn['player.sheets.loading']);
    expect(p.focused()).toBe('more');
    p.press('back');
    expect(p.focused()).toBe('retry');
    await part.give();
    expect(dialogs()).toHaveLength(0);
  });

  it('the channel list opened after it drops it: no menu over the list, nor once it has closed', async () => {
    const p = await startPlayer({ uiMode: 'tv', services: { catalogue: fakeCatalogue() } });
    await p.openContext(zapContextOf(liveChannels(3), 0));
    p.act(() => {
      p.playback.playing();
      p.playback.tracks.set(TRACKS);
    });
    p.press('right');
    expect(p.focused()).toBe('subtitles');
    p.press('ok');
    expect(p.text()).toContain(playerEn['player.sheets.loading']);
    for (let i = 0; i < 4 && p.focused() !== 'guide-open'; i += 1) p.press('left');
    expect(p.focused()).toBe('guide-open');
    p.press('ok');
    expect(p.host.querySelector('[data-guide]')).not.toBeNull();
    expect(p.text()).not.toContain(playerEn['player.sheets.loading']);
    p.press('back');
    expect(p.host.querySelector('[data-guide]')).toBeNull();
    await part.give();
    expect(dialogs()).toHaveLength(0);
  });

  it('another dialog drops it: "Still watching?" stays alone on screen', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(CHANNEL);
    p.act(() => {
      p.playback.playing();
      p.playback.tracks.set(TRACKS);
    });
    p.press('right');
    p.press('ok');
    p.act(() => p.playback.stillWatching.set({ deadline: p.clock.monotonic() + 60_000 }));
    await settled();
    expect(dialogs()).toHaveLength(1);
    await part.give();
    expect(dialogs()).toHaveLength(1);
    expect(p.focused()).toBe('still-watching.continue');
  });

  it('another channel drops it', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.openContext(zapContextOf(liveChannels(3), 0));
    p.act(() => {
      p.playback.playing();
      p.playback.tracks.set(TRACKS);
    });
    p.press('right');
    p.press('ok');
    p.press('channelUp');
    await part.give();
    expect(dialogs()).toHaveLength(0);
  });

  it('a failure drops it: its panel has the focus', async () => {
    const p = await film();
    goTo(p, 'subtitles');
    p.press('ok');
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx: p.playback.last(),
        error: appError('STREAM_FAILED', 'play'),
        external: [],
      }),
    );
    await part.give();
    expect(dialogs()).toHaveLength(0);
    expect(p.focused()).toBe('retry');
  });

  it('leaving drops it, without a word', async () => {
    const p = await film();
    goTo(p, 'subtitles');
    p.press('ok');
    p.press('stop');
    await part.refuse();
    expect(document.body.textContent).not.toContain(playerEn['player.sheets.unloaded']);
  });
});

describe('a part that doesn’t come', () => {
  it.each([
    ['en-GB', playerEn],
    ['fr-FR', playerFr],
  ] as const)(
    '%s: says so, the film plays on, and the next press asks again',
    async (locale, words) => {
      const p = await film({ locale });
      goTo(p, 'subtitles');
      p.press('ok');
      expect(part.asked).toBe(1);
      await part.refuse();
      expect(toasts()).toContain(words['player.sheets.unloaded']);
      expect(p.text()).not.toContain(words['player.sheets.loading']);
      expect(dialogs()).toHaveLength(0);
      expect(p.playback.stop).not.toHaveBeenCalled();
      expect(p.playback.play).toHaveBeenCalledTimes(1);
      expect(p.focused()).toBe('subtitles');
      p.press('ok');
      expect(part.asked).toBe(2);
      await part.give();
      expect(dialogs()).toHaveLength(1);
    },
  );

  it('asked for ahead of a press, it fails without a word', async () => {
    const p = await film();
    p.clock.advance(SHEETS_AFTER_MS);
    expect(part.asked).toBe(1);
    await part.refuse();
    expect(document.body.textContent).not.toContain(playerEn['player.sheets.unloaded']);
  });
});

describe('the part’s load', () => {
  it('is one for the page, and asked for again after it failed', async () => {
    vi.resetModules();
    let asked = 0;
    vi.doMock('./sheets-part.tsx', () => {
      asked += 1;
      if (asked === 1) throw new Error('not loaded');
      return { openTracks: vi.fn() };
    });
    const fresh = (await import('./sheets.ts')).sheetsPart;
    expect(fresh.now()).toBeUndefined();
    await expect(fresh.load()).rejects.toThrow();
    expect(fresh.now()).toBeUndefined();
    const [one, two] = await Promise.all([fresh.load(), fresh.load()]);
    expect(one).toBe(two);
    expect(fresh.now()).toBe(one);
    expect(asked).toBe(2);
    vi.doUnmock('./sheets-part.tsx');
  });
});
