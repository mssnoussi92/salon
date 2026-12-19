// A user name partly hidden (05 P8: "Hosts and usernames are partly hidden on every screen",
// `US•••`; US-10, US-50 AC2): the check card's (US-04), and the root's for an account's Status
// (S08), which reads the stored login and hands the screen only this. In the first download: tiny.

/** The masked characters (05 P8: `http://pro•••:8080`, `US•••`). */
const DOTS = '•••';

/**
 * `US•••`: the name's first two characters, one for a short name, none for one of a single
 * character. By code point, so a character outside the BMP is never cut in half.
 */
export function maskUser(username: string): string {
  const chars = Array.from(username.trim());
  const kept = chars.length >= 4 ? 2 : chars.length >= 2 ? 1 : 0;
  return `${chars.slice(0, kept).join('')}${DOTS}`;
}
