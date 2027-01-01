// The stand-in for TMDB that the benchmark of a pass asks (CMP-06; film-pass.ts), in a process of its
// own so that its memory isn't the companion's. It holds no film: whatever is searched for, there is
// one of these words and that year. An answer is as large as docs/briefs/CMP-06.md §8 supposes for a
// film with its translations, 60 KB of text (UNVERIFIED), of invented words.
import { gzipSync } from 'node:zlib';
import { certificateFor, startPanel } from '../src/modules/search-index/outbound.test-support.ts';

const TEXT = Array.from({ length: 9_000 }, (_, at) => (at * 7_919).toString(36)).join(' ');
const facts = {
  ...{ genres: [], genre_ids: [35], vote_average: 7.2, vote_count: 300 },
  ...{ original_language: 'en', origin_country: ['US'], production_countries: [], imdb_id: null },
};

const tls = certificateFor('api.themoviedb.org');
const { port } = await startPanel(
  (req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? '', 'https://tmdb.example');
    const title = searchParams.get('query') ?? '-';
    const year =
      searchParams.get('primary_release_year') ?? searchParams.get('first_air_date_year');
    const date = `${year ?? '2020'}-01-02`;
    const film = {
      ...{ ...facts, title, original_title: title, release_date: date },
      ...{ name: title, original_name: title, first_air_date: date, overview: TEXT },
    };
    const id = Number(/\/(\d+)$/.exec(pathname)?.[1] ?? 1);
    const isSearch = pathname.includes('/search/');
    const answer = isSearch ? { results: [{ ...film, id }], total_pages: 1 } : { ...film, id };
    res.setHeader('Content-Encoding', 'gzip').end(gzipSync(JSON.stringify(answer)));
  },
  { tls },
);
process.stdout.write(`film server: ${String(port)} ${Buffer.from(tls.cert).toString('base64')};\n`);
