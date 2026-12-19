// A nickname as every screen shows it (US-10; 05 P8; US-58 AC2): the account's own host partly
// hidden, its own credentials masked, whole names and words only. Placeholders only.
import { describe, expect, it } from 'vitest';
import { sourceKeyOf } from '../../domain/index.ts';
import { maskNickname } from './index.ts';

const PROVIDER = sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 });
const LAN = sourceKeyOf('xtream', { scheme: 'http', host: 'tv', port: 8080 });
const SECRETS = ['USER', 'PASS'] as const;

describe('maskNickname (US-10)', () => {
  it('shows the old default nickname (before CHORE-UI-8) with its host partly hidden', () => {
    expect(maskNickname('provider.example 2026-12-10', PROVIDER)).toBe('pro••• 2026-12-10');
  });

  it('finds the host whatever its case and wherever it stands, the text around it kept', () => {
    expect(maskNickname('Living room (Provider.Example)', PROVIDER)).toBe('Living room (pro•••)');
    expect(maskNickname('http://provider.example:8080', PROVIDER)).toBe('http://pro•••:8080');
    expect(maskNickname('sub.provider.example, provider.example.', PROVIDER)).toBe(
      'sub.pro•••, pro•••.',
    );
  });

  it('hides the whole host only, never the same letters inside a word', () => {
    expect(maskNickname('tv 2026-12-10', LAN)).toBe('t••• 2026-12-10');
    expect(maskNickname('Mytvbox, on TV. tv-room', LAN)).toBe('Mytvbox, on t•••. tv-room');
    expect(maskNickname('Pro 2026-12-09', PROVIDER)).toBe('Pro 2026-12-09');
  });

  it('masks the account’s own user name and password, whole words in any case', () => {
    expect(maskNickname('USER', PROVIDER, SECRETS)).toBe('•••');
    expect(maskNickname('Kitchen (user / Pass)', PROVIDER, SECRETS)).toBe('Kitchen (••• / •••)');
    expect(maskNickname('provider.example USER PASS', PROVIDER, SECRETS)).toBe('pro••• ••• •••');
    // A word that only holds the same letters is another word.
    expect(maskNickname('SUPERUSER PASSPORT', PROVIDER, SECRETS)).toBe('SUPERUSER PASSPORT');
  });

  it('masks a credential that holds another one whole, and one with symbols in it', () => {
    expect(maskNickname('Main ab12 ab', PROVIDER, ['ab', 'ab12'])).toBe('Main ••• •••');
    expect(maskNickname('Main p.a+ss?', PROVIDER, ['p.a+ss?'])).toBe('Main •••');
  });

  it('leaves any other nickname as it is; a blank credential masks nothing', () => {
    expect(maskNickname('Trial Monday', PROVIDER, SECRETS)).toBe('Trial Monday');
    expect(maskNickname('Trial Monday', PROVIDER, ['', '  '])).toBe('Trial Monday');
  });
});
