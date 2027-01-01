// The shell's words in English (UI-01; moved into the catalogue by UI-03). JSX holds no literal
// text (US-61 AC1): views read them with `useTranslator().t(…)`.
export const shellEn = {
  /** The app's name: the placeholder Home (until US-16), later the header (UI-07). */
  'shell.app.name': 'Salon',
  /** FND-07: the badge on the `:8080` origins. */
  'shell.staging': 'Staging',
  /** A screen's chunk didn't load, and the same build is deployed (05 §4.14.1 "Panel in place"). */
  'shell.screen.failed': 'This screen didn’t load',
  'shell.screen.failed.sentence':
    'Check this device’s connection to the home server, then try again.',
  'shell.screen.retry': 'Try again',
  /** The line at the top of Home (CORE-13; US-62 AC4; 05 §4.5 item 5), then its sheet: Reload now, Not now. */
  'shell.update.line': 'Update available',
  'shell.update.text': 'A new version of Salon is ready.',
  'shell.update.reload': 'Reload now',
  'shell.update.later': 'Not now',
  /** A screen's chunk didn't load after a deploy (CORE-13): the panel offers the new version. */
  'shell.update.title': 'Salon has been updated',
  'shell.update.sentence': 'A new version of Salon is ready. Reload to open this screen.',
  /** The data worker failed to start (03 §6.4 "Worker can't start"; WSK-01): over everything. */
  'shell.start.failed': 'Salon can’t start',
  'shell.start.failed.sentence': import.meta.env.SALON_ANDROID
    ? 'Part of Salon didn’t start on this device. Start it again; if that doesn’t help, restart the device.'
    : 'Part of the app didn’t start on this device. Reload the page; if it happens again, restart the browser.',
  'shell.start.reload': import.meta.env.SALON_ANDROID ? 'Start Salon again' : 'Reload',
  /** Back at the bottom of the stack (US-12 AC3; 05 §4.16): Stay is focused, Back = Stay. */
  'shell.leave.title': 'Leave Salon?',
  'shell.leave.stay': 'Stay',
  'shell.leave.go': 'Leave',
  /** Leave when Salon is the tab's first page: nothing to go back to, the next Back leaves. */
  'shell.leave.again': 'Press Back again to leave Salon.',
};
