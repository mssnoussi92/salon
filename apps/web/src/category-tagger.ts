// The part of the data worker that gives the categories their language tags (CORE-18c): the rules of
// ADR-0019 §1, all of them. The worker is one file (04 §1.5 B3) and in the first download, so this is
// a classic script of its own that it loads with the first category list (category-tagger-loader.ts).
// A script gives nothing back: it leaves the tagger on the worker's global scope.
import { createCategoryTagger } from '@salon/core/domain';

Object.assign(self, { salonCategoryTagger: createCategoryTagger() });
