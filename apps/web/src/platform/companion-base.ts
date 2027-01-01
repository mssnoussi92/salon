// Apart from index.ts because companion.ts needs it alone. The Android build replaces this file too.
/** `Platform.companionBaseUrl()` on the web: same origin, so no new host (US-58 AC1). */
export const WEB_COMPANION_BASE_URL: string = '/api/v1';
