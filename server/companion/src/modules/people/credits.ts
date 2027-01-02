// What is read of the film database's answers about people (UI-23; ADR-0024 §9.2), by its public
// documentation: who plays in a film or in a series, and what somebody played in. Pure. Whatever isn't
// as the documentation says is left out, and an answer that is something else altogether is undefined.
import type { SmartKind } from '@salon/core/domain';

/** Twenty people a title: what a row shows. */
export const MOST_PEOPLE = 20;
/** Longer than any name; a role may list a dozen. */
const MOST_LETTERS = 200;
/** News and Talk, in the list of a series' genres: nobody looks for an actor there. */
const NO_ROLE_GENRES: readonly unknown[] = [10763, 10767];

/** Somebody in a title, by the film database's number. */
export interface Player {
  readonly number: number;
  readonly name: string;
  /** Undefined: it doesn't say. */
  readonly role?: string;
  /** Where their photo is on its image server. Undefined: none. */
  readonly photo?: string;
}

/** Where somebody's photo is, as in `Player`. */
export interface Face {
  readonly photo?: string;
}

export interface Somebody extends Face {
  readonly name: string;
  /** The film database's numbers of all that they play in. */
  readonly titles: Readonly<Record<SmartKind, ReadonlySet<number>>>;
}

/** A part of an answer: any field may be missing, or be something else. */
type Entry = Readonly<Record<string, unknown>>;
const entryOf = (value: unknown): Entry => Object(value) as Entry;
const entriesOf = (value: unknown): readonly Entry[] =>
  Array.isArray(value) ? value.map(entryOf) : [];

/** The only form that a photo's address is asked in: a name of letters and digits, and nothing else. */
const photoOf = (value: unknown): Face =>
  typeof value === 'string' && /^\/[A-Za-z0-9]{1,64}\.jpg$/.test(value) ? { photo: value } : {};

const shortText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MOST_LETTERS).trim() : '';

/** In a series, the role of the most episodes. */
function roleOf(entry: Entry): string {
  let most = -1;
  let role = shortText(entry.character);
  for (const { episode_count, character } of entriesOf(entry.roles)) {
    const episodes = typeof episode_count === 'number' ? episode_count : 0;
    const its = shortText(character);
    if (its === '' || episodes <= most) continue;
    most = episodes;
    role = its;
  }
  return role;
}

/**
 * Of `/movie/{id}/credits`, `/tv/{id}/aggregate_credits` or `/tv/{id}/credits`. In the order of the
 * credits, each person once, without those whom the film database marks as adult.
 */
export function playersOf(answer: unknown): readonly Player[] | undefined {
  const { cast } = entryOf(answer);
  if (!Array.isArray(cast)) return undefined;
  const placeOf = ({ order }: Entry): number => (typeof order === 'number' ? order : Infinity);
  // Those without a place, if there are any, stay behind the others as they came.
  const inOrder = entriesOf(cast).toSorted((a, b) => Math.sign(placeOf(a) - placeOf(b)) || 0);
  const players = new Map<number, Player>();
  for (const entry of inOrder) {
    if (players.size === MOST_PEOPLE) break;
    const number = numberIn(entry);
    const name = shortText(entry.name);
    if (number === undefined || name === '' || entry.adult === true || players.has(number))
      continue;
    const role = roleOf(entry);
    players.set(number, {
      ...{ number, name, ...photoOf(entry.profile_path) },
      ...(role === '' ? {} : { role }),
    });
  }
  return [...players.values()];
}

/** As a number of four bytes, which an index and a person's ID have room for. */
const numberIn = ({ id }: Entry): number | undefined =>
  typeof id === 'number' && Number.isInteger(id) && id > 0 && id < 2 ** 32 ? id : undefined;

/**
 * Of `/person/{id}` with `combined_credits`. null: marked as adult, so nobody here. Not their talk shows
 * and the news, where they are a guest.
 */
export function somebodyOf(answer: unknown): Somebody | null | undefined {
  const person = entryOf(answer);
  const name = shortText(person.name);
  const { cast } = entryOf(person.combined_credits);
  if (name === '' || !Array.isArray(cast)) return undefined;
  if (person.adult === true) return null;
  const titles = { movie: new Set<number>(), series: new Set<number>() };
  for (const entry of entriesOf(cast)) {
    const number = numberIn(entry);
    if (number === undefined) continue;
    if (entry.media_type === 'movie') titles.movie.add(number);
    const genres: readonly unknown[] = Array.isArray(entry.genre_ids) ? entry.genre_ids : [];
    const isGuest = genres.some((genre) => NO_ROLE_GENRES.includes(genre));
    if (entry.media_type === 'tv' && !isGuest) titles.series.add(number);
  }
  return { name, ...photoOf(person.profile_path), titles };
}

/** Of `/person/{id}` alone. null: marked as adult, so nobody here. */
export function faceOf(answer: unknown): Face | null | undefined {
  const person = entryOf(answer);
  if (shortText(person.name) === '') return undefined;
  return person.adult === true ? null : photoOf(person.profile_path);
}
