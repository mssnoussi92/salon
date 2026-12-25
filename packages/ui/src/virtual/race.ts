// A held key crosses a long list on the TV (US-14b; PRD US-14 AC2; 05 §5.3 rule 5; DESIGN.md §17).
// The rhythm is time's, not the remote's: remotes repeat 5 to 30 times a second, or not at all, and a
// slow TV gets their repeats late, in a heap. So a repeat moves nothing. It only says that the key is
// still down; the steps are the race's own, one a frame at most, and none is left to play when the
// key-up comes: the focus rests where it was last seen.
import type { Clock, InputEvent, Unsubscribe } from '@salon/core/ports';
import { holdStage, type ArrowAction } from '@salon/focus';

/** The rhythm, all of it: to tune it on a real TV, change it here (and 05 §5.3 rule 5's table). */
export const RACE = {
  /** A press this long is a hold; a shorter one is one step, as everywhere. */
  holdMs: 400,
  /** One step each: eight a second. The TV's rebuilt lists' own: `BRISK`. */
  stepMs: 125,
  /** From the press: a step is a line, then a screen (US-14 AC2: "after 2 s")… */
  screenAfterMs: 2_000,
  /** …then the share of the list that crosses the whole of it in `sweepMs`, a screen at least. */
  sweepAfterMs: 4_000,
  sweepMs: 7_000,
  /** The focus has rested this long: the pictures come, and the lines beyond the screen. */
  restMs: 100,
  /** A remote that repeats has been silent this long: its key-up was lost. */
  silenceMs: 1_000,
} as const;

/** How often a race steps: `RACE.stepMs` for its first `easeMs`, then every `stepMs` until it ends. */
export interface Rhythm {
  readonly easeMs: number;
  readonly stepMs: number;
  /** A remote that repeats, silent for so long: its key-up was lost. Ten steps at the most. */
  readonly silenceMs: number;
}

/** Eight steps a second, from the first to the last. */
const EVEN: Rhythm = { easeMs: 0, stepMs: RACE.stepMs, silenceMs: RACE.silenceMs };

/**
 * The TV's rebuilt lists' (`VirtualProps.brisk`), tried from 2026-12-25; the owner judges. They can draw
 * 20 steps a second, which the eye takes for a movement; the first half second stays slow enough to stop
 * on a line.
 */
export const BRISK: Rhythm = { easeMs: 500, stepMs: 50, silenceMs: 500 };

/**
 * How many lines a step takes, `heldMs` after the press, in a list of `lines` lines. `sinceMs` after the
 * step before: a sooner one takes its share only, so the list goes by as fast however often it is drawn.
 */
export function raceLines(
  heldMs: number,
  lines: number,
  screen: number,
  sinceMs: number = RACE.stepMs,
): number {
  const stage = holdStage(heldMs, [RACE.screenAfterMs, RACE.sweepAfterMs]);
  if (stage === 0) return 1;
  const share = Math.round((screen * sinceMs) / RACE.stepMs);
  return Math.max(1, share, stage === 1 ? 0 : Math.ceil((lines * sinceMs) / RACE.sweepMs));
}

/** What the race moves: the list. */
export interface RaceTrack {
  readonly clock: Pick<Clock, 'monotonic' | 'after'>;
  /**
   * One step, `sinceMs` after the one before (`raceLines`); false when there is none to take: the last
   * line, or a list that is short now.
   */
  step(action: ArrowAction, heldMs: number, sinceMs: number): boolean;
  /** The race is over, after at least one step. */
  rest(): void;
}

/** What the remote has shown so far, on any list: how to tell that its key is still held. */
export interface Remote {
  /** It repeats a held key. */
  repeats: boolean;
  /** It says when a key is let go. */
  ups: boolean;
}

/** The arrow held now, along the list; for as long as the focus is in it (`Race.forget`). */
interface Press {
  readonly action: ArrowAction;
  readonly at: number;
  /** Its last sign of life: its `down` or its last repeat. */
  seen: number;
  /** Nothing moves until the next press: another key, the last line, a dialog. */
  over: boolean;
  /** It has taken a step. */
  ran: boolean;
}

export class Race {
  private readonly track: RaceTrack;
  private readonly remote: Remote;
  private readonly rhythm: Rhythm;
  private press: Press | null = null;
  private due = 0;
  /** The last step. */
  private last = 0;
  private timer: Unsubscribe | undefined;
  private frame = 0;

  constructor(track: RaceTrack, remote: Remote, rhythm: Rhythm = EVEN) {
    this.track = track;
    this.remote = remote;
    this.rhythm = rhythm;
  }

  /**
   * Each key the list sees; `along`: an arrow along it, and it is a list to race through. True: the race
   * has the key, which moves nothing itself.
   */
  see(event: InputEvent, along: boolean): boolean {
    const now = this.track.clock.monotonic();
    const { action, phase } = event;
    const { press, remote } = this;
    if (phase === 'up') {
      remote.ups = true;
      if (press?.action === action) {
        this.stop();
        this.press = null;
      }
      return false;
    }
    if (press !== null && press.action === action) {
      // Some remotes don't flag their repeats: a second `down` with no `up` before it is one.
      const again = remote.ups && !press.over && now - press.seen <= RACE.silenceMs;
      if (phase === 'repeat' || again) {
        remote.repeats = true;
        press.seen = now;
        if (!press.over && this.timer === undefined && this.frame === 0) {
          this.due = Math.max(this.due, now);
          this.plan(now);
        }
        return true;
      }
    }
    if (phase === 'repeat') remote.repeats = true;
    else this.stop();
    if (!along) return false;
    if (phase === 'repeat' && press !== null) return true;
    // A repeat whose press came before the focus was in the list: the hold starts here.
    const held = phase === 'repeat';
    this.press = { action: action as ArrowAction, at: now, seen: now, over: false, ran: false };
    this.due = now + (held ? RACE.stepMs : RACE.holdMs);
    this.plan(now);
    return held;
  }

  /** The race ends here; what is left of the hold moves nothing. */
  stop(): void {
    this.timer?.();
    this.timer = undefined;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { press } = this;
    if (press === null || press.over) return;
    press.over = true;
    if (press.ran) this.track.rest();
  }

  /**
   * The focus has left the list, and the key-up goes to whatever has it now. So the press is over for
   * good: a key held when the focus comes back starts a hold of its own.
   */
  forget(): void {
    this.stop();
    this.press = null;
  }

  /** The next step, in the frame after it is due. */
  private plan(now: number): void {
    this.timer = this.track.clock.after(Math.max(0, this.due - now), () => {
      this.timer = undefined;
      this.frame = requestAnimationFrame(this.run);
    });
  }

  private readonly run = (): void => {
    this.frame = 0;
    const { press, remote, track } = this;
    if (press === null) return;
    const now = track.clock.monotonic();
    // Still held? A remote that repeats says so; one that doesn't is believed once it has said when a
    // key is let go. Otherwise the race waits for a repeat: a remote that never says it can't run the
    // list away.
    if (remote.repeats ? now - press.seen > this.rhythm.silenceMs : !remote.ups) {
      if (press.ran) track.rest();
      press.ran = false;
      return;
    }
    press.ran = true;
    // Never more at once than a step of `RACE`, however late the frame.
    const since = Math.min(RACE.stepMs, Math.max(this.rhythm.stepMs, now - this.last));
    this.last = now;
    if (!track.step(press.action, now - press.at, since)) return this.stop();
    const eased = this.due - press.at < RACE.holdMs + this.rhythm.easeMs;
    // Late frames owe nothing: never two steps between two pictures.
    this.due = Math.max(this.due + (eased ? RACE.stepMs : this.rhythm.stepMs), now);
    this.plan(now);
  };
}
