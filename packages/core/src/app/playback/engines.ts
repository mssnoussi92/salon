// One engine per EngineId, created on first use and kept (DESIGN.md §6.2). Creating an engine never
// touches the `<video>` source (the engine contract, PLY-01c/01d): only `load()` attaches, under
// the lease. A rejected creation (a lazy chunk that failed to load) is forgotten, so the next play
// tries again.
import type {
  DeviceInfo,
  EngineId,
  PlayerEngine,
  PlayerEngineFactory,
  VideoHost,
} from '../../ports/index.ts';
import type { EngineSlot } from './internal.ts';

export function createEngineSlot(
  factories: readonly PlayerEngineFactory[],
  device: DeviceInfo,
  host: VideoHost,
): EngineSlot {
  const made = new Map<EngineId, Promise<PlayerEngine>>();
  const factoryOf = (id: EngineId): PlayerEngineFactory | undefined =>
    factories.find((f) => f.id === id);
  return {
    available: (id) => factoryOf(id)?.isAvailable(device) === true,
    get(id) {
      const known = made.get(id);
      if (known !== undefined) return known;
      const factory = factoryOf(id);
      if (factory === undefined) return Promise.reject(new Error(`no ${id} engine`));
      const engine = new Promise<PlayerEngine>((resolve) => {
        resolve(factory.create(host));
      });
      made.set(id, engine);
      engine.catch(() => {
        if (made.get(id) === engine) made.delete(id);
      });
      return engine;
    },
  };
}
