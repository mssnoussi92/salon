// Where a film with no picture size can't be drawn (CORE-20): data for every profile.
import { describe, expect, it } from 'vitest';
import { CAPABILITY_TABLE } from './capability-table.ts';
import { PICTURE_SIZE_TABLE, tellsPictureSize } from './picture-size.ts';

describe('the picture size data', () => {
  it('has a row for every profile of the capability table, and none for another', () => {
    const ids = CAPABILITY_TABLE.profiles.map((profile) => profile.id).sort();
    expect(Object.keys(PICTURE_SIZE_TABLE).sort()).toEqual(ids);
  });

  it('is on where a Chromium reads the file itself, and nowhere else yet', () => {
    const on = CAPABILITY_TABLE.profiles.map(({ id }) => id).filter(tellsPictureSize);
    expect(on.sort()).toEqual(['android-browser', 'desktop-chromium']);
  });

  it('is off for an unknown profile', () => {
    expect(tellsPictureSize('some-other-device')).toBe(false);
    expect(tellsPictureSize('constructor')).toBe(false);
  });
});
