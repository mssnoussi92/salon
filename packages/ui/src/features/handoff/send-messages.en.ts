// Send to TV's words in English (US-05b; 05 §4.3.2, the table under its rules). The new account's
// fields, the paste box and their messages are the account form's (onboarding's catalogue part);
// a new account's failed check is the app's error table's (US-51a, ../errors).
import type { OutReason } from '@salon/core/app';
import { plural } from '../../i18n/plural.ts';

/** "Expired: it can't be sent" (05 §4.3.2). */
const OUT: Readonly<Record<OutReason, string>> = {
  expired: 'Expired: it can’t be sent',
  disabled: 'Disabled: it can’t be sent',
  refused: 'Login refused: it can’t be sent',
};

export const handoffSendEn = {
  /** The action, and the title (05 §4.3.2). */
  'handoff.send.title': 'Send to TV',
  /** From here on "the other device": the one that receives may be a phone, in the Android app (AND-03e). */
  'handoff.send.code': 'Code shown on the other device',
  /** The six boxes' accessible description: one field. */
  'handoff.send.code.hint': 'Six digits',
  'handoff.send.list': 'Accounts to send',
  'handoff.send.all': 'All',
  'handoff.send.out': (why: OutReason) => OUT[why],
  'handoff.send.other.new': 'Send a new account instead',
  'handoff.send.other.saved': 'Send saved accounts instead',
  'handoff.send.new': 'Account to send',
  'handoff.send.save.phone': 'Save it on this phone too',
  'handoff.send.save.device': 'Save it on this device too',
  /** The QR page with nothing saved: the iPhone's Safari has its own storage (05 §4.3.2). */
  'handoff.send.qr': 'Your saved accounts are in Salon on your Home Screen: Accounts → Send to TV.',
  'handoff.send.submit': (n: number) =>
    plural('en', n, { one: 'Send 1 account', other: 'Send # accounts' }),
  /** Nothing ticked yet: the button names no number. */
  'handoff.send.submit.none': 'Send accounts',
  'handoff.send.submit.new': 'Check and send',
  'handoff.send.sending': 'Sending…',
  'handoff.send.block.code': 'Enter the 6 digits of the code.',
  'handoff.send.block.tick': 'Tick at least one account.',
  'handoff.send.block.many': 'Tick 40 accounts at most: that’s the most one code carries.',
  'handoff.send.block.wait': 'Too many wrong codes. Wait a minute, then try again.',
  'handoff.send.sent': 'Sent. Look at the other device.',
  /** Not what that one does next, which only it knows: it asks, or keeps them (ADR-0012 §8.1). */
  'handoff.send.sent.count': (n: number) =>
    plural('en', n, {
      one: '1 account sent.',
      other: '# accounts sent.',
    }),
  /** "Save it on this phone too" didn't work, though the account was sent. */
  'handoff.send.sent.unsaved':
    'It couldn’t be saved on this device too. You can add it in Accounts.',
  'handoff.send.done': 'Done',
  'handoff.send.code.wrong':
    'This code doesn’t work. Check its 6 digits: a code lasts 10 minutes and works once.',
  'handoff.send.refused': 'The home server’s helper isn’t responding. Nothing was sent.',
  'handoff.send.retry': 'Try again',
  'handoff.send.unsure':
    'The home server didn’t answer, but the other device may have what you sent. Look at it first. If nothing is there, go back on that device, choose Receive… again, then enter the new code here.',
  'handoff.send.unreadable': (n: number) =>
    plural('en', n, {
      one: 'The saved details of 1 account you ticked can’t be read on this device any more, so nothing was sent. It is unticked now: replace its details in Accounts to send it.',
      other:
        'The saved details of # accounts you ticked can’t be read on this device any more, so nothing was sent. They are unticked now: replace their details in Accounts to send them.',
    }),
  'handoff.send.many': 'One code carries 40 accounts at most, so nothing was sent. Untick some.',
  'handoff.send.foot':
    'They go through your home server, which deletes them as soon as the other device has them.',
  /** The screen waits for the companion's answer (CORE-12 asks once, after the first paint). */
  'handoff.send.asking': 'Asking the home server…',
  /** No companion, or one without the handoff (ADR-0012 §11): `#/send` opened by hand or a QR code. */
  'handoff.send.none': 'Sending accounts needs the home server',
  'handoff.send.none.secondary':
    'Salon’s helper on your home server isn’t answering, so this device can’t send accounts. On the other device, you can still type the details.',
  'handoff.send.none.ok': 'OK',
};
