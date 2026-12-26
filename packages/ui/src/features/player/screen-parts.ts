// The parts of the player's screen: the model's (./parts.ts), and the controls on their table (UI-18), which
// read the model and so stand apart from what the model knows of.
import type { PlayerParts } from './parts.ts';

export interface ScreenParts extends PlayerParts {
  /** The controls on their table: a channel's everywhere, a film's but on the TV. */
  table?: typeof import('./table-part.ts');
  /** The TV's channel list paints its rows. */
  rows?: typeof import('../live/tv-rows.tsx');
}
