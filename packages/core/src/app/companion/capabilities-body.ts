// The capabilities body's check (CORE-12; 03 §3.4.8: `ServerCapabilitiesSchema`, read by CORE-12
// in v0.1). A module of its own so the web loads Valibot only when a body arrives: the client
// imports it lazily, and v0.1's 404 never downloads it.
import type { Result } from '../../domain/index.ts';
import type { ServerCapabilities } from '../../ports/index.ts';
import { ServerCapabilitiesSchema, parseWith } from '../../schemas/index.ts';

/** The body, already parsed as JSON: the capabilities, or the dotted paths that failed. */
export function parseCapabilities(body: unknown): Result<ServerCapabilities, readonly string[]> {
  return parseWith(ServerCapabilitiesSchema, body);
}
