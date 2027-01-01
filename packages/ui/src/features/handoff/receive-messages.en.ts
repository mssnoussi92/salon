// Receive from my phone's words in English (US-05a; 05 §4.1, §4.3.1's table, §4.16). A nickname
// inside a sentence comes in as an isolate (UI-03 `isolate`). The send side (S05, US-05b) has its
// own part.
import { plural } from '../../i18n/plural.ts';

export const receiveEn = {
  /** The button that opens it: Welcome, the TV form, Accounts, Home's expiry banner (05 §4.3). */
  'handoff.receive.open': 'Receive from my phone',

  /** The code (05 §4.3.1). */
  'handoff.receive.title': 'Receive accounts from your phone',
  'handoff.receive.back': 'Back',
  'handoff.receive.scan': 'On your phone, scan this, or type this code in Salon',
  /** Without the QR code: where Salon asks for it. */
  'handoff.receive.enter':
    'On your phone, open Salon, then Accounts → Send to TV, and type this code',
  /** The QR code's name for a screen reader. */
  'handoff.receive.qr': 'QR code: opens Salon on your phone with the code filled in',
  'handoff.receive.left': (minutes: number) => `${String(minutes)} min left`,
  'handoff.receive.left.seconds': (seconds: number) => `${String(seconds)} s left`,
  'handoff.receive.waiting': 'Waiting for your phone',
  'handoff.receive.type': 'Type the details instead',
  'handoff.receive.type.tv': 'Type it with the remote',
  'handoff.receive.opening': 'Getting a code…',
  'handoff.receive.expired': 'This code has expired',
  'handoff.receive.expired.sentence': 'Codes last 10 minutes.',
  'handoff.receive.newcode': 'Get a new code',
  /** The helper stopped answering (US-05 AC7): the panel's title, then its sentence. */
  'handoff.receive.unavailable': 'The home server’s helper isn’t responding.',
  'handoff.receive.unavailable.sentence': 'You can still type the details.',
  'handoff.receive.retry': 'Try again',
  /** What came can't be read (ADR-0012 §3): nothing of it is kept. */
  'handoff.receive.unreadable': 'Salon couldn’t read what your phone sent.',
  'handoff.receive.unreadable.sentence': import.meta.env.SALON_ANDROID
    ? 'Close Salon and open it again on both devices, then try again.'
    : 'Reload Salon on both devices, then try again.',

  /** The accounts received (05 §4.3.1). */
  'handoff.receive.received': (n: number) =>
    plural('en', n, { one: '# account received', other: '# accounts received' }),
  'handoff.receive.choose.one': 'Keep it on this TV?',
  'handoff.receive.choose.many': 'Choose the ones to keep on this TV.',
  /** A TV that has no account yet keeps them without a press (J11): the line, then the notice. */
  'handoff.receive.itself.one': 'This TV keeps it as soon as it has been checked.',
  'handoff.receive.itself.many': 'This TV keeps them as soon as they have been checked.',
  'handoff.receive.itself.kept': (n: number, names: string) =>
    `${plural('en', n, { one: '# account kept on this TV', other: '# accounts kept on this TV' })}: ${names}. To remove one: Settings → Accounts.`,
  'handoff.receive.itself.others': (names: string, n: number) =>
    `${names} and ${plural('en', n, { one: '# other', other: '# others' })}`,
  /** The list's accessible name (05 §7.3). */
  'handoff.receive.list': 'Accounts received',
  'handoff.receive.all': 'All',
  'handoff.receive.result.checking': 'Checking…',
  'handoff.receive.result.active': 'Active',
  'handoff.receive.result.expired': 'Expired',
  'handoff.receive.result.disabled': 'Disabled',
  'handoff.receive.result.refused': 'Login refused',
  'handoff.receive.result.notxtream': 'Not an Xtream server',
  'handoff.receive.result.noanswer': 'Didn’t answer',
  /** Under a row: what Keep does with it. */
  'handoff.receive.new': 'New',
  'handoff.receive.updates': 'Already on this TV: its details will be updated',
  'handoff.receive.stays': 'The one on this TV stays as it is.',
  'handoff.receive.cannot.expired': 'Can’t be kept: this account has expired',
  'handoff.receive.cannot.disabled': 'Can’t be kept: the provider has disabled it',
  'handoff.receive.cannot.refused': 'Can’t be kept: the provider refused this login',
  'handoff.receive.cannot.notxtream':
    'Can’t be kept: this address doesn’t answer like an Xtream server',
  'handoff.receive.anyway': 'Tick it to keep it anyway',
  /** A row an earlier Keep saved, while another couldn't be (STORAGE_FULL). */
  'handoff.receive.kept': 'Saved on this TV',
  /** Why the last Keep couldn't save this row: the error table's title. */
  'handoff.receive.notsaved': (why: string) => `Not saved: ${why}`,
  /** The offer to replace a saved account that is out (ADR-0012 §10). */
  'handoff.receive.offer': (name: string, why: string) =>
    `Replace “${name}” (${why}) with this account`,
  'handoff.receive.offer.expired': 'expired',
  'handoff.receive.offer.disabled': 'disabled',
  'handoff.receive.offer.refused': 'login refused',
  'handoff.receive.offer.expiring': (left: string) => `expires in ${left}`,
  /** The main button. */
  'handoff.receive.keep': (n: number) =>
    plural('en', n, { one: 'Keep # account', other: 'Keep # accounts' }),
  'handoff.receive.keep.checking': (answered: number, total: number) =>
    `Checking… ${String(answered)} of ${String(total)}`,
  'handoff.receive.keep.none': 'Keep accounts',
  'handoff.receive.keep.none.reason': 'Tick at least one account.',
  'handoff.receive.checkagain': 'Check again',
  /** The toast after Keep (US-05 AC11). */
  'handoff.receive.toast.saved': (n: number) =>
    plural('en', n, { one: '# account saved.', other: '# accounts saved.' }),
  'handoff.receive.toast.updated': (n: number) =>
    plural('en', n, { one: '# account updated.', other: '# accounts updated.' }),
  'handoff.receive.toast.both': (saved: number, updated: number) =>
    `${plural('en', saved, { one: '# account saved', other: '# accounts saved' })}, ${plural('en', updated, { one: '# updated.', other: '# updated.' })}`,
  /** The account to use didn't open after Keep: the dialog's button. */
  'handoff.receive.ok': 'OK',
  /** Back once accounts came (05 §4.16). */
  'handoff.receive.leave.title': 'Leave without keeping them?',
  'handoff.receive.leave.sentence': 'The accounts you received won’t be saved on this TV.',
  'handoff.receive.leave.stay': 'Keep choosing',
  'handoff.receive.leave.go': 'Leave',
};
