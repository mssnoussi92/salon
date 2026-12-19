// The MIME type a provider container is asked about with `canPlayType` (US-43; 03 §3.7; ADR-0005
// §4). DATA, shared by the two places that ask the element: the RouteSelector's refinement (does
// this device's `<video>` say it can't play the container?) and the html5 engine's error mapping
// (PLY-01c: `MediaError` 4 is `format` only when the element says '' for the container). One table,
// so both read the same answer. A container without a row is never refined: the table decides.
const CONTAINER_TYPES: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
  avi: 'video/x-msvideo',
  mov: 'video/quicktime',
};

/** The MIME type `canPlayType` is asked about for a provider container, in any case; undefined when unknown. */
export function mimeOf(container: string): string | undefined {
  const type = container.toLowerCase();
  return Object.prototype.hasOwnProperty.call(CONTAINER_TYPES, type)
    ? CONTAINER_TYPES[type]
    : undefined;
}
