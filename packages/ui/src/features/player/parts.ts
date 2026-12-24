// The player's parts that come beside its screen, each in a chunk of its own (CHORE-SIZE-18): the
// channel list, which only live TV has. A type only: the route's load (./index.ts) asks for what
// the item needs with the screen's chunk, and the screen waits for both, so OK on a channel's
// picture opens the list as it always did. A film never loads it.

/** The parts that are there, kept from one opening of the player to the next. */
export interface PlayerParts {
  /** The channel list and the categories over a channel (US-21): its model and its view. */
  guide?: typeof import('./guide-part.ts');
}
