// The item a list handed to its detail page (US-27 AC1; US-33), taken once by the page it was for:
// the film page and the series page share it. A later visit by path (a link, another account's
// same ID, US-69) starts from the page's own details.
import type { ItemSummary } from '@salon/core/domain';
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
