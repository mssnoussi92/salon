// A text saved as a file with the browser's downloads (US-41): a Blob's address behind a link with
// `download`, clicked here. No secure-context API: the page is plain HTTP (ADR-0013), so neither the
// file system's window nor the share sheet exists.
import type { Clock } from '@salon/core/ports';

/**
 * How long the address lives: WebKit reads it after the click, once its "Do you want to download?"
 * is answered. Then the text, which may hold passwords, leaves the page's memory.
 */
const ADDRESS_MS = 60_000;

export function saveFile(clock: Clock, name: string, text: string): void {
  const address = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  clock.after(ADDRESS_MS, () => URL.revokeObjectURL(address));
}
