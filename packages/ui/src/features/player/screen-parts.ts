// The parts of the player's screen: the model's (./parts.ts), and the live table (UI-18), which reads
// the model and so stands apart from what the model knows of.
import type { PlayerParts } from './parts.ts';

export interface ScreenParts extends PlayerParts {
  /** The live table of the phone, the Fold and the laptop; it comes with the channel list. */
  table?: typeof import('./live-table.tsx').LiveTable;
}
