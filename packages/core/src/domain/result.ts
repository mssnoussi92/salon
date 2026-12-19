// Results of parsing user input (03 §3.4.2 `SourceFactory.parseConfig`; ONB-02, US-02 AC4).
// Contract file (CORE-01): changed only through a contract PR.

export type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** Why a form field is refused; the UI names the field and words the reason (US-02 AC4). */
export const FIELD_ERROR_CODES = ['required', 'invalid', 'too-long'] as const;
export type FieldErrorCode = (typeof FIELD_ERROR_CODES)[number];

export interface FieldError {
  /** The form field, e.g. `baseUrl`, `username`, `password`. */
  readonly field: string;
  readonly code: FieldErrorCode;
}
