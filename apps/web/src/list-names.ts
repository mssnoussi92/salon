// What the names of the providers' lists say of where their films were made (US-74; ADR-0024 §1.1): the
// rules are 20 KB, a lazy chunk of their own, loaded when an account that no index answers for is in the
// rail by language.
import { originAmong, originOfList, type CatalogueKind, type LangTag } from '@salon/core/domain';

export const readOrigin = (name: string, kind: CatalogueKind, tags: readonly LangTag[]) =>
  originAmong([originOfList(name, kind)], tags);
