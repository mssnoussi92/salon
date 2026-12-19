// The build's licence list as About → Open-source licences reads it (US-54, SET-05): the file
// tools/licences.ts writes at build time, `{ packages: [{ name, version, license, copyright }] }`.
// It is the app's own, on its own origin, but it is checked field by field all the same: one entry
// that is missing a field makes the whole answer unusable, so the page says it couldn't read the
// list rather than leave a package out or show "undefined".
import type { LicenceEntry } from './types.ts';

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

function entryOf(value: unknown): LicenceEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const name = text(record['name']);
  const version = text(record['version']);
  const license = text(record['license']);
  const copyright = record['copyright'];
  if (name === undefined || version === undefined || license === undefined) return null;
  if (!Array.isArray(copyright) || !copyright.every((line) => typeof line === 'string')) {
    return null;
  }
  return { name, version, license, copyright: copyright.filter((line) => line.trim() !== '') };
}

/** The packages, in the file's order, or null when the body isn't a list this build can read. */
export function parseLicenceList(body: unknown): readonly LicenceEntry[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const packages = (body as Record<string, unknown>)['packages'];
  if (!Array.isArray(packages)) return null;
  const entries: LicenceEntry[] = [];
  for (const value of packages) {
    const entry = entryOf(value);
    if (entry === null) return null;
    entries.push(entry);
  }
  return entries;
}
