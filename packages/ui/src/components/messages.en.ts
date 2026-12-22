// The component kit's own words in English (UI-02b). Everything else a component shows comes from
// the screen that uses it: labels, titles, sentences, provider text.
export const componentsEn = {
  /** A TV text field that has the focus but isn't being edited (05 §4.2 wireframe). */
  'components.field.hint.ok': 'Press OK to type',
  /** The password's toggle (05 §4.2; US-10 AC2). */
  'components.password.show': 'Show',
  'components.password.hide': 'Hide',
  /** A switch's word, next to its track (05 §8.1 "off / on, with the word"). */
  'components.switch.on': 'On',
  'components.switch.off': 'Off',
  /** A select's label before its current value: "Sort: Provider order" (05 §8.2 Select). */
  'components.select.label': (label: string) => `${label}:`,
  /** The ✕ of sheets and banners (05 §8.2). */
  'components.close': 'Close',
  /** The error panel's technical part (05 §4.14.1). */
  'components.details': 'Details',
  /** The star of a channel row, with aria-pressed (05 §7.3: "Favourite, on"). */
  'components.favourite': 'Favourite',
  /** Read by screen readers next to the ▶ of the channel playing now (05 §2.3). */
  'components.playing': 'Playing',
  /** A category row whose list is being refreshed (05 §8.1 "refreshing dot"). */
  'components.refreshing': 'Refreshing',
  /** The active account (05 §4.4). */
  'components.account.inuse': 'In use',
  /** An account row whose status is being refreshed (05 §4.4). */
  'components.account.checking': 'Checking…',
  /** The round tick on a card (05 §2.3), for screen readers; beside the tick on a row (05 §4.9). */
  'components.watched': 'Watched',
  /** A poster's thread, for screen readers (05 §2.3 "In progress"); a row without a duration. */
  'components.inprogress': 'In progress',
  /** The hour a film or a programme ends, "Ends at 22:06" (05 §2.15). */
  'components.endsat': (time: string) => `Ends at ${time}`,
  /** The S20 review rows (05 §4.17, §7.3: "FR | News, shown"). */
  'components.tick.shown': 'shown',
  'components.tick.hidden': 'hidden',
  'components.tick.changed': 'Changed by you',
  /** Track orders (05 §4.12.2). */
  'components.order.up': 'Move up',
  'components.order.down': 'Move down',
  'components.order.first': 'Already first',
  'components.order.last': 'Already last',
  /** Language chips as shown (05 §4.18): text only, the same recipe for every language. */
  'components.chip.fr': 'FR',
  'components.chip.ar': 'AR',
  'components.chip.en': 'EN',
  'components.chip.sub': 'Sub',
  'components.chip.dubar': 'Dub AR',
  /** Language chips as read (05 §4.18 "Spoken name"). */
  'components.chip.fr.name': 'French',
  'components.chip.ar.name': 'Arabic',
  'components.chip.en.name': 'English',
  'components.chip.sub.name': 'Subtitled',
  'components.chip.dubar.name': 'Dubbed in Arabic',
};
