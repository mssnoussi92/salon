// What each key does in the player (US-42 AC2; 05 §4.11.1, §4.11.3, §6.2, §6.3), as the focus
// engine's `onAction` handlers call it: on the picture (the controls hidden, or live, where the
// overlay never takes the focus), on the film's seek bar, or on another control. The controller
// has seen the key already (it counts input for "Still watching?", playback DESIGN.md §15).
// Zapping (US-20): Up/Down on a live picture and CH± (PageUp/PageDown on the laptop) wherever the
// focus is; on a failed or a stopped channel too, whose panel sits in the controls over their row
// (US-51c, BUG-PLY-13), so neither ends the zapping: with the remote and on the laptop Up and Down zap there
// too, whichever key is lit (./table-frame.tsx). A stopped channel's panel leaves Play/Pause alone: Space presses Play again. OK on a
// live picture opens the channel list over it (US-21, through `press`), whose own keys are its
// (./guide.tsx); Left on it goes back to the last channel watched (US-22, through `zapBack`), once
// per press: held, it would flip between the two. With none to go back to, it shows the overlay, as
// any other key. The info panel is a later item's (US-23a's brief §11); Right on a live picture
// already reaches the panel's track menus (US-44a, US-44b). CH± (PageUp/PageDown) on a film open
// the next or the previous film of its list (US-70 AC1), wherever the focus is, a failure's panel
// too; an episode has none. Play/Pause on live shows the banner
// (US-23a, through `togglePause`). Left and Right stay the physical keys on live: commands, not
// directions (05 §7.7).
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import type { PlayerModel } from './player-model.ts';
import { JUMP_SEC } from './seek.ts';

/** Where the focus is when the key arrives. */
export type KeyPlace = 'picture' | 'seek' | 'control';

/** The step a zap key takes (US-20 AC1, AC2: Up and CH+ the next channel), or null for another key. */
function zapStep(action: InputEvent['action'], arrows: boolean): 1 | -1 | null {
  if (action === 'channelUp' || (arrows && action === 'up')) return 1;
  if (action === 'channelDown' || (arrows && action === 'down')) return -1;
  return null;
}

/** A zap key on a live channel that has a list: zapped on the press and while held. */
export function zapKey(model: PlayerModel, event: InputEvent, arrows: boolean): ActionResult {
  if (!model.live || !model.canZap) return undefined;
  const step = zapStep(event.action, arrows);
  if (step === null) return undefined;
  if (event.phase !== 'up') model.zap(step, 'key');
  return true;
}

/**
 * CH± on a film with a list (US-70 AC1): the next film (CH+) or the previous one, on the press and
 * while held. Undefined for any other key, and with no list: the key is then any other key.
 */
export function filmKey(model: PlayerModel, event: InputEvent): ActionResult {
  const step = model.films === null ? null : zapStep(event.action, false);
  if (step === null) return undefined;
  if (event.phase === 'up') return true;
  return model.stepFilm(step) ? true : undefined;
}

export interface KeyHost {
  readonly model: PlayerModel;
  /** Moves the focus to the film's seek bar, once its controls show (05 §4.11.1); `keys`: to its keys (J7). */
  focusSeek(keys?: boolean): void;
  /**
   * Moves the focus to a live channel's bottom row, the track menus (05 §4.11.3, UX-9: Right
   * opens the info panel with its actions). Nothing when the row has nothing to offer.
   */
  focusActions(): void;
}

/** Stop, Play/Pause, Play, Pause, FF and RW: the same wherever the focus is (05 §6.2). */
function mediaKey(model: PlayerModel, event: InputEvent): ActionResult {
  const down = event.phase === 'down';
  const stopped = model.view.get().s === 'stopped';
  switch (event.action) {
    case 'stop':
      if (down) model.leave();
      return true;
    case 'playPause':
      if (stopped) return undefined;
      // Space on the laptop too (05 §6.1): consumed, so it never presses the focused button.
      if (down) model.togglePause();
      return true;
    case 'play':
      if (down) model.play();
      return true;
    case 'pause':
      if (down) model.pause();
      return true;
    case 'fastForward':
    case 'rewind':
      // ±30 s per press, held too; one seek 500 ms after the last (05 §6.2). Live: none.
      if (model.live) {
        if (down) model.show();
      } else if (event.phase !== 'up') {
        model.skip(event.action === 'fastForward' ? JUMP_SEC : -JUMP_SEC);
      }
      return true;
    default:
      return undefined;
  }
}

const isSideways = (action: InputEvent['action']): action is 'left' | 'right' =>
  action === 'left' || action === 'right';

/**
 * One key event in the player; `true` consumes it. Back never comes here: the screen's `onBack`
 * hides a film's controls, else the shell leaves (05 §5.2 rows 4–5).
 */
export function handleKey(host: KeyHost, event: InputEvent, place: KeyPlace): ActionResult {
  const { model } = host;
  model.input();
  const media = mediaKey(model, event);
  if (media !== undefined) return media;
  // CH± wherever the focus is; Up/Down only on the picture: in the controls they move the focus.
  const zap = zapKey(model, event, place === 'picture');
  if (zap !== undefined) return zap;
  const film = filmKey(model, event);
  if (film !== undefined) {
    // The controls show with the film stepped to, the focus on the seek bar (05 §4.11.8); at the
    // list's end nothing moves.
    if (place === 'picture' && model.controls.get()) host.focusSeek();
    return film;
  }
  const { action, phase } = event;
  const down = phase === 'down';
  switch (place) {
    case 'control':
      // Arrows move between the controls and OK presses the focused one (the engine's default).
      model.show();
      return undefined;
    case 'seek':
      if (isSideways(action)) {
        model.seekKey(action === 'right' ? 1 : -1, event);
        return true;
      }
      if (action === 'ok') {
        if (down) model.press();
        return true;
      }
      model.show();
      return undefined;
    case 'picture':
      if (model.live && action === 'left') {
        // Last channel (US-22; 05 §4.11.3 UX-9): the banner names it, the controls stay as they are.
        if (down && !model.zapBack('key')) model.show();
        return true;
      }
      if (model.live && action === 'right') {
        if (down) {
          model.show();
          host.focusActions();
        }
        return true;
      }
      if (!model.live && isSideways(action)) {
        // −10 / +10 s at once, the controls shown with the focus on the seek bar (05 §4.11.1).
        if (down) host.focusSeek();
        model.seekKey(action === 'right' ? 1 : -1, event);
        return true;
      }
      if (down) {
        // OK plays or pauses (or turns the sound on; on live, opens the channel list); any other
        // key only shows the controls (PRD §5.7). A film's controls take the focus, on the seek bar.
        if (action === 'ok') model.press();
        else model.show();
        // Down goes to the keys at once (J7): the first one is what comes next, or Audio.
        if (!model.live) host.focusSeek(model.uiMode !== 'touch' && action === 'down');
      }
      // The picture keeps every key: nothing behind it moves.
      return true;
  }
}
