// Settings → Playback → Audio and subtitles (US-44a; PRD US-44 AC8; 05 §4.12.2) in the real shell,
// focus engine and kit, reached from Settings' row: both orders by keys (the focus stays on the
// moved row's button), by the mouse and the finger, the switch with its hints, the announcements,
// a write the device didn't keep, Back, and French. A stand-in TrackService.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { tracksEn } from './messages.en.ts';
import { tracksFr } from './messages.fr.ts';
import {
  fakeTrackService,
  settle,
  startTracksPage,
  stopTracksPages,
  type TracksPage,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopTracksPages();
  dom.restore();
});

const UP = 'Move up';
const DOWN = 'Move down';

/** The last write's orders and switch. */
const lastWrite = (page: TracksPage) => page.tracks.setPrefs.mock.lastCall?.[0];

describe('the page (from Settings’ Playback row)', () => {
  it('shows both orders in their own languages, the switch, and the closing line', async () => {
    const page = await startTracksPage({ uiMode: 'tv' });
    expect(page.heading()).toBe(tracksEn['tracks.settings.title']);
    expect(page.rows('audio')).toEqual(['1 Français', '2 العربية', '3 English']);
    expect(page.rows('subtitles')).toEqual(['1 العربية', '2 Français', '3 English']);
    expect(page.host.querySelector('[lang="ar"]')?.textContent).toBe('العربية');
    const text = page.host.textContent ?? '';
    expect(text).toContain(tracksEn['tracks.settings.audio']);
    expect(text).toContain(tracksEn['tracks.settings.subtitles']);
    expect(text).toContain(tracksEn['tracks.settings.auto.hint']);
    expect(text).toContain(tracksEn['tracks.settings.footer']);
    // Automatic subtitles are on: the manual case's hint stays away.
    expect(text).not.toContain(tracksEn['tracks.settings.manual.hint']);
    // The focus starts on the first sound; TV has its Back key and no ‹ Back.
    expect(page.focused()).toBe('audio.0.row');
    expect(page.buttons('Back')).toHaveLength(0);
  });
});

describe('by keys (TV and desktop)', () => {
  it('Right to Move up, OK moves the row, the focus stays on its button, and it is said', async () => {
    const page = await startTracksPage({ uiMode: 'tv' });
    page.press('down');
    page.press('right');
    expect(page.focused()).toBe('audio.1.up');
    page.press('ok');
    expect(lastWrite(page)?.audio).toEqual(['ar', 'fr', 'en']);
    expect(page.rows('audio')).toEqual(['1 العربية', '2 Français', '3 English']);
    expect(page.focused()).toBe('audio.0.up');
    expect(page.announced()).toBe('العربية, 1 of 3');
    // First now: OK again does nothing.
    page.press('ok');
    expect(page.tracks.setPrefs).toHaveBeenCalledTimes(1);
    // Move down takes it back, and the focus follows it.
    page.press('right');
    expect(page.focused()).toBe('audio.0.down');
    page.press('ok');
    expect(lastWrite(page)?.audio).toEqual(['fr', 'ar', 'en']);
    expect(page.focused()).toBe('audio.1.down');
    expect(page.announced()).toBe('العربية, 2 of 3');
  });

  it('Down goes through the rows to the switch and the subtitle order; OK on the switch turns it', async () => {
    const page = await startTracksPage({ uiMode: 'tv' });
    page.press('down');
    page.press('down');
    page.press('down');
    expect(page.focused()).toBe('auto');
    page.press('ok');
    expect(lastWrite(page)?.autoSubtitles).toBe(false);
    expect(page.announced()).toBe('Subtitles for other languages, off');
    expect(page.host.textContent).toContain(tracksEn['tracks.settings.manual.hint']);
    page.press('down');
    expect(page.focused()).toBe('subtitles.0.row');
    page.press('right');
    page.press('right');
    page.press('ok');
    // Only the subtitle order changed; the switch stays as it was set.
    expect(lastWrite(page)).toEqual({
      audio: ['fr', 'ar', 'en'],
      subtitles: ['fr', 'ar', 'en'],
      autoSubtitles: false,
    });
    expect(page.focused()).toBe('subtitles.1.down');
  });

  it('Back goes back to Settings', async () => {
    const page = await startTracksPage({ uiMode: 'tv' });
    page.press('back');
    await settle();
    expect(page.shell.context.navigation.path.get()).toBe('/settings');
  });
});

describe('the mouse and the finger', () => {
  it.each(['desktop', 'touch'] as const)(
    '%s: Move up and Move down on any row, Back to Settings',
    async (uiMode) => {
      const page = await startTracksPage({ uiMode });
      // Each row has its two buttons; the first Move up and the last Move down say why they rest.
      expect(page.buttons(UP)).toHaveLength(6);
      const firstUp = page.buttons(UP)[0];
      expect(firstUp?.getAttribute('aria-disabled')).toBe('true');
      await page.click(firstUp as HTMLButtonElement);
      expect(page.tracks.setPrefs).not.toHaveBeenCalled();
      await page.click(page.buttons(UP)[2] as HTMLButtonElement);
      expect(lastWrite(page)?.audio).toEqual(['fr', 'en', 'ar']);
      await page.click(page.buttons(DOWN)[3] as HTMLButtonElement);
      expect(lastWrite(page)?.subtitles).toEqual(['fr', 'ar', 'en']);
      // ‹ Back is the page's own on the laptop; by touch the shell's top line has it.
      const back = page.buttons('Back');
      expect(back).toHaveLength(uiMode === 'desktop' ? 1 : 0);
      if (back[0] === undefined) page.press('back');
      else await page.click(back[0]);
      await settle();
      expect(page.shell.context.navigation.path.get()).toBe('/settings');
    },
  );

  it('the switch by a click', async () => {
    const page = await startTracksPage({ uiMode: 'desktop' });
    const row = [...page.host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(tracksEn['tracks.settings.auto']),
    );
    await page.click(row as HTMLButtonElement);
    expect(lastWrite(page)?.autoSubtitles).toBe(false);
  });
});

describe('what the device keeps', () => {
  it('a change the device didn’t keep stays for now, and a toast says so', async () => {
    const page = await startTracksPage({ tracks: fakeTrackService({ fail: true }) });
    await page.click(page.buttons(UP)[1] as HTMLButtonElement);
    expect(page.rows('audio')).toEqual(['1 العربية', '2 Français', '3 English']);
    expect(page.toasts()).toContain(tracksEn['tracks.settings.unsaved']);
  });

  it('a change made elsewhere shows at once', async () => {
    const page = await startTracksPage();
    const prefs = page.tracks.prefs.get();
    page.tracks.prefs.set({ ...prefs, audio: ['en', 'fr', 'ar'] });
    await settle();
    expect(page.rows('audio')).toEqual(['1 English', '2 Français', '3 العربية']);
  });
});

describe('in French', () => {
  it('the page in French, the languages still in their own', async () => {
    const page = await startTracksPage({ uiMode: 'tv', locale: 'fr-FR' });
    expect(page.heading()).toBe(tracksFr['tracks.settings.title']);
    expect(page.rows('audio')).toEqual(['1 Français', '2 العربية', '3 English']);
    page.press('down');
    page.press('right');
    page.press('ok');
    expect(page.announced()).toBe('العربية, 1 sur 3');
  });
});
