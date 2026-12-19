// About's licence list (US-54, SET-05): tools/licences.ts writes it at build time as
// `assets/licences.json`, next to the build's other assets, so it loads from `/r/<buildId>/assets/`
// as they do (06 §3.4: immutable, gzip): the app's own file on its own origin, no new host. The
// dev server has none, and About says it couldn't read the list there.

/** `LICENCES_FILE` of tools/licences.ts, under Vite's `base`. */
const FILE = 'assets/licences.json';

/** The list's body, parsed as JSON; rejects when it doesn't load. Settings checks the fields. */
export async function fetchLicences(): Promise<unknown> {
  const response = await fetch(`${import.meta.env.BASE_URL}${FILE}`);
  if (!response.ok) throw new Error(`licences.json: HTTP ${String(response.status)}`);
  return (await response.json()) as unknown;
}
