/** ⋯ More's side of its menu: the button follows it, and acts once it has gone. */
export interface MoreMenu {
  shown(open: boolean): void;
  /** An entry was chosen, after the menu closed: `act` opens its sheet. */
  chosen(act: () => void): void;
}
