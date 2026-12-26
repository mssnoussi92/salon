// The line that explains a row (UI-19; 05 §4.12): under it on the phone and the Fold. On the TV and the
// laptop the wall says it for the row in hand, and the rows have a name and a value only.
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import styles from './settings.module.css';

/** The wall explains the row in hand. */
export const OnWall = createContext(false);

export function Hint({ text }: { readonly text: string }) {
  return useContext(OnWall) ? null : <p class={styles.hint}>{text}</p>;
}
