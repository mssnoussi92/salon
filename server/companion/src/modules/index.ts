// The modules this companion runs (ADR-0010 §2).
import { capabilities } from './capabilities.ts';
import { handoff } from './handoff.ts';
import { health } from './health.ts';
import type { CompanionModule } from './module.ts';
import { people } from './people/module.ts';
import { index } from './search-index/module.ts';

export const MODULES: readonly CompanionModule[] = [health, capabilities, handoff, index, people];
