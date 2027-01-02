// The stand-in for TMDB that the benchmark of a pass asks (CMP-06; film-pass.ts), in a process of its
// own so that its memory isn't the companion's. It holds no film: whatever is searched for, there is
// one of these words and that year. An answer is as large as docs/briefs/CMP-06.md §8 supposes for a
// film with its translations, 60 KB of text (UNVERIFIED), of invented words. Every film has twenty actors
// (UI-23), and each of them three hundred films and a photo of 10 KB (UNVERIFIED): it is the image server
// too.
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { certificateFor, startPanel } from '../src/modules/search-index/outbound.test-support.ts';

const TEXT = Array.from({ length: 9_000 }, (_, at) => (at * 7_919).toString(36)).join(' ');
const facts = {
  ...{ genres: [], genre_ids: [35], vote_average: 7.2, vote_count: 300 },
  ...{ original_language: 'en', origin_country: ['US'], production_countries: [], imdb_id: null },
};

/** Somebody with a name of two words, a role of two and a photo. */
const actorOf = (id: number) => ({
  ...{ id, name: `Actor Number${String(id)}`, adult: false },
  profile_path: `/${String(id).padStart(27, 'p')}.jpg`,
});
const castOf = (film: number) =>
  Array.from({ length: 20 }, (_, order) => ({
    ...{ ...actorOf(film * 20 + order), order, character: `Somebody Number${String(order)}` },
  }));
/** By the numbers that film-pass.ts gives its films, so that each account has some of them. */
const PLAYED_IN = Array.from({ length: 300 }, (_, at) => ({
  ...{ id: 1 + (((70_001 + at * 211) * 7_919) % 1_400_000), genre_ids: [18] },
  // As much text as a film has in a list, more or less (UNVERIFIED): 180 KB a person.
  overview: TEXT.slice(at, at + 500),
  media_type: at % 7 === 0 ? 'tv' : 'movie',
}));

/** It begins as a JPEG does, and shows nobody. */
const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(10_000)]);

const tls = certificateFor('api.themoviedb.org', 'image.tmdb.org');
const { port } = await startPanel(
  (req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? '', 'https://tmdb.example');
    if (pathname.startsWith('/t/p/')) return void res.end(PHOTO);
    const title = searchParams.get('query') ?? '-';
    const year = searchParams.get('primary_release_year') ?? searchParams.get('year');
    const date = `${year ?? '2020'}-01-02`;
    const film = {
      ...{ ...facts, title, original_title: title, release_date: date },
      ...{ name: title, original_name: title, first_air_date: date, overview: TEXT },
    };
    const id = Number(/\/(\d+)$/.exec(pathname)?.[1] ?? 1);
    const isSearch = pathname.includes('/search/');
    const [, whose] = /^\/3\/movie\/(\d+)\/credits$/.exec(pathname) ?? [];
    const answer = isSearch
      ? { results: [{ ...film, id }], total_pages: 1 }
      : whose !== undefined
        ? { cast: castOf(Number(whose)) }
        : pathname.startsWith('/3/person/')
          ? { ...actorOf(id), combined_credits: { cast: PLAYED_IN } }
          : { ...film, id };
    res.setHeader('Content-Encoding', 'gzip').end(gzipSync(JSON.stringify(answer)));
  },
  { tls },
);
process.stdout.write(`film server: ${String(port)} ${Buffer.from(tls.cert).toString('base64')};\n`);
