// Receive's words in English where the one that receives is a phone or a tablet (AND-03e; 05 §4.1, §4.3.1).
// In the Android app's catalogue alone: on the web only a TV receives.
import { plural } from '../../i18n/plural.ts';

export const hereEn = {
  /** The button that opens it: Welcome, the add form, Accounts. */
  'handoff.here.open': 'Receive from another device',
  /** Welcome's second line. */
  'handoff.here.welcome': (phone: boolean) =>
    `Salon has no account yet. Another device, or this ${phone ? 'phone' : 'device'}’s browser, can send it yours.`,

  /** The code. */
  'handoff.here.title': 'Receive accounts',
  'handoff.here.enter': (phone: boolean) =>
    `Open Salon in this ${phone ? 'phone' : 'device'}’s browser or on another device, go to Accounts → Send to TV, and type this code`,
  /** Where there is room for the QR code: under it, and its name for a screen reader. */
  'handoff.here.scan': 'Another phone can scan this instead.',
  'handoff.here.qr': 'QR code: opens Salon on another phone with the code filled in',
  'handoff.here.waiting': 'Waiting for your accounts',
  /** Under a code that took the last one's place by itself, as the app came back. */
  'handoff.here.renewed': 'This is a new code: nothing arrived with the last one.',
  'handoff.here.unreadable': 'Salon couldn’t read what was sent.',

  /** The accounts received. */
  'handoff.here.choose.one': 'Keep it on this device?',
  'handoff.here.choose.many': 'Choose the ones to keep on this device.',
  'handoff.here.updates': 'Already on this device: its details will be updated',
  'handoff.here.stays': 'The one on this device stays as it is.',
  'handoff.here.kept': 'Saved on this device',
  /** Before Check again, beside Keep: what Keep leaves out. */
  'handoff.here.unanswered': (n: number) =>
    plural('en', n, { one: '# account got no answer', other: '# accounts got no answer' }),
  'handoff.here.leave.sentence': 'The accounts you received won’t be saved on this device.',
};
