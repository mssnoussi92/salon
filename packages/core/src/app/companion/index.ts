// The CompanionClient, lite (CORE-12; ADR-0003, 03 §3.4.8): `/api/v1/capabilities`; a 404 (v0.1), no
// answer or a body that doesn't validate means "no companion".
export {
  createCompanionClient,
  type CompanionClientDeps,
  type CompanionClientLite,
} from './companion-client.ts';
// The search index's builds: ask for one, ask how it goes, stop it (CORE-01e). For CORE-16.
export { createIndexCalls, type IndexCalls, type IndexCallsDeps } from './index-calls.ts';
// The actors: who plays in a title, and their photos (UI-23). For core/app/people.
export { createPeopleCalls, type PeopleCalls } from './people-calls.ts';
