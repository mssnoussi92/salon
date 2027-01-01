// The sheets over the player, a part that comes after the picture (CHORE-SIZE-18; what is in it:
// ./sheets-part.tsx). Nothing in it is needed for a picture to start, so it is asked for once the
// picture has played for 2 s, when the first buffering is over, and at once under a failure's or a
// stop's panel, whose keys open some of it. From then on a press opens its sheet at once.
// A press that comes before the part is kept: the chip says "Loading…", and the sheet opens when the
// part is there, once, the last one pressed. Back takes the press back; the channel list opened after
// it, another channel or film, a panel that comes or goes and another dialog drop it. A part that
// doesn't come is a toast in plain words, never a stop: the picture plays on, and the next press asks
// again.
// The seasons and the episodes are a part of their own, by the same rules (US-34b; ./episodes-sheet.tsx):
// their rows are a long list's, and only an episode needs them.
import { writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import { createContext } from 'preact';
import { useContext, useLayoutEffect, useMemo } from 'preact/hooks';
import { useApp } from '../../shell/context.ts';
import type { AppContext } from '../../shell/types.ts';
import { panelUp, type PlayerModel } from './player-model.ts';

interface Part<T> {
  now(): T | undefined;
  /** Its one load for the page; one that didn't come is asked for again the next time. */
  load(): Promise<T>;
}

/** The picture plays this long before the part is asked for. */
export const SHEETS_AFTER_MS = 2_000;

/** Longer than the 3 s of a confirmation: two sentences to read, as a subtitle file's. */
const NOT_LOADED_MS = 8_000;

const ignore = (): void => undefined;

function partOf<T>(fetch: () => Promise<T>): Part<T> {
  let there: T | undefined;
  let coming: Promise<T> | undefined;
  const fetched = async (): Promise<T> => (there = await fetch());
  return {
    now: () => there,
    load() {
      // Caught here and not on the import itself: the build waits for the part's stylesheets before
      // it, and one that fails would go past a handler there.
      coming ??= fetched().catch((error: unknown) => {
        coming = undefined;
        throw error;
      });
      return coming;
    },
  };
}

export const sheetsPart = partOf(() => import('./sheets-part.tsx'));
export const episodesPart = partOf(() => import('./episodes-sheet.tsx'));
type SheetsPart = typeof import('./sheets-part.tsx');
type EpisodesPart = typeof import('./episodes-sheet.tsx');

/**
 * What the opener follows: the picture, the item on screen, the channel list over it, and whether there
 * are episodes to choose from.
 */
type SheetsModel = Pick<PlayerModel, 'view' | 'channel' | 'heading' | 'guide' | 'season'>;

export interface Sheets {
  /** A press waits for the part. */
  readonly waiting: ReadableStore<boolean>;
  /** Opens a sheet: now, or once the part is there. */
  open(show: (part: SheetsPart) => void): void;
  /** The same for the seasons and the episodes, from their own part. */
  openEpisodes(show: (part: EpisodesPart) => void): void;
  /** Back: the press that waits is taken back. False when none waits. */
  cancel(): boolean;
  dispose(): void;
}

export function createSheets(
  { clock, overlays, i18n }: Pick<AppContext, 'clock' | 'i18n' | 'overlays'>,
  { view, channel, heading, guide, season }: SheetsModel,
): Sheets {
  const waiting = writable(false);
  /** The press that waits, a new object each time: an older one's answer finds it replaced. */
  let press: object | null = null;
  let timer: Unsubscribe | undefined;
  const stopTimer = (): void => {
    timer?.();
    timer = undefined;
  };
  const drop = (): void => {
    press = null;
    waiting.set(false);
  };
  /** Ahead of a press, without a word when it fails: the press will ask again. */
  const ahead = (): void => {
    timer = undefined;
    void sheetsPart.load().catch(ignore);
    if (season.get() !== null) void episodesPart.load().catch(ignore);
  };
  const follow = (): void => {
    stopTimer();
    const all = season.get() === null || episodesPart.now() !== undefined;
    if (all && sheetsPart.now() !== undefined) return;
    const now = view.get();
    // A panel's by a timer too: leaving the player stops the playback just before the screen goes.
    if (panelUp(now)) timer = clock.after(0, ahead);
    else if (now.s === 'playing' && now.buffering !== true) {
      timer = clock.after(SHEETS_AFTER_MS, ahead);
    }
  };
  const unfollow = [view.subscribe(follow), season.subscribe(follow)];
  follow();
  // List was pressed after it: the list has the focus, and no sheet opens over it.
  const unlisted = guide?.panel.subscribe((panel) => {
    if (panel !== 'closed') drop();
  });
  /** What a press is on: the item, with a panel up or not. */
  const place = (): string =>
    `${String(panelUp(view.get()))} ${channel.get()?.itemKey ?? heading.get()}`;

  const open = <T>(part: Part<T>, show: (part: T) => void): void => {
    const now = part.now();
    if (now !== undefined) {
      show(now);
      return;
    }
    const from = place();
    const mine = {};
    press = mine;
    waiting.set(true);
    part.load().then(
      (found) => {
        if (press !== mine) return;
        drop();
        if (place() === from && !overlays.dialogOpen.get()) show(found);
      },
      () => {
        if (press !== mine) return;
        drop();
        overlays.showToast({
          text: i18n.translator.get().t('player.sheets.unloaded'),
          durationMs: NOT_LOADED_MS,
        });
      },
    );
  };

  return {
    waiting,
    open: (show) => open(sheetsPart, show),
    openEpisodes: (show) => open(episodesPart, show),
    cancel() {
      const waited = press !== null;
      drop();
      return waited;
    },
    dispose() {
      drop();
      stopTimer();
      for (const stop of unfollow) stop();
      unlisted?.();
    },
  };
}

/** The opener of the player on screen, for its controls. */
export const SheetsContext = createContext<Sheets | null>(null);

export function useSheets(): Sheets {
  const sheets = useContext(SheetsContext);
  if (sheets === null) throw new Error('no player around this control');
  return sheets;
}

/** One opener for as long as the player is on screen. */
export function useNewSheets(model: PlayerModel): Sheets {
  const app = useApp();
  const sheets = useMemo(() => createSheets(app, model), [app, model]);
  useLayoutEffect(() => () => sheets.dispose(), [sheets]);
  return sheets;
}
