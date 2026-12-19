// platform-web/http (L2, CORE-04d): the browser `fetch` behind the frozen HttpTransport port
// (03 §3.4.7; ADR-0004 §4, §7). The data worker wraps it in its RequestScheduler (CORE-06).
export { createFetchTransport } from './fetch-transport.ts';
export type { FetchFunction, FetchTransportDeps } from './fetch-transport.ts';
