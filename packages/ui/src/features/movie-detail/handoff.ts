// The item a list handed to its detail page (US-27 AC1; US-33), taken once by the page it was for,
// then completed by the page's own details: the film page and the series page share both. A later
// visit by path (a link, another account's same ID, US-69) starts from the page's own details.
import type { ItemSummary } from '@salon/core/domain';
import { takenOff } from '../browse/raw-name.ts';
import type { DetailAccount, Handoff } from './types.ts';

/** The handed-over item when it is this page's: its kind, its ID and its account; else null. */
export function takeHandoff(
  handoff: Handoff,
  kind: ItemSummary['kind'],
  id: string,
  account: DetailAccount | null,
): ItemSummary | null {
  const { item, account: from } = handoff;
  handoff.item = null;
  handoff.account = undefined;
  if (item === null || item.kind !== kind || item.id !== id) return null;
  return from === undefined || from === account?.id ? item : null;
}

/** Whether the raw name of `listed` holds a mark or a tag, in any case, that `details`' name lacks. */
function saysMore(listed: ItemSummary, details: ItemSummary): boolean {
  const ours = takenOff(listed);
  const theirs = takenOff(details);
  const tags = new Set(theirs.tags.map((tag) => tag.toLowerCase()));
  return (
    ours.langTags.some((mark) => !theirs.langTags.includes(mark)) ||
    ours.tags.some((tag) => !tags.has(tag.toLowerCase()))
  );
}

/**
 * The item a page shows: what the list gave, completed by the details' own summary; either alone
 * while the other isn't known. The list's fields win, so nothing on screen changes as the details
 * come (its poster is in the browser's cache), but for two:
 * - The title is the details': when the list has no year and the details do, the list's title still
 *   ends in it (`Example Film 2021`), and the details' has given it to the year (OD-19).
 * - The raw name is the details' too, unless the list's holds a mark or a tag that theirs lacks
 *   (`Title [مترجم]` in the list, `Title` in the details): the page and what ☆ saves keep it.
 * Only when the two give different years, or the details none, does the list keep its own title, name
 * and year: each title was cleaned with the year beside it, so another's would show a year twice.
 */
export function completed(
  given: ItemSummary | null,
  details: ItemSummary | undefined,
): ItemSummary | null {
  if (given === null) return details ?? null;
  if (details === undefined) return given;
  const merged: Record<string, unknown> = { ...details };
  for (const [key, value] of Object.entries(given)) {
    if (value !== undefined) merged[key] = value;
  }
  const sameYear = given.year === undefined || given.year === details.year;
  if (details.name !== '' && sameYear) merged['title'] = details.title;
  // Every field of ItemSummary comes from one of the two, each a whole ItemSummary.
  const listed = merged as unknown as ItemSummary;
  if (details.name === '' || !sameYear || saysMore(listed, details)) return listed;
  return { ...listed, name: details.name };
}
