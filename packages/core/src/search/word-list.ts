// The distinct words of a catalogue, as one list of their letters (CMP-08). Tens of thousands of strings
// for each account are objects that the engine's collector walks each time it runs: with about twenty
// accounts that was most of the time of a search. And a string takes twice the room of its letters.

export interface WordList {
  /** The letters of all the words, one word after another, as `charCodeAt` gives them. */
  readonly letters: Uint16Array;
  /** Where each word ends; it starts where the one before ends. */
  readonly ends: Uint32Array;
}

export function wordListOf(words: readonly string[]): WordList {
  const ends = new Uint32Array(words.length);
  let end = 0;
  for (let at = 0; at < words.length; at += 1) ends[at] = end += (words[at] as string).length;
  const letters = new Uint16Array(end);
  let next = 0;
  for (const word of words) {
    for (let i = 0; i < word.length; i += 1) letters[next++] = word.charCodeAt(i);
  }
  return { letters, ends };
}
