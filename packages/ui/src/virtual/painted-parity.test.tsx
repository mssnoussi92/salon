// UI-21: painted tiles (DESIGN.md §18) keep the behaviour of the virtualiser's tiles, so they run its
// tests: the same files, their TV lists drawn by the painted twin of each test's tile. What only Preact's
// tiles do (a component's identity, its renders) is skipped there by name.
import { describe } from 'vitest';
import { painting } from './test-support.tsx';

painting.on = true;
// Each file in a suite of its own: its hooks are its own.
describe('painted: virtual', async () => void (await import('./virtual.test.tsx')));
describe('painted: pool', async () => void (await import('./virtual-pool.test.tsx')));
describe('painted: focus', async () => void (await import('./virtual-focus.test.tsx')));
describe('painted: race', async () => void (await import('./virtual-race.test.tsx')));
