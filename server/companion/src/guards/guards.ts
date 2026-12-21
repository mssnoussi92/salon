// The guards every request passes before anything else runs (CMP-01; ADR-0010 §3; 03 §7.2;
// SEC-03, US-58 AC3). Caddy and the firewalls check the first two as well (docs/06 §3.4); these
// hold on their own. In this order:
// 1. Address: the client is in the LAN or the tailnet. Fastify reads it from X-Forwarded-For, and
//    only when the connection comes from the trusted proxy: Caddy replaces the header, so a client
//    can't write its own. Loopback is the server itself (salon-activate, salon-healthcheck).
// 2. Host: one of this channel's own hosts, against DNS rebinding. The raw header, never
//    X-Forwarded-Host. 421, like Caddy's answer.
// 3. Origin: absent (a same-origin GET, curl) or one of this channel's origins, on every method.
//    No CORS header is ever sent, so another origin can't read an answer either.
// 4. JSON: a request that can change something says `Content-Type: application/json`, which another
//    origin can't send without a preflight that fails here (CSRF).
// The body and rate limits are Fastify's and @fastify/rate-limit's (app.ts, limits.ts).
import type { FastifyRequest } from 'fastify';
import { inNetworks, isLoopback, normaliseHost, type CompanionConfig } from '../config.ts';
import { ApiError } from '../errors.ts';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);
const JSON_TYPE = /^application\/json\s*(?:;|$)/i;

type GuardedRequest = Pick<FastifyRequest, 'ip' | 'method' | 'headers'>;

/** The first rule a request breaks, or undefined: it may go on. */
export type Guard = (request: GuardedRequest) => ApiError | undefined;

export function createGuard(
  config: Pick<CompanionConfig, 'lan' | 'tailnet' | 'allowedHosts' | 'appOrigins'>,
): Guard {
  const origins = new Set(config.appOrigins);
  return ({ ip, method, headers }) => {
    if (!isLoopback(ip) && !inNetworks(config.lan, ip) && !inNetworks(config.tailnet, ip)) {
      return new ApiError(403, 'address-not-allowed');
    }
    if (!config.allowedHosts.has(normaliseHost(headers.host ?? ''))) {
      return new ApiError(421, 'unknown-host');
    }
    if (headers.origin !== undefined && !origins.has(headers.origin)) {
      return new ApiError(403, 'origin-not-allowed');
    }
    if (!READ_ONLY.has(method) && !JSON_TYPE.test(headers['content-type'] ?? '')) {
      return new ApiError(415, 'json-required');
    }
    return undefined;
  };
}
