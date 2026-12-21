// Limits every route has unless it sets its own (CMP-01; ADR-0010 §3; 03 §7.5).

/**
 * The largest body, in bytes. The handoff's `POST` carries an empty object (1 KB, ADR-0012 §6). A
 * route that takes more says so with Fastify's `bodyLimit` (32 KB for the handoff's `PUT`, 64 KB
 * for a search).
 */
export const BODY_LIMIT = 1024;

/**
 * Requests per minute and per client address, over all routes together. A TV waiting for a handoff
 * asks 30 times a minute; this stops a loop, not a person. A route adds a stricter limit with
 * `config.rateLimit`, or counts by itself (the handoff counts only wrong codes, ADR-0012 §6).
 */
export const REQUESTS_PER_MINUTE = 300;

/** A request must arrive whole within this time. */
export const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Longer than Caddy keeps an idle connection to us (2 minutes), so Caddy always closes first: a
 * `PUT` sent on a connection we were closing would fail, and Caddy doesn't repeat a `PUT`.
 */
export const KEEP_ALIVE_MS = 130_000;
