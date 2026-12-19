// Synthetic Xtream catalogue generator (QA-04; 04 §6.4, ADR-0011 §6).
// Test and benchmark data only: nothing outside the test packages imports it (04 §1.7).
//
//   import { createCatalogue, FULL_SPEC, HUGE_CATEGORY } from '@salon/test-fixtures/generate-catalogue';
//   const catalogue = createCatalogue({ ...FULL_SPEC, seed: 7, huge: HUGE_CATEGORY });
//   catalogue.respond('get_vod_streams', { category_id: catalogue.special.largeVodCategoryId });
//
// CLI: `pnpm --filter @salon/test-fixtures catalogue --help`.

export { createCatalogue, planSizes } from './catalogue.ts';
export type {
  CatalogueSummary,
  CategoryPlan,
  SpecialCategory,
  SyntheticCatalogue,
} from './catalogue.ts';
export {
  FULL_SPEC,
  HUGE_CATEGORY,
  HUGE_CATEGORY_ID,
  LARGEST_PROFILE_CATEGORY_BYTES,
  SAMPLE_SPEC,
  validateSpec,
} from './spec.ts';
export type { CatalogueSpec, LargeCategory } from './spec.ts';
export { CATEGORY_TEMPLATES, containsArabic, containsLatin } from './names.ts';
export type { CatalogueKind, CategoryTemplate, NamePattern, Script } from './names.ts';
export {
  GENERATOR_NAME,
  GENERATOR_VERSION,
  buildBundle,
  jsonByteLength,
  sampleDetailIds,
  toXtreamJson,
} from './serialise.ts';
export type { CatalogueBundle, JsonEscape } from './serialise.ts';
export type * from './xtream-types.ts';
