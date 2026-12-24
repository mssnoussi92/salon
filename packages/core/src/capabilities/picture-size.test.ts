// Where a film with no picture size can't be drawn (CORE-20): data by the capability table's IDs.
import { describe, expect, it } from 'vitest';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { tellsPictureSize } from './picture-size.ts';

describe('the picture size data', () => {
  it('is on where a Chromium reads the file itself, and nowhere else yet', () => {
    const on = CAPABILITY_TABLE.profiles.map(({ id }) => id).filter(tellsPictureSize);
    expect(on.sort()).toEqual(['android-browser', 'desktop-chromium']);
  });

  it('is off for an unknown profile', () => {
    expect(tellsPictureSize('some-other-device')).toBe(false);
  });
});
