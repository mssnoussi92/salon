// A film's page (03 §3.6: `#/movie/:id`): its path, for the grid, the player and Home.

/** What every film page's path starts with. */
export const MOVIE_PATH = '/movie/';

export const moviePath = (id: string): string => `${MOVIE_PATH}${encodeURIComponent(id)}`;
