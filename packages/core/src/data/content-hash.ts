// The content hash of a cached entry (CORE-07b; ADR-0007 §3): a revalidation that brings back the
// same data changes nothing and notifies no one. No secure context, so no `crypto.subtle`
// (ADR-0013): a fast 64-bit non-cryptographic string hash, two 32-bit lanes mixed with
// `Math.imul` (the public-domain cyrb53 construction, keeping both lanes). It only tells "same"
// from "changed" for data the provider sent; nothing depends on it being hard to forge.

const hex32 = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');

/** 16 hex digits. The same text always gives the same hash; any change gives another one, but for a 2⁻⁶⁴ chance. */
export function contentHash(text: string): string {
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return hex32(h2) + hex32(h1);
}
