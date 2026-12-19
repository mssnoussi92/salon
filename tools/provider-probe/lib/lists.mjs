// m-11: items and bytes per category, from one unfiltered list per kind.
// Output keeps only category_id, counts and byte sizes. Names stay in memory.

const WS = new Set([0x20, 0x09, 0x0a, 0x0d]);

/**
 * Offsets [start, end) of each top-level element of a JSON array, read from the raw
 * text, so each item's size is its real size on the wire. Returns null if not an array.
 */
export function topLevelSpans(text) {
  const n = text.length;
  let i = 0;
  while (i < n && WS.has(text.charCodeAt(i))) i++;
  if (text.charCodeAt(i) !== 0x5b) return null;
  const spans = [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let start = -1;
  let lastNonWs = -1;
  for (; i < n; i++) {
    const c = text.charCodeAt(i);
    if (inStr) {
      if (esc) esc = false;
      else if (c === 0x5c) esc = true;
      else if (c === 0x22) inStr = false;
      lastNonWs = i;
      continue;
    }
    if (c === 0x22) {
      inStr = true;
      if (depth === 1 && start < 0) start = i;
      lastNonWs = i;
      continue;
    }
    if (c === 0x5b || c === 0x7b) {
      depth++;
      if (depth === 2 && start < 0) start = i;
      if (depth > 1) lastNonWs = i;
      continue;
    }
    if (c === 0x5d || c === 0x7d) {
      depth--;
      if (depth === 0) {
        if (start >= 0) spans.push([start, lastNonWs + 1]);
        return spans;
      }
      lastNonWs = i;
      continue;
    }
    if (depth === 1 && c === 0x2c) {
      if (start >= 0) spans.push([start, lastNonWs + 1]);
      start = -1;
      continue;
    }
    if (!WS.has(c)) {
      if (depth === 1 && start < 0) start = i;
      lastNonWs = i;
    }
  }
  return null; // unterminated
}

/**
 * A category id safe to output: digits only (Xtream category ids are numbers), at most 12.
 * Anything else, a text slug included, is counted as "(other)": a slug can be a category
 * name, and the guard can't catch it (it isn't a value from the file).
 */
export function catKey(v) {
  if (v === undefined || v === null || v === '') return '(none)';
  const s = String(v);
  return /^\d{1,12}$/.test(s) ? s : '(other)';
}

const MB = 1_000_000;

/**
 * @param {string} text raw body
 * @param {any[]} items JSON.parse(text)
 * @returns per-category items/bytes and a safe summary
 */
export function measureList(text, items) {
  const spans = topLevelSpans(text);
  const exact = Boolean(spans) && spans.length === items.length;
  const per = new Map();
  let multiCategory = 0;
  items.forEach((it, i) => {
    const size = exact
      ? Buffer.byteLength(text.slice(spans[i][0], spans[i][1]))
      : Buffer.byteLength(JSON.stringify(it));
    const key = catKey(it && it.category_id);
    if (it && Array.isArray(it.category_ids) && it.category_ids.length > 1) multiCategory++;
    const e = per.get(key) || { items: 0, itemBytes: 0 };
    e.items++;
    e.itemBytes += size;
    per.set(key, e);
  });
  // A category_id response is "[" + items joined by "," + "]" if the panel writes it the
  // same way as the full list: item bytes + (items - 1) commas + 2 brackets.
  // No prototype: no key can reach Object.prototype (keys are digits or "(none)"/"(other)").
  const perCategory = Object.create(null);
  for (const [k, e] of per) perCategory[k] = { items: e.items, bytes: e.itemBytes + e.items + 1 };

  const entries = Object.entries(perCategory).filter(([k]) => k !== '(none)' && k !== '(other)');
  const byItems = [...entries].sort((a, b) => b[1].items - a[1].items);
  const byBytes = [...entries].sort((a, b) => b[1].bytes - a[1].bytes);
  const top = (arr, n) =>
    arr.slice(0, n).map(([categoryId, v]) => ({ categoryId, items: v.items, bytes: v.bytes }));
  const count = (pred) => entries.filter(([, v]) => pred(v)).length;
  return {
    perCategory,
    summary: {
      items: items.length,
      totalBytes: Buffer.byteLength(text),
      categoriesWithItems: entries.length,
      itemsWithoutCategory: perCategory['(none)'] ? perCategory['(none)'].items : 0,
      itemsWithUnusualCategoryId: perCategory['(other)'] ? perCategory['(other)'].items : 0,
      itemsInSeveralCategories: multiCategory,
      bytesMethod: exact ? 'raw item spans' : 'JSON.stringify estimate',
      largestByItems: top(byItems, 1)[0] || null,
      largestByBytes: top(byBytes, 1)[0] || null,
      top5ByItems: top(byItems, 5),
      categoriesOver: {
        items2000: count((v) => v.items > 2000),
        items5000: count((v) => v.items > 5000),
        bytes4MB: count((v) => v.bytes > 4 * MB),
        bytes12MB: count((v) => v.bytes > 12 * MB),
        bytes32MB: count((v) => v.bytes > 32 * MB),
      },
    },
  };
}

/** Container extensions, counted, for VOD lists. Only short alphanumeric values. */
export function countExtensions(items) {
  const out = {};
  for (const it of items) {
    const e = String((it && it.container_extension) || '').toLowerCase();
    const k = /^[a-z0-9]{1,5}$/.test(e) ? e : e ? 'other' : '(none)';
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}
