// @salon/core/schemas: Valibot schemas for the bodies that cross a trust boundary, shared by the
// client and the server (04 §3 "Schemas"; ADR-0016). Contract files (07 §7.2 rule 1); L3 (BE-2)
// owns the folder. Stubs from CORE-01; the other bodies arrive with their items.
export {
  HANDOFF_MAX_ACCOUNTS,
  HandoffEnvelopeSchema,
  IndexBuildRequestSchema,
  IndexStatusSchema,
  SEARCH_LIMITS,
  SearchRequestSchema,
  SearchResultsSchema,
  ServerCapabilitiesSchema,
  SourceSecretsSchema,
} from './companion.ts';
export { parseWith } from './parse.ts';
