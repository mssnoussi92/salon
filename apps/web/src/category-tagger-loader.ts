// Loads category-tagger.ts in the data worker, when a category list first needs it (CORE-18c).
import { CATEGORY_RULES_VERSION, type CategoryTagger } from '@salon/core/domain';
import partUrl from './category-tagger.ts?worker&url';

/** The worker's global scope: `importScripts` is in no DOM type, and the part adds the tagger. */
interface PartScope {
  readonly importScripts: (url: string) => void;
  readonly salonCategoryTagger?: CategoryTagger;
}

async function loadPart(signal: AbortSignal | undefined): Promise<void> {
  if (import.meta.env.DEV) {
    // The dev server and the browser tests run module workers, which have no `importScripts`.
    await import('./category-tagger.ts');
    return;
  }
  // Asked for first without blocking: `importScripts` stops the whole worker, its other requests
  // included, for as long as the server takes. It then finds the file in the cache.
  const answer = await fetch(partUrl, signal === undefined ? {} : { signal });
  if (!answer.ok) throw new Error(`category tagger: HTTP ${String(answer.status)}`);
  await answer.arrayBuffer();
  (self as unknown as PartScope).importScripts(partUrl);
}

export const categoryTagger: CategoryTagger = {
  version: CATEGORY_RULES_VERSION,
  async load(signal) {
    await loadPart(signal);
    const tagger = (self as unknown as PartScope).salonCategoryTagger;
    if (tagger === undefined) throw new Error('category tagger: nothing loaded');
    return tagger.load();
  },
};
