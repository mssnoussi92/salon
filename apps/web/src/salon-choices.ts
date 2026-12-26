// What the household chose about Salon's own categories (US-72; ADR-0024 §7), the setting
// `smart.categories`: the composition root's one instance, a lazy chunk that Live TV (./salon-live-parts.ts)
// and Settings share, so that an entry hidden in one is there to show again in the other. Read before
// anybody has it; read again after an import (US-41).
import {
  createSalonChoices,
  createSmartSetting,
  type SalonChoicesSetting,
  type SmartSettingDeps,
} from '@salon/core/app';

export interface SalonChoicesPart extends SalonChoicesSetting {
  /** Reads the stored record again. Never rejects. */
  load(): Promise<void>;
}

export async function createSalonChoicesPart(deps: SmartSettingDeps): Promise<SalonChoicesPart> {
  const setting = createSmartSetting(deps);
  await setting.load();
  return { ...createSalonChoices(setting), load: () => setting.load() };
}
