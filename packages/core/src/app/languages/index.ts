// Content languages for the active provider host (CORE-18b; ADR-0019 §2–§4; OD-01): the
// ContentLanguageService over `salon-library`, and the shapes the lists, Home and S20 read. The
// rule itself is the domain's (`isCategoryVisible`, core/domain/language/visibility.ts).
export { createContentLanguageService } from './content-language-service.ts';
export type {
  ActiveLibrary,
  ContentLanguageService,
  ContentLanguageServiceDeps,
  ContentLanguageState,
  ReviewRow,
  ReviewSection,
  VisibilityItem,
} from './types.ts';
