// The worker of a stretch (CMP-06; docs/briefs/CMP-06.md §5): dist/companion/tmdb-worker.mjs, a bundle
// of its own, started by run-stretch.ts. What it does is in work-stretch.ts.
import { workStretch } from './work-stretch.ts';

await workStretch();
