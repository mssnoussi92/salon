// What the household chose about Salon's own list (US-72; ADR-0024 §2, §7), over the setting
// `smart.categories` (US-64): which list the sections open with, the order of the languages, and the
// entries taken off the rail. Main thread.
//
// - A preset of US-64 is an entry of this list now, under another ID (`PRESETS_NOW`): one that was
//   hidden stays hidden, and to show the entry again shows both.
// - To hide an entry writes its ID, and nothing else: never a `hide` on a category of an account. What
//   is in it stays in the search and in the provider's categories.
import {
  DEFAULT_SALON_CHOICES,
  PRESETS_NOW,
  type PresetId,
  type SalonCategoryId,
  type SalonChoices,
  type SalonView,
  type SmartCategories,
  type TrackLang,
} from '../../domain/index.ts';
import { derived, type ReadableStore } from '../../ports/index.ts';
import type { SmartSetting } from '../smart/types.ts';

type HiddenId = SmartCategories['hidden'][number];

const isPreset = (id: HiddenId): id is PresetId => id in PRESETS_NOW;
const entryIdOf = (id: HiddenId): SalonCategoryId => (isPreset(id) ? PRESETS_NOW[id] : id);

/** The setting, read whole: what nobody chose is as Salon starts. */
export const salonChoicesOf = ({ view, languages, hidden }: SmartCategories): SalonChoices => ({
  view: view ?? DEFAULT_SALON_CHOICES.view,
  languages: languages ?? DEFAULT_SALON_CHOICES.languages,
  hidden: [...new Set(hidden.map(entryIdOf))],
});

/** For the rail's ⋯ and for Settings. Each change applies at once, and rejects as `SmartSetting.save`. */
export interface SalonChoicesSetting {
  readonly value: ReadableStore<SalonChoices>;
  setView(view: SalonView): Promise<void>;
  /** The order of the languages in the list: not the order of the sound. */
  setLanguages(languages: readonly TrackLang[]): Promise<void>;
  /** Takes an entry off the rail. Its lists stay in the search and in the provider's categories. */
  hide(id: SalonCategoryId): Promise<void>;
  show(id: SalonCategoryId): Promise<void>;
}

export function createSalonChoices(
  setting: Pick<SmartSetting, 'value' | 'save'>,
): SalonChoicesSetting {
  const change = (next: Partial<SmartCategories>): Promise<void> =>
    setting.save({ ...setting.value.get(), ...next });
  const hiddenNow = (): readonly HiddenId[] => setting.value.get().hidden;

  return {
    value: derived([setting.value], ([value]) => salonChoicesOf(value)),
    setView: (view) => change({ view }),
    setLanguages: (languages) => change({ languages }),
    async hide(id) {
      const hidden = hiddenNow();
      if (!hidden.some((one) => entryIdOf(one) === id)) await change({ hidden: [...hidden, id] });
    },
    show: (id) => change({ hidden: hiddenNow().filter((one) => entryIdOf(one) !== id) }),
  };
}
