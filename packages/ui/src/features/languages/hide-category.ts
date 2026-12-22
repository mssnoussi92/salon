// "Hide this category" (US-48, folded into US-63: US-63b; 05 §4.16 Category options), for the Live
// TV and browse models: the override the review list's untick writes (US-63 AC5, `setShown`), so
// the category leaves its rail, Home's rows and, from v0.2, search at once (US-63 AC8), for this
// provider host (AC9, US-48 AC3); then a toast says where it comes back (US-48 AC2). The model
// moves its selection first, when the category was the selected one: "the next category is
// selected" (05 §4.16). Framework-free, as the models are.
import type { ContentLanguageService } from '@salon/core/app';
import type { CatalogueKind, Category } from '@salon/core/domain';
import type { AppContext } from '../../shell/types.ts';

/** Where the selection goes when `category` leaves the rail: the next one, else the one before. */
export function neighbourOf<C extends { readonly id: string }>(
  shown: readonly C[],
  category: Pick<C, 'id'>,
): C | undefined {
  const at = shown.findIndex((each) => each.id === category.id);
  if (at < 0) return undefined;
  return shown[at + 1] ?? shown[at - 1];
}

/**
 * Hides `category` (the service applies it at once, then stores it) and says so; resolves with
 * whether it stayed hidden. A write the device refused has put it back: the toast says that.
 */
export const hideCategory = (
  ctx: AppContext,
  languages: ContentLanguageService,
  kind: CatalogueKind,
  category: Category,
): Promise<boolean> => sayHidden(ctx, category.name, languages.setShown(kind, category, false));

/**
 * Says how `hiding` the category `name` ended (one library's, or every account's: US-67); resolves
 * with whether it is hidden.
 */
export function sayHidden(
  ctx: AppContext,
  name: string,
  hiding: Promise<unknown>,
): Promise<boolean> {
  // In the interface's language when it is said.
  const words = () => ctx.i18n.translator.get().t;
  const say = (text: string): void => void ctx.overlays.showToast({ text });
  return hiding.then(
    () => {
      say(words()('languages.options.hidden', name));
      return true;
    },
    () => {
      say(words()('languages.options.unsaved'));
      return false;
    },
  );
}
