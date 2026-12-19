// Which sections and rows Settings shows (UI-08; 05 §4.12, P6): only what is built, in 05's order.
import { writable } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { defineScreen } from '../../shell/screen.ts';
import { visibleSections } from './sections.ts';
import { fakeData } from './test-support.tsx';
import type { SettingsDeps } from './types.ts';

const page = () =>
  Promise.resolve(
    defineScreen({ createModel: () => ({ dispose: () => undefined }), View: () => null }),
  );

const base: SettingsDeps = {};

const adult = { showAdult: writable(false), setShowAdult: () => Promise.resolve() };

describe('visibleSections', () => {
  it('shows Display and About alone when nothing else is built (05 P6)', () => {
    expect(visibleSections(base)).toEqual([
      { id: 'display', rows: ['interface-language', 'interface-mode'] },
      { id: 'about', rows: ['about'] },
    ]);
  });

  it('adds each row once its feature is there, in 05 §4.12 order', () => {
    const deps: SettingsDeps = {
      ...base,
      accounts: '/accounts',
      adult,
      pages: { tracks: page, languages: page, diagnostics: page },
      data: fakeData(),
    };
    expect(visibleSections(deps)).toEqual([
      { id: 'accounts', rows: ['accounts'] },
      { id: 'playback', rows: ['tracks'] },
      { id: 'content', rows: ['languages', 'adult'] },
      { id: 'display', rows: ['interface-language', 'interface-mode'] },
      { id: 'data', rows: ['clear-cache', 'clear-progress', 'remove-accounts', 'reset-app'] },
      { id: 'diagnostics', rows: ['diagnostics'] },
      { id: 'about', rows: ['about'] },
    ]);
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
});
