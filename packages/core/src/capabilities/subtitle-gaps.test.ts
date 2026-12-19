// Where subtitle tracks may not show (US-44a; US-44 AC9): data for every profile, OD-08's default.
import { describe, expect, it } from 'vitest';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { SUBTITLE_GAP_TABLE, subtitleGapsFor } from './subtitle-gaps.ts';

describe('the subtitle gap data', () => {
  it('has a row for every profile of the capability table, and none for another', () => {
    const ids = CAPABILITY_TABLE.profiles.map((profile) => profile.id).sort();
    expect(Object.keys(SUBTITLE_GAP_TABLE).sort()).toEqual(ids);
  });

  it('holds lower-case container names', () => {
    for (const containers of Object.values(SUBTITLE_GAP_TABLE)) {
      for (const container of containers) expect(container).toBe(container.toLowerCase());
    }
  });

  it('starts with MKV on every profile (OD-08 default, G0-18 did not run)', () => {
    for (const profile of CAPABILITY_TABLE.profiles) {
      expect(subtitleGapsFor(profile.id)).toEqual(['mkv']);
    }
  });

  it('gives nothing for an unknown profile', () => {
    expect(subtitleGapsFor('some-other-device')).toEqual([]);
    expect(subtitleGapsFor('constructor')).toEqual([]);
  });
});
