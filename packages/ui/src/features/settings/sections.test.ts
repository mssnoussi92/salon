// Which sections and rows Settings shows (UI-08; 05 §4.12, P6): only what is built, in 05's order.
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { defineScreen } from '../../shell/screen.ts';
import { account, fakeAccounts } from '../accounts/test-support.tsx';
import { rowsIn, visibleSections } from './sections.ts';
import { fakeBackup, fakeData, fakeOtherSources } from './test-support.tsx';
import type { SettingsParts } from './types.ts';

const page = () =>
  Promise.resolve(
    defineScreen({ createModel: () => ({ dispose: () => undefined }), View: () => null }),
  );

const base: SettingsParts = {};

const adult = { showAdult: writable(false), setShowAdult: () => Promise.resolve() };
const start = { value: writable('home' as const), set: () => Promise.resolve() };
const autoplay = { on: writable(true), set: () => Promise.resolve() };

describe('visibleSections', () => {
  it('shows Display and About alone when nothing else is built (05 P6)', () => {
    expect(visibleSections(base)).toEqual([
      { id: 'display', rows: ['interface-language', 'interface-mode'] },
      { id: 'about', rows: ['about'] },
    ]);
  });

  it('adds each row once its feature is there, in 05 §4.12 order', () => {
    const deps: SettingsParts = {
      ...base,
      accounts: '/accounts',
      adult,
      start,
      autoplay,
      pages: { tracks: page, languages: page, diagnostics: page },
      data: fakeData(),
    };
    expect(visibleSections(deps)).toEqual([
      { id: 'accounts', rows: ['accounts'] },
      { id: 'playback', rows: ['start', 'autoplay', 'tracks'] },
      { id: 'content', rows: ['languages', 'adult'] },
      { id: 'display', rows: ['interface-language', 'interface-mode'] },
      { id: 'data', rows: ['clear-cache', 'clear-progress', 'remove-accounts', 'reset-app'] },
      { id: 'diagnostics', rows: ['diagnostics'] },
      { id: 'about', rows: ['about'] },
    ]);
  });

  it('shows Home server under Accounts, in the Android app alone (AND-03)', () => {
    const deps: SettingsParts = { ...base, accounts: '/accounts', pages: { server: page } };
    expect(visibleSections(deps)[0]).toEqual({ id: 'accounts', rows: ['accounts', 'server'] });
    vi.stubEnv('SALON_ANDROID', '');
    expect(visibleSections(deps)[0]?.rows).toEqual(['accounts']);
    vi.unstubAllEnvs();
  });

  it('shows Content with the adult switch alone until Content languages is built (US-49)', () => {
    expect(visibleSections({ ...base, adult })).toEqual([
      { id: 'content', rows: ['adult'] },
      { id: 'display', rows: ['interface-language', 'interface-mode'] },
      { id: 'about', rows: ['about'] },
    ]);
  });

  it('shows Data and privacy only once the root gives its actions (US-53)', () => {
    const ids = visibleSections({ ...base, pages: { tracks: page } }).map((s) => s.id);
    expect(ids).toEqual(['playback', 'display', 'about']);
    expect(visibleSections({ ...base, data: fakeData() }).map((s) => s.id)).toEqual([
      'display',
      'data',
      'about',
    ]);
  });

  it('puts Export and Import library first in Data and privacy, off the TV’s layout (US-41 AC1)', () => {
    const [, data] = visibleSections({ data: { ...fakeData(), backup: fakeBackup() } });
    const others = ['clear-cache', 'clear-progress', 'remove-accounts', 'reset-app'];
    if (data === undefined) throw new Error('no Data and privacy');
    expect(data).toEqual({ id: 'data', rows: ['export', 'import', ...others] });
    expect(rowsIn(data, 'touch')).toEqual(data.rows);
    expect(rowsIn(data, 'desktop')).toEqual(data.rows);
    expect(rowsIn(data, 'tv')).toEqual(others);
  });

  describe('Playback → When a stream fails (US-66 AC1, AC3; ADR-0020 §3.1)', () => {
    const tracks = { pages: { tracks: page } };

    it('shows with two or more saved accounts, before Audio and subtitles', () => {
      expect(visibleSections({ ...tracks, otherSources: fakeOtherSources() })[0]).toEqual({
        id: 'playback',
        rows: ['other-sources', 'tracks'],
      });
      expect(visibleSections({ ...tracks, autoplay, otherSources: fakeOtherSources() })[0]).toEqual(
        {
          id: 'playback',
          rows: ['autoplay', 'other-sources', 'tracks'],
        },
      );
      const three = fakeAccounts([account(1), account(2), account(3)]);
      expect(visibleSections({ otherSources: fakeOtherSources(three) })[0]).toEqual({
        id: 'playback',
        rows: ['other-sources'],
      });
    });

    it('is hidden with one saved account or none, and without the setting', () => {
      const one = fakeOtherSources(fakeAccounts([account(1, { isActive: true })]));
      expect(visibleSections({ ...tracks, otherSources: one })[0]).toEqual({
        id: 'playback',
        rows: ['tracks'],
      });
      const none = fakeOtherSources(fakeAccounts([]));
      expect(visibleSections({ otherSources: none }).map((s) => s.id)).toEqual([
        'display',
        'about',
      ]);
      expect(visibleSections(tracks)[0]).toEqual({ id: 'playback', rows: ['tracks'] });
    });
  });
});
