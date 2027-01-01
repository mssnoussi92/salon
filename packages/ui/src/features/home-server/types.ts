// What the home server's page takes from the composition root (AND-03; 05 §4.12.5). The Android app's
// only: on the web the page comes from the home server itself, so there is nothing to ask.

/** What came of an address (platform-android's `ServerCheck`). */
export type ServerOutcome =
  | 'kept'
  | 'not-an-address'
  /** Something answers there, and it isn't a Salon server that this app can use. */
  | 'not-salon'
  | 'unreachable'
  /** This device has no network. */
  | 'offline'
  /** It answered, and this device didn't keep its address. */
  | 'not-kept';

export interface HomeServerAddress {
  /** The address in use, or null without a server. */
  origin(): string | null;
  /** Checks what was typed, and keeps it when a Salon server answers. Never rejects. */
  use(typed: string, signal: AbortSignal): Promise<ServerOutcome>;
  /** No server any more; false: this device didn't take it. */
  forget(): boolean;
  /** Salon starts again: an address counts from the start (03 §6.2). */
  restart(): void;
}
