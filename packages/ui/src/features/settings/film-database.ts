// The film database's key on the home server (CMP-06), read from `GET /api/v1/health`'s body: About's
// notice (film-database-card.tsx) and Diagnostics' line follow it. Beside version.ts, which the same
// two chunks share.

/** In the words of `health`'s `tmdbKey`. */
export const FILM_DATABASE_KEYS = ['present', 'missing', 'refused'] as const;
export type FilmDatabaseKey = (typeof FILM_DATABASE_KEYS)[number];

/** Undefined: not set up, or no companion; a word this build doesn't know says nothing either. */
export function filmDatabaseOf(health: unknown): FilmDatabaseKey | undefined {
  if (typeof health !== 'object' || health === null) return undefined;
  const { tmdbKey } = health as { readonly tmdbKey?: unknown };
  return FILM_DATABASE_KEYS.find((known) => known === tmdbKey);
}

/**
 * Whether the home server has a key, which About's notice goes with (US-73 AC6). A refused key is
 * one: what came from the film database before stays in use for months.
 */
export function hasFilmDatabase(health: unknown): boolean {
  const key = filmDatabaseOf(health);
  return key === 'present' || key === 'refused';
}
