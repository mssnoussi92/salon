// The night (CMP-06; OD-31; US-73 AC5): from 01:00 to 07:00 on the server's own clock, its time zone
// included. Only what was asked long ago waits for it; a title never asked about doesn't.
const FROM = 1;
const TO = 7;

export function isNight(at: number): boolean {
  const hour = new Date(at).getHours();
  return hour >= FROM && hour < TO;
}

/** The next 01:00 after `at`, also on the two days a year that have 23 or 25 hours. */
export function nextNight(at: number): number {
  const night = new Date(at);
  night.setHours(FROM, 0, 0, 0);
  if (night.getTime() <= at) night.setDate(night.getDate() + 1);
  return night.getTime();
}
