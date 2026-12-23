// The pictures of a record that goes into an export file, or comes out of one (US-41; US-08 AC5).
// A provider may serve its posters from an address with the user name and the password in it. The
// source drops those already (03 §3.4.2); a file leaves the house, so its pictures are checked once
// more, with the logger's own redactor: it knows a credential in any case and any encoding.
import type { ItemSnapshot, SourceSecrets } from '../../domain/index.ts';
import { createRedactor } from '../diagnostics/redactor.ts';

const PICTURES = ['image', 'backdrop'] as const;

/**
 * `snapshot` without the pictures whose address holds one of `secrets`, or looks like it might. The
 * file's schema has dropped what isn't a plain http(s) address (schemas/backup.ts).
 */
export function pictureCheck(
  secrets: readonly (SourceSecrets | undefined)[],
): (snapshot: ItemSnapshot) => ItemSnapshot {
  const redactor = createRedactor();
  redactor.setSecrets(
    secrets
      .flatMap((one) => [one?.username, one?.password, one?.mac, one?.token])
      .filter((value): value is string => typeof value === 'string' && value !== ''),
  );
  const isSafe = (address: string): boolean => redactor.redact(address) === address;
  return (snapshot) => {
    const bad = PICTURES.filter((picture) => {
      const address = snapshot[picture];
      return address !== undefined && !isSafe(address);
    });
    return bad.length === 0 ? snapshot : withoutPictures(snapshot, bad);
  };
}

/** A copy of `snapshot` without its pictures, or without some of them. */
export function withoutPictures(
  snapshot: ItemSnapshot,
  which: readonly (typeof PICTURES)[number][] = PICTURES,
): ItemSnapshot {
  const out: { -readonly [K in keyof ItemSnapshot]: ItemSnapshot[K] } = { ...snapshot };
  for (const picture of which) delete out[picture];
  return out;
}
