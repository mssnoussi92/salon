// Smart paste's lazy chunk (US-03; CORE-04a; CHORE-SIZE-17; 04 B7): Xtream's reader of pasted logins
// (3 KB), as the login form and the phone's sending screen take it. They ask for it as they open
// (session.ts `pasteReader`), so the first download has none of it. What it finds goes to the
// logger's redactor before anything shows it (CORE-03).
import { parseXtreamPaste } from '@salon/core/sources/xtream';
import type { LoginFields, PasteReader } from '@salon/ui';

type Found = { -readonly [K in keyof LoginFields]?: string };

/** `typed`: the redactor's, for the credentials it finds. */
export function pasteReaderOver(typed: (...values: readonly string[]) => void): PasteReader {
  return (text) => {
    const found = parseXtreamPaste(text);
    if (found === null) return null;
    const fields: Found = {};
    if (found.config?.baseUrl !== undefined) fields.server = found.config.baseUrl;
    if (found.secrets?.username !== undefined) fields.username = found.secrets.username;
    if (found.secrets?.password !== undefined) fields.password = found.secrets.password;
    typed(fields.username ?? '', fields.password ?? '');
    return Object.keys(fields).length === 0 ? null : fields;
  };
}
