// A nickname as every screen shows it (US-10; ACC-15; 05 P8 "Hosts and usernames are partly hidden
// on every screen"; US-58 AC2). The household types a nickname, and an account saved before
// CHORE-UI-8 kept the old default, "provider.example 2026-12-10": the whole host. A nickname may
// also hold the account's own user name or password (typed there, or pasted). So every view of an
// account (CORE-11a's AccountView and ActiveSession) shows its nickname with:
// 1. its own host, wherever it stands and whatever its case, partly hidden as the host column is
//    ("pro•••", without the scheme and the port the text keeps around it);
// 2. its own credentials (user name, password, MAC, token), each one masked whole.
// Only whole names and words count, never the same letters inside a word: a one-label LAN host
// "tv" leaves "Mytvbox" as it is, a user name "anna" leaves "Joanna". A host's or a credential's
// own characters are ASCII letters, digits and "-"; anything else ends it ("sub.provider.example",
// "provider.example." and "(PASS)" all match). False positives only hide text.
// The stored nickname stays as it was typed; a rename stores what the field then holds.
// No lookbehind: iOS Safari 16.0 to 16.3 lacks it (04 §1.6). Only the `g` and `i` flags.
import { splitSourceKey, type SourceKey } from '../../domain/index.ts';
import { MASK } from '../diagnostics/redactor.ts';
import { maskHost } from './countdown.ts';

const REGEXP_SPECIAL = /[.*+?^${}()|[\]\\/-]/g;

/** Every whole occurrence of `word` in `text`, whatever its case, as `shown`. */
function replaceWord(text: string, word: string, shown: string): string {
  if (word === '') return text;
  const escaped = word.replace(REGEXP_SPECIAL, '\\$&');
  return text.replace(
    new RegExp(`(^|[^a-z0-9-])${escaped}(?![a-z0-9-])`, 'gi'),
    (_whole, before: string) => `${before}${shown}`,
  );
}

/** The host as a nickname shows it: core's `maskHost` without the scheme and the port, "pro•••". */
function hostShown(sourceKey: SourceKey): string {
  return maskHost(sourceKey)
    .replace(/^[a-z]+:\/\//, '')
    .replace(/:\d+$/, '');
}

/**
 * `nickname` with the account's host partly hidden and its credentials masked (see the header).
 * `secrets`: the account's own values (`noteSaved`'s); the longest first, so one that holds
 * another is masked whole.
 */
export function maskNickname(
  nickname: string,
  sourceKey: SourceKey,
  secrets: readonly string[] = [],
): string {
  const host = splitSourceKey(sourceKey)?.host;
  let shown = host === undefined ? nickname : replaceWord(nickname, host, hostShown(sourceKey));
  const words = secrets.filter((value) => value.trim() !== '').sort((a, b) => b.length - a.length);
  for (const word of words) shown = replaceWord(shown, word, MASK);
  return shown;
}
