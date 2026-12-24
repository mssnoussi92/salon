// Smart paste's reader in the login form and on the phone's sending screen (US-03, US-05b;
// CHORE-SIZE-17), framework-free. What reads a pasted login (core/sources/xtream/paste.ts, 3 KB) is
// a lazy chunk of the root's: a screen asks for it as it opens and shows without waiting for it.
// - Once it is there, a text is read at once, in the event that brought it.
// - A text that comes before it waits for it, in memory only. One at a time: a later text takes its
//   place, and `drop` forgets it. A field typed in meanwhile keeps what was typed.
// - A chunk that didn't load is asked for again by the next text (or the screen's Try again).
import type { LoginField, LoginFields, PasteReader } from './fields.ts';

/** What a screen says of a text whose reader isn't there (paste-box.tsx's `PasteWaitNote`). */
export type PasteWait =
  /** It waits for the reader. `again`: since Try again, whose button stays. */
  | { readonly s: 'reading'; readonly again: boolean }
  /** The reader didn't load: Try again. */
  | { readonly s: 'unread' };

interface Outcome {
  /**
   * Read: the fields it holds, or null when nothing was recognised. `late`: it waited, so the person
   * may have gone on; without the fields typed in since, none may be left.
   */
  readonly read: (found: Partial<LoginFields> | null, late: boolean) => void;
  /** The reader didn't load. */
  readonly unread: () => void;
}

export interface PasteReading {
  /** Reads `text`, now or as soon as the reader is there; false when it waits. */
  read(text: string, outcome: Outcome): boolean;
  /** Forgets the text that waits, if there is one. */
  drop(): void;
}

interface Held extends Outcome {
  readonly text: string;
  /** The form as the text came. */
  readonly before: LoginFields;
}

/** `fields`: the form's three fields now. */
export function createPasteReading(
  load: () => Promise<PasteReader>,
  fields: () => LoginFields,
): PasteReading {
  let reader: PasteReader | null = null;
  let held: Held | null = null;
  let asking = false;

  function readHeld(loaded: PasteReader, { text, before, read }: Held): void {
    const found = loaded(text);
    const now = fields();
    const rest: { -readonly [K in LoginField]?: string } = { ...found };
    for (const field of ['server', 'username', 'password'] as const) {
      if (now[field] !== before[field]) delete rest[field];
    }
    read(found === null ? null : rest, true);
  }

  function ask(): void {
    if (asking) return;
    asking = true;
    const settled = (loaded: PasteReader | null): void => {
      reader = loaded;
      asking = false;
      const waited = held;
      held = null;
      if (waited === null) return;
      if (loaded === null) waited.unread();
      else readHeld(loaded, waited);
    };
    void load().then(settled, () => settled(null));
  }

  ask();
  return {
    read(text, outcome) {
      if (reader !== null) {
        outcome.read(reader(text), false);
        return true;
      }
      held = { ...outcome, text, before: fields() };
      ask();
      return false;
    },
    drop() {
      held = null;
    },
  };
}
