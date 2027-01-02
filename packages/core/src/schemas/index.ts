// @salon/core/schemas: Valibot schemas for the bodies that cross a trust boundary, shared by the
// client and the server (04 §3 "Schemas"; ADR-0016). Contract files (07 §7.2 rule 1); L3 (BE-2)
// owns the folder. Stubs from CORE-01; the other bodies arrive with their items.
export {
  BACKUP_FORMAT,
  BACKUP_MAX_ACCOUNTS,
  BACKUP_MAX_BYTES,
  BACKUP_MAX_RECORDS,
  BACKUP_ROWS,
  BACKUP_VERSION,
  BackupFileSchema,
  BackupSettingSchema,
  type BackupAccount,
  type BackupFile,
  type BackupSourcePrefs,
} from './backup.ts';
export {
  CastRequestSchema,
  CastSchema,
  CategoryPageQuerySchema,
  HANDOFF_MAX_ACCOUNTS,
  HandoffEnvelopeSchema,
  IndexBuildRequestSchema,
  IndexStatusSchema,
  PersonPhotoSchema,
  PersonSchema,
  PhotoQuerySchema,
  SEARCH_LIMITS,
  SearchRequestSchema,
  SearchResultsSchema,
  ServerCapabilitiesSchema,
  ShelvesRequestSchema,
  ShelvesSchema,
  SourceSecretsSchema,
  TitlesPageSchema,
  TitlesRequestSchema,
} from './companion.ts';
export { readAppMessage, readPageMessage } from './native.ts';
export { parseWith } from './parse.ts';
export { SMART_LIMITS, SmartCategoriesSchema, SmartFilterSchema } from './smart.ts';
