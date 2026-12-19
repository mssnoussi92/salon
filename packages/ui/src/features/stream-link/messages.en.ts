// "Copy stream link" in English (US-45a; PRD US-45 AC3–AC5, SEC-04; 05 §4.8, §4.14.2, §4.16): the
// action where a screen offers it, the warning before the first link on a device, and the dialog
// with the link to select and copy; "Open in another app" (US-45d) shares the warning.
export const streamLinkEn = {
  /** The action: the film page's ⋯ More or its first action, the player's format panel. */
  'link.copy': 'Copy stream link',
  /** 05 §4.16 "Stream-link warning", with SEC-04's word on the account's connection. */
  'link.warning.title': 'This link contains your account password',
  'link.warning.sentence':
    'Only open it in apps you trust. Playing it in another app uses this account’s connection, so stop it there before you watch here.',
  'link.warning.again': 'Don’t show this again',
  'link.warning.continue': 'Continue',
  'link.warning.cancel': 'Cancel',
  /** The link dialog's title, and the field's name. */
  'link.title': 'Stream link',
  /** No Clipboard API on plain HTTP (ADR-0013): the user copies it. */
  'link.how': 'Select all, then press Ctrl+C (⌘C on a Mac) to copy it into a player such as VLC.',
  'link.selected': 'Selected. Press Ctrl+C (⌘C on a Mac) to copy it.',
  /** US-45 AC5, until a Help page says it. */
  'link.resume': 'Another app doesn’t update your resume point here.',
  'link.select': 'Select all',
  'link.close': 'Close',
  'link.failed': 'Couldn’t get the link. Try again.',
  'link.retry': 'Try again',
  /**
   * "Open in another app" (US-45d, an Android phone or tablet): the action, the dialog's title,
   * the wait, US-45 AC1's hint after about 2 s, and the failure.
   */
  'link.app': 'Open in another app',
  'link.app.opening': 'Opening it in another app…',
  'link.app.hint': 'If nothing opened, install a video player such as VLC, then try again.',
  'link.app.failed': 'Couldn’t open another app. Try again.',
};
