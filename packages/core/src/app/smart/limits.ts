// The numbers of a smart category (US-64; DESIGN.md §5, §6), as data. Measured on the synthetic
// catalogue and in the build container; UNVERIFIED on the owner's devices.
import type { SmartPages } from './types.ts';

export const SMART_PAGES: SmartPages = {
  titles: 100,
  ahead: 40,
  maxCards: 500,
  homeCards: 20,
  togetherMs: 400,
};
