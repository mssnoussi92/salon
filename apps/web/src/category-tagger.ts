// The part of the data worker that reads the categories' names: their language tags (CORE-18c;
// ADR-0019 §1) and what they say for Salon's own categories (US-72; ADR-0024 §3), all the rules of
// both. The worker is one file (04 §1.5 B3) and in the first download, so this is
// a classic script of its own that it loads with the first category list (category-tagger-loader.ts).
// A script gives nothing back: it leaves the tagger on the worker's global scope.
import { createCategoryReader } from '@salon/core/domain';

Object.assign(self, { salonCategoryTagger: createCategoryReader() });
