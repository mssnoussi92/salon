// The login form's fields and the server clean-up's changes (US-02; 05 §4.2). They have a file of
// their own, importing nothing, because the messages name them too: through types.ts they would
// reach the shell's types and come back to the messages through i18n (depcruise `no-circular`).

/**
 * The login form as typed. Held by the form's model while the screen is open (and the server and
 * username for the page's life, 05 §5.4); never stored as is: the root keeps the credentials in the
 * SecretStore only (WSK-02).
 */
export interface LoginFields {
  readonly server: string;
  readonly username: string;
  readonly password: string;
}

export type LoginField = keyof LoginFields;

/**
 * Reads a pasted login (US-03, CORE-04a's parser): the fields it holds, or null when it recognises
 * nothing. A lazy chunk of the root's (`AccountSession.pasteReader`).
 */
export type PasteReader = (text: string) => Partial<LoginFields> | null;

/**
 * What the server's clean-up changed, in this order (CORE-04a `ServerUrlChange`, the same words):
 * the hint under the field says it (05 §4.2: "Added http:// and removed the trailing /").
 */
export type ServerChange =
  | 'trimmed'
  | 'scheme-added'
  | 'lowercased'
  | 'credentials-removed'
  | 'path-removed'
  | 'trailing-slash-removed'
  | 'default-port-removed';
