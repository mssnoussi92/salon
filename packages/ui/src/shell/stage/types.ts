// The stage's public types (UI-13b's design pull request; docs/briefs/UI-13b.md §3; 05 §2.12 to
// §2.16, §3.2, §3.6): what a screen says to the frame around it. A screen fills the wall, the table's
// edge, the accounts' sheet and, on touch, the title's line and the slot; the shell draws them. FE-1's
// own, not a CORE-01 contract. This file imports no shell type, so RouteDef can name StageSpec without
// a cycle. Why each type is as it is, and what differs from the brief's first text: DESIGN.md beside
// this file.
//
// WHAT IS FROZEN (the TL's decision, 2026-12-24, at the merge of #84; OD-28).
// - Frozen: every type and store here for the LAPTOP and for touch, and the logic that draws nothing:
//   the stores, the window's model, Back in a section, the held OK.
// - PROVISIONAL, the TV's side, until UI-21 is measured on the household's TV: the values of `TableTop`,
//   `useWall` on the TV (`WallSays` as the TV reads it), and the rhythm of the window there (300 ms,
//   1 s, 150 ms). If UI-21 changes one of them, a pull request changes the type here, and the laptop
//   follows. So nothing is built on them for the TV yet.
//
// WHOSE DIRECTION A LINE HAS (US-61 AC4; 05 §7.6, §7.8; DESIGN.md §7). Every string here is a line of
// the interface and is drawn in the interface's direction, the plot excepted. So a screen passes each
// part that comes from the provider or the user (a title, a genre, a category, a nickname) through
// `isolate()` (i18n/bidi.ts), also when that part is the whole string. The shell never puts
// `dir="auto"` on such a line: it looks inside an isolate, and "‹an Arabic name› ne répond pas" would
// run from the right. A line that is one isolated name and nothing else is that name: the shell gives
// it the name's own direction (`lineDir`), so that it wraps, and is cut, at its own end. The plot is
// the provider's text from end to end: it comes as it is, and has `dir="auto"`. What isn't drawn as a
// line comes as it is too: a picture's `url`, `seed` and `name`.
import type { ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import type { IconName } from '../../icons/index.ts';

/**
 * Where the table's top edge stands, in TV px (05 §3.2): 134 the plain stage, 270 a poster grid, 376
 * lists, the evening grid and Settings, 658 a failure, 660 a series, 678 Home's first row, 716 and
 * 744 the player's controls over live and film, 768 a film, Welcome and Receive. A closed list: the
 * stylesheet holds the window's place, the lamp's and the words' width for each. For the laptop the
 * number is the name of the kind of screen: its own stylesheet says where the edge stands there (168 px
 * for 270, 05 §4.7). PROVISIONAL (above).
 */
type TableTop = 134 | 270 | 376 | 658 | 660 | 678 | 716 | 744 | 768;

/** The lamp's colours, one set per section (05 §2.2 `data-light`); `off` on the player's screen. */
export type StageLight = 'home' | 'live' | 'films' | 'series' | 'off';

/** How strongly the lamp burns (05 §2.2 `data-lamp`): 1, two thirds, a third. */
export type StageLamp = 'full' | 'low' | 'faint';

/** What a route, or a screen while it is open, asks of the stage. */
export interface StageSpec {
  readonly tableTop: TableTop;
  /**
   * Default: the route's own, else what its `touchLight` names, else its section's; without a
   * section, Home's (05 §2.12). A page one level down (a film, a series, the player) has no section in
   * the shell: its route names its light once, in `touchLight`, for every device.
   */
  readonly light?: StageLight;
  /** Default: `full`. Never inherited: a screen that lowers it says so each time (05 §4.14). */
  readonly lamp?: StageLamp;
}

/** What stands now, every default filled in. */
export type Stage = Required<StageSpec>;

/**
 * What the arch window shows (05 §2.14). `veiled`: a failure's (05 §4.14); the veil lies over whatever
 * stands there now, so it is there at once, before the picture is.
 */
export type WindowPicture = { readonly veiled?: boolean } & (
  | {
      readonly kind: 'backdrop' | 'poster';
      /**
       * The provider's URL as it is: the image queue asks for the window's size (05 §3.4). An empty
       * one is no picture: the ornament.
       */
      readonly url: string;
      /** The clean title: the ornament that stands in when the picture doesn't come (05 §2.11). */
      readonly seed: string;
    }
  /** A channel: its logo on its plate; no `url`, an empty one, or one that fails: its initials. */
  | { readonly kind: 'plate'; readonly name: string; readonly url?: string }
  | { readonly kind: 'ornament'; readonly seed: string }
  /** The mark, on Welcome; `lit: false` when the home server doesn't answer (05 §4.1). */
  | { readonly kind: 'mark'; readonly lit: boolean }
  | { readonly kind: 'icon'; readonly icon: IconName }
  /** S04: the screen draws the code, the shell its frame; `label` is its accessible name. */
  | { readonly kind: 'qr'; readonly code: ComponentChildren; readonly label: string }
);

interface WallProgress {
  /** From 0 to 1. */
  readonly at: number;
  /**
   * The line beside the thread, which is only drawn and says nothing to a screen reader: "52 min left,
   * ends at 22:06" on a film's page (05 §4.8). Left out on Home, whose facts say when it ends.
   * "Resume from 42:10" goes in neither: it is the accessible name of the screen's own Resume key.
   */
  readonly words?: string;
}

/**
 * A single line whose middle gives way: the parts of `gives` go whole, the last one first; the first one
 * shortens with an ellipsis, and goes too when only a letter or two would be left. What stands around them
 * stays: an episode's hour, an account's name. All make the line as they are; each has its own comma, at
 * its start.
 */
export interface YieldingLine {
  readonly before: string;
  readonly gives: readonly string[];
  readonly after: string;
}

type FactLine = string | YieldingLine;

interface WallWords {
  /** The one title of the screen: `isolate(name)`, or a sentence of ours with the name isolated in it. */
  readonly title: string;
  /**
   * What happened, or what to do: a sentence, which wraps, three lines at most, and is never cut. A
   * failure's words (05 §4.14) and Welcome's first line (05 §4.1). It stands right under the title.
   */
  readonly sentence?: string;
  /**
   * Single lines, each cut at the window with an ellipsis: one everywhere, two on a series' page
   * (its line, then the episode's). Under a `sentence` they are its small print, which wraps (Welcome).
   */
  readonly facts?: FactLine | readonly FactLine[];
  /**
   * The language chips, then the badge (05 §4.18). The shell places them: on the title's line over a
   * poster grid (270), else on a line of their own, over a series' two lines of facts, under one.
   */
  readonly chips?: ComponentChildren;
  /**
   * The plot: one stop for the remote, which opens About (05 §4.8). Not isolated: `dir="auto"`.
   * `waiting`: its lines' skeleton, no stop, while the details load, so that nothing moves when they come.
   */
  readonly plot?: {
    readonly text: string;
    readonly lines: 2 | 3;
    readonly onOpen: () => void;
    readonly waiting?: boolean;
  };
  /**
   * How far what the wall names has been watched: the thread over the wall's keys, on the laptop's
   * Home and on its film page (05 §4.5, §4.8). Not said on the TV, whose table has it.
   */
  readonly progress?: WallProgress;
  /**
   * The wall's own keys, kit controls with a local `id`: a series' Favourite and More; on the laptop
   * Resume and ⋯ on Home, a film's keys, and From, Sort and ⋯ at the end of the title's line over a
   * poster grid (05 §4.5, §4.7, §4.8). On TV Home, a film and a poster grid have none (J3).
   */
  readonly keys?: ComponentChildren;
  readonly window?: WindowPicture;
}

/** What the wall says now, on TV and desktop (05 §3.6). As the TV reads it: PROVISIONAL (above). */
export type WallSays = WallWords &
  (
    | {
        /** `type-wall-1` (two lines at most) or `type-wall-2` (one line), 05 §2.4. The shell makes a title that doesn't fit smaller. */
        readonly size: 1 | 2;
        readonly code?: never;
      }
    /** S04: the title small, wrapping on two lines, over the code, large, in two groups of three. */
    | { readonly size: 'code'; readonly code: string }
  );

/**
 * One choice of the open category: a value with its options (From, Sort), or a plain act (Hide).
 * @public UI-15 and UI-17 build them in their models.
 */
export interface ChoiceRow {
  readonly id: string;
  readonly label: string;
  /** The value in use, at the row's end. */
  readonly value?: string;
  /** Given: OK opens them, `chosen` has the tick. Absent: OK does the row. */
  readonly options?: readonly ChoiceOption[];
  /** With the option's `id` when the row has options. */
  readonly onChoose: (id?: string) => void;
}

interface ChoiceOption {
  readonly id: string;
  readonly label: string;
  readonly chosen: boolean;
}

/** The accounts' sheet, second group (J3); on touch, the rows of the title line's ⋯. */
export interface CategoryChoices {
  /** The open category's name. */
  readonly heading: string;
  /** "1,240 films", at the head of the ⋯ sheet on touch; the TV's sheet doesn't draw it (05 §4.7). */
  readonly note?: string;
  readonly rows: readonly ChoiceRow[];
}

/** One line under the top line (y 128; on touch, under the title): an account that ends (05 §4.5 item 4). */
export interface NoticeLine {
  readonly icon: IconName;
  readonly text: string;
  readonly onOpen: () => void;
}

/** Touch: a key of the page's own on the title's line, which opens a sheet. */
export interface TitleKey {
  /** What a reader hears: "Arabic · Languages". */
  readonly name: string;
  /** Its sheet is open. */
  readonly isOpen: boolean;
  readonly onPress: () => void;
}

/** Touch: the line at the top (05 §3.6). The shell adds ‹ Back one level down, else the accounts button. */
export interface TitleLine {
  readonly title: string;
  /** ‹ Back's step inside the page: the check card's to its form (05 §4.2). Without it, the page before;
   * null: no ‹ Back, for the first page (Welcome). */
  readonly onBack?: (() => void) | null;
  /** The page's own ⋯. Without it, ⋯ opens the category's choices when the screen gives some. */
  readonly onMore?: () => void;
  /** The title is a key too, with a chevron after it: where one can go from here (05 §4.7.1). */
  readonly opens?: TitleKey;
  /** A key with its word, before the accounts: the filters, where the screen is wide (05 §4.7.1). */
  readonly beside?: TitleKey & {
    readonly icon: IconName;
    readonly text: string;
    /** Something is on: the icon is lit. */
    readonly isOn: boolean;
  };
  /**
   * The page's window rises under the line, on a phone (05 §4.8, §4.9): only its round keys stand over it.
   * The page takes it away once its own title has gone up under the line.
   */
  readonly over?: boolean;
}

/**
 * Touch: the one main key of the slot (05 §2.13, §2.16).
 * @public UI-14 to UI-18 build it in their models.
 */
export interface SlotKey {
  readonly id: string;
  readonly label: string;
  /** What a reader hears where it says more than the label: "Resume from 42:10" (05 §4.8). */
  readonly name?: string;
  /** At the key's end: "ends at 22:06". */
  readonly note?: string;
  /** 0 to 1: the thread along the key's foot. */
  readonly progress?: number;
  readonly icon?: IconName;
  /** Not now: a form with an empty field, a check that runs. The page says why; a press does nothing. */
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

/** Touch: what lies on the table beside the tabs. */
export interface TableSlot {
  readonly main?: SlotKey;
  /** The rest: chips, the last channel's plate, icons over their words. */
  readonly others?: ComponentChildren;
  /** On a line under the main key, a phone held upright only: icons over their words (05 §4.8). */
  readonly under?: ComponentChildren;
  /** A form's key: the table stands on the on-screen keyboard (05 §4.2). Else the keyboard covers it. */
  readonly overKeyboard?: true;
}

/** One mounted `use…` call's place among the calls of its kind. */
interface Claim<T> {
  /** What it says from now on; null: nothing, and the call around it is heard again. */
  say(value: T | null): void;
  /** Its component is gone. */
  leave(): void;
}

/**
 * What is said now for one part of the stage: the innermost call that says something is heard, the
 * one around it again when it stops (claims.ts).
 */
export interface Claims<T> extends ReadableStore<T | null> {
  /** Takes the next place, saying nothing yet: during the first render, so a parent's comes first. */
  claim(): Claim<T>;
}

/** The parts a screen fills, by the name of their `use…` hook's store. */
export interface StageParts {
  readonly stage: StageSpec;
  readonly wall: WallSays;
  readonly choices: CategoryChoices;
  readonly notice: NoticeLine;
  readonly titleLine: TitleLine;
  readonly slot: TableSlot;
}

/** The stage's stores (`AppContext.stage`): the hooks write them, the shell's view draws them. */
export interface StageControl {
  /** What stands now: the screen's `useStage`, else the route's, else the plain stage. */
  readonly now: ReadableStore<Stage>;
  readonly parts: { readonly [K in keyof StageParts]: Claims<StageParts[K]> };
}
