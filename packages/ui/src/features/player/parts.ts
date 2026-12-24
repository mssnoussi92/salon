// The player's parts that come beside its screen, each in a chunk of its own (CHORE-SIZE-18): the
// channel list, which only live TV has, and the finger's gestures, which only a touch device has. A
// type only: the route's load (./index.ts) asks for what the item and the device need with the
// screen's chunk, and the screen waits for all of it, so OK on a channel's picture opens the list as
// it always did, and the first touch is a gesture. A film never loads the list, a TV no gesture.

/** The parts that are there, kept from one opening of the player to the next. */
export interface PlayerParts {
  /** The channel list and the categories over a channel (US-21): its model and its view. */
  guide?: typeof import('./guide-part.ts');
  /** The gestures on the picture (US-42c), on touch. */
  touch?: typeof import('./touch.ts');
}
