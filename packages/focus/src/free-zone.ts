// Free zones (DESIGN.md §5; ADR-0006 §2): the children's rectangles are measured once per layout,
// relative to the zone, and a key press only reads that cache. Small irregular zones only.
import type { LogFields } from '@salon/core/ports';
import type { FocusNode, Rect } from './tree.ts';
import { FREE_ZONE_MAX, type ArrowAction, type WritingDirection } from './types.ts';

/** Sub-pixel rounding: an edge this close counts as touching. */
const EPSILON = 1;

/**
 * Reads the zone's rectangle and each child's once (`getBoundingClientRect`), and keeps the
 * children's relative to the zone, so a transform or a scroll that moves the whole zone keeps the
 * cache valid. A child without an element is left out until the next measure.
 */
export function measure(zone: FocusNode, warn: (message: string, fields: LogFields) => void): void {
  const box = zone.element?.() ?? null;
  const origin = box === null ? { left: 0, top: 0 } : box.getBoundingClientRect();
  const rects = new Map<FocusNode, Rect>();
  for (const child of zone.children) {
    const element = child.element?.() ?? null;
    if (element === null) continue;
    const r = element.getBoundingClientRect();
    rects.set(child, {
      left: r.left - origin.left,
      top: r.top - origin.top,
      right: r.right - origin.left,
      bottom: r.bottom - origin.top,
    });
  }
  zone.rects = rects;
  if (zone.children.length > FREE_ZONE_MAX && !zone.warned) {
    zone.warned = true;
    warn('focus: a free zone holds too many children; make it a row, column or grid', {
      id: zone.id,
      children: zone.children.length,
      max: FREE_ZONE_MAX,
    });
  }
}

const horizontal = (arrow: ArrowAction): boolean => arrow === 'left' || arrow === 'right';

/** How far `r` lies beyond `from` in the arrow's direction, or null if it isn't entirely beyond. */
function gap(r: Rect, from: Rect, arrow: ArrowAction): number | null {
  const d =
    arrow === 'right'
      ? r.left - from.right
      : arrow === 'left'
        ? from.left - r.right
        : arrow === 'down'
          ? r.top - from.bottom
          : from.top - r.bottom;
  return d > -EPSILON ? Math.max(0, d) : null;
}

/**
 * The nearest-child rule (DESIGN.md §5), on the cached rectangles and the physical arrow: the
 * siblings entirely beyond `from`'s edge, those overlapping it on the cross axis first, then by
 * edge distance plus the distance between centres on the cross axis, ties by `rank` (sibling
 * order). Empty when `from` has no rectangle.
 */
export function nearest(
  zone: FocusNode,
  from: FocusNode,
  arrow: ArrowAction,
  rank: (node: FocusNode) => number,
): FocusNode[] {
  const rects = zone.rects;
  const start = rects?.get(from);
  if (rects === undefined || start === undefined) return [];
  const across = horizontal(arrow);
  const scored: { node: FocusNode; overlap: boolean; distance: number }[] = [];
  for (const [node, r] of rects) {
    if (node === from || node.parent !== zone) continue;
    const d = gap(r, start, arrow);
    if (d === null) continue;
    const overlap = across
      ? r.top < start.bottom && r.bottom > start.top
      : r.left < start.right && r.right > start.left;
    const cross = across
      ? Math.abs((r.top + r.bottom - start.top - start.bottom) / 2)
      : Math.abs((r.left + r.right - start.left - start.right) / 2);
    scored.push({ node, overlap, distance: d + cross });
  }
  scored.sort(
    (a, b) =>
      Number(b.overlap) - Number(a.overlap) ||
      a.distance - b.distance ||
      rank(a.node) - rank(b.node),
  );
  return scored.map((s) => s.node);
}

/**
 * The zone's children for its entry: the top inline-start one first (top to bottom, then from
 * the inline start: left in 'ltr', right in 'rtl'); children without a rectangle last, by `rank`.
 */
export function readingOrder(
  zone: FocusNode,
  ordered: readonly FocusNode[],
  dir: WritingDirection,
): FocusNode[] {
  const rects = zone.rects;
  const rank = (node: FocusNode): number => ordered.indexOf(node);
  const measured = ordered.filter((n) => rects?.has(n) === true);
  const unmeasured = ordered.filter((n) => rects?.has(n) !== true);
  measured.sort((a, b) => {
    const ra = rects?.get(a) as Rect;
    const rb = rects?.get(b) as Rect;
    if (Math.abs(ra.top - rb.top) >= EPSILON) return ra.top - rb.top;
    const inline = dir === 'rtl' ? rb.right - ra.right : ra.left - rb.left;
    return inline || rank(a) - rank(b);
  });
  return measured.concat(unmeasured);
}
