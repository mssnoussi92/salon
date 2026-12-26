import type { FileRows } from '../tracks/track-menu.tsx';

/** ⋯ More's side of its menu: the button follows it, and acts once it has gone. */
export interface MoreMenu {
  shown(open: boolean): void;
  /** An entry was chosen, after the menu closed: `act` opens its sheet. */
  chosen(act: () => void): void;
}

/** The options sheet (J6; UI-18) in the menu's place, on touch and the laptop. */
export interface MoreOptions {
  /** A failure's technical line (05 §4.14.1 Details); null while something plays. */
  readonly details: string | null;
  readonly files: FileRows | undefined;
}
